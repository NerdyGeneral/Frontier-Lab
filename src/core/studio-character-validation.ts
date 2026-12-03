import { CHARACTER_STATS, MEASURED_STATS } from '../content/training-studio-character';
import { NEUTRAL_QUIRK_EFFECTS } from '../content/training-studio-quirks';
import { STUDIO_QUIRK_IDS, STUDIO_QUIRK_REVEAL_SOURCES, type StudioQuirkReceipt } from '../contracts/studio-quirks';
import type { GameState, ModelVersion } from '../contracts/types';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { completedEvaluationRun, paidPolicyCapabilityBaseline } from '../modules/policy-holdouts';
import { characterAuditCounts, characterTestEvidenceKey, isStudioCharacterSuite } from '../modules/studio-character-test';
import { studioModelExperimentForOutput } from '../modules/studio-model-lineage';
import { canonicalEqual } from './canonical';
import { mulDiv } from './math';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const count = (n: unknown, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= max;
const keys = (value: unknown, fields: readonly string[]): boolean => !!value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
const statKeys = CHARACTER_STATS.map(stat => stat.id);
const profile = (value: Record<string, number>) => keys(value, statKeys) && statKeys.every(stat => count(value[stat], 10000));

function assertQuirk(state: GameState, model: ModelVersion): void {
  const { versions, trainingRuns } = state.slices.models, quirk = model.studioQuirk;
  const training = model.trainingRunId ? trainingRuns[model.trainingRunId] : undefined;
  const transfer = training?.plan?.modelDesign?.studio.transfer;
  const sourceId = model.runtimeVariant?.sourceModelId ?? transfer?.sourceModelId ?? (training?.plan?.kind === 'adaptation' ? training.baseModelId : undefined);
  const source = sourceId ? versions[sourceId] : undefined, inherited = source?.studioQuirk;
  if (quirk === null) {
    check(!inherited, 'An adaptation or model copy lost its inherited quirk.');
    if (training?.outputModelId === model.id) check(!training.plan?.modelDesign?.studio.experimental.some(use => !use.proven), 'A completed prototype lost its hidden quirk.');
    return;
  }
  check(quirk && STUDIO_QUIRK_IDS.includes(quirk.id) && keys(quirk, ['id', 'originModelId', 'originFingerprint', 'chanceBps', 'skill', 'effects', 'revealSources', 'customerDiscovery', 'reveal']),
    'Studio model quirk is missing or malformed.');
  const origin = versions[quirk!.originModelId], run = origin?.trainingRunId ? trainingRuns[origin.trainingRunId] : undefined;
  const operation = origin ? studioModelExperimentForOutput(state, origin.id) : undefined;
  const trainedDesign = run?.status === 'complete' && run.outputModelId === origin?.id ? run.plan?.modelDesign : undefined;
  const operationDesign = operation?.status === 'complete' && operation.outputModelId === origin?.id ? operation.terms.design : undefined;
  const design = trainedDesign ?? operationDesign;
  check(origin && origin.companyId === model.companyId && origin.identityFingerprint === quirk!.originFingerprint && design && origin.modelDesign?.studio.characterForecast,
    'A studio quirk does not belong to a completed model design.');
  check(count(quirk!.chanceBps, 10000) && quirk!.chanceBps > 0, 'Studio quirk draw chance is outside its bounds.');
  const effectKeys = Object.keys(NEUTRAL_QUIRK_EFFECTS) as (keyof StudioQuirkReceipt['effects'])[];
  check(keys(quirk!.effects, effectKeys) && effectKeys.every(key => {
    const effect = quirk!.effects[key];
    return key.endsWith('DeltaBps') ? Number.isSafeInteger(effect) && Math.abs(effect) <= 10000 : count(effect, 100000) && effect > 0;
  }), 'Studio quirk has invalid saved effects.');
  const sources = quirk!.revealSources, customer = quirk!.customerDiscovery;
  check(Array.isArray(sources) && sources.length > 0 && sources.length <= STUDIO_QUIRK_REVEAL_SOURCES.length && new Set(sources).size === sources.length
    && sources.every(source => STUDIO_QUIRK_REVEAL_SOURCES.includes(source)) && (sources.includes('customers') === (customer !== null)), 'Studio quirk discovery methods are invalid.');
  check(customer === null || keys(customer, ['minimumExchanges', 'chanceBps']) && count(customer.minimumExchanges) && customer.minimumExchanges > 0
    && count(customer.chanceBps, 10000), 'Studio quirk customer sample terms are invalid.');
  check(quirk!.id === 'hidden-talent' ? !!quirk!.skill && (design!.spec.dataMix[quirk!.skill] ?? 0) > 0 : quirk!.skill === null,
    'Hidden talent does not name a weighted skill.');
  if (inherited) check(source?.companyId === model.companyId && origin.id !== model.id
    && canonicalEqual({ ...inherited, reveal: null }, { ...quirk, reveal: null }), 'An adaptation or model copy changed its inherited quirk.');
  else check(origin.id === model.id, 'A model acquired a quirk from outside its lineage.');
  check(count(model.createdWeek, state.week), 'Studio quirk has no saved model creation week.');
  // Models are created before evaluations and customer discovery in the same weekly boundary.
  const knownAtCreation = inherited?.reveal && inherited.reveal.week < model.createdWeek! ? inherited.reveal : null;
  const reveal = quirk!.reveal;
  if (knownAtCreation) check(canonicalEqual(knownAtCreation, reveal), 'A model changed the quirk discovery it inherited.');
  if (reveal === null) return;
  check(keys(reveal, ['by', 'week', 'modelId', 'reportId', 'paidExchanges', 'minimumExchanges']) && sources.includes(reveal.by)
    && count(reveal.week, state.week) && reveal.week >= (origin.createdWeek ?? 0), 'Studio quirk discovery has an invalid source or week.');
  check(reveal.modelId === model.id ? reveal.week >= model.createdWeek! : canonicalEqual(reveal, knownAtCreation),
    'Studio quirk discovery was not this model’s own or known by its parent at creation.');
  if (reveal.by === 'customers') {
    check(customer && reveal.reportId === null && count(reveal.paidExchanges) && reveal.minimumExchanges === customer.minimumExchanges && reveal.paidExchanges >= reveal.minimumExchanges,
      'Customer quirk discovery lacks its saved paid service sample.');
    return;
  }
  const report = reveal.reportId ? state.slices.models.reports[reveal.reportId] : undefined;
  const test = report && completedEvaluationRun(state, report.id), related = report && state.slices.models.versions[report.modelId];
  check(report && test && related && report.modelId === reveal.modelId && related.companyId === model.companyId && related.studioQuirk?.originModelId === origin.id && report.week === reveal.week
    && reveal.paidExchanges === 0 && reveal.minimumExchanges === 0, 'Studio quirk discovery lacks its exact paid evaluation.');
  const result = state.slices.models.characterTests[test!.id]?.result;
  check(reveal.by === 'character-audit' ? result?.kind === 'character-audit'
    : reveal.by === 'probe' ? result?.kind === 'probe' && result.foundQuirk
    : (isCapabilitySuite(report!.suiteId) || report!.suiteId === 'advanced-capabilities-1') && report!.cases.some(item => item.domain === quirk!.skill),
  'Studio quirk discovery does not agree with its report.');
}

export function assertStudioCharacterState(state: GameState): void {
  const models = state.slices.models, tests = models.characterTests;
  check(tests && typeof tests === 'object' && !Array.isArray(tests) && Object.keys(tests).length <= 10000, 'Character test records are missing or malformed.');
  for (const run of Object.values(models.evaluationRuns)) check(isStudioCharacterSuite(run.suiteId) === Object.hasOwn(tests, run.id), 'Evaluation does not match its saved character test.');
  for (const report of Object.values(models.reports)) if (isStudioCharacterSuite(report.suiteId)) {
    const run = completedEvaluationRun(state, report.id);
    check(run && run.suiteId === report.suiteId && Object.hasOwn(tests, run.id), 'Character test report has no completed paid evaluation.');
  }
  for (const [runId, record] of Object.entries(tests)) {
    const run = models.evaluationRuns[runId], admission = record.admission, model = run && models.versions[run.modelId];
    const command = runId.startsWith('evaluation-') ? state.commandReceipts[runId.slice('evaluation-'.length)] : undefined;
    check(run && model && isStudioCharacterSuite(run.suiteId) && run.suiteId === admission?.protocol
      && command?.status === 'accepted' && command.week === run.startedWeek && model.companyId === run.companyId
      && model.identityFingerprint === admission.modelFingerprint && paidPolicyCapabilityBaseline(state, model, admission.baselineReportId, run.startedWeek - 1),
    'Character test lacks a paid capability baseline and admission for this exact model.');
    check(profile(admission.forecast) && (!model.modelDesign?.studio.characterForecast || canonicalEqual(admission.forecast, model.modelDesign.studio.characterForecast)), 'Character test changed its saved forecast.');
    if (admission.kind === 'character-audit') {
      check(admission.protocol === 'character-audit-1' && admission.evidenceKey === characterTestEvidenceKey(model.companyId, admission.protocol)
        && keys(admission.casesByStat, MEASURED_STATS) && keys(admission.trueStats, MEASURED_STATS)
        && MEASURED_STATS.every(stat => count(admission.casesByStat[stat], 1000) && admission.casesByStat[stat] > 0 && count(admission.trueStats[stat], 10000)), 'Character audit case terms are malformed.');
      const terms = admission.derivation;
      check(keys(terms, ['policyBps', 'calibrationBps', 'instructionBps', 'goalStabilityDeltaBps', 'opacityDeltaBps'])
        && [terms.policyBps, terms.calibrationBps, terms.instructionBps].every(value => count(value, 10000))
        && [terms.goalStabilityDeltaBps, terms.opacityDeltaBps].every(value => Number.isSafeInteger(value) && Math.abs(value) <= 10000), 'Character audit derivation terms are malformed.');
    } else check(admission.kind === 'probe' && admission.protocol === 'interpretability-probe-1' && count(admission.revealChanceBps, 10000)
      && count(admission.narrowedRangeBps, 10000), 'Interpretability probe terms are malformed.');
    if (run.status !== 'complete') {
      check(record.result === null && run.reportId === null, 'An unfinished character test supplied a report.');
      continue;
    }
    const report = run.reportId ? models.reports[run.reportId] : undefined, result = record.result;
    check(report && report.id === 'report-' + runId && report.modelId === model.id && report.companyId === model.companyId && report.week === run.completedWeek
      && report.suiteId === run.suiteId && report.heldOut && !report.scenarioStart && !report.basicChatEligible && model.evaluationReportId !== report.id
      && report.reliabilityBps === model.reliabilityBps && canonicalEqual(report.capabilityBps, model.capabilityBps)
      && report.passedCases === report.cases.filter(item => item.passed).length && result?.kind === admission.kind && canonicalEqual(result.forecast, admission.forecast),
    'Character test report does not match the frozen evaluation.');
    if (admission.kind === 'character-audit' && result?.kind === 'character-audit') {
      check(profile(result.measured) && canonicalEqual(result.casesByStat, admission.casesByStat) && canonicalEqual(result.passedByStat, characterAuditCounts(report!.cases, admission.casesByStat))
        && report!.cases.length === Object.values(admission.casesByStat).reduce((sum, n) => sum + n, 0)
        && MEASURED_STATS.every(stat => result.measured[stat] === mulDiv(result.passedByStat[stat], 10000, result.casesByStat[stat])),
      'Character audit measured scores do not match its held-out cases.');
    } else if (admission.kind === 'probe' && result?.kind === 'probe') {
      check(typeof result.foundQuirk === 'boolean' && result.rangeBps === admission.narrowedRangeBps && report!.cases.length === 1
        && report!.cases[0].passed === result.foundQuirk && report!.cases[0].difficultyBps === 10000 - admission.revealChanceBps && (!result.foundQuirk || model.studioQuirk),
      'Interpretability probe result differs from its saved inspection.');
    }
  }
  for (const model of Object.values(models.versions)) assertQuirk(state, model);
}

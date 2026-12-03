import { CHARACTER_STATS } from '../content/training-studio-character';
import type { ModelVersion, GameState } from '../contracts/types';
import { STUDIO_QUIRK_IDS } from '../contracts/studio-quirks';
import { paidPolicyCapabilityBaseline } from '../modules/policy-holdouts';
import { makeStudioModelExperimentOutput, MAX_STUDIO_MODEL_EXPERIMENTS, mergedModelExperimentUses, mergeSkillBps, modelMergeProblem, modelMergeTrialSkill, modelOperationSkills } from '../modules/studio-model-experiments';
import { studioModelExperimentForOutput, studioModelExperimentJobId } from '../modules/studio-model-lineage';
import { weightedQuirkSkills } from '../modules/studio-quirks';
import { studioExperimentKey, studioExperimentStatus } from '../modules/experimental-models';
import { charterServingWorkBps } from '../modules/studio-charter-training';
import { canonicalEqual } from './canonical';
import { mulDiv } from './math';

const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
const count = (n: unknown, maximum = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= maximum;

function immutableModel(model: ModelVersion) {
  return { ...model, status: 'checkpoint', source: '', policyReportId: null, evaluationReportId: null, studioQuirk: null };
}

export function assertStudioModelExperiments(state: GameState): void {
  const { models, company } = state.slices, jobs = models.studioModelExperiments;
  check(jobs && typeof jobs === 'object' && !Array.isArray(jobs) && Object.keys(jobs).length <= 10000, 'Saved model operations are missing or malformed.');
  const cases = new Set<string>(), totals = new Map<string, number>();
  for (const [key, job] of Object.entries(jobs)) {
    const { terms } = job, commandId = key.slice('studio-model-experiment:'.length), claim = state.commandReceipts[commandId];
    check(key === job.id && key === studioModelExperimentJobId(commandId) && claim?.status === 'accepted' && claim.week === job.startedWeek
      && company.companies[job.companyId] && count(job.startedWeek, state.week) && job.outputModelId === 'model-' + commandId,
    'Model operation has no matching paid admission.');
    check(typeof job.name === 'string' && job.name.trim().length > 0 && job.name.length <= 48 && !/[\u0000-\u001f\u007f]/.test(job.name), 'Model operation name is invalid.');
    check(terms && ['merge', 'edit'].includes(terms.kind) && Array.isArray(terms.inputs) && terms.inputs.length === (terms.kind === 'merge' ? 2 : 1)
      && terms.design?.studio && Array.isArray(terms.design.studio.experimental), 'Model operation lost its frozen inputs or design.');
    const inputs = terms.inputs.map(input => models.versions[input.modelId]);
    check(terms.inputs.every((input, index) => {
      const model = inputs[index];
      return model?.modelDesign && !model.runtimeVariant && model.companyId === job.companyId && model.identityFingerprint === input.fingerprint
        && (model.createdWeek ?? 0) < job.startedWeek
        && (input.reportId !== null ? paidPolicyCapabilityBaseline(state, model, input.reportId, job.startedWeek - 1) : terms.kind === 'edit');
    }), 'Model operation lost an owned source or its exact paid capability evidence.');
    check(canonicalEqual(terms.weightedSkills, weightedQuirkSkills(terms.design)) && terms.weightedSkills.length > 0
      && count(terms.quirkChanceBps, 10000) && count(terms.maximumSideEffectBps, 10000), 'Model operation changed its saved skill or side-effect bounds.');
    const identity = [job.companyId, terms.kind, ...terms.inputs.map(input => input.modelId)].join(':');
    const total = (totals.get(job.companyId) ?? 0) + 1;
    check(total <= MAX_STUDIO_MODEL_EXPERIMENTS && !cases.has(identity), 'Model operation was duplicated or exceeds its lab history limit.');
    totals.set(job.companyId, total);
    cases.add(identity);
    const [a, b] = inputs, first = a.modelDesign!;
    const method = terms.kind === 'merge' ? 'T12' : 'T17';
    check(Object.values(state.slices.research.projects).some(project => project.companyId === job.companyId && project.researchId === method
      && project.status === 'complete' && (project.availableWeek ?? Infinity) <= job.startedWeek), 'Model operation began before its research was available.');
    if (terms.kind === 'merge') {
      check(a.id < b.id && !modelMergeProblem(state, a, b) && count(terms.gapLossBps, 10000), 'Saved merge combined incompatible, sealed, or related inputs.');
      check(count(terms.feeBaseCents) && count(terms.feePerBillionCents) && job.feeCents === terms.feeBaseCents + mulDiv(first.spec.parameterMillions, terms.feePerBillionCents, 1000)
        && count(terms.defaultUnsafeBps, 10000) && count(terms.defaultBehavior?.confidentErrorBps, 10000) && count(terms.defaultBehavior?.falseRefusalBps, 10000),
      'Saved merge fee or its default terms do not reconcile.');
      const other = b.modelDesign!, saved = terms.design, kept = saved.studio, aCharter = first.studio.charter, bCharter = other.studio.charter;
      const charter = !aCharter || !bCharter ? null : aCharter.strengthBps <= bCharter.strengthBps ? aCharter : bCharter;
      check(canonicalEqual(kept.charter, charter) && canonicalEqual(saved, { ...first, servingWorkBps: saved.servingWorkBps,
        studio: { ...first.studio, charter: kept.charter, charterTerms: kept.charterTerms, experimental: kept.experimental } }), 'Saved merge changed the source engineering design or inherited charter.');
      const charterTerms = kept.charterTerms, base = first.studio.charterTerms?.baseServingWorkBps ?? first.servingWorkBps;
      check((charter ? charterTerms && charterTerms.before === null && charterTerms.baseServingWorkBps === base && count(charterTerms.afterServingBps, 100000)
        && charterTerms.afterServingBps > 0 : charterTerms === null) && saved.servingWorkBps === charterServingWorkBps(base, charterTerms?.afterServingBps ?? 10000),
      'Saved merge serving cost does not match its inherited charter.');
      const lanes = kept.experimental, use = lanes.find(item => item.researchId === 'T12');
      const experiment = state.slices.research.experiments[studioExperimentKey(job.companyId, 'T12')], metric = modelMergeTrialSkill(first);
      const nominal = mergeSkillBps(modelOperationSkills(a)[metric], modelOperationSkills(b)[metric], terms.gapLossBps, Math.floor(terms.maximumSideEffectBps / 2));
      check(use && experiment && experiment.drawnWeek < job.startedWeek && count(terms.trialThresholdRatioBps, 10000) && use.metric === metric
        && use.thresholdBps === mulDiv(nominal, terms.trialThresholdRatioBps, 10000)
        && use.scaleBps === (experiment.failedWeek !== null && experiment.failedWeek <= job.startedWeek ? experiment.failureScaleBps : experiment.outcomeScaleBps)
        && use.proven === (experiment.provenWeek !== null && experiment.provenWeek <= job.startedWeek)
        && canonicalEqual(lanes, mergedModelExperimentUses(first, other, use, id => studioExperimentStatus(state, job.companyId, id, job.startedWeek) === 'proven')),
      'Saved merge lost its frozen experiment and inherited prototype terms.');
    } else {
      const quirk = a.studioQuirk;
      check(STUDIO_QUIRK_IDS.includes(terms.removedQuirk) && quirk?.id === terms.removedQuirk && quirk.reveal && quirk.reveal.week < job.startedWeek
        && canonicalEqual(terms.design, first), 'Saved edit changed its source design or selected an unrevealed quirk.');
    }
    check(count(job.feeCents) && job.feeCents > 0 && count(job.requiredWork) && job.requiredWork > 0 && count(job.completedWork, job.requiredWork)
      && count(job.physicalWork) && (job.completedWork === 0) === (job.physicalWork === 0) && count(job.lastProgress, job.completedWork)
      && job.requiredMemory === Math.max(...inputs.map(model => model.residentMU)), 'Model operation work or memory does not match its frozen requirements.');
    const paid = company.ledger.find(entry => entry.id === job.id + ':fee');
    check(company.postedFacts[job.id + ':fee'] && (!paid || paid.companyId === job.companyId && paid.sourceId === job.id && paid.week === job.startedWeek
      && paid.kind === 'expense' && paid.category === 'operating' && paid.amountCents === job.feeCents), 'Model operation is missing its paid fee.');
    const model = models.versions[job.outputModelId];
    if (job.status !== 'complete') {
      check(['running', 'paused'].includes(job.status) && job.completedWeek === null && job.result === null && !model, 'An unfinished model operation produced a version.');
      continue;
    }
    const result = job.result;
    check(model && job.completedWork === job.requiredWork && count(job.completedWeek, state.week) && job.completedWeek! >= job.startedWeek
      && result && count(result.sideEffectBps, terms.maximumSideEffectBps) && count(result.characterRangeBps, 10000)
      && result.characterForecast && CHARACTER_STATS.every(stat => count(result.characterForecast[stat.id], 10000)), 'Model operation completed without its paid work or frozen result.');
    const expected = makeStudioModelExperimentOutput(state, job, result!.sideEffectBps, job.completedWeek!);
    check(canonicalEqual(immutableModel(model), immutableModel(expected)), 'Model operation result differs from its frozen input and effect.');
    check(!model.studioQuirk || model.studioQuirk.originModelId === model.id && model.studioQuirk.chanceBps === terms.quirkChanceBps, 'Model operation kept an old quirk or changed its new quirk chance.');
    if (terms.kind === 'edit') check(model.studioQuirk?.id !== terms.removedQuirk, 'An edit retained the quirk it removed.');
    else if (terms.design.studio.experimental.some(use => !use.proven)) check(model.studioQuirk && terms.quirkChanceBps === 10000, 'A prototype merge lost its guaranteed quirk.');
  }
  for (const model of Object.values(models.versions)) if (model.trainingEvidenceId?.startsWith('studio-model-')) {
    check(studioModelExperimentForOutput(state, model.id)?.status === 'complete', 'An experimental model has no completed paid operation.');
  }
}

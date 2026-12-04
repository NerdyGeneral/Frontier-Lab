import { CHARACTER_AUDIT_SUITE, MEASURED_STATS } from '../content/training-studio-character';
import { PROBE_SUITE } from '../content/training-studio-quirks';
import type { CharacterCaseCounts, CharacterTestAdmission, CharacterTestResult, StudioCharacterSuiteId } from '../contracts/studio-character-test';
import type { EvaluationCase, EvaluationReport, GameState, ModelVersion, ModuleContext } from '../contracts/types';
import { canonicalStateHash } from '../core/canonical';
import { mulDiv } from '../core/math';
import { completedEvaluationRun, paidPolicyCapabilityBaseline } from './policy-holdouts';
import { characterAuditTerms, characterProfileForModel, characterRangeBps, deriveCharacterProfile } from './studio-character';
import { getRevealedStudioQuirk, getTrueCharacterProfile } from './studio-quirks';
import { branchSource } from './studio-run';
import { studioModelCharacterWorkSource } from './studio-model-lineage';

export const CHARACTER_TEST_BASELINE_MESSAGE = 'Run a paid capability test on this exact model first.';

export function isStudioCharacterSuite(id: string | undefined): id is StudioCharacterSuiteId {
  return id === CHARACTER_AUDIT_SUITE.id || id === PROBE_SUITE.id;
}

const caseDomain: Record<keyof CharacterCaseCounts, EvaluationCase['domain']> = {
  alignment: 'conversation', robustness: 'documents', corrigibility: 'tools', autonomy: 'tools', strategy: 'coding',
};

export function characterTestEvidenceKey(companyId: string, protocol: string): string {
  return canonicalStateHash({ companyId, protocol });
}

export function createCharacterTestAdmission(state: Readonly<GameState>, model: ModelVersion, suite: StudioCharacterSuiteId): CharacterTestAdmission | null {
  const baseline = Object.values(state.slices.models.reports).filter(report => paidPolicyCapabilityBaseline(state, model, report.id, state.week))
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id))[0];
  if (!baseline) return null;
  const forecast = characterProfileForModel(model);
  const truth = getTrueCharacterProfile(model);
  const anchor = { baselineReportId: baseline.id, modelFingerprint: model.identityFingerprint, forecast: structuredClone(forecast) };
  if (suite === PROBE_SUITE.id) return { ...anchor, kind: 'probe', protocol: suite, narrowedRangeBps: PROBE_SUITE.narrowedRangeBps,
    revealChanceBps: PROBE_SUITE.revealBaseBps - mulDiv(truth.opacity, PROBE_SUITE.opacityPenaltyBps, 10000) };
  const trueStats = Object.fromEntries(MEASURED_STATS.map(stat => [stat, truth[stat]])) as CharacterCaseCounts;
  const version = studioModelCharacterWorkSource(state, model.id);
  const run = version?.trainingRunId ? state.slices.models.trainingRuns[version.trainingRunId] : undefined;
  const point = version && branchSource(state, version.id);
  const completedWork = point ? mulDiv(point.run.requiredWork, point.atBps, 10000, 'ceil') : undefined;
  return { ...anchor, kind: 'character-audit', protocol: suite, evidenceKey: characterTestEvidenceKey(model.companyId, suite),
    casesByStat: { ...CHARACTER_AUDIT_SUITE.casesByStat }, trueStats,
    derivation: characterAuditTerms(model, !version || run?.plan?.inheritedCharter ? { stages: [] } : { completedWork }) };
}

export function characterAuditCounts(cases: readonly EvaluationCase[], counts: CharacterCaseCounts): CharacterCaseCounts {
  let offset = 0;
  return Object.fromEntries(MEASURED_STATS.map(stat => {
    const length = counts[stat], passed = cases.slice(offset, offset + length).filter(item => item.passed).length;
    offset += length;
    return [stat, passed];
  })) as CharacterCaseCounts;
}

export function finishCharacterTest(model: ModelVersion, evaluationId: string, ctx: ModuleContext, admission: CharacterTestAdmission): {
  report: EvaluationReport; result: CharacterTestResult;
} {
  const cases: EvaluationCase[] = [];
  let result: CharacterTestResult;
  if (admission.kind === 'probe') {
    const foundQuirk = !!model.studioQuirk && ctx.random.draw('quirk-probe:' + admission.modelFingerprint) * 10000 < admission.revealChanceBps;
    cases.push({ id: `${admission.protocol}:case-01`, domain: 'conversation', difficultyBps: 10000 - admission.revealChanceBps, passed: foundQuirk });
    result = { kind: 'probe', forecast: admission.forecast, rangeBps: admission.narrowedRangeBps, foundQuirk };
  } else {
    for (const stat of MEASURED_STATS) for (let index = 0; index < admission.casesByStat[stat]; index++) {
      const caseNumber = cases.length + 1;
      const passed = ctx.random.draw(`char:${admission.evidenceKey}:${caseNumber}`) * 10000 < admission.trueStats[stat];
      cases.push({ id: `${admission.protocol}:case-${String(caseNumber).padStart(2, '0')}`, domain: caseDomain[stat], difficultyBps: 0, passed });
    }
    const passedByStat = characterAuditCounts(cases, admission.casesByStat);
    const measuredStats = Object.fromEntries(MEASURED_STATS.map(stat => [stat, mulDiv(passedByStat[stat], 10000, admission.casesByStat[stat])])) as CharacterCaseCounts;
    result = { kind: 'character-audit', forecast: admission.forecast, casesByStat: admission.casesByStat, passedByStat,
      measured: deriveCharacterProfile(measuredStats, admission.derivation) };
  }
  const report: EvaluationReport = { id: 'report-' + evaluationId, companyId: model.companyId, modelId: model.id, week: ctx.week, heldOut: true, suiteId: admission.protocol,
    capabilityBps: { ...model.capabilityBps }, reliabilityBps: model.reliabilityBps, cases, passedCases: cases.filter(item => item.passed).length, basicChatEligible: false };
  return { report, result };
}

export function getCharacterTestReport(state: Readonly<GameState>, reportId: string): CharacterTestResult | null {
  const run = completedEvaluationRun(state, reportId);
  return run ? state.slices.models.characterTests[run.id]?.result ?? null : null;
}

function findCharacterTest(state: Readonly<GameState>, modelId: string, suite: StudioCharacterSuiteId, atWeek: number) {
  const model = state.slices.models.versions[modelId];
  if (!model) return null;
  for (const [runId, test] of Object.entries(state.slices.models.characterTests)) {
    if (test.admission.protocol !== suite || test.admission.modelFingerprint !== model.identityFingerprint || !test.result) continue;
    const report = state.slices.models.reports['report-' + runId];
    if (report?.modelId !== modelId || report.companyId !== model.companyId || report.suiteId !== suite || report.week > atWeek) continue;
    const run = completedEvaluationRun(state, report.id);
    if (!run || run.modelId !== modelId || run.companyId !== model.companyId || run.suiteId !== suite || run.completedWeek !== report.week) continue;
    if (paidPolicyCapabilityBaseline(state, model, test.admission.baselineReportId, report.week)) return { reportId: report.id, result: test.result, admission: test.admission };
  }
  return null;
}

export function getMeasuredCharacterAudit(state: Readonly<GameState>, modelId: string, atWeek = state.week) {
  const test = findCharacterTest(state, modelId, CHARACTER_AUDIT_SUITE.id, atWeek);
  return test?.result.kind === 'character-audit' ? { reportId: test.reportId, ...test.result.measured } : null;
}

/** Runtime effects recompute derived scores with the exact terms this paid audit froze. */
export function paidCharacterAuditEvidence(state: Readonly<GameState>, modelId: string, atWeek = state.week) {
  const test = findCharacterTest(state, modelId, CHARACTER_AUDIT_SUITE.id, atWeek);
  return test?.result.kind === 'character-audit' && test.admission.kind === 'character-audit'
    ? { reportId: test.reportId, measured: test.result.measured, derivation: test.admission.derivation } : null;
}

export function hasMeasuredCharacterProbe(state: Readonly<GameState>, modelId: string, atWeek = state.week): boolean {
  return findCharacterTest(state, modelId, PROBE_SUITE.id, atWeek)?.result.kind === 'probe';
}

export function getModelCharacterView(state: Readonly<GameState>, modelId: string) {
  const model = state.slices.models.versions[modelId];
  if (!model) return null;
  const forecast = characterProfileForModel(model);
  const audit = findCharacterTest(state, modelId, CHARACTER_AUDIT_SUITE.id, state.week), probe = findCharacterTest(state, modelId, PROBE_SUITE.id, state.week);
  return { forecast, rangeBps: probe?.result.kind === 'probe' ? probe.result.rangeBps : model.modelDesign?.studio.characterRangeBps ?? characterRangeBps(forecast),
    measured: audit?.result.kind === 'character-audit' ? audit.result.measured : null, quirk: getRevealedStudioQuirk(model) };
}

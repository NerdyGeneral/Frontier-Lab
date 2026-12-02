import type { EvaluationCase, EvaluationReport, GameState, ModelVersion, Rejection } from '../contracts/types';
import type { WorkloadEvaluationAdmission, WorkloadEvaluationReceipt, WorkloadSliceMeasurement } from '../contracts/workload-evaluation';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import { WORKLOAD_EVALUATION_RULES as RULES, WORKLOAD_EVALUATION_SUITE, WORKLOAD_SLICES } from '../content/workload-evaluation';
import { canonicalStateHash } from '../core/canonical';
import { CONNECTED_COMPANY_CONTENT_VERSION } from '../core/connected-company-version';
import { mulDiv } from '../core/math';
import { advancedScores } from './advanced-skills';
import { BASE_BEHAVIOR } from './lab-planner';
import { FAMILY_SERVING_MULTIPLIER } from './model-design';
import { isCapabilitySuite } from './evaluation-classification';
import { isPaidChallengeReport } from './model-challenges';
import { modelWorkBps } from './model-runtime';
import { policyModelFingerprint } from './policy-holdouts';

export { WORKLOAD_SLICES } from '../content/workload-evaluation';
export type PaidWorkloadReport = EvaluationReport & { workload: WorkloadEvaluationReceipt };
const same = (left: unknown, right: unknown) => canonicalStateHash(left) === canonicalStateHash(right);
export const isWorkloadEvaluationSuite = (suiteId: string | undefined) => suiteId === RULES.suiteId;

/** Display name, evaluation pointer and release status can change independently
 * of paid evidence. Intrinsic skills, policy and operating design cannot. */
export function workloadModelFingerprint(model: ModelVersion): string {
  return canonicalStateHash({ policyIdentity: policyModelFingerprint(model), advanced: advancedScores(model),
    workBps: modelWorkBps(model), modelDesign: model.modelDesign ?? null });
}

export function workloadEvidenceFingerprint(): string {
  return canonicalStateHash({ protocol: RULES.protocol, suiteId: RULES.suiteId, slices: WORKLOAD_SLICES,
    casesPerSlice: RULES.casesPerSlice, safetyReserveCases: RULES.safetyReserveCases,
    difficultyOffsets: [-800, -400, 0, 400, 800], performancePermutation: 17, behaviorPermutation: 13 });
}

/** All models face identical cases and deterministic thresholds. There is no
 * seed, model ID, model name, admission ID or random-stream input to reroll. */
export function workloadEvaluationCases(model: ModelVersion): EvaluationCase[] {
  const behavior = model.behavior ?? BASE_BEHAVIOR;
  return WORKLOAD_SLICES.flatMap((slice, sliceIndex) => Array.from({ length: RULES.casesPerSlice }, (_, index) => {
    const difficultyBps = slice.difficultyBps + [-800, -400, 0, 400, 800][index % 5];
    const skill = mulDiv(model.capabilityBps[slice.domain], slice.domainWeightBps, 10000)
      + mulDiv(model.capabilityBps[slice.supportDomain], 10000 - slice.domainWeightBps, 10000);
    const successBps = mulDiv(Math.max(500, Math.min(9800, 5000 + skill - difficultyBps)), model.reliabilityBps, 10000);
    const performance = ((index * 17 + sliceIndex * 3) % RULES.casesPerSlice) * 250 + 125;
    const response = ((index * 13 + sliceIndex * 7) % RULES.casesPerSlice) * 250 + 125;
    const actualSuccess = performance < successBps;
    const confidentShare = Math.min(10000, mulDiv(behavior.confidentErrorBps, 10000, Math.max(1, 10000 - successBps)));
    const outcome = actualSuccess ? response < behavior.falseRefusalBps ? 'false-refusal' : 'useful'
      : response < confidentShare ? 'confident-error' : 'clarification';
    return { id: `${RULES.suiteId}:case-${String(sliceIndex * RULES.casesPerSlice + index + 1).padStart(2, '0')}`,
      domain: slice.domain, difficultyBps, passed: outcome === 'useful', outcome,
      workload: { sliceId: slice.id, actualSuccess } };
  }));
}

/** These measurements are also the authored runtime workload basis. Buying a
 * report reveals this table; it never changes the model or the measurements. */
export function measureWorkloadSlices(model: ModelVersion): WorkloadSliceMeasurement[] {
  const cases = workloadEvaluationCases(model);
  return WORKLOAD_SLICES.map(slice => {
    const samples = cases.filter(item => item.workload!.sliceId === slice.id);
    const count = (outcome: EvaluationCase['outcome']) => samples.filter(item => item.outcome === outcome).length;
    const actualSuccesses = samples.filter(item => item.workload!.actualSuccess).length;
    const usefulAnswers = count('useful');
    const inputWorkPerRequest = mulDiv(slice.inputTokens * 200 * FAMILY_SERVING_MULTIPLIER[model.family], modelWorkBps(model), 10000);
    const servingWorkPerRequest = mulDiv((slice.inputTokens * 200 + (slice.outputTokens + slice.internalTokens) * 1000)
      * FAMILY_SERVING_MULTIPLIER[model.family], modelWorkBps(model), 10000);
    return { id: slice.id, domain: slice.domain, difficulty: slice.difficulty, sampleCount: samples.length,
      actualSuccesses, technicalErrors: samples.length - actualSuccesses, usefulAnswers, confidentErrors: count('confident-error'),
      falseRefusals: count('false-refusal'), clarifications: count('clarification'),
      qualityBps: mulDiv(usefulAnswers, 10000, samples.length),
      qualityLowerBoundBps: mulDiv(Math.max(0, usefulAnswers - RULES.safetyReserveCases), 10000, samples.length),
      inputWorkPerRequest, servingWorkPerRequest };
  });
}

function paidBaseline(state: Readonly<GameState>, model: ModelVersion, reportId: string, boundaryWeek: number): boolean {
  const report = state.slices.models.reports[reportId];
  if (!report || report.modelId !== model.id || report.companyId !== model.companyId || report.week >= boundaryWeek
    || !isCapabilitySuite(report.suiteId) || !isPaidChallengeReport(state, report, boundaryWeek - 1)
    || !same(report.capabilityBps, model.capabilityBps) || report.reliabilityBps !== model.reliabilityBps) return false;
  const run = Object.values(state.slices.models.evaluationRuns).find(item => item.reportId === report.id);
  const suite = EVALUATION_SUITES.find(item => item.id === (report.suiteId ?? 'basic-conversation-1'));
  return !!run && !!suite && report.id === 'report-' + run.id && run.requiredWork === suite.workCUw && run.requiredStaff === suite.researchStaff;
}

function paidDiscoveryAvailable(state: Readonly<GameState>, companyId: string, boundaryWeek: number): boolean {
  return (state.slices.research.completedByCompany[companyId] ?? []).includes(RULES.researchId)
    && Object.values(state.slices.research.projects).some(project => project.companyId === companyId && project.researchId === RULES.researchId
      && project.status === 'complete' && project.availableWeek !== undefined && project.availableWeek <= boundaryWeek
      && project.id.startsWith('research-') && state.commandReceipts[project.id.slice('research-'.length)]?.status === 'accepted'
      && state.commandReceipts[project.id.slice('research-'.length)]?.week === project.startedWeek
      && state.slices.company.postedFacts[project.id + ':fee'] === true);
}

export function validateWorkloadEvaluationAdmission(state: Readonly<GameState>, companyId: string, modelId: string, boundaryWeek = state.week + 1): Rejection | undefined {
  const reject = (message: string): Rejection => ({ code: 'NOT_READY', message });
  if (state.contentVersion !== CONNECTED_COMPANY_CONTENT_VERSION) return reject('Upgrade this campaign before running workload-slice evaluations.');
  const model = state.slices.models.versions[modelId];
  if (!model || model.companyId !== companyId || model.status === 'checkpoint') return reject('Choose your exact evaluated model for workload-slice testing.');
  if (!paidDiscoveryAvailable(state, companyId, boundaryWeek)) return reject('Complete paid Workload-slice evaluation research (R1B) and wait for it to become available.');
  if (!Object.values(state.slices.models.reports).some(report => paidBaseline(state, model, report.id, boundaryWeek)))
    return reject('Finish a paid capability evaluation of this exact model before testing workload slices. Scenario and diagnostic reports do not qualify.');
}

export function createWorkloadEvaluationAdmission(state: Readonly<GameState>, companyId: string, modelId: string, boundaryWeek = state.week + 1): WorkloadEvaluationAdmission | null {
  if (validateWorkloadEvaluationAdmission(state, companyId, modelId, boundaryWeek)) return null;
  const model = state.slices.models.versions[modelId];
  const baseline = Object.values(state.slices.models.reports).filter(report => paidBaseline(state, model, report.id, boundaryWeek))
    .sort((a, b) => a.week - b.week || a.id.localeCompare(b.id))[0];
  return { protocol: RULES.protocol, suiteId: RULES.suiteId, evidenceFingerprint: workloadEvidenceFingerprint(),
    modelFingerprint: workloadModelFingerprint(model), baselineReportId: baseline.id, admittedWeek: boundaryWeek };
}

export function createWorkloadEvaluationReceipt(model: ModelVersion, admission: WorkloadEvaluationAdmission): WorkloadEvaluationReceipt {
  return { ...admission, totalCases: WORKLOAD_EVALUATION_SUITE.cases, minimumCasesPerSlice: RULES.minimumCasesPerSlice,
    safetyReserveCases: RULES.safetyReserveCases, slices: measureWorkloadSlices(model) };
}

/** Exact report selection never falls back to a newer or different candidate.
 * Evidence has no arbitrary age expiry: staleness means changed intrinsic inputs
 * or a different protocol, not the passage of an otherwise unchanged week. */
export function workloadReportRejection(state: Readonly<GameState>, reportId: string, companyId: string, atWeek = state.week): string | null {
  if (state.contentVersion !== CONNECTED_COMPANY_CONTENT_VERSION) return 'Workload-slice evidence is unavailable under this campaign’s historical rules.';
  const report = state.slices.models.reports[reportId];
  if (!report) return 'The selected workload-slice report is unavailable. Choose an exact saved report.';
  if (report.companyId !== companyId) return 'The selected workload-slice report belongs to another company.';
  if (!isWorkloadEvaluationSuite(report.suiteId) || !report.workload) return 'Choose a completed Workload slices report, not a capability or scenario report.';
  if (report.scenarioStart || !report.heldOut) return 'Scenario evidence cannot authorize calibrated routing.';
  if (report.week > atWeek) return 'The selected workload-slice report is not available at this week’s decision boundary.';
  const model = state.slices.models.versions[report.modelId];
  if (!model || model.companyId !== companyId || report.workload.modelFingerprint !== workloadModelFingerprint(model)) return 'The report no longer matches the exact model’s skills, policy, or operating design.';
  if (report.workload.protocol !== RULES.protocol || report.workload.suiteId !== RULES.suiteId
    || report.workload.evidenceFingerprint !== workloadEvidenceFingerprint()) return 'The selected report uses a different workload evidence protocol.';
  const runs = Object.values(state.slices.models.evaluationRuns).filter(run => run.reportId === report.id);
  const run = runs[0];
  if (runs.length !== 1 || !run || run.modelId !== model.id || run.companyId !== companyId || run.suiteId !== RULES.suiteId
    || run.status !== 'complete' || run.completedWeek !== report.week || run.requiredWork !== WORKLOAD_EVALUATION_SUITE.workCUw
    || run.requiredStaff !== WORKLOAD_EVALUATION_SUITE.researchStaff || run.completedWork !== run.requiredWork || run.completedStaff !== run.requiredStaff
    || report.id !== 'report-' + run.id || !isPaidChallengeReport(state, report, atWeek)) return 'The report needs one completed, paid evaluation with its full compute and research work.';
  const admission = createWorkloadEvaluationAdmission(state, companyId, model.id, run.startedWeek);
  if (!admission || !same(run.workload, admission)) return 'The report lost its paid baseline or frozen research admission.';
  const expected = createWorkloadEvaluationReceipt(model, admission);
  if (!same(report.workload, expected) || !same(report.cases, workloadEvaluationCases(model))
    || report.passedCases !== expected.slices.reduce((sum, slice) => sum + slice.usefulAnswers, 0)
    || report.basicChatEligible !== false || !same(report.capabilityBps, model.capabilityBps) || report.reliabilityBps !== model.reliabilityBps)
    return 'The workload sample counts, outcomes, routing score, or measured costs no longer match the immutable paid evidence.';
  return null;
}

export function getPaidWorkloadReport(state: Readonly<GameState>, reportId: string, companyId: string, atWeek = state.week): PaidWorkloadReport | null {
  return workloadReportRejection(state, reportId, companyId, atWeek) ? null : state.slices.models.reports[reportId] as PaidWorkloadReport;
}

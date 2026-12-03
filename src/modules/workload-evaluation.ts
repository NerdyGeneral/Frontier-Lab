import type { EvaluationCase, EvaluationReport, GameState, ModelVersion, Rejection } from '../contracts/types';
import type { ModelDesignReceipt } from '../contracts/model-design';
import type { WorkloadEvaluationAdmission, WorkloadEvaluationReceipt, WorkloadSliceMeasurement } from '../contracts/workload-evaluation';
import { WORKLOAD_EVALUATION_RULES as RULES, WORKLOAD_EVALUATION_SUITE, WORKLOAD_SLICES } from '../content/workload-evaluation';
import { canonicalStateHash, canonicalEqual, rememberFor } from '../core/canonical';
import { mulDiv } from '../core/math';
import { advancedScores } from './advanced-skills';
import { BASE_BEHAVIOR } from './lab-planner';
import { FAMILY_SERVING_MULTIPLIER } from './model-design';
import { isCapabilitySuite } from './evaluation-classification';
import { isPaidChallengeReport } from './model-challenges';
import { modelWorkBps } from './model-runtime';
import { alpha6CurriculumFingerprintTerms } from './studio-curriculum';
import { studioDesignEvidenceChoices } from './studio-design-evidence';
import { completedEvaluationRun, policyModelFingerprint } from './policy-holdouts';

export { WORKLOAD_SLICES } from '../content/workload-evaluation';
export type PaidWorkloadReport = EvaluationReport & { workload: WorkloadEvaluationReceipt };
const same = (left: unknown, right: unknown) => canonicalEqual(left, right);
export const isWorkloadEvaluationSuite = (suiteId: string | undefined) => suiteId === RULES.suiteId;

/** Display name, evaluation pointer and release status can change independently
 * of paid evidence. Intrinsic skills, policy and operating design cannot. */
export function workloadModelFingerprint(model: ModelVersion): string {
  const modelDesign = model.modelDesign ? workloadDesignTerms(model.modelDesign) : null;
  return canonicalStateHash({ policyIdentity: policyModelFingerprint(model), advanced: advancedScores(model), workBps: modelWorkBps(model), modelDesign });
}

/** Historical evidence keeps the operating design that the original workload protocol hashed.
 * Neutral fields added to those designs by migration do not cool a paid routing cache. */
function workloadDesignTerms(design: ModelDesignReceipt): unknown {
  const { experimental, transfer, overTraining, retrievalNative, ...priorStudio } = design.studio;
  const options = design.spec;
  if (experimental?.length || transfer || overTraining || retrievalNative || options.run.overTraining
    || options.architecture.retrievalNative || options.architecture.transferFromModelId) return design;
  const priorDesign = { ...design, spec: { ...options, ...studioDesignEvidenceChoices(options) }, studio: priorStudio };
  if (design.spec.character.version !== 1 || design.spec.character.charter !== null || design.studio.charter !== null
    || design.studio.charterTerms !== null || design.studio.characterForecast !== null
    || design.studio.characterRangeBps !== null) return priorDesign;
  const { version: characterVersion, cautionBps } = design.spec.character;
  const spec = { ...priorDesign.spec, character: { version: characterVersion, cautionBps } };
  const { version, effects, stages: receipts, effectiveBudgetCUw, run, parentLossBps, architecture, compression } = design.studio;
  const studio = { version, effects, effectiveBudgetCUw, run, parentLossBps, architecture };
  const curriculum = alpha6CurriculumFingerprintTerms(design.spec.curriculum);
  if (!curriculum || compression !== null) return { ...design, spec, studio: { ...studio, stages: receipts, compression } };
  const stages = receipts.map((stage, index) => ({
    ...curriculum.stages[index], startWork: stage.startWork, endWork: stage.endWork, learnWeightBps: stage.learnWeightBps,
    kBps: stage.kBps, evidenceBps: stage.evidenceBps, targetDeltaBps: stage.targetDeltaBps, reliabilityDeltaBps: stage.reliabilityDeltaBps,
    behaviorBps: { falseRefusalBps: stage.behaviorBps.falseRefusalBps, unsafeComplianceBps: stage.behaviorBps.unsafeComplianceBps },
  }));
  return { ...design, spec: { ...spec, curriculum }, studio: { ...studio, stages } };
}

/** Workload evidence protocols this build reads: the protocol number, and the fingerprint of the
 * slice table and case layout a report was measured with. A report keeps its own measurements,
 * so a slice change does not retire it. When the slice table changes, add the new fingerprint
 * here and keep the old ones (a test fails until the current one is listed). */
export const SUPPORTED_WORKLOAD_PROTOCOLS: readonly number[] = [1];
export const SUPPORTED_WORKLOAD_EVIDENCE_FINGERPRINTS: readonly string[] = [
  '58f1fd51', // 1.0.0-alpha.1 to 1.0.0-alpha.3 slice table
];
const isSupportedWorkloadEvidence = (fingerprint: string) => SUPPORTED_WORKLOAD_EVIDENCE_FINGERPRINTS.includes(fingerprint) || fingerprint === workloadEvidenceFingerprint();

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
  // The run finished the work it was charged when it began; today's suite cost is not compared.
  return !!completedEvaluationRun(state, report.id);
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
    modelFingerprint: workloadModelFingerprint(model), identityFingerprint: model.identityFingerprint, baselineReportId: baseline.id, admittedWeek: boundaryWeek };
}

const ADMISSION_KEYS = ['admittedWeek', 'baselineReportId', 'evidenceFingerprint', 'identityFingerprint', 'modelFingerprint', 'protocol', 'suiteId'];
const RECEIPT_KEYS = [...ADMISSION_KEYS, 'minimumCasesPerSlice', 'safetyReserveCases', 'slices', 'totalCases'].sort();
const DOMAINS = ['conversation', 'documents', 'coding', 'tools'];
const count = (value: unknown, max = Number.MAX_SAFE_INTEGER): boolean => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
const admissionOf = (receipt: WorkloadEvaluationAdmission): WorkloadEvaluationAdmission => ({ protocol: receipt.protocol, suiteId: receipt.suiteId,
  evidenceFingerprint: receipt.evidenceFingerprint, modelFingerprint: receipt.modelFingerprint, identityFingerprint: receipt.identityFingerprint,
  baselineReportId: receipt.baselineReportId, admittedWeek: receipt.admittedWeek });

/** The saved admission of a workload run: a supported protocol, the model's stored identity, and
 * a paid capability baseline finished before the run began. The paid discovery is checked as it
 * was saved. The admission is not rebuilt from today's rules. */
export function workloadAdmissionRejection(state: Readonly<GameState>, model: ModelVersion, admission: WorkloadEvaluationAdmission | undefined, startedWeek: number): string | null {
  if (!admission || typeof admission !== 'object' || Object.keys(admission).sort().join() !== ADMISSION_KEYS.join()) return 'The report lost its paid baseline or frozen research admission.';
  if (!SUPPORTED_WORKLOAD_PROTOCOLS.includes(admission.protocol) || admission.suiteId !== RULES.suiteId
    || !isSupportedWorkloadEvidence(admission.evidenceFingerprint)) return 'The selected report uses a different workload evidence protocol.';
  if (typeof admission.modelFingerprint !== 'string' || admission.identityFingerprint !== model.identityFingerprint) return 'The report no longer matches the exact model’s skills, policy, or operating design.';
  if (admission.admittedWeek !== startedWeek || !paidDiscoveryAvailable(state, model.companyId, startedWeek)
    || !paidBaseline(state, model, admission.baselineReportId, startedWeek)) return 'The report lost its paid baseline or frozen research admission.';
  return null;
}

/** The saved measurements reconcile with the saved cases: each slice's counts and scores follow
 * from its own cases and the reserve stored with the report. Measured costs are history and are
 * checked only for bounds. The cases are not generated again. */
export function workloadMeasurementsRejection(report: EvaluationReport, receipt: WorkloadEvaluationReceipt): string | null {
  const mismatch = 'The workload sample counts, outcomes, routing score, or measured costs no longer match the immutable paid evidence.';
  const cases = report.cases, slices = receipt.slices;
  if (!Array.isArray(cases) || !Array.isArray(slices) || cases.length === 0 || slices.length === 0 || receipt.totalCases !== cases.length
    || !count(receipt.minimumCasesPerSlice) || !count(receipt.safetyReserveCases)) return mismatch;
  const bySlice = new Map<string, EvaluationCase[]>();
  for (const [index, item] of cases.entries()) {
    const evidence = item.workload;
    if (item.id !== `${RULES.suiteId}:case-${String(index + 1).padStart(2, '0')}` || !evidence || typeof evidence.actualSuccess !== 'boolean'
      || !count(item.difficultyBps, 10000) || item.holdout !== undefined || item.policy !== undefined
      || !(evidence.actualSuccess ? ['useful', 'false-refusal'] : ['confident-error', 'clarification']).includes(item.outcome ?? '')
      || item.passed !== (item.outcome === 'useful')) return mismatch;
    (bySlice.get(evidence.sliceId) ?? bySlice.set(evidence.sliceId, []).get(evidence.sliceId)!).push(item);
  }
  if (new Set(slices.map(slice => slice.id)).size !== slices.length || bySlice.size !== slices.length) return mismatch;
  for (const slice of slices) {
    const samples = bySlice.get(slice.id), outcome = (value: EvaluationCase['outcome']) => samples!.filter(item => item.outcome === value).length;
    if (!samples || !DOMAINS.includes(slice.domain) || !['routine', 'demanding'].includes(slice.difficulty) || slice.id !== `${slice.domain}-${slice.difficulty}`
      || samples.some(item => item.domain !== slice.domain) || slice.sampleCount !== samples.length || slice.sampleCount < receipt.minimumCasesPerSlice) return mismatch;
    const actualSuccesses = samples.filter(item => item.workload!.actualSuccess).length, usefulAnswers = outcome('useful');
    if (slice.actualSuccesses !== actualSuccesses || slice.technicalErrors !== samples.length - actualSuccesses || slice.usefulAnswers !== usefulAnswers
      || slice.confidentErrors !== outcome('confident-error') || slice.falseRefusals !== outcome('false-refusal') || slice.clarifications !== outcome('clarification')
      || slice.qualityBps !== mulDiv(usefulAnswers, 10000, samples.length)
      || slice.qualityLowerBoundBps !== mulDiv(Math.max(0, usefulAnswers - receipt.safetyReserveCases), 10000, samples.length)
      || !count(slice.inputWorkPerRequest) || !count(slice.servingWorkPerRequest) || slice.inputWorkPerRequest === 0
      || slice.inputWorkPerRequest > slice.servingWorkPerRequest) return mismatch;
  }
  if (report.passedCases !== slices.reduce((sum, slice) => sum + slice.usefulAnswers, 0)) return mismatch;
  return null;
}

export function createWorkloadEvaluationReceipt(model: ModelVersion, admission: WorkloadEvaluationAdmission): WorkloadEvaluationReceipt {
  return { ...admission, totalCases: WORKLOAD_EVALUATION_SUITE.cases, minimumCasesPerSlice: RULES.minimumCasesPerSlice,
    safetyReserveCases: RULES.safetyReserveCases, slices: measureWorkloadSlices(model) };
}

/** Exact report selection never falls back to a newer or different candidate.
 * Evidence has no arbitrary age expiry: staleness means a changed model identity or an
 * unsupported protocol, not the passage of an otherwise unchanged week or a later change to
 * the slice table, suite cost or measurement formulas.
 * The cases are not generated again: the saved measurements must reconcile with the saved
 * cases, which is remembered per report on a frozen snapshot. */
export function workloadReportRejection(state: Readonly<GameState>, reportId: string, companyId: string, atWeek = state.week): string | null {
  const report = state.slices.models.reports[reportId];
  if (!report) return 'The selected workload-slice report is unavailable. Choose an exact saved report.';
  if (report.companyId !== companyId) return 'The selected workload-slice report belongs to another company.';
  if (!isWorkloadEvaluationSuite(report.suiteId) || !report.workload) return 'Choose a completed Workload slices report, not a capability or scenario report.';
  if (report.scenarioStart || !report.heldOut) return 'Scenario evidence cannot authorize calibrated routing.';
  if (report.week > atWeek) return 'The selected workload-slice report is not available at this week’s decision boundary.';
  const model = state.slices.models.versions[report.modelId];
  if (!model || model.companyId !== companyId || report.workload.identityFingerprint !== model.identityFingerprint
    || !same(report.capabilityBps, model.capabilityBps) || report.reliabilityBps !== model.reliabilityBps) return 'The report no longer matches the exact model’s skills, policy, or operating design.';
  if (!SUPPORTED_WORKLOAD_PROTOCOLS.includes(report.workload.protocol) || report.workload.suiteId !== RULES.suiteId
    || !isSupportedWorkloadEvidence(report.workload.evidenceFingerprint)) return 'The selected report uses a different workload evidence protocol.';
  const run = completedEvaluationRun(state, report.id);
  if (!run || run.modelId !== model.id || run.companyId !== companyId || run.suiteId !== RULES.suiteId
    || run.completedWeek !== report.week || !isPaidChallengeReport(state, report, atWeek)) return 'The report needs one completed, paid evaluation with its full compute and research work.';
  const admission = workloadAdmissionRejection(state, model, run.workload, run.startedWeek);
  if (admission) return admission;
  if (!same(admissionOf(report.workload), run.workload)) return 'The report lost its paid baseline or frozen research admission.';
  if (report.basicChatEligible !== false || Object.keys(report.workload).sort().join() !== RECEIPT_KEYS.join())
    return 'The workload sample counts, outcomes, routing score, or measured costs no longer match the immutable paid evidence.';
  return rememberFor(report, 'workload-measurements', () => workloadMeasurementsRejection(report, report.workload!));
}

export function getPaidWorkloadReport(state: Readonly<GameState>, reportId: string, companyId: string, atWeek = state.week): PaidWorkloadReport | null {
  return workloadReportRejection(state, reportId, companyId, atWeek) ? null : state.slices.models.reports[reportId] as PaidWorkloadReport;
}

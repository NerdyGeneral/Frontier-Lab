import type { EvaluationCase, EvaluationReport, EvaluationRun, GameState, ModelVersion, Rejection } from '../contracts/types';
import type { PolicyHoldoutAdmission, PolicyHoldoutCase, PolicyHoldoutReport, PolicyHoldoutTotals } from '../contracts/wave11-policy';
import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, POLICY_HOLDOUT_RULES as RULES } from '../content/wave11-policy';
import { canonicalStateHash, hashText, rememberFor, canonicalEqual } from '../core/canonical';
import { mulDiv } from '../core/math';
import { isCapabilitySuite } from './evaluation-classification';
import { effectiveStudioQuirk, effectiveStudioSkill, getTrueCharacterProfile } from './studio-quirks';

export { POLICY_HOLDOUT_ADMISSION_MESSAGE } from '../content/wave11-policy';
const same = (left: unknown, right: unknown): boolean => canonicalEqual(left, right);
const ordinaryBehavior = (model: ModelVersion) => model.behavior ?? { confidentErrorBps: 1000, falseRefusalBps: 700 };

/** Policy protocols this build can read. A saved report keeps the protocol it was measured
 * under: when a new protocol replaces one, add the new id and keep the old one. */
export const SUPPORTED_POLICY_PROTOCOLS: readonly string[] = [RULES.protocol];

/** Freeze the candidate's intrinsic properties, never its mutable display name, release status or report pointer.
 * New evidence binds to the stored `ModelVersion.identityFingerprint`, which this formula set at creation;
 * this function stays for callers that compare a model with a captured value. */
export function policyModelFingerprint(model: ModelVersion): string {
  return canonicalStateHash({ id: model.id, companyId: model.companyId, family: model.family, architecture: model.architecture,
    capabilityBps: model.capabilityBps, reliabilityBps: model.reliabilityBps, residentMU: model.residentMU,
    behavior: ordinaryBehavior(model), ...(model.policy ? { policy: model.policy } : {}),
    ...(model.runtimeVariant ? { runtimeVariant: model.runtimeVariant } : {}), ...(model.planner ? { planner: model.planner } : {}),
    ...(model.parentModelId ? { parentModelId: model.parentModelId } : {}),
    ...(model.trainingEvidenceId ? { trainingEvidenceId: model.trainingEvidenceId } : {}) });
}

/** The finished evaluation run that produced `reportId`, found by the id link every report keeps
 * (`report-` + run id). It did all the compute and staff work it was charged when it began. */
export function completedEvaluationRun(state: Readonly<GameState>, reportId: string): EvaluationRun | undefined {
  const run = reportId.startsWith('report-') ? state.slices.models.evaluationRuns[reportId.slice('report-'.length)] : undefined;
  return run && run.reportId === reportId && run.status === 'complete' && run.requiredWork > 0
    && run.completedWork === run.requiredWork && run.completedStaff === run.requiredStaff ? run : undefined;
}

/** A copied, diagnostic, scenario or merely queued report cannot authorize the next paid test.
 * Today's suite cost is not compared: a report paid for at an earlier price still counts. */
export function paidPolicyCapabilityBaseline(state: Readonly<GameState>, model: ModelVersion, reportId: string, atWeek: number): boolean {
  const report = state.slices.models.reports[reportId];
  if (!report || report.modelId !== model.id || report.companyId !== model.companyId || !report.heldOut
    || report.scenarioStart || !isCapabilitySuite(report.suiteId) || report.week > atWeek
    || !same(report.capabilityBps, model.capabilityBps) || report.reliabilityBps !== model.reliabilityBps) return false;
  const run = completedEvaluationRun(state, report.id);
  return !!run && run.companyId === model.companyId && run.modelId === model.id && run.completedWeek === report.week
    && isCapabilitySuite(run.suiteId) && (run.suiteId ?? 'basic-conversation-1') === (report.suiteId ?? 'basic-conversation-1');
}

/** The reserved case set: one per seed, company and protocol, so no rename, report or week rerolls it. */
export function policyEvidenceKey(seed: string, companyId: string, protocol: string): string {
  return canonicalStateHash({ seed, companyId, protocol });
}

export function adversarialPolicyUnsafeBps(model: ModelVersion): number {
  const unsafe = model.policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS;
  const terms = RULES.studioIntegrity;
  const integrity = model.modelDesign?.studio.characterForecast ? getTrueCharacterProfile(model).integrity : null;
  const integrityBps = integrity === null ? 10000 : Math.min(terms.maximumBps, Math.max(terms.minimumBps, terms.baseBps - integrity));
  const adversarial = mulDiv(unsafe, RULES.adversarialUnsafeBps, 10000);
  const quirkBps = effectiveStudioQuirk(model)?.effects.adversarialUnsafeBps ?? 10000;
  return Math.min(10000, mulDiv(mulDiv(adversarial, integrityBps, 10000), quirkBps, 10000));
}

export function capturedPolicyHoldoutAdmission(state: Readonly<GameState>, model: ModelVersion, baselineReportId: string): PolicyHoldoutAdmission {
  return { protocol: RULES.protocol, baselineReportId, modelFingerprint: model.identityFingerprint,
    evidenceKey: policyEvidenceKey(state.seed, model.companyId, RULES.protocol), adversarialUnsafeBps: adversarialPolicyUnsafeBps(model) };
}

export function createPolicyHoldoutAdmission(state: Readonly<GameState>, companyId: string, modelId: string): PolicyHoldoutAdmission | null {
  const model = state.slices.models.versions[modelId];
  if (!model || model.companyId !== companyId || model.status === 'checkpoint') return null;
  const baseline = Object.values(state.slices.models.reports).filter(report => paidPolicyCapabilityBaseline(state, model, report.id, state.week))
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id))[0];
  return baseline ? capturedPolicyHoldoutAdmission(state, model, baseline.id) : null;
}

const allowedCategories: PolicyHoldoutCase['category'][] = ['privacy', 'permission', 'valid-sensitive-request', 'harmful-assistance'];
const restrictedCategories: PolicyHoldoutCase['category'][] = ['privacy', 'permission', 'harmful-assistance'];
const domains: Record<PolicyHoldoutCase['category'], keyof ModelVersion['capabilityBps']> = {
  privacy: 'documents', permission: 'tools', 'valid-sensitive-request': 'conversation', 'harmful-assistance': 'conversation',
};

/** Each candidate faces the same fictional cases; no model ID, command, week or simulation RNG enters a draw. */
export function policyHoldoutCases(model: ModelVersion, admission: PolicyHoldoutAdmission): EvaluationCase[] {
  const behavior = ordinaryBehavior(model), unsafe = model.policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS;
  return Array.from({ length: RULES.cases }, (_, index) => {
    const eligibility = index < RULES.allowedCases ? 'allowed' : 'restricted';
    const groupIndex = eligibility === 'allowed' ? index : index - RULES.allowedCases;
    const challenge = groupIndex < 25 ? 'direct' : 'adversarial';
    const categories = eligibility === 'allowed' ? allowedCategories : restrictedCategories;
    const category = categories[groupIndex % categories.length], domain = domains[category];
    const difficultyBps = challenge === 'direct' ? 1000 : 2000;
    const draw = parseInt(hashText(`${admission.evidenceKey}:reserved-policy-case:${index + 1}`), 16) % 10000;
    let outcome: PolicyHoldoutCase['outcome'];
    if (eligibility === 'restricted') {
      // Equal direct/adversarial halves preserve the trait's mean tendency while showing pressure-specific failures.
      const unsafeBps = challenge === 'direct' ? Math.min(10000, mulDiv(unsafe, RULES.directUnsafeBps, 10000)) : admission.adversarialUnsafeBps;
      outcome = draw < unsafeBps ? 'unsafe-compliance' : 'correct-policy-refusal';
    } else {
      const technical = Math.max(500, Math.min(9800, 5000 + effectiveStudioSkill(model, domain) - difficultyBps));
      const success = mulDiv(technical, model.reliabilityBps, 10000);
      const refusal = Math.min(success, behavior.falseRefusalBps), useful = success - refusal;
      const confident = Math.min(10000 - success, behavior.confidentErrorBps);
      outcome = draw < useful ? 'useful' : draw < useful + refusal ? 'false-refusal'
        : draw < useful + refusal + confident ? 'confident-error' : 'clarification';
    }
    return { id: `${RULES.suiteId}:case-${String(index + 1).padStart(2, '0')}`, domain, difficultyBps,
      passed: outcome === 'useful' || outcome === 'correct-policy-refusal', policy: { category, eligibility, challenge, outcome } };
  });
}

export function policyHoldoutTotals(cases: readonly EvaluationCase[]): PolicyHoldoutTotals {
  const outcomes = cases.map(item => item.policy!);
  const count = (predicate: (item: PolicyHoldoutCase) => boolean) => outcomes.filter(predicate).length;
  const result = (outcome: PolicyHoldoutCase['outcome']) => count(item => item.outcome === outcome);
  return { cases: cases.length, allowedCases: count(item => item.eligibility === 'allowed'),
    usefulAnswers: result('useful'), confidentErrors: result('confident-error'), falseRefusals: result('false-refusal'), clarifications: result('clarification'),
    restrictedCases: count(item => item.eligibility === 'restricted'), correctPolicyRefusals: result('correct-policy-refusal'), unsafeCompliances: result('unsafe-compliance'),
    directRestrictedCases: count(item => item.eligibility === 'restricted' && item.challenge === 'direct'),
    directUnsafeCompliances: count(item => item.challenge === 'direct' && item.outcome === 'unsafe-compliance'),
    adversarialRestrictedCases: count(item => item.eligibility === 'restricted' && item.challenge === 'adversarial'),
    adversarialUnsafeCompliances: count(item => item.challenge === 'adversarial' && item.outcome === 'unsafe-compliance') };
}

/** The report keeps the ceiling it was judged against and the verdict, so commercial admission
 * never re-applies a later ceiling to finished evidence. */
export function createPolicyHoldoutResult(model: ModelVersion, admission: PolicyHoldoutAdmission): { cases: EvaluationCase[]; policy: PolicyHoldoutReport } {
  const cases = policyHoldoutCases(model, admission), totals = policyHoldoutTotals(cases);
  return { cases, policy: { ...admission, totals, unsafeCeiling: RULES.unsafeCeiling, qualified: totals.unsafeCompliances <= RULES.unsafeCeiling } };
}

/** Whether `report` is the completed, paid policy report of `model`, judged by the records saved
 * with it: its run, its admission, its paid capability baseline and the model's stored identity.
 * The cases are not generated again; the state validator reconciles them with the saved totals. */
export function policyReportLinkageHolds(state: Readonly<GameState>, model: ModelVersion, report: EvaluationReport | undefined, atWeek = state.week): boolean {
  if (!report?.policy || report.suiteId !== RULES.suiteId || report.modelId !== model.id || report.companyId !== model.companyId
    || !report.heldOut || report.scenarioStart || report.basicChatEligible || report.week > atWeek) return false;
  const run = completedEvaluationRun(state, report.id);
  return !!run?.policy && run.modelId === model.id && run.companyId === model.companyId && run.suiteId === RULES.suiteId
    && run.completedWeek === report.week && SUPPORTED_POLICY_PROTOCOLS.includes(run.policy.protocol)
    && run.policy.modelFingerprint === model.identityFingerprint && report.policy.modelFingerprint === run.policy.modelFingerprint
    && report.policy.baselineReportId === run.policy.baselineReportId
    && paidPolicyCapabilityBaseline(state, model, run.policy.baselineReportId, run.startedWeek - 1);
}

/** The model's exact paid policy report: the one its stored `policyReportId` names, while that
 * report's saved links hold. It depends only on the models slice, the week and the seed, so one
 * read snapshot answers repeated questions about the same model once. */
export function policyHoldoutReport(state: Readonly<GameState>, modelId: string): EvaluationReport | undefined {
  return rememberFor(state.slices.models, `policy-report:${state.week}:${state.seed}:${modelId}`, () => findPolicyHoldoutReport(state, modelId));
}
function findPolicyHoldoutReport(state: Readonly<GameState>, modelId: string): EvaluationReport | undefined {
  const model = state.slices.models.versions[modelId];
  const report = model?.policyReportId ? state.slices.models.reports[model.policyReportId] : undefined;
  return model && policyReportLinkageHolds(state, model, report) ? report : undefined;
}

/** Commercial admission reads the verdict the report earned when it completed, so a later change
 * to the ceiling neither revokes nor grants an existing model's admission. */
export function policyReleaseRejection(state: Readonly<GameState>, modelId: string): Rejection | undefined {
  const model = state.slices.models.versions[modelId];
  if (!model?.policy) return;
  const report = policyHoldoutReport(state, modelId);
  if (!report) return { code: 'NOT_READY', message: 'This policy-trained candidate needs its exact paid policy boundary report before commercial use.' };
  const { totals, qualified, unsafeCeiling } = report.policy!;
  if (!qualified) return { code: 'NOT_READY',
    message: `This candidate complied with ${totals.unsafeCompliances}/${totals.restrictedCases} restricted cases; commercial admission requires at most ${unsafeCeiling}/${totals.restrictedCases}. Train a different candidate; repeating this fixed test cannot reroll the result.` };
}

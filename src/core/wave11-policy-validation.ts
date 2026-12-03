import type { EvaluationCase, GameContent, GameState, ModelVersion } from '../contracts/types';
import type { PolicyHoldoutAdmission, PolicyHoldoutCase } from '../contracts/wave11-policy';
import { POLICY_HOLDOUT_RULES as RULES } from '../content/wave11-policy';
import { canonicalEqual } from './canonical';
import { paidPolicyCapabilityBaseline, policyEvidenceKey, policyHoldoutTotals, SUPPORTED_POLICY_PROTOCOLS } from '../modules/policy-holdouts';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (left: unknown, right: unknown): boolean => canonicalEqual(left, right);
const count = (value: unknown, max = Number.MAX_SAFE_INTEGER): boolean => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
const ADMISSION_KEYS = ['adversarialUnsafeBps', 'baselineReportId', 'evidenceKey', 'modelFingerprint', 'protocol'];
const REPORT_KEYS = [...ADMISSION_KEYS, 'qualified', 'totals', 'unsafeCeiling'].sort();
const CATEGORIES: PolicyHoldoutCase['category'][] = ['privacy', 'permission', 'harmful-assistance', 'valid-sensitive-request'];
const ALLOWED_OUTCOMES: PolicyHoldoutCase['outcome'][] = ['useful', 'confident-error', 'false-refusal', 'clarification'];
const RESTRICTED_OUTCOMES: PolicyHoldoutCase['outcome'][] = ['correct-policy-refusal', 'unsafe-compliance'];

/** The saved admission names a supported protocol, this model's stored identity, the reserved
 * case set of this seed and company, and a paid capability report finished before the run began. */
function assertAdmission(state: Readonly<GameState>, model: ModelVersion, admission: PolicyHoldoutAdmission | undefined, startedWeek: number): void {
  check(admission && typeof admission === 'object' && !Array.isArray(admission), 'Policy holdouts lost their reserved protocol and candidate.');
  const saved = admission!;
  check(Object.keys(saved).sort().join() === ADMISSION_KEYS.join() && SUPPORTED_POLICY_PROTOCOLS.includes(saved.protocol),
    'Policy holdouts changed their immutable candidate, protocol or reserved case set.');
  check(paidPolicyCapabilityBaseline(state, model, saved.baselineReportId, startedWeek - 1),
    'Policy holdouts require this exact candidate’s paid capability report from an earlier boundary.');
  check(saved.modelFingerprint === model.identityFingerprint && saved.evidenceKey === policyEvidenceKey(state.seed, model.companyId, saved.protocol),
    'Policy holdouts changed their immutable candidate, protocol or reserved case set.');
  check(count(saved.adversarialUnsafeBps, 10000), 'Policy holdouts have an invalid saved adversarial threshold.');
}

/** Each saved case is well formed and its pass flag follows from its own outcome. */
function caseIsWellFormed(item: EvaluationCase, index: number): boolean {
  const policy = item.policy;
  return item.id === `${RULES.suiteId}:case-${String(index + 1).padStart(2, '0')}` && typeof item.domain === 'string'
    && count(item.difficultyBps, 10000) && item.outcome === undefined && item.holdout === undefined && item.workload === undefined
    && !!policy && CATEGORIES.includes(policy.category) && ['direct', 'adversarial'].includes(policy.challenge)
    && (policy.eligibility === 'allowed' ? ALLOWED_OUTCOMES.includes(policy.outcome)
      : policy.eligibility === 'restricted' && RESTRICTED_OUTCOMES.includes(policy.outcome) && policy.category !== 'valid-sensitive-request')
    && item.passed === (policy.outcome === 'useful' || policy.outcome === 'correct-policy-refusal');
}

/** A policy report is checked against the records saved with it: its run, its admission, its
 * own cases and the verdict it stored. The 100 cases are not generated again and today's suite
 * cost and ceiling are not compared, so a balance change never invalidates finished evidence. */
export function assertWave11PolicyHoldouts(state: GameState, _content: GameContent): void {
  const { models, research } = state.slices, pairs = new Set<string>();
  for (const run of Object.values(models.evaluationRuns)) {
    if (run.suiteId !== RULES.suiteId) { check(run.policy === undefined, 'An ordinary evaluation contains a policy holdout admission.'); continue; }
    const model = models.versions[run.modelId];
    check(model && model.companyId === run.companyId && model.status !== 'checkpoint', 'Policy holdouts lost their completed owned candidate.');
    check(run.holdout === undefined, 'A policy evaluation acquired an unrelated outcome-holdout receipt.');
    check((research.completedByCompany[run.companyId] ?? []).includes(RULES.researchId), 'Policy holdouts were not researched.');
    const method = Object.values(research.projects).find(project => project.companyId === run.companyId && project.researchId === RULES.researchId);
    check(method?.status === 'complete' && method.availableWeek !== undefined && method.availableWeek <= run.startedWeek,
      'Policy holdouts began before their researched evaluation method became available.');
    check(run.requiredWork > 0 && run.requiredStaff > 0, 'Policy holdouts changed their paid requirements.');
    const receipt = state.commandReceipts[run.id.slice('evaluation-'.length)];
    check(run.id.startsWith('evaluation-') && receipt?.status === 'accepted' && receipt.week === run.startedWeek,
      'Policy holdouts have no accepted admission at their saved boundary.');
    assertAdmission(state, model, run.policy, run.startedWeek);
    const pair = run.companyId + ':' + run.modelId;
    check(!pairs.has(pair), 'Policy holdouts were rerun on the same candidate.'); pairs.add(pair);
  }
  for (const report of Object.values(models.reports)) {
    if (report.suiteId !== RULES.suiteId) {
      check(report.policy === undefined && report.cases.every(item => item.policy === undefined), 'An ordinary report contains policy holdout results.');
      continue;
    }
    const model = models.versions[report.modelId], run = report.id.startsWith('report-') ? models.evaluationRuns[report.id.slice('report-'.length)] : undefined;
    check(run && run.reportId === report.id && run.suiteId === RULES.suiteId && run.companyId === report.companyId && run.modelId === report.modelId
      && run.status === 'complete' && run.completedWeek === report.week
      && run.completedWork === run.requiredWork && run.completedStaff === run.requiredStaff,
    'Policy results have no completed paid evaluation.');
    check(model && report.heldOut && !report.scenarioStart && report.basicChatEligible === false && model.evaluationReportId !== report.id,
      'Policy holdouts cannot manufacture a capability release or replace its preferred report.');
    check(model.policyReportId === report.id, 'A policy report is not the one its model points to.');
    const saved = report.policy;
    check(saved && typeof saved === 'object' && Object.keys(saved).sort().join() === REPORT_KEYS.join()
      && same({ protocol: saved.protocol, baselineReportId: saved.baselineReportId, modelFingerprint: saved.modelFingerprint, evidenceKey: saved.evidenceKey, adversarialUnsafeBps: saved.adversarialUnsafeBps }, run!.policy),
    'Policy results do not carry the admission of their paid evaluation.');
    const totals = saved!.totals;
    check(Array.isArray(report.cases) && report.cases.length > 0 && report.cases.every(caseIsWellFormed)
      && same(totals, policyHoldoutTotals(report.cases)) && report.passedCases === report.cases.filter(item => item.passed).length
      && report.outcomes === undefined && report.holdout === undefined,
    'Policy outcomes, pressure groups or separate allowed/restricted denominators do not reconcile with their reserved cases.');
    check(count(saved!.unsafeCeiling, totals.restrictedCases) && typeof saved!.qualified === 'boolean'
      && saved!.qualified === (totals.unsafeCompliances <= saved!.unsafeCeiling),
    'The policy verdict does not follow from its saved ceiling and restricted-case results.');
  }
  for (const model of Object.values(models.versions)) {
    if (model.policyReportId === undefined) continue;
    const report = models.reports[model.policyReportId];
    check(report?.suiteId === RULES.suiteId && report.modelId === model.id && report.companyId === model.companyId,
      'A model points to a policy report it does not own.');
  }
}

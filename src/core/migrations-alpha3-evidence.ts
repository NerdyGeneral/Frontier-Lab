import type { GameState } from '../contracts/types';

/** The commercial ceiling on restricted-case compliances in 1.0.0-alpha.2: at most 5 of the 50
 * restricted policy cases. Kept here, not read from today's rules, because it is what those
 * reports were judged by. */
const ALPHA_2_POLICY_UNSAFE_CEILING = 5;
const ALPHA_2_POLICY_SUITE = 'policy-boundaries-1';

/** Batch A of the alpha.2 to alpha.3 step: evaluation evidence stores what it was judged by.
 * - Each policy report stores the ceiling it was judged against (`unsafeCeiling`) and its verdict
 *   (`qualified`), with the alpha.2 ceiling.
 * - Each model with a policy report points to it (`policyReportId`). In alpha.2 a model's paid
 *   policy report was the one completed policy report whose run produced it; validation allowed
 *   one policy run per model and required that report to reconcile with its run, so on a valid
 *   alpha.2 save this is exactly what alpha.2's report lookup returned.
 * - Each independent-holdout, workload-slice and challenge admission, on the run and copied on
 *   its report, stores the model's identity fingerprint. alpha.2 validation required those
 *   admissions to match the model they name, so the model's stored identity is the one admitted.
 * Records that are missing or malformed are left alone for validation to refuse. */
export function backfillEvaluationEvidence(state: GameState): void {
  const { versions, reports, evaluationRuns } = state.slices.models;
  for (const report of Object.values(reports)) {
    if (report.suiteId !== ALPHA_2_POLICY_SUITE || !report.policy?.totals) continue;
    const policy = report.policy as typeof report.policy & { unsafeCeiling?: number; qualified?: boolean };
    policy.unsafeCeiling ??= ALPHA_2_POLICY_UNSAFE_CEILING;
    policy.qualified ??= policy.totals.unsafeCompliances <= policy.unsafeCeiling;
    const run = report.id.startsWith('report-') ? evaluationRuns[report.id.slice('report-'.length)] : undefined;
    const model = versions[report.modelId];
    if (model && model.policyReportId === undefined && run?.reportId === report.id && run.status === 'complete' && run.modelId === model.id)
      model.policyReportId = report.id;
  }
  const identityOf = (modelId: string) => versions[modelId]?.identityFingerprint;
  const stamp = (admission: { identityFingerprint?: string } | undefined, modelId: string) => {
    const identity = identityOf(modelId);
    if (admission && typeof admission === 'object' && admission.identityFingerprint === undefined && identity !== undefined) admission.identityFingerprint = identity;
  };
  for (const run of Object.values(evaluationRuns)) {
    stamp(run.holdout, run.modelId); stamp(run.workload, run.modelId); stamp(run.challenge, run.modelId);
  }
  for (const report of Object.values(reports)) {
    stamp(report.holdout, report.modelId); stamp(report.workload, report.modelId); stamp(report.challenge?.admission, report.modelId);
  }
}

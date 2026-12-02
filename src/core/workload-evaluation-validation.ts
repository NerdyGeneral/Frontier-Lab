import type { GameContent, GameState } from '../contracts/types';
import { WORKLOAD_EVALUATION_SUITE } from '../content/workload-evaluation';
import { canonicalStateHash } from './canonical';
import { createWorkloadEvaluationAdmission, isWorkloadEvaluationSuite, workloadReportRejection } from '../modules/workload-evaluation';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (left: unknown, right: unknown) => canonicalStateHash(left) === canonicalStateHash(right);

export function assertWorkloadEvaluationState(state: GameState, _content?: GameContent): void {
  for (const run of Object.values(state.slices.models.evaluationRuns)) {
    if (!isWorkloadEvaluationSuite(run.suiteId)) { check(run.workload === undefined, 'An unrelated evaluation invented workload-slice admission.'); continue; }
    const expected = createWorkloadEvaluationAdmission(state, run.companyId, run.modelId, run.startedWeek);
    check(expected && run.workload && same(expected, run.workload), 'Workload-slice admission changed its exact model, protocol, paid baseline or research availability.');
    const command = state.commandReceipts[run.id.slice('evaluation-'.length)];
    check(run.id.startsWith('evaluation-') && command?.status === 'accepted' && command.week === run.startedWeek, 'Workload-slice evaluation has no accepted paid-work admission.');
    check(run.requiredWork === WORKLOAD_EVALUATION_SUITE.workCUw && run.requiredStaff === WORKLOAD_EVALUATION_SUITE.researchStaff, 'Workload-slice evaluation changed its paid work requirements.');
    check(run.challenge === undefined && run.holdout === undefined && run.policy === undefined, 'Workload-slice admission includes an unrelated diagnostic protocol.');
    if (run.status === 'complete') check(run.reportId && state.slices.models.reports[run.reportId]?.workload, 'Completed workload-slice evaluation lost its exact result receipt.');
  }
  for (const report of Object.values(state.slices.models.reports)) {
    if (!isWorkloadEvaluationSuite(report.suiteId)) {
      check(report.workload === undefined && report.cases.every(item => item.workload === undefined), 'An unrelated report invented workload-slice evidence.');
      continue;
    }
    const rejection = workloadReportRejection(state, report.id, report.companyId);
    check(!rejection, rejection ?? 'Workload-slice report is invalid.');
    check(report.challenge === undefined && report.holdout === undefined && report.policy === undefined && report.outcomes === undefined
      && report.cases.every(item => item.holdout === undefined && item.policy === undefined), 'Workload-slice report includes unrelated diagnostics.');
    check(state.slices.models.versions[report.modelId]?.evaluationReportId !== report.id, 'A workload-slice diagnostic replaced the model’s capability release evidence.');
  }
}

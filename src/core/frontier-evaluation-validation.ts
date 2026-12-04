import type { EvaluationRun, GameState } from '../contracts/types';
import { FRONTIER_EVALUATION_SUITE as suite, FRONTIER_EVALUATION_V1 as benchmark } from '../content/frontier-evaluation';
import { canonicalEqual } from './canonical';
import { eraSizingForModel } from '../modules/era-sizing';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { createFrontierReportReceipt, frontierDesign, frontierEvaluationCases, frontierEvaluationInputs } from '../modules/frontier-evaluation';
import { isPaidChallengeReport } from '../modules/model-challenges';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function assertFrontierEvaluationState(state: GameState): void {
  const { models, research } = state.slices;
  const runsByReport = new Map<string, EvaluationRun>();
  for (const run of Object.values(models.evaluationRuns)) {
    if (run.suiteId !== suite.id) {
      check(run.frontier === undefined, 'An ordinary evaluation has unexpected Frontier terms.');
      continue;
    }
    const model = models.versions[run.modelId], admission = run.frontier;
    check(model && model.companyId === run.companyId && (model.createdWeek ?? 0) < run.startedWeek,
      'Frontier evaluation must use an owned model available at admission.');
    check(admission, 'Frontier evaluation is missing its frozen admission.');
    const { protocol, modelFingerprint, baselineReportId, design, eraSized, ...metrics } = admission;
    check(protocol === benchmark.protocol && modelFingerprint === model.identityFingerprint
      && eraSized === eraSizingForModel(model) && canonicalEqual(design, frontierDesign(model))
      && canonicalEqual(metrics, frontierEvaluationInputs(model)), 'Frontier evaluation changed its frozen candidate or measurement inputs.');
    const baseline = models.reports[baselineReportId];
    check(baseline && baseline.companyId === run.companyId && baseline.modelId === run.modelId && isCapabilitySuite(baseline.suiteId)
      && isPaidChallengeReport(state, baseline, run.startedWeek - 1), 'Frontier evaluation needs an earlier paid capability report on the exact model.');
    check(Object.values(research.projects).some(project => project.companyId === run.companyId && project.researchId === suite.requiredResearch
      && project.status === 'complete' && project.availableWeek !== undefined && project.availableWeek <= run.startedWeek),
    'Frontier evaluation was admitted before the suite discovery was available.');
    const receipt = state.commandReceipts[run.id.slice('evaluation-'.length)];
    check(run.id.startsWith('evaluation-') && receipt?.status === 'accepted' && receipt.week === run.startedWeek
      && run.requiredWork === benchmark.workCUw && run.requiredStaff === benchmark.researchStaff,
    'Frontier evaluation has no accepted admission for its development compute and research work.');
    if (run.status !== 'complete') {
      check(run.reportId === null && run.completedWeek === undefined, 'Frontier evaluation reported results before paid work finished.');
      continue;
    }
    check(run.reportId === 'report-' + run.id && !runsByReport.has(run.reportId) && models.reports[run.reportId]?.suiteId === suite.id,
      'Completed Frontier evaluation needs a unique report for the admitted suite.');
    runsByReport.set(run.reportId, run);
  }
  for (const report of Object.values(models.reports)) {
    if (report.suiteId !== suite.id) {
      check(report.frontier === undefined, 'An ordinary report has unexpected Frontier results.');
      continue;
    }
    const run = runsByReport.get(report.id), model = models.versions[report.modelId];
    check(run?.frontier && run.companyId === report.companyId && run.modelId === report.modelId && run.completedWeek === report.week
      && run.completedWork === run.requiredWork && run.completedStaff === run.requiredStaff && !report.scenarioStart && report.heldOut,
    'Frontier result must come from the exact model’s completed paid evaluation.');
    const expected = createFrontierReportReceipt(model, run.frontier), cases = frontierEvaluationCases(expected);
    check(canonicalEqual(report.frontier, expected) && canonicalEqual(report.cases, cases)
      && report.passedCases === cases.filter(row => row.passed).length && report.basicChatEligible === false
      && report.reliabilityBps === model.reliabilityBps && canonicalEqual(report.capabilityBps, model.capabilityBps),
    'Frontier result changed its frozen dimensions, qualifying decision, model evidence or held-out cases.');
  }
}

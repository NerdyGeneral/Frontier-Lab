import type { EvaluationRun, GameState } from '../contracts/types';
import { FRONTIER_DIMENSIONS, FRONTIER_EVALUATION_SUITE as suite } from '../content/frontier-evaluation';
import { canonicalEqual } from './canonical';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { frontierDesign } from '../modules/frontier-evaluation';
import { isPaidChallengeReport } from '../modules/model-challenges';

// A Frontier evaluation keeps the measurement inputs frozen at admission and the result it measured.
// Neither is computed again from today's benchmark weights, era sizing or suite costs: the stored
// result must agree with its admission and its own cases. A protocol listed here is one this build
// can read; a new protocol is added to the list, never swapped for the old one.
const SUPPORTED_FRONTIER_PROTOCOLS: readonly number[] = [1];
const MAX_ERA = 64;
const bps = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 10_000;
const signedBps = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= -10_000 && value <= 10_000;
const era = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_ERA;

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
    const { protocol, modelFingerprint, baselineReportId, design, eraSized, skills, ...metrics } = admission;
    check(SUPPORTED_FRONTIER_PROTOCOLS.includes(protocol) && modelFingerprint === model.identityFingerprint
      && era(eraSized) && canonicalEqual(design, frontierDesign(model)) && skills && typeof skills === 'object'
      && Object.values(skills).every(bps) && bps(metrics.verifiedBps) && bps(metrics.retentionBps) && bps(metrics.confidentErrorBps)
      && signedBps(metrics.methodBonusBps) && signedBps(metrics.controlDeltaBps),
    'Frontier evaluation changed its frozen candidate or measurement inputs.');
    const baseline = models.reports[baselineReportId];
    check(baseline && baseline.companyId === run.companyId && baseline.modelId === run.modelId && isCapabilitySuite(baseline.suiteId)
      && isPaidChallengeReport(state, baseline, run.startedWeek - 1), 'Frontier evaluation needs an earlier paid capability report on the exact model.');
    check(Object.values(research.projects).some(project => project.companyId === run.companyId && project.researchId === suite.requiredResearch
      && project.status === 'complete' && project.availableWeek !== undefined && project.availableWeek <= run.startedWeek),
    'Frontier evaluation was admitted before the suite discovery was available.');
    const receipt = state.commandReceipts[run.id.slice('evaluation-'.length)];
    check(run.id.startsWith('evaluation-') && receipt?.status === 'accepted' && receipt.week === run.startedWeek
      && Number.isSafeInteger(run.requiredWork) && run.requiredWork > 0 && Number.isSafeInteger(run.requiredStaff) && run.requiredStaff > 0,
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
    const frontier = report.frontier, admission = run.frontier, dimensions = frontier?.dimensions;
    const perDimension = Array.isArray(dimensions) && dimensions.length ? report.cases.length / dimensions.length : 0;
    check(frontier && frontier.protocol === admission.protocol && frontier.modelFingerprint === admission.modelFingerprint
      && frontier.eraSized === admission.eraSized && canonicalEqual(frontier.design, admission.design)
      && Array.isArray(dimensions) && dimensions.length === FRONTIER_DIMENSIONS.length && dimensions.every(bps)
      && frontier.averageBps === Math.floor(dimensions.reduce((sum, score) => sum + score, 0) / dimensions.length)
      && typeof frontier.qualified === 'boolean' && Number.isSafeInteger(perDimension) && perDimension > 0
      && report.cases.every((row, index) => {
        const dimension = Math.floor(index / perDimension);
        return row.domain === FRONTIER_DIMENSIONS[dimension].domain && bps(row.difficultyBps) && row.passed === dimensions[dimension] >= row.difficultyBps;
      })
      && new Set(report.cases.map(row => row.id)).size === report.cases.length
      && report.passedCases === report.cases.filter(row => row.passed).length && report.basicChatEligible === false
      && report.reliabilityBps === model.reliabilityBps && canonicalEqual(report.capabilityBps, model.capabilityBps),
    'Frontier result changed its frozen dimensions, qualifying decision, model evidence or held-out cases.');
  }
}

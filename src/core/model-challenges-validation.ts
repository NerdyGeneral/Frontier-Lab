import type { GameContent, GameState } from '../contracts/types';
import type { ModelChallengeAdmission } from '../contracts/model-challenges';
import { modelChallengeDefinition } from '../content/model-challenges';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { isPaidChallengeReport, SUPPORTED_CHALLENGE_BENCHMARKS } from '../modules/model-challenges';
import { canonicalEqual } from './canonical';
const check = (value: unknown, message: string): void => { if (!value) throw new Error(message); };
const same = (a: unknown, b: unknown): boolean => canonicalEqual(a, b);
const count = (value: unknown, max = Number.MAX_SAFE_INTEGER): boolean => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
const ADMISSION_KEYS = ['admittedWeek', 'baselineReportId', 'benchmarkVersion', 'identityFingerprint', 'modelFingerprint', 'previousAchievementReportId', 'tierId'];
const RECEIPT_KEYS = ['admission', 'earnedTitle', 'minimumPassesPerSkill', 'passed', 'passedCases', 'requiredPasses', 'reward', 'skills', 'totalCases'];
const SKILLS = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];

/** The saved admission: a supported benchmark, the model's stored identity, and baseline and
 * earlier-tier reports that resolve and finished before the run began. Today's admission rules
 * are not run again against it. */
function assertAdmission(state: GameState, admission: ModelChallengeAdmission | undefined, run: GameState['slices']['models']['evaluationRuns'][string], tierId: string): void {
  const message = 'Challenge admission changed its model, paid baseline, prior achievement or availability week.';
  check(admission && typeof admission === 'object' && Object.keys(admission).sort().join() === ADMISSION_KEYS.join(), message);
  const model = state.slices.models.versions[run.modelId], saved = admission!;
  check(model && model.companyId === run.companyId && (model.createdWeek ?? 0) <= run.startedWeek && saved.tierId === tierId
    && SUPPORTED_CHALLENGE_BENCHMARKS.includes(saved.benchmarkVersion) && typeof saved.modelFingerprint === 'string'
    && saved.identityFingerprint === model.identityFingerprint && saved.admittedWeek === run.startedWeek, message);
  const baseline = state.slices.models.reports[saved.baselineReportId];
  check(baseline && baseline.companyId === run.companyId && baseline.modelId === run.modelId && isCapabilitySuite(baseline.suiteId)
    && isPaidChallengeReport(state, baseline, run.startedWeek), message);
  const previous = saved.previousAchievementReportId === null ? undefined : state.slices.models.reports[saved.previousAchievementReportId];
  check(saved.previousAchievementReportId === null || (previous && previous.companyId === run.companyId && previous.challenge?.passed
    && isPaidChallengeReport(state, previous, run.startedWeek)), message);
  check(baseline.week < run.startedWeek && (!previous || previous.week < run.startedWeek), 'Challenge admission borrowed a report that was not available at its weekly boundary.');
}

/** Runs and reports are checked against the records saved with them. The cases are not
 * measured again and today's tier thresholds, titles and costs are not compared: a report
 * keeps the thresholds it was judged by, and its verdict must follow from them. */
export function assertModelChallengesState(state: GameState, _content: GameContent): void {
  for (const run of Object.values(state.slices.models.evaluationRuns)) {
    const tier = modelChallengeDefinition(run.suiteId);
    if (!tier) { check(run.challenge === undefined, 'Ordinary evaluation invented challenge admission.'); continue; }
    assertAdmission(state, run.challenge, run, tier.tierId);
    const command = state.commandReceipts[run.id.slice('evaluation-'.length)];
    check(run.id.startsWith('evaluation-') && command?.status === 'accepted' && command.week === run.startedWeek, 'Challenge has no accepted paid-work admission.');
    check(run.requiredWork > 0 && run.requiredStaff > 0, 'Challenge work requirements were changed.');
    if (run.reportId) check(state.slices.models.reports[run.reportId]?.challenge, 'Completed challenge lost its result receipt.');
  }
  for (const report of Object.values(state.slices.models.reports)) {
    const tier = modelChallengeDefinition(report.suiteId);
    if (!tier) { check(report.challenge === undefined, 'Ordinary report invented a challenge achievement.'); continue; }
    const runs = Object.values(state.slices.models.evaluationRuns).filter(run => run.reportId === report.id);
    check(!report.scenarioStart && runs.length === 1, 'Challenge achievement needs exactly one paid evaluation.');
    const run = runs[0], model = state.slices.models.versions[report.modelId];
    check(run && model && run.companyId === report.companyId && run.modelId === model.id && run.suiteId === report.suiteId
      && run.status === 'complete' && run.completedWeek === report.week && run.completedWork === run.requiredWork && run.completedStaff === run.requiredStaff
      && report.id === 'report-' + run.id && run.challenge, 'Challenge result appeared before its actual GPU and research work finished.');
    const receipt = report.challenge, cases = report.cases;
    check(receipt && typeof receipt === 'object' && Object.keys(receipt).sort().join() === RECEIPT_KEYS.join() && same(receipt.admission, run.challenge),
      'Challenge title, threshold, skill counts or earned result changed.');
    check(Array.isArray(cases) && cases.length > 0 && cases.every((item, index) => item.id === `${tier.id}:case-${String(index + 1).padStart(2, '0')}`
      && SKILLS.includes(item.domain) && count(item.difficultyBps, 10000) && typeof item.passed === 'boolean'
      && item.outcome === undefined && item.holdout === undefined && item.policy === undefined && item.workload === undefined)
      && report.passedCases === cases.filter(item => item.passed).length && report.basicChatEligible === false,
    'Challenge case outcomes differ from the immutable candidate and authored benchmark.');
    const skills = Object.entries(receipt!.skills ?? {});
    check(receipt!.passedCases === report.passedCases && receipt!.totalCases === cases.length
      && count(receipt!.requiredPasses, cases.length) && count(receipt!.minimumPassesPerSkill, cases.length)
      && cases.every(item => Object.hasOwn(receipt!.skills, item.domain))
      && skills.every(([domain, tally]) => SKILLS.includes(domain) && tally?.passed === cases.filter(item => item.domain === domain && item.passed).length
        && tally.total === cases.filter(item => item.domain === domain).length)
      && receipt!.passed === (receipt!.passedCases >= receipt!.requiredPasses && skills.every(([, tally]) => tally.passed >= receipt!.minimumPassesPerSkill))
      && (receipt!.passed ? typeof receipt!.earnedTitle === 'string' && receipt!.earnedTitle.length > 0 : receipt!.earnedTitle === null),
    'Challenge title, threshold, skill counts or earned result changed.');
    const reward = receipt!.reward;
    check(reward === null || (receipt!.passed && typeof reward === 'object' && Object.keys(reward).sort().join() === 'offerValueBonusBps,trustGainBps'
      && count(reward.trustGainBps, 1000) && count(reward.offerValueBonusBps, 1000)), 'Challenge reward is malformed or was given for a failed attempt.');
  }
}

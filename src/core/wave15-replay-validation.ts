import { REPLAY_RULES as RULES } from '../content/wave15-replay';
import type { GameState, TrainingRun } from '../contracts/types';
import type { ReplayTrainingChoice } from '../contracts/wave15-replay';
import { checkedInteger, mulDiv } from './math';
import { DOMAINS } from '../modules/lab-planner';
import { replayBaseOriginWeek, replayChoiceRejection, replayPacketAvailable, replayRecipeFocusDomains, replayResearchAvailable } from '../modules/replay-curriculum';
import { paidPolicyCapabilityBaseline } from '../modules/policy-holdouts';
import { assertFrozenCorpus } from './training-plan-validation';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function assertReplayTrainingChoice(value: unknown): asserts value is ReplayTrainingChoice {
  const rejection = replayChoiceRejection(value); if (rejection) throw new Error(rejection.message);
}

/** A replay run keeps the receipt it was admitted with. The receipt is checked for shape and
 * bounds and against its plan, base model and evidence; it is not rebuilt from REPLAY_RULES or
 * the corpus formula; its focus work must equal the focus work stored on the plan. */
export function assertTrainingReplay(state: GameState, run: TrainingRun): void {
  const plan = run.plan!;
  if (plan.replay === undefined) {
    check(!Object.hasOwn(plan, 'replay') && !plan.methods.includes(RULES.researchId), 'An ordinary training run acquired an empty or unearned replay method.');
    return;
  }
  const replay = plan.replay;
  check(record(replay), 'Replay training lost its frozen receipt.');
  const keys = ['domain', 'shareBps', 'baseModelId', 'baseModelFingerprint', 'baselineReportId', 'baselineScoreBps', 'ordinaryIdentity', 'corpus',
    'requiredEvidence', 'coverageBps', 'qualityBps', 'retentionBps', 'preservationFloorBps', 'nominalFocusWorkCUw', 'focusWorkCUw', 'nominalReplayWorkCUw', 'replayWorkCUw',
    ...(Object.hasOwn(replay, 'deduplication') ? ['deduplication'] : [])];
  check(Object.keys(replay).sort().join() === keys.sort().join(), 'Replay receipt contains an unknown or missing field.');
  check(record(replay.corpus), 'Replay corpus is not an immutable evidence record.');
  check(DOMAINS.includes(replay.domain) && Number.isSafeInteger(replay.shareBps) && replay.shareBps > 0 && replay.shareBps < 10000
    && typeof replay.ordinaryIdentity === 'string' && replay.ordinaryIdentity.length > 0, 'Replay receipt has an unknown domain or share.');
  for (const value of [replay.baselineScoreBps, replay.requiredEvidence, replay.coverageBps, replay.qualityBps, replay.retentionBps, replay.preservationFloorBps,
    replay.nominalFocusWorkCUw, replay.focusWorkCUw, replay.nominalReplayWorkCUw, replay.replayWorkCUw]) { checkedInteger(value, 'Replay training quantity'); check(value >= 0, 'Replay training quantity is negative.'); }
  for (const value of [replay.baselineScoreBps, replay.coverageBps, replay.qualityBps, replay.retentionBps, replay.preservationFloorBps]) check(value <= 10000, 'Replay score exceeds 100%.');
  const focus = replayRecipeFocusDomains(run.recipeId), base = state.slices.models.versions[run.baseModelId];
  check(plan.kind === 'adaptation' && focus.length > 0 && !focus.includes(replay.domain) && !plan.adapter && !base.runtimeVariant
    && !(base.trainingRunId && state.slices.models.trainingRuns[base.trainingRunId]?.plan?.adapter),
  'Replay was applied to a focus domain, an unsupported recipe, or stacked with a deployment format or adapter.');
  check(plan.methods.includes(RULES.researchId) && replayResearchAvailable(state, run.companyId, run.startedWeek - 1),
    'Replay updates began before their paid researched method was available.');
  const report = state.slices.models.reports[replay.baselineReportId];
  const originWeek = replayBaseOriginWeek(state, base.id);
  check(base.companyId === run.companyId && base.status !== 'checkpoint' && originWeek !== null && originWeek < run.startedWeek
    && replay.baseModelId === base.id && replay.baseModelFingerprint === base.identityFingerprint && report?.suiteId === RULES.capabilitySuiteId
    && paidPolicyCapabilityBaseline(state, base, replay.baselineReportId, run.startedWeek - 1),
  'Replay lost the incoming model’s exact paid expanded-capability evidence from before admission.');
  for (const id of Array.isArray(replay.corpus.packetIds) ? replay.corpus.packetIds : []) {
    const packet = state.slices.data.packets[id];
    check(packet?.companyId === run.companyId && packet.prepared && packet.readyUnits > 0 && packet.rights.hosted,
      'Replay evidence is unprepared, foreign or not licensed for hosted use.');
    check(replayPacketAvailable(state, id, run.companyId, run.startedWeek - 1),
      'Replay evidence has no prior completed preparation or paid feedback review.');
  }
  const corpus = replay.corpus; assertFrozenCorpus(state, run.companyId, corpus, 'Replay corpus', 20);
  check(corpus.rights.hosted && corpus.relevantUnits[replay.domain] > 0 && corpus.qualityBps[replay.domain] > 0,
    'Replay changed its distinct source coverage, quality, fingerprint, or inherited rights.');
  check(!plan.corpus.sourceIds.some(id => corpus.sourceIds.includes(id)), 'Replay reused the primary adaptation’s source evidence, including another revision of the same source.');
  const cleanup = replay.deduplication;
  if (cleanup) check(record(cleanup) && cleanup.originalWorkCUw === replay.nominalReplayWorkCUw && cleanup.savedWorkCUw <= replay.nominalReplayWorkCUw, 'Replay cleanup saving exceeds its work.');
  check(replay.nominalFocusWorkCUw === plan.nominalFocusWorkCUw && replay.focusWorkCUw === plan.focusWorkCUw && replay.nominalReplayWorkCUw > 0
    && replay.replayWorkCUw === replay.nominalReplayWorkCUw - (cleanup?.savedWorkCUw ?? 0) && replay.requiredEvidence > 0
    && replay.baselineScoreBps === base.capabilityBps[replay.domain] && replay.baselineScoreBps > 0 && replay.preservationFloorBps <= replay.baselineScoreBps
    && replay.qualityBps === corpus.qualityBps[replay.domain] && replay.coverageBps === Math.min(10000, mulDiv(corpus.relevantUnits[replay.domain], 10000, replay.requiredEvidence))
    && replay.preservationFloorBps === mulDiv(replay.baselineScoreBps, replay.retentionBps, 10000),
  'Replay changed its exact source binding, independent work/cleanup budget, or finite preservation floor.');
}

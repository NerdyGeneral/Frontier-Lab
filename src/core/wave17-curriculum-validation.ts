import { CURRICULUM_RULES as RULES } from '../content/wave17-curriculum';
import type { GameState, TrainingRun } from '../contracts/types';
import type { CapabilityDomain } from '../contracts/wave2-lab';
import type { TrainingCurriculumChoice } from '../contracts/wave17-curriculum';
import { checkedInteger, mulDiv } from './math';
import { DOMAINS } from '../modules/lab-planner';
import { curriculumChoiceRejection } from '../modules/training-curriculum';
import { replayBaseOriginWeek, replayPacketAvailable, replayRecipeFocusDomains, replayResearchAvailable } from '../modules/replay-curriculum';
import { paidPolicyCapabilityBaseline } from '../modules/policy-holdouts';
import { assertFrozenCorpus } from './training-plan-validation';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** Most tracks a saved curriculum may hold, whatever the rules ask for today. */
const MAX_TRACKS = 8;

export function assertTrainingCurriculumChoice(value: unknown): asserts value is TrainingCurriculumChoice {
  const rejection = curriculumChoiceRejection(value); if (rejection) throw new Error(rejection.message);
}

/** A curriculum run keeps the receipt it was admitted with. The receipt is checked for shape,
 * bounds and agreement with its plan, base model and evidence; it is not rebuilt from
 * CURRICULUM_RULES or the corpus formula; its focus work must equal the focus work stored on the plan. */
export function assertTrainingCurriculum(state: GameState, run: TrainingRun): void {
  const plan = run.plan!;
  if (plan.curriculum === undefined) {
    check(!Object.hasOwn(plan, 'curriculum'), 'An ordinary training run acquired an empty curriculum field.');
    return;
  }
  const curriculum = plan.curriculum;
  check(record(curriculum) && !Object.hasOwn(plan, 'replay'), 'A curriculum lost its frozen receipt or stacked with one-skill replay.');
  const keys = ['shareBps', 'baseModelId', 'baseModelFingerprint', 'baselineReportId', 'ordinaryIdentity', 'nominalFocusWorkCUw',
    'focusWorkCUw', 'nominalReplayWorkCUw', 'replayWorkCUw', 'tracks'];
  check(Object.keys(curriculum).sort().join() === keys.sort().join(), 'Curriculum receipt contains an unknown or missing field.');
  check(Array.isArray(curriculum.tracks) && curriculum.tracks.length > 0 && curriculum.tracks.length <= MAX_TRACKS, 'Curriculum needs a bounded list of frozen tracks.');
  const domains = new Set<CapabilityDomain>();
  for (const track of curriculum.tracks) {
    check(record(track) && record(track.corpus), 'Curriculum track lost its immutable source corpus.');
    const trackKeys = ['domain', 'shareBps', 'baselineScoreBps', 'corpus', 'requiredEvidence', 'coverageBps', 'qualityBps', 'retentionBps',
      'preservationFloorBps', 'nominalReplayWorkCUw', 'replayWorkCUw', ...(Object.hasOwn(track, 'deduplication') ? ['deduplication'] : [])];
    check(Object.keys(track).sort().join() === trackKeys.sort().join(), 'Curriculum track contains an unknown or missing field.');
    check(DOMAINS.includes(track.domain) && !domains.has(track.domain), 'Curriculum tracks need different known skills.'); domains.add(track.domain);
    for (const value of [track.shareBps, track.baselineScoreBps, track.requiredEvidence, track.coverageBps, track.qualityBps,
      track.retentionBps, track.preservationFloorBps, track.nominalReplayWorkCUw, track.replayWorkCUw]) { checkedInteger(value, 'Curriculum track quantity'); check(value >= 0, 'Curriculum track quantity is negative.'); }
    for (const value of [track.shareBps, track.baselineScoreBps, track.coverageBps, track.qualityBps, track.retentionBps, track.preservationFloorBps]) check(value <= 10000, 'Curriculum score exceeds 100%.');
    const cleanup = track.deduplication;
    if (cleanup) check(record(cleanup) && cleanup.originalWorkCUw === track.nominalReplayWorkCUw && cleanup.savedWorkCUw <= track.nominalReplayWorkCUw, 'Curriculum cleanup saving exceeds its work.');
    check(track.requiredEvidence > 0 && track.replayWorkCUw === track.nominalReplayWorkCUw - (cleanup?.savedWorkCUw ?? 0), 'Curriculum track work does not reconcile with its cleanup saving.');
  }
  for (const value of [curriculum.shareBps, curriculum.nominalFocusWorkCUw, curriculum.focusWorkCUw, curriculum.nominalReplayWorkCUw, curriculum.replayWorkCUw])
    checkedInteger(value, 'Curriculum work quantity');
  check(curriculum.shareBps > 0 && curriculum.shareBps < 10000 && typeof curriculum.ordinaryIdentity === 'string' && curriculum.ordinaryIdentity.length > 0, 'Curriculum share is invalid.');
  const focus = replayRecipeFocusDomains(run.recipeId), base = state.slices.models.versions[run.baseModelId];
  check(plan.kind === 'adaptation' && focus.length > 0 && curriculum.tracks.every(track => !focus.includes(track.domain))
    && !plan.adapter && !base.runtimeVariant && !(base.trainingRunId && state.slices.models.trainingRuns[base.trainingRunId]?.plan?.adapter),
  'Curriculum was applied to a focus skill, an unsupported recipe, a deployment variant, or an adapter.');
  check(plan.methods.includes(RULES.researchId) && replayResearchAvailable(state, run.companyId, run.startedWeek - 1),
    'Curriculum updates began before the paid replay research became available.');
  const originWeek = replayBaseOriginWeek(state, base.id), report = state.slices.models.reports[curriculum.baselineReportId];
  check(base.companyId === run.companyId && base.status !== 'checkpoint' && originWeek !== null && originWeek < run.startedWeek
    && curriculum.baseModelId === base.id && curriculum.baseModelFingerprint === base.identityFingerprint && report?.suiteId === RULES.capabilitySuiteId
    && paidPolicyCapabilityBaseline(state, base, curriculum.baselineReportId, run.startedWeek - 1),
  'Curriculum lost the incoming model’s exact paid expanded-capability evidence from before admission.');
  const sources = new Set(plan.corpus.sourceIds);
  for (const track of curriculum.tracks) {
    for (const id of Array.isArray(track.corpus.packetIds) ? track.corpus.packetIds : []) {
      const packet = state.slices.data.packets[id];
      check(packet?.companyId === run.companyId && packet.prepared && packet.readyUnits > 0 && packet.rights.hosted
        && replayPacketAvailable(state, id, run.companyId, run.startedWeek - 1),
      'Curriculum evidence is foreign, unprepared, unavailable, or lacks a prior paid preparation or feedback review.');
    }
    const corpus = track.corpus; assertFrozenCorpus(state, run.companyId, corpus, 'Curriculum corpus', 20);
    check(corpus.rights.hosted && corpus.relevantUnits[track.domain] > 0 && corpus.qualityBps[track.domain] > 0,
      'Curriculum changed its distinct source coverage, quality, fingerprint, or inherited rights.');
    check(!corpus.sourceIds.some(id => sources.has(id)), 'Curriculum reused a source across primary or replay roles, including another revision of the source.');
    for (const id of corpus.sourceIds) sources.add(id);
    check(track.baselineScoreBps === base.capabilityBps[track.domain] && track.baselineScoreBps > 0 && track.preservationFloorBps <= track.baselineScoreBps
      && track.qualityBps === corpus.qualityBps[track.domain] && track.coverageBps === Math.min(10000, mulDiv(corpus.relevantUnits[track.domain], 10000, track.requiredEvidence))
      && track.preservationFloorBps === mulDiv(track.baselineScoreBps, track.retentionBps, 10000),
    'Curriculum changed its base scores, evidence coverage or finite preservation floors.');
  }
  check(curriculum.tracks.every((track, index) => index === 0 || curriculum.tracks[index - 1].domain.localeCompare(track.domain) < 0)
    && curriculum.tracks.reduce((sum, track) => sum + track.shareBps, 0) === curriculum.shareBps, 'Curriculum tracks are out of order or do not add up to its share.');
  check(curriculum.nominalFocusWorkCUw === plan.nominalFocusWorkCUw && curriculum.focusWorkCUw === plan.focusWorkCUw
    && curriculum.nominalReplayWorkCUw === curriculum.tracks.reduce((sum, track) => sum + track.nominalReplayWorkCUw, 0)
    && curriculum.replayWorkCUw === curriculum.tracks.reduce((sum, track) => sum + track.replayWorkCUw, 0) && curriculum.nominalReplayWorkCUw > 0,
  'Curriculum changed its exact base, track order, independent work/cleanup budget, or finite preservation floors.');
}

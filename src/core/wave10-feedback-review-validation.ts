import { FEEDBACK_REVIEW_RULES as RULES } from '../content/wave10-feedback-review';
import type { CommandPayload, DataPacket, GameContent, GameState } from '../contracts/types';
import type { FeedbackStudy } from '../contracts/wave10-feedback';
import type { FeedbackReview, FeedbackReviewWorkReceipt } from '../contracts/wave10-feedback-review';
import { feedbackStudyFingerprint } from '../modules/feedback';
import { feedbackDataPacket, feedbackReviewReceiptKey, feedbackReviewWorkId } from '../modules/feedback-review';
import { assertWorkReceiptBounds } from '../modules/facility-tariffs';
import { canonicalEqual } from './canonical';
import { checkedAdd, checkedInteger, mulDiv } from './math';

/** Review protocols this build can read. A new protocol is added here; an old one is never removed. */
export const SUPPORTED_FEEDBACK_REVIEW_PROTOCOLS: readonly string[] = [RULES.protocol];
/** Save-size limits, not balance: the live rules (16 reviews, 40 receipt buckets) are enforced in play. */
export const FEEDBACK_REVIEW_HARD_LIMITS = { reviews: 256, receiptBuckets: 1000 } as const;

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (a: unknown, b: unknown) => canonicalEqual(a, b);
const record = (value: unknown, label: string): void => check(!!value && typeof value === 'object' && !Array.isArray(value), `${label} must be a record.`);
function identifier(value: unknown, label: string): void {
  check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value)
    && !['__proto__', 'prototype', 'constructor'].includes(value), `${label} is invalid.`);
}
function hash(value: unknown, label: string): void { check(typeof value === 'string' && /^[a-f0-9]{8}$/.test(value), `${label} is invalid.`); }

export function assertFeedbackReviewCommand(payload: CommandPayload): void {
  if (payload.kind === 'start_feedback_review') {
    identifier(payload.studyId, 'Feedback study'); check(payload.mode === 'quick' || payload.mode === 'verified', 'Feedback review mode is invalid.');
  } else if (payload.kind === 'set_feedback_review_paused') {
    identifier(payload.reviewId, 'Feedback review'); check(typeof payload.paused === 'boolean', 'Feedback review pause choice is invalid.');
  }
}

function assertReceipt(receipt: FeedbackReviewWorkReceipt, key: string, review: FeedbackReview, state: GameState): void {
  record(receipt, 'Feedback hardware receipt'); check(!Object.hasOwn(receipt, 'facilityTariff'), 'General feedback review work cannot claim an inference facility discount.'); identifier(receipt.hardwareId, 'Feedback hardware');
  check(['cloud', 'owned'].includes(receipt.ownership) && feedbackReviewReceiptKey(receipt) === key, 'Feedback hardware receipt identity changed.');
  for (const value of [receipt.multiplierBps, receipt.rateCentsPerCUw, receipt.physicalCUw, receipt.effectiveCUw, receipt.conversionRemainder,
    receipt.grants, receipt.firstWeek, receipt.lastWeek]) checkedInteger(value, 'Feedback hardware quantity');
  check(receipt.physicalCUw > 0 && receipt.effectiveCUw > 0 && receipt.grants > 0 && receipt.firstWeek >= review.startedWeek
    && receipt.lastWeek >= receipt.firstWeek && receipt.lastWeek <= state.week && receipt.grants <= receipt.lastWeek - receipt.firstWeek + 1,
  'Feedback GPU work violates its elapsed grant history.');
  // The receipt keeps the conversion and rate it was charged at, whatever the hardware and rent tables say later.
  if (receipt.ownership === 'cloud') check(receipt.hardwareId === 'general' && receipt.multiplierBps === 10000, 'Feedback cloud conversion or reservation tariff changed.');
  assertWorkReceiptBounds(receipt, 'Feedback GPU receipt');
}

function assertWork(review: FeedbackReview, state: GameState): void {
  record(review.workReceipts, 'Feedback work receipts'); const receipts = Object.entries(review.workReceipts);
  check(receipts.length <= FEEDBACK_REVIEW_HARD_LIMITS.receiptBuckets, 'Feedback GPU receipt history is excessive.');
  let effective = 0, physical = 0, grants = 0;
  for (const [key, receipt] of receipts) {
    hash(key, 'Feedback hardware receipt key'); assertReceipt(receipt, key, review, state);
    effective = checkedAdd(effective, receipt.effectiveCUw); physical = checkedAdd(physical, receipt.physicalCUw); grants = checkedAdd(grants, receipt.grants);
  }
  check(effective === review.completedWork && physical === review.physicalWork && grants <= state.week - review.startedWeek + 1,
    'Feedback progress does not equal its bounded actual-work receipts.');
  if (review.latestGrant === null) check(review.completedWork === 0 && receipts.length === 0, 'Feedback progress has no actual GPU grant.');
  else {
    const latest = review.latestGrant; record(latest, 'Latest feedback GPU grant'); identifier(latest.poolId, 'Latest feedback pool'); hash(latest.receiptKey, 'Latest feedback tariff key');
    for (const value of [latest.week, latest.remainingBefore, latest.physicalCUw, latest.effectiveCUw, latest.memoryMU]) checkedInteger(value, 'Latest feedback GPU quantity');
    const receipt = review.workReceipts[latest.receiptKey];
    check(receipt && latest.week === Math.max(...receipts.map(([, item]) => item.lastWeek)) && latest.week === receipt.lastWeek
      && latest.physicalCUw > 0 && latest.physicalCUw <= receipt.physicalCUw && latest.effectiveCUw > 0 && latest.effectiveCUw <= receipt.effectiveCUw
      && latest.effectiveCUw <= latest.remainingBefore && latest.remainingBefore <= review.requiredWork
      && review.completedWork === review.requiredWork - latest.remainingBefore + latest.effectiveCUw && latest.memoryMU === review.memoryMU,
    'Latest feedback grant exceeds remaining work, separate workspace or receipt totals.');
    check(latest.effectiveCUw === Math.min(latest.remainingBefore, mulDiv(latest.physicalCUw, receipt!.multiplierBps, 10000)),
      'Latest feedback physical grant does not produce its reported useful work.');
    if (latest.week === state.week) {
      const actual = state.slices.compute.fleets[review.companyId].lastGrants.find(item => item.requestId === feedbackReviewWorkId(review.id, 'compute'));
      check(actual && actual.requestedWork === latest.remainingBefore && actual.grantedWork === latest.effectiveCUw,
        'Latest feedback work differs from the shared allocator grant.');
    }
    const cost = state.slices.compute.costReports?.[review.companyId]?.find(item => item.week === latest.week);
    if (cost) {
      const requestId = feedbackReviewWorkId(review.id, 'compute'), request = cost.resources.requests.find(item => item.id === requestId);
      const grant = cost.resources.computeGrants.find(item => item.requestId === requestId), pool = cost.pools.find(item => item.id === latest.poolId);
      check(request && grant && pool && request.taskId === review.id && request.category === 'development' && request.workloadKind === 'general'
        && request.normalizedWorkCUw === latest.remainingBefore && request.memoryMU === review.memoryMU && request.sharedAdapterMemory === undefined
        && grant.hardwareEffectiveCUw === latest.effectiveCUw && grant.physicalCUw === latest.physicalCUw && grant.memoryMU === review.memoryMU
        && !grant.sharedMemoryMU && grant.poolId === latest.poolId && pool.hardwareId === receipt!.hardwareId && pool.ownership === receipt!.ownership,
      'Feedback work disagrees with the retained settled compute-cost resource frame.');
    }
  }
}

function assertStaff(review: FeedbackReview, state: GameState): void {
  checkedInteger(review.staffGrantCount, 'Feedback staff grant count');
  if (review.latestStaffGrant === null) {
    check(review.completedStaff === 0 && review.firstStaffWeek === null && review.staffGrantCount === 0, 'Feedback staff progress has no actual grant.');
    return;
  }
  const latest = review.latestStaffGrant; record(latest, 'Latest feedback data grant');
  checkedInteger(review.firstStaffWeek!, 'First feedback review week');
  for (const value of [latest.week, latest.remainingBefore, latest.grantedStaff]) checkedInteger(value, 'Latest feedback staff quantity');
  check(review.firstStaffWeek! >= review.startedWeek && latest.week >= review.firstStaffWeek! && latest.week <= state.week
    && review.staffGrantCount > 0 && review.staffGrantCount <= latest.week - review.firstStaffWeek! + 1
    && review.completedStaff >= review.staffGrantCount && review.completedStaff <= review.staffGrantCount * review.weeklyStaffCap
    && latest.grantedStaff > 0 && latest.grantedStaff <= Math.min(review.weeklyStaffCap, latest.remainingBefore)
    && latest.remainingBefore <= review.requiredStaff && review.completedStaff === review.requiredStaff - latest.remainingBefore + latest.grantedStaff,
  'Feedback review exceeds its actual staff grants or weekly review cap.');
  const cost = state.slices.compute.costReports?.[review.companyId]?.find(item => item.week === latest.week);
  if (cost) {
    const requestId = feedbackReviewWorkId(review.id, 'data'), request = cost.resources.requests.find(item => item.id === requestId);
    const granted = cost.resources.staffGrants.find(item => item.requestId === requestId)?.grants.find(item => item.role === 'data')?.staffWeeks ?? 0;
    check(request?.taskId === review.id && request.normalizedWorkCUw === 0 && request.memoryMU === 0
      && request.staffDemand?.find(item => item.role === 'data')?.staffWeeks === Math.min(review.weeklyStaffCap, latest.remainingBefore)
      && granted === latest.grantedStaff, 'Feedback review disagrees with the retained settled staff grant.');
  }
}

/** Feedback source licensing, finite paid review and packet provenance survive every revision. */
export function assertWave10FeedbackReviews(state: GameState, content: GameContent): void {
  const collection = state.slices.data.feedbackReviews;
  if (collection !== undefined) record(collection, 'Feedback reviews');
  const entries = Object.entries(collection ?? {}), studies = new Set<string>();
  check(entries.length <= FEEDBACK_REVIEW_HARD_LIMITS.reviews, 'Feedback review history exceeds its supported bound.');
  for (const [key, review] of entries) {
    record(review, 'Feedback review'); identifier(key, 'Feedback review ID'); identifier(review.companyId, 'Feedback review owner');
    identifier(review.studyId, 'Feedback source study'); identifier(review.outputPacketId, 'Feedback output packet'); hash(review.studyFingerprint, 'Feedback source fingerprint');
    const study = state.slices.data.feedbackStudies?.[review.studyId], commandId = key.slice('feedback-review:'.length), command = state.commandReceipts[commandId];
    check(review.id === key && key.startsWith('feedback-review:') && SUPPORTED_FEEDBACK_REVIEW_PROTOCOLS.includes(review.protocol)
      && review.outputPacketId === `feedback-data:${commandId}` && command?.status === 'accepted' && command.week === review.startedWeek
      && study?.companyId === review.companyId && state.slices.company.companies[review.companyId], 'Feedback review identity, ownership or admitted command is missing.');
    checkedInteger(review.startedWeek, 'Feedback review start');
    check(study!.status === 'closed' && study!.reviewableWeek !== null && study!.reviewableWeek <= review.startedWeek && review.startedWeek <= state.week
      && study!.totalCases > 0 && feedbackStudyFingerprint(study!) === review.studyFingerprint, 'Feedback review changed or prematurely used its closed source evidence.');
    check(!studies.has(review.studyId), 'The same feedback study was reviewed more than once.'); studies.add(review.studyId);
    check(review.mode === 'quick' || review.mode === 'verified', 'Feedback review mode is invalid.');
    check(['running', 'ready', 'complete'].includes(review.status) && typeof review.paused === 'boolean', 'Feedback review status or pause choice is invalid.');
    check(typeof review.lastBottleneck === 'string' && review.lastBottleneck.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(review.lastBottleneck), 'Feedback review explanation is invalid.');
    for (const value of [review.requiredWork, review.completedWork, review.memoryMU, review.physicalWork, review.requiredStaff, review.weeklyStaffCap, review.completedStaff]) checkedInteger(value, 'Feedback review quantity');
    // The cost, workspace and weekly cap were fixed when the review was accepted.
    check(review.requiredWork > 0 && review.requiredStaff > 0 && review.memoryMU > 0 && review.weeklyStaffCap > 0
      && review.completedWork <= review.requiredWork && review.completedStaff <= review.requiredStaff, 'Feedback review changed its finite cost, workspace or progress.');
    assertWork(review, state); assertStaff(review, state);
    const finished = review.completedWork === review.requiredWork && review.completedStaff === review.requiredStaff;
    if (review.status === 'running') check(!finished && review.completedWeek === null && review.availableWeek === null, 'Unfinished feedback review has completion or availability evidence.');
    else {
      checkedInteger(review.completedWeek!, 'Feedback review completion'); checkedInteger(review.availableWeek!, 'Feedback dataset availability');
      check(finished && !review.paused && review.completedWeek! >= review.startedWeek && review.completedWeek! <= state.week
        && review.completedWeek === Math.max(review.latestGrant!.week, review.latestStaffGrant!.week)
        && review.availableWeek === review.completedWeek! + 1, 'Feedback review completed without its actual GPU and data work.');
      check(review.status === 'ready' ? review.availableWeek === state.week + 1 : review.availableWeek! <= state.week,
        'Feedback review violates next-boundary dataset availability.');
    }
    if (review.status === 'complete') {
      const packet = state.slices.data.packets[review.outputPacketId];
      check(packet && same({ ...packet, ...producedScope(packet) }, { ...feedbackDataPacket(state, review, content), ...producedScope(packet),
        ...(packet.archived ? { archived: true } : {}) })
        && assertProducedScope(packet, study!), 'Completed feedback review lacks its exact paid, consented original dataset.');
    } else check(!state.slices.data.packets[review.outputPacketId], 'Feedback dataset appeared before paid review and its availability boundary.');
  }
  for (const packet of Object.values(state.slices.data.packets)) {
    const parent = packet.parentPacketId ? state.slices.data.packets[packet.parentPacketId] : undefined;
    const feedbackIdentity = packet.catalogId === RULES.catalogId || packet.id.startsWith('feedback-data:')
      || packet.sourceIds?.some(id => id.startsWith('feedback-source:')) || parent?.feedback;
    if (packet.feedback === undefined) { check(!feedbackIdentity, 'Feedback dataset lost its paid review and consent provenance.'); continue; }
    record(packet.feedback, 'Feedback dataset provenance');
    const review = collection?.[packet.feedback.reviewId];
    check(review?.status === 'complete' && review.companyId === packet.companyId, 'Feedback dataset has no completed owned review.');
    const expected = feedbackDataPacket(state, review!, content), original = state.slices.data.packets[review!.outputPacketId];
    // Every revision keeps the source, consent and scope the review produced: the original packet's stored coverage and behavior units.
    check(same(packet.feedback, expected.feedback) && packet.catalogId === expected.catalogId && same(packet.sourceIds, expected.sourceIds)
      && packet.rawUnits === expected.rawUnits && packet.broadUnits === 0 && same(packet.rights, expected.rights)
      && original?.feedback !== undefined && packet.behaviorUnits === original.behaviorUnits && same(packet.coverageBps, original.coverageBps),
    'Feedback revision changed its source evidence, coverage or consent rights.');
    if (packet.id !== review!.outputPacketId) check(parent && same(parent.feedback, packet.feedback), 'Feedback derivatives must retain the same paid review through their parent packet.');
  }
}

/** What the review produced from the sampling and mode rules of its day: kept as stored, only bounded. */
const producedScope = (packet: DataPacket) => ({ qualityBps: packet.qualityBps, coverageBps: packet.coverageBps, behaviorUnits: packet.behaviorUnits });
function assertProducedScope(packet: DataPacket, study: FeedbackStudy): boolean {
  const primary = study.productKind === 'basic-chat' ? 'conversation' : 'coding';
  return packet.qualityBps <= 10000 && (packet.behaviorUnits ?? 0) <= packet.rawUnits && !!packet.coverageBps
    && Object.keys(packet.coverageBps).sort().join() === 'coding,conversation,documents,tools'
    && Object.entries(packet.coverageBps).every(([skill, value]) => skill === primary ? value <= 10000 : value === 0);
}

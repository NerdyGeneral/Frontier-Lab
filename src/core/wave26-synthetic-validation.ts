import { assertFacilityTariffGrant, assertWorkReceiptBounds, facilityTariffIdentity, validatedFacilityRate } from '../modules/facility-tariffs';
import { SYNTHETIC_RULES as RULES } from '../content/wave26-synthetic';
import type { DataPacket, GameContent, GameState, TrainingRun } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { SyntheticComputeMeter, SyntheticJob, SyntheticStaffMeter } from '../contracts/wave26-synthetic';
import { syntheticReceiptKey, syntheticWorkId } from '../modules/synthetic-data';
import { SYNTHETIC_DOMAINS, syntheticDataGeneration, syntheticModelAncestry, syntheticRights, syntheticSourceIds } from '../modules/synthetic-evidence';
import { DOMAINS } from '../modules/lab-planner';
import { canonicalEqual, canonicalStateHash } from './canonical';
import { checkedAdd, checkedInteger, mulDiv } from './math';

function check(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
const same = (a: unknown, b: unknown) => canonicalEqual(a, b);
function record(value: unknown, name: string): void { check(!!value && typeof value === 'object' && !Array.isArray(value), name + ' must be a record.'); }
function id(value: unknown): void { check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value), 'Synthetic identity is invalid.'); }
function hash(value: unknown): void { check(typeof value === 'string' && /^[a-f0-9]{8}$/.test(value), 'Synthetic fingerprint is invalid.'); }
/** Hard limits on saved synthetic history, whatever today's rules allow. */
const MAX_JOBS = 10_000;
const MAX_RECEIPT_BUCKETS = 1_000;
/** Job protocols this build can read. */
const SUPPORTED_PROTOCOLS: readonly string[] = [RULES.protocol];
function assertCompute(meter: SyntheticComputeMeter, job: SyntheticJob, stage: 'generation' | 'audit', state: GameState, content: GameContent): void {
  record(meter, 'Synthetic GPU meter'); record(meter.workReceipts, 'Synthetic GPU receipts');
  for (const value of [meter.requiredWork, meter.completedWork, meter.physicalWork, meter.memoryMU]) checkedInteger(value);
  check(meter.requiredWork > 0 && meter.memoryMU > 0 && meter.completedWork <= meter.requiredWork, 'Synthetic GPU progress exceeds its frozen budget.');
  const receipts = Object.entries(meter.workReceipts); check(receipts.length <= MAX_RECEIPT_BUCKETS, 'Synthetic GPU history is unbounded.');
  let effective = 0, physical = 0, grants = 0;
  for (const [key, receipt] of receipts) {
    hash(key); record(receipt, 'Synthetic hardware receipt'); id(receipt.hardwareId);
    const tariff = { hardwareId: receipt.hardwareId, ownership: receipt.ownership, multiplierBps: receipt.multiplierBps, rateCentsPerCUw: receipt.rateCentsPerCUw, ...facilityTariffIdentity(receipt) };
    check(syntheticReceiptKey(tariff) === key && ['cloud', 'owned'].includes(receipt.ownership), 'Synthetic hardware receipt identity changed.');
    for (const value of [receipt.firstWeek, receipt.lastWeek]) checkedInteger(value);
    // The conversion and rate are the ones in force when the work ran; only their arithmetic is checked.
    assertWorkReceiptBounds(receipt, 'Synthetic GPU receipt');
    check(receipt.physicalCUw > 0 && receipt.effectiveCUw > 0 && receipt.grants > 0 && receipt.firstWeek >= job.startedWeek
      && receipt.lastWeek >= receipt.firstWeek && receipt.lastWeek <= state.week && receipt.grants <= receipt.lastWeek - receipt.firstWeek + 1, 'Synthetic GPU receipts violate elapsed actual-grant history.');
    if (stage === 'audit') check(job.review.latestGrant && receipt.firstWeek > job.review.latestGrant.week, 'The synthetic audit ran before data review finished.');
    const request = { category: 'development' as const, workloadKind: stage === 'generation' ? 'inference' as const : 'general' as const };
    if (receipt.ownership === 'cloud') check(receipt.hardwareId === 'general' && receipt.rateCentsPerCUw === validatedFacilityRate(state, receipt, job.companyId, content.opening.rentCentsPerCUWeek, receipt.firstWeek, receipt.lastWeek, request), 'Synthetic cloud work changed its rental tariff proof.');
    else check(receipt.rateCentsPerCUw === validatedFacilityRate(state, receipt, job.companyId, receipt.rateCentsPerCUw, receipt.firstWeek, receipt.lastWeek, request), 'Synthetic GPU variable tariff proof is invalid.');
    effective = checkedAdd(effective, receipt.effectiveCUw); physical = checkedAdd(physical, receipt.physicalCUw); grants += receipt.grants;
  }
  check(effective === meter.completedWork && physical === meter.physicalWork && grants <= state.week - job.startedWeek + 1, 'Synthetic GPU meter has fabricated progress or duplicate weeks.');
  if (meter.latestGrant === null) check(meter.completedWork === 0 && receipts.length === 0, 'Synthetic progress has no GPU receipt.');
  else {
    const latest = meter.latestGrant; record(latest, 'Latest synthetic GPU grant'); id(latest.poolId); hash(latest.receiptKey);
    for (const value of [latest.week, latest.remainingBefore, latest.physicalCUw, latest.effectiveCUw, latest.memoryMU, latest.supervisionStaff]) checkedInteger(value);
    const receipt = meter.workReceipts[latest.receiptKey];
    if (receipt) assertFacilityTariffGrant(state, receipt, job.companyId, latest.poolId, latest.week, { category: 'development', workloadKind: stage === 'generation' ? 'inference' : 'general' }, content);
    const limit = stage === 'generation' ? Math.min(latest.remainingBefore, mulDiv(latest.supervisionStaff, job.generationWorkPerMlWeek, U)) : latest.remainingBefore;
    check(stage === 'generation' ? latest.supervisionStaff > 0 && latest.supervisionStaff <= U : latest.supervisionStaff === 0, 'Synthetic GPU receipt changed its required supervision.');
    check(receipt && latest.week === receipt.lastWeek && latest.week === Math.max(...receipts.map(([, row]) => row.lastWeek))
      && latest.physicalCUw > 0 && latest.physicalCUw <= receipt.physicalCUw && latest.effectiveCUw > 0 && latest.effectiveCUw <= receipt.effectiveCUw
      && latest.effectiveCUw <= latest.remainingBefore && latest.remainingBefore <= meter.requiredWork && latest.memoryMU === meter.memoryMU
      && meter.completedWork === meter.requiredWork - latest.remainingBefore + latest.effectiveCUw
      && latest.effectiveCUw === Math.min(limit, mulDiv(latest.physicalCUw, receipt.multiplierBps, 10000)), 'Latest synthetic GPU grant changed its budget or connected workspace.');
    const requestId = syntheticWorkId(job.id, stage);
    if (latest.week === state.week) {
      const actual = state.slices.compute.fleets[job.companyId].lastGrants.find(item => item.requestId === requestId);
      check(actual && actual.requestedWork === latest.remainingBefore && actual.grantedWork === latest.effectiveCUw, 'Synthetic progress disagrees with the shared allocator.');
    }
    const report = state.slices.compute.costReports?.[job.companyId]?.find(item => item.week === latest.week);
    if (report) {
      const request = report.resources.requests.find(item => item.id === requestId), grant = report.resources.computeGrants.find(item => item.requestId === requestId);
      check(request && grant && request.taskId === job.id && request.category === 'development' && request.memoryMU === meter.memoryMU
        && request.normalizedWorkCUw === latest.remainingBefore && grant.poolId === latest.poolId && grant.physicalCUw === latest.physicalCUw
        && grant.hardwareEffectiveCUw === latest.effectiveCUw && grant.memoryMU === meter.memoryMU && !grant.sharedMemoryMU, 'Synthetic work disagrees with retained settled resource evidence.');
      if (stage === 'generation') check(report.resources.staffGrants.find(item => item.requestId === requestId)?.grants.find(item => item.role === 'ml')?.staffWeeks === latest.supervisionStaff, 'Synthetic supervision differs from the real staff grant.');
    }
  }
}
function assertStaff(meter: SyntheticStaffMeter, job: SyntheticJob, stage: 'review' | 'audit-staff', state: GameState): void {
  record(meter, 'Synthetic staff meter');
  check(meter.role === (stage === 'review' ? 'data' : 'research'), 'Synthetic review changed its required staff role.');
  for (const value of [meter.requiredStaff, meter.completedStaff, meter.grantCount]) checkedInteger(value);
  check(meter.requiredStaff > 0 && meter.completedStaff <= meter.requiredStaff, 'Synthetic review staff budget is invalid.');
  if (meter.latestGrant === null) { check(meter.completedStaff === 0 && meter.grantCount === 0 && meter.firstWeek === null, 'Synthetic review has no staff-grant proof.'); return; }
  const latest = meter.latestGrant; record(latest, 'Latest synthetic staff grant');
  for (const value of [meter.firstWeek, latest.week, latest.remainingBefore, latest.grantedStaff]) checkedInteger(value!);
  check(job.reviewStartedWeek !== null && meter.firstWeek! >= job.reviewStartedWeek && latest.week >= meter.firstWeek! && latest.week <= state.week
    && meter.grantCount > 0 && meter.grantCount <= latest.week - meter.firstWeek! + 1 && meter.completedStaff >= meter.grantCount
    && meter.completedStaff <= meter.grantCount * job.weeklyStaffCap && latest.grantedStaff > 0
    && latest.grantedStaff <= Math.min(job.weeklyStaffCap, latest.remainingBefore) && latest.remainingBefore <= meter.requiredStaff
    && meter.completedStaff === meter.requiredStaff - latest.remainingBefore + latest.grantedStaff, 'Synthetic staff work exceeds its actual grants or timing.');
  if (stage === 'audit-staff') check(job.review.latestGrant && meter.firstWeek! > job.review.latestGrant.week, 'Synthetic audit staff worked before data review finished.');
  const report = state.slices.compute.costReports?.[job.companyId]?.find(item => item.week === latest.week);
  if (report) {
    const requestId = syntheticWorkId(job.id, stage), request = report.resources.requests.find(item => item.id === requestId);
    const grant = report.resources.staffGrants.find(item => item.requestId === requestId)?.grants.find(item => item.role === meter.role)?.staffWeeks ?? 0;
    check(request?.taskId === job.id && request.staffDemand?.find(item => item.role === meter.role)?.staffWeeks === Math.min(job.weeklyStaffCap, latest.remainingBefore)
      && grant === latest.grantedStaff, 'Synthetic review differs from settled staff-grant evidence.');
  }
}
/** Paid source, teacher, work and quarantine receipts form one immutable chain. The teacher and
 * source gates and the generation terms are admission rules; a saved job keeps the terms it
 * was admitted with and is checked for bounds and agreement with its own records. */
export function assertWave26SyntheticState(state: GameState, content: GameContent): void {
  if (state.slices.data.syntheticJobs !== undefined) record(state.slices.data.syntheticJobs, 'Synthetic jobs');
  const entries = Object.entries(state.slices.data.syntheticJobs ?? {}); check(entries.length <= MAX_JOBS, 'Synthetic job history exceeds its bound.');
  const consumed = new Set<string>();
  for (const [key, job] of entries) {
    record(job, 'Synthetic job'); id(key); id(job.companyId); id(job.teacherModelId); id(job.sourcePacketId); id(job.outputPacketId);
    check(SYNTHETIC_DOMAINS.includes(job.domain), 'Synthetic target domain is unknown.');
    for (const value of [job.teacherScoreBps, job.teacherReliabilityBps, job.sourceQualityBps, job.resultQualityBps]) {
      checkedInteger(value); check(value <= 10000, 'Synthetic frozen quality is outside its valid range.');
    }
    checkedInteger(job.dataGeneration);
    check(job.dataGeneration > 0 && job.dataGeneration <= MAX_JOBS
      && job.resultQualityBps > 0 && job.resultQualityBps <= Math.min(job.teacherScoreBps, job.teacherReliabilityBps, job.sourceQualityBps),
    'Synthetic generation or its fixed quality is outside its bounds.');
    for (const value of [job.candidateUnits, job.sourceUnits, job.generationWorkPerMlWeek, job.weeklyStaffCap, job.minimumAccepted]) checkedInteger(value);
    check(job.candidateUnits > 0 && job.generationWorkPerMlWeek > 0 && job.weeklyStaffCap > 0 && job.minimumAccepted > 0 && job.minimumAccepted <= job.candidateUnits,
      'Synthetic job terms are outside their bounds.');
    const commandId = key.slice('synthetic-job:'.length), admission = state.commandReceipts[commandId];
    check(job.id === key && key.startsWith('synthetic-job:') && SUPPORTED_PROTOCOLS.includes(job.protocol) && job.outputPacketId === `synthetic-data:${commandId}`
      && admission?.status === 'accepted' && admission.week === job.startedWeek && state.slices.company.companies[job.companyId], 'Synthetic job has no owned accepted generation admission.');
    checkedInteger(job.startedWeek); check(job.startedWeek <= state.week, 'Synthetic generation starts in the future.');
    check(state.slices.company.postedFacts[`synthetic-fee:${commandId}`], 'Synthetic generation omitted its setup fee.');
    const teacher = state.slices.models.versions[job.teacherModelId], source = state.slices.data.packets[job.sourcePacketId];
    check(teacher && teacher.companyId === job.companyId && source && source.companyId === job.companyId, 'Synthetic source or teacher is missing or foreign.');
    hash(job.sourceKey); hash(job.sourceFingerprint); hash(job.teacherFingerprint);
    const teacherReport = state.slices.models.reports[job.teacherReportId];
    check(same(job.sourceIds, syntheticSourceIds(source)) && job.sourceIds.length > 0 && job.sourceUnits === source.readyUnits
      && teacherReport && teacherReport.modelId === teacher.id && teacherReport.companyId === job.companyId && teacherReport.week <= job.startedWeek
      && same(job.teacherLineageIds, syntheticModelAncestry(state, teacher.id))
      && job.dataGeneration === syntheticDataGeneration(state, job.teacherLineageIds)
      && job.teacherScoreBps === teacher.capabilityBps[job.domain] && job.teacherReliabilityBps === teacher.reliabilityBps && job.sourceQualityBps === source.qualityBps
      && same(job.rights, syntheticRights(state, job, content)), 'Synthetic lineage, audit inputs or restrictive rights changed.');
    for (const sourceId of job.sourceIds) { const identity = `${job.companyId}:${job.domain}:${sourceId}`; check(!consumed.has(identity), 'Repeated or overlapping source units were minted by another synthetic job.'); consumed.add(identity); }
    check(['generating', 'awaiting-review', 'reviewing', 'auditing', 'ready', 'complete'].includes(job.phase) && typeof job.paused === 'boolean', 'Synthetic job phase is invalid.');
    check(job.generation.memoryMU === teacher.residentMU, 'Synthetic generation changed its teacher memory.');
    assertCompute(job.generation, job, 'generation', state, content); assertCompute(job.auditCompute, job, 'audit', state, content);
    assertStaff(job.review, job, 'review', state); assertStaff(job.auditStaff, job, 'audit-staff', state);
    for (const value of [job.generationStaffGranted, job.generationStaffGrantCount, job.lastProgress]) checkedInteger(value);
    check(job.generationStaffGrantCount <= state.week - job.startedWeek + 1 && job.generationStaffGranted <= job.generationStaffGrantCount * U
      && job.generationStaffGranted >= job.generationStaffGrantCount && job.generation.completedWork <= mulDiv(job.generationStaffGranted, job.generationWorkPerMlWeek, U), 'Synthetic teacher work lacks actual ML supervision.');
    if (job.phase === 'generating') check(job.generatedWeek === null && job.generation.completedWork < job.generation.requiredWork, 'Synthetic generation ended without its next phase.');
    else check(job.generation.completedWork === job.generation.requiredWork && job.generatedWeek === job.generation.latestGrant?.week, 'Synthetic review began before real teacher GPU work finished.');
    if (['generating', 'awaiting-review'].includes(job.phase)) check(job.reviewStartedWeek === null && job.reviewCommandId === null && job.review.completedStaff === 0, 'Synthetic review started without a separate paid command.');
    else {
      id(job.reviewCommandId); checkedInteger(job.reviewStartedWeek!);
      const review = state.commandReceipts[job.reviewCommandId!];
      check(review?.status === 'accepted' && review.week === job.reviewStartedWeek && job.reviewStartedWeek! > job.generatedWeek!
        && job.reviewStartedWeek! <= state.week && state.slices.company.postedFacts[`synthetic-fee:${job.reviewCommandId}`], 'Synthetic review has no distinct admitted fee or valid start.');
    }
    if (['generating', 'awaiting-review', 'reviewing'].includes(job.phase)) check(job.auditCompute.completedWork === 0 && job.auditStaff.completedStaff === 0 && job.audit === null, 'Synthetic audit skipped data review.');
    else check(job.review.completedStaff === job.review.requiredStaff, 'Synthetic data review is unfinished.');
    if (['ready', 'complete'].includes(job.phase)) {
      check(job.auditCompute.completedWork === job.auditCompute.requiredWork && job.auditStaff.completedStaff === job.auditStaff.requiredStaff, 'Synthetic accepted evidence skipped paid verification.');
      assertAudit(job);
      check(job.completedWeek === Math.max(job.auditCompute.latestGrant!.week, job.auditStaff.latestGrant!.week)
        && job.availableWeek === job.completedWeek! + 1 && (job.phase === 'ready' ? job.availableWeek > state.week : job.availableWeek <= state.week), 'Synthetic delivery boundary changed.');
    } else check(job.completedWeek === null && job.availableWeek === null && job.audit === null, 'Unfinished synthetic work created accepted evidence.');
    const packet = state.slices.data.packets[job.outputPacketId];
    if (job.phase === 'complete') assertSyntheticPacket(packet, job); else check(!packet, 'Synthetic data appeared before its audit was delivered.');
  }
  for (const packet of Object.values(state.slices.data.packets)) if (packet.synthetic || packet.catalogId === RULES.catalogId || packet.sourceIds?.some(id => id.startsWith('synthetic-'))) {
    const job = packet.synthetic && state.slices.data.syntheticJobs?.[packet.synthetic.jobId];
    check(job && job.phase === 'complete' && packet.id === job.outputPacketId, 'A synthetic packet has no unique paid audited source or was copied/curated to inflate it.');
    assertSyntheticPacket(packet, job as SyntheticJob);
  }
}
/** The audit is what the job recorded when it finished: its counts must add up to the
 * candidates, and the accepted units must meet the minimum fixed at admission. */
function assertAudit(job: SyntheticJob): void {
  const audit = job.audit; record(audit, 'Synthetic audit');
  hash(audit!.fingerprint); id(audit!.bankId); check(typeof audit!.protocol === 'string', 'Synthetic audit protocol is invalid.');
  for (const value of [audit!.acceptedUnits, audit!.sourceOverlapUnits, audit!.holdoutOverlapUnits, audit!.qualityRejectedUnits, audit!.qualityBps]) checkedInteger(value);
  check(audit!.qualityBps === job.resultQualityBps
    && audit!.acceptedUnits + audit!.sourceOverlapUnits + audit!.holdoutOverlapUnits + audit!.qualityRejectedUnits === job.candidateUnits
    && Array.isArray(audit!.acceptedCaseIds) && audit!.acceptedCaseIds.length === audit!.acceptedUnits && new Set(audit!.acceptedCaseIds).size === audit!.acceptedUnits
    && Array.isArray(audit!.quarantinedCaseIds) && audit!.quarantinedCaseIds.length === job.candidateUnits - audit!.acceptedUnits
    && new Set(audit!.quarantinedCaseIds).size === audit!.quarantinedCaseIds.length && !audit!.acceptedCaseIds.some(caseId => audit!.quarantinedCaseIds.includes(caseId))
    && audit!.acceptedUnits >= job.minimumAccepted, 'Synthetic accepted evidence does not reconcile with its audit.');
  // The stored fingerprint seals the recorded audit to the job's teacher and source.
  const { fingerprint, ...recorded } = audit!;
  check(fingerprint === canonicalStateHash({ ...recorded, teacher: job.teacherFingerprint, source: job.sourceFingerprint }), 'Synthetic audit differs from its sealed fingerprint.');
}
/** The delivered packet carries exactly the audited units, quality, rights and provenance of its job. */
function assertSyntheticPacket(packet: DataPacket | undefined, job: SyntheticJob): void {
  const provenance = packet?.synthetic;
  check(packet && provenance && job.audit && packet.id === job.outputPacketId && packet.companyId === job.companyId && packet.prepared
    && packet.rawUnits === job.audit.acceptedUnits && packet.readyUnits === job.audit.acceptedUnits && packet.qualityBps === job.audit.qualityBps
    && same(packet.rights, job.rights) && !packet.parentPacketId && packet.broadUnits === 0 && packet.behaviorUnits === 0
    && same(packet.sourceIds, [`synthetic-source:${job.sourceKey}`]) && DOMAINS.every(domain => packet.coverageBps[domain] === (domain === job.domain ? 10000 : 0))
    && provenance.jobId === job.id && provenance.teacherModelId === job.teacherModelId && provenance.teacherFingerprint === job.teacherFingerprint
    && provenance.sourcePacketId === job.sourcePacketId && same(provenance.sourceIds, job.sourceIds) && provenance.sourceKey === job.sourceKey
    && provenance.domain === job.domain && provenance.auditFingerprint === job.audit.fingerprint
    && provenance.generation === job.dataGeneration, 'Synthetic data changed its accepted units, rights or quarantine.');
}
export function assertSyntheticTraining(state: GameState, run: TrainingRun): void {
  const plan = run.plan; if (!plan) return;
  check(run.evidence.synthetic === undefined, 'Aggregate training evidence claimed an original synthetic packet receipt.');
  const packetIds = [...plan.corpus.packetIds, ...(plan.replay?.corpus.packetIds ?? []), ...(plan.curriculum?.tracks ?? []).flatMap(track => track.corpus.packetIds)];
  const synthetic = packetIds.some(id => !!state.slices.data.packets[id]?.synthetic || state.slices.data.packets[id]?.sourceIds?.some(source => source.startsWith('synthetic-')));
  if (plan.kind !== 'synthetic') {
    check(!synthetic, 'Audited synthetic evidence was used outside the targeted synthetic curriculum.');
    check(plan.synthetic === undefined, 'An ordinary recipe invented synthetic training targets.'); return;
  }
  // The receipt is what admission recorded; it is checked against its job, not rebuilt.
  const receipt = plan.synthetic; record(receipt, 'Synthetic training receipt');
  const job = state.slices.data.syntheticJobs?.[receipt!.jobId];
  check(job && job.phase === 'complete' && job.audit && job.companyId === run.companyId && receipt!.packetId === run.packetId && job.outputPacketId === run.packetId
    && same(plan.corpus.packetIds, [run.packetId]) && !plan.replay && !plan.curriculum
    && receipt!.teacherModelId === job.teacherModelId && receipt!.domain === job.domain && receipt!.teacherScoreBps === job.teacherScoreBps
    && receipt!.acceptedUnits === job.audit.acceptedUnits && receipt!.sourceKey === job.sourceKey && receipt!.auditFingerprint === job.audit.fingerprint,
  'Synthetic training changed its accepted units or audit lineage.');
  checkedInteger(receipt!.targetBps);
  check(receipt!.targetBps <= receipt!.teacherScoreBps && !syntheticModelAncestry(state, run.baseModelId).includes(job!.teacherModelId),
    'Synthetic training exceeded its teacher or trained the teacher on its own answers.');
  check(job!.availableWeek! <= run.startedWeek && plan.feeCents > 0 && !plan.adapter && !plan.profileApplied && !plan.methods.includes('R3'), 'Targeted training preceded its paid evidence or separate setup.');
}

import { OPERATIONAL_LOG_SOURCES } from '../contracts/operational-logs';
import type { OperationalLogBucket } from '../contracts/operational-logs';
import type { GameState } from '../contracts/types';
import { OPERATIONAL_LOG_CATALOG_ID, operationalLogSourceId } from '../modules/operational-logs';
import { canonicalEqual } from './canonical';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function count(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
}

function bucketInBounds(bucket: OperationalLogBucket | undefined, week: number): boolean {
  return !!bucket && count(bucket.units, 50_000) && bucket.units > 0
    && count(bucket.qualityUnits, bucket.units * 10_000) && count(bucket.lastWeek, week) && bucket.lastWeek > 0;
}

export function assertOperationalLogs(state: GameState): void {
  const { data, company } = state.slices;
  const buckets = data.operationalLogs;
  check(buckets && typeof buckets === 'object' && !Array.isArray(buckets), 'Operational log collections are missing.');
  for (const [companyId, sources] of Object.entries(buckets)) {
    check(Object.hasOwn(company.companies, companyId) && sources && typeof sources === 'object'
      && !Array.isArray(sources) && Object.keys(sources).length > 0, 'Operational logs have no company or sources.');
    for (const [source, bucket] of Object.entries(sources)) {
      check(OPERATIONAL_LOG_SOURCES.some(id => id === source) && bucketInBounds(bucket, state.week)
        && Object.keys(bucket).sort().join() === 'lastWeek,qualityUnits,units', 'Operational log bucket is invalid.');
    }
  }
  const rootCounts = new Map<string, number>();
  for (const packet of Object.values(data.packets)) {
    const provenance = packet.operationalLog;
    check((packet.catalogId === OPERATIONAL_LOG_CATALOG_ID) === (provenance !== undefined),
      'Operational log packet changed its collection provenance.');
    if (!provenance) continue;
    const companyId = packet.companyId!;
    check(OPERATIONAL_LOG_SOURCES.includes(provenance.source) && bucketInBounds(provenance, state.week)
      && Object.keys(provenance).sort().join() === 'lastWeek,packagedWeek,qualityUnits,source,units'
      && count(provenance.packagedWeek, state.week) && provenance.lastWeek < provenance.packagedWeek
      && packet.rawUnits === provenance.units
      && canonicalEqual(packet.sourceIds, [operationalLogSourceId(companyId, provenance.source)])
      && packet.behaviorUnits === (provenance.source === 'incident-cases' ? packet.rawUnits : 0) && packet.broadUnits === 0
      && packet.rights.hosted && packet.rights.weights && !packet.rights.feedback,
    'Operational log packet lost its exact owner, origin, volume or rights.');
    check(packet.policy === undefined && packet.synthetic === undefined && packet.feedback === undefined && packet.advancedCoverageBps === undefined
      && packet.purchaseFactId === undefined, 'Operational logs acquired unrelated paid or reviewed evidence.');
    const jobs = Object.values(data.preparationJobs).filter(job => job.packetId === packet.id);
    const current = jobs.filter(job => job.status !== 'cancelled');
    check(current.length <= 1 && (!packet.prepared || current.length === 1) && (!packet.parentPacketId || jobs.length === 1),
      'Operational log dataset has no unique preparation.');
    for (const job of jobs) {
      const admission = state.commandReceipts[job.id.slice('preparation-'.length)];
      check(job.id.startsWith('preparation-') && job.companyId === companyId && job.startedWeek > provenance.packagedWeek
        && admission?.week === job.startedWeek && admission.status === 'accepted',
      'Operational log dataset lacks a subsequent accepted preparation.');
      check((job.status === 'cancelled' || packet.prepared === (job.status === 'complete')) && packet.readyUnits === (packet.prepared ? packet.rawUnits : 0),
        'Operational log dataset became ready before its data-staff work finished.');
    }
    if (!current.length) check(packet.readyUnits === 0, 'Raw operational logs cannot be used for training.');
    if (packet.parentPacketId) {
      check(canonicalEqual(data.packets[packet.parentPacketId]?.operationalLog, provenance),
        'Operational log revision changed its collection history.');
    } else {
      const delivery = state.commandReceipts[packet.id.slice('oplog:'.length)];
      check(packet.id.startsWith('oplog:') && delivery?.status === 'accepted' && delivery.week === provenance.packagedWeek
        && packet.qualityBps === Math.floor(provenance.qualityUnits / provenance.units) && packet.revision === 0,
      'Operational log dataset has no matching packaging receipt or has changed its original quality.');
      const roots = (rootCounts.get(companyId) ?? 0) + 1;
      check(roots <= 32, 'Operational log packages exceed their company limit.');
      rootCounts.set(companyId, roots);
    }
  }
}

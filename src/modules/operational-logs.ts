import { SLOT_DEFINITIONS } from '../content/slots';
import { isRetiredSlot } from '../contracts/fleet';
import { OPERATIONAL_LOG_SOURCES } from '../contracts/operational-logs';
import type { LogSource, OperationalLogProvenance } from '../contracts/operational-logs';
import type { CommandQuote, DataPacket, DataSlice, DomainResult, GameCommand, GameState, Rejection } from '../contracts/types';
import { checkedAdd, mulDiv } from '../core/math';

export const OPERATIONAL_LOG_CATALOG_ID = 'operational-logs';
export const OPERATIONAL_LOG_LIMITS = { minPackageUnits: 100, bucketUnits: 50_000, packagesPerCompany: 32, caseQualityBps: 8500 } as const;
export const OPERATIONAL_LOG_LABELS: Readonly<Record<LogSource, string>> = {
  conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use', 'incident-cases': 'Incident cases',
};

export function operationalLogSourceId(companyId: string, source: LogSource): string {
  return `oplog-source:${companyId}:${source}`;
}

export function operationalLogCoverage(source: LogSource): DataPacket['coverageBps'] {
  return {
    conversation: source === 'conversation' ? 8000 : source === 'incident-cases' ? 3000 : 1500,
    documents: source === 'documents' ? 8000 : 1500,
    coding: source === 'coding' ? 8000 : 1500,
    tools: source === 'tools' ? 8000 : 1500,
  };
}

export function validateOperationalLogPackage(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const { companyId, payload } = command;
  if (payload.kind !== 'package_operational_logs' || !OPERATIONAL_LOG_SOURCES.includes(payload.source)) {
    return { code: 'INVALID_COMMAND', message: 'Choose an available source of operational logs.' };
  }
  const bucket = state.slices.data.operationalLogs[companyId]?.[payload.source];
  if (!bucket || bucket.units < OPERATIONAL_LOG_LIMITS.minPackageUnits) {
    return { code: 'NOT_READY', message: `Collect at least ${OPERATIONAL_LOG_LIMITS.minPackageUnits} units from this source.` };
  }
  const packets = Object.values(state.slices.data.packets)
    .filter(packet => packet.companyId === companyId && packet.catalogId === OPERATIONAL_LOG_CATALOG_ID);
  const queued = state.queuedCommands.filter(other => other.id !== command.id && other.companyId === companyId
    && other.payload.kind === 'package_operational_logs');
  if (queued.some(other => other.payload.kind === 'package_operational_logs' && other.payload.source === payload.source)) {
    return { code: 'ALREADY_ACTIVE', message: 'This log source is already queued for packaging.' };
  }
  if (packets.length + queued.length >= OPERATIONAL_LOG_LIMITS.packagesPerCompany) {
    return { code: 'CAPACITY_EXCEEDED', message: 'This company has reached its operational-log dataset limit.' };
  }
}

export function quoteOperationalLogPackage(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const { payload, companyId } = command;
  if (payload.kind !== 'package_operational_logs') throw new Error('Expected an operational log package.');
  const bucket = state.slices.data.operationalLogs[companyId]?.[payload.source];
  if (!bucket) throw new Error('Operational log source is missing.');
  const qualityBps = Math.floor(bucket.qualityUnits / bucket.units);
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: `Package ${bucket.units} ${OPERATIONAL_LOG_LABELS[payload.source].toLowerCase()} units at quality ${qualityBps / 100}. Prepare the dataset before training.` };
}

export function applyOperationalLogPackage(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const { payload, companyId } = command;
  if (payload.kind !== 'package_operational_logs') return {};
  const data = structuredClone(state.slices.data), source = payload.source;
  const buckets = data.operationalLogs[companyId], bucket = buckets[source];
  if (!bucket) throw new Error('Operational log source is missing.');
  const id = 'oplog:' + command.id, company = state.slices.company.companies[companyId];
  const operationalLog: OperationalLogProvenance = { ...bucket, source, packagedWeek: state.week };
  const name = `${company.name} ${OPERATIONAL_LOG_LABELS[source].toLowerCase()} logs, week ${state.week}`;
  data.packets[id] = {
    id, name, companyId, catalogId: OPERATIONAL_LOG_CATALOG_ID, sourceIds: [operationalLogSourceId(companyId, source)],
    rawUnits: bucket.units, readyUnits: 0, prepared: false,
    qualityBps: Math.floor(bucket.qualityUnits / bucket.units), coverageBps: operationalLogCoverage(source),
    behaviorUnits: source === 'incident-cases' ? bucket.units : 0, broadUnits: 0, revision: 0,
    rights: { hosted: true, weights: true, feedback: false }, operationalLog,
  };
  delete buckets[source];
  if (!Object.keys(buckets).length) delete data.operationalLogs[companyId];
  return { updates: { data }, messages: [{ companyId, category: 'project', message: `${name} is available for normal data preparation.` }] };
}

export function resolveFleetData(data: DataSlice, state: Readonly<GameState>, week: number): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  function accumulate(companyId: string, source: LogSource, units: number, qualityBps: number): void {
    if (!units) return;
    const buckets = data.operationalLogs[companyId] ??= {};
    const bucket = buckets[source] ??= { units: 0, qualityUnits: 0, lastWeek: week };
    const accepted = Math.min(units, Math.max(0, OPERATIONAL_LOG_LIMITS.bucketUnits - bucket.units));
    if (accepted > 0) {
      bucket.units = checkedAdd(bucket.units, accepted);
      bucket.qualityUnits = checkedAdd(bucket.qualityUnits, mulDiv(accepted, qualityBps, 1));
      bucket.lastWeek = week;
      if (bucket.units === OPERATIONAL_LOG_LIMITS.bucketUnits) messages.push({ companyId, category: 'project',
        message: `${OPERATIONAL_LOG_LABELS[source]} storage is full. Packaging makes room for new logs.` });
    }
  }
  for (const receipt of Object.values(state.slices.fleet.receipts)) {
    if (receipt.week !== week) continue;
    const assignment = state.slices.fleet.assignments[receipt.assignmentId];
    if (isRetiredSlot(assignment.slotId)) continue;
    if (assignment.slotId === 'data-curator') {
      for (const effect of receipt.effects) {
        if (effect.kind !== 'data-staff') continue;
        const job = data.preparationJobs[effect.jobId];
        if (!job || job.companyId !== assignment.companyId || job.status !== 'running'
          || effect.staffWeeks > job.requiredStaff - job.completedStaff) throw new Error('Data curator effect exceeds its eligible preparation work.');
        job.completedStaff = checkedAdd(job.completedStaff, effect.staffWeeks);
        job.lastProgress = checkedAdd(job.lastProgress, effect.staffWeeks);
      }
    }
    accumulate(assignment.companyId, SLOT_DEFINITIONS[assignment.slotId].logs.domain, receipt.logUnits, receipt.logQualityBps);
  }
  for (const incident of Object.values(state.slices.fleet.incidents)) {
    if (incident.status === 'investigated' && incident.resolvedWeek === week) {
      accumulate(incident.companyId, 'incident-cases', incident.caseUnits, OPERATIONAL_LOG_LIMITS.caseQualityBps);
    }
  }
  return messages;
}

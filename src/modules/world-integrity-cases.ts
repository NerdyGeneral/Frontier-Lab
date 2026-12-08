import { INCIDENT_RULES } from '../content/incidents';
import type { IncidentRecord } from '../contracts/fleet';
import type { DataPacket, DataSlice, DomainResult, GameState } from '../contracts/types';
import { canonicalStateHash } from '../core/canonical';
import { containmentSnapshotKey } from './world-model-availability';

export const INTEGRITY_CASE_CATALOG_ID = 'world-integrity-cases';
export const integrityCaseId = (companyId: string, modelId: string, week: number) => `integrity-${week}-${canonicalStateHash({ companyId, modelId })}`;
export const integrityPacketId = (caseId: string) => 'data-' + caseId;
export const integrityIncidentId = (companyId: string, modelId: string, week: number) =>
  `incident:${companyId}:${week}:integrity:${canonicalStateHash(modelId)}`;

/** World authorizes the packet; the Lab is the sole owner allowed to create it. */
export function pendingIntegrityCases(state: Readonly<GameState>) {
  return (state.slices.world?.containment.integrityCases ?? []).filter(row => row.mintedPacketId !== null
    && !Object.hasOwn(state.slices.data.packets, row.mintedPacketId));
}

export function mintIntegrityCases(state: Readonly<GameState>, data: DataSlice): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const row of pendingIntegrityCases(state)) {
    const model = state.slices.models.versions[row.modelId], id = row.mintedPacketId!;
    const packet: DataPacket = { id, companyId: row.companyId, name: 'Integrity failure cases · ' + model.name,
      catalogId: INTEGRITY_CASE_CATALOG_ID, sourceIds: [row.id], revision: 0, rawUnits: row.behaviorUnits, readyUnits: row.behaviorUnits,
      qualityBps: row.qualityBps, coverageBps: { conversation: 0, documents: 0, coding: 0, tools: 0 },
      rights: { hosted: true, weights: true, feedback: false }, prepared: true, behaviorUnits: row.behaviorUnits, broadUnits: 0,
      integrityCase: { caseId: row.id, modelId: row.modelId, week: row.week, behaviorUnits: row.behaviorUnits, qualityBps: row.qualityBps } };
    data.packets[id] = packet;
    messages.push({ companyId: row.companyId, category: 'project', message: `${packet.name} is ready with ${row.behaviorUnits} reviewed behaviour cases.` });
  }
  return messages;
}

/** Fleet reads the World result after resolve and files the same incident week. */
export function integrityIncidentsThisWeek(state: Readonly<GameState>, week: number): IncidentRecord[] {
  const containment = state.slices.world?.containment;
  if (containment?.last?.week !== week) return [];
  const cases = containment.integrityCases.filter(row => row.week === week);
  const versions = state.slices.models.versions;
  const sourceByKey = new Map(cases.map(row => [containmentSnapshotKey(versions[row.modelId]), row.modelId]));
  return containment.last.changes.filter(change => change.rogue).map<IncidentRecord>(change => {
    const modelId = sourceByKey.get(change.modelKey) ?? change.modelKey;
    return { id: integrityIncidentId(change.companyId, modelId, week), type: 'integrity', companyId: change.companyId, week,
      source: { kind: 'model', modelId }, responseCostCents: 0, trustLossBps: 0, status: 'open', respondByWeek: week + INCIDENT_RULES.respondWeeks,
      investigation: null, compensation: null, resolvedWeek: null, trustRecoveredBps: 0, caseUnits: 0,
      promptUntilWeek: week + INCIDENT_RULES.promptResponseWeeks, trustCharge: null };
  }).filter(row => !Object.hasOwn(state.slices.fleet.incidents, row.id));
}

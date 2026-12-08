import { INCIDENT_RESPONSES, INCIDENT_TYPES } from '../content/incidents';
import type { IncidentRecord } from '../contracts/fleet';
import type { CommandQuote, DomainResult, GameCommand, GameState, Rejection } from '../contracts/types';
import { mulDiv } from '../core/math';
import { lateTrustRecoveryBps, promptResponseOpen, promptTrustCostBps } from './incidents';
import type { IncidentResponseKind } from './incidents';
import { formatWorkPoints, WORK_POINT_LABELS } from './workforce-points';

export function validateIncidentResponse(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const { payload, companyId } = command;
  if (payload.kind !== 'respond_to_incident' || (payload.response !== 'investigate' && payload.response !== 'compensate'))
    return { code: 'INVALID_COMMAND', message: 'Choose an incident response.' };
  const incident = state.slices.fleet.incidents[payload.incidentId];
  if (incident?.companyId !== companyId || incident.status !== 'open' || Math.max(state.week, command.issuedForWeek) > incident.respondByWeek)
    return { code: 'NOT_READY', message: 'Choose one of your open incidents with time left to respond.' };
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === companyId && other.payload.kind === 'respond_to_incident'
    && other.payload.incidentId === incident.id)) return { code: 'ALREADY_ACTIVE', message: 'A response is already queued for this incident.' };
}

/** What a response does to the incident's trust if it takes effect in `week`, in words for the player. */
export function incidentResponseTrustSummary(incident: IncidentRecord, response: IncidentResponseKind, week: number): string {
  const points = (bps: number) => `${bps / 100} trust ${bps === 100 ? 'point' : 'points'}`;
  if (promptResponseOpen(incident, week)) return `Prompt response: costs ${points(promptTrustCostBps(incident, response))} instead of ${points(incident.trustLossBps)}, and this week's trust gain is kept.`;
  return `Late response: the full ${points(incident.trustLossBps)} was already lost; this restores ${points(lateTrustRecoveryBps(incident, response))}${response === 'investigate' ? ' when the investigation completes' : ''}.`;
}

export function quoteIncidentResponse(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const { payload } = command;
  if (payload.kind !== 'respond_to_incident') throw new Error('Expected an incident response.');
  const incident = state.slices.fleet.incidents[payload.incidentId];
  const trust = incidentResponseTrustSummary(incident, payload.response, Math.max(state.week + 1, command.issuedForWeek));
  if (payload.response === 'investigate') {
    const { staffWeeks, maxStaffPerWeek, role } = INCIDENT_RESPONSES.investigate;
    const weeks = Math.ceil(staffWeeks / maxStaffPerWeek), cases = INCIDENT_TYPES[incident.type].caseUnits;
    return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: `Investigate with ${formatWorkPoints(staffWeeks)} ${WORK_POINT_LABELS[role]} points over at least ${weeks} weeks and record ${cases} behavior cases. ${trust}` };
  }
  const { costMultiplierBps } = INCIDENT_RESPONSES.compensate;
  return { upfrontCostCents: mulDiv(incident.responseCostCents, costMultiplierBps, 10000), weeklyCostDeltaCents: 0,
    summary: `Compensate customers at the next weekly boundary. ${trust}` };
}

export function applyIncidentResponse(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const { payload, companyId, id: commandId } = command;
  if (payload.kind !== 'respond_to_incident') return {};
  const fleet = structuredClone(state.slices.fleet), incident = fleet.incidents[payload.incidentId], week = state.week;
  // Fleet's commit handler has already charged in full any incident whose prompt window ended before this week.
  const prompt = promptResponseOpen(incident, week);
  if (prompt) incident.trustCharge = { week, bps: promptTrustCostBps(incident, payload.response), prompt: true };
  if (payload.response === 'investigate') {
    incident.status = 'investigating';
    incident.investigation = { commandId, startedWeek: week, requiredStaff: INCIDENT_RESPONSES.investigate.staffWeeks, completedStaff: 0 };
    return { updates: { fleet } };
  }
  const costCents = quoteIncidentResponse(state, command).upfrontCostCents;
  incident.status = 'compensated';
  incident.compensation = { commandId, costCents };
  incident.resolvedWeek = week;
  incident.trustRecoveredBps = prompt ? 0 : lateTrustRecoveryBps(incident, 'compensate');
  return { updates: { fleet }, facts: [{ id: `compensation:${commandId}`, companyId, week, sourceId: incident.id,
    category: 'operating', amountCents: costCents, label: 'Customer compensation', kind: 'expense' }] };
}

import { INCIDENT_RESPONSES, INCIDENT_TYPES } from '../content/incidents';
import type { CommandQuote, DomainResult, GameCommand, GameState, Rejection } from '../contracts/types';
import { mulDiv } from '../core/math';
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

export function quoteIncidentResponse(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const { payload } = command;
  if (payload.kind !== 'respond_to_incident') throw new Error('Expected an incident response.');
  const incident = state.slices.fleet.incidents[payload.incidentId];
  if (payload.response === 'investigate') {
    const { staffWeeks, maxStaffPerWeek, recoveryShareBps, role } = INCIDENT_RESPONSES.investigate;
    const weeks = Math.ceil(staffWeeks / maxStaffPerWeek), cases = INCIDENT_TYPES[incident.type].caseUnits;
    return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: `Investigate with ${formatWorkPoints(staffWeeks)} ${WORK_POINT_LABELS[role]} points over at least ${weeks} weeks. Completion restores ${recoveryShareBps / 100}% of the trust lost and records ${cases} behavior cases.` };
  }
  const { costMultiplierBps, recoveryShareBps } = INCIDENT_RESPONSES.compensate;
  return { upfrontCostCents: mulDiv(incident.responseCostCents, costMultiplierBps, 10000), weeklyCostDeltaCents: 0,
    summary: `Compensate customers at the next weekly boundary to restore ${recoveryShareBps / 100}% of the trust lost.` };
}

export function applyIncidentResponse(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const { payload, companyId, id: commandId } = command;
  if (payload.kind !== 'respond_to_incident') return {};
  const fleet = structuredClone(state.slices.fleet), incident = fleet.incidents[payload.incidentId], week = state.week;
  if (payload.response === 'investigate') {
    incident.status = 'investigating';
    incident.investigation = { commandId, startedWeek: week, requiredStaff: INCIDENT_RESPONSES.investigate.staffWeeks, completedStaff: 0 };
    return { updates: { fleet } };
  }
  const costCents = quoteIncidentResponse(state, command).upfrontCostCents;
  incident.status = 'compensated';
  incident.compensation = { commandId, costCents };
  incident.resolvedWeek = week;
  incident.trustRecoveredBps = mulDiv(incident.trustLossBps, INCIDENT_RESPONSES.compensate.recoveryShareBps, 10000);
  return { updates: { fleet }, facts: [{ id: `compensation:${commandId}`, companyId, week, sourceId: incident.id,
    category: 'operating', amountCents: costCents, label: 'Customer compensation', kind: 'expense' }] };
}

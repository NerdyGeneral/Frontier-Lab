import type { SlotAssignment } from '../contracts/fleet';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameCommand, GameState, Rejection } from '../contracts/types';
import type { LegacyResearchAssistantCommand } from '../contracts/wave4-research';
import { canonicalEqual } from '../core/canonical';
import { isCapabilitySuite } from './evaluation-classification';

export const legacyAssistantMigrationId = (companyId: string): string => `legacy-research-assistant:${companyId}`;

export function legacyAssistantCapabilityReport(state: Readonly<GameState>, companyId: string, modelId: string) {
  return Object.values(state.slices.models.reports).filter(report => report.companyId === companyId && report.modelId === modelId
    && report.heldOut && report.week <= state.week && isCapabilitySuite(report.suiteId))
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id))[0];
}

export function legacyAssistantScaleCU(maxAssistedFte: number): number {
  // The retired system used 0.25 baseline CU-weeks per assisted staff-week.
  return Math.ceil(maxAssistedFte / U) * (U / 4);
}

export function isMigratedResearchAssistantAssignment(state: Readonly<GameState>, slot: SlotAssignment): boolean {
  const history = state.slices.research.legacyAssistants?.[slot.companyId];
  return !!history && slot.slotId === 'research-assistant' && slot.commandId === legacyAssistantMigrationId(slot.companyId)
    && slot.assignedWeek === history.migratedWeek && slot.modelId === history.assistant.modelId && slot.reportId === history.reportId;
}

export function legacyAssistantAssignment(companyId: string, week: number, commandId: string, payload: LegacyResearchAssistantCommand,
  reportId: string, previous: SlotAssignment | undefined): SlotAssignment {
  return {
    id: `${companyId}:research-assistant`, companyId, slotId: 'research-assistant', siteId: null, modelId: payload.modelId,
    reportId, assignedWeek: week, commandId, status: payload.enabled ? 'active' : 'paused',
    scaleCU: legacyAssistantScaleCU(payload.maxAssistedFte), oversightBps: 5000,
    automation: previous?.automation ?? {}, logCarry: 0, firstOutputWeek: null,
    totals: { outputUnits: 0, executedCUw: 0, faults: 0, incidents: 0, logUnits: 0 },
    previous: previous ? { modelId: previous.modelId, reportId: previous.reportId, untilWeek: week } : null,
  };
}

export function validateLegacyAssistantCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const { companyId, payload } = command, proof = state.slices.research.legacyAssistantCommands?.[command.id];
  if (payload.kind !== 'configure_research_assistant' || !proof || proof.companyId !== companyId
    || state.week !== proof.issuedForWeek || command.issuedForWeek !== proof.issuedForWeek || !canonicalEqual(proof.payload, payload)) {
    return { code: 'INVALID_COMMAND', message: 'Use the Research assistant model slot to make new assignments.' };
  }
  if (!Object.values(state.slices.research.systemRollouts).some(rollout => rollout.companyId === companyId
    && rollout.method === 'research-assistant' && rollout.status === 'active')) {
    return { code: 'NOT_READY', message: 'Finish the research-assistant rollout and wait for activation.' };
  }
  const model = state.slices.models.versions[payload.modelId];
  if (!model || model.companyId !== companyId || model.capabilityBps.coding < 6500 || model.capabilityBps.tools < 6000
    || !legacyAssistantCapabilityReport(state, companyId, payload.modelId)) {
    return { code: 'NOT_READY', message: 'Choose your evaluated coding 65 / tools 60 model for reviewed research assistance.' };
  }
  if (!Number.isSafeInteger(payload.maxAssistedFte) || payload.maxAssistedFte < U / 4 || payload.maxAssistedFte > 4 * U
    || payload.maxAssistedFte % (U / 4)) {
    return { code: 'INVALID_COMMAND', message: 'Choose 5–80 assisted Research points in steps of 5.' };
  }
}

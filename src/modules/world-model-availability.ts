import { CORRUPTION_RULES, DEFENDER_RULES } from '../content/governance/containment';
import { slotAssignmentId } from '../contracts/fleet';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameState, ModelVersion } from '../contracts/types';

/** Runtime variants share the stored integrity of their underlying trained snapshot. */
export function containmentSnapshotKey(model: ModelVersion): string {
  return model.runtimeVariant?.sourceModelId ?? model.id;
}

export function modelCorruptionBps(state: Readonly<GameState>, modelId: string, atWeek = state.week): number {
  const model = state.slices.models.versions[modelId];
  if (!model || state.slices.world?.unlockedWeek == null) return 0;
  const key = containmentSnapshotKey(model), pending = state.slices.world.containment.restoring[key];
  return pending && pending.untilWeek <= atWeek ? 0 : state.slices.world.containment.corruptionBps[key] ?? 0;
}

export function modelRestorationUntilWeek(state: Readonly<GameState>, modelId: string, atWeek = state.week): number | null {
  const model = state.slices.models.versions[modelId];
  if (!model || state.slices.world?.unlockedWeek == null) return null;
  const ends = state.slices.world.containment.restoring[containmentSnapshotKey(model)]?.untilWeek;
  return ends !== undefined && atWeek < ends ? ends : null;
}

/** A manual shutdown affects this exact operating version. Integrity remains shared across variants. */
export function manualModelOffline(state: Readonly<GameState>, modelId: string): boolean {
  return state.slices.models.versions[modelId]?.offline === true;
}

export function manualModelOfflineReason(state: Readonly<GameState>, modelId: string): string | undefined {
  return manualModelOffline(state, modelId) ? 'This model was taken offline. Bring it online to use it for live work.' : undefined;
}

export function hasPendingModelOnlineForSnapshot(state: Readonly<GameState>, companyId: string, key: string): boolean {
  return state.queuedCommands.some(command => {
    if (command.companyId !== companyId || command.payload.kind !== 'set_model_offline' || command.payload.offline) return false;
    const model = state.slices.models.versions[command.payload.modelId];
    return !!model && containmentSnapshotKey(model) === key;
  });
}

export function modelIntegrityUnavailableReason(state: Readonly<GameState>, modelId: string, atWeek = state.week): string | undefined {
  const restoration = modelRestoringReason(state, modelId, atWeek);
  if (restoration) return restoration;
  if (modelCorruptionBps(state, modelId, atWeek) >= CORRUPTION_RULES.rogueBps) {
    return 'This model is compromised. Take its live versions offline, then restore its integrity or choose another model.';
  }
}

export function modelUnavailableReason(state: Readonly<GameState>, modelId: string, atWeek = state.week): string | undefined {
  return modelIntegrityUnavailableReason(state, modelId, atWeek) ?? manualModelOfflineReason(state, modelId);
}

export function modelRestoringReason(state: Readonly<GameState>, modelId: string, atWeek = state.week): string | undefined {
  const week = modelRestorationUntilWeek(state, modelId, atWeek);
  return week === null ? undefined : `This model is offline for integrity restoration until Week ${week}.`;
}

export function defenderLimitCU(state: Readonly<GameState>, companyId = state.playerCompanyId): number {
  const assignment = state.slices.fleet.assignments[slotAssignmentId(companyId, 'world.defender')];
  return state.slices.world?.containment.defenderLimitCU[companyId]
    ?? (assignment?.status === 'active' ? assignment.scaleCU / U : DEFENDER_RULES.defaultLimitCU);
}

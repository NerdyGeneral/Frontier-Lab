import type { CommandPayload, GameState, Rejection } from '../contracts/types';
import type { TrainingOptions } from './lab-planner';

export function cancelledDatasetRevision(state: Readonly<GameState>, packetId: string): boolean {
  return !!state.slices.data.packets[packetId]?.parentPacketId && Object.values(state.slices.data.preparationJobs).some(job => job.packetId === packetId && job.status === 'cancelled');
}

export function validDatasetArchiveCommand(payload: Extract<CommandPayload, { kind: 'set_dataset_archived' }>): boolean {
  return typeof payload.archived === 'boolean' && typeof payload.packetId === 'string' && !!payload.packetId.trim() && payload.packetId.length <= 160
    && !['__proto__', 'constructor', 'prototype'].includes(payload.packetId) && Object.keys(payload).sort().join() === 'archived,kind,packetId';
}

/** Admission only. Saved work and ancestry continue to read the original packet. */
export function datasetAvailableForNewWork(state: Readonly<GameState>, companyId: string, packetId: string): boolean {
  return !state.slices.data.packets[packetId]?.archived && !cancelledDatasetRevision(state, packetId) && !state.queuedCommands.some(command => command.companyId === companyId
    && command.payload.kind === 'set_dataset_archived' && command.payload.packetId === packetId && command.payload.archived);
}

export function archivedDatasetRejection(state: Readonly<GameState>, companyId: string, packetIds: readonly string[]): Rejection | undefined {
  if (packetIds.some(id => cancelledDatasetRevision(state, id))) {
    return { code: 'NOT_READY', message: 'This revision’s work was cancelled. Start a new revision from its prepared source.' };
  }
  if (packetIds.some(id => !datasetAvailableForNewWork(state, companyId, id))) {
    return { code: 'NOT_READY', message: 'Restore the dataset or withdraw its queued archive before using it in new work.' };
  }
}

export function selectedTrainingPacketIds(options: TrainingOptions): string[] {
  return [options.packetId, ...(options.packetIds ?? []), ...(options.replay?.packetIds ?? []),
    ...(options.curriculum?.tracks.flatMap(track => track.packetIds) ?? [])];
}

export function commandUsesDataset(payload: CommandPayload, packetId: string): boolean {
  switch (payload.kind) {
    case 'prepare_data':
    case 'curate_data':
    case 'deduplicate_data':
    case 'install_retrieval':
    case 'sign_business_contract':
      return payload.packetId === packetId;
    case 'start_synthetic_generation':
      return payload.sourcePacketId === packetId;
    case 'start_training':
      return selectedTrainingPacketIds(payload).includes(packetId);
    case 'start_development_plan':
      return selectedTrainingPacketIds(payload.training).includes(packetId);
    default:
      return false;
  }
}

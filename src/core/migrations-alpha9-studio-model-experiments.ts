import type { GameState } from '../contracts/types';

export function backfillStudioModelExperiments(state: GameState): void {
  state.slices.models.studioModelExperiments ??= {};
}

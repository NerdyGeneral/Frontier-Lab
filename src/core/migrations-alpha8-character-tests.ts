import type { GameState } from '../contracts/types';

export function backfillCharacterTests(state: GameState): void {
  const models = state.slices.models;
  models.characterTests ??= {};
  for (const model of Object.values(models.versions)) model.studioQuirk ??= null;
}

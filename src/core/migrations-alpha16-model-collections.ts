import type { GameState } from '../contracts/types';

/** Model collections that older saves left out while they were empty: sandbox runs, development
 * plans and the development plan archive. Absent meant none, so each is filled with an empty record. */
export function backfillModelCollections(state: GameState): void {
  const models = state.slices.models as Partial<GameState['slices']['models']> | undefined;
  if (!models) return;
  models.sandboxRuns ??= {};
  models.developmentPlans ??= {};
  models.developmentPlanArchive ??= {};
}

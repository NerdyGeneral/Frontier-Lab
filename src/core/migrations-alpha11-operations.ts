import type { GameState } from '../contracts/types';

/** No pre-expansion request carried a tag for model-slot work. Preserve those grants as recorded. */
export function backfillAlpha11OperationsWork(state: GameState): void {
  for (const fleet of Object.values(state.slices.compute.fleets)) {
    if (!Object.hasOwn(fleet, 'lastOperationsWork')) fleet.lastOperationsWork = 0;
  }
}

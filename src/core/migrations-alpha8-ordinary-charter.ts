import type { GameState } from '../contracts/types';

/** Alpha.7 ordinary and custom plans predate charter inheritance. */
export function backfillAlpha8OrdinaryCharter(state: GameState): void {
  for (const { plan } of Object.values(state.slices.models.trainingRuns)) {
    if (plan && !Object.hasOwn(plan, 'inheritedCharter')) plan.inheritedCharter = null;
  }
}

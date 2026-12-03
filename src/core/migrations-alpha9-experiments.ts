import type { GameState } from '../contracts/types';

export function backfillAlpha9Experiments(state: GameState): void {
  state.slices.research.experiments ??= {};
  state.slices.research.trials ??= {};
}

import type { GameState } from '../contracts/types';
import { emptyIndustrySlice } from '../modules/industry-state';

export const ALPHA_13_BACKFILLS: readonly ((state: GameState) => void)[] = [
  state => {
    state.slices.industry ??= emptyIndustrySlice(state.seed, state.week);
    state.slices.models.sandboxRuns ??= {};
  },
];

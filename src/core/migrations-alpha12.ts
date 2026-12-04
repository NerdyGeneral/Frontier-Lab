import type { GameState } from '../contracts/types';

export const ALPHA_12_BACKFILLS: readonly ((state: GameState) => void)[] = [
  state => {
    const research = state.slices.research;
    research.technologyTrials ??= {};
    research.patents ??= {};
    research.patentLicences ??= {};
  },
];

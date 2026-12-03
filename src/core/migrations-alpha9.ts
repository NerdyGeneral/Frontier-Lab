import type { GameState } from '../contracts/types';

/** Fill new fields from the released alpha.8 records. Register the independent
 * backfills here and close this list when a playable alpha.9 build is released. */
export const ALPHA_9_BACKFILLS: readonly ((state: GameState) => void)[] = [];

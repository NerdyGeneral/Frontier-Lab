import type { GameState } from '../contracts/types';

/** Fill new fields from released alpha.9 saves. Close this list when alpha.10 ships. */
export const ALPHA_10_BACKFILLS: readonly ((state: GameState) => void)[] = [];

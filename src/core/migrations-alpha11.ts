import type { GameState } from '../contracts/types';

/** Add only fields introduced after alpha.10. Close this list when alpha.11 ships. */
export const ALPHA_11_BACKFILLS: readonly ((state: GameState) => void)[] = [];

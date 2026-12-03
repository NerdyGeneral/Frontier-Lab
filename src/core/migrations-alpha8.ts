import type { GameState } from '../contracts/types';

/** Fields introduced after the playable alpha.7 release are filled here, from alpha.7
 * records. Each backfill is independent and lives in migrations-alpha8-<name>.ts.
 * Close this list once a playable alpha.8 build is released. */
export const ALPHA_8_BACKFILLS: readonly ((state: GameState) => void)[] = [];

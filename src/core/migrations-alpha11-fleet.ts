import type { GameState } from '../contracts/types';

/** A campaign from before Fleet opened has no assignments or records to recover. */
export function backfillAlpha11Fleet(state: GameState): void {
  if (!Object.hasOwn(state.slices, 'fleet')) {
    state.slices.fleet = { assignments: {}, receipts: {}, incidents: {}, automationLog: [], archive: [] };
  }
}

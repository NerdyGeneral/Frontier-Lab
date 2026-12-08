import type { GameState } from '../contracts/types';

/** Values in force at 1.0.0-alpha.15.6, kept here so the backfill never follows a later rebalance. */
const ALPHA_15_6_RESTORE_OFFLINE_WEEKS = 2;
const ALPHA_15_6_TENDER_POINTS = 96;

/** Store on each Act IV record the terms it was given: the week a paid integrity restoration
 * started (it ran for a fixed two weeks) and the delivery points a tender award needs. */
export function backfillWorldTerms(state: GameState): void {
  const world = state.slices.world as GameState['slices']['world'] | undefined;
  if (!world) return;
  for (const row of Object.values(world.containment?.restoring ?? {})) {
    const saved = row as Partial<typeof row>;
    if (saved.startedWeek === undefined) row.startedWeek = row.untilWeek - ALPHA_15_6_RESTORE_OFFLINE_WEEKS;
  }
  for (const tender of Object.values(world.governance?.tenders ?? {})) {
    const award = tender.award as (NonNullable<typeof tender.award> & { requiredPoints?: number }) | null;
    if (award && award.requiredPoints === undefined) award.requiredPoints = ALPHA_15_6_TENDER_POINTS;
  }
}

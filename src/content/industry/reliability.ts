/**
 * Release 1.3: hardware condition, derating and overhauls for owned racks and fabs.
 * Condition is stored in basis points (10000 = new).
 *
 * Source: Standalone engine.js L144-L146 (performance bands 80/50/20 -> 100/80/55/25%),
 * L755 fleetWearBaseline (wear = 1 + floor(load * 2) points per week), L3165-L3168
 * maintenanceQuote (fee = ceil(price * count * (100 - condition) * 12 / 10000)),
 * hardware-reliability-test.cjs PASS lines (log L276-L288). Changes for the Original:
 * condition is per rack (the Standalone aggregates per hardware class), points are
 * scaled to bps (1 point = 100 bps), an overhaul takes the asset offline for one week,
 * and rented cloud never wears (as in the Standalone: "rental-only fleet does not degrade").
 * Alpha.15.4 bases wear on operating load and slows aging before any planner adjustment.
 */
export const CONDITION_BANDS: readonly { minConditionBps: number; performanceBps: number; label: 'Good' | 'Worn' | 'Degraded' | 'Failing' }[] = [
  { minConditionBps: 8_000, performanceBps: 10_000, label: 'Good' },
  { minConditionBps: 5_000, performanceBps: 8_000, label: 'Worn' },
  { minConditionBps: 2_000, performanceBps: 5_500, label: 'Degraded' },
  { minConditionBps: 0, performanceBps: 2_500, label: 'Failing' },
];

export const RELIABILITY_RULES = {
  newConditionBps: 10_000,
  /** Wear is proportional to load. A fully used asset loses 1.5 points before planner adjustments. */
  fullLoadWearBps: 150,
  /** Overhaul fee = ceil(purchaseCents * (10000 - conditionBps) * overhaulFeeBps / 1e8). 12% of price from zero. */
  overhaulFeeBps: 1_200,
  /** Fabs use their build fee as the price. */
  overhaulWeeks: 1,
  /** Standing threshold choices span Failing through the first derating band. */
  minimumThresholdBps: 2_000,
  maximumThresholdBps: 9_000,
  /** Maintenance planner slot: wear reduction at full slot quality (q = 10000), and penalty at q = -10000. */
  plannerMaxReductionBps: 5_000,
  plannerMaxPenaltyBps: 2_500,
  /** Overhauls a qualified planner may schedule per company per week (bounds automation spend). */
  plannerOverhaulsPerWeek: 4,
  /** Crew-only standing orders remain slower than a qualified planner. */
  crewOverhaulsPerWeek: 2,
  /** Cash that standing maintenance leaves uncommitted after paying its fees. */
  overhaulRunwayWeeks: 4,
} as const;

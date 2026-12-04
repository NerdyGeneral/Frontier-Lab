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
 */
export const CONDITION_BANDS: readonly { minConditionBps: number; performanceBps: number; label: 'Good' | 'Worn' | 'Degraded' | 'Failing' }[] = [
  { minConditionBps: 8_000, performanceBps: 10_000, label: 'Good' },
  { minConditionBps: 5_000, performanceBps: 8_000, label: 'Worn' },
  { minConditionBps: 2_000, performanceBps: 5_500, label: 'Degraded' },
  { minConditionBps: 0, performanceBps: 2_500, label: 'Failing' },
];

export const RELIABILITY_RULES = {
  newConditionBps: 10_000,
  /** Weekly wear = baseWearBps * (1 + floor(2 * loadBps / 10000)), so 100 / 200 / 300 bps. */
  baseWearBps: 100,
  /** A parked rack still ages at the base rate; an inventory rack or one under overhaul does not. */
  parkedWearBps: 100,
  /** Overhaul fee = ceil(purchaseCents * (10000 - conditionBps) * overhaulFeeBps / 1e8). 12% of price from zero. */
  overhaulFeeBps: 1_200,
  /** Fabs use their build fee as the price. */
  overhaulWeeks: 1,
  /** A standing threshold below this is refused; it would schedule an overhaul every week. */
  minimumThresholdBps: 2_000,
  maximumThresholdBps: 9_000,
  /** Maintenance planner slot: wear reduction at full slot quality (q = 10000), and penalty at q = -10000. */
  plannerMaxReductionBps: 5_000,
  plannerMaxPenaltyBps: 2_500,
  /** Overhauls a qualified planner may schedule per company per week (bounds automation spend). */
  plannerOverhaulsPerWeek: 4,
} as const;

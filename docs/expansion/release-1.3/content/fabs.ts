/**
 * Release 1.3: owned fabrication lines and the robot (fab automation) program.
 *
 * Source: Standalone FAB_TYPES (engine.js L497-L502: pilot fee 65000, 6 weeks,
 * rate 48 units/week, upkeep 1200, yieldBonus .04; advanced 550000, 12 weeks, 180,
 * 7000, .06), fabQuote (L565-L577: owned unit price x0.56 vs external x1.18, setup
 * max(80, fee*.015) owned, learning bonus min(.07, ln(1+done/80)*.02)), batchResult
 * (L578-L582: deterministic rounding), robotQuote (L702-L707: boost
 * clamp(.10 + useful/500 + bonus, 0, .65), programs of 4/8/12/26 weeks, fee 250/week),
 * fab boost application (L3954). Industry log L106-L118.
 *
 * Original units: a fab produces whole 8-CU racks of one of the company's own
 * validated chip designs. Work per rack is 10000 "fab work"; a line produces
 * rateRacksPerWeek * 10000 work per week before modifiers. Money is Original-native:
 * a standard-foundry balanced rack costs 880,000 cents (8 CU x 110,000,
 * wave4-hardware.ts:24 and silicon-market.ts:25); owned fabs charge 4750 bps of the
 * standard-foundry rack price (0.56 / 1.18 in the Standalone).
 * Photonics and frontier fabs (Standalone) are deferred to the eras that unlock them.
 */
export type FabTypeId = 'pilot' | 'advanced';
export interface FabTypeDefinition {
  id: FabTypeId; name: string; requiredResearch: string;
  buildCents: number; buildWeeks: number; buildStaffWeeks: number; // staff in RESOURCE_SCALE infrastructure points
  rateRacksPerWeek: number; upkeepCentsPerWeek: number; yieldBonusBps: number;
  /** What the line can make. */
  allowsSuccessors: boolean; allowedPrecisions: readonly ('bf16' | 'fp8' | 'int4')[]; allowedExperts: readonly (0 | 8 | 16)[];
  /** Hardware staff points per week to operate (empty yield-controller slot baseline is separate). */
  operatingHardwareStaff: number;
  /** Power units drawn from the host site's envelope while producing. */
  powerUnits: number;
}
const U = 1_000_000_000;

export const FAB_TYPES: readonly FabTypeDefinition[] = [
  { id: 'pilot', name: 'Pilot fabrication line', requiredResearch: 'IND2', buildCents: 30_000_000, buildWeeks: 6, buildStaffWeeks: 4 * U,
    rateRacksPerWeek: 2, upkeepCentsPerWeek: 300_000, yieldBonusBps: 400, allowsSuccessors: false, allowedPrecisions: ['bf16', 'fp8'], allowedExperts: [0, 8],
    operatingHardwareStaff: U / 2, powerUnits: 8 * U },
  { id: 'advanced', name: 'Advanced packaging fab', requiredResearch: 'IND8', buildCents: 120_000_000, buildWeeks: 12, buildStaffWeeks: 10 * U,
    rateRacksPerWeek: 6, upkeepCentsPerWeek: 1_200_000, yieldBonusBps: 600, allowsSuccessors: true, allowedPrecisions: ['bf16', 'fp8', 'int4'], allowedExperts: [0, 8, 16],
    operatingHardwareStaff: U, powerUnits: 24 * U },
];

export const FAB_RULES = {
  maxFabsPerCompany: 3,
  /** A fab occupies rack slots at its host site (a fab must be built at an active owned site). */
  siteSlotsCU: { pilot: 16 * U, advanced: 32 * U } as Readonly<Record<FabTypeId, number>>,
  workPerRack: 10_000,
  /** Owned unit price as bps of the standard-foundry rack price (Standalone 0.56/1.18). */
  ownedPriceBps: 4_750,
  /** Setup per batch = max(minSetupCents, design fee * setupBps / 10000). Standalone owned setup 1.5%. */
  setupBps: 150, minSetupCents: 8_000,
  minRacksPerBatch: 1, maxRacksPerBatch: 16,
  maxQueuedBatchesPerFab: 8,
  maxYieldBps: 9_900,
  /** Learning: bonus by completed racks of this design at this fab. Step table of 200*ln(1+racks/10), capped at 700 (Standalone min(.07, ln(1+done/80)*.02) rescaled to racks). */
  learningSteps: [[0, 0], [2, 36], [5, 81], [10, 139], [20, 220], [40, 322], [80, 439], [160, 567], [300, 687], [320, 700]] as readonly (readonly [number, number])[],
  /** Rack sale reference: racks made in an owned fab are valued at the standard-foundry price for rival sales (rival-deals.ts:10 uses 70% of purchaseCents). */
  saleReferenceUsesFoundryPrice: true,
  /** Bounded record keeping. */
  maxCompletedBatchesKept: 32,
} as const;

/** Robot / fab automation program. A program is a finite commitment attached to one fab. */
export const ROBOT_RULES = {
  requiredResearch: 'IND7',
  sandboxEnvironment: 'factory',
  programWeeks: [4, 8, 12, 26] as const,
  /** Standalone 250 dollars/week; Original-native 150,000 cents/week. */
  feeCentsPerWeek: 150_000,
  /** boost = min(capBps, baseBps + usefulPercent * perUsefulPointBps + research bonuses (IND10 1500, IND11 2000)). */
  baseBps: 1_000,
  perUsefulPointBps: 20,
  capBps: 6_500,
} as const;

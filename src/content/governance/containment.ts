/**
 * Release 1.4 — containment: corruption drift of exposed models, rogue thresholds, crises, restoration.
 * Destination: src/content/world-containment.ts.
 * A fictional arithmetic scenario: no model executes code or controls an external system (Standalone L1547 comment kept).
 * All corruption values are bps on a 0..10000 scale (Standalone 0..100 × 100).
 */

/** Corruption drift per week (Standalone containmentTick L2855-2862). */
export const CORRUPTION_RULES = {
  /** stress = max(0, autonomy + autonomyMargin − corrigibility) × autonomyFactor/100
   *         + max(0, alignmentFloor − alignment) × alignmentFactor/100, only for *operating* models. */
  autonomyMarginBps: 2000,          // Standalone +20
  autonomyFactorPercent: 12,        // Standalone .12
  alignmentFloorBps: 7000,          // Standalone 70
  alignmentFactorPercent: 8,        // Standalone .08
  /** pressure = worldPressure/10 × (10000 − integrity)/10000, for every exposed model. */
  pressureDivisor: 10,
  /** stress × clamp(13500 − goalStability, 3500, 13500)/10000 (Standalone clamp(1.35 − gs/100, .35, 1.35)). */
  goalStabilityOffsetBps: 13500, goalStabilityMinBps: 3500, goalStabilityMaxBps: 13500,
  /** pressure × clamp(5000 + opacity, 5000, 20000)/10000 (Standalone clamp(1 + opacity/100 − interp/200, .5, 2); interpretability folded into opacity). */
  opacityOffsetBps: 5000, opacityMinBps: 5000, opacityMaxBps: 20000,
  /** A company is *enhanced* in a week when its 1.1 service-monitor slot covered ≥ this share of its served exchanges
   * (exchange-weighted `monitor-coverage` effects). Enhanced multiplies the weekly gain (Standalone L2861 × .60). */
  enhancedCoverageBps: 8000,
  enhancedMonitoringBps: 6000,
  /** New: slot oversight share s (0..10000, release 1.1) multiplies stress by (10000 − s/2)/10000. */
  oversightRelief: { numerator: 1, denominator: 2 },
  /** New: an envoy channel to a faction below 5000 alignment adds (5000 − factionAlignment) × 6/100 × (10000 − integrity)/10000. */
  hostileChannelFactorPercent: 6,
  hostileChannelBelowBps: 5000,
  warningBps: 5000,
  rogueBps: 7500,                   // Standalone 75 → "compromised"
  maxBps: 10000,
} as const;

/** Keep itemised sales evidence bounded on the existing integrity case history. */
export const COMPROMISE_SALES_PRODUCTS_KEPT = 8;

/** Crises (Standalone containmentTick L2864-2876 and containment-enable L3219). Strength 0..100 whole points. */
export const THREAT_RULES = {
  firstCrisisWeeksAfterUnlock: 8,
  recurrenceWeeks: 26,
  /** External strength = 35 + (week·7 mod 21). */
  externalBaseStrength: 35, externalWeekMultiplier: 7, externalModulo: 21,
  ownedRogueStrength: 55,
  /** escalation = base + floor(strength/25) + perNewRogue·(new rogue models) + hostile faction pressure. */
  escalationBase: 2, escalationPerStrength: 25, escalationPerNewRogue: 15,
  maxStrength: 100,
  /** Market effect while a threat is active (Standalone trustTerms L2915-2919): conversion × (10000 − pressure/5)/10000; churn + pressure × 150/10000 bps. */
  conversionPenaltyDivisor: 5,
  churnBpsPerFullPressure: 150,
} as const;

/** Defender output (new; replaces Standalone containmentDefense L1616-1628 with the 1.1 slot output curve).
 * mitigation = floor(grantedCU × C(fit) / 10000) where C is the 1.1 output curve and fit uses effective stats.
 * An empty slot gives floor(oversightStaffPoints/2) from security staff. */
export const DEFENDER_RULES = {
  minLimitCU: 1,
  maxLimitCU: 64,
  defaultLimitCU: 8,
  pointsPerCUAtBaseline: 1,
  emptySlotPointsPerStaffPoint: { numerator: 1, denominator: 2 },
} as const;

/** Restoration (Standalone containmentRestoreQuote L1612-1615: $500 + $50 per point → cents). Offline weeks are new. */
export const RESTORE_RULES = {
  baseFeeCents: 50_000,
  feeCentsPerCorruptionPoint: 5_000,   // per 100 bps
  offlineWeeks: 2,
  researchId: 'G4',
} as const;

/** New: rogue events become failure cases that the data owner turns into a dataset (design doc 2.3 "Incidents → suites and data"). */
export const INTEGRITY_CASE_RULES = {
  behaviorUnitsPerRogueEvent: 40,
  qualityBps: 8500,
  maxRetainedCases: 24,
} as const;

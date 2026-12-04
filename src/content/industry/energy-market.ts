/**
 * Release 1.3: electricity market. All rates are basis points of the bundled tariff
 * (10000 = today's price, which is already inside owned variable GPU cost).
 *
 * Source: Standalone engine.js L157-L194 (ENERGY_TERMS, ENERGY_SHARE .60,
 * energySpotIndex, fixedEnergyRate, energyPlan, energyQuote); energy-market-test.cjs
 * PASS lines (log L289-L299). Ported with three changes:
 *  1. The seasonal term is a precomputed 52-entry integer table (no floating-point
 *     cos/sin in the engine). Values are exactly the Standalone's
 *     round(2200*cos(2*pi*(w-7)/52) + 650*sin(2*pi*w/13)) for w = 0..51 (period 52).
 *  2. The 37-week shock cycle starts at a seeded phase offset per campaign
 *     (draw 'energy-phase'), and a seeded weekly noise term of +/-300 bps is added
 *     (draw 'energy-noise:<week>'). Both are one-shot draws (ctx.random.draw); the
 *     same week always yields the same index, previews included.
 *  3. A regional basis multiplies the index (world-regions.ts energyBasisBps).
 */
export const ENERGY_TERMS = [13, 26, 52] as const;
export type EnergyTermWeeks = (typeof ENERGY_TERMS)[number];

export const ENERGY_RULES = {
  /** Share of owned variable GPU work cost that is electricity (Standalone ENERGY_SHARE .60). */
  ownedWorkEnergyShareBps: 6_000,
  /** Share of fab upkeep that is electricity (new). */
  fabUpkeepEnergyShareBps: 5_000,
  floorBps: 6_500,
  ceilingBps: 17_500,
  /** Seeded weekly noise amplitude, +/- bps (new). */
  noiseBps: 300,
  shockCycleWeeks: 37,
  /** Standalone: phase 8 -> +4200, 9 -> +3000, 10 -> +1600. */
  shockByPhase: { 8: 4_200, 9: 3_000, 10: 1_600 } as Readonly<Record<number, number>>,
  /** Fixed rate = round((spot(signWeek + 1) + 10000) / 2) + premium[term]. */
  termPremiumBps: { 13: 250, 26: 400, 52: 600 } as Readonly<Record<EnergyTermWeeks, number>>,
  /** Regional disruption feed used by 1.5 Living World: loss = clamp((spot - 11000) / 65000, 0, 0.08). */
  disruptionStartBps: 11_000,
  disruptionDivisor: 65_000,
  disruptionCapBps: 800,
  /** Energy bills kept per company for the Energy panel and validators. */
  historyWeeks: 26,
  /** The forecast the UI shows (seasonal only; shocks and noise are not forecast). */
  forecastWeeks: 13,
  shockNoticeBps: 13_000,
} as const;

/** SEASONAL_BPS[week % 52]. Generated from engine.js L163-L166 by the formula above. */
export const ENERGY_SEASONAL_BPS: readonly number[] = [
  1459, 1949, 2346, 2593, 2665, 2567, 2340, 2044, 1753, 1528, 1412, 1413, 1508,
  1647, 1761, 1785, 1668, 1388, 958, 421, -156, -696, -1134, -1425, -1557, -1552,
  -1459, -1345, -1276, -1303, -1449, -1705, -2028, -2356, -2615, -2744, -2702, -2483, -2113,
  -1647, -1157, -715, -377, -172, -95, -110, -156, -166, -81, 135, 487, 948,
];

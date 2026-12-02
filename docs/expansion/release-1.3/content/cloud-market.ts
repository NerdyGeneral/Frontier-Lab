/**
 * Release 1.3: selling compute on owned racks to outside tenants.
 *
 * Source: Standalone CLOUD_TEMPLATES and cloudPlan (engine.js L3487-L3526): fixed
 * tenders refreshed every 4 weeks, one per template per epoch; spot demand
 * potential/(1 + (price/benchmark)^1.6) with potential growing every 4 weeks; contract
 * miss penalty 25% of the weekly fee, termination plus 50% after two consecutive misses.
 * cloud-compute-test.cjs (log L260). Changes for the Original:
 *  - Rates are Original-native: Standalone rate x 500 cents (rented general cloud costs
 *    20,000 cents/CU-week here, catalog.ts:86; tenant work also pays owned variable cost).
 *  - CU sizes are halved-to-quartered so the largest tender fits a 160-rack company.
 *  - Tenders carry a native-precision and memory requirement, so chip design decides
 *    which tenders a company can serve (chip/model fit applied to tenant workloads).
 *  - Tenders are shared by all companies; rivals compete for them (same rules).
 *  - Spot demand is one market shared by all sellers, filled cheapest offer first.
 */
import type { ChipPrecision } from './chip-fit';
const U = 1_000_000_000;

export type CloudTemplateId = 'startup' | 'studio' | 'lab' | 'enterprise' | 'hyperscale';
export interface CloudTemplate {
  id: CloudTemplateId; name: string; requiredResearch: string;
  cu: number; rateCentsPerCUWeek: number; termWeeks: number;
  /** null = any hardware; otherwise the pool must be a custom chip with this native precision, or a catalog GPU when 'bf16'. */
  precision: ChipPrecision | null;
  minMemoryMUPerCU: number;
  workloadKind: 'inference' | 'training';
}
export const CLOUD_TEMPLATES: readonly CloudTemplate[] = [
  { id: 'startup', name: 'Startup sandbox', requiredResearch: 'IND6', cu: 4 * U, rateCentsPerCUWeek: 12_500, termWeeks: 4, precision: null, minMemoryMUPerCU: 2 * U, workloadKind: 'inference' },
  { id: 'studio', name: 'Studio training reservation', requiredResearch: 'IND6', cu: 8 * U, rateCentsPerCUWeek: 11_500, termWeeks: 8, precision: null, minMemoryMUPerCU: 2 * U, workloadKind: 'training' },
  { id: 'lab', name: 'Research compute commitment', requiredResearch: 'IND6', cu: 16 * U, rateCentsPerCUWeek: 10_500, termWeeks: 13, precision: 'fp8', minMemoryMUPerCU: 2 * U, workloadKind: 'training' },
  { id: 'enterprise', name: 'Enterprise inference fleet', requiredResearch: 'IND9', cu: 48 * U, rateCentsPerCUWeek: 9_500, termWeeks: 13, precision: null, minMemoryMUPerCU: 4 * U, workloadKind: 'inference' },
  { id: 'hyperscale', name: 'Hyperscale training tranche', requiredResearch: 'IND8', cu: 128 * U, rateCentsPerCUWeek: 8_000, termWeeks: 26, precision: 'int4', minMemoryMUPerCU: 2 * U, workloadKind: 'training' },
];

export const CLOUD_RULES = {
  tenderEpochWeeks: 4,
  /** Tenant work and memory: 2 MU per delivered CU (Standalone capacity = min(cu, mu/2)). */
  memoryMUPerCU: 2 * U,
  missPenaltyBps: 2_500,
  terminationPenaltyBps: 5_000,
  consecutiveMissesToTerminate: 2,
  /** Request priority for tenant work (lower runs first). Products' serving requests use 10-20 (unverified per product); tenants run after them. */
  requestPriority: 30,
  maxActiveContractsPerCompany: 6,
  maxContractHistoryPerCompany: 24,
  /** Spot market. Potential is shared by all sellers. */
  spotBenchmarkCentsPerCUWeek: 12_000,
  spotMinPriceCents: 4_000,
  spotMaxPriceCents: 40_000,
  spotPotentialBaseCU: 8 * U,
  spotPotentialGrowthCUPer4Weeks: 2 * U,
  /** Growth weeks are counted from the first week any company completed IND6 (industry.cloudMarket.openedWeek). */
  spotPotentialCapCU: 512 * U,
  maxSpotOfferCU: 256 * U,
} as const;

/**
 * Spot demand factor = 1 / (1 + (price/benchmark)^1.6), in bps, tabulated at price ratios
 * 0.5..2.5 in steps of 0.1 (ratio bps -> factor bps). Linear interpolation between rows,
 * rounding down; below 0.5 use 7519, above 2.5 use 1875. Generated from the Standalone
 * formula (engine.js L3519).
 */
export const SPOT_DEMAND_TABLE: readonly (readonly [number, number])[] = [
  [5000, 7519], [6000, 6937], [7000, 6389], [8000, 5883], [9000, 5420], [10000, 5000], [11000, 4619],
  [12000, 4276], [13000, 3966], [14000, 3686], [15000, 3433], [16000, 3204], [17000, 2996], [18000, 2808],
  [19000, 2637], [20000, 2481], [21000, 2338], [22000, 2207], [23000, 2087], [24000, 1977], [25000, 1875],
];

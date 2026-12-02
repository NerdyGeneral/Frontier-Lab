/**
 * Release 1.5: the two industrial commodities and their eight regional markets.
 *
 * Money factor for every 1.5 table that ports Standalone dollars: **1 Standalone dollar =
 * 25 cents** (prices and capex), chosen so a regional data center costs about what the same
 * CU of owned racks costs in the Original (275,000 dollars for 120 CU = 2,292 dollars/CU vs
 * 2,250 dollars/CU for a general rack, catalog.ts:86). Weekly upkeep uses 10 cents per
 * Standalone dollar (planetary.ts). Quantities (units, ore, cargo, construction work) are
 * unchanged Standalone numbers. CU and MU outputs are divided by 10.
 *
 * Source: Standalone SUPPLY_TYPES (kits capacity 1000, weekly 36, price 1800; substrate
 * 20000, 1400, 25), supplyPrice (engine.js L936: ceil(price * cost * (1 + .8 * (1 -
 * stock/capacity) + .75 * (1 - availability)))), facilityKits ceil(sqrt(fee/1000)),
 * constructionMaterial ceil(work/100) (L942-L946), TRANSPORT_STORAGE 1,000,000 (L1066).
 */
export type CommodityId = 'kits' | 'substrate';

export interface CommodityDefinition {
  id: CommodityId; name: string;
  marketCapacityUnits: number; baseRestockPerWeek: number; basePriceCents: number;
  /** Company storage per region; Standalone allowed 1,000,000 of each, lowered so state and UI stay bounded. */
  companyStorageUnits: number;
}

export const SUPPLY_TYPES: readonly CommodityDefinition[] = [
  { id: 'kits', name: 'Construction kits', marketCapacityUnits: 1_000, baseRestockPerWeek: 36, basePriceCents: 45_000, companyStorageUnits: 2_000 },
  { id: 'substrate', name: 'Fabrication substrate', marketCapacityUnits: 20_000, baseRestockPerWeek: 1_400, basePriceCents: 625, companyStorageUnits: 200_000 },
];

export const SUPPLY_RULES = {
  /** unit = ceil(base * overheadBps * (10000 + scarcityBps * (cap - stock)/cap + disruptionBps * (10000 - availabilityBps)/10000) / 1e8) */
  scarcityBps: 8_000,
  disruptionBps: 7_500,
  maxPurchaseUnits: 100_000,
  /** Bounded event log (purchases and consumption), all companies. */
  eventsKept: 120,
  /**
   * Activation: supply requirements apply to a company's new construction and fab batches from
   * the week it enters Act V, completes SUP1, or week 400, whichever is first. Markets and
   * suppliers run from the first week any company is active.
   */
  fallbackActivationWeek: 400,
} as const;

/** How much material each consumer needs. */
export const MATERIAL_REQUIREMENTS = {
  /** Site, campus, fab build: kits = ceil(sqrt(totalFeeCents / 2_500_000)) (Standalone ceil(sqrt(fee/1000)) at 25 cents/dollar). */
  facilityKitsFeeDivisorCents: 2_500_000,
  /** Planetary construction: kits = ceil(work / 100) (Standalone constructionMaterial). */
  planetaryWorkPerKit: 100,
  /** Fab batch: substrate per attempted rack = 100 x tier; tier 1 for Gen 1 bf16/fp8, 2 for Gen 2 or int4 or 16 experts. */
  substratePerRackTier: 100,
} as const;

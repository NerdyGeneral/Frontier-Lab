/**
 * Release 1.5: sixteen autonomous suppliers, one per region and commodity. Each owns its
 * region's market stock, public ore buffer and treasury, and is a company-like NPC that
 * is not in the company slice (it has no products, staff or models).
 *
 * Source: Standalone R1.13E (engine.js L971-L1000): supplierTurnover = ceil(weekly *
 * price * cost), seed = 4 x turnover, expansion fee = ceil(1.25 x turnover), aid fee =
 * turnover, overhead = ceil(3.5% turnover) while restocking, mothball at 85% of market
 * capacity, one 50% expansion after strong demand, 13-week contracts at 90% of spot with
 * a fee of quota x discount. Money at the 1.5 factor (1 Standalone dollar = 25 cents).
 * Names are the Standalone's (supplierName).
 */
import type { WorldRegionId } from '../industry/world-regions';
import type { CommodityId } from './commodities';

export interface SupplierDefinition {
  id: string; name: string; region: WorldRegionId; kind: CommodityId;
  turnoverCents: number; seedCashCents: number; expansionFeeCents: number; stabilizationFeeCents: number;
}

export const SUPPLIERS: readonly SupplierDefinition[] = [
  { id: 'supplier-north-america-kits', name: 'North America Materials Cooperative', region: 'north-america', kind: 'kits', turnoverCents: 1814400, seedCashCents: 7257600, expansionFeeCents: 2268000, stabilizationFeeCents: 1814400 },
  { id: 'supplier-north-america-substrate', name: 'North America Semiconductor Feedstocks', region: 'north-america', kind: 'substrate', turnoverCents: 980000, seedCashCents: 3920000, expansionFeeCents: 1225000, stabilizationFeeCents: 980000 },
  { id: 'supplier-south-america-kits', name: 'South America Materials Cooperative', region: 'south-america', kind: 'kits', turnoverCents: 1490400, seedCashCents: 5961600, expansionFeeCents: 1863000, stabilizationFeeCents: 1490400 },
  { id: 'supplier-south-america-substrate', name: 'South America Semiconductor Feedstocks', region: 'south-america', kind: 'substrate', turnoverCents: 805000, seedCashCents: 3220000, expansionFeeCents: 1006250, stabilizationFeeCents: 805000 },
  { id: 'supplier-europe-kits', name: 'Europe Materials Cooperative', region: 'europe', kind: 'kits', turnoverCents: 1911600, seedCashCents: 7646400, expansionFeeCents: 2389500, stabilizationFeeCents: 1911600 },
  { id: 'supplier-europe-substrate', name: 'Europe Semiconductor Feedstocks', region: 'europe', kind: 'substrate', turnoverCents: 1032500, seedCashCents: 4130000, expansionFeeCents: 1290625, stabilizationFeeCents: 1032500 },
  { id: 'supplier-africa-kits', name: 'Africa Materials Cooperative', region: 'africa', kind: 'kits', turnoverCents: 1393200, seedCashCents: 5572800, expansionFeeCents: 1741500, stabilizationFeeCents: 1393200 },
  { id: 'supplier-africa-substrate', name: 'Africa Semiconductor Feedstocks', region: 'africa', kind: 'substrate', turnoverCents: 752500, seedCashCents: 3010000, expansionFeeCents: 940625, stabilizationFeeCents: 752500 },
  { id: 'supplier-middle-east-kits', name: 'Middle East Materials Cooperative', region: 'middle-east', kind: 'kits', turnoverCents: 1652400, seedCashCents: 6609600, expansionFeeCents: 2065500, stabilizationFeeCents: 1652400 },
  { id: 'supplier-middle-east-substrate', name: 'Middle East Semiconductor Feedstocks', region: 'middle-east', kind: 'substrate', turnoverCents: 892500, seedCashCents: 3570000, expansionFeeCents: 1115625, stabilizationFeeCents: 892500 },
  { id: 'supplier-south-asia-kits', name: 'South Asia Materials Cooperative', region: 'south-asia', kind: 'kits', turnoverCents: 1458000, seedCashCents: 5832000, expansionFeeCents: 1822500, stabilizationFeeCents: 1458000 },
  { id: 'supplier-south-asia-substrate', name: 'South Asia Semiconductor Feedstocks', region: 'south-asia', kind: 'substrate', turnoverCents: 787500, seedCashCents: 3150000, expansionFeeCents: 984375, stabilizationFeeCents: 787500 },
  { id: 'supplier-east-asia-kits', name: 'East Asia Materials Cooperative', region: 'east-asia', kind: 'kits', turnoverCents: 1620000, seedCashCents: 6480000, expansionFeeCents: 2025000, stabilizationFeeCents: 1620000 },
  { id: 'supplier-east-asia-substrate', name: 'East Asia Semiconductor Feedstocks', region: 'east-asia', kind: 'substrate', turnoverCents: 875000, seedCashCents: 3500000, expansionFeeCents: 1093750, stabilizationFeeCents: 875000 },
  { id: 'supplier-oceania-kits', name: 'Oceania Materials Cooperative', region: 'oceania', kind: 'kits', turnoverCents: 1749600, seedCashCents: 6998400, expansionFeeCents: 2187000, stabilizationFeeCents: 1749600 },
  { id: 'supplier-oceania-substrate', name: 'Oceania Semiconductor Feedstocks', region: 'oceania', kind: 'substrate', turnoverCents: 945000, seedCashCents: 3780000, expansionFeeCents: 1181250, stabilizationFeeCents: 945000 },
];

export const SUPPLIER_RULES = {
  /** Operating overhead while restocking = ceil(turnover * overheadBps / 10000). */
  overheadBps: 350,
  /** Stocked suppliers mothball (no overhead, no production) at or above this share of market capacity. */
  mothballAtStockBps: 8_500,
  /** Expansion: +50% raw and finished rates; prepaid; 3 undisrupted weeks (30000 work). */
  expansionRateBps: 15_000, expansionWork: 30_000,
  expansionMinSalesBps: 8_000,         // last-week sales >= ceil(weekly * 0.8)
  expansionMaxStockBps: 5_000,         // market stock < 50% of capacity
  expansionMinReserveWeeks: 26,        // remaining reserve >= publicRaw * 26
  expansionCashTurnoverWeeks: 4,       // cash >= fee + 4 x turnover
  /** Distressed below 25% of the stabilization fee; insolvent at zero cash. */
  distressBps: 2_500,
  contract: { termWeeks: 13, unitBps: 9_000 },   // unit = max(1, floor(spot * 0.9)); fee = quota * max(1, spot - unit)
  /** Bounded receipts kept per supplier. */
  lastWeeksKept: 13,
} as const;

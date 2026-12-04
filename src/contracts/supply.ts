import type { WorldRegionId } from '../content/industry/world-regions';

export type CommodityId = 'kits' | 'substrate';

export interface MaterialRequest {
  id: string;
  companyId: string;
  region: WorldRegionId;
  kind: CommodityId;
  quantity: number;
  priority: number;
  consumerId: string;
}

/** Materials grants are either empty or cover the entire request. */
export interface MaterialGrant {
  requestId: string;
  quantity: number;
}

export interface SupplySliceFields {
  supply?: SupplySlice;
}

export interface SupplySlice {
  openedWeek: number | null;
  /** One row for each regional commodity. */
  markets: Record<string, MarketRow>;
  stocks: Record<string, CompanyStock>;
  shipments: Record<string, Shipment>;
  /** A departure consumes capacity in both directions until the week ends. */
  departures: FreightDeparture[];
  events: SupplyEvent[];
  companies: Record<string, SupplyCompany>;
}

export interface SupplyCompany {
  activeSinceWeek: number | null;
}

export interface MarketRow {
  region: WorldRegionId;
  kind: CommodityId;
  stock: number;
  /** Frozen opening inventory for the market stock identity. */
  initialStock: number;
  received: number;
  soldToCompanies: Record<string, number>;
  lastRestock: number;
  lastPriceCents: number;
}

export interface CompanyStock {
  companyId: string;
  region: WorldRegionId;
  kind: CommodityId;
  units: number;
  purchased: number;
  extracted: number;
  shippedIn: number;
  shippedOut: number;
  consumed: number;
}

export interface Shipment {
  id: string;
  companyId: string;
  from: WorldRegionId;
  to: WorldRegionId;
  kind: CommodityId;
  quantity: number;
  laneId: string;
  weight: number;
  feeCents: number;
  work: number;
  remainingWork: number;
  departedWeek: number;
  arrivedWeek: number | null;
  purpose: 'stock';
  consumerId: null;
}

export interface FreightDeparture {
  laneId: string;
  shipmentId: string;
  weight: number;
  capacity: number;
}

export interface SupplyEvent {
  week: number;
  kind: 'purchase' | 'consume' | 'ship' | 'deliver';
  actor: string;
  region: WorldRegionId;
  commodity: CommodityId;
  quantity: number;
  unitCents: number;
  ref: string | null;
}

export type SupplyCommand =
  | { kind: 'buy_materials'; region: WorldRegionId; commodity: CommodityId; quantity: number; useContract: boolean }
  | { kind: 'dispatch_freight'; from: WorldRegionId; to: WorldRegionId; commodity: CommodityId; quantity: number };

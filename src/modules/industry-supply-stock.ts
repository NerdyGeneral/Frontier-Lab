import { SUPPLY_ENERGY_DISRUPTION, SUPPLY_RULES } from '../content/supply/commodities';
import type { WorldRegionId } from '../content/industry/world-regions';
import type { IndustrySlice } from '../contracts/industry';
import type { CommodityId, CompanyStock, SupplyEvent, SupplySlice } from '../contracts/supply';
import type { GameState } from '../contracts/types';
import { checkedAdd, mulDiv } from '../core/math';
import { energySpotBps } from './industry-energy';

const BASIS = 10_000;

export const marketKey = (region: WorldRegionId, kind: CommodityId) => `${region}:${kind}`;
export const stockKey = (companyId: string, region: WorldRegionId, kind: CommodityId) => `${companyId}:${marketKey(region, kind)}`;

export function supplyAvailabilityFromSpot(spotBps: number): number {
  const { thresholdBps, divisor, maxLossBps } = SUPPLY_ENERGY_DISRUPTION;
  const loss = mulDiv(Math.max(0, spotBps - thresholdBps), BASIS, divisor);
  return BASIS - Math.min(maxLossBps, loss);
}

/** The first slice uses the existing energy index. The week, not the phase calling it, selects the index. */
export function supplyAvailabilityBps(state: Readonly<GameState>, week: number): number {
  return supplyAvailabilityFromSpot(energySpotBps(state.seed, state.slices.industry.energy.shockPhaseOffset, week));
}

export function supplyActiveSinceWeek(state: Readonly<GameState>, companyId: string, atWeek = state.week): number | null {
  const recorded = state.slices.industry.supply?.companies[companyId]?.activeSinceWeek;
  if (recorded != null) return recorded <= atWeek ? recorded : null;
  const project = Object.values(state.slices.research.projects).find(row => row.companyId === companyId
    && row.researchId === 'SUP1' && row.status === 'complete');
  const available = project?.availableWeek ?? (project?.completedWeek === undefined ? null : project.completedWeek + 1);
  return available != null && available <= atWeek ? available : null;
}

export function companyMaterialStock(state: Readonly<GameState>, companyId: string, region: WorldRegionId, kind: CommodityId): number {
  return state.slices.industry.supply?.stocks[stockKey(companyId, region, kind)]?.units ?? 0;
}

export function inboundMaterialUnits(supply: SupplySlice | undefined, companyId: string, region: WorldRegionId, kind: CommodityId): number {
  return Object.values(supply?.shipments ?? {}).reduce((total, shipment) =>
    shipment.companyId === companyId && shipment.to === region && shipment.kind === kind && shipment.arrivedWeek === null
      ? checkedAdd(total, shipment.quantity) : total, 0);
}

/** A queued arrival still needs storage. No offset is taken for outgoing orders that could be withdrawn. */
export function queuedStorageUnits(state: Readonly<GameState>, companyId: string, region: WorldRegionId, kind: CommodityId, exceptId?: string): number {
  return state.queuedCommands.reduce((total, command) => {
    if (command.id === exceptId || command.companyId !== companyId) return total;
    const payload = command.payload;
    if (payload.kind === 'buy_materials' && payload.commodity === kind && payload.region === region) return checkedAdd(total, payload.quantity);
    if (payload.kind === 'dispatch_freight' && payload.commodity === kind && payload.to === region) return checkedAdd(total, payload.quantity);
    return total;
  }, 0);
}

export function storedAndCommittedUnits(state: Readonly<GameState>, companyId: string, region: WorldRegionId, kind: CommodityId, exceptId?: string): number {
  const inbound = inboundMaterialUnits(state.slices.industry.supply, companyId, region, kind);
  const stock = companyMaterialStock(state, companyId, region, kind);
  return checkedAdd(checkedAdd(stock, inbound), queuedStorageUnits(state, companyId, region, kind, exceptId));
}

export function mutableStock(supply: SupplySlice, companyId: string, region: WorldRegionId, kind: CommodityId): CompanyStock {
  return supply.stocks[stockKey(companyId, region, kind)] ??= {
    companyId, region, kind, units: 0, purchased: 0, extracted: 0, shippedIn: 0, shippedOut: 0, consumed: 0,
  };
}

export function recordSupplyEvent(supply: SupplySlice, event: SupplyEvent): void {
  supply.events.push(event);
  if (supply.events.length > SUPPLY_RULES.eventsKept) supply.events.shift();
}

export function consumeSupplyStock(industry: IndustrySlice, claim: {
  companyId: string; region: WorldRegionId; kind: CommodityId; quantity: number; week: number; consumerId: string;
}): void {
  const { companyId, region, kind, quantity, week, consumerId } = claim;
  const supply = industry.supply;
  const stock = supply?.stocks[stockKey(companyId, region, kind)];
  if (!supply || !stock || stock.units < quantity || quantity <= 0 || !Number.isSafeInteger(quantity)) {
    throw new Error('The regional warehouse does not have the material required for this work.');
  }
  stock.units -= quantity;
  stock.consumed = checkedAdd(stock.consumed, quantity);
  recordSupplyEvent(supply, { week, kind: 'consume', actor: companyId, region, commodity: kind, quantity, unitCents: 0, ref: consumerId });
}

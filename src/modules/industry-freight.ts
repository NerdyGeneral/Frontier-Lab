import { commodityDefinition } from '../content/supply/commodities';
import { freightLane, FREIGHT_RULES } from '../content/supply/freight';
import type { WorldRegionId } from '../content/industry/world-regions';
import type { CommodityId, Shipment, SupplyCommand, SupplySlice } from '../contracts/supply';
import type { CommandQuote, DomainResult, GameCommand, GameState, Rejection } from '../contracts/types';
import { checkedAdd, checkedInteger, formatMoney, mulDiv } from '../core/math';
import { eraOperationsModifiers } from './era-technology-effects';
import { companyMaterialStock, mutableStock, recordSupplyEvent, storedAndCommittedUnits, supplyActiveSinceWeek, supplyAvailabilityBps } from './industry-supply-stock';

type FreightCommand = GameCommand & { payload: Extract<SupplyCommand, { kind: 'dispatch_freight' }> };

export interface FreightQuote {
  laneId: string;
  capacity: number;
  usedWeight: number;
  weight: number;
  feeCents: number;
  availabilityBps: number;
  departureWeek: number;
  estimatedArrivalWeek: number;
  reason: string | null;
}

const blocked = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });

function shipmentWork(transitWeeks: number): number {
  return transitWeeks * FREIGHT_RULES.workPerTransitWeek;
}

export function freightTravelWeeks(work: number, availabilityBps: number): number {
  return mulDiv(work, 1, availabilityBps, 'ceil');
}

export function getShipmentArrivalWeek(state: Readonly<GameState>, shipment: Shipment): number {
  return shipment.arrivedWeek ?? checkedAdd(state.week, freightTravelWeeks(shipment.remainingWork, supplyAvailabilityBps(state, state.week + 1)));
}

export function freightResearchReady(state: Readonly<GameState>, companyId: string, atWeek = state.week + 1): boolean {
  return Object.values(state.slices.research.projects).some(project => project.companyId === companyId && project.researchId === 'FRT1'
    && project.status === 'complete' && (project.availableWeek ?? (project.completedWeek ?? state.week) + 1) <= atWeek);
}

function inspectFreight(state: Readonly<GameState>, command: FreightCommand): { quote: FreightQuote | null; rejection?: Rejection } {
  const { companyId, payload, id } = command;
  const { from, to, commodity, quantity } = payload;
  const departureWeek = command.issuedForWeek;
  const lane = freightLane(from, to);
  if (!lane) return { quote: null, rejection: blocked('Choose a different region for freight delivery.', 'INVALID_COMMAND') };
  const availabilityBps = supplyAvailabilityBps(state, departureWeek);
  const capacity = mulDiv(FREIGHT_RULES.laneSlotsPerWeek, availabilityBps, 10_000);
  const supply = state.slices.industry.supply;
  const queued = state.queuedCommands.filter(other => other.id !== id && other.payload.kind === 'dispatch_freight');
  const validQuantity = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= commodityDefinition(commodity).companyStorageUnits;
  const weight = validQuantity ? checkedInteger(quantity * FREIGHT_RULES.weightPerUnit[commodity]) : 0;
  // During commit the prior week's departures are cleared before any due order applies.
  const usedNow = departureWeek === state.week
    ? (supply?.departures ?? []).filter(row => row.laneId === lane.id).reduce((sum, row) => checkedAdd(sum, row.weight), 0)
    : 0;
  const usedWeight = queued.reduce((sum, other) => {
    const p = other.payload;
    return p.kind === 'dispatch_freight' && other.issuedForWeek === departureWeek && freightLane(p.from, p.to)?.id === lane.id
      ? checkedAdd(sum, p.quantity * FREIGHT_RULES.weightPerUnit[p.commodity]) : sum;
  }, usedNow);
  const listCents = validQuantity ? checkedAdd(FREIGHT_RULES.baseFeeCents, weight * (2 + lane.transitWeeks) * FREIGHT_RULES.perSlotWeekCents) : 0;
  const feeCents = mulDiv(listCents, eraOperationsModifiers(state, companyId, departureWeek).freightBps, 10_000, 'ceil');
  const estimatedArrivalWeek = checkedAdd(departureWeek, freightTravelWeeks(shipmentWork(lane.transitWeeks), availabilityBps) - 1);
  const reservedSource = queued.reduce((sum, other) => {
    const p = other.payload;
    return p.kind === 'dispatch_freight' && other.companyId === companyId && p.from === from && p.commodity === commodity
      ? checkedAdd(sum, p.quantity) : sum;
  }, 0);
  const live = Object.values(supply?.shipments ?? {}).filter(item => item.arrivedWeek === null);
  const ownQueued = queued.filter(other => other.companyId === companyId);
  let rejection: Rejection | undefined;
  if (!freightResearchReady(state, companyId, departureWeek) || supplyActiveSinceWeek(state, companyId, departureWeek) === null) {
    rejection = blocked('Complete Regional supply markets and Interregional freight to dispatch materials.');
  } else if (!validQuantity) {
    rejection = blocked('Enter a positive whole quantity within warehouse capacity.', 'INVALID_COMMAND');
  } else if (ownQueued.some(other => {
    const p = other.payload;
    return p.kind === 'dispatch_freight' && p.from === from && p.to === to && p.commodity === commodity && p.quantity === quantity;
  })) {
    rejection = blocked('This freight order is already queued.', 'ALREADY_ACTIVE');
  } else if (usedWeight + weight > capacity) {
    rejection = blocked('This lane has insufficient departure slots for that shipment this week.', 'CAPACITY_EXCEEDED');
  } else if (quantity + reservedSource > companyMaterialStock(state, companyId, from, commodity)) {
    rejection = blocked('The origin warehouse does not have enough uncommitted material.');
  } else if (quantity + storedAndCommittedUnits(state, companyId, to, commodity, id) > commodityDefinition(commodity).companyStorageUnits) {
    rejection = blocked('The destination warehouse cannot fit this shipment and its inbound orders.', 'CAPACITY_EXCEEDED');
  } else if (live.length + queued.length >= FREIGHT_RULES.maxActiveShipmentsTotal
    || live.filter(item => item.companyId === companyId).length + ownQueued.length >= FREIGHT_RULES.maxActiveShipmentsPerCompany) {
    rejection = blocked('The active freight shipment limit is reached.', 'CAPACITY_EXCEEDED');
  } else if (Object.hasOwn(supply?.shipments ?? {}, `shipment-${id}`) || Object.hasOwn(state.slices.company.postedFacts, `freight:shipment-${id}`)) {
    rejection = blocked('This shipment has already been paid.', 'DUPLICATE_COMMAND');
  }
  return { quote: { laneId: lane.id, capacity, usedWeight, weight, feeCents, availabilityBps, departureWeek, estimatedArrivalWeek,
    reason: rejection?.message ?? null }, ...(rejection ? { rejection } : {}) };
}

export function quoteFreight(state: Readonly<GameState>, companyId: string, from: WorldRegionId, to: WorldRegionId, commodity: CommodityId,
  quantity: number): FreightQuote | null {
  return inspectFreight(state, { id: 'preview', companyId, issuedForWeek: state.week + 1,
    payload: { kind: 'dispatch_freight', from, to, commodity, quantity } }).quote;
}

export function validateFreightCommand(state: Readonly<GameState>, command: FreightCommand): Rejection | undefined {
  return inspectFreight(state, command).rejection;
}

export function quoteFreightCommand(state: Readonly<GameState>, command: FreightCommand): CommandQuote {
  const quote = inspectFreight(state, command).quote!;
  return { upfrontCostCents: quote.feeCents, weeklyCostDeltaCents: 0,
    summary: `Dispatch ${command.payload.quantity.toLocaleString('en-US')} units for ${formatMoney(quote.feeCents)}. Estimated arrival Week ${quote.estimatedArrivalWeek} at current availability.` };
}

export function applyFreightCommand(state: Readonly<GameState>, command: FreightCommand): DomainResult {
  const { from, to, commodity, quantity } = command.payload;
  const { companyId } = command;
  const quote = inspectFreight(state, command).quote!;
  const industry = structuredClone(state.slices.industry);
  const supply = industry.supply!;
  const stock = mutableStock(supply, companyId, from, commodity);
  stock.units -= quantity;
  stock.shippedOut = checkedAdd(stock.shippedOut, quantity);
  const id = `shipment-${command.id}`;
  const work = shipmentWork(freightLane(from, to)!.transitWeeks);
  supply.shipments[id] = { id, companyId, from, to, kind: commodity, quantity, laneId: quote.laneId, weight: quote.weight, feeCents: quote.feeCents,
    work, remainingWork: work, departedWeek: state.week, arrivedWeek: null, purpose: 'stock', consumerId: null };
  supply.departures.push({ laneId: quote.laneId, shipmentId: id, weight: quote.weight, capacity: quote.capacity });
  recordSupplyEvent(supply, { week: state.week, kind: 'ship', actor: companyId, region: from, commodity, quantity, unitCents: 0, ref: id });
  return { updates: { industry }, facts: [{ id: `freight:${id}`, companyId, week: state.week, sourceId: id,
    category: 'operating', amountCents: quote.feeCents, label: 'Freight dispatch', kind: 'expense' }] };
}

export function advanceFreight(supply: SupplySlice, week: number, availabilityBps: number): void {
  const live = Object.values(supply.shipments).filter(row => row.arrivedWeek === null)
    .sort((a, b) => a.departedWeek - b.departedWeek || a.id.localeCompare(b.id));
  for (const shipment of live) {
    shipment.remainingWork = Math.max(0, shipment.remainingWork - availabilityBps);
    if (shipment.remainingWork > 0) continue;
    shipment.arrivedWeek = week;
    const stock = mutableStock(supply, shipment.companyId, shipment.to, shipment.kind);
    stock.units = checkedAdd(stock.units, shipment.quantity);
    stock.shippedIn = checkedAdd(stock.shippedIn, shipment.quantity);
    recordSupplyEvent(supply, { week, kind: 'deliver', actor: shipment.companyId, region: shipment.to, commodity: shipment.kind,
      quantity: shipment.quantity, unitCents: 0, ref: shipment.id });
  }
}

export function pruneFreight(supply: SupplySlice): void {
  const complete = Object.values(supply.shipments).filter(row => row.arrivedWeek !== null)
    .sort((a, b) => b.arrivedWeek! - a.arrivedWeek! || a.id.localeCompare(b.id));
  for (const row of complete.slice(FREIGHT_RULES.completedKept)) delete supply.shipments[row.id];
}

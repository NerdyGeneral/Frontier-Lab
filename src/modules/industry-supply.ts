import { WORLD_REGIONS, type WorldRegionId } from '../content/industry/world-regions';
import { commodityDefinition, SUPPLY_RULES, SUPPLY_TYPES } from '../content/supply/commodities';
import type { CommodityId, MaterialRequest, SupplyCommand, SupplySlice } from '../contracts/supply';
import type { CommandQuote, DomainResult, GameCommand, GameState, Rejection } from '../contracts/types';
import { operationsSuspended } from '../core/cash-crisis';
import { checkedAdd, checkedInteger, formatMoney, mulDiv } from '../core/math';
import { advanceFreight, applyFreightCommand, freightResearchReady, getShipmentArrivalWeek, pruneFreight, quoteFreightCommand, validateFreightCommand } from './industry-freight';
import { companyMaterialStock, consumeSupplyStock, inboundMaterialUnits, marketKey, mutableStock, recordSupplyEvent, stockKey,
  queuedStorageUnits, storedAndCommittedUnits, supplyActiveSinceWeek, supplyAvailabilityBps } from './industry-supply-stock';

export { companyMaterialStock, consumeSupplyStock, supplyActiveSinceWeek } from './industry-supply-stock';

type PurchaseCommand = GameCommand & { payload: Extract<SupplyCommand, { kind: 'buy_materials' }> };
type FreightCommand = GameCommand & { payload: Extract<SupplyCommand, { kind: 'dispatch_freight' }> };

const BPS = 10_000;
const regionById = new Map(WORLD_REGIONS.map(region => [region.id, region]));

export function materialSpotPrice(region: WorldRegionId, commodity: CommodityId, stock: number, availabilityBps: number): number {
  const { marketCapacityUnits, basePriceCents } = commodityDefinition(commodity);
  const scarcity = mulDiv(Math.max(0, marketCapacityUnits - stock), SUPPLY_RULES.scarcityBps, marketCapacityUnits);
  const disruption = mulDiv(BPS - availabilityBps, SUPPLY_RULES.disruptionBps, BPS);
  const regionalBase = basePriceCents * regionById.get(region)!.overheadBps;
  return mulDiv(regionalBase, BPS + scarcity + disruption, BPS * BPS, 'ceil');
}

export interface MaterialPurchaseQuote {
  unitCents: number;
  quantity: number;
  feeCents: number;
  marketStock: number;
  reservedUnits: number;
  availabilityBps: number;
  reason: string | null;
}

function reservedMarketUnits(state: Readonly<GameState>, region: WorldRegionId, commodity: CommodityId, exceptId?: string): number {
  return state.queuedCommands.reduce((total, command) => {
    const p = command.payload;
    return command.id !== exceptId && p.kind === 'buy_materials' && p.region === region && p.commodity === commodity
      ? checkedAdd(total, p.quantity) : total;
  }, 0);
}

const blocked = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });

function inspectMaterialPurchase(state: Readonly<GameState>, command: PurchaseCommand): { quote: MaterialPurchaseQuote; rejection?: Rejection } {
  const { companyId, id, payload, issuedForWeek } = command;
  const { region, commodity, quantity, useContract } = payload;
  const supply = state.slices.industry.supply;
  const definition = commodityDefinition(commodity);
  const marketStock = supply?.markets[marketKey(region, commodity)]?.stock ?? definition.marketCapacityUnits;
  const availabilityBps = supplyAvailabilityBps(state, issuedForWeek);
  const unitCents = materialSpotPrice(region, commodity, marketStock, availabilityBps);
  const reservedUnits = reservedMarketUnits(state, region, commodity, id);
  const validQuantity = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= SUPPLY_RULES.maxPurchaseUnits;
  const feeCents = validQuantity ? checkedInteger(unitCents * quantity, 'Material purchase cost') : 0;
  let rejection: Rejection | undefined;
  if (supplyActiveSinceWeek(state, companyId, issuedForWeek) === null) {
    rejection = blocked('Complete Regional supply markets to buy materials.');
  } else if (!validQuantity) {
    rejection = blocked(`Enter a whole quantity from 1 to ${SUPPLY_RULES.maxPurchaseUnits.toLocaleString('en-US')}.`, 'INVALID_COMMAND');
  } else if (useContract) {
    rejection = blocked('Only spot material purchases are available.');
  } else if (issuedForWeek <= state.week && command.reservedCents !== undefined && feeCents > command.reservedCents) {
    rejection = blocked('The price changed. Review the new quote.');
  } else if (state.queuedCommands.some(other => {
    const p = other.payload;
    return other.id !== id && other.companyId === companyId && p.kind === 'buy_materials' && p.region === region
      && p.commodity === commodity && p.quantity === quantity && p.useContract === useContract;
  })) {
    rejection = blocked('This material order is already queued.', 'ALREADY_ACTIVE');
  } else if (quantity + reservedUnits > marketStock) {
    rejection = blocked('The regional market stock cannot cover this purchase after reservations.', 'CAPACITY_EXCEEDED');
  } else if (quantity + storedAndCommittedUnits(state, companyId, region, commodity, id) > definition.companyStorageUnits) {
    rejection = blocked('The regional warehouse cannot fit this purchase and its inbound orders.', 'CAPACITY_EXCEEDED');
  } else if (Object.hasOwn(state.slices.company.postedFacts, `materials:${id}`)) {
    rejection = blocked('This material order has already been paid.', 'DUPLICATE_COMMAND');
  }
  return { quote: { unitCents, quantity, feeCents, marketStock, reservedUnits, availabilityBps, reason: rejection?.message ?? null },
    ...(rejection ? { rejection } : {}) };
}

export function quoteMaterialPurchase(state: Readonly<GameState>, companyId: string, region: WorldRegionId, commodity: CommodityId,
  quantity: number, useContract = false): MaterialPurchaseQuote {
  return inspectMaterialPurchase(state, { id: 'preview', companyId, issuedForWeek: state.week + 1,
    payload: { kind: 'buy_materials', region, commodity, quantity, useContract } }).quote;
}

export function validateSupplyCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  return command.payload.kind === 'dispatch_freight' ? validateFreightCommand(state, command as FreightCommand)
    : inspectMaterialPurchase(state, command as PurchaseCommand).rejection;
}

export function quoteSupplyCommand(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  if (command.payload.kind === 'dispatch_freight') return quoteFreightCommand(state, command as FreightCommand);
  const order = command as PurchaseCommand;
  const { feeCents, unitCents } = inspectMaterialPurchase(state, order).quote;
  const { region, commodity, quantity } = order.payload;
  return { upfrontCostCents: feeCents, weeklyCostDeltaCents: 0,
    summary: `Buy ${quantity.toLocaleString('en-US')} units of ${commodityDefinition(commodity).name.toLowerCase()} in ${regionById.get(region)!.name} at ${formatMoney(unitCents)} per unit.` };
}

export function applySupplyCommand(state: Readonly<GameState>, command: GameCommand): DomainResult {
  if (command.payload.kind === 'dispatch_freight') return applyFreightCommand(state, command as FreightCommand);
  const order = command as PurchaseCommand;
  const { feeCents, unitCents } = inspectMaterialPurchase(state, order).quote;
  const { companyId, id } = order;
  const { region, commodity, quantity } = order.payload;
  const industry = structuredClone(state.slices.industry);
  const supply = industry.supply!;
  const key = marketKey(region, commodity);
  addMissingMarkets(supply.markets, supplyAvailabilityBps(state, state.week));
  const market = supply.markets[key];
  market.stock -= quantity;
  market.soldToCompanies[companyId] = checkedAdd(market.soldToCompanies[companyId] ?? 0, quantity);
  const stock = mutableStock(supply, companyId, region, commodity);
  stock.units = checkedAdd(stock.units, quantity);
  stock.purchased = checkedAdd(stock.purchased, quantity);
  recordSupplyEvent(supply, { week: state.week, kind: 'purchase', actor: companyId, region, commodity, quantity, unitCents, ref: id });
  return { updates: { industry }, facts: [{ id: `materials:${id}`, companyId, week: state.week, sourceId: key,
    category: 'operating', amountCents: feeCents, label: 'Regional materials purchase', kind: 'expense' }] };
}

/** Open a market for every region and commodity that has none yet: all of them when supply
 * opens, and any that content adds later. */
function addMissingMarkets(markets: SupplySlice['markets'], availability: number): void {
  for (const { id: region } of WORLD_REGIONS) {
    for (const { id: kind, marketCapacityUnits } of SUPPLY_TYPES) {
      const key = marketKey(region, kind);
      if (Object.hasOwn(markets, key)) continue;
      markets[key] = { region, kind, stock: marketCapacityUnits, initialStock: marketCapacityUnits, received: 0,
        soldToCompanies: {}, lastRestock: 0, lastPriceCents: materialSpotPrice(region, kind, marketCapacityUnits, availability) };
    }
  }
}

function openSupply(state: Readonly<GameState>, week: number): SupplySlice {
  const markets: SupplySlice['markets'] = {};
  addMissingMarkets(markets, supplyAvailabilityBps(state, week));
  return { openedWeek: week, markets, stocks: {}, shipments: {}, departures: [], events: [], companies: {} };
}

export function commitSupply(state: Readonly<GameState>, week: number): SupplySlice | undefined {
  const current = state.slices.industry.supply;
  const activations: [string, number][] = [];
  for (const companyId of Object.keys(state.slices.company.companies)) {
    if (current?.companies[companyId]?.activeSinceWeek != null) continue;
    const since = supplyActiveSinceWeek(state, companyId, week);
    if (since !== null) activations.push([companyId, since]);
  }
  if (!activations.length && !current?.departures.length) return current;
  const supply = current ? structuredClone(current) : openSupply(state, week);
  supply.departures = [];
  for (const [companyId, since] of activations) supply.companies[companyId] = { activeSinceWeek: since };
  return supply;
}

export function executeSupply(state: Readonly<GameState>, current: SupplySlice | undefined, week: number): SupplySlice | undefined {
  if (!current) return;
  const supply = structuredClone(current);
  const availability = supplyAvailabilityBps(state, week);
  addMissingMarkets(supply.markets, availability);
  for (const market of Object.values(supply.markets)) {
    const { marketCapacityUnits, baseRestockPerWeek } = commodityDefinition(market.kind);
    const replenished = Math.min(Math.max(0, marketCapacityUnits - market.stock), mulDiv(baseRestockPerWeek, availability, BPS));
    market.stock = checkedAdd(market.stock, replenished);
    market.received = checkedAdd(market.received, replenished);
    market.lastRestock = replenished;
  }
  advanceFreight(supply, week, availability);
  pruneFreight(supply);
  return supply;
}

export function updateSupplyPrices(state: Readonly<GameState>, current: SupplySlice | undefined, week: number): SupplySlice | undefined {
  if (!current) return;
  const supply = structuredClone(current);
  const availability = supplyAvailabilityBps(state, week + 1);
  for (const market of Object.values(supply.markets)) market.lastPriceCents = materialSpotPrice(market.region, market.kind, market.stock, availability);
  return supply;
}

export function grantMaterials(state: Readonly<GameState>, requests: readonly MaterialRequest[], week: number): DomainResult {
  if (!requests.length) return {};
  const industry = structuredClone(state.slices.industry);
  let consumed = false;
  const materialGrants = [...requests].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id)).map(request => {
    const stock = industry.supply?.stocks[stockKey(request.companyId, request.region, request.kind)];
    if (!stock || stock.units < request.quantity || operationsSuspended(state, request.companyId)) return { requestId: request.id, quantity: 0 };
    consumeSupplyStock(industry, { ...request, week });
    consumed = true;
    return { requestId: request.id, quantity: request.quantity };
  });
  return { materialGrants, ...(consumed ? { updates: { industry } } : {}) };
}

export function getSupplyView(state: Readonly<GameState>, companyId: string) {
  const supply = state.slices.industry.supply;
  const quoteWeek = state.week + 1;
  const activeSinceWeek = supplyActiveSinceWeek(state, companyId, quoteWeek);
  const availabilityBps = supplyAvailabilityBps(state, quoteWeek);
  const markets = WORLD_REGIONS.flatMap(({ id: region }) => SUPPLY_TYPES.map(definition => {
    const { id: commodity, marketCapacityUnits: capacity, companyStorageUnits: storageUnits } = definition;
    const row = supply?.markets[marketKey(region, commodity)];
    const stock = row?.stock ?? capacity;
    const ownedUnits = companyMaterialStock(state, companyId, region, commodity);
    const inboundUnits = inboundMaterialUnits(supply, companyId, region, commodity);
    const reservedInboundUnits = queuedStorageUnits(state, companyId, region, commodity);
    return { region, commodity, stock, capacity, reservedUnits: reservedMarketUnits(state, region, commodity),
      unitCents: materialSpotPrice(region, commodity, stock, availabilityBps), ownedUnits, inboundUnits, reservedInboundUnits,
      storageUnits, storageSpace: Math.max(0, storageUnits - ownedUnits - inboundUnits - reservedInboundUnits), availabilityBps };
  }));
  const shipments = Object.values(supply?.shipments ?? {}).filter(row => row.companyId === companyId)
    .sort((a, b) => b.departedWeek - a.departedWeek || a.id.localeCompare(b.id))
    .map(shipment => ({ ...shipment, estimatedArrivalWeek: getShipmentArrivalWeek(state, shipment) }));
  return { activeSinceWeek, openedWeek: supply?.openedWeek ?? null, purchaseReady: activeSinceWeek !== null,
    freightReady: activeSinceWeek !== null && freightResearchReady(state, companyId, quoteWeek), markets,
    shipments, events: [...(supply?.events ?? [])].filter(event => event.actor === companyId).map(event => ({ ...event })).reverse() };
}

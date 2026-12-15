import { has } from './expansion-projects';
import { WORLD_REGIONS, type WorldRegionId } from '../content/industry/world-regions';
import { commodityDefinition, SUPPLY_RULES, SUPPLY_TYPES } from '../content/supply/commodities';
import type { CommodityId, MaterialRequest, SupplyCommand, SupplySlice } from '../contracts/supply';
import type { IndustrySlice } from '../contracts/industry';
import type { CommandQuote, DomainResult, GameCommand, GameState, LedgerFact, Rejection } from '../contracts/types';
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
  const market=state.slices.products.expansion?.markets[region];
  const contracted=companyId===state.playerCompanyId && commodity==='kits' && market?.supplierSize && market.supplierUntil>=issuedForWeek && quantity>=market.supplierSize;
  const discount=contracted?(market.supplierSize>=12?0.8:0.9)*(has(state.slices.products.expansion,'supplier',issuedForWeek,region)?.8:1):1;
  const unitCents = Math.ceil(materialSpotPrice(region, commodity, marketStock, availabilityBps)*discount);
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
  const { unitCents } = inspectMaterialPurchase(state, order).quote;
  const { region, commodity, quantity } = order.payload;
  const industry = structuredClone(state.slices.industry);
  addMissingMarkets(industry.supply!.markets, supplyAvailabilityBps(state, state.week));
  const fact = recordMaterialPurchase(industry, { companyId: order.companyId, region, kind: commodity, quantity, unitCents,
    week: state.week, commandId: order.id }, 'Regional materials purchase');
  return { updates: { industry }, facts: [fact] };
}

/** Move bought units from a regional market into the company's warehouse, with the purchase event and its ledger charge. */
export function recordMaterialPurchase(industry: IndustrySlice, purchase: {
  companyId: string; region: WorldRegionId; kind: CommodityId; quantity: number; unitCents: number; week: number; commandId: string;
}, label: string): LedgerFact {
  const { companyId, region, kind, quantity, unitCents, week, commandId } = purchase;
  const supply = industry.supply!;
  const key = marketKey(region, kind);
  // A region or commodity added by a later release has no market until supply next opens one; open it here at the price paid.
  if (!Object.hasOwn(supply.markets, key)) {
    const capacity = commodityDefinition(kind).marketCapacityUnits;
    supply.markets[key] = { region, kind, stock: capacity, initialStock: capacity, received: 0, soldToCompanies: {}, lastRestock: 0, lastPriceCents: unitCents };
  }
  const market = supply.markets[key];
  if (!market || market.stock < quantity || quantity <= 0 || !Number.isSafeInteger(quantity)) throw new Error('The regional market cannot supply this purchase.');
  market.stock -= quantity;
  market.soldToCompanies[companyId] = checkedAdd(market.soldToCompanies[companyId] ?? 0, quantity);
  const stock = mutableStock(supply, companyId, region, kind);
  stock.units = checkedAdd(stock.units, quantity);
  stock.purchased = checkedAdd(stock.purchased, quantity);
  recordSupplyEvent(supply, { week, kind: 'purchase', actor: companyId, region, commodity: kind, quantity, unitCents, ref: commandId });
  return { id: `materials:${commandId}`, companyId, week, sourceId: key, category: 'operating',
    amountCents: checkedInteger(quantity * unitCents, 'Material purchase cost'), label, kind: 'expense' };
}

/** How an order that can use materials gets them: regional stock first, then the market shortfall when the order allows it. */
export interface OrderMaterialsPlan {
  region: WorldRegionId;
  kind: CommodityId;
  /** Units the order consumes for its discount. */
  quantity: number;
  stock: number;
  /** Units taken from the company's regional stock and bought from the market. Both are zero when no materials are used. */
  fromStock: number;
  bought: number;
  unitCents: number;
  marketUnits: number;
  /** The order's price without materials, its discount, the materials bought, and what the order costs in all. */
  withoutCents: number;
  discountCents: number;
  materialsCents: number;
  netCents: number;
  used: boolean;
  /** Where the materials come from, or why none are used. */
  note: string;
}

export function planOrderMaterials(state: Readonly<GameState>, order: {
  companyId: string; region: WorldRegionId; kind: CommodityId; quantity: number; week: number; include: boolean;
  withoutCents: number; discountCents: number;
}): OrderMaterialsPlan | undefined {
  const { companyId, region, kind, quantity, week, include, withoutCents, discountCents } = order;
  if (supplyActiveSinceWeek(state, companyId, week) === null || quantity <= 0) return undefined;
  const stock = companyMaterialStock(state, companyId, region, kind);
  const market = state.slices.industry.supply?.markets[marketKey(region, kind)];
  const marketStock = market?.stock ?? commodityDefinition(kind).marketCapacityUnits;
  const marketUnits = Math.max(0, marketStock - reservedMarketUnits(state, region, kind));
  const unitCents = materialSpotPrice(region, kind, marketStock, supplyAvailabilityBps(state, week));
  const name = commodityDefinition(kind).name.toLowerCase(), place = regionById.get(region)!.name;
  const base = { region, kind, quantity, stock, unitCents, marketUnits, withoutCents, discountCents };
  const none = (note: string): OrderMaterialsPlan => ({ ...base, fromStock: 0, bought: 0, materialsCents: 0, netCents: withoutCents, used: false, note });
  if (stock >= quantity) return { ...base, fromStock: quantity, bought: 0, materialsCents: 0, netCents: withoutCents - discountCents, used: true,
    note: `${quantity.toLocaleString('en-US')} ${name} from company stock in ${place}.` };
  if (!include) return none(`Materials not included; ${stock.toLocaleString('en-US')} of ${quantity.toLocaleString('en-US')} ${name} in stock in ${place}.`);
  const bought = quantity - stock;
  if (bought > marketUnits) return none(`Nothing bought: the ${place} market has ${marketUnits.toLocaleString('en-US')} of the ${bought.toLocaleString('en-US')} ${name} needed.`);
  const materialsCents = checkedInteger(bought * unitCents, 'Material purchase cost');
  if (materialsCents >= discountCents) return none(`Nothing bought: ${bought.toLocaleString('en-US')} ${name} at ${formatMoney(unitCents)} would cost ${formatMoney(materialsCents)} to save ${formatMoney(discountCents)}.`);
  return { ...base, fromStock: stock, bought, materialsCents, netCents: withoutCents - discountCents + materialsCents, used: true,
    note: `${stock ? `${stock.toLocaleString('en-US')} ${name} from company stock and ` : ''}${bought.toLocaleString('en-US')} bought in ${place} at ${formatMoney(unitCents)} each.` };
}

/**
 * A site order that included materials saved the kit shortfall it may buy. Industry buys it at reservation, in the week the
 * order was accepted, before kits are granted, so the site's kit claim draws on the purchase. Nothing is bought when the
 * stock or price moved against the order, the company cannot pay, or stock now covers the claim; the claim then lapses as usual.
 */
export function buyFacilityOrderMaterials(state: Readonly<GameState>, week: number, facts: readonly LedgerFact[]): DomainResult {
  const sites = Object.values(state.slices.compute.facilities).filter(site => site.status === 'building' && !site.paused
    && site.startedWeek === week && site.stages[site.stageIndex]?.paidCents > 0 && site.materials?.grantedWeek === null
    && site.materials.purchase).sort((a, b) => a.id.localeCompare(b.id));
  if (!sites.length || !state.slices.industry.supply) return {};
  const industry = structuredClone(state.slices.industry);
  const posted: LedgerFact[] = [], messages: NonNullable<DomainResult['messages']> = [];
  const availability = supplyAvailabilityBps(state, week);
  addMissingMarkets(industry.supply!.markets, availability);
  for (const site of sites) {
    const { region, kits, purchase } = site.materials!;
    const stock = industry.supply!.stocks[stockKey(site.companyId, region, 'kits')]?.units ?? 0;
    const needed = kits - stock;
    if (needed <= 0) continue;
    const market = industry.supply!.markets[marketKey(region, 'kits')];
    const unitCents = materialSpotPrice(region, 'kits', market.stock, availability);
    const spent = [...facts, ...posted].reduce((sum, fact) => fact.companyId === site.companyId && fact.kind === 'expense'
      && !Object.hasOwn(state.slices.company.postedFacts, fact.id) ? checkedAdd(sum, fact.amountCents) : sum, 0);
    const costCents = checkedInteger(needed * unitCents, 'Material purchase cost');
    if (needed > purchase!.units || needed > market.stock || unitCents > purchase!.unitCents || operationsSuspended(state, site.companyId)
      || costCents > state.slices.company.companies[site.companyId].cashCents - spent) {
      messages.push({ category: 'project', companyId: site.companyId,
        message: `${site.name}: no construction kits were bought because the market price, market stock or cash changed. The final stage keeps its full price.` });
      continue;
    }
    posted.push(recordMaterialPurchase(industry, { companyId: site.companyId, region, kind: 'kits', quantity: needed, unitCents, week,
      commandId: site.id.slice('facility-'.length) }, 'Materials bought with the order'));
  }
  return { ...(posted.length ? { updates: { industry }, facts: posted } : {}), ...(messages.length ? { messages } : {}) };
}

/** The three preview numbers and the source, as one sentence. */
export function orderMaterialsSummary(plan: OrderMaterialsPlan | undefined): string {
  if (!plan) return '';
  return ` Without materials ${formatMoney(plan.withoutCents)}; materials ${formatMoney(plan.materialsCents)}; net ${formatMoney(plan.netCents)}. ${plan.note}`;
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

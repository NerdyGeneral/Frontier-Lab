import { WORLD_REGIONS } from '../content/industry/world-regions';
import { commodityDefinition, isCommodityId, SUPPLY_RULES, SUPPLY_TYPES } from '../content/supply/commodities';
import { FREIGHT_LANES, FREIGHT_RULES, freightLane } from '../content/supply/freight';
import type { CommodityId, SupplyEvent, SupplySlice } from '../contracts/supply';
import type { GameState, LedgerEntry } from '../contracts/types';
import { marketKey, stockKey } from '../modules/industry-supply-stock';
import { checkedAdd, mulDiv } from './math';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('Supply: ' + message);
}

function record(value: unknown): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function count(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

const regions = new Set<string>(WORLD_REGIONS.map(region => region.id));
const lanes = new Set(FREIGHT_LANES.map(lane => lane.id));
const cargoKey = (companyId: string, kind: CommodityId) => `${companyId}:${kind}`;
const plus = (entries: Map<string, number>, key: string, units: number) => entries.set(key, checkedAdd(entries.get(key) ?? 0, units));

function evidence(state: GameState, ledger: ReadonlyMap<string, LedgerEntry>, commandId: string, week: number,
  factId: string, companyId: string, sourceId: string, amountCents: number): void {
  const receipt = state.commandReceipts[commandId], fact = ledger.get(factId);
  check(receipt?.status === 'accepted' && receipt.week === week && state.slices.company.postedFacts[factId] === true,
    'transaction lacks its accepted command and posted charge');
  check(!fact || fact.companyId === companyId && fact.sourceId === sourceId && fact.week === week
    && fact.amountCents === amountCents && fact.kind === 'expense' && fact.category === 'operating',
  'ledger charge differs from the saved transaction');
}

function validateMarkets(supply: SupplySlice): void {
  check(Object.keys(supply.markets).length === WORLD_REGIONS.length * SUPPLY_TYPES.length, 'requires one market per region and commodity');
  for (const [key, market] of Object.entries(supply.markets)) {
    check(record(market) && regions.has(market.region) && isCommodityId(market.kind) && key === marketKey(market.region, market.kind)
      && count(market.initialStock, 1) && count(market.stock, 0, Math.max(market.initialStock, commodityDefinition(market.kind).marketCapacityUnits))
      && count(market.lastPriceCents, 1) && count(market.received) && count(market.lastRestock, 0, market.received) && record(market.soldToCompanies),
    'market identity, stock, price or restock is invalid');
    let sold = 0;
    for (const [companyId, quantity] of Object.entries(market.soldToCompanies)) {
      check(Object.hasOwn(supply.companies, companyId) && supply.companies[companyId].activeSinceWeek !== null && count(quantity, 1)
        && supply.stocks[stockKey(companyId, market.region, market.kind)]?.purchased === quantity,
      'market sales do not match the company stock ledger');
      sold = checkedAdd(sold, quantity);
    }
    check((supply.openedWeek !== null || market.received === 0)
      && checkedAdd(market.stock, sold) === checkedAdd(market.initialStock, market.received),
      'market inventory does not reconcile with sales and restocks');
  }
}

function validateStocks(supply: SupplySlice): Map<string, number> {
  const inTransit = new Map<string, number>();
  for (const [key, stock] of Object.entries(supply.stocks)) {
    check(record(stock) && Object.hasOwn(supply.companies, stock.companyId) && supply.companies[stock.companyId].activeSinceWeek !== null
      && regions.has(stock.region) && isCommodityId(stock.kind) && key === stockKey(stock.companyId, stock.region, stock.kind)
      && count(stock.units, 0, commodityDefinition(stock.kind).companyStorageUnits) && stock.extracted === 0
      && [stock.purchased, stock.shippedIn, stock.shippedOut, stock.consumed].every(value => count(value)), 'company stock identity or bounds are invalid');
    const purchased = supply.markets[marketKey(stock.region, stock.kind)].soldToCompanies[stock.companyId] ?? 0;
    check(stock.purchased === purchased && checkedAdd(stock.purchased, stock.shippedIn) ===
      checkedAdd(checkedAdd(stock.units, stock.shippedOut), stock.consumed), 'company stock does not reconcile with purchases, freight and consumption');
    plus(inTransit, cargoKey(stock.companyId, stock.kind), stock.shippedOut - stock.shippedIn);
  }
  return inTransit;
}

function validateFreight(state: GameState, supply: SupplySlice, ledger: ReadonlyMap<string, LedgerEntry>, inTransit: Map<string, number>): void {
  const liveByCompany = new Map<string, number>(), incoming = new Map<string, { kind: CommodityId; units: number }>();
  let live = 0, arrived = 0;
  for (const [key, shipment] of Object.entries(supply.shipments)) {
    check(record(shipment) && shipment.id === key && key.startsWith('shipment-') && key.length > 'shipment-'.length
      && Object.hasOwn(supply.companies, shipment.companyId) && supply.companies[shipment.companyId].activeSinceWeek !== null
      && isCommodityId(shipment.kind) && shipment.purpose === 'stock' && shipment.consumerId === null
      && count(shipment.departedWeek, supply.companies[shipment.companyId].activeSinceWeek!, state.week)
      && count(shipment.quantity, 1, FREIGHT_RULES.laneSlotsPerWeek) && count(shipment.weight, shipment.quantity, FREIGHT_RULES.laneSlotsPerWeek)
      && shipment.weight % shipment.quantity === 0 && count(shipment.feeCents, 1)
      && count(shipment.work, FREIGHT_RULES.workPerTransitWeek, 4 * FREIGHT_RULES.workPerTransitWeek)
      && shipment.work % FREIGHT_RULES.workPerTransitWeek === 0 && count(shipment.remainingWork, 0, shipment.work)
      && lanes.has(shipment.laneId) && freightLane(shipment.from, shipment.to)?.id === shipment.laneId, 'shipment identity, cargo, fee or lane is invalid');
    evidence(state, ledger, key.slice('shipment-'.length), shipment.departedWeek, 'freight:' + key, shipment.companyId, key, shipment.feeCents);
    if (shipment.arrivedWeek === null) {
      check(shipment.remainingWork > 0, 'live shipment has no remaining travel');
      live++;
      plus(liveByCompany, shipment.companyId, 1);
      const destination = stockKey(shipment.companyId, shipment.to, shipment.kind);
      incoming.set(destination, { kind: shipment.kind, units: checkedAdd(incoming.get(destination)?.units ?? 0, shipment.quantity) });
      plus(inTransit, cargoKey(shipment.companyId, shipment.kind), -shipment.quantity);
    } else {
      const minimumWeeks = shipment.work / FREIGHT_RULES.workPerTransitWeek;
      check(shipment.remainingWork === 0 && count(shipment.arrivedWeek, shipment.departedWeek + minimumWeeks - 1, state.week),
        'arrived shipment has inconsistent dates or remaining travel');
      arrived++;
    }
  }
  check(live <= FREIGHT_RULES.maxActiveShipmentsTotal && arrived <= FREIGHT_RULES.completedKept
    && [...liveByCompany.values()].every(value => value <= FREIGHT_RULES.maxActiveShipmentsPerCompany), 'shipment archive exceeds its limits');
  check([...inTransit.values()].every(value => value === 0), 'outbound and inbound stock do not reconcile with live cargo');
  for (const [key, { kind, units }] of incoming) {
    check(checkedAdd(supply.stocks[key]?.units ?? 0, units) <= commodityDefinition(kind).companyStorageUnits,
      'live cargo exceeds destination storage');
  }

  const laneUsage = new Map<string, { weight: number; capacity: number }>(), departed = new Set<string>();
  for (const departure of supply.departures) {
    check(record(departure) && lanes.has(departure.laneId) && typeof departure.shipmentId === 'string' && departure.shipmentId.startsWith('shipment-')
      && !departed.has(departure.shipmentId) && count(departure.capacity, 1, FREIGHT_RULES.laneSlotsPerWeek)
      && count(departure.weight, 1, departure.capacity), 'freight departure is invalid');
    const shipment = supply.shipments[departure.shipmentId];
    const receipt = state.commandReceipts[departure.shipmentId.slice('shipment-'.length)];
    const factId = 'freight:' + departure.shipmentId, fact = ledger.get(factId);
    check(receipt?.status === 'accepted' && receipt.week === state.week && state.slices.company.postedFacts[factId] === true
      && (!fact || fact.week === state.week && fact.sourceId === departure.shipmentId && fact.kind === 'expense' && fact.category === 'operating'
        && fact.amountCents > 0 && Object.hasOwn(supply.companies, fact.companyId))
      && (!shipment || shipment.departedWeek === state.week && shipment.laneId === departure.laneId && shipment.weight === departure.weight),
    'freight departure lacks its exact weekly shipment');
    departed.add(departure.shipmentId);
    const used = laneUsage.get(departure.laneId) ?? { weight: 0, capacity: departure.capacity };
    used.weight = checkedAdd(used.weight, departure.weight);
    check(used.capacity === departure.capacity && used.weight <= used.capacity, 'opposite-direction freight exceeds the shared weekly lane');
    laneUsage.set(departure.laneId, used);
  }
  check(Object.values(supply.shipments).every(shipment => shipment.departedWeek !== state.week || departed.has(shipment.id)),
    'a newly admitted shipment lacks its shared-lane departure');
}

function validateEvents(state: GameState, supply: SupplySlice, ledger: ReadonlyMap<string, LedgerEntry>): void {
  const purchases = new Set<string>();
  let previous = supply.openedWeek ?? 0;
  for (const event of supply.events) {
    check(record(event) && Object.hasOwn(supply.companies, event.actor) && supply.companies[event.actor].activeSinceWeek !== null
      && regions.has(event.region) && isCommodityId(event.commodity) && count(event.week, previous, state.week)
      && event.week >= supply.companies[event.actor].activeSinceWeek!
      && count(event.quantity, 1) && count(event.unitCents) && ['purchase', 'consume', 'ship', 'deliver'].includes(event.kind)
      && typeof event.ref === 'string' && event.ref.length > 0 && event.ref.length <= 160, 'material event is invalid or out of order');
    previous = event.week;
    if (event.kind === 'purchase') {
      check(!purchases.has(event.ref) && count(event.unitCents, 1), 'purchase event has a duplicate or missing price');
      purchases.add(event.ref);
      evidence(state, ledger, event.ref, event.week, 'materials:' + event.ref, event.actor, marketKey(event.region, event.commodity),
        mulDiv(event.quantity, event.unitCents, 1));
    } else if (event.kind === 'ship' || event.kind === 'deliver') {
      check(event.unitCents === 0, 'freight event has a material purchase price');
      validateFreightEvent(state, supply, event, event.ref);
    } else check(event.unitCents === 0, 'consumption event has a material purchase price');
  }
}

function validateFreightEvent(state: GameState, supply: SupplySlice, event: SupplyEvent, shipmentId: string): void {
  const shipment = supply.shipments[shipmentId];
  check(shipmentId.startsWith('shipment-') && state.slices.company.postedFacts['freight:' + shipmentId] === true,
    'freight event has no posted shipment charge');
  if (!shipment) return;
  const origin = event.kind === 'ship';
  check(shipment.companyId === event.actor && shipment.kind === event.commodity && shipment.quantity === event.quantity
    && event.week === (origin ? shipment.departedWeek : shipment.arrivedWeek) && event.region === (origin ? shipment.from : shipment.to),
  'freight event differs from the saved shipment');
}

export function assertSupplyState(state: GameState): void {
  const supply = state.slices.industry.supply;
  if (supply === undefined) {
    check(!Object.values(state.slices.research.completedByCompany).some(known => known.includes('SUP1')),
      'an available Regional supply discovery has no saved markets');
    return;
  }
  check(record(supply) && record(supply.markets) && record(supply.stocks) && record(supply.shipments) && record(supply.companies)
    && Array.isArray(supply.departures) && supply.departures.length <= FREIGHT_RULES.maxActiveShipmentsTotal
    && Array.isArray(supply.events) && supply.events.length <= SUPPLY_RULES.eventsKept
    && (supply.openedWeek === null || count(supply.openedWeek, 0, state.week)), 'collections or opening date are invalid');
  const discoveries = new Map(Object.values(state.slices.research.projects).filter(project => project.researchId === 'SUP1' && project.status === 'complete')
    .map(project => [project.companyId, project.availableWeek]));
  let firstActivation: number | null = null;
  for (const [companyId, company] of Object.entries(supply.companies)) {
    check(Object.hasOwn(state.slices.company.companies, companyId) && record(company)
      && (company.activeSinceWeek === null || supply.openedWeek !== null && count(company.activeSinceWeek, supply.openedWeek, state.week)
        && company.activeSinceWeek === discoveries.get(companyId)),
    'company supply activation does not match its available Regional supply discovery');
    if (company.activeSinceWeek !== null) firstActivation = Math.min(firstActivation ?? company.activeSinceWeek, company.activeSinceWeek);
  }
  check(firstActivation === supply.openedWeek, 'market opening does not match the first qualifying company');
  for (const [companyId, week] of discoveries) if (week !== undefined && week <= state.week) {
    check(supply.companies[companyId]?.activeSinceWeek === week, 'available Regional supply discovery is missing its company activation');
  }
  const ledger = new Map(state.slices.company.ledger.map(fact => [fact.id, fact]));
  validateMarkets(supply);
  const inTransit = validateStocks(supply);
  validateFreight(state, supply, ledger, inTransit);
  validateEvents(state, supply, ledger);
}

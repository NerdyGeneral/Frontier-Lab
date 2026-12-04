import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { commodityDefinition } from '../src/content/supply/commodities';
import { freightLane, FREIGHT_RULES } from '../src/content/supply/freight';
import type { WorldRegionId } from '../src/content/industry/world-regions';
import type { CommodityId } from '../src/contracts/supply';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, withdrawQueuedCommand } from '../src/core/engine';
import { quoteFreight } from '../src/modules/industry-freight';
import { assertSupplyState } from '../src/core/supply-validation';
import { companyMaterialStock, storedAndCommittedUnits, supplyActiveSinceWeek } from '../src/modules/industry-supply-stock';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const fixtureDirectory = typeof __dirname === 'string'
  ? join(__dirname, 'fixtures')
  : join(process.cwd(), 'tests', 'fixtures');

const buy = (region: WorldRegionId, quantity: number, commodity: CommodityId = 'kits') =>
  ({ kind: 'buy_materials', region, commodity, quantity, useContract: false } as const);
const freight = (from: WorldRegionId, to: WorldRegionId, quantity: number, commodity: CommodityId = 'kits') =>
  ({ kind: 'dispatch_freight', from, to, commodity, quantity } as const);

function paid(state: GameState, id: string, cents: number) {
  const facts = state.slices.company.ledger.filter(entry => entry.id === id);
  assert.equal(facts.length, 1, id);
  assert.equal(facts[0].amountCents, cents, id);
  assert.equal(facts[0].paidCents, cents, id);
  assert.equal(facts[0].unpaidCents, 0, id);
  assert.equal(facts[0].kind, 'expense', id);
  assert.equal(facts[0].companyId, state.playerCompanyId);
  assert.equal(state.slices.company.postedFacts[id], true);
}

function assertRefused(state: GameState, payload: CommandPayload, reason: RegExp, code?: string) {
  const result = submitCommand(state, payload, CONTENT, 'supply-rejected-check');
  assert.equal(result.accepted, false);
  assert.equal(result.state, state);
  assert.match(result.reason?.message ?? '', reason);
  if (code) assert.equal(result.reason?.code, code);
}

function reload(state: GameState) {
  const restored = deserializeState(serializeState(state, CONTENT, { compress: true }));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state, state);
  return restored.state;
}

test('paid research opens regional markets and freight at their normal weekly boundaries', () => {
  const save = deserializePortableSave(readFileSync(join(fixtureDirectory, 'expansion15-alpha143-act-iv-fab-queued.json'), 'utf8'));
  assert.ok(save.ok, save.ok ? undefined : save.error);
  const lab = new NaturalBusinessCampaign(save.state, 'supply-research-proof');
  const company = lab.state.playerCompanyId;
  const stock = (region: WorldRegionId) => companyMaterialStock(lab.state, company, region, 'kits');
  const supply = () => lab.state.slices.industry.supply!;
  const project = (id: string) => Object.values(lab.state.slices.research.projects).find(row => row.companyId === company && row.researchId === id);
  assert.equal(lab.state.slices.world.actIV.completedWeek, 462);
  assert.equal(supplyActiveSinceWeek(lab.state, company), null);
  assertRefused(lab.state, buy('africa', 1), /Regional supply/i);
  assertRefused(lab.state, freight('africa', 'europe', 1), /freight/i);
  assert.equal(previewCommand(lab.state, { kind: 'start_research', researchId: 'FRT1' }).accepted, false);

  lab.founder('commercial');
  const supplyResearch = { kind: 'start_research', researchId: 'SUP1' } as const;
  const researchQuote = previewCommand(lab.state, supplyResearch);
  assert.ok(researchQuote.accepted, researchQuote.reason?.message);
  assert.equal(researchQuote.upfrontCostCents, 3_000_000);
  const supplyResearchCommand = lab.queue(supplyResearch);
  const researchStartWeek = lab.week + 1;
  lab.until(() => project('SUP1')?.status === 'complete', 15, 'funded regional supply research');
  const discovery = project('SUP1')!;
  assert.equal(discovery.availableWeek, discovery.completedWeek! + 1);
  assert.equal(lab.week, discovery.completedWeek);
  assert.equal(lab.state.commandReceipts[supplyResearchCommand]?.week, researchStartWeek);
  assert.equal(supplyActiveSinceWeek(lab.state, company), null);
  assert.equal(supplyActiveSinceWeek(lab.state, company, lab.week + 1), discovery.availableWeek);

  const purchaseAfrica = buy('africa', 80);
  const purchaseEurope = buy('europe', 80);
  const prices = [purchaseAfrica, purchaseEurope].map(payload => previewCommand(lab.state, payload));
  assert.ok(prices.every(quote => quote.accepted && quote.upfrontCostCents > 0));
  const purchaseIds = [lab.queue(purchaseAfrica), lab.queue(purchaseEurope)];
  assert.equal(stock('africa'), 0);
  assert.equal(stock('europe'), 0);
  const pending = reload(lab.state);
  const withdrawn = withdrawQueuedCommand(pending, purchaseIds[0]);
  assert.ok(withdrawn.accepted);
  assert.equal(companyMaterialStock(withdrawn.state, company, 'africa', 'kits'), 0);
  assert.equal(withdrawn.state.slices.company.postedFacts['materials:' + purchaseIds[0]], undefined);
  lab.state = pending;
  lab.step();
  assert.equal(supply().openedWeek, discovery.availableWeek);
  assert.equal(supply().companies[company].activeSinceWeek, discovery.availableWeek);
  assert.equal(Object.keys(supply().markets).length, 16);
  assert.ok(Object.entries(supply().companies).every(([id, record]) => id === company || record.activeSinceWeek === null));
  assert.equal(stock('africa'), 80);
  assert.equal(stock('europe'), 80);
  paid(lab.state, 'materials:' + purchaseIds[0], prices[0].upfrontCostCents);
  paid(lab.state, 'materials:' + purchaseIds[1], prices[1].upfrontCostCents);
  assertRefused(lab.state, freight('africa', 'europe', 1), /freight/i);

  const freightResearch = { kind: 'start_research', researchId: 'FRT1' } as const;
  assert.equal(previewCommand(lab.state, freightResearch).upfrontCostCents, 2_500_000);
  lab.queue(freightResearch);
  lab.until(() => project('FRT1')?.status === 'complete', 15, 'funded interregional freight research');
  assert.equal(project('FRT1')?.availableWeek, lab.week + 1);

  const noInventory = freight('north-america', 'east-asia', 1);
  assertRefused(lab.state, noInventory, /origin warehouse.*material/i, 'NOT_READY');
  const marketTooSmall = buy('europe', 1001);
  assertRefused(lab.state, marketTooSmall, /market.*(stock|units|material)/i);
  const cashTooLow = buy('europe', 1000);
  assertRefused(lab.state, cashTooLow, /cash|funds|afford/i, 'INSUFFICIENT_FUNDS');

  const outbound = freight('africa', 'europe', 65);
  const reverse = freight('europe', 'africa', 65);
  const prospective = quoteFreight(lab.state, company, outbound.from, outbound.to, outbound.commodity, outbound.quantity);
  assert.ok(prospective && !prospective.reason, prospective?.reason ?? undefined);
  assert.ok(previewCommand(lab.state, reverse).accepted);
  assert.equal(prospective.weight, outbound.quantity * FREIGHT_RULES.weightPerUnit.kits);
  const lane = freightLane(outbound.from, outbound.to)!;
  assert.equal(prospective.laneId, lane.id);
  const fee = FREIGHT_RULES.baseFeeCents + prospective.weight * (2 + lane.transitWeeks) * FREIGHT_RULES.perSlotWeekCents;
  assert.equal(prospective.feeCents, fee);
  const shipmentId = 'shipment-' + lab.queue(outbound);
  assertRefused(lab.state, reverse, /departure slots/i, 'CAPACITY_EXCEEDED');
  assertRefused(lab.state, freight('africa', 'middle-east', 16), /origin warehouse.*uncommitted/i, 'NOT_READY');

  lab.state = reload(lab.state);
  lab.step();
  const shipment = supply().shipments[shipmentId];
  assert.equal(shipment.departedWeek, prospective.departureWeek);
  assert.equal(shipment.feeCents, fee);
  assert.equal(shipment.laneId, lane.id);
  assert.equal(stock('africa'), 15);
  assert.equal(stock('europe'), shipment.arrivedWeek === null ? 80 : 145);
  assert.equal(supply().departures.filter(row => row.laneId === lane.id).length, 1);
  paid(lab.state, 'freight:' + shipmentId, fee);
  for (const [mutate, error] of [
    [(state: GameState) => { delete state.slices.industry.supply; }, /discovery has no saved markets/],
    [(state: GameState) => { state.slices.industry.supply!.markets['africa:kits'].stock--; }, /market inventory does not reconcile/],
    [(state: GameState) => { state.slices.industry.supply!.stocks[company + ':africa:kits'].units++; }, /company stock does not reconcile/],
    [(state: GameState) => { state.slices.industry.supply!.shipments[shipmentId].feeCents++; }, /ledger charge differs/],
    [(state: GameState) => { state.commandReceipts[purchaseIds[0]].week--; }, /transaction lacks its accepted command/],
  ] as const) {
    const altered = structuredClone(lab.state);
    mutate(altered);
    assert.throws(() => assertSupplyState(altered), error);
  }
  lab.state = reload(lab.state);
  lab.until(() => supply().shipments[shipmentId].arrivedWeek !== null, 5, 'paid carrier shipment');
  assert.equal(supply().shipments[shipmentId].remainingWork, 0);
  assert.equal(supply().shipments[shipmentId].arrivedWeek, prospective.estimatedArrivalWeek);
  assert.equal(stock('europe'), 145);
  assert.equal(stock('africa') + stock('europe'), 160);
  assert.equal(supply().events.filter(event => event.kind === 'deliver' && event.ref === shipmentId).length, 1);
  paid(lab.state, 'freight:' + shipmentId, fee);
  assert.deepEqual(reload(lab.state).slices.industry.supply, supply());

  const firstPurchase = buy('south-america', 30);
  const firstQuote = previewCommand(lab.state, firstPurchase);
  assert.ok(firstQuote.accepted);
  const firstId = lab.queue(firstPurchase);
  const secondId = lab.queue(buy('south-america', 31));
  const repriced = advanceWeek(lab.state, CONTENT, undefined, { recover: false });
  assert.ok(repriced.accepted && !repriced.recovered, repriced.reason?.message);
  assert.equal(repriced.state.commandReceipts[firstId]?.status, 'accepted');
  paid(repriced.state, 'materials:' + firstId, firstQuote.upfrontCostCents);
  assert.equal(repriced.state.commandReceipts[secondId]?.status, 'rejected');
  assert.equal(repriced.state.commandReceipts[secondId]?.reason?.code, 'NOT_READY');
  assert.match(repriced.state.commandReceipts[secondId]?.reason?.message ?? '', /price changed/i);
  assert.equal(repriced.state.slices.company.postedFacts['materials:' + secondId], undefined);
  assert.equal(companyMaterialStock(repriced.state, company, 'south-america', 'kits'), 30);
});

test('committed freight counts against warehouse capacity before it arrives', () => {
  const save = deserializePortableSave(readFileSync(join(fixtureDirectory, 'expansion15-alpha143-archived-live-and-evaluation-queued.json'), 'utf8'));
  assert.ok(save.ok, save.ok ? undefined : save.error);
  const lab = new NaturalBusinessCampaign(save.state, 'freight-storage-proof');
  const company = lab.state.playerCompanyId;
  lab.founder('commercial');
  lab.step().discover('SUP1').discover('FRT1');

  const destination = 'europe';
  const otherOrigin = 'oceania';
  const origins = ['north-america', 'south-america', 'africa', 'middle-east', 'south-asia', 'east-asia'] as const;
  const { companyStorageUnits: storage, marketCapacityUnits: market } = commodityDefinition('kits');
  const originStock = (region: WorldRegionId) => companyMaterialStock(lab.state, company, region, 'kits');
  const committed = () => storedAndCommittedUnits(lab.state, company, destination, 'kits');
  lab.queue(buy(destination, market));
  lab.queue(buy(otherOrigin, 10));
  for (const origin of origins) lab.queue(buy(origin, 230));
  lab.step();
  assert.equal(originStock(destination), market);

  for (let round = 0; round < 4 && committed() < storage; round++) {
    for (const origin of origins) {
      if (committed() === storage) break;
      const quote = quoteFreight(lab.state, company, origin, destination, 'kits', 1);
      assert.ok(quote);
      const laneUnits = Math.floor((quote.capacity - quote.usedWeight) / FREIGHT_RULES.weightPerUnit.kits);
      const units = Math.min(laneUnits, originStock(origin), storage - committed());
      if (units > 0) lab.queue(freight(origin, destination, units));
    }
    if (committed() < storage) lab.step();
  }
  assert.equal(committed(), storage);
  assert.ok(originStock(destination) < storage, 'The additional stock is reserved or in transit.');
  assertRefused(lab.state, freight(otherOrigin, destination, 1), /destination warehouse/i, 'CAPACITY_EXCEEDED');
  assertRefused(lab.state, buy(destination, 1), /regional warehouse/i, 'CAPACITY_EXCEEDED');

  lab.state = reload(lab.state);
  lab.until(() => originStock(destination) === storage, 6, 'reserved cargo reaches the warehouse');
  assert.equal(committed(), storage);
  assert.equal(originStock(otherOrigin), 10);
  assert.equal(lab.state.slices.industry.supply?.stocks[company + ':europe:kits'].shippedIn, storage - market);
});

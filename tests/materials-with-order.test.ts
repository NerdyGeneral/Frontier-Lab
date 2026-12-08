import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { getRegionalConstructionStages, regionalEnergyTerms } from '../src/content/facility-regions';
import { FAB_TYPES } from '../src/content/industry/fabs';
import type { GameState } from '../src/contracts/types';
import { previewCommand, validateState } from '../src/core/engine';
import { formatMoney } from '../src/core/math';
import { backfillFacilityMaterialPurchases } from '../src/core/migrations-alpha16-order-materials';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { constructionKitCount, materialDiscountCents } from '../src/modules/construction-materials';
import { fabBuildPlan, getFabOrderQuote } from '../src/modules/industry-fabs';
import { planOrderMaterials } from '../src/modules/industry-supply';
import { companyMaterialStock } from '../src/modules/industry-supply-stock';
import { getRegionalFacilityForecast } from '../src/modules/infrastructure';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
let prepared: GameState | undefined;

/** A company with an active campus and fab, Regional supply markets researched, and no materials in stock. */
function suppliedLab(prefix: string) {
  if (!prepared) {
    const save = deserializePortableSave(readFileSync(join(directory, 'expansion15-alpha143-act-iv-fab-queued.json'), 'utf8'));
    assert.ok(save.ok, save.ok ? undefined : save.error);
    const lab = new NaturalBusinessCampaign(save.state, 'materials-setup');
    lab.founder('commercial');
    lab.discover('SUP1');
    prepared = lab.state;
  }
  const lab = new NaturalBusinessCampaign(structuredClone(prepared), prefix);
  const owner = lab.state.playerCompanyId;
  const campus = Object.values(lab.state.slices.compute.facilities).find(row => row.companyId === owner && row.status === 'active' && row.siteClass === 'campus')!;
  const fab = Object.values(lab.state.slices.industry.fabs).find(row => row.companyId === owner && row.status === 'active')!;
  const design = Object.values(lab.state.slices.compute.chipDesigns).find(row => row.companyId === owner && row.status === 'validated')!;
  assert.ok(campus && fab && design);
  const region = regionalEnergyTerms(campus.region).worldRegion;
  const fabRegion = regionalEnergyTerms(lab.state.slices.compute.facilities[fab.siteId].region).worldRegion;
  return { lab, owner, campus, fab, design, region, fabRegion };
}
const pilot = FAB_TYPES.find(type => type.id === 'pilot')!;
const ledger = (state: GameState, id: string) => state.slices.company.ledger.find(fact => fact.id === id);
const charged = (state: GameState, week: number, companyId: string) => state.slices.company.ledger
  .filter(fact => fact.week === week && fact.companyId === companyId && fact.kind === 'expense');

test('a fab ordered with materials buys the kit shortfall in the same command, for less than it saves, with separate ledger lines', () => {
  const { lab, owner, campus, region } = suppliedLab('fab-materials');
  const build = { kind: 'build_fab', type: 'pilot', siteId: campus.id, name: 'Materials proof line', includeMaterials: true } as const;
  const { priceCents, materials } = fabBuildPlan(lab.state, build, pilot, owner, lab.week + 1);
  assert.ok(materials?.used);
  assert.equal(materials.fromStock, 0);
  assert.equal(materials.bought, constructionKitCount(pilot.buildCents));
  assert.equal(materials.materialsCents, materials.bought * materials.unitCents);
  assert.equal(materials.discountCents, materialDiscountCents('kits', materials.quantity, pilot.buildCents));
  assert.ok(materials.materialsCents < materials.discountCents, 'buying the kits saves money');
  assert.equal(materials.netCents, priceCents + materials.materialsCents);
  assert.ok(materials.netCents < materials.withoutCents);
  const preview = previewCommand(lab.state, build);
  assert.ok(preview.accepted, preview.reason?.message);
  assert.equal(preview.upfrontCostCents, materials.netCents);
  assert.match(preview.summary, /Without materials .*; materials .*; net .*bought in/);
  const commandId = lab.queue(build);
  lab.step();
  const fabId = 'fab-' + commandId;
  const purchase = ledger(lab.state, 'materials:' + commandId), fee = ledger(lab.state, 'fab-build:' + fabId);
  assert.equal(purchase?.amountCents, materials.materialsCents);
  assert.equal(purchase?.sourceId, region + ':kits');
  assert.equal(fee?.amountCents, pilot.buildCents - materials.discountCents);
  assert.match(fee?.label ?? '', /materials discount/);
  // The preview equals the outcome: the command's charges are exactly its quoted price.
  assert.equal(charged(lab.state, lab.week, owner).filter(fact => fact.id === purchase!.id || fact.id === fee!.id)
    .reduce((sum, fact) => sum + fact.amountCents, 0), preview.upfrontCostCents);
  assert.deepEqual(lab.state.slices.industry.fabs[fabId].materials, { kits: materials.quantity, consumedWeek: lab.week });
  assert.equal(companyMaterialStock(lab.state, owner, region, 'kits'), 0);
  const events = lab.state.slices.industry.supply!.events;
  assert.ok(events.some(event => event.kind === 'purchase' && event.ref === commandId && event.quantity === materials.bought));
  assert.ok(events.some(event => event.kind === 'consume' && event.ref === fabId && event.quantity === materials.quantity));
  assert.deepEqual(validateState(lab.state), []);
  const restored = deserializeState(serializeState(lab.state, CONTENT, { compress: true }));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
});

test('stock in the region is used first and only the remainder is bought', () => {
  const { lab, owner, campus, region } = suppliedLab('fab-stock-first');
  lab.queue({ kind: 'buy_materials', region, commodity: 'kits', quantity: 1, useContract: false });
  lab.step();
  assert.equal(companyMaterialStock(lab.state, owner, region, 'kits'), 1);
  const build = { kind: 'build_fab', type: 'pilot', siteId: campus.id, name: 'Stock first line', includeMaterials: true } as const;
  const { materials } = fabBuildPlan(lab.state, build, pilot, owner, lab.week + 1);
  assert.ok(materials?.used);
  assert.equal(materials.fromStock, 1);
  assert.equal(materials.bought, materials.quantity - 1);
  const commandId = lab.queue(build);
  lab.step();
  assert.equal(ledger(lab.state, 'materials:' + commandId)?.amountCents, materials.bought * materials.unitCents);
  assert.equal(companyMaterialStock(lab.state, owner, region, 'kits'), 0);
  assert.deepEqual(validateState(lab.state), []);
});

test('an order without the choice, like an old queued command, buys nothing and pays the full price', () => {
  const { lab, owner, campus } = suppliedLab('fab-legacy');
  const legacy = { kind: 'build_fab', type: 'pilot', siteId: campus.id, name: 'Legacy line' } as const;
  const excluded = { ...legacy, includeMaterials: false } as const;
  assert.equal(previewCommand(lab.state, legacy).upfrontCostCents, pilot.buildCents);
  assert.equal(previewCommand(lab.state, excluded).upfrontCostCents, pilot.buildCents);
  assert.equal(fabBuildPlan(lab.state, legacy, pilot, owner, lab.week + 1).materials?.used, false);
  const commandId = lab.queue(legacy);
  lab.step();
  assert.equal(ledger(lab.state, 'materials:' + commandId), undefined);
  assert.equal(lab.state.slices.industry.fabs['fab-' + commandId].buildPaidCents, pilot.buildCents);
  assert.equal(lab.state.slices.industry.fabs['fab-' + commandId].materials, undefined);
});

test('nothing is bought when the purchase would not save money or the market cannot cover the shortfall', () => {
  const { lab, owner, region } = suppliedLab('fab-no-saving');
  const order = { companyId: owner, region, kind: 'kits' as const, quantity: 3, week: lab.week + 1, include: true, withoutCents: 10_000_000 };
  const worthwhile = planOrderMaterials(lab.state, { ...order, discountCents: 10_000_000 })!;
  assert.ok(worthwhile.used);
  const losing = planOrderMaterials(lab.state, { ...order, discountCents: worthwhile.materialsCents })!;
  assert.deepEqual([losing.used, losing.bought, losing.materialsCents, losing.netCents], [false, 0, 0, order.withoutCents]);
  assert.match(losing.note, /Nothing bought/);
  // A thin market covers only part of the shortfall: nothing is bought rather than a partial lot without a discount.
  const thin = structuredClone(lab.state);
  thin.slices.industry.supply!.markets[region + ':kits'].stock = 1;
  const short = planOrderMaterials(thin, { ...order, discountCents: 10_000_000 })!;
  assert.equal(short.marketUnits, 1);
  assert.deepEqual([short.used, short.bought, short.materialsCents], [false, 0, 0]);
  assert.match(short.note, /market has 1 of the 3/);
  // Units other queued purchases have claimed are not offered to the order.
  lab.queue({ kind: 'buy_materials', region, commodity: 'kits', quantity: 5, useContract: false });
  assert.equal(planOrderMaterials(lab.state, { ...order, discountCents: 10_000_000 })!.marketUnits, worthwhile.marketUnits - 5);
});

test('a fab batch ordered with materials buys substrate and its preview equals the outcome', () => {
  const { lab, owner, fab, design, fabRegion } = suppliedLab('batch-materials');
  const order = { kind: 'order_fab_batch', fabId: fab.id, designId: design.id, racks: 1, location: 'colocation', includeMaterials: true } as const;
  const quote = getFabOrderQuote(lab.state, order);
  assert.ok(quote.accepted, quote.reason?.message);
  const plan = quote.materialsPlan!;
  assert.ok(plan.used && plan.bought === plan.quantity);
  assert.equal(quote.terms!.paidCents, quote.withStockCents);
  assert.equal(plan.withoutCents - plan.discountCents, quote.terms!.paidCents);
  const preview = previewCommand(lab.state, order);
  assert.equal(preview.upfrontCostCents, plan.netCents);
  const commandId = lab.queue(order);
  lab.step();
  const batch = lab.state.slices.industry.fabBatches['chip-batch-' + commandId];
  assert.deepEqual(batch.substrate, { region: fabRegion, units: plan.quantity });
  assert.equal(batch.paidCents + ledger(lab.state, 'materials:' + commandId)!.amountCents, preview.upfrontCostCents);
  assert.equal(companyMaterialStock(lab.state, owner, fabRegion, 'substrate'), 0);
  assert.deepEqual(validateState(lab.state), []);
});

test('a site ordered with materials buys its kits in the week it starts and takes the discount off its final stage', () => {
  const { lab, owner } = suppliedLab('site-materials');
  const order = { kind: 'start_facility', region: 'europe', siteClass: 'campus', includeMaterials: true } as const;
  const plan = getRegionalFacilityForecast(lab.state, 'europe', 'general', 1, CONTENT, 'campus').materialsPlan!;
  assert.ok(plan.used && plan.bought === plan.quantity && plan.materialsCents < plan.discountCents);
  const preview = previewCommand(lab.state, order);
  assert.ok(preview.accepted, preview.reason?.message);
  for (const cents of [plan.withoutCents, plan.materialsCents, plan.netCents]) assert.ok(preview.summary.includes(formatMoney(cents)), preview.summary);
  const commandId = lab.queue(order);
  lab.step();
  const site = lab.state.slices.compute.facilities['facility-' + commandId];
  const fullFinal = getRegionalConstructionStages(CONTENT.infrastructure, 'europe', 'campus').at(-1)!.costCents;
  assert.deepEqual(site.materials, { region: 'europe', kits: plan.quantity, grantedWeek: lab.week, purchase: { units: plan.bought, unitCents: plan.unitCents } });
  assert.equal(site.stages.at(-1)!.costCents, fullFinal - plan.discountCents);
  assert.equal(ledger(lab.state, 'materials:' + commandId)?.amountCents, plan.materialsCents);
  assert.equal(companyMaterialStock(lab.state, owner, 'europe', 'kits'), 0);
  assert.deepEqual(validateState(lab.state), []);
  // The same order without the choice keeps the old behaviour: no kits, no purchase, full final stage.
  const { lab: plain } = suppliedLab('site-plain');
  const plainId = plain.queue({ kind: 'start_facility', region: 'europe', siteClass: 'campus' });
  plain.step();
  assert.equal(plain.state.slices.compute.facilities['facility-' + plainId].materials, undefined);
  assert.equal(ledger(plain.state, 'materials:' + plainId), undefined);
});

test('old site kit claims load with no purchase allowance and the backfill is idempotent', () => {
  const { lab } = suppliedLab('site-backfill');
  const id = lab.queue({ kind: 'start_facility', region: 'europe', siteClass: 'campus', includeMaterials: true });
  lab.step();
  const old = structuredClone(lab.state), site = old.slices.compute.facilities['facility-' + id];
  delete (site.materials as Partial<NonNullable<typeof site.materials>>).purchase;
  backfillFacilityMaterialPurchases(old);
  assert.equal(old.slices.compute.facilities['facility-' + id].materials!.purchase, null);
  const again = structuredClone(old);
  backfillFacilityMaterialPurchases(again);
  assert.deepEqual(again, old);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { getRegionalConstructionStages, regionalEnergyTerms } from '../src/content/facility-regions';
import { FAB_TYPES } from '../src/content/industry/fabs';
import type { WorldRegionId } from '../src/content/industry/world-regions';
import type { CommodityId } from '../src/contracts/supply';
import { previewCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { constructionKitCount, fabSubstrateUnits, materialDiscountCents } from '../src/modules/construction-materials';
import { getFabBuildMaterials, getFabOrderQuote } from '../src/modules/industry-fabs';
import { companyMaterialStock, supplyActiveSinceWeek } from '../src/modules/industry-supply-stock';
import { facilityMaterialRequests, getWaitingFacilityMaterialClaim, infrastructureRequests } from '../src/modules/infrastructure';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
const buy = (region: WorldRegionId, commodity: CommodityId, quantity: number) =>
  ({ kind: 'buy_materials', region, commodity, quantity, useContract: false } as const);

/** The final stage price a site would have without kits. */
function fullFinalStageCents(payload: { region: 'europe'; siteClass: 'campus' }): number {
  return getRegionalConstructionStages(CONTENT.infrastructure, payload.region, payload.siteClass).at(-1)!.costCents;
}

test('construction kit thresholds and substrate tiers use the authored prices and hardware', () => {
  assert.equal(constructionKitCount(2_500_000), 1);
  assert.equal(constructionKitCount(2_500_001), 2);
  assert.equal(constructionKitCount(14_000_000), 3);
  const spec = { architecture: 'sparse', target: 'inference', memory: 'balanced' } as const;
  assert.equal(fabSubstrateUnits({ spec }, 2), 200);
  assert.equal(fabSubstrateUnits({ spec: { ...spec, precision: 'fp8' } }, 2), 200);
  assert.equal(fabSubstrateUnits({ spec: { ...spec, precision: 'int4' } }, 2), 400);
  assert.equal(fabSubstrateUnits({ spec: { ...spec, experts: 16 } }, 2), 400);
  const successor = { generation: 2, parentDesignId: 'gen1', parentFingerprint: 'fingerprint', improvement: 'memory' as const, lineage: ['memory' as const] };
  assert.equal(fabSubstrateUnits({ spec, successor }, 2), 400);
  assert.equal(fabSubstrateUnits({ spec: { ...spec, precision: 'int4', experts: 16 }, successor }, 2), 400);
});

test('materials in stock discount construction and fabrication, and nothing waits without them', () => {
  // Rule change (alpha.16 supply redesign): materials are never required. Stock in the right
  // region is used for a discount; without it builds and batches go ahead at the full price.
  const save = deserializePortableSave(readFileSync(join(directory, 'expansion15-alpha143-act-iv-fab-queued.json'), 'utf8'));
  assert.ok(save.ok, save.ok ? undefined : save.error);
  const lab = new NaturalBusinessCampaign(save.state, 'material-consumers');
  const owner = lab.state.playerCompanyId;
  const stock = (region: WorldRegionId, kind: CommodityId) => companyMaterialStock(lab.state, owner, region, kind);
  const supply = () => lab.state.slices.industry.supply!;
  const legacyOrder = save.state.queuedCommands.find(command => command.payload.kind === 'order_fab_batch');
  assert.ok(legacyOrder?.payload.kind === 'order_fab_batch');
  const { fabId, designId } = legacyOrder.payload;
  const oldBatchId = 'chip-batch-' + legacyOrder.id;
  assert.equal(supplyActiveSinceWeek(lab.state, owner), null);
  lab.founder('commercial');
  lab.discover('SUP1');
  lab.discover('FRT1');
  assert.ok(supplyActiveSinceWeek(lab.state, owner));
  assert.ok(lab.state.slices.industry.fabBatches[oldBatchId]);
  assert.equal(lab.state.slices.industry.fabBatches[oldBatchId].substrate, undefined);

  // Kits bought in Africa and shipped to Europe are used by a Europe campus.
  const construction = { kind: 'start_facility', region: 'europe', siteClass: 'campus' } as const;
  const proposal = previewCommand(lab.state, construction);
  assert.ok(proposal.accepted, proposal.reason?.message);
  // Rule change (alpha.16 materials with orders): the preview states the price without materials, the materials cost and the net price.
  assert.match(proposal.summary, /Without materials .*; materials \$0; net .*\. Materials not included; 0 of 3 construction kits in stock in Europe/);
  lab.queue(buy('africa', 'kits', 3));
  lab.step();
  const shipmentId = 'shipment-' + lab.queue({ kind: 'dispatch_freight', from: 'africa', to: 'europe', commodity: 'kits', quantity: 3 });
  lab.until(() => supply().shipments[shipmentId]?.arrivedWeek != null, 8, 'construction cargo delivered');
  assert.equal(stock('africa', 'kits'), 0);
  assert.equal(stock('europe', 'kits'), 3);
  assert.match(previewCommand(lab.state, construction).summary, /3 construction kits from company stock in Europe\. The kits take .* off the final stage/);
  const siteId = 'facility-' + lab.queue(construction);
  lab.step();
  const site = () => lab.state.slices.compute.facilities[siteId];
  // The kits are granted in the week the site starts, before any progress, and discount its final stage.
  const discounted = site().stages.at(-1)!.costCents, fullFinalCents = fullFinalStageCents(construction);
  assert.deepEqual(site().materials, { region: 'europe', kits: 3, grantedWeek: lab.week, purchase: null });
  assert.equal(stock('europe', 'kits'), 0);
  assert.equal(site().stages[0].elapsedWeeks, 1);
  assert.equal(discounted, fullFinalCents - materialDiscountCents('kits', 3, fullFinalCents));
  assert.ok(discounted < fullFinalCents);
  assert.equal(getWaitingFacilityMaterialClaim(lab.state), undefined);
  // A site saved while it waited for kits it cannot get no longer waits: the claim lapses and work goes on.
  const legacy = structuredClone(lab.state), waiting = legacy.slices.compute.facilities[siteId];
  waiting.materials!.grantedWeek = null;
  Object.assign(waiting.stages[0], { elapsedWeeks: 0, completedStaff: 0 });
  waiting.stages.at(-1)!.costCents = fullFinalCents;
  assert.deepEqual(validateState(legacy), []);
  assert.deepEqual(getWaitingFacilityMaterialClaim(legacy), { siteId, siteName: waiting.name, region: 'europe', kits: 3, stock: 0 });
  assert.equal(facilityMaterialRequests(legacy).find(row => row.consumerId === siteId)?.quantity, 3);
  assert.ok(infrastructureRequests(legacy, CONTENT).some(request => request.id === `${siteId}:construction`));
  const afterLapse = new NaturalBusinessCampaign(legacy, 'material-lapse').step().state.slices.compute.facilities[siteId];
  assert.equal(afterLapse.materials, undefined);
  assert.equal(afterLapse.stages[0].elapsedWeeks, 1);
  assert.equal(afterLapse.stages.at(-1)!.costCents, fullFinalCents);

  // A pilot fab line is built at full price without kits, and for less with them.
  const fab = lab.state.slices.industry.fabs[fabId];
  const hostRegion = regionalEnergyTerms(lab.state.slices.compute.facilities[fab.siteId].region).worldRegion;
  const campus = Object.values(lab.state.slices.compute.facilities).find(row => row.companyId === owner && row.status === 'active' && row.siteClass === 'campus');
  assert.ok(campus);
  const pilot = FAB_TYPES.find(type => type.id === 'pilot')!;
  const build = { kind: 'build_fab', type: 'pilot', siteId: campus.id, name: 'Supply proof pilot line' } as const;
  const buildMaterials = getFabBuildMaterials(lab.state, campus.id, pilot)!;
  assert.equal(buildMaterials.quantity, constructionKitCount(pilot.buildCents));
  const kitDiscount = materialDiscountCents('kits', buildMaterials.quantity, pilot.buildCents);
  const bare = previewCommand(lab.state, build);
  assert.ok(bare.accepted, bare.reason?.message);
  assert.equal(bare.upfrontCostCents, pilot.buildCents);
  assert.match(bare.summary, /Materials not included; 0 of \d construction kits in stock/);
  lab.queue(buy(buildMaterials.region, 'kits', buildMaterials.quantity));
  lab.step();
  const stocked = previewCommand(lab.state, build);
  assert.equal(stocked.upfrontCostCents, pilot.buildCents - kitDiscount);
  assert.match(stocked.summary, /construction kits from company stock/);
  const buildId = 'fab-' + lab.queue(build);
  lab.step();
  assert.deepEqual(lab.state.slices.industry.fabs[buildId].materials, { kits: buildMaterials.quantity, consumedWeek: lab.week });
  assert.equal(lab.state.slices.industry.fabs[buildId].buildPaidCents, pilot.buildCents - kitDiscount);
  assert.equal(stock(buildMaterials.region, 'kits'), 0);

  // A batch needs no substrate; substrate in the host region lowers each rack's price.
  const order = { kind: 'order_fab_batch', fabId, designId, racks: 1, location: 'colocation' } as const;
  const design = lab.state.slices.compute.chipDesigns[designId];
  assert.equal(fabSubstrateUnits(design, 1), 100);
  const otherRegion = hostRegion === 'north-america' ? 'middle-east' : 'north-america';
  lab.queue(buy(otherRegion, 'substrate', 100));
  lab.step();
  assert.equal(stock(otherRegion, 'substrate'), 100);
  const bareQuote = getFabOrderQuote(lab.state, order);
  assert.deepEqual(bareQuote.materials, { region: hostRegion, kind: 'substrate', quantity: 100, stock: 0 });
  assert.ok(bareQuote.accepted, bareQuote.reason?.message);
  assert.equal(bareQuote.terms!.paidCents, bareQuote.withoutStockCents);
  assert.ok(bareQuote.withStockCents! < bareQuote.withoutStockCents!);
  assert.equal(previewCommand(lab.state, order).upfrontCostCents, bareQuote.withoutStockCents);
  lab.queue(buy(hostRegion, 'substrate', 100));
  lab.step();
  const finalQuote = previewCommand(lab.state, order);
  assert.equal(finalQuote.upfrontCostCents, bareQuote.withStockCents);
  const batchId = 'chip-batch-' + lab.queue(order);
  lab.step();
  assert.deepEqual(lab.state.slices.industry.fabBatches[batchId].substrate, { region: hostRegion, units: 100 });
  assert.equal(lab.state.slices.industry.fabBatches[batchId].paidCents, finalQuote.upfrontCostCents);
  assert.equal(stock(hostRegion, 'substrate'), 0);
  assert.equal(stock(otherRegion, 'substrate'), 100);
  // Without stock the next batch is admitted at the full price and records no substrate.
  const nextId = 'chip-batch-' + lab.queue(order);
  lab.step();
  assert.equal(lab.state.slices.industry.fabBatches[nextId].substrate, undefined);
  assert.equal(lab.state.slices.industry.fabBatches[nextId].paidCents, bareQuote.withoutStockCents);
  lab.step(2);
  for (const [ref, quantity] of [[siteId, 3], [buildId, buildMaterials.quantity], [batchId, 100]]) {
    const consumes = supply().events.filter(event => event.kind === 'consume' && event.ref === ref);
    assert.equal(consumes.length, 1);
    assert.equal(consumes[0].quantity, quantity);
  }
  const restored = deserializeState(serializeState(lab.state, CONTENT, { compress: true }));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state, lab.state);

  const forged = structuredClone(lab.state);
  forged.slices.compute.facilities[siteId].materials!.grantedWeek = null;
  assert.match(validateState(forged)[0]?.message ?? '', /kits|materials/i);
  const wrongHost = structuredClone(lab.state);
  wrongHost.slices.industry.fabBatches[batchId].substrate!.region = otherRegion;
  assert.match(validateState(wrongHost)[0]?.message ?? '', /substrate/i);
  const unsupportedConsumption = structuredClone(lab.state);
  unsupportedConsumption.slices.industry.fabBatches[batchId].substrate!.units += 100;
  assert.match(validateState(unsupportedConsumption)[0]?.message ?? '', /warehouse consumption/i);
});

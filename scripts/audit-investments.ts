import { pathToFileURL } from 'node:url';
/** Compare investments from one earned save per origin.
 * node --import tsx scripts/audit-investments.ts garage [path ...]
 * The common investment is sunk. Output cash differences are in cents. */
import assert from 'node:assert/strict';
import { NaturalBusinessCampaign } from '../tests/fixtures/wave5-business';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { CampaignOrigin } from '../src/contracts/wave4-campaign';
import { createInitialState } from '../src/core/engine';
import { serializeState, deserializeState } from '../src/core/snapshot';

const paths = ['keep', 'price24', 'premium24', 'premium30', 'api', 'licenses', 'hosted', 'expanded', 'expanded-hosted'];

export function prepare(lab: NaturalBusinessCampaign) {
  lab.incidentResponse = 'compensate';
  const packetId = CONTENT.starterData.id;
  lab.queue({ kind: 'prepare_data', packetId });
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  lab.until(s => s.slices.data.packets[packetId].prepared, 5);
  const basic = lab.train({ baseModelId: CONTENT.seedModel.id, packetId });
  lab.evaluate(basic, 'basic-conversation-1');
  lab.queue({ kind: 'deploy_product', modelId: basic, priceCents: 1800, allowance: 100 });
  lab.queue({ kind: 'allocate_compute', serving: 4 * U, development: 0, research: 0 });
  lab.until(() => lab.offers().some(p => p.status === 'active'), 8);
  const productId = lab.offers()[0].id;
  lab.autoCapacity = true;
  lab.funded(10_000_000, 110);
  for (const role of ['ml', 'research', 'data', 'commercial'] as const) lab.hire(role);
  lab.budgets(0, 4);
  for (const id of ['R1', 'R2', 'R5', 'R1A', 'R5A', 'R3', 'R6', 'R9', 'R10']) lab.discover(id);
  lab.hire('infrastructure');
  lab.discover('R12');
  lab.budgets(8, 0, 4);
  const coding = lab.prepare('specialist-coding-1', 9500);
  function tune(baseModelId: string, packetId: string) {
    const tuned = lab.train({ recipeId: 'behavior-reliability', baseModelId, packetId });
    const calibrated = lab.train({ recipeId: 'calibration-curriculum', baseModelId: tuned, packetId });
    lab.evaluate(calibrated);
    return calibrated;
  }
  const api = tune(lab.train({ recipeId: 'coding-tools-adaptation', baseModelId: CONTENT.seedModel.id,
    packetId: coding, profile: 'ambitious' }), coding);
  const calibrated = lab.train({ recipeId: 'calibration-curriculum', baseModelId: basic, packetId });
  lab.evaluate(calibrated);
  lab.queue({ kind: 'upgrade_product', productId, modelId: calibrated });
  lab.step();
  lab.until(() => lab.offers()[0].status === 'active', 12);
  const documents = lab.prepare('specialist-documents-1', 9500), broad = lab.prepare('broad-corpus-1', 9500);
  lab.budgets(8, 0, 24);
  const foundation = lab.train({ recipeId: 'medium-foundation', baseModelId: CONTENT.seedModel.id,
    packetId: broad, packetIds: [broad, coding, documents] });
  lab.workshopMemoryMU = 16;
  const medium = tune(foundation, documents);
  lab.budgets(0, 0);
  return { snapshot: serializeState(lab.state), api, medium, documents, productId };
}

export function invest(lab: NaturalBusinessCampaign, path: string, { api, medium, documents, productId }: ReturnType<typeof prepare>) {
  if (path === 'api') {
    lab.queue({ kind: 'deploy_product', productKind: 'developer-api', modelId: api, priceCents: 6000, allowance: 600,
      features: { memory: false, extendedContext: true, deepReasoning: true } });
  } else if (path.startsWith('premium') || path === 'price24') {
    if (path.startsWith('premium')) {
      lab.queue({ kind: 'upgrade_product', productId, modelId: medium });
      lab.step();
      lab.until(() => lab.offers()[0].status === 'active', 12);
    }
    lab.queue({ kind: 'set_product_terms', productId, priceCents: path === 'premium30' ? 3000 : 2400, allowance: 200 });
  } else if (path !== 'keep') {
    const hosted = path.endsWith('hosted'), expanded = path.startsWith('expanded');
    if (hosted) {
      lab.privateServingCU = expanded ? 5 : 2;
      lab.privateMemoryMU = 10;
      lab.step(3);
    }
    const buyers = ['vector-studio', 'aster-services'];
    for (const customerId of buyers) {
      const privateHosting = hosted && customerId === 'aster-services';
      lab.queue({ kind: 'sign_business_contract', customerId, contractKind: privateHosting ? 'private-hosted' : 'customer-hosted',
        modelId: customerId === 'vector-studio' && !expanded ? api : medium, ...(privateHosting ? { packetId: documents } : {}),
        ...(expanded ? { expanded: true } : {}) });
    }
    lab.step();
    for (const customerId of buyers) lab.queue({ kind: 'set_business_renewal', contractId: 'business:' + customerId, renew: true });
  }
}
function compare(origin: CampaignOrigin, path: string, opening: ReturnType<typeof prepare>) {
  const { snapshot } = opening;
  const loaded = deserializeState(snapshot);
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  const lab = new NaturalBusinessCampaign(loaded.state, 'compare');
  lab.autoCapacity = true;
  lab.incidentResponse = 'compensate';
  const initialCash = lab.cash, start = lab.week;
  invest(lab, path, opening);
  for (const elapsed of [12, 52, 104]) {
    lab.step(start + elapsed - lab.week);
    const counts: Record<string, number> = {};
    for (const c of lab.state.slices.markets.cohorts) if (c.companyId === lab.state.playerCompanyId) {
      const segment = c.segmentId ?? 'regular';
      counts[segment] = (counts[segment] ?? 0) + c.count;
    }
    const contracts = Object.values(lab.state.slices.products.commercialContracts).filter(c => c.companyId === lab.state.playerCompanyId)
      .map(c => ({ id: c.customerId, weekly: c.weeklyPriceCents, status: c.status, billed: c.lifetimeBilledCents, credits: c.lifetimeCreditsCents }));
    console.log(JSON.stringify({ origin, path, start, elapsed, initialCash, cashChange: lab.cash - initialCash, counts,
      cloudCU: lab.fleet.cloudCU / U, contracts }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = process.argv[2] as CampaignOrigin;
  assert.ok(['garage', 'university', 'consultancy'].includes(origin));
  const choices = process.argv.length > 3 ? process.argv.slice(3) : paths;
  assert.ok(choices.every(path => paths.includes(path)));
  const opening = prepare(new NaturalBusinessCampaign(createInitialState(CONTENT, origin, { housekeepingOn: true }), 'audit'));
  for (const path of choices) compare(origin, path, opening);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { previewCommand, withdrawQueuedCommand } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { assertWave2MarketState } from '../src/core/wave2-market-validation';
import { outreachPool, signupsOpen } from '../src/modules/customer-retention';
import { productProfit } from '../src/modules/product-profit';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const rules = { rent: true, release: true, protect: true, reserveCents: 500000, ceilingCU: 16 };
const automatic = (lab: NaturalBusinessCampaign) => lab.state.queuedCommands.find(q => q.id.startsWith('capacity-rule-'));
function opening() {
  const lab = new NaturalBusinessCampaign();
  const packetId = CONTENT.starterData.id;
  lab.queue({ kind: 'prepare_data', packetId });
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  lab.until(state => state.slices.data.packets[packetId].prepared, 5);
  const modelId = lab.train({ baseModelId: CONTENT.seedModel.id, packetId });
  lab.evaluate(modelId, 'basic-conversation-1');
  lab.queue({ kind: 'deploy_product', modelId, priceCents: 1200, allowance: 100 });
  lab.queue({ kind: 'allocate_compute', serving: 4 * U, development: 0, research: 0 });
  lab.until(() => lab.offers().some(p => p.status === 'active'), 8);
  return lab;
}
const initial = opening().state;
const start = () => new NaturalBusinessCampaign(initial, 'operations');

test('capacity changes use the normal queue, survive reload and can be withdrawn without immediate spending', () => {
  const lab = start();
  assert.equal(previewCommand(lab.state, { kind: 'set_operating_rules', rules: { ...rules, ceilingCU: 0 } }).accepted, false);
  lab.queue({ kind: 'set_operating_rules', rules });
  lab.until(() => !!automatic(lab), 12);
  const queued = automatic(lab)!;
  assert.equal(queued.payload.kind, 'apply_studio_plan');
  assert.equal(lab.state.slices.products.operatingRules?.quiet, 0);
  const copy = deserializeState(serializeState(lab.state));
  assert.ok(copy.ok, copy.ok ? '' : copy.error);
  assert.deepEqual(copy.state.queuedCommands, lab.state.queuedCommands);
  const removed = withdrawQueuedCommand(copy.state, queued.id);
  assert.ok(removed.accepted, removed.reason?.message);
  const branch = new NaturalBusinessCampaign(removed.state, 'override');
  assert.equal(automatic(branch), undefined);
  assert.equal(branch.cash, lab.cash);
  branch.queue({ kind: 'set_operating_rules', rules: null });
  branch.step(3);
  assert.equal(branch.fleet.cloudCU, 4 * U);
  assert.equal(branch.state.slices.products.operatingRules, undefined);
  lab.step();
  assert.ok(lab.fleet.cloudCU < 4 * U);
  lab.until(() => lab.fleet.cloudCU > 4 * U, 40);
  assert.ok(lab.fleet.cloudCU <= rules.ceilingCU * U);
});

test('a cash reserve or a rental ceiling blocks expansion without blocking manual allocations', () => {
  for (const limits of [{ reserveCents: 1000000000 }, { ceilingCU: 4 }]) {
    const lab = start();
    lab.queue({ kind: 'allocate_compute', serving: U, development: 2 * U, research: U });
    lab.queue({ kind: 'set_operating_rules', rules: { ...rules, ...limits, release: false } });
    lab.step(15);
    assert.equal(lab.fleet.cloudCU, 4 * U);
    assert.equal(lab.fleet.allocation.development, 2 * U);
    assert.equal(lab.fleet.allocation.research, U);
    assert.equal(automatic(lab), undefined);
    assert.match(lab.state.slices.products.operatingRules!.note, /reserve|ceiling/);
  }
});

test('service protection suspends and recovers trial intake without overwriting the signup cap', () => {
  const lab = start();
  lab.step(8);
  const productId = lab.offers()[0].id;
  lab.queue({ kind: 'set_offer_access', productId, trialLimit: 5, starter: null });
  lab.queue({ kind: 'set_operating_rules', rules: { ...rules, rent: false, release: false } });
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  lab.step();
  assert.equal(signupsOpen(lab.state, lab.offers()[0]), false);
  assert.equal(lab.offers()[0].trialLimit, 5);
  assert.equal(previewCommand(lab.state, {kind:'win_back', productId}).accepted, false);
  lab.queue({ kind: 'allocate_compute', serving: 4 * U, research: 0, development: 0 });
  lab.step();
  assert.equal(signupsOpen(lab.state, lab.offers()[0]), true);
  assert.equal(lab.offers()[0].trialLimit, 5);
});

test('outreach uses real exits, one paid campaign, capped trials and a four-week cooldown', () => {
  const lab = start(), productId = lab.offers()[0].id;
  const command = { kind: 'win_back', productId } as const;
  assert.equal(previewCommand(lab.state, command).accepted, false);
  lab.until(() => outreachPool(lab.state, productId) > 0, 18);
  const before = outreachPool(lab.state, productId);
  assert.equal(before, lab.state.slices.markets.movements![productId].lost);
  lab.queue({ kind: 'set_offer_access', productId, trialLimit: 4, starter: null });
  lab.queue(command);
  assert.equal(previewCommand(lab.state, command).accepted, false);
  lab.step();
  const { markets } = lab.state.slices, trials = markets.trials.filter(t => t.productId === productId && t.createdWeek === lab.week);
  const count = trials.filter(t => t.winBack).reduce((n,t) => n + t.count, 0);
  assert.ok(count > 0 && count <= Math.ceil(before / 2));
  assert.equal(count, markets.audience![productId].returned);
  assert.ok(trials.reduce((n,t) => n+t.count, 0) <= 4);
  const bill = productProfit(lab.state, lab.offers()[0])!;
  assert.equal(bill.outreach, 7500);
  assert.equal(bill.contribution, bill.gross - bill.credits - bill.serving - bill.staff - 7500);
  assert.ok(markets.cohorts.some(c => c.productId === productId && c.tenure));
  assert.equal(previewCommand(lab.state, command).accepted, false);
  const copy = deserializeState(serializeState(lab.state));
  assert.ok(copy.ok, copy.ok ? '' : copy.error);
  const invalid = structuredClone(lab.state);
  invalid.slices.markets.audience![productId].departures.casual = 1000000;
  assert.throws(() => assertWave2MarketState(invalid, CONTENT));
  lab.step();
  assert.equal(productProfit(lab.state, lab.offers()[0])!.outreach, 0);
  assert.equal(lab.state.slices.markets.trials.some(t => t.winBack), false);
});

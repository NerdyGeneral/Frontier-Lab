import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import type { CampaignOrigin } from '../src/contracts/wave4-campaign';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, submitCommand, validateState, withdrawQueuedCommand } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { selectStudioResults } from '../src/core/studio-results';
import { forecastPaths, servingComparisonChange } from '../src/modules/offer-comparison';
import { forecastTotals, withOfferReview } from '../src/modules/offer-results';
import { switchRate } from '../src/modules/consumer-pricing';
import { planInvitation } from '../src/modules/offer-access';

function queue(s: GameState, payload: CommandPayload, id?: string) {
  const r = submitCommand(s, payload, CONTENT, id);
  assert.ok(r.accepted, r.reason?.message);
  return r.state;
}
function tick(s: GameState) {
  const r = advanceWeek(s);
  assert.ok(r.accepted, r.reason?.message);
  for (const command of s.queuedCommands.filter(c => c.companyId === s.playerCompanyId)) {
    const result = r.state.commandReceipts[command.id];
    assert.equal(result?.status, 'accepted', result?.reason?.message);
  }
  return r.state;
}
function reload(s: GameState) {
  const result = deserializeState(serializeState(s));
  assert.ok(result.ok, result.ok ? '' : result.error);
  return result.state;
}
const opening = new Map<CampaignOrigin, GameState>();
function launch(origin: CampaignOrigin = 'garage') {
  const cached = opening.get(origin);
  if (cached) return structuredClone(cached);
  let s = createInitialState(CONTENT, origin, { housekeepingOn: true });
  const packetId = CONTENT.starterData.id;
  s = queue(s, { kind: 'prepare_data', packetId });
  while (!s.slices.data.packets[packetId].prepared && s.week < 8) s = tick(s);
  s = queue(s, { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId, packetIds: [packetId],
    recipeId: CONTENT.firstTraining.id, profile: 'balanced' }, 'opening');
  while (s.slices.models.trainingRuns['training-opening']?.status !== 'complete' && s.week < 20) s = tick(s);
  const modelId = s.slices.models.trainingRuns['training-opening'].outputModelId;
  s = queue(s, { kind: 'evaluate_model', modelId, suiteId: 'basic-conversation-1' });
  while (!Object.values(s.slices.models.reports).some(r => r.modelId === modelId && r.basicChatEligible) && s.week < 25) s = tick(s);
  s = queue(s, { kind: 'allocate_compute', serving: 2 * U, development: 2 * U, research: 0 });
  s = queue(s, { kind: 'deploy_product', modelId, priceCents: 1200, allowance: 100 });
  while (s.slices.markets.payingConsumers < 40 && s.week < 30) s = tick(s);
  assert.ok(s.slices.markets.payingConsumers >= 40);
  opening.set(origin, s);
  return structuredClone(s);
}
function offer(s: GameState) {
  return Object.values(s.slices.products.offers).find(p => p.companyId === s.playerCompanyId)!;
}

for (const origin of ['garage', 'university', 'consultancy'] as const) {
  test(origin + ' can support the reference price and subscribers can refuse an extreme price before billing', () => {
    const start = launch(origin), productId = offer(start).id;
    const shock = tick(queue(start, { kind: 'set_product_terms', productId, priceCents: 10000, allowance: 100 }));
    assert.equal(shock.slices.products.lastUsage[productId].billedCents, 0);
    assert.equal(shock.slices.markets.movements![productId].priceExits, start.slices.markets.payingConsumers);
    assert.equal(shock.slices.markets.payingConsumers, 0);
    assert.equal(shock.slices.markets.lastTrialCount, 0);
    assert.equal(tick(reload(shock)).slices.markets.payingConsumers, 0);
    let normal = start;
    for (let i = 0; i < 16; i++) normal = tick(normal);
    assert.ok(normal.slices.company.companies[start.playerCompanyId].cashCents > 0);
    assert.ok(normal.slices.markets.payingConsumers > start.slices.markets.payingConsumers);
    assert.deepEqual(reload(normal), normal);
  });
}

test('affordable Starter absorbs part of a price shock before charging, and the revenue bridge reconciles', () => {
  let s = launch(), productId = offer(s).id;
  s = tick(queue(s, { kind: 'set_offer_access', productId, trialLimit: 0, starter: { weeklyPriceCents: 400, allowance: 20 } }));
  const before = s.slices.products.lastUsage[productId].billedCents;
  const next = tick(queue(s, { kind: 'set_product_terms', productId, priceCents: 10000, allowance: 100 }));
  const m = next.slices.markets.movements![productId];
  assert.ok(m.priceDowngrades > 0 && m.priceExits > 0);
  assert.equal(m.bridge!.previous, before);
  assert.equal(m.bridge!.price, 0);
  const plans = next.slices.products.lastUsage[productId].plans!;
  assert.equal(plans.pro.accounts, 0);
  assert.equal(plans.starter.billedCents, 400 * plans.starter.accounts);
  assert.equal(Object.values(m.bridge!).reduce((n, value) => n + value, 0), m.net);
  const old = { weeklyPriceCents: 575, allowance: 30 }, pro = { weeklyPriceCents: 1200, allowance: 50 };
  const rate = switchRate(old, pro, true, true);
  assert.ok(rate > 0 && rate < 10000);
  assert.ok(Math.abs(switchRate({ ...old, weeklyPriceCents: 576 }, pro, true, true) - rate) < 100);
});

test('research stoppage, a saved forecast and a completed Results review agree across a reload', async () => {
  let s = tick(queue(launch(), { kind: 'allocate_compute', serving: 2 * U, development: U, research: U }));
  s = tick(queue(s, { kind: 'start_research', researchId: 'R1' }));
  const offerId = offer(s).id, change = servingComparisonChange(s, false)!;
  const comparison = await forecastPaths(s, { offerId, change, weeks: 4 });
  const project = comparison.current.projects[0];
  assert.ok(project.finish);
  assert.equal(project.available, project.finish + 1);
  assert.equal(comparison.alternative.projects[0].blocked, true);
  assert.equal(comparison.alternative.researchWork, 0);
  const result = submitCommand(s, change, CONTENT);
  assert.ok(result.accepted && result.commandId);
  const projected = forecastTotals(comparison.alternative);
  const tracked = withOfferReview(result.state, result.commandId, { offerId, projected, weeks: 4 });
  const withdrawn = withdrawQueuedCommand(tracked, result.commandId);
  assert.ok(withdrawn.accepted);
  assert.equal(tick(withdrawn.state).slices.markets.reviews, undefined);
  let live = reload(tick(tracked));
  assert.ok(!selectStudioResults(live).some(r => r.title.includes('Forecast review')));
  for (let i = 0; i < 3; i++) live = tick(live);
  assert.deepEqual(live.slices.markets.reviews![0].actual, projected);
  assert.ok(selectStudioResults(reload(live)).some(r => r.title.includes('Forecast review') && r.summary.includes('matched forecast')));
  const tampered = structuredClone(live);
  tampered.slices.markets.reviews![0].through++;
  assert.ok(validateState(tampered).length);
});

test('scheduled Pro invitations follow manual invitations every four weeks, survive reload and stop on closure', () => {
  let s = launch();
  const productId = offer(s).id;
  const access = { kind: 'set_offer_access', productId, trialLimit: null, starter: { weeklyPriceCents: 400, allowance: 15 } } as const;
  assert.equal(submitCommand(s, { ...access, starter: null, autoInvite: true }).accepted, false);
  s = tick(queue(s, access));
  for (let i = 0; i < 5; i++) s = tick(s);
  let manual = s;
  let upgrades = 0;
  const start = s.week + 1;
  for (let i = 0; i < 9; i++) {
    if (i === 0) s = queue(s, { ...access, autoInvite: true });
    if (i === 2) {
      s = queue(s, { ...access, trialLimit: 12 });
      manual = queue(manual, { ...access, trialLimit: 12 });
    }
    if (i % 4 === 0) manual = queue(manual, { ...access, trialLimit: i >= 2 ? 12 : null, invite: 'pro' });
    manual = tick(manual);
    s = tick(i === 3 ? reload(s) : s);
    assert.equal(offer(s).proInviteStart, start);
    assert.deepEqual(s.slices.markets.movements, manual.slices.markets.movements);
    assert.deepEqual(s.slices.markets.cohorts, manual.slices.markets.cohorts);
    upgrades += s.slices.markets.movements![productId].upgraded;
  }
  assert.ok(upgrades > 0);
  assert.equal(offer(tick(queue(s, { ...access, trialLimit: 12, autoInvite: false }))).proInviteStart, undefined);
  assert.equal(offer(tick(queue(s, { ...access, starter: null }))).proInviteStart, undefined);
  offer(s).proInviteStart = s.week + 1;
  assert.ok(validateState(s).length);
});

test('automatic Pro invitations skip shortages and paused offers, and respect a manual choice', () => {
  const p = { ...offer(launch()), proInviteStart: 12, starter: { weeklyPriceCents: 500, allowance: 20 } };
  assert.equal(planInvitation(p, 16, 9500), 'pro');
  assert.equal(planInvitation(p, 16, 9499), undefined);
  assert.equal(planInvitation(p, 17, 10000), undefined);
  assert.equal(planInvitation({ ...p, status: 'paused' }, 16, 10000), undefined);
  assert.equal(planInvitation({ ...p, planInvitation: { week: 16, target: 'starter' } }, 16, 10000), 'starter');
});

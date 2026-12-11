import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { canonicalStateHash, deserializeState, getGameView, previewCommand } from '../src/core/index';
import { getProductView } from '../src/modules/products';
import { getStudioSection } from '../src/core/studio-navigation';
import { OfferSettingsPart, OffersScreen } from '../src/ui/offers-screen';
import { getProductGrowthInsights } from '../src/ui/product-growth-insights';
import { NaturalBusinessCampaign, openNaturalBusiness } from './fixtures/wave5-business';

const noAction = () => assert.fail('Inspecting customer growth must not queue a command.');
let saved: GameState | undefined, opening: GameState | undefined;
const scenarios = new Map<string, { state: GameState; productId: string }>();
function published() {
  if (!saved) {
    const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-appliance-published.json', import.meta.url), 'utf8'));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); saved = loaded.state;
  }
  return structuredClone(saved);
}
function paidScenario(cu: number, priceCents: number, weeks: number) {
  const key = cu + ':' + priceCents + ':' + weeks, cached = scenarios.get(key); if (cached) return structuredClone(cached);
  opening ??= openNaturalBusiness().state;
  const run = new NaturalBusinessCampaign(structuredClone(opening), 'caps-audit-' + cu + '-' + priceCents);
  const productId = run.offers().find(product => product.kind === 'basic-chat')!.id;
  if (cu > 2) { run.queue({ kind: 'set_cloud_capacity', cu: cu * U }); run.step(); }
  run.queue({ kind: 'allocate_compute', serving: cu * U, development: 0, research: 0 });
  run.queue({ kind: 'set_product_terms', productId, priceCents, allowance: 500 }); run.step();
  run.step(weeks);
  const result = { state: run.state, productId }; scenarios.set(key, structuredClone(result)); return result;
}
function render(game: GameState, api = false) {
  return renderToStaticMarkup(<OffersScreen game={game} view={getGameView(game)} canAct={false} onQueue={noAction} paused section={getStudioSection('offers')}
    requestedPanel={api ? 'developer-api' : 'product'} intent={null} requestId={0} onOpenPanel={noAction} />);
}
function renderPlans(game: GameState, offerId: string) {
  return renderToStaticMarkup(<OfferSettingsPart tab="plans" game={game} view={getGameView(game)} canAct={false} onQueue={noAction} offerId={offerId} onOpenPanel={noAction} />);
}

test('validated paid service exceeds 50 subscribers, 500 total exchanges and $100 total weekly revenue', () => {
  const game = published(), before = canonicalStateHash(game);
  const product = Object.values(game.slices.products.offers).find(item => item.companyId === game.playerCompanyId && item.kind === 'basic-chat')!;
  const current = getProductView(game, product.id, CONTENT), insight = getProductGrowthInsights(game, current);
  assert.ok(current.accounts > 50); assert.ok(current.usage!.exchanges > 500); assert.ok(current.usage!.billedCents > 10000);
  assert.equal(insight.nextWeekSubscribers, current.accounts);
  assert.equal(insight.lastPaidAccounts, current.usage!.paidAccounts);
  const html = render(game);
  assert.match(html, /Subscribed accounts next week/);
  assert.match(html, new RegExp('Serving next week: [^<]* MU memory; largest compatible pool'));
  assert.doesNotMatch(html, /Subscriber totals can grow beyond 50/);
  assert.equal(canonicalStateHash(game), before, 'Read-only diagnostics and rendering do not change paid records.');
});

test('Chat and API labels and quotes explain their own billing units while unchanged term limits remain enforced', () => {
  const game = published();
  for (const api of [false, true]) {
    const product = Object.values(game.slices.products.offers).find(item => item.companyId === game.playerCompanyId && item.kind === (api ? 'developer-api' : 'basic-chat'))!;
    const html = renderPlans(game, product.id), maxPrice = api ? 1000 : 100, maxAllowance = api ? 5000 : 500;
    const price = html.match(new RegExp('<input[^>]*id="' + product.id + '-price"[^>]*>'))?.[0]; assert.ok(price);
    const allowance = html.match(new RegExp('<input[^>]*id="' + product.id + '-allowance"[^>]*>'))?.[0]; assert.ok(allowance);
    assert.match(price, new RegExp('max="' + maxPrice + '"')); assert.match(price, /disabled=""/);
    assert.match(allowance, new RegExp('max="' + maxAllowance + '"')); assert.match(allowance, /disabled=""/);
    assert.match(html, api ? /Request limit \/ account \/ week/ : /Exchanges \/ account \/ week/);
    const payload = { kind: 'set_product_terms' as const, productId: product.id, priceCents: maxPrice * 100, allowance: maxAllowance };
    const quote = previewCommand(game, payload); assert.equal(quote.accepted, true, quote.reason?.message);
    assert.equal(previewCommand(game, { ...payload, priceCents: payload.priceCents + 1 }).accepted, false);
    assert.equal(previewCommand(game, { ...payload, allowance: maxAllowance + 1 }).accepted, false);
    if (api) { assert.match(quote.summary, /executed input, output and internal tokens/); assert.doesNotMatch(quote.summary, /subscription revenue/); }
    else { assert.match(quote.summary, /subscription price.*per account per week/); assert.doesNotMatch(quote.summary, /API|600 standard requests/); assert.match(html, /Total revenue grows with paying accounts/); }
  }
});

test('a real memory-limited company gets connected-pool evidence even with fully served paid customers', () => {
  const { state, productId } = paidScenario(2, 1200, 20), before = canonicalStateHash(state);
  const current = getProductView(state, productId, CONTENT), insight = getProductGrowthInsights(state, current);
  assert.ok(current.accounts > 50);
  assert.equal(insight.fulfillmentBps, 10000);
  assert.equal(insight.servingAllocationCU, 2 * U);
  assert.equal(insight.memoryNeededMU, 4 * U); assert.equal(insight.largestPoolMemoryMU, 4 * U);
  assert.match(insight.constraint!, /fills the largest compatible memory pool/);
  assert.equal(insight.priceNotice, null);
  assert.ok(render(state).includes(insight.constraint!));
  assert.equal(canonicalStateHash(state), before);
});

test('the $100 price plateau is shown as a price benchmark fact, without inventing a capacity cap', t => {
  const expensive = paidScenario(4, 10000, 40), lowerPrice = paidScenario(4, 1200, 40);
  const current = getProductView(expensive.state, expensive.productId, CONTENT), affordable = getProductView(lowerPrice.state, lowerPrice.productId, CONTENT);
  const before = canonicalStateHash(expensive.state), insight = getProductGrowthInsights(expensive.state, current);
  assert.equal(current.contract.allowance, 500); assert.equal(affordable.contract.allowance, 500);
  assert.ok(current.accounts < 60); assert.ok(affordable.accounts > 200);
  assert.equal(insight.fulfillmentBps, 10000); assert.ok(insight.newTrials > 0);
  assert.ok(insight.requestedWorkCUw < insight.servingAllocationCU / 2);
  assert.ok(insight.memoryNeededMU < insight.largestPoolMemoryMU / 2);
  assert.equal(insight.constraint, null); assert.equal(insight.priceAboveEveryConsumerBenchmark, true);
  assert.match(insight.priceNotice!, /\$100.*\$8–\$30/);
  assert.match(render(expensive.state), /data-product-growth="price"/);
  assert.equal(canonicalStateHash(expensive.state), before);
  t.diagnostic(JSON.stringify({ afterWeeks: 40, servingCU: 4, allowancePerAccount: 500, expensive: { price: 100, customers: current.accounts, trials: current.trialAccounts, workCUw: current.forecastWork / U, memoryMU: current.memory / U }, lowerPrice: { price: 12, customers: affordable.accounts, trials: affordable.trialAccounts } }));
});

test('a serving-grant explanation requires a current matching usage receipt', () => {
  const base = paidScenario(4, 10000, 40), run = new NaturalBusinessCampaign(base.state, 'caps-stale-receipt');
  run.queue({ kind: 'allocate_compute', serving: 0, development: 0, research: 0 }); run.step();
  const current = getProductView(run.state, base.productId, CONTENT), before = canonicalStateHash(run.state);
  assert.match(getProductGrowthInsights(run.state, current).constraint!, /Week .* serving constraint:/);
  // A historical or missing view receipt cannot authenticate the current-week
  // label. No paid source state is changed for this presentation boundary.
  const historical = { ...current, usage: { ...current.usage!, week: run.state.week - 1 } };
  assert.doesNotMatch(getProductGrowthInsights(run.state, historical).constraint ?? '', /Week .* serving constraint:/);
  const missingReceipt = { ...current }; Reflect.deleteProperty(missingReceipt, 'usage');
  assert.equal(getProductGrowthInsights(run.state, missingReceipt).lastPaidAccounts, null);
  assert.equal(canonicalStateHash(run.state), before);
});

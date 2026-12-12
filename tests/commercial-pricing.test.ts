import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { SEGMENT_BY_ID } from '../src/content/wave2-market';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { apiQuote, commercialPressure } from '../src/modules/commercial-pricing';
import { getProductView } from '../src/modules/products';
import { forecastPaths } from '../src/modules/offer-comparison';
import { conversionFactors, shortlistWeight } from '../src/modules/markets';
import { cancellationShares, noCancellations } from '../src/modules/offer-results';

const loaded = deserializeState(readFileSync(join(process.cwd(), 'tests', 'fixtures', 'wave27-appliance-published.json'), 'utf8'));
assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
const initial = loaded.state;
function find(kind: 'developer-api' | 'business-docs') {
  return Object.values(initial.slices.products.offers).find(p => p.companyId === initial.playerCompanyId && p.kind === kind)!;
}
function advance(s: GameState) {
  const r = advanceWeek(s, CONTENT, undefined, { recover: false });
  assert.ok(r.accepted, r.reason?.message);
  return r.state;
}
function change(id: string, priceCents: number, allowance: number) {
  const result = submitCommand(initial, { kind: 'set_product_terms', productId: id, priceCents, allowance });
  assert.ok(result.accepted, result.reason?.message);
  return advance(result.state);
}

for (const [kind, allowance] of [['developer-api', 600], ['developer-api', 25], ['business-docs', 3000]] as const) {
  test(kind + ' ' + allowance + ' rejects the $1,000 exploit before serving, billing or converting trials', () => {
    const p = find(kind);
    const segment = SEGMENT_BY_ID[kind === 'developer-api' ? 'developers' : 'business'];
    const before = initial.slices.markets.cohorts.filter(c => c.productId === p.id).reduce((n, c) => n + c.count, 0);
    assert.ok(before > 0);
    const next = change(p.id, 100000, allowance);
    const { markets, products } = next.slices;
    const usage = products.lastUsage[p.id], movement = markets.movements![p.id];
    assert.equal(usage.paidAccounts, 0);
    assert.equal(usage.paidRequestedWork, 0);
    assert.equal(usage.billedCents, 0);
    assert.equal(movement.priceExits, before);
    assert.equal(movement.lost, before);
    assert.equal(movement.gained, 0);
    assert.equal(markets.trials.filter(t => t.productId === p.id && t.createdWeek === next.week).length, 0);
    assert.equal(conversionFactors(next, markets, products.offers[p.id], segment, CONTENT).rateBps, 0);
    assert.equal(shortlistWeight(next, markets, products.offers[p.id], segment, CONTENT), 0);
    assert.deepEqual(validateState(next), []);
    const save = deserializeState(serializeState(next));
    assert.ok(save.ok, save.ok ? '' : save.error);
    const again = advance(save.state);
    assert.equal(again.slices.markets.movements![p.id].priceExits, 0);
    assert.equal(again.slices.products.lastUsage[p.id].billedCents, 0);
    assert.equal(again.slices.markets.cohorts.some(c => c.productId === p.id), false);
  });
}

test('normal bills use the invoice token rates and paid work, with no forced exits', () => {
  const api = find('developer-api'), docs = find('business-docs');
  const view = getProductView(initial, api.id, CONTENT);
  assert.equal(apiQuote(6001, view.meter, 599), 14977);
  assert.equal(apiQuote(6000, view.meter, 600), 15000);
  const pressure = (price: number) => commercialPressure(price, SEGMENT_BY_ID.developers, view);
  assert.equal(pressure(6001), 0);
  assert.ok(pressure(9000) > 0 && pressure(9000) < pressure(12000) && pressure(12000) < 10000);
  const s = advance(initial);
  assert.equal(s.slices.products.lastUsage[api.id].billedCents, 2710844);
  assert.equal(s.slices.products.lastUsage[docs.id].billedCents, 660000);
  assert.equal(s.slices.markets.movements![api.id].priceExits, 0);
  assert.equal(s.slices.markets.movements![docs.id].priceExits, 0);
});

test('moderate API changes leave some accounts and charge the new rate only once accepted', () => {
  const p = find('developer-api');
  const next = change(p.id, 9000, 600);
  const movement = next.slices.markets.movements![p.id], usage = next.slices.products.lastUsage[p.id];
  assert.ok(movement.priceExits > 0 && usage.paidAccounts > 0);
  assert.equal(usage.paidAccounts + movement.priceExits, 181);
  assert.equal(usage.billedCents, usage.paidAccounts * 22500);
  assert.equal(advance(next).slices.markets.movements![p.id].priceExits, 0);
  assert.ok(movement.reasons);
  assert.equal(Object.values(movement.reasons).reduce((a, b) => a + b, 0) + movement.priceExits, movement.lost);
  const corrupt = structuredClone(next);
  corrupt.slices.markets.movements![p.id].reasons!.price++;
  assert.ok(validateState(corrupt).length);
});

test('estimated cancellation reasons round to the exact number lost', () => {
  const weights = { ...noCancellations(), limits: 2, price: 4, turnover: 1 };
  assert.deepEqual(cancellationShares(weights, 5), { ...noCancellations(), limits: 1, price: 3, turnover: 1 });
});

test('eight-week forecasts reproduce normal receipts and the price ceiling for existing labs', async () => {
  for (const [kind, allowance, originalBill, exits] of [
    ['developer-api', 600, 20_997_806, 181], ['business-docs', 3000, 5_250_000, 22],
  ] as const) {
    const offerId = find(kind).id;
    const { current, alternative } = await forecastPaths(initial, { offerId, weeks: 8,
      change: { kind: 'set_product_terms', productId: offerId, priceCents: 100000, allowance } });
    let played = initial, billed = 0;
    for (let i = 0; i < 8; i++) {
      played = advance(played);
      billed += played.slices.products.lastUsage[offerId].billedCents;
    }
    assert.equal(current.bills, billed);
    assert.equal(billed, originalBill);
    assert.equal(alternative.exitCount, exits);
    assert.equal(alternative.bills, 0);
    assert.equal(alternative.accounts, 0);
    assert.equal(alternative.totalTrials, 0);
  }
  const shocked = change(find('business-docs').id, 100000, 3000);
  const normal = advance(initial);
  for (const id of ['business:vector-studio', 'business:cedar-records']) {
    const before = normal.slices.products.commercialContracts[id];
    const after = shocked.slices.products.commercialContracts[id];
    assert.ok(before.lastUsage?.billedCents);
    assert.equal(after.lastUsage?.billedCents, before.lastUsage.billedCents);
  }
});

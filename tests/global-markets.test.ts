import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { REGIONS, TERRITORIES } from '../src/content/global-markets';
import { PROJECTS, type Project, type Deployment, type ExpansionAction, type Region } from '../src/contracts/expansion';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { DEFAULT_DECISION_CLOCK_POLICY, nextDecisionStop } from '../src/core/decision-clock';
import { companyMaterialStock } from '../src/modules/industry-supply-stock';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { cycle, localUnits, victories } from '../src/modules/expansion-projects';
import { expansionRequests, usageTerms } from '../src/modules/global-markets';
import { forecastPaths } from '../src/modules/offer-comparison';

const dir = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
const fixture = readFileSync(join(dir, 'systems-036-active-published.json'), 'utf8');
function read(text = fixture) {
  const loaded = deserializeState(text);
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
function config(s: GameState, api = false): Deployment {
  const offer = Object.values(s.slices.products.offers).find(
    (p) => p.companyId === s.playerCompanyId && p.status === 'active' && p.kind === (api ? 'developer-api' : 'basic-chat')
  )!;
  return {
    offer: offer.id,
    model: s.slices.products.deployments[offer.deploymentId].modelId,
    fallback: null,
    plan: api ? 'API' : 'Pro',
    api: 'Metered',
    price: api ? 1000 : 2400,
    units: 10,
    route: 'Local',
    reserve: 1,
    resident: true,
    support: false,
  };
}
const payload = (action: ExpansionAction) => ({ kind: 'expand_lab' as const, action });
function queue(s: GameState, a: ExpansionAction) {
  const result = submitCommand(s, payload(a));
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}
function step(s: GameState, n = 1) {
  for (let i = 0; i < n; i++) {
    const tick = advanceWeek(s, CONTENT, undefined, { recover: false });
    assert.ok(tick.accepted, tick.reason?.message);
    for (const cmd of s.queuedCommands.filter((c) => c.payload.kind === 'expand_lab'))
      assert.equal(tick.state.commandReceipts[cmd.id]?.status, 'accepted', cmd.id);
    s = tick.state;
  }
  return s;
}
const r: Region = 'north-america';

test('eight independent regional deployments receive finite demand and pay their own bills exactly once', () => {
  let s = read();
  const id = s.playerCompanyId;
  assert.equal(s.slices.products.expansion, undefined);
  for (const region of REGIONS) {
    const c = config(s, region === 'east-asia');
    s = queue(s, { op: 'deploy', region, config: { ...c, price: TERRITORIES[region].price } });
  }
  const queued = serializeState(s);
  const current = step(s, 4),
    replay = step(read(queued), 4);
  assert.deepEqual(replay, current);
  assert.equal(serializeState(s), queued);
  const x = current.slices.products.expansion!;
  for (const region of REGIONS) {
    const m = x.markets[region]!,
      d = m.desks[id];
    assert.ok(d.accounts > 0 && d.sales > 0);
    assert.ok(Object.values(m.desks).reduce((n, v) => n + v.accounts, 0) <= TERRITORIES[region].size);
    const entries = current.slices.company.ledger.filter(
      (e) => e.week === current.week && e.companyId === id && e.sourceId === 'global:' + region
    );
    assert.equal(entries.length, 2);
    assert.equal(entries.find((e) => e.kind === 'receipt')!.amountCents, d.sales);
    assert.equal(entries.find((e) => e.kind === 'expense')!.amountCents, d.costs);
  }
  assert.ok(x.log.some((row) => row.text.includes('opened in')));
  assert.deepEqual(read(serializeState(current)), current);
  const bad = structuredClone(current);
  bad.slices.products.expansion!.markets[r]!.desks[id].accounts = 900000;
  assert.ok(validateState(bad).length);
});

test('residency blocks export, remote service requests shared compute, API plans charge by volume', () => {
  let s = read();
  const c = config(s, true);
  for (const invalid of [
    { price: 0 },
    { units: -2 },
    { route: 'Remote' as const },
    { reserve: 12 },
    { fallback: c.model },
    { model: 'unknown' },
  ]) {
    assert.equal(previewCommand(s, payload({ op: 'deploy', region: r, config: { ...c, ...invalid } })).accepted, false);
  }
  assert.equal(usageTerms({ ...c, api: 'Committed' }).price, 4250);
  assert.equal(usageTerms({ ...c, api: 'Batch' }).price, 2400);
  s = step(queue(s, { op: 'deploy', region: r, config: c }), 2);
  assert.equal(expansionRequests(s, s.week + 1, s.playerCompanyId).length, 0);
  s = step(queue(s, { op: 'deploy', region: r, config: { ...c, route: 'Remote', resident: false, reserve: 0, units: 0 } }));
  assert.ok(expansionRequests(s, s.week + 1, s.playerCompanyId)[0].normalizedWorkCUw > 0);
  assert.deepEqual(read(serializeState(s)), s);
});

test('a pilot stops Next decision at renewal, then becomes a multi-week agreement', () => {
  let s = read();
  const c = config(s),
    region = 'oceania';
  s = step(queue(s, { op: 'deploy', region, config: c }));
  const bid = { op: 'bid' as const, region, discount: 20, exclusive: false } as const;
  s = step(queue(s, bid), 3);
  const final = step(s);
  const stop = nextDecisionStop(
    s,
    final,
    {
      ...DEFAULT_DECISION_CLOCK_POLICY,
      projects: false,
      research: false,
      opportunities: false,
      world: false,
      service: false,
      incidents: false,
    },
    s.week
  );
  assert.equal(stop?.target, '#global-markets/' + region);
  s = step(queue(final, bid));
  const buyer = s.slices.products.expansion!.markets[region]!.buyer;
  assert.equal(buyer.owner, s.playerCompanyId);
  assert.equal(buyer.volume, 2000);
  assert.equal(buyer.level, 1);
  assert.equal(buyer.through, s.week + 12);
  assert.equal(previewCommand(s, payload({ op: 'withdraw', region })).accepted, false);
});

test('capital commitments unlock on schedule, protect leased capacity and block duplicate sales', () => {
  let s = read();
  assert.equal(previewCommand(s, payload({ op: 'build', region: r, project: 'moon' })).accepted, false);
  s = step(queue(s, { op: 'deploy', region: r, config: config(s) }));
  const action = { op: 'build' as const, project: 'campus' as const, region: r };
  s = step(queue(s, action));
  assert.equal(localUnits(s.slices.products.expansion!, r, s.week), 0);
  assert.equal(previewCommand(s, payload(action)).accepted, false);
  s = step(s, 6);
  assert.equal(localUnits(s.slices.products.expansion!, r, s.week), 16);
  s = step(queue(s, { op: 'lease', region: r, units: 4 }));
  assert.equal(s.slices.company.ledger.find((f) => f.week === s.week && f.id.includes(':lease:'))?.amountCents, 50000);
  assert.equal(cycle(s, s.slices.products.expansion!.opened + 26).active, true);
  assert.equal(previewCommand(s, payload({ op: 'finish', region: r, ending: 'Scientific frontier' })).accepted, false);
});

test('signed supply orders use actual kits, pay the contracted rate, and survive reload', () => {
  const loaded = deserializePortableSave(readFileSync(join(dir, 'expansion15-alpha143-act-iv-fab-queued.json'), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  const lab = new NaturalBusinessCampaign(loaded.state, 'supply-global');
  lab.founder('commercial');
  lab.queue({ kind: 'start_research', researchId: 'SUP1' });
  lab.until(
    (s) =>
      Object.values(s.slices.research.projects).some(
        (q) => q.companyId === s.playerCompanyId && q.researchId === 'SUP1' && q.status === 'complete'
      ),
    15
  );
  lab.step();
  let s = step(queue(lab.state, { op: 'deploy', region: r, config: config(lab.state) }));
  const before = companyMaterialStock(s, s.playerCompanyId, r, 'kits');
  s = step(queue(s, { op: 'supply', region: r, units: 4 }));
  const order = s.queuedCommands.find((q) => q.id.startsWith('supplier-'))!;
  assert.ok(order && order.reservedCents);
  s = step(read(serializeState(s)));
  assert.equal(s.commandReceipts[order.id].status, 'accepted');
  assert.equal(companyMaterialStock(s, s.playerCompanyId, r, 'kits'), before + 4);
  assert.equal(s.slices.company.ledger.find((e) => e.id === 'materials:' + order.id)?.amountCents, order.reservedCents);
  assert.deepEqual(read(serializeState(s)), s);
});

test('a 13-week investment comparison reconciles to a live replay', async () => {
  const s = read(),
    c = config(s),
    change = payload({ op: 'deploy', region: r, config: c });
  const result = await forecastPaths(s, { offerId: c.offer, change, weeks: 13 });
  const path = step(queue(s, change.action), 13);
  assert.equal(
    result.alternative.cash,
    path.slices.company.companies[s.playerCompanyId].cashCents - s.slices.company.companies[s.playerCompanyId].cashCents
  );
});

test('the four ending thresholds are independent and one choice persists through continued play', () => {
  let base = read();
  const regions = REGIONS.slice(0, 4);
  for (const region of regions) base = queue(base, { op: 'deploy', region, config: { ...config(base), price: 1000 } });
  const s = structuredClone(step(base)),
    x = s.slices.products.expansion!;
  assert.ok(victories(s).every((v) => !v.ready));
  // Build a boundary fixture for each ending, one unit short of each threshold.
  const asset = (project: Project, region: Region) =>
    x.assets.push({ project, region, paid: 100 * PROJECTS[project][1], ready: s.week, sold: false });
  for (const [i, region] of regions.entries()) {
    const m = x.markets[region]!,
      d = m.desks[s.playerCompanyId];
    Object.assign(d, { accounts: 500, requested: 100, served: i === 0 ? 97 : 98 });
    if (i < 2)
      Object.assign(m.buyer, {
        owner: s.playerCompanyId,
        level: 4,
        through: s.week + 10,
        model: d.config.model,
        volume: 10000,
        loyalty: 90,
      });
    if (i < 3) asset('campus', region);
  }
  asset('network', r);
  asset('discovery', r);
  x.trust = 84;
  x.discoveries = 2;
  assert.ok(victories(s).every((v) => !v.ready));
  x.markets[regions[0]]!.desks[s.playerCompanyId].served = 98;
  x.trust++;
  asset('campus', regions[3]);
  x.discoveries++;
  const goals = victories(s);
  assert.ok(goals.every((v) => v.ready));
  for (const goal of goals) {
    const saved = step(queue(s, { op: 'finish', region: r, ending: goal.name }));
    const later = step(read(serializeState(saved)));
    assert.equal(later.slices.products.expansion!.ending, goal.name);
    assert.equal(later.slices.products.expansion!.won, s.week + 1);
    assert.equal(previewCommand(later, payload({ op: 'finish', region: r, ending: goals[0].name })).accepted, false);
  }
});

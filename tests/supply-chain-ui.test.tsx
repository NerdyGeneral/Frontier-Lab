import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { canonicalStateHash, createInitialState } from '../src/core/index';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { quoteFreight } from '../src/modules/industry-freight';
import { commitSupply, getSupplyView } from '../src/modules/industry-supply';
import { mutableStock } from '../src/modules/industry-supply-stock';
import type { StudioIntent } from '../src/core/studio-tasks';
import type { GameState } from '../src/contracts/types';
import { DEFAULT_MATERIALS_FOCUS, materialsFocusFor } from '../src/ui/silicon-model';
import { MaterialsPart } from '../src/ui/silicon-materials';

const noAction = () => assert.fail('Supply-chain inspection must never queue an action');

const materials = (game: GameState, intent: StudioIntent | null, canAct = false) =>
  renderToStaticMarkup(<MaterialsPart game={game} canAct={canAct} onQueue={noAction} focus={materialsFocusFor(intent, DEFAULT_MATERIALS_FOCUS)} onFocus={noAction} />);

test('Market and Stock links land on the exact region and material in Silicon → Materials before supply is unlocked', () => {
  const game = createInitialState(), initial = canonicalStateHash(game);
  for (const view of ['markets', 'stock'] as const) {
    const route = resolveStudioHash('#supply-chain/' + view + '/east-asia/substrate');
    assert.deepEqual(route, { screen: 'operations', panel: 'supply-chain', intent: { kind: 'industry-supply', view, region: 'east-asia', commodity: 'substrate' } });
    const html = materials(game, route!.intent!);
    assert.match(html, /aria-pressed="true">East Asia<\/button>/);
    assert.match(html, /class="silicon-cell-focus"/);
    assert.match(html, /Buy ahead in East Asia/);
    assert.doesNotMatch(html, /data-studio-review="buy_materials"/);
    assert.match(html, /href="#technology\/SUP1">Regional supply markets/);
  }
  assert.equal(canonicalStateHash(game), initial);
});

test('locked freight names its research and an unknown shipment link selects nothing', () => {
  const game = createInitialState(), initial = canonicalStateHash(game);
  const target = { kind: 'industry-supply', view: 'freight', shipmentId: 'shipment-old' } as const;
  assert.deepEqual(resolveStudioHash('#supply-chain/freight/shipment-old'), { screen: 'operations', panel: 'supply-chain', intent: target });
  const html = materials(game, target);
  assert.match(html, /href="#technology\/FRT1">Interregional freight/);
  assert.doesNotMatch(html, /data-studio-review="dispatch_freight"/);
  assert.match(html, /No shipments yet/);
  assert.doesNotMatch(html, /shipment-old/);
  assert.equal(canonicalStateHash(game), initial);
});

test('Freight displays bookings from the reverse direction and keeps a later exact shipment visible', () => {
  const game = createInitialState(), owner = game.playerCompanyId;
  // The quote and view tests model retained display records; the engine suites exercise earning these discoveries.
  for (const researchId of ['SUP1', 'FRT1']) {
    game.slices.research.projects[researchId] = { id: researchId, companyId: owner, researchId, role: 'commercial', status: 'complete',
      startedWeek: game.week, completedWeek: game.week, availableWeek: game.week + 1,
      feeCents: 0, completedWork: 1, requiredWork: 1, completedStaff: 1, requiredStaff: 1, lastProgress: 1, lastBottleneck: '' };
  }
  const supply = commitSupply(game, game.week + 1)!;
  game.slices.industry.supply = supply;
  Object.assign(mutableStock(supply, owner, 'north-america', 'kits'), { units: 120, purchased: 120 });
  const rival = Object.keys(game.slices.company.companies).find(id => id !== owner)!;
  game.queuedCommands.push({ id: 'reverse-direction', companyId: rival, issuedForWeek: game.week + 1, payload: {
    kind: 'dispatch_freight', from: 'south-america', to: 'north-america', commodity: 'kits', quantity: 2,
  } });
  for (let index = 1; index <= 8; index++) {
    const id = 'shipment-' + index;
    supply.shipments[id] = { id, companyId: owner, kind: 'substrate', from: 'oceania', to: 'europe', quantity: 30 + index, weight: 30 + index,
      laneId: 'europe|oceania', feeCents: 5_000, work: 20_000, remainingWork: 10_000, departedWeek: game.week, arrivedWeek: null, purpose: 'stock', consumerId: null };
  }
  const initial = canonicalStateHash(game), render = (shipmentId?: string) => materials(game, { kind: 'industry-supply', view: 'freight', ...(shipmentId ? { shipmentId } : {}) });
  const quote = quoteFreight(game, owner, 'north-america', 'south-america', 'kits', 1)!;
  assert.equal(quote.usedWeight, 40);
  const plan = render();
  assert.ok(plan.includes((quote.capacity - 40).toLocaleString('en-US') + ' of ' + quote.capacity.toLocaleString('en-US') + ' lane slots are free'));
  assert.match(plan, /data-studio-review="dispatch_freight"/);
  assert.match(plan, /Estimated arrival/);
  const last = getSupplyView(game, owner).shipments.at(-1)!;
  const shipment = render(last.id);
  assert.match(shipment, /7–8 of 8/);
  assert.match(shipment, new RegExp('id="silicon-shipment-' + last.id + '" class="is-selected"'));
  assert.ok(shipment.includes('In transit · ' + weekText(last.estimatedArrivalWeek)));
  assert.equal(canonicalStateHash(game), initial);
});

const weekText = (week: number) => 'Week ' + week;

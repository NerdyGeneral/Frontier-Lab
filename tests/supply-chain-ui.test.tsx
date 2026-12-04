import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { quoteFreight } from '../src/modules/industry-freight';
import { commitSupply, getSupplyView } from '../src/modules/industry-supply';
import { mutableStock } from '../src/modules/industry-supply-stock';
import { StudioIndustrySelectionProvider, type StudioIndustrySelection } from '../src/ui/studio-interaction-context';
import { SupplyChainPanel } from '../src/ui/supply-chain-panel';

const noAction = () => assert.fail('Supply-chain inspection must never queue an action');

test('Market and Stock links keep the exact region and material before Supply is unlocked', () => {
  const game = createInitialState(), initial = canonicalStateHash(game);
  const render = (view: 'markets' | 'stock') => renderToStaticMarkup(<StudioIndustrySelectionProvider value={{ kind: 'industry-supply', intentId: 1, view, region: 'east-asia', commodity: 'substrate' }}>
    <SupplyChainPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />
  </StudioIndustrySelectionProvider>);
  for (const view of ['markets', 'stock'] as const) {
    assert.deepEqual(resolveStudioHash('#supply-chain/' + view + '/east-asia/substrate'), {
      screen: 'operations', panel: 'supply-chain', intent: { kind: 'industry-supply', view, region: 'east-asia', commodity: 'substrate' },
    });
    const html = render(view);
    assert.match(html, /aria-pressed="true"[^>]*>[\s\S]*?East Asia/);
    assert.match(html, /Fabrication substrate/);
    assert.equal((html.match(/data-system-workspace=""/g) ?? []).length, 1);
    assert.doesNotMatch(html, /data-studio-review="buy_materials"/);
    assert.match(html, view === 'markets' ? /href="#technology\/SUP1">Regional supply markets/ : /href="#supply-chain\/markets\/east-asia\/substrate">Open this market/);
  }
  assert.equal(canonicalStateHash(game), initial);
});

test('locked Freight exposes the shared lane and unavailable exact shipment without substitution', () => {
  const game = createInitialState(), initial = canonicalStateHash(game);
  const render = (selection: StudioIndustrySelection) => renderToStaticMarkup(<StudioIndustrySelectionProvider value={selection}>
    <SupplyChainPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />
  </StudioIndustrySelectionProvider>);
  const planned = render({ kind: 'industry-supply', intentId: 1, view: 'freight' });
  assert.match(planned, /href="#technology\/FRT1">Interregional freight/);
  assert.match(planned, /Both directions share these departure slots/);
  assert.match(planned, /From region/);
  assert.match(planned, /To region/);
  assert.doesNotMatch(planned, /data-studio-review="dispatch_freight"/);
  const target = { kind: 'industry-supply', view: 'freight', shipmentId: 'shipment-old' } as const;
  assert.deepEqual(resolveStudioHash('#supply-chain/freight/shipment-old'), { screen: 'operations', panel: 'supply-chain', intent: target });
  const missing = render({ ...target, intentId: 2, unavailableReason: 'This exact shipment is unavailable.' });
  assert.match(missing, /This exact shipment is unavailable/);
  assert.doesNotMatch(missing, /Dispatch freight|From region/);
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
  const initial = canonicalStateHash(game), render = (shipmentId?: string) => renderToStaticMarkup(<StudioIndustrySelectionProvider value={{
    kind: 'industry-supply', view: 'freight', intentId: 1, ...(shipmentId ? { shipmentId } : {}),
  }}><SupplyChainPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} /></StudioIndustrySelectionProvider>);
  const quote = quoteFreight(game, owner, 'north-america', 'south-america', 'kits', 1)!;
  assert.equal(quote.usedWeight, 40);
  const plan = render();
  assert.ok(plan.includes('40 / ' + quote.capacity.toLocaleString('en-US') + ' booked'));
  assert.match(plan, /data-studio-review="dispatch_freight"/);
  assert.match(plan, /Estimated arrival/);
  const last = getSupplyView(game, owner).shipments.at(-1)!;
  const shipment = render(last.id);
  assert.match(shipment, /7–8 of 8/);
  assert.match(shipment, /Transit progress/);
  assert.match(shipment, /50% complete/);
  assert.ok(shipment.includes(weekText(last.estimatedArrivalWeek)));
  assert.match(shipment, /href="#supply-chain\/stock\/europe\/substrate"/);
  assert.equal(canonicalStateHash(game), initial);
});

const weekText = (week: number) => 'Week ' + week;

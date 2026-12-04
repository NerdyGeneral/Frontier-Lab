import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WORLD_REGIONS } from '../src/content/industry/world-regions';
import type { GameState } from '../src/contracts/types';
import { canonicalStateHash, createInitialState, deserializeState, getGameView } from '../src/core/index';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { getIndustryJourney } from '../src/core/studio-journey';
import { getStudioView } from '../src/core/studio';
import { emptyIndustryCompany } from '../src/modules/industry-state';
import { getIndustryReliabilityView } from '../src/modules/industry-reliability';
import { isQueued } from '../src/ui/components';
import { EnergyPanel } from '../src/ui/energy-panel';
import { getGameSectionVisibility } from '../src/ui/guide-links';
import { MaintenancePlan } from '../src/ui/reliability-maintenance-plan';
import { ReliabilityPanel } from '../src/ui/reliability-panel';
import { SitesPanel } from '../src/ui/sites-panel';
import { StudioIndustrySelectionProvider } from '../src/ui/studio-interaction-context';
import { getStudioPanelLock } from '../src/ui/studio-navigation';

test('industrial routes retain their exact site, fab batch, asset and exported data identities', () => {
  assert.deepEqual(resolveStudioHash('#sites/site-1'), { screen: 'operations', panel: 'sites', intent: { kind: 'industry-site', siteId: 'site-1' } });
  assert.deepEqual(resolveStudioHash('#fabs/fab-1/batch/fab-batch%3A1'), { screen: 'operations', panel: 'fabs', intent: { kind: 'industry-fab', fabId: 'fab-1', batchId: 'fab-batch:1' } });
  assert.deepEqual(resolveStudioHash('#reliability/rack/rack-4'), { screen: 'operations', panel: 'reliability', intent: { kind: 'industry-asset', assetKey: 'rack:rack-4' } });
  assert.deepEqual(resolveStudioHash('#data/packet/sandbox-data%3Arun-7'), { screen: 'projects', panel: 'data', intent: { kind: 'data', packetId: 'sandbox-data:run-7' } });
});

test('Act III raises the room altitude and offers read-only world and energy forecasts', () => {
  const game: GameState = structuredClone(createInitialState());
  assert.deepEqual(getIndustryJourney(game), []);
  assert.equal(getStudioView(game).roomTier, 'garage');
  game.slices.industry.companies[game.playerCompanyId] = { ...emptyIndustryCompany(game.playerCompanyId), actIICompletedWeek: game.week };
  const initialHash = canonicalStateHash(game);
  assert.equal(getStudioView(game).roomTier, 'campus');
  const journey = getIndustryJourney(game);
  assert.deepEqual(journey[0].target, { kind: 'research-method', researchId: 'IND1' });
  assert.match(journey.at(-1)?.detail ?? '', /0 of 4 consecutive weeks/);
  const props = { game, view: getGameView(game), canAct: false, onQueue: () => assert.fail('Reading an industrial forecast must not schedule work') };
  const sites = renderToStaticMarkup(<SitesPanel {...props} />);
  assert.equal((sites.match(/class="world-region-marker"/g) ?? []).length, WORLD_REGIONS.length);
  assert.match(sites, /North America legacy locations/);
  assert.match(sites, /Space for racks/);
  const energy = renderToStaticMarkup(<EnergyPanel {...props} />);
  assert.equal((energy.match(/class="energy-forecast-bar"/g) ?? []).length, 13);
  assert.match(energy, /Fixed term/);
  assert.equal(canonicalStateHash(game), initialHash);
});

test('one fab’s queued slot command leaves the same slot on another site available', () => {
  const game: GameState = structuredClone(createInitialState());
  const payload = { kind: 'set_slot_paused', slotId: 'fabs.automation', scopeId: 'fab-1', paused: true } as const;
  game.queuedCommands.push({ id: 'pause-fab-1-slot', companyId: game.playerCompanyId, payload, issuedForWeek: game.week + 1 });
  assert.equal(isQueued(game, payload), true);
  assert.equal(isQueued(game, { ...payload, scopeId: 'fab-2' }), false);
});

test('an owned legacy rack opens Reliability before IND1 and keeps its exact identity in both asset and planning views', () => {
  const imported = deserializeState(readFileSync(new URL('./fixtures/wave26-published.json', import.meta.url), 'utf8'));
  assert.ok(imported.ok, imported.ok ? undefined : imported.error);
  const game = imported.state;
  const rack = Object.values(game.slices.compute.racks).find(row => row.companyId === game.playerCompanyId && row.status === 'installed');
  assert.ok(rack);
  const assetKey = `rack:${rack.id}`;
  const sections = getGameSectionVisibility(game, getGameView(game));
  assert.equal(getStudioPanelLock('reliability', sections), null);
  assert.match(getStudioPanelLock('energy', sections) ?? '', /Industrial operations/);
  const readOnly = { game, view: getGameView(game), canAct: false, onQueue: () => assert.fail('Reading maintenance cannot schedule work.') };
  const view = renderToStaticMarkup(<StudioIndustrySelectionProvider value={{ kind: 'industry-asset', intentId: 1, assetKey }}>
    <ReliabilityPanel {...readOnly} />
  </StudioIndustrySelectionProvider>);
  assert.match(view, />Maintenance plan<\/button>/);
  assert.match(view, />Automatic maintenance<\/button>/);
  assert.ok(view.includes(`<code>${rack.id}</code>`));
  assert.match(view, /Next week online \/ nameplate/);
  game.slices.industry.condition[assetKey] = { assetKey, companyId: game.playerCompanyId, conditionBps: 6900, lastWearWeek: game.week, lastWearBps: 100, lastLoadBps: 6000 };
  const before = canonicalStateHash(game);
  const plan = renderToStaticMarkup(<MaintenancePlan {...readOnly} assets={getIndustryReliabilityView(game).assets} />);
  assert.match(plan, /Select up to 16 matching assets/);
  assert.match(plan, /aria-label="Proposed outage schedule"|Select assets to see the fee and offline weeks/);
  assert.ok(plan.includes(rack.id));
  assert.match(plan, /69% condition/);
  assert.equal(canonicalStateHash(game), before);
});

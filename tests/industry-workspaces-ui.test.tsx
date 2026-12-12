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
import { isQueued } from '../src/ui/components';
import { getGameSectionVisibility } from '../src/ui/guide-links';
import { SitesPowerScreen } from '../src/ui/sites-power-screen';
import { getStudioSection } from '../src/core/studio-navigation';
import type { StudioIntent } from '../src/core/studio-tasks';
import { getStudioPanelLock } from '../src/ui/studio-navigation';

test('industrial routes retain their exact site, fab batch, asset and exported data identities', () => {
  assert.deepEqual(resolveStudioHash('#sites/site-1'), { screen: 'operations', panel: 'sites', intent: { kind: 'industry-site', siteId: 'site-1' } });
  assert.deepEqual(resolveStudioHash('#fabs/fab-1/batch/fab-batch%3A1'), { screen: 'operations', panel: 'fabs', intent: { kind: 'industry-fab', fabId: 'fab-1', batchId: 'fab-batch:1' } });
  assert.deepEqual(resolveStudioHash('#reliability/rack/rack-4'), { screen: 'operations', panel: 'reliability', intent: { kind: 'industry-asset', assetKey: 'rack:rack-4' } });
  assert.deepEqual(resolveStudioHash('#data/packet/sandbox-data%3Arun-7'), { screen: 'projects', panel: 'data', intent: { kind: 'data', packetId: 'sandbox-data:run-7' } });
});

test('Act III raises the room altitude and Sites & power shows every region with energy prices before anything is owned', () => {
  const game: GameState = structuredClone(createInitialState());
  assert.deepEqual(getIndustryJourney(game), []);
  assert.equal(getStudioView(game).roomTier, 'garage');
  game.slices.industry.companies[game.playerCompanyId] = { ...emptyIndustryCompany(game.playerCompanyId), actIICompletedWeek: game.week };
  const initialHash = canonicalStateHash(game);
  assert.equal(getStudioView(game).roomTier, 'campus');
  const journey = getIndustryJourney(game);
  assert.deepEqual(journey[0].target, { kind: 'research-method', researchId: 'IND1' });
  assert.match(journey.at(-1)?.detail ?? '', /0 of 4 consecutive weeks/);
  const sites = renderToStaticMarkup(<SitesPowerScreen {...screen(game, null)} />);
  assert.equal((sites.match(/data-region="/g) ?? []).length, WORLD_REGIONS.length);
  for (const overlay of ['Sites', 'Energy', 'Law', 'Materials']) assert.match(sites, new RegExp('aria-pressed="(true|false)">' + overlay + '</button>'));
  assert.match(sites, /Regional price/);
  assert.equal(canonicalStateHash(game), initialHash);
});

function screen(game: GameState, intent: StudioIntent | null) {
  return { game, view: getGameView(game), canAct: false, onQueue: () => assert.fail('Reading Sites & power must not schedule work'),
    section: getStudioSection('sites-power'), requestedPanel: intent ? 'reliability' as const : null, intent, requestId: 1, paused: true, onOpenPanel: () => undefined };
}

test('one fab’s queued slot command leaves the same slot on another site available', () => {
  const game: GameState = structuredClone(createInitialState());
  const payload = { kind: 'set_slot_paused', slotId: 'fabs.automation', scopeId: 'fab-1', paused: true } as const;
  game.queuedCommands.push({ id: 'pause-fab-1-slot', companyId: game.playerCompanyId, payload, issuedForWeek: game.week + 1 });
  assert.equal(isQueued(game, payload), true);
  assert.equal(isQueued(game, { ...payload, scopeId: 'fab-2' }), false);
});

test('A rack deep link opens its site row on Sites & power, with no maintenance chores', () => {
  const imported = deserializeState(readFileSync(new URL('./fixtures/wave26-published.json', import.meta.url), 'utf8'));
  assert.ok(imported.ok, imported.ok ? undefined : imported.error);
  const game = imported.state;
  const rack = Object.values(game.slices.compute.racks).find(row => row.companyId === game.playerCompanyId && row.status === 'installed');
  assert.ok(rack);
  const sections = getGameSectionVisibility(game, getGameView(game));
  assert.equal(getStudioPanelLock('reliability', sections), null);
  assert.match(getStudioPanelLock('energy', sections) ?? '', /Industrial operations/);
  const before = canonicalStateHash(game);
  const view = renderToStaticMarkup(<SitesPowerScreen {...screen(game, { kind: 'industry-asset', assetKey: 'rack:' + rack.id })} />);
  assert.match(view, new RegExp('id="sites-row-' + rack.location + '"'));
  assert.match(view, /data-expanded="true"/);
  const siteRows = view.split('id="sites-table-heading"')[1].split('id="sites-reliability-heading"')[0];
  assert.match(view, /Capacity &amp; upkeep/);
  assert.doesNotMatch(siteRows, /maintenance|overhaul/i);
  assert.ok(!view.replace(/<[^>]*>/g, ' ').includes(rack.id), 'The rack id stays out of visible text');
  assert.equal(canonicalStateHash(game), before);
});

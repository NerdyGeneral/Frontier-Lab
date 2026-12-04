import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WORLD_REGIONS } from '../src/content/industry/world-regions';
import type { GameState } from '../src/contracts/types';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { getIndustryJourney } from '../src/core/studio-journey';
import { getStudioView } from '../src/core/studio';
import { emptyIndustryCompany } from '../src/modules/industry-state';
import { isQueued } from '../src/ui/components';
import { EnergyPanel } from '../src/ui/energy-panel';
import { SitesPanel } from '../src/ui/sites-panel';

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

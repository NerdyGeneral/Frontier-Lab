import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WORLD_REGIONS } from '../src/content/industry/world-regions';
import type { GameState } from '../src/contracts/types';
import type { IntelReport } from '../src/contracts/world';
import { advanceWeek, canonicalStateHash, createInitialState, getGameView, submitCommand } from '../src/core/index';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { homeSceneAltitude } from '../src/modules/industry-acts';
import { getContainmentView } from '../src/modules/world-containment';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { MarketPanel } from '../src/ui/product-panels';
import { StudioWorldSelectionProvider } from '../src/ui/studio-interaction-context';
import { WorldConsortiumsPanel } from '../src/ui/world-consortiums-panel';
import { WorldContainmentPanel } from '../src/ui/world-containment-panel';
import { GovernmentsPanel } from '../src/ui/world-governments';
import { WorldMapPanel } from '../src/ui/world-map';
import { WorldTendersPanel } from '../src/ui/world-tenders-panel';

const props = (game: GameState) => ({ game, view: getGameView(game), canAct: false, onQueue: () => assert.fail('Inspection cannot queue work') });
function earnedWorld() {
  const loaded = deserializePortableSave(readFileSync(new URL('./fixtures/expansion14-world-active-audited.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}

test('World navigation keeps fresh games at the established altitude and with four Market views', () => {
  const game = createInitialState();
  for (const Panel of [WorldMapPanel, GovernmentsPanel, WorldContainmentPanel, WorldConsortiumsPanel, WorldTendersPanel]) {
    const html = renderToStaticMarkup(<Panel {...props(game)} />);
    assert.match(html, /Act IV opens when Act III is complete/);
    assert.doesNotMatch(html, /data-system-workspace/);
  }
  assert.equal(homeSceneAltitude(game), 'studio');
  const market = renderToStaticMarkup(<MarketPanel {...props(game)} />);
  assert.equal((market.match(/role="tabpanel"/g) ?? []).length, 4);
  assert.doesNotMatch(market, /panel-intelligence/);
});

test('Act IV shows eight regions and keeps law, audit and containment routes exact', () => {
  const game = earnedWorld(), before = canonicalStateHash(game);
  assert.equal(homeSceneAltitude(game), 'region-map');
  const map = renderToStaticMarkup(<WorldMapPanel {...props(game)} />);
  assert.deepEqual([...map.matchAll(/data-world-region="([^"]+)"/g)].map(match => match[1]), WORLD_REGIONS.map(region => region.id));
  const gov = renderToStaticMarkup(<StudioWorldSelectionProvider value={{ intentId: 1, kind: 'world-jurisdiction', jurisdictionId: 'pacific' }}>
    <GovernmentsPanel {...props(game)} />
  </StudioWorldSelectionProvider>);
  assert.match(gov, /href="#world-governments\/pacific\/design"/);
  assert.match(gov, /70% effective alignment and 55% effective robustness/);
  assert.match(gov, />Market access<\/button>/);
  assert.match(gov, />Sites &amp; rates<\/button>/);
  const model = getContainmentView(game).models.at(-1)!;
  const scope = { kind: 'world-safety', view: 'model', recordId: model.modelId } as const;
  assert.deepEqual(resolveStudioHash('#world-containment/model/' + encodeURIComponent(model.modelId)), { screen: 'world', panel: 'world-containment', intent: scope });
  const modelPanel = renderToStaticMarkup(<StudioWorldSelectionProvider value={{ intentId: 2, ...scope }}>
    <WorldContainmentPanel {...props(game)} />
  </StudioWorldSelectionProvider>);
  assert.ok(modelPanel.includes('href="#fleet/model/' + encodeURIComponent(model.modelId) + '"'));
  assert.ok(modelPanel.includes('>' + model.name + '<'), 'The exact model is present on its list page');
  assert.match(modelPanel, /Forecast increase/);
  const checkpoint = Object.values(game.slices.models.versions).find(row => row.companyId === game.playerCompanyId && row.status === 'checkpoint');
  assert.ok(checkpoint);
  const checkpointPanel = renderToStaticMarkup(<StudioWorldSelectionProvider value={{ intentId: 3, ...scope, recordId: checkpoint.id }}>
    <WorldContainmentPanel {...props(game)} />
  </StudioWorldSelectionProvider>);
  assert.match(checkpointPanel, /value="all" selected="">All saved models/);
  assert.ok(checkpointPanel.includes('href="#fleet/model/' + encodeURIComponent(checkpoint.id) + '"'));
  assert.equal(canonicalStateHash(game), before);
});

test('exposed models show named live assignments and keep an exact manually offline model inspectable', () => {
  const game = earnedWorld(), model = getContainmentView(game).models.find(row => row.exposed)!;
  const target = resolveStudioHash('#world-containment/exposed-models');
  assert.deepEqual(target, { screen: 'world', panel: 'world-containment', intent: { kind: 'world-safety', view: 'models' } });
  const render = (state: GameState) => renderToStaticMarkup(<StudioWorldSelectionProvider value={{ intentId: 3, kind: 'world-safety', view: 'model', recordId: model.modelId }}>
    <WorldContainmentPanel {...props(state)} />
  </StudioWorldSelectionProvider>);
  const active = render(game);
  assert.match(active, /aria-selected="true"[^>]*>Exposed models<\/button>/);
  assert.match(active, /value="exposed" selected="">Exposed/);
  assert.match(active, /Live exposure/);
  assert.match(active, /aria-label="Model exposure assignments"/);
  assert.match(active, /Take model offline/);
  assert.match(active, /Restore model integrity/);
  assert.match(active, />Serving cost<\/button>/);
  const queued = submitCommand(game, { kind: 'set_model_offline', modelId: model.modelId, offline: true });
  assert.ok(queued.accepted, queued.reason?.message);
  const next = advanceWeek(queued.state, undefined, undefined, { recover: false });
  assert.ok(next.accepted, next.reason?.message);
  assert.equal(next.state.slices.models.versions[model.modelId].offline, true);
  const offline = render(next.state);
  assert.match(offline, /value="offline" selected="">Offline/);
  assert.match(offline, /Offline by request/);
  assert.match(offline, /Suspended while offline/);
  assert.match(offline, /Bring model online/);
  assert.ok(offline.includes('href="#fleet/model/' + encodeURIComponent(model.modelId) + '"'));
});

test('Market opens a later exact Intelligence record without revealing foreign reports', () => {
  const game = earnedWorld(), rival = Object.values(game.slices.company.companies).find(company => company.id !== game.playerCompanyId)!;
  const report: IntelReport = { id: 'intel-exact', companyId: game.playerCompanyId, targetCompanyId: rival.id, topic: 'roadmap', tenderId: null,
    commissionedWeek: game.week - 2, deliveredWeek: game.week - 1, analystFitBps: 7500, bandBps: 1800, pointsSpent: 10, feePaidCents: 25_000,
    detectedByTarget: false, payload: { topic: 'roadmap', campaign: 'Exact paid campaign', queuedTraining: 2, nextPlanWeek: game.week + 1 } };
  // Frozen display variants isolate retained report navigation from weekly acquisition.
  game.slices.world.intelligence.reports = Object.fromEntries([report,
    ...Array.from({ length: 6 }, (_, index) => ({ ...report, id: 'intel-later-' + index, commissionedWeek: game.week - 1 })),
    { ...report, id: 'intel-foreign', companyId: rival.id, payload: { ...report.payload!, topic: 'roadmap' as const, campaign: 'Private rival plan', queuedTraining: 4, nextPlanWeek: game.week + 2 } },
  ].map(entry => [entry.id, entry]));
  const before = canonicalStateHash(game);
  const render = (reportId: string) => renderToStaticMarkup(<StudioWorldSelectionProvider value={{ intentId: 1, kind: 'world-intelligence', reportId }}>
    <MarketPanel {...props(game)} />
  </StudioWorldSelectionProvider>);
  const exact = render(report.id);
  assert.match(exact, /aria-selected="true"[^>]*>Intelligence<\/button>/);
  assert.match(exact, /Exact paid campaign/);
  assert.match(exact, /6–7 of 7/);
  const denied = render('intel-foreign');
  assert.match(denied, /This exact intelligence report is unavailable/);
  assert.doesNotMatch(denied, /Private rival plan|Exact paid campaign/);
  assert.equal(canonicalStateHash(game), before);
});

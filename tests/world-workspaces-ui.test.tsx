import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WORLD_REGIONS } from '../src/content/industry/world-regions';
import type { GameState } from '../src/contracts/types';
import type { IntelReport } from '../src/contracts/world';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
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
  const model = getContainmentView(game).models.at(-1)!;
  const scope = { kind: 'world-safety', view: 'model', recordId: model.modelId } as const;
  assert.deepEqual(resolveStudioHash('#world-containment/model/' + encodeURIComponent(model.modelId)), { screen: 'world', panel: 'world-containment', intent: scope });
  const modelPanel = renderToStaticMarkup(<StudioWorldSelectionProvider value={{ intentId: 2, ...scope }}>
    <WorldContainmentPanel {...props(game)} />
  </StudioWorldSelectionProvider>);
  assert.ok(modelPanel.includes('href="#fleet/model/' + encodeURIComponent(model.modelId) + '"'));
  assert.ok(modelPanel.includes('>' + model.name + '<'), 'The exact model is present on its list page');
  assert.match(modelPanel, /Forecast increase/);
  assert.equal(canonicalStateHash(game), before);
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

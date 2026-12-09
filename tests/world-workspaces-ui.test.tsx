import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CORRUPTION_RULES } from '../src/content/governance/containment';
import { WORLD_REGIONS } from '../src/content/industry/world-regions';
import type { GameState } from '../src/contracts/types';
import type { IntelReport } from '../src/contracts/world';
import { advanceWeek, canonicalStateHash, createInitialState, getGameView, submitCommand } from '../src/core/index';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { selectStudioAttention } from '../src/core/studio-results';
import { homeSceneAltitude } from '../src/modules/industry-acts';
import { getContainmentView } from '../src/modules/world-containment';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { ModelIntegrityControl } from '../src/ui/model-serving-controls';
import { MarketPanel } from '../src/ui/product-panels';
import { StudioWorldSelectionProvider } from '../src/ui/studio-interaction-context';
import { WorldConsortiumsPanel } from '../src/ui/world-consortiums-panel';
import { WorldContainmentPanel } from '../src/ui/world-containment-panel';
import { WorldCrisisPanel } from '../src/ui/world-crisis';
import { WorldCrisisNotice } from '../src/ui/world-crisis-notice';
import { GovernmentsPanel } from '../src/ui/world-governments';
import { initialSitesScreenState, regionSummaries, sitesRequestState } from '../src/ui/sites-power-model';
import { SitesRegionMap } from '../src/ui/sites-power-screen';
import { WorldTendersPanel } from '../src/ui/world-tenders-panel';
import { getWorldUnlockStatus, WORLD_UNLOCK_RULE, WorldUnlockProgress } from '../src/ui/world-unlock';
import { StudioLockedWorkbench, StudioWorkspaceHeader } from '../src/ui/studio-navigation';
import { STUDIO_SECTION_SCREENS } from '../src/ui/studio-section-screens';
import { getGameSectionVisibility } from '../src/ui/guide-links';
import { SafetyScreen } from '../src/ui/safety-screen';
import { safetyFocusFor } from '../src/ui/world-containment-panel';
import { getStudioSection } from '../src/core/studio-navigation';

const props = (game: GameState) => ({ game, view: getGameView(game), canAct: false, onQueue: () => assert.fail('Inspection cannot queue work') });
function earnedWorld() {
  const loaded = deserializePortableSave(readFileSync(new URL('./fixtures/expansion14-world-active-audited.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}

test('World navigation keeps fresh games at the established altitude and with four Market views', () => {
  const game = createInitialState();
  for (const Panel of [WorldConsortiumsPanel, WorldTendersPanel]) {
    const html = renderToStaticMarkup(<Panel {...props(game)} />);
    assert.match(html, /World opens when you finish Act III/);
    assert.doesNotMatch(html, /data-system-workspace/);
  }
  // Jurisdictions and Safety say plainly what opens World, where the lab stands and where to go next.
  for (const Panel of [GovernmentsPanel, WorldContainmentPanel, WorldCrisisPanel]) {
    const html = renderToStaticMarkup(<Panel {...props(game)} />).replaceAll('&#x27;', "'");
    assert.ok(html.includes(WORLD_UNLOCK_RULE));
    assert.match(html, /You do not run an active campus yet/);
    assert.match(html, /href="#sites">Plan a campus/);
  }
  assert.deepEqual(getWorldUnlockStatus(game).link, { href: '#sites', label: 'Plan a campus' });
  assert.equal(homeSceneAltitude(game), 'studio');
  const market = renderToStaticMarkup(<MarketPanel {...props(game)} />);
  assert.equal((market.match(/role="tabpanel"/g) ?? []).length, 4);
  assert.doesNotMatch(market, /panel-intelligence/);
  assert.equal(renderToStaticMarkup(<WorldCrisisNotice game={game} />), '');
});

test('crisis response connects a compromised model to its actual billing decline and repair', () => {
  const loaded = deserializePortableSave(readFileSync(new URL('./fixtures/alpha15-shared-live-model-and-route.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  const products = Object.values(loaded.state.slices.products.offers).filter(offer => offer.companyId === loaded.state.playerCompanyId
    && offer.status === 'active' && loaded.state.slices.products.lastUsage[offer.id]?.billedCents > 0);
  assert.ok(products.length >= 2);
  const modelId = products[0].publicModelId!;
  const powerDown = submitCommand(loaded.state, { kind: 'set_model_offline', modelId, offline: true });
  assert.ok(powerDown.accepted, powerDown.reason?.message);
  const tick = advanceWeek(powerDown.state, undefined, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  const game = tick.state;
  assert.ok(products.every(product => game.slices.products.lastUsage[product.id].billedCents === 0));
  // Place the exact paid model at the alert boundary to exercise its rendering.
  game.slices.world.containment.corruptionBps[modelId] = CORRUPTION_RULES.rogueBps;
  const before = canonicalStateHash(game);
  assert.deepEqual(resolveStudioHash('#world-crisis'), { screen: 'world', panel: 'world-crisis' });
  const notice = renderToStaticMarkup(<WorldCrisisNotice game={game} />);
  assert.match(notice, /is compromised/);
  assert.match(notice, /Billing fell for 2 affected products this week/);
  assert.match(notice, /href="#world-crisis"/);
  const response = renderToStaticMarkup(<WorldCrisisPanel {...props(game)} />);
  assert.match(response, /\$0 billed · Week/);
  assert.match(response, /Down \$[\d,.]+ from Week/);
  assert.ok(response.includes('href="#world-containment/model/' + encodeURIComponent(modelId) + '">Review model and repair'));
  assert.deepEqual(selectStudioAttention(game, []).find(item => item.key === 'world:crisis-response')?.action?.target,
    { kind: 'intent', intent: { kind: 'panel', panel: 'world-crisis' } });
  assert.equal(canonicalStateHash(game), before);
});

test('Act IV shows eight regions and keeps law, audit and containment routes exact', () => {
  const game = earnedWorld(), before = canonicalStateHash(game);
  assert.equal(homeSceneAltitude(game), 'region-map');
  // The region map lives in Operations → Sites & power; a World map link opens its Law overlay.
  const link = resolveStudioHash('#world-map/europe')!, landed = sitesRequestState(game, initialSitesScreenState(game), link.panel, link.intent ?? null);
  assert.equal(landed.overlay, 'law'); assert.equal(landed.region, 'europe');
  const map = renderToStaticMarkup(<SitesRegionMap summaries={regionSummaries(game)} overlay={landed.overlay} region={landed.region} lawOpen onOverlay={() => undefined} onRegion={() => undefined} />);
  assert.deepEqual([...map.matchAll(/data-region="([^"]+)"/g)].map(match => match[1]), WORLD_REGIONS.map(region => region.id));
  assert.equal((map.match(/data-law-tier="/g) ?? []).length, WORLD_REGIONS.length);
  assert.match(map, /aria-label="Europe · Tier \d/);
  const gov = renderToStaticMarkup(<StudioWorldSelectionProvider value={{ intentId: 1, kind: 'world-jurisdiction', jurisdictionId: 'pacific' }}>
    <GovernmentsPanel {...props(game)} />
  </StudioWorldSelectionProvider>);
  assert.match(gov, /href="#world-governments\/pacific\/design"/);
  assert.match(gov, /70% effective alignment and 55% effective robustness/);
  // One detail in three tabs: law, certification, grant, tenders (a link to Contracts) and history; access and rates; the analyst.
  assert.doesNotMatch(gov, /data-world-region/);
  assert.deepEqual([...gov.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map(match => match[1]), ['Law &amp; certification', 'Market access', 'Policy analyst']);
  assert.equal((gov.match(/role="tablist"/g) ?? []).length, 1, 'One row of tabs, with no tabs inside a tab.');
  assert.equal((gov.match(/class="jurisdiction-tab"[^>]*hidden=""/g) ?? []).length, 2, 'The other two tabs stay mounted.');
  for (const heading of ['Law', 'Certification and grant', 'Tenders', 'Market access', 'Policy analyst']) assert.ok(gov.includes('>' + heading + '</h4>'), heading);
  assert.match(gov, /<summary>Sites and electricity rates<\/summary>/);
  assert.match(gov, /href="#contracts-tenders">Open contracts and tenders/);
  assert.match(gov, /href="#world-map\/[^"]+"/);
  assert.match(gov, /aria-current="true"[^>]*><strong>Pacific/i);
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
  assert.match(checkpointPanel, /aria-pressed="true">All saved models/);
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
  assert.match(active, /id="world-containment-models"[^>]*data-requested="true"/);
  // The linked model is the chosen row of the list, with its controls beside it.
  assert.match(active, new RegExp('<li data-selected="true" data-record-id="' + model.modelId + '"><button type="button" class="side-detail-row" aria-expanded="true" aria-controls="safety-model-' + model.modelId + '"'));
  assert.match(active, new RegExp('<div class="side-detail-body" id="safety-model-' + model.modelId + '" tabindex="-1" data-focused="true">'));
  assert.match(active, /aria-pressed="true">Exposed</);
  assert.match(active, /Live exposure/);
  assert.match(active, /aria-label="Model exposure assignments"/);
  assert.match(active, /Take model offline/);
  assert.match(active, /Repair model integrity/);
  assert.match(active, /<summary>Serving cost<\/summary>/);
  const queued = submitCommand(game, { kind: 'set_model_offline', modelId: model.modelId, offline: true });
  assert.ok(queued.accepted, queued.reason?.message);
  const next = advanceWeek(queued.state, undefined, undefined, { recover: false });
  assert.ok(next.accepted, next.reason?.message);
  assert.equal(next.state.slices.models.versions[model.modelId].offline, true);
  const offline = render(next.state);
  assert.match(offline, /aria-pressed="true">Offline</);
  assert.match(offline, /Offline by request/);
  assert.match(offline, /Suspended while offline/);
  assert.match(offline, /Bring model online/);
  assert.ok(offline.includes('href="#fleet/model/' + encodeURIComponent(model.modelId) + '"'));
});

test('integrity repair quotes the existing fee and routes live and cash blockers to the next step', () => {
  const game = earnedWorld(), modelId = 'model-alpha133-act-iv-audit-command-16';
  const href = '#world-containment/model/' + encodeURIComponent(modelId) + '/assignments';
  const scope = { kind: 'world-safety', view: 'model', recordId: modelId, detail: 'assignments' } as const;
  assert.deepEqual(resolveStudioHash(href), { screen: 'world', panel: 'world-containment', intent: scope });
  const assignments = renderToStaticMarkup(<StudioWorldSelectionProvider value={{ ...scope, intentId: 1 }}>
    <WorldContainmentPanel {...props(game)} />
  </StudioWorldSelectionProvider>);
  assert.match(assignments, /<details class="inline-details" open=""><summary>Assignments<\/summary>/);
  const render = (state: GameState) => renderToStaticMarkup(<ModelIntegrityControl game={state} modelId={modelId} canAct onQueue={props(state).onQueue} />);
  const live = render(game);
  assert.ok(live.includes('href="' + href + '"'));
  assert.match(live, /Repair fee.*\$550.*Repair time.*2 weeks offline/);
  assert.match(live, /data-studio-review="restore_model_integrity"[^>]*disabled=""/);

  const crisis = structuredClone(game), company = crisis.slices.company.companies[crisis.playerCompanyId];
  Object.assign(company, { cashCents: 0, arrearsCents: 100000, crisis: { startedWeek: crisis.week, deadlineWeek: crisis.week + 3 } });
  const cashBlock = render(crisis);
  assert.match(cashBlock, /Repair fee.*\$550/);
  assert.match(cashBlock, /href="#business\/loans">Open cash recovery/);

  const power = submitCommand(game, { kind: 'set_model_offline', modelId, offline: true });
  assert.ok(power.accepted, power.reason?.message);
  const offline = advanceWeek(power.state, undefined, undefined, { recover: false });
  assert.ok(offline.accepted, offline.reason?.message);
  const ready = render(offline.state);
  assert.match(ready, /data-studio-review="restore_model_integrity"[^>]*>Repair model integrity/);
  assert.doesNotMatch(ready, /data-studio-review="restore_model_integrity"[^>]*disabled=""/);
  const submitted = submitCommand(offline.state, { kind: 'restore_model_integrity', modelId });
  assert.ok(submitted.accepted, submitted.reason?.message);
  assert.match(render(submitted.state), /Repair scheduled for Week 469.*Week 471/);
  const active = advanceWeek(submitted.state, undefined, undefined, { recover: false });
  assert.ok(active.accepted, active.reason?.message);
  assert.match(render(active.state), /Repair in progress.*Week 471/);
  const finishing = advanceWeek(active.state, undefined, undefined, { recover: false });
  assert.ok(finishing.accepted, finishing.reason?.message);
  const finished = advanceWeek(finishing.state, undefined, undefined, { recover: false });
  assert.ok(finished.accepted, finished.reason?.message);
  const repaired = render(finished.state);
  assert.match(repaired, /Current corruption.*>0%<.*This model’s integrity is clean/);
  assert.match(repaired, /bringing this version online|Bringing this version online/);
  assert.ok(repaired.includes('href="' + href + '"'), 'The exact assignments stay one click away after repair.');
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

function safety(game: GameState, requestedPanel: 'world-containment' | 'world-crisis' | null = null) {
  return renderToStaticMarkup(<SafetyScreen {...props(game)} section={getStudioSection('safety')} requestedPanel={requestedPanel} intent={null} requestId={1}
    paused={false} onOpenPanel={() => undefined} />);
}
const partOrder = (html: string) => [...html.matchAll(/<section class="safety-part[^"]*" id="safety-([a-z]+)"/g)].map(match => match[1]);

test('Safety is one row of tabs and opens on the crisis controls while a crisis is active', () => {
  const game = earnedWorld(), before = canonicalStateHash(game);
  assert.ok(game.slices.world.containment.threat, 'the fixture has an active threat');
  const active = safety(game);
  assert.deepEqual(partOrder(active), ['crisis', 'threat', 'models', 'defender', 'factions', 'defence']);
  const tabs = (html: string) => [...html.matchAll(/role="tab"[^>]*aria-selected="(true|false)"[^>]*>([^<]+)<\/button>/g)].map(match => (match[1] === 'true' ? '*' : '') + match[2]);
  assert.deepEqual(tabs(active), ['*Crisis response', 'Threat', 'Exposed models', 'Defender', 'Factions', 'Collective defence']);
  assert.match(active, /<section class="safety-part safety-crisis world-crisis" id="safety-crisis" role="tabpanel" aria-labelledby="safety-crisis-tab" tabindex="-1" data-active="true">/, 'The crisis tab is the open one.');
  assert.equal((active.match(/<section class="safety-part[^"]*"[^>]*hidden=""/g) ?? []).length, 5, 'The other parts stay mounted behind their tabs.');
  assert.match(active, /What drives it/);
  assert.match(active, /World pressure is/);
  assert.match(active, /Defender limit \(CU\)/);
  assert.match(active, /<h4>Envoy<\/h4>/);
  assert.equal((active.match(/role="tablist"/g) ?? []).length, 1, 'One row of tabs, with no tabs inside a tab.');
  assert.match(active, /aria-pressed="true">Exposed</, 'exposure filters are buttons, not a three-item dropdown');
  const calm = structuredClone(game);
  calm.slices.world.containment.threat = null;
  for (const id of Object.keys(calm.slices.world.containment.corruptionBps)) calm.slices.world.containment.corruptionBps[id] = 0;
  const quiet = safety(calm);
  if (!/Cash crisis/.test(quiet)) {
    assert.deepEqual(partOrder(quiet), ['threat', 'models', 'defender', 'factions', 'defence', 'crisis']);
    assert.deepEqual(tabs(quiet), ['*Threat', 'Exposed models', 'Defender', 'Factions', 'Collective defence', 'Crisis']);
    assert.match(quiet, /Crisis response · no active crisis/);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('old Safety links land on their part or record', () => {
  assert.deepEqual(safetyFocusFor(null, 'world-crisis'), { part: 'crisis' });
  assert.deepEqual(safetyFocusFor(null, null), { part: 'threat' });
  for (const [hash, focus] of [
    ['#world-containment/threat', { part: 'threat', recordId: undefined }],
    ['#world-containment/defender', { part: 'defender', recordId: undefined }],
    ['#world-containment/exposed-models', { part: 'models', recordId: undefined }],
    ['#world-containment/model/m-1', { part: 'models', recordId: 'm-1' }],
    ['#world-containment/model/m-1/assignments', { part: 'models', recordId: 'm-1', detail: 'assignments' }],
    ['#world-containment/faction/open-source', { part: 'factions', recordId: 'open-source' }],
  ] as const) {
    const target = resolveStudioHash(hash);
    assert.ok(target && 'intent' in target && target.intent?.kind === 'world-safety', hash);
    assert.deepEqual(safetyFocusFor({ intentId: 1, ...target.intent } as never, target.panel ?? null), focus, hash);
  }
  assert.deepEqual(resolveStudioHash('#world-crisis'), { screen: 'world', panel: 'world-crisis' });
  assert.deepEqual(resolveStudioHash('#world-governments/pacific'), { screen: 'world', panel: 'world-governments', intent: { kind: 'world-jurisdiction', jurisdictionId: 'pacific' } });
});

test('a locked Safety page explains what unlocks World and where to go next', () => {
  const game = createInitialState();
  // The Studio header states the rule once; the screen adds where the lab stands and the next step.
  const header = renderToStaticMarkup(<StudioWorkspaceHeader screen="world" panel="world-containment" projectTab="work" sections={getGameSectionVisibility(game, getGameView(game))}
    disabled={false} onNavigate={() => undefined} sectionScreens={STUDIO_SECTION_SCREENS} />).replaceAll('&#x27;', "'");
  assert.ok(header.includes(WORLD_UNLOCK_RULE));
  const html = safety(game).replaceAll('&#x27;', "'");
  assert.ok(!html.includes(WORLD_UNLOCK_RULE), 'the rule is not repeated below the header');
  assert.match(html, /You do not run an active campus yet/);
  assert.match(html, /href="#sites">Plan a campus/);
  assert.doesNotMatch(html, /safety-part/);
  // The shell's locked Jurisdictions workbench carries the same progress line.
  const locked = renderToStaticMarkup(<StudioLockedWorkbench title="Jurisdictions" reason={WORLD_UNLOCK_RULE} onResearch={() => undefined} onStudio={() => undefined}
    progress={<WorldUnlockProgress game={game} />} />).replaceAll('&#x27;', "'");
  assert.match(locked, /You do not run an active campus yet.*Plan a campus/);
});

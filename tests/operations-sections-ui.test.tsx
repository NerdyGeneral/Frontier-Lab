import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { WORLD_REGIONS } from '../src/content/industry/world-regions';
import { CHIP_GENERATION_RULES } from '../src/content/wave28-silicon';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { getStudioSection, getStudioSectionForPanel, resolveStudioHash } from '../src/core/studio-navigation';
import type { StudioIntent, StudioPanelId } from '../src/core/studio-tasks';
import { formatMoney } from '../src/core/math';
import { getChipView } from '../src/modules/chips';
import { getSupplyView } from '../src/modules/industry-supply';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { FabBatchOrder, FabBuildOrder } from '../src/ui/fab-workspace';
import { DEFAULT_MATERIALS_FOCUS, SILICON_PARTS, chipLadderSteps, materialsFocusFor, siliconRequestTarget, siliconTabFor } from '../src/ui/silicon-model';
import { DEFAULT_BUY_DRAFT, MaterialsBuyForm, MaterialsTable, materialsOptionalNote } from '../src/ui/silicon-materials';
import { ChipUpgradeLadder, RetireDesign, SiliconScreen } from '../src/ui/silicon-screen';
import { SITES_TABS, initialSitesScreenState, regionSummaries, sitesRequestState, sitesTabForFocus, withOverlay, withRegion, type SitesScreenState } from '../src/ui/sites-power-model';
import { DEFAULT_SITE_DRAFT, SiteOrderForm, SitesPowerScreen, SitesRegionMap, regionMarkerLine, type SiteDraft } from '../src/ui/sites-power-screen';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

type Element = ReactElement<Record<string, unknown>>;
const noAction = () => assert.fail('Reading these screens must not queue anything');
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element; return [element, ...elements(element.props.children)];
}
const name = (element: Element) => typeof element.type === 'function' ? element.type.name : element.type;
function find(node: unknown, predicate: (element: Element) => boolean, label = 'control') { const found = elements(node).find(predicate); assert.ok(found, 'Expected ' + label); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
const action = (node: unknown, label: string) => find(node, item => name(item) === 'ActionControl' && item.props.label === label, label);
const html = (node: unknown) => renderToStaticMarkup(node as ReactNode);
const text = (markup: string) => markup.replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

let lateCache: GameState | undefined, suppliedCache: GameState | undefined;
function late(): GameState {
  if (!lateCache) {
    const loaded = deserializePortableSave(readFileSync(new URL('./fixtures/expansion15-alpha143-act-iv-fab-queued.json', import.meta.url), 'utf8'));
    if (!loaded.ok) throw new Error(loaded.error);
    lateCache = loaded.state;
  }
  return structuredClone(lateCache);
}
/** The late lab after it researches regional supply and freight the normal way. */
function supplied(): GameState {
  if (!suppliedCache) {
    const lab = new NaturalBusinessCampaign(late(), 'operations-sections-supply');
    lab.founder('commercial'); lab.step().discover('SUP1').discover('FRT1');
    suppliedCache = lab.state;
  }
  return structuredClone(suppliedCache);
}
const screenProps = (game: GameState, section: 'sites-power' | 'silicon', requestedPanel: StudioPanelId | null = null, intent: StudioIntent | null = null) => ({
  game, view: getGameView(game, CONTENT), canAct: true, onQueue: noAction, section: getStudioSection(section), requestedPanel, intent, requestId: 1, paused: true, onOpenPanel: noAction,
});
const route = (hash: string) => { const target = resolveStudioHash(hash); assert.ok(target, hash); return target; };
/** The screen's own row of tabs, in order, with a star on the open one. */
const screenTabs = (markup: string) => {
  const row = markup.match(/<div class="develop-tabs screen-tabs[^"]*">.*?<\/div><\/div>/)?.[0] ?? '';
  return [...row.matchAll(/role="tab"[^>]*aria-selected="(true|false)"[^>]*>([^<]+)<\/button>/g)].map(match => (match[1] === 'true' ? '*' : '') + match[2].replace(/&amp;/g, '&'));
};
/** The parts behind the screen's tabs: each part's id, with a star on the one that shows. */
const screenParts = (markup: string) => [...markup.matchAll(/<section class="sites-section[^"]*" id="([a-z-]+)" role="tabpanel" aria-labelledby="([a-z-]+)"( hidden="")?>/g)].map(match => {
  assert.equal(match[2], match[1] + '-tab', 'Each part is labelled by its tab');
  return (match[3] ? '' : '*') + match[1];
});
const oneTabRow = (markup: string) => assert.equal((markup.match(/class="develop-tabs screen-tabs/g) ?? []).length, 1, 'One row of tabs for the screen');

/* ------------------------------------------------------------------ Sites & power */

test('the map shows all eight regions with a visible overlay switch, and switching overlay keeps the region', () => {
  const game = late(), summaries = regionSummaries(game);
  let state: SitesScreenState = withRegion(initialSitesScreenState(game), 'europe');
  const render = () => SitesRegionMap({ summaries, overlay: state.overlay, region: state.region, lawOpen: true,
    onOverlay: overlay => { state = withOverlay(state, overlay); }, onRegion: region => { state = withRegion(state, region); } });
  let map = render();
  const overlays = elements(map).filter(item => item.type === 'button' && !item.props['data-region']);
  assert.deepEqual(overlays.map(item => item.props.children), ['Sites', 'Energy', 'Law', 'Materials']);
  assert.equal(elements(map).filter(item => item.props['data-region']).length, WORLD_REGIONS.length);
  for (const overlay of ['Energy', 'Law', 'Materials', 'Sites']) {
    invoke(find(map, item => item.type === 'button' && item.props.children === overlay).props.onClick);
    map = render();
    assert.equal(state.region, 'europe', overlay + ' keeps the selected region');
    assert.equal(find(map, item => item.props['data-region'] === 'europe').props['aria-pressed'], true);
  }
  invoke(find(map, item => item.props['data-region'] === 'oceania').props.onClick);
  assert.equal(state.region, 'oceania'); assert.equal(state.overlay, 'sites');
  assert.doesNotMatch(text(html(map)), /north-america|facility-|expansion13/);
});

test('every old Sites & power panel id and deep link lands on the right overlay, region and row', () => {
  const game = late(), start = initialSitesScreenState(game);
  const site = 'facility-expansion13-act-iii-command-8';
  const rack = Object.values(game.slices.compute.racks).find(row => row.companyId === game.playerCompanyId && row.location === site)
    ?? Object.values(game.slices.compute.racks).find(row => row.companyId === game.playerCompanyId)!;
  const land = (hash: string) => {
    const target = route(hash);
    assert.equal(getStudioSectionForPanel(target.panel!)?.id, 'sites-power', hash + ' belongs to Sites & power');
    return sitesRequestState(game, start, target.panel, target.intent ?? null);
  };
  assert.deepEqual(pick(land('#world-map/europe')), { overlay: 'law', region: 'europe', expanded: null, problem: null });
  assert.equal(land('#world-map/atlantis').problem, 'That region is not on the map. Choose one of the eight regions.');
  assert.deepEqual(pick(land('#sites/' + site)), { overlay: 'sites', region: 'middle-east', expanded: site, problem: null });
  const rackLanding = land('#reliability/rack/' + rack.id);
  assert.equal(rackLanding.expanded, rack.location); assert.equal(rackLanding.highlight, 'rack:' + rack.id);
  assert.equal(land('#campus').expanded, 'facility-expansion13-factory-command-2');
  assert.equal(land('#energy').overlay, 'energy'); assert.equal(land('#world-map').overlay, 'law');
  for (const hash of ['#sites', '#infrastructure', '#reliability']) assert.equal(land(hash).overlay, 'sites', hash);
  assert.match(land('#sites/not-a-site').problem!, /not one of yours/);
  // Each link opens the tab that holds what it points at: the map, a region, energy and building under Map & regions; a site or rack row under Your sites and racks.
  const tabs: [string, string][] = [['#operations/sites-power', 'map'], ['#infrastructure', 'map'], ['#sites', 'map'], ['#world-map', 'map'], ['#world-map/europe', 'map'], ['#world-map/atlantis', 'map'], ['#energy', 'map'],
    ['#sites/' + site, 'table'], ['#sites/not-a-site', 'table'], ['#reliability', 'reliability'], ['#reliability/rack/' + rack.id, 'table'], ['#campus', 'table']];
  for (const [hash, tab] of tabs) assert.equal(sitesTabForFocus(land(hash).focus), tab, hash);
  assert.equal(land('#operations/sites-power').focus, null, 'Plain navigation stays at the top of the map');
  for (const [focus, tab] of [['map', 'map'], ['region', 'map'], ['energy', 'map'], ['build', 'map'], ['table', 'table'], [null, 'map']] as const) assert.equal(sitesTabForFocus(focus), tab, String(focus));
});
const pick = (state: SitesScreenState) => ({ overlay: state.overlay, region: state.region, expanded: state.expanded, problem: state.problem });

test('the materials overlay shows each region\'s kit price once supply research is done', () => {
  const before = late(), lockedLine = regionMarkerLine(regionSummaries(before).find(row => row.id === 'europe')!, 'materials', true);
  assert.equal(lockedLine, 'Prices after supply research');
  const game = supplied(), supply = getSupplyView(game, game.playerCompanyId), summaries = regionSummaries(game);
  for (const region of WORLD_REGIONS) {
    const kits = supply.markets.find(row => row.region === region.id && row.commodity === 'kits')!;
    assert.ok(regionMarkerLine(summaries.find(row => row.id === region.id)!, 'materials', true).includes(formatMoney(kits.unitCents)), region.name);
  }
});

test('a site order with Include materials shows three numbers and submits the choice both ways', () => {
  const game = supplied(), before = canonicalStateHash(game);
  let draft: SiteDraft = DEFAULT_SITE_DRAFT;
  const render = () => SiteOrderForm({ game, canAct: true, onQueue: noAction, region: 'europe', draft, onDraft: next => { draft = next; }, firstSite: false });
  let form = render();
  const markup = text(html(form));
  for (const label of ['Include materials', 'Price without materials', 'Materials cost', 'Net price']) assert.ok(markup.includes(label), label);
  assert.deepEqual(action(form, 'Reserve site').props.payload, { kind: 'start_facility', region: 'europe', includeMaterials: true });
  invoke(find(form, item => name(item) === 'IncludeMaterialsChoice').props.onChange, false);
  form = render();
  assert.equal(find(form, item => name(item) === 'IncludeMaterialsChoice').props.checked, false);
  assert.deepEqual(action(form, 'Reserve site').props.payload, { kind: 'start_facility', region: 'europe', includeMaterials: false });
  assert.match(text(html(form)), /Materials not included/);
  assert.equal(canonicalStateHash(game), before);
});

test('a new lab sees an intentional locked Sites & power screen with the map and a plain requirement', () => {
  const game = createInitialState(CONTENT), html1 = renderToStaticMarkup(<SitesPowerScreen {...screenProps(game, 'sites-power')} />);
  assert.match(html1, /Make your first sale to buy racks and build data centers/);
  assert.equal((html1.match(/data-region="/g) ?? []).length, WORLD_REGIONS.length);
  assert.match(text(html1), /Your compute is rented in the cloud/);
  assert.doesNotMatch(html1, /maintenance|Maintain/i);
  oneTabRow(html1);
  assert.deepEqual(screenTabs(html1), ['*Map & regions', 'Your sites and racks'], 'Electricity and model help get their tabs once they open');
  assert.deepEqual(screenParts(html1), ['*sites-map-section', 'sites-table-section']);
});

test('the late lab renders Sites & power as one row of tabs with every part mounted, and no internal ids in text', () => {
  const game = late(), markup = renderToStaticMarkup(<SitesPowerScreen {...screenProps(game, 'sites-power', 'sites', { kind: 'industry-site', siteId: 'facility-expansion13-act-iii-command-8' })} />);
  assert.match(markup, /id="sites-row-facility-expansion13-act-iii-command-8"/, 'The deep-linked row is expanded');
  assert.match(markup, /aria-sort="ascending"/);
  assert.doesNotMatch(text(markup), /facility-expansion13|chip-2aa|fab-expansion13/);
  oneTabRow(markup);
  assert.deepEqual(screenTabs(markup), ['Map & regions', '*Your sites and racks · 3', 'Capacity & upkeep', 'Electricity', 'Model help'], 'A link to a site opens the tab that holds its row');
  assert.deepEqual(screenParts(markup), SITES_TABS.map(tab => (tab.id === 'table' ? '*' : '') + tab.panel), 'The other parts stay mounted behind their tabs');
  const order = ['id="sites-map-section"', 'id="sites-power-map"', 'id="sites-region-detail"', 'id="sites-energy"', 'id="sites-build-form"', 'id="sites-table-section"', 'id="sites-row-', 'id="sites-electricity"', 'id="sites-model-help"'].map(id => markup.indexOf(id));
  assert.ok(order.every(index => index > 0), 'Every link target is still on the page');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'The map, the region, energy and the build form sit under Map & regions; the row sits under Your sites and racks');
  for (const [id, heading] of [['sites-map', 'Map &amp; regions'], ['sites-table', 'Your sites and racks'], ['sites-electricity', 'Electricity'], ['sites-slots', 'Model help']]) {
    assert.ok(markup.includes('<h3 id="' + id + '-heading" class="visually-hidden">' + heading + '</h3>'), heading + ' repeats its tab, so only screen readers get it');
  }
  for (const label of ['Build a site here', 'Buy a GPU rack', 'Power and cooling', 'Sign energy contract', 'Seasonal forecast', 'Electricity bills', 'Capacity planner', 'Grid dispatcher']) assert.ok(text(markup).includes(label), label);
  const home = renderToStaticMarkup(<SitesPowerScreen {...screenProps(game, 'sites-power', 'infrastructure')} />);
  assert.deepEqual(screenTabs(home), ['*Map & regions', 'Your sites and racks · 3', 'Capacity & upkeep', 'Electricity', 'Model help'], 'Plain navigation opens on the map');
  const reliability = renderToStaticMarkup(<SitesPowerScreen {...screenProps(game, 'sites-power', 'reliability')} />);
  assert.ok(screenParts(reliability).includes('*sites-reliability'));
  assert.match(reliability, /Maintenance included in upkeep/);
  assert.match(reliability, /Hardware records/);
  const energy = renderToStaticMarkup(<SitesPowerScreen {...screenProps(game, 'sites-power', 'energy')} />);
  assert.equal(screenTabs(energy)[0], '*Map & regions', 'The energy contract is in the region detail under Map & regions');
  assert.match(energy, /aria-pressed="true">Energy</);
});

/* ------------------------------------------------------------------ Silicon */

test('every old Silicon panel id and deep link lands on the right part', () => {
  const cases: [string, string | null][] = [['#chips', 'designs'], ['#chips/fabs', 'fabs'], ['#chips/licensing', 'licensing'], ['#fabs', 'fabs'],
    ['#fabs/fab-a/batch/batch-b', 'fabs'], ['#supply-chain', 'materials'], ['#supply-chain/markets/europe/kits', 'materials'], ['#supply-chain/freight/ship-1', 'materials']];
  for (const [hash, part] of cases) {
    const target = route(hash);
    assert.equal(getStudioSectionForPanel(target.panel!)?.id, 'silicon', hash);
    assert.equal(siliconRequestTarget(target.panel, target.intent ?? null), part, hash);
  }
  // Each link opens the tab that holds its target; licensing sits under Sales & licensing.
  const all = SILICON_PARTS.map(part => part.id);
  const tabs: [string, string][] = [['#operations/silicon', 'designs'], ['#chips', 'designs'], ['#chips/fabs', 'fabs'], ['#chips/licensing', 'sales'], ['#fabs', 'fabs'], ['#fabs/fab-a/batch/batch-b', 'fabs'],
    ['#supply-chain', 'materials'], ['#supply-chain/freight/ship-1', 'materials']];
  for (const [hash, tab] of tabs) { const target = route(hash); assert.equal(siliconTabFor(siliconRequestTarget(target.panel, target.intent ?? null), all), tab, hash); }
  assert.equal(siliconTabFor(null, all), 'designs', 'Plain navigation opens the first tab');
  assert.equal(siliconTabFor('licensing', ['designs', 'fabs', 'materials']), 'designs', 'Before chips are researched a licensing link lands on the lock note');
  const market = route('#supply-chain/stock/east-asia/substrate');
  assert.deepEqual(materialsFocusFor(market.intent ?? null, DEFAULT_MATERIALS_FOCUS), { region: 'east-asia', commodity: 'substrate', shipmentId: null, view: 'stock' });
  const freight = route('#supply-chain/freight/ship-1');
  assert.equal(materialsFocusFor(freight.intent ?? null, DEFAULT_MATERIALS_FOCUS).shipmentId, 'ship-1');
});

test('the upgrade ladder shows generations 1 to 5 with each step\'s cost and gain', () => {
  const steps = chipLadderSteps(1, 5);
  assert.deepEqual(steps.map(step => step.generation), [1, 2, 3, 4, 5]);
  assert.deepEqual(steps.map(step => step.state), ['current', 'next', 'later', 'later', 'later']);
  for (const step of steps.slice(1)) {
    assert.equal(step.designFeeCents, CHIP_GENERATION_RULES.steps[step.generation as 2].designFeeCents);
    assert.ok(step.gains!.memory && step.gains!.throughput && step.gains!.efficiency);
  }
  assert.deepEqual(chipLadderSteps(2, 2).map(step => step.state), ['reached', 'current', 'research', 'research', 'research']);
});

test('a generation 5 chip blocks the next upgrade with the plain reason, and retire works only for an unused upgrade', () => {
  const game = late(), design = Object.values(game.slices.compute.chipDesigns).find(row => row.companyId === game.playerCompanyId)!;
  const original = getChipView(game);
  const originalDesign = original.designs.find(row => row.id === design.id)!;
  const ladder = ChipUpgradeLadder({ game, canAct: true, onQueue: noAction, generation: 1, unlockedGeneration: original.successor.unlockedGeneration,
    parent: original.successor.parents.find(row => row.id === design.id), draft: { name: 'Next', improvement: 'memory' }, onDraft: noAction });
  assert.equal(elements(ladder).filter(item => item.type === 'li').length, 5);
  assert.match(text(html(RetireDesign({ game, canAct: true, onQueue: noAction, design: originalDesign, parent: original.successor.parents[0] }))), /only upgraded designs can be retired/);

  const topped = late(), record = topped.slices.compute.chipDesigns[design.id];
  record.successor = { generation: 5, parentDesignId: 'retired-parent', parentFingerprint: 'test', improvement: 'memory', lineage: ['memory', 'throughput', 'efficiency', 'memory'] };
  const chips = getChipView(topped), parent = chips.successor.parents.find(row => row.id === design.id)!, view = chips.designs.find(row => row.id === design.id)!;
  const top = ChipUpgradeLadder({ game: topped, canAct: true, onQueue: noAction, generation: 5, unlockedGeneration: chips.successor.unlockedGeneration, parent, draft: { name: 'Gen 6', improvement: 'memory' }, onDraft: noAction });
  assert.match(text(html(top)), /Generation 5 is the highest there is\./);
  assert.ok(!elements(top).some(item => name(item) === 'ActionControl'), 'No funding control past the top');
  const retire = RetireDesign({ game: topped, canAct: true, onQueue: noAction, design: view, parent: { ...parent, retirable: true } }) as Element;
  assert.equal(name(retire), 'ActionControl');
  assert.deepEqual(retire.props.payload, { kind: 'retire_chip_design', designId: design.id });
  assert.match(text(html(RetireDesign({ game: topped, canAct: true, onQueue: noAction, design: view, parent: { ...parent, retirable: false } }))), /must be unused/);
});

test('the late lab shows Silicon as one row of tabs with every part mounted, a design table and observer-safe actions', () => {
  const game = late(), before = canonicalStateHash(game);
  const markup = renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon', 'chips', { kind: 'industry-chip-view', view: 'fabs' })} />);
  oneTabRow(markup);
  assert.deepEqual(screenTabs(markup), ['Chip designs', 'Model fit & fast fabric', 'Sales & licensing', '*Fabs', 'Materials', 'Model help'], 'A link to the fabs opens the Fabs tab');
  assert.deepEqual(screenParts(markup), SILICON_PARTS.map(part => (part.id === 'fabs' ? '*' : '') + part.anchor), 'The other parts stay mounted behind their tabs');
  for (const part of SILICON_PARTS) assert.ok(markup.includes('<h3 id="' + part.anchor + '-heading" class="visually-hidden">' + part.label.replace(/&/g, '&amp;') + '</h3>'), part.label + ' repeats its tab, so only screen readers get it');
  const at = (needle: string) => { const index = markup.indexOf(needle); assert.ok(index > 0, needle); return index; };
  const order = ['id="silicon-designs"', '<caption>Your chip designs</caption>', 'New design', 'aria-label="Upgrade ladder"', 'id="silicon-new-design-heading"', '<h4>Production</h4>', 'id="silicon-fit"', 'Chip and model fit', '<h4>Fast fabric</h4>',
    'id="silicon-sales"', '<h4>Customer orders</h4>', 'Accelerator sales', 'id="silicon-licensing"', 'id="silicon-fabs"', 'Fabrication lines and orders', 'id="silicon-materials"', 'id="silicon-freight"', 'id="silicon-help"', 'Design co-pilot'].map(at);
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'Every block of the old page sits under the tab that names it');
  const licensing = renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon', 'chips', { kind: 'industry-chip-view', view: 'licensing' })} />);
  assert.equal(screenTabs(licensing).find(tab => tab.startsWith('*')), '*Sales & licensing', 'A licensing link opens the tab that holds licensing');
  assert.equal(screenTabs(renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon', 'supply-chain')} />)).find(tab => tab.startsWith('*')), '*Materials');
  assert.match(markup, /<caption>Your chip designs<\/caption>/);
  assert.match(markup, /aria-label="Upgrade ladder"/, 'The chosen design keeps its ladder mounted among its views');
  assert.match(markup, /<button[^>]*aria-pressed="true"[^>]*aria-controls="silicon-design-detail"/, 'The first design is chosen, and its row names the detail it controls');
  assert.doesNotMatch(markup.slice(at('id="silicon-designs"'), at('id="silicon-fit"')), /role="tab(list)?"/, 'No tabs inside the Chip designs tab');
  assert.match(markup, /id="silicon-licensing"/);
  const fabViews = [...markup.slice(at('id="silicon-fabs"'), at('id="silicon-materials"')).matchAll(/<button[^>]*role="tab"[^>]*>(.*?)<\/button>/g)].map(match => text(match[1]));
  assert.deepEqual(fabViews, ['Overview', 'Yield controller', 'Automation', 'Qualification & robot program', 'Economics', 'History'], 'An opened fab keeps one row of views; each model slot and the qualification test have their own');
  assert.match(text(markup), /Materials are optional\./);
  assert.doesNotMatch(text(markup), /chip-2aa96072|fab-expansion13|facility-expansion13/);
  const observer = renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon')} canAct={false} />);
  assert.equal(screenTabs(observer)[0], '*Chip designs', 'Plain navigation opens the first tab');
  for (const kind of ['order_chip_batch', 'start_chip_design']) {
    const button = [...observer.matchAll(/<button\b[^>]*>/g)].find(match => match[0].includes('data-studio-review="' + kind + '"'));
    assert.ok(button, kind); assert.match(button[0], /disabled=""/);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('a new lab sees each locked Silicon part with its requirement', () => {
  const game = createInitialState(CONTENT), raw = renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon')} />), markup = text(raw);
  oneTabRow(raw);
  assert.deepEqual(screenTabs(raw), ['*Chip designs', 'Fabs', 'Materials'], 'Fit, sales and model help get their tabs once chips are researched');
  assert.deepEqual(screenParts(raw), ['*silicon-designs', 'silicon-fabs', 'silicon-materials']);
  const linked = renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon', 'chips', { kind: 'industry-chip-view', view: 'licensing' })} />);
  assert.equal(screenTabs(linked)[0], '*Chip designs', 'A licensing link lands on the lock note until chips are researched');
  assert.match(markup, /Not open yet\. Research Chip feasibility to design your own chips/);
  assert.match(markup, /Not open yet\. Research Owned fabrication to build a fab/);
  assert.match(markup, /Research Regional supply markets to buy materials ahead/);
  assert.ok(markup.includes(materialsOptionalNote()));
  assert.match(materialsOptionalNote(), /1\.5× its base value off the price, up to 50% of the order/);
});

test('Materials shows every region\'s prices and buys ahead with the exact quantity', () => {
  const game = supplied(), view = getSupplyView(game, game.playerCompanyId);
  const table = html(MaterialsTable({ view, region: 'europe', highlight: 'kits', onSelect: noAction }));
  for (const market of view.markets) assert.ok(table.includes(formatMoney(market.unitCents)), market.region + ' ' + market.commodity);
  let draft = DEFAULT_BUY_DRAFT;
  const render = () => MaterialsBuyForm({ game, canAct: true, onQueue: noAction, region: 'europe', draft, onDraft: next => { draft = next; } });
  invoke(find(render(), item => item.type === 'button' && item.props.children === 'Fabrication substrate').props.onClick);
  invoke(find(render(), item => item.type === 'input').props.onChange, { target: { value: '40' } });
  assert.deepEqual(action(render(), 'Buy in Europe').props.payload, { kind: 'buy_materials', region: 'europe', commodity: 'substrate', quantity: 40, useContract: false });
});

test('fab build and fab batch orders show the materials choice and submit it both ways', () => {
  const game = supplied(), owner = game.playerCompanyId;
  const fab = Object.values(game.slices.industry.fabs).find(row => row.companyId === owner && row.status === 'active')!;
  const design = Object.values(game.slices.compute.chipDesigns).find(row => row.companyId === owner && row.status === 'validated')!;
  let include = true;
  const batch = () => FabBatchOrder({ game, canAct: true, onQueue: noAction, fab, draft: { designId: design.id, location: 'colocation', racks: 1 }, includeMaterials: include,
    onDraft: noAction, onIncludeMaterials: value => { include = value; }, previewActive: false });
  assert.match(text(html(batch())), /Price without materials.*Materials cost.*Net price/);
  assert.equal((action(batch(), 'Order fab batch').props.payload as CommandPayload & { includeMaterials: boolean }).includeMaterials, true);
  invoke(find(batch(), item => name(item) === 'IncludeMaterialsChoice').props.onChange, false);
  assert.deepEqual(action(batch(), 'Order fab batch').props.payload, { kind: 'order_fab_batch', fabId: fab.id, designId: design.id, location: 'colocation', racks: 1, includeMaterials: false });

  const site = Object.values(game.slices.compute.facilities).find(row => row.companyId === owner && row.status === 'active')!;
  let includeBuild = true;
  const build = () => FabBuildOrder({ game, canAct: true, onQueue: noAction, draft: { type: 'pilot', name: 'Second line', siteId: site.id }, includeMaterials: includeBuild,
    onDraft: noAction, onIncludeMaterials: value => { includeBuild = value; } });
  assert.match(text(html(build())), /Include materials/);
  assert.equal((action(build(), 'Build a fab').props.payload as CommandPayload & { includeMaterials: boolean }).includeMaterials, true);
  invoke(find(build(), item => name(item) === 'IncludeMaterialsChoice').props.onChange, false);
  assert.deepEqual(action(build(), 'Build a fab').props.payload, { kind: 'build_fab', type: 'pilot', name: 'Second line', siteId: site.id, includeMaterials: false });
});

test('site automation uses the selected region, rack type, count and cash reserve only when opted in', () => {
  const game = supplied();
  const draft = { ...DEFAULT_SITE_DRAFT, autoBuild: true, hardwareId: 'training', racks: 3, reserve: '12000' };
  const form = SiteOrderForm({ game, canAct: true, onQueue: noAction, region: 'europe', draft, onDraft: noAction, firstSite: false });
  assert.deepEqual(action(form, 'Reserve & auto-build').props.payload, {
    kind: 'start_facility', region: 'europe', includeMaterials: true,
    autoBuild: { hardwareId: 'training', target: 3, reserveCents: 1_200_000 },
  });
  assert.match(text(html(form)), /3 new racks/);
});

test('sizing a site keeps the rack order unchanged until the suggestion is accepted', () => {
  const game = supplied();
  let draft: SiteDraft = {...DEFAULT_SITE_DRAFT, autoBuild:true, racks:3};
  const render = () => SiteOrderForm({game, canAct:true, onQueue:noAction, region:'europe', draft, onDraft:d=>{draft=d;}, firstSite:false});
  const enter = (value:string) => invoke(find(render(), item=>item.props.placeholder==='Optional').props.onChange,{target:{value}});
  enter('999999');
  assert.match(text(html(render())), /Target unavailable/);
  enter('1');
  assert.equal(draft.racks,3);
  invoke(find(render(),item=>name(item)==='button'&&item.props.children==='Use 1 rack').props.onClick);
  assert.equal(draft.racks,1);
  assert.equal(draft.targetCU,'1');
  const order = action(render(),'Reserve & auto-build').props.payload;
  assert.deepEqual(order,{kind:'start_facility',region:'europe',includeMaterials:true,autoBuild:{hardwareId:'general',target:1,reserveCents:500000}});
});

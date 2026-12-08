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
import { DEFAULT_MATERIALS_FOCUS, chipLadderSteps, materialsFocusFor, siliconRequestTarget } from '../src/ui/silicon-model';
import { DEFAULT_BUY_DRAFT, MaterialsBuyForm, MaterialsTable, materialsOptionalNote } from '../src/ui/silicon-materials';
import { ChipUpgradeLadder, RetireDesign, SiliconScreen } from '../src/ui/silicon-screen';
import { initialSitesScreenState, regionSummaries, sitesRequestState, withOverlay, withRegion, type SitesScreenState } from '../src/ui/sites-power-model';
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
});

test('the late lab renders the whole Sites & power screen with its table and no internal ids in text', () => {
  const game = late(), markup = renderToStaticMarkup(<SitesPowerScreen {...screenProps(game, 'sites-power', 'sites', { kind: 'industry-site', siteId: 'facility-expansion13-act-iii-command-8' })} />);
  assert.match(markup, /id="sites-row-facility-expansion13-act-iii-command-8"/, 'The deep-linked row is expanded');
  assert.match(markup, /aria-sort="ascending"/);
  assert.doesNotMatch(text(markup), /facility-expansion13|chip-2aa|fab-expansion13/);
  assert.doesNotMatch(markup, /maintenance/i);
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

test('the late lab shows one Silicon page with three parts, a design table and observer-safe actions', () => {
  const game = late(), before = canonicalStateHash(game);
  const markup = renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon', 'chips', { kind: 'industry-chip-view', view: 'fabs' })} />);
  for (const heading of ['Chip designs', 'Fabs', 'Materials']) assert.match(markup, new RegExp('<h3 id="silicon-[a-z]+-heading">' + heading + '</h3>'));
  assert.match(markup, /<caption>Your chip designs<\/caption>/);
  assert.match(markup, /aria-label="Upgrade ladder"/, 'A single design opens with its ladder');
  assert.match(markup, /id="silicon-licensing"/);
  assert.match(text(markup), /Materials are optional\./);
  assert.doesNotMatch(text(markup), /chip-2aa96072|fab-expansion13|facility-expansion13/);
  const observer = renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon')} canAct={false} />);
  for (const kind of ['order_chip_batch', 'start_chip_design']) {
    const button = [...observer.matchAll(/<button\b[^>]*>/g)].find(match => match[0].includes('data-studio-review="' + kind + '"'));
    assert.ok(button, kind); assert.match(button[0], /disabled=""/);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('a new lab sees each locked Silicon part with its requirement', () => {
  const game = createInitialState(CONTENT), markup = text(renderToStaticMarkup(<SiliconScreen {...screenProps(game, 'silicon')} />));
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

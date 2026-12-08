import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { DATA_CATALOG } from '../src/content/wave2-lab';
import { advanceWeek, canonicalStateHash, createInitialState, getGameView, submitCommand } from '../src/core/index';
import { getUiCommandPreview } from '../src/ui/command-preview';
import { DataPanel } from '../src/ui/data-workspace';
import type { StudioDataSelection } from '../src/ui/studio-interaction-context';
import { StudioDataSelectionProvider } from '../src/ui/studio-interaction-context';
import { withManualStaffing } from './fixtures/player-only';

type Element = ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => unknown;
const noAction = () => assert.fail('Inspection must not submit a game command.');
function elements(node: unknown): Element[] { if (Array.isArray(node)) return node.flatMap(elements); if (!React.isValidElement(node)) return []; const element = node as Element; return [element, ...elements(element.props.children)]; }
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected a production data control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function child(node: unknown, component: string) { const item = find(node, element => name(element) === component); return (item.type as Component)(item.props); }
function tab(node: unknown, label: string, value: string) { invoke(find(node, element => name(element) === 'WorkspaceTabs' && element.props.label === label).props.onChange, value); }
function search(node: unknown, value: string) { invoke(find(node, element => element.type === 'input' && element.props.type === 'search').props.onChange, { target: { value } }); }
function choose(node: unknown, id: string) { invoke(find(node, element => element.props['data-data-choice'] === id).props.onClick); }
function markup(node: unknown) { return renderToStaticMarkup(node as React.ReactNode); }
function selected(node: unknown) { return child(node, elements(node).some(element => name(element) === 'SelectedPacket') ? 'SelectedPacket' : 'SelectedCatalogItem'); }
function action(node: unknown) { const body = elements(node).some(element => name(element) === 'PacketAction') ? child(node, 'PacketAction') : node; return find(body, element => name(element) === 'ActionControl'); }
function improve(node: unknown, value: string) { invoke(find(child(selected(node), 'QualityTools'), element => element.type === 'select').props.onChange, { target: { value } }); }

// Adapt only the production hook owner's retained frame and navigation input.
// All selectors, view handlers and engine-backed action quotes stay real.
function retainedData(initialGame: GameState, initialIntent: StudioDataSelection | null = null) {
  let game = initialGame, intent = initialIntent, index = 0, changed = false;
  const slots: unknown[] = [];
  const hooks = { ...React, useEffect: () => undefined, useRef: (initial: unknown) => hooks.useState(() => ({ current: initial }))[0], useState: (initial: unknown): [unknown, (value: unknown) => void] => {
    const slot = index++; if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
    return [slots[slot], (value: unknown) => { const next = typeof value === 'function' ? value(slots[slot]) : value; if (!Object.is(next, slots[slot])) { slots[slot] = next; changed = true; } }];
  } };
  const file = new URL('../src/ui/data-workspace.tsx', import.meta.url), require = createRequire(file);
  const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as { DataPanel?: Component } };
  new Function('require', 'module', 'exports', source)((id: string) => id === 'react' ? hooks : id === './studio-interaction-context' ? { useStudioDataSelection: () => intent, useStudioTaskActions: () => null } : require(id), module, module.exports);
  return { game: (next: GameState) => { game = next; }, intent: (next: StudioDataSelection) => { intent = next; }, render: () => {
    for (let pass = 0; pass < 15; pass++) { index = 0; changed = false; const body = module.exports.DataPanel!({ game, view: getGameView(game), canAct: true, onQueue: noAction }); if (!changed) return body; }
    assert.fail('One-shot data navigation must settle.');
  } };
}

function populated() {
  const game = createInitialState();
  // UI-only library rows use the real catalog shapes; these are never submitted
  // as fabricated purchase receipts or used to prove paid gameplay.
  for (const item of DATA_CATALOG) game.slices.data.packets['display-' + item.id] = { ...structuredClone(item), id: 'display-' + item.id, catalogId: item.id, companyId: game.playerCompanyId, sourceIds: [item.id], prepared: true, readyUnits: item.rawUnits };
  return game;
}

test('catalog and library are bounded, flat, and preserve every source across their pages', () => {
  const opening = markup(retainedData(createInitialState()).render());
  assert.doesNotMatch(opening, /aria-label="(?:Previous|Next) library datasets"/);
  assert.match(opening, /1 result/);
  const game = populated(), before = canonicalStateHash(game), ui = retainedData(game);
  for (const area of ['library', 'catalog']) {
    let body = ui.render(); tab(body, 'Data workspace', area); body = ui.render();
    const seen = new Set<string>();
    for (;;) {
      const choices = elements(body).filter(element => element.props['data-data-choice']);
      assert.ok(choices.length <= 4); choices.forEach(element => seen.add(element.props['data-data-choice'] as string));
      const html = markup(body); assert.doesNotMatch(html, /<details\b|<summary\b|aria-expanded=/);
      assert.equal([...html.matchAll(/data-selected-(?:packet|catalog)="/g)].length, 1);
      const pager = child(body, 'DataPager'), next = find(pager, element => element.type === 'button' && String(element.props['aria-label']).startsWith('Next '));
      if (next.props.disabled) break; invoke(next.props.onClick); body = ui.render();
    }
    assert.deepEqual([...seen].sort(), (area === 'catalog' ? DATA_CATALOG.map(item => item.id) : Object.values(game.slices.data.packets).filter(item => item.companyId === game.playerCompanyId || item.id === CONTENT.starterData.id).map(item => item.id)).sort());
  }
  assert.equal(canonicalStateHash(game), before);
});

test('catalog search, page and exact acquisition survive switching areas and a fresh game state', () => {
  const game = createInitialState(), ui = retainedData(game, { intentId: 1, view: 'catalog' });
  let body = ui.render(); search(body, '  reasoning  '); body = ui.render(); choose(body, 'advanced-reasoning-1');
  body = ui.render(); const payload = action(selected(body)).props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'buy_data', catalogId: 'advanced-reasoning-1' });
  assert.equal([...markup(body).matchAll(/data-skill="/g)].length, 7);
  assert.match(markup(body), /data-skill="reasoning"><dt>Reasoning<\/dt><dd>100%/);
  assert.match(markup(body), /Source permissions/);
  assert.doesNotMatch(markup(body), /Catalog source details|Core skills|Advanced skills/);
  search(body, 'no matching source'); body = ui.render();
  assert.match(markup(body), /Selected item kept in view outside this search/);
  assert.deepEqual(action(selected(body)).props.payload, payload);
  tab(body, 'Data workspace', 'library'); body = ui.render(); tab(body, 'Data workspace', 'catalog');
  const advanced = advanceWeek(game, CONTENT); assert.ok(advanced.accepted); ui.game(advanced.state); body = ui.render();
  assert.equal(find(body, element => element.type === 'input').props.value, 'no matching source');
  assert.equal(find(body, element => name(element) === 'SelectedCatalogItem').props.item && (find(body, element => name(element) === 'SelectedCatalogItem').props.item as { id: string }).id, 'advanced-reasoning-1');
  assert.match(markup(body), /data-skill="reasoning"><dt>Reasoning<\/dt><dd>100%/);
  search(body, ''); body = ui.render(); invoke(find(child(body, 'DataPager'), element => element.props['aria-label'] === 'Next catalog datasets').props.onClick);
  body = ui.render(); tab(body, 'Data workspace', 'library'); body = ui.render(); tab(body, 'Data workspace', 'catalog'); body = ui.render();
  assert.equal(find(body, element => name(element) === 'DataPager').props.page, 1);
  assert.deepEqual(action(selected(body)).props.payload, payload);
});

test('one-shot exact dataset navigation never substitutes a missing or foreign packet and retains per-item quality choices', () => {
  const game = populated(), ui = retainedData(game, { intentId: 1, packetId: 'display-specialist-coding-1' });
  let body = ui.render(); tab(selected(body), 'Dataset details', 'quality'); body = ui.render();
  improve(body, 'deduplication'); body = ui.render();
  const originalSelection = find(body, element => name(element) === 'SelectedPacket').props.selection;
  choose(body, CONTENT.starterData.id); body = ui.render();
  assert.equal((find(body, element => name(element) === 'SelectedPacket').props.packet as { id: string }).id, CONTENT.starterData.id);
  search(body, 'coding'); body = ui.render(); choose(body, 'display-specialist-coding-1'); body = ui.render();
  assert.deepEqual(find(body, element => name(element) === 'SelectedPacket').props.selection, originalSelection);
  game.slices.data.packets.foreign = { ...structuredClone(CONTENT.starterData), id: 'foreign', name: 'Private foreign packet', companyId: 'another-company' };
  for (const id of ['missing', 'foreign']) {
    ui.intent({ intentId: id === 'missing' ? 2 : 3, packetId: id }); body = ui.render();
    const html = markup(body); assert.match(html, /This dataset is unavailable/);
    assert.doesNotMatch(html, /data-selected-packet|data-studio-review="prepare_data"|Private foreign packet/);
  }
});

test('flat quality tasks retain authoritative curation, installation, cleanup and preparation gates', () => {
  const game = populated(), packetId = 'display-specialist-coding-1', ui = retainedData(game, { intentId: 1, packetId });
  let body = ui.render(); tab(selected(body), 'Dataset details', 'quality'); body = ui.render();
  const curate = action(selected(body)); assert.deepEqual(curate.props.payload, { kind: 'curate_data', packetId });
  const quote = getUiCommandPreview(game, curate.props.payload as CommandPayload, CONTENT);
  assert.equal(quote.accepted, false);
  // The reason is the engine's, with the discovery named and its id left out.
  assert.ok(markup(body).includes(quote.reason!.message.replace(/ \([A-Z]\d+[A-Z]?\)/g, '')));
  improve(body, 'deduplication'); body = ui.render();
  assert.deepEqual(action(selected(body)).props.payload, { kind: 'start_system_rollout', method: 'deduplication' });
  assert.match(markup(body), /Future training-work saving/); assert.match(markup(body), /Open research pathways/);
  assert.doesNotMatch(markup(body), /<details\b|<summary\b/);
  const discovered = structuredClone(game); discovered.slices.research.completedByCompany[game.playerCompanyId].push('R2A'); ui.game(discovered); body = ui.render();
  const installQuote = getUiCommandPreview(discovered, action(selected(body)).props.payload as CommandPayload, CONTENT);
  assert.equal(installQuote.accepted, true); assert.ok(markup(body).includes(installQuote.summary));
  tab(selected(body), 'Dataset details', 'sources'); body = ui.render();
  assert.match(markup(body), /Hosted use/); assert.match(markup(body), /Weight distribution/); assert.match(markup(body), /Feedback reuse/);
});

test('dataset Details presents all seven exact skill coverages with flat task views', () => {
  const game = createInitialState(), ui = retainedData(game), body = ui.render(), item = selected(body);
  const tabs = find(item, element => name(element) === 'WorkspaceTabs');
  assert.deepEqual(tabs.props.items, [{ id: 'overview', label: 'Details' }, { id: 'quality', label: 'Improve' }, { id: 'sources', label: 'Sources' }, { id: 'compare', label: 'Compare' }]);
  const html = markup(body), packet = game.slices.data.packets[CONTENT.starterData.id];
  const skills = { ...packet.coverageBps, reasoning: packet.advancedCoverageBps?.reasoning ?? 0, longContext: packet.advancedCoverageBps?.longContext ?? 0, multimodal: packet.advancedCoverageBps?.multimodal ?? 0 };
  assert.equal([...html.matchAll(/data-skill="/g)].length, 7);
  for (const [domain, value] of Object.entries(skills)) assert.match(html, new RegExp('data-skill="' + domain + '"><dt>[^<]+</dt><dd>' + value / 100 + '%'));
  assert.match(html, /not a trained model score/);
  assert.doesNotMatch(html, /Core skills|Advanced skills|data-skills-tab/);
  assert.equal([...html.matchAll(/role="tablist"/g)].length, 2);
  for (const [panel] of html.matchAll(/<div\b[^>]*role="tabpanel"[^>]*>/g)) assert.match(panel, /tabindex="0"/);
});

test('Sources keeps permissions beside paged exact lineage and retains its page across tasks and datasets', () => {
  const game = createInitialState(), packetId = 'display-combined-source';
  const sourceIds = DATA_CATALOG.slice(0, 7).map(item => item.id).sort();
  // An authored display fixture exercises source selection, not paid acquisition.
  game.slices.data.packets[packetId] = { ...structuredClone(CONTENT.starterData), id: packetId, name: 'Combined source display', companyId: game.playerCompanyId, sourceIds, prepared: true, readyUnits: CONTENT.starterData.rawUnits };
  const before = canonicalStateHash(game), ui = retainedData(game, { intentId: 1, packetId });
  let body = ui.render(); tab(selected(body), 'Dataset details', 'sources'); body = ui.render();
  const seen = new Set<string>();
  for (;;) {
    const sources = child(selected(body), 'PacketSources');
    const ids = elements(sources).filter(element => element.props['data-source-id']).map(element => element.props['data-source-id'] as string);
    assert.ok(ids.length <= 3); ids.forEach(id => seen.add(id));
    const html = markup(sources);
    assert.match(html, /Hosted use/); assert.match(html, /Weight distribution/); assert.match(html, /Feedback reuse/);
    assert.doesNotMatch(html, /role="tablist"|<details\b/);
    const next = find(child(sources, 'DataPager'), element => element.props['aria-label'] === 'Next data sources');
    if (next.props.disabled) break;
    invoke(next.props.onClick); body = ui.render();
  }
  assert.deepEqual([...seen], sourceIds);
  tab(selected(body), 'Dataset details', 'quality'); body = ui.render(); improve(body, 'deduplication'); body = ui.render();
  tab(selected(body), 'Dataset details', 'overview'); body = ui.render();
  choose(body, CONTENT.starterData.id); body = ui.render(); choose(body, packetId); body = ui.render();
  tab(body, 'Data workspace', 'catalog'); body = ui.render(); tab(body, 'Data workspace', 'library'); body = ui.render();
  tab(selected(body), 'Dataset details', 'sources'); body = ui.render();
  assert.deepEqual(find(body, element => name(element) === 'SelectedPacket').props.selection, { detail: 'sources', quality: 'deduplication', sourcePage: 2 });
  assert.deepEqual(elements(child(selected(body), 'PacketSources')).filter(element => element.props['data-source-id']).map(element => element.props['data-source-id']), [sourceIds[6]]);
  assert.equal(canonicalStateHash(game), before);
});

test('queued and running preparation keep one validated current action plus real progress and staffing blockers', () => {
  const opening = withManualStaffing(createInitialState()); opening.slices.company.founderAssignments[opening.playerCompanyId].data = 0;
  const queued = submitCommand(opening, { kind: 'prepare_data', packetId: CONTENT.starterData.id }, CONTENT, 'data-workspace-pausing'); assert.ok(queued.accepted);
  const ui = retainedData(queued.state); let body = ui.render(), html = markup(body);
  assert.match(html, /Queued for Week 1/); assert.match(html, /Waiting for Data points/);
  const advanced = advanceWeek(queued.state, CONTENT); assert.ok(advanced.accepted); ui.game(advanced.state); body = ui.render(); html = markup(body);
  assert.equal([...html.matchAll(/data-studio-review="(?!set_dataset_archived)[^"]+"/g)].length, 1);
  const currentAction = action(selected(body)).props.payload as CommandPayload;
  assert.equal(currentAction.kind, 'set_job_paused'); assert.equal(getUiCommandPreview(advanced.state, currentAction, CONTENT).accepted, true);
  assert.match(html, /0 of 40 Data points complete/); assert.match(html, /This project needs Data points to continue/);
  const paused = submitCommand(advanced.state, currentAction, CONTENT, 'data-workspace-pause'); assert.ok(paused.accepted);
  const next = advanceWeek(paused.state, CONTENT); assert.ok(next.accepted); ui.game(next.state); body = ui.render();
  assert.match(markup(body), /Preparation paused/); assert.match(markup(body), /Resume data preparation/);
});

test('archive and restore keep the exact selected dataset and expose both pending dates', () => {
  const game = createInitialState(), packetId = CONTENT.starterData.id, ui = retainedData(game);
  const browser = (node: unknown, label: string) => find(node, item => item.type === 'button' && item.props.children === label);
  const archiveAction = (node: unknown) => find(child(selected(node), 'PacketAction'), item =>
    name(item) === 'ActionControl' && (item.props.payload as CommandPayload | null)?.kind === 'set_dataset_archived');
  let body = ui.render();
  assert.equal(browser(body, 'Active').props['aria-pressed'], true);
  tab(selected(body), 'Dataset details', 'sources'); body = ui.render();
  const archive = archiveAction(body).props.payload as CommandPayload;
  assert.deepEqual(archive, { kind: 'set_dataset_archived', packetId, archived: true });
  const quote = getUiCommandPreview(game, archive, CONTENT);
  assert.equal(quote.accepted, true); assert.equal(quote.upfrontCostCents, 0);
  const queued = submitCommand(game, archive, CONTENT, 'archive-from-datasets'); assert.ok(queued.accepted);
  ui.game(queued.state); body = ui.render();
  assert.equal(browser(body, 'Active').props['aria-pressed'], true);
  assert.match(markup(body), /Archive scheduled for Week 1/);
  const settled = advanceWeek(queued.state, CONTENT); assert.ok(settled.accepted);
  ui.game(settled.state); body = ui.render();
  assert.equal(browser(body, 'Archived').props['aria-pressed'], true);
  assert.match(markup(body), /Source history/);
  assert.doesNotMatch(markup(body), /data-item-detail-tab-quality|Open model training/);
  const restore = archiveAction(body).props.payload as CommandPayload;
  assert.deepEqual(restore, { kind: 'set_dataset_archived', packetId, archived: false });
  invoke(browser(body, 'Active').props.onClick); body = ui.render();
  assert.match(markup(body), /No active datasets/);
  assert.doesNotMatch(markup(body), /data-selected-packet=/);
  ui.intent({ intentId: 1, packetId }); body = ui.render();
  assert.equal(browser(body, 'Archived').props['aria-pressed'], true);
  assert.equal(find(body, item => item.props['data-data-choice'] === packetId).props['aria-pressed'], true);
  const restoring = submitCommand(settled.state, restore, CONTENT, 'restore-from-datasets'); assert.ok(restoring.accepted);
  ui.game(restoring.state); body = ui.render(); assert.match(markup(body), /Restore scheduled for Week 2/);
  const final = advanceWeek(restoring.state, CONTENT); assert.ok(final.accepted);
  ui.game(final.state); body = ui.render();
  assert.equal(browser(body, 'Active').props['aria-pressed'], true);
  assert.deepEqual(final.state.slices.data.packets[packetId], game.slices.data.packets[packetId]);
  assert.match(markup(body), /Source history/);
});

test('an exact archived source remains visible despite independent collection searches and paging', () => {
  const game = populated(), packets = Object.values(game.slices.data.packets).filter(packet => packet.id.startsWith('display-'));
  for (const packet of packets) packet.archived = true;
  const parent = packets.at(-1)!, derived = { ...structuredClone(game.slices.data.packets[CONTENT.starterData.id]), id: 'derived-packet', parentPacketId: parent.id };
  game.slices.data.packets[derived.id] = derived;
  const ui = retainedData(game, { intentId: 1, packetId: derived.id });
  let body = ui.render(); tab(selected(body), 'Dataset details', 'sources'); body = ui.render();
  assert.equal(find(body, item => item.type === 'button' && item.props.children === 'Active').props['aria-pressed'], true);
  assert.ok(markup(body).includes('href="#data/packet/' + encodeURIComponent(parent.id) + '"'));
  search(body, 'unmatched active search');
  body = ui.render();
  assert.equal(find(body, item => item.type === 'input' && item.props.type === 'search').props.value, 'unmatched active search');
  ui.intent({ intentId: 2, packetId: parent.id }); body = ui.render();
  assert.equal(find(body, item => item.props['data-data-choice'] === parent.id).props['aria-pressed'], true);
  assert.equal(find(body, item => item.type === 'input' && item.props.type === 'search').props.value, '');
  invoke(find(body, item => item.type === 'button' && item.props.children === 'Active').props.onClick); body = ui.render();
  assert.equal(find(body, item => item.type === 'button' && item.props.children === 'Active').props['aria-pressed'], true);
  assert.equal(find(body, item => item.type === 'input' && item.props.type === 'search').props.value, 'unmatched active search');
});

function comparisonLibrary() {
  const game = createInitialState(), root = game.slices.data.packets[CONTENT.starterData.id];
  Object.assign(root, { prepared: true, readyUnits: root.rawUnits });
  const add = (id: string, name: string, changes: Partial<typeof root>) => {
    game.slices.data.packets[id] = { ...structuredClone(root), ...changes, id, name };
  };
  add('revision-one', 'First curated revision', { parentPacketId: root.id, revision: 1, qualityBps: 8500, readyUnits: 0, prepared: false });
  add('revision-two', 'Second curated revision', { parentPacketId: 'revision-one', revision: 2, qualityBps: 9200 });
  add('sibling', 'Cleanup branch', { parentPacketId: root.id, revision: 1 });
  add('archived-child', 'Archived cleanup revision', { parentPacketId: 'sibling', revision: 2, archived: true });
  add('same-sources', 'Independent copy', { revision: 9 });
  add('overlapping', 'Mixed source copy', { parentPacketId: root.id, revision: 3, sourceIds: [root.id, 'distinct-source'] });
  add('foreign-copy', 'Foreign dataset', { companyId: 'rival-atlas', parentPacketId: root.id, revision: 3 });
  return game;
}

test('Compare shows exact version differences and traces relations only through shared sources and recorded parents', () => {
  const game = comparisonLibrary(), hash = canonicalStateHash(game), ui = retainedData(game, { intentId: 1, packetId: 'revision-one' });
  let body = ui.render(); tab(selected(body), 'Dataset details', 'compare'); body = ui.render();
  const compare = () => child(selected(body), 'DatasetComparison');
  const select = () => find(compare(), item => item.type === 'select');
  assert.equal(select().props.value, 'revision-two');
  let html = markup(compare());
  assert.match(html, /Dataset version comparison/);
  assert.match(html, /<th scope="row">Quality<\/th><td>85 \/ 100<\/td><td>92 \/ 100<\/td>/);
  assert.match(html, /<th scope="row">Preparation<\/th><td>Unprepared<\/td><td>Prepared<\/td>/);
  assert.equal([...html.matchAll(/data-skill="/g)].length, 7);
  assert.match(html, /Cleanup branch · Sibling branch/);
  assert.match(html, /Independent copy · Shared sources/);
  assert.match(html, /Archived cleanup revision · Sibling branch · Archived/);
  assert.doesNotMatch(html, /Mixed source copy|Foreign dataset/);
  invoke(select().props.onChange, { target: { value: 'archived-child' } }); body = ui.render();
  html = markup(compare());
  assert.match(html, /href="#data\/packet\/archived-child"/);
  assert.match(html, /<th scope="row">Library status<\/th><td>Active<\/td><td>Archived<\/td>/);
  tab(body, 'Data workspace', 'catalog'); body = ui.render(); tab(body, 'Data workspace', 'library'); body = ui.render();
  assert.equal(select().props.value, 'archived-child');
  ui.intent({ intentId: 2, packetId: 'overlapping' }); body = ui.render(); tab(selected(body), 'Dataset details', 'compare'); body = ui.render();
  assert.match(markup(compare()), /Other versions appear here/);
  assert.equal(canonicalStateHash(game), hash);
});

test('Active datasets automatically flag older revisions and compare with their exact prepared successor', () => {
  const starter = markup(retainedData(createInitialState()).render());
  assert.match(starter, /Needs preparation/);
  assert.doesNotMatch(starter, /data-outdated-badge/);

  const game = comparisonLibrary(), hash = canonicalStateHash(game), ui = retainedData(game);
  let body = ui.render();
  const flaggedIds = () => elements(body).filter(row => row.props['data-data-choice'] && elements(row).some(element => element.props.className === 'data-outdated-badge')).map(row => row.props['data-data-choice']);
  assert.deepEqual(flaggedIds(), [CONTENT.starterData.id, 'revision-one']);
  let detail = selected(body);
  assert.match(markup(detail), /Ready for training/);
  assert.match(markup(detail), /A newer revision of the same sources is prepared and ready to use\. Quality [\d.]+% → 92%/);
  assert.match(markup(detail), /href="#data\/packet\/revision-two">Open Second curated revision<\/a>/);
  const compare = find(detail, element => element.props.className === 'data-outdated-compare');
  assert.equal(markup(compare.props.children), 'Compare with Second curated revision');
  invoke(compare.props.onClick); body = ui.render(); detail = selected(body);
  assert.equal(find(child(detail, 'DatasetComparison'), element => element.type === 'select').props.value, 'revision-two');
  assert.match(markup(detail), /href="#data\/packet\/revision-two"/);
  search(body, 'outdated'); body = ui.render();
  assert.deepEqual(elements(body).filter(row => row.props['data-data-choice']).map(row => row.props['data-data-choice']), flaggedIds());
  assert.equal(canonicalStateHash(game), hash);
});

test('Outdated suggests the highest-quality ready descendant across branches', () => {
  const game = comparisonLibrary();
  const second = game.slices.data.packets['revision-two'];
  game.slices.data.packets['lower-quality-revision-two'] = { ...second, id: 'lower-quality-revision-two', name: 'Cleanup branch descendant',
    parentPacketId: 'sibling', qualityBps: 9000 };
  const detail = selected(retainedData(game).render());
  const compare = find(detail, element => element.props.className === 'data-outdated-compare');
  assert.equal(markup(compare.props.children), 'Compare with Second curated revision');
});

test('Archive candidates filter keeps exact selections and offers review of unprepared or truly superseded datasets', () => {
  const game = comparisonLibrary(), hash = canonicalStateHash(game), ui = retainedData(game, { intentId: 1, packetId: 'same-sources' });
  let body = ui.render();
  const filter = () => find(body, item => item.type === 'select' && elements(item.props.children).some(option => option.props.value === 'candidates'));
  const visibleIds = () => elements(body).filter(item => item.props['data-data-choice']).map(item => item.props['data-data-choice']);
  invoke(filter().props.onChange, { target: { value: 'candidates' } }); body = ui.render();
  assert.deepEqual(visibleIds(), [CONTENT.starterData.id, 'revision-one']);
  assert.match(markup(body), /First curated revision[^<]*<b[^>]*>Outdated<\/b>/);
  assert.match(markup(body), /Unprepared · 85% quality/);
  assert.match(markup(body), /Selected item kept in view outside this filter/);
  assert.match(markup(body), /data-selected-packet="same-sources"/);
  assert.match(markup(body), /Archive dataset/);
  search(body, 'curated'); body = ui.render(); assert.deepEqual(visibleIds(), ['revision-one']);
  // This library models extra branches for display. The earlier archive test
  // exercises real admission and settlement with an earned packet.
  const pending = structuredClone(game);
  pending.queuedCommands.push({ id: 'hide-successor', companyId: game.playerCompanyId, issuedForWeek: game.week + 1,
    payload: { kind: 'set_dataset_archived', archived: true, packetId: 'revision-two' } });
  ui.game(pending); body = ui.render();
  assert.deepEqual(visibleIds(), ['revision-one']);
  assert.match(markup(body), /Unprepared · 85% quality/);
  assert.doesNotMatch(markup(body), /data-outdated-badge/);
  invoke(find(body, item => item.type === 'button' && item.props.children === 'Archived').props.onClick); body = ui.render();
  assert.deepEqual(visibleIds(), ['archived-child']);
  assert.equal(elements(body).some(item => item.type === 'option' && item.props.value === 'candidates'), false);
  invoke(find(body, item => item.type === 'button' && item.props.children === 'Active').props.onClick); body = ui.render();
  assert.equal(filter().props.value, 'candidates');
  assert.equal(find(body, item => item.type === 'input' && item.props.type === 'search').props.value, 'curated');
  assert.equal(canonicalStateHash(game), hash);
});

test('observers can inspect without actions; unaffordable purchases preserve exact rejection and keyboard navigation', () => {
  const game = createInitialState(); game.slices.company.companies[game.playerCompanyId].cashCents = 0;
  const before = canonicalStateHash(game), html = renderToStaticMarkup(<StudioDataSelectionProvider value={{ intentId: 1, view: 'catalog' }}><DataPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} /></StudioDataSelectionProvider>);
  for (const [button] of html.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)) assert.match(button, /disabled=""/);
  for (const [button] of html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)) assert.doesNotMatch(button, /disabled=""/);
  const quote = getUiCommandPreview(game, { kind: 'buy_data', catalogId: DATA_CATALOG[0].id }, CONTENT); assert.equal(quote.accepted, false); assert.ok(html.includes(quote.reason!.message));
  const ui = retainedData(game), tabs = child(ui.render(), 'WorkspaceTabs');
  const buttons = elements(tabs).filter(item => item.props.role === 'tab');
  const [library, catalog, slot] = buttons;
  assert.deepEqual(buttons.map(button => button.props.id), ['data-workspace-tab-library', 'data-workspace-tab-catalog', 'data-workspace-tab-slot']);
  const focused: unknown[] = [];
  const press = (button: Element, key: string) => invoke(button.props.onKeyDown, {
    key, preventDefault() {}, currentTarget: { parentElement: { querySelectorAll: () => buttons.map(tab => ({ focus: () => focused.push(tab.props.id) })) } },
  });
  press(library, 'ArrowRight');
  assert.ok(elements(ui.render()).some(item => name(item) === 'SelectedCatalogItem'));
  press(catalog, 'End');
  assert.equal(find(ui.render(), item => item.props.id === slot.props['aria-controls']).props.hidden, false);
  assert.deepEqual(focused, [catalog.props.id, slot.props.id]);
  assert.equal(canonicalStateHash(game), before);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { GameState } from '../src/contracts/types';
import { canonicalStateHash, previewCommand } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { getPreparedReleaseView } from '../src/modules/prepared-releases';
import { getCanaryView } from '../src/modules/release-canary';
import { CanaryReport, PublicReleaseWorkspace, ReleaseDecision, ReleaseHistory } from '../src/ui/studio-release-desk';
import { getCanaryFixture } from './fixtures/wave27-canary';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

type Element = ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => unknown;
const noAction = () => assert.fail('Browsing release work must not queue a command.');
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected a production release control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function child(node: unknown, componentName: string) { const element = find(node, item => name(item) === componentName); return (element.type as Component)(element.props); }
function change(node: unknown, id: string, value: string) { invoke(find(node, element => element.props.id === id).props.onChange, { target: { value } }); }
function tab(node: unknown, label: string, value: string) { invoke(find(node, element => name(element) === 'ReleaseTabs' && element.props.label === label).props.onChange, value); }
const html = (node: unknown) => renderToStaticMarkup(node as React.ReactNode);
const props = (game: GameState, canAct = true) => ({ game, canAct, onQueue: noAction });
const commandButtons = (markup: string, kind: string) => [...markup.matchAll(new RegExp('<button\\b[^>]*data-studio-review="' + kind + '"[^>]*>', 'g'))].map(match => match[0]);
let published: GameState | undefined;
function publishedState() {
  if (!published) {
    const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-canary-published.json', import.meta.url), 'utf8'));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); published = loaded.state;
  }
  return structuredClone(published);
}

// Only React's retained hook frame is adapted. Every rendered view, event
// handler, selector and action quote still comes from the production module.
function retainedWorkspace(initialGame: GameState, canAct = true) {
  let game = initialGame, index = 0;
  const slots: unknown[] = [];
  const hooks = { ...React, useMemo: (compute: () => unknown) => compute(), useState: (initial: unknown) => {
    const owner = index++;
    if (!(owner in slots)) slots[owner] = typeof initial === 'function' ? initial() : initial;
    return [slots[owner], (update: unknown) => { slots[owner] = typeof update === 'function' ? update(slots[owner]) : update; }];
  } };
  const file = new URL('../src/ui/studio-release-desk.tsx', import.meta.url), require = createRequire(file);
  const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as { PublicReleaseWorkspace?: Component } };
  new Function('require', 'module', 'exports', source)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
  return { render: () => { index = 0; return module.exports.PublicReleaseWorkspace!(props(game, canAct)); }, updateGame: (next: GameState) => { game = next; } };
}

test('current live test commands have one owner and public reports have no disclosure stack', () => {
  const f = getCanaryFixture('qualifying');
  for (const [game, kind] of [[f.scheduled, 'stop_release_canary'], [f.observed, 'promote_prepared_release']] as const) {
    const before = canonicalStateHash(game), markup = renderToStaticMarkup(<PublicReleaseWorkspace {...props(game)} />);
    assert.doesNotMatch(markup, /<details\b|<summary\b/);
    assert.equal(commandButtons(markup, kind).length, 1);
    assert.doesNotMatch(commandButtons(markup, kind)[0], /disabled=""/);
    assert.equal(commandButtons(markup, kind === 'stop_release_canary' ? 'promote_prepared_release' : 'stop_release_canary').length, 0);
    assert.equal([...markup.matchAll(/data-release-report="/g)].length, 1);
    assert.ok(markup.indexOf('Current release status and actions') < markup.indexOf('Public release view'));
    assert.equal(canonicalStateHash(game), before);
  }
});

test('stopped test status matches its own preparation and preserves the exact incident and rejected switch gate', () => {
  const game = publishedState(), canary = getCanaryView(game).canaries.find(item => item.status === 'stopped')!;
  const product = game.slices.products.offers[canary.productId], view = getPreparedReleaseView(game, product.id);
  assert.equal(view.current?.id, canary.releaseId);
  const markup = renderToStaticMarkup(<ReleaseDecision {...props(game)} product={product} view={view} canary={canary} />);
  assert.match(markup, /<h3>Live test stopped<\/h3>/);
  assert.equal(commandButtons(markup, 'promote_prepared_release').length, 1);
  assert.match(commandButtons(markup, 'promote_prepared_release')[0], /disabled=""/);
  assert.match(markup, /Keep the incumbent and discard this bundle before preparing another candidate/);
  assert.match(markup, new RegExp('previous model restored Week ' + canary.incident!.restoredRoutingWeek));
  assert.ok(markup.includes(canary.incident!.message.replaceAll('’', '’')));
  // This presentation-only alternative identity proves a past test cannot label
  // another preparation as stopped. It does not fabricate runnable evidence.
  const later = { ...view, current: { ...view.current!, id: 'presentation-only-later-preparation' } };
  const laterMarkup = renderToStaticMarkup(<ReleaseDecision {...props(game)} product={product} view={later} canary={canary} />);
  assert.doesNotMatch(laterMarkup, /<h3>Live test stopped<\/h3>/);
});

test('candidate and exact live-test drafts survive every public view and product switch without submitting work', () => {
  const game = publishedState(), firstCanary = getCanaryView(game).canaries[0];
  const lab = new NaturalBusinessCampaign(game, 'release-ui-drafts');
  lab.queue({ kind: 'discard_prepared_release', releaseId: firstCanary.releaseId }); lab.step();
  const before = canonicalStateHash(lab.state), ui = retainedWorkspace(lab.state);
  let body = ui.render(); const firstProduct = find(body, item => item.props.id === 'release-product').props.value as string;
  const anotherProduct = Object.values(lab.state.slices.products.offers).find(item => item.companyId === lab.state.playerCompanyId && item.id !== firstProduct)!;
  tab(body, 'Public release view', 'prepare'); body = ui.render();
  let preparation = child(body, 'PreparedPath');
  const candidate = Object.values(lab.state.slices.models.versions).find(item => item.companyId === lab.state.playerCompanyId && item.id !== lab.state.slices.products.deployments[lab.state.slices.products.offers[firstProduct].deploymentId].modelId)!;
  change(preparation, 'release-candidate-model', candidate.id);
  body = ui.render(); tab(body, 'Public release view', 'live'); body = ui.render();
  invoke(find(body, item => item.type === 'button' && item.props.children === 'Start a live test').props.onClick); body = ui.render();
  let start = child(body, 'CanaryStart');
  change(start, 'release-canary-bundle', firstCanary.releaseId);
  body = ui.render(); start = child(body, 'CanaryStart'); change(start, 'release-canary-share', '500');
  body = ui.render(); start = child(body, 'CanaryStart'); change(start, 'release-canary-samples', '00123');
  body = ui.render(); start = child(body, 'CanaryStart'); change(start, 'release-canary-budget', '4.25');
  for (const pane of ['history', 'capacity', 'prepare', 'live']) { body = ui.render(); tab(body, 'Public release view', pane); }
  body = ui.render(); change(body, 'release-product', anotherProduct.id); body = ui.render(); tab(body, 'Public release view', 'history');
  body = ui.render(); change(body, 'release-product', firstProduct); body = ui.render(); start = child(body, 'CanaryStart');
  assert.equal(find(start, item => item.props.id === 'release-canary-bundle').props.value, firstCanary.releaseId);
  assert.equal(find(start, item => item.props.id === 'release-canary-share').props.value, 500);
  assert.equal(find(start, item => item.props.id === 'release-canary-samples').props.value, '00123');
  assert.equal(find(start, item => item.props.id === 'release-canary-budget').props.value, '4.25');
  tab(body, 'Public release view', 'prepare'); body = ui.render(); preparation = child(body, 'PreparedPath');
  assert.equal(find(preparation, item => item.props.id === 'release-candidate-model').props.value, candidate.id);
  change(body, 'release-product', anotherProduct.id); body = ui.render();
  assert.equal(find(body, item => name(item) === 'ReleaseTabs' && item.props.label === 'Public release view').props.value, 'history');
  assert.equal(canonicalStateHash(lab.state), before);
});

test('selected test week, report view and capacity page survive view changes and fresh weekly state', () => {
  const game = publishedState(), ui = retainedWorkspace(game), current = getCanaryView(game).canaries[0];
  let body = ui.render(), report = child(body, 'CanaryReport');
  tab(report, 'Live test report', 'usage'); body = ui.render(); report = child(body, 'CanaryReport');
  const chosenWeek = current.observations[0].week; change(report, 'canary-week-' + current.id, String(chosenWeek));
  body = ui.render(); tab(body, 'Public release view', 'capacity'); body = ui.render();
  invoke(find(body, item => name(item) === 'ReleaseCapacity').props.onPage, 2);
  body = ui.render(); tab(body, 'Public release view', 'history'); body = ui.render();
  const history = child(body, 'ReleaseHistory'); tab(history, 'History type', 'canaries'); body = ui.render();
  const historicalReport = find(child(body, 'ReleaseHistory'), item => name(item) === 'CanaryReport');
  assert.deepEqual(historicalReport.props.selection, { pane: 'usage', week: chosenWeek });
  const lab = new NaturalBusinessCampaign(game, 'release-ui-week'); lab.step(); ui.updateGame(lab.state);
  body = ui.render(); assert.equal(find(body, item => name(item) === 'ReleaseTabs' && item.props.label === 'Public release view').props.value, 'history');
  tab(body, 'Public release view', 'capacity'); body = ui.render(); assert.equal(find(body, item => name(item) === 'ReleaseCapacity').props.storedPage, 2);
  tab(body, 'Public release view', 'live'); body = ui.render();
  assert.deepEqual(find(body, item => name(item) === 'CanaryReport').props.selection, { pane: 'usage', week: chosenWeek });
});

test('history displays at most three choices and one selected record while retaining category selections', () => {
  const game = publishedState(), canaries = getCanaryView(game).canaries, product = game.slices.products.offers[canaries[0].productId];
  const before = canonicalStateHash(game), original = getPreparedReleaseView(game, product.id);
  // Presentation-only rows exercise pagination. No fake records enter game state,
  // command validation, paid work, or engine evidence.
  const releases = Array.from({ length: 13 }, (_, i) => ({ ...original.releases[0], id: 'display-record-' + i, startedWeek: game.week - i }));
  const view = { ...original, releases };
  type Selection = React.ComponentProps<typeof ReleaseHistory>['selection'];
  let selection: Selection = { kind: 'releases', pages: {}, records: {} };
  const render = () => ReleaseHistory({ ...props(game, false), product, view, canaries, selection, onSelection: next => { selection = next; }, reports: {}, onReport: noAction });
  let body = render(), list = find(body, item => item.props['aria-label'] === 'Choose one release record');
  assert.equal(elements(list).filter(item => item.type === 'button').length, 3);
  const visited = new Set(elements(list).filter(item => item.type === 'button').map(item => String(item.key)));
  assert.equal([...html(body).matchAll(/data-release-record="/g)].length, 1);
  assert.doesNotMatch(html(body), /<details\b|<summary\b/);
  let pager = child(body, 'ReleasePager'); invoke(find(pager, item => item.props['aria-label'] === 'Next release records').props.onClick);
  assert.equal(selection.records.releases, 'display-record-3');
  body = render(); list = find(body, item => item.props['aria-label'] === 'Choose one release record');
  elements(list).filter(item => item.type === 'button').forEach(item => visited.add(String(item.key)));
  invoke(elements(list).filter(item => item.type === 'button')[2].props.onClick);
  assert.equal(selection.records.releases, 'display-record-5');
  body = render(); tab(body, 'History type', 'canaries'); body = render();
  assert.equal([...html(body).matchAll(/data-release-report="/g)].length, 1);
  assert.equal(commandButtons(html(body), 'promote_prepared_release').length, 0);
  tab(body, 'History type', 'releases'); body = render();
  assert.equal(selection.pages.releases, 1); assert.equal(selection.records.releases, 'display-record-5');
  assert.match(html(body), /data-release-record="display-record-5"/);
  for (let page = 2; page <= 4; page++) {
    pager = child(body, 'ReleasePager'); invoke(find(pager, item => item.props['aria-label'] === 'Next release records').props.onClick);
    body = render(); list = find(body, item => item.props['aria-label'] === 'Choose one release record');
    const buttons = elements(list).filter(item => item.type === 'button');
    assert.ok(buttons.length <= 3);
    buttons.forEach(item => visited.add(String(item.key)));
  }
  assert.equal(elements(list).filter(item => item.type === 'button').length, 1);
  assert.equal(selection.records.releases, 'display-record-12');
  assert.deepEqual([...visited], releases.map(item => item.id), 'Every retained preparation remains reachable.');
  assert.equal(canonicalStateHash(game), before);
});

test('paid rehearsal work and outcomes stay separate and retain the exact selected record view across navigation', () => {
  const game = publishedState(), before = canonicalStateHash(game);
  const rehearsals = Object.values(game.slices.products.releaseRehearsals ?? {});
  const product = Object.values(game.slices.products.offers).find(item => rehearsals.filter(record => record.productId === item.id && record.status === 'complete').length > 1)!;
  assert.ok(product, 'The paid campaign has multiple completed rehearsals for the same product.');
  const otherProduct = Object.values(game.slices.products.offers).find(item => item.companyId === game.playerCompanyId && item.id !== product.id)!;
  const ui = retainedWorkspace(game, false);
  let body = ui.render(); change(body, 'release-product', product.id);
  body = ui.render(); tab(body, 'Public release view', 'history');
  body = ui.render(); let history = child(body, 'ReleaseHistory'); tab(history, 'History type', 'rehearsals');
  body = ui.render(); history = child(body, 'ReleaseHistory');
  const record = find(history, item => name(item) === 'RehearsalEvidence').props.rehearsal as typeof rehearsals[number];
  let evidence = child(history, 'RehearsalEvidence');
  const panel = (node: unknown, view: string) => find(node, item => item.props.role === 'tabpanel' && String(item.props.id).endsWith('-panel-' + view));
  assert.equal(panel(evidence, 'work').props.hidden, false);
  assert.equal(panel(evidence, 'outcomes').props.hidden, true);
  assert.equal((find(panel(evidence, 'work'), item => name(item) === 'ComparisonTable').props.rows as unknown[]).length, 4);
  const design = find(panel(evidence, 'work'), item => name(item) === 'ReleaseProgress');
  assert.equal(design.props.completed, record.completedStaff);
  assert.equal(design.props.required, record.requiredStaff);
  const navigation = child(evidence, 'ReleaseTabs'), firstTab = elements(navigation).find(item => item.type === 'button')!, focused: number[] = [];
  invoke(firstTab.props.onKeyDown, { key: 'End', preventDefault() {}, currentTarget: { parentElement: { querySelectorAll: () => [0, 1].map(i => ({ focus: () => focused.push(i) })) } } });
  assert.deepEqual(focused, [1]);
  body = ui.render(); history = child(body, 'ReleaseHistory'); evidence = child(history, 'RehearsalEvidence');
  assert.equal(panel(evidence, 'work').props.hidden, true);
  assert.equal(panel(evidence, 'outcomes').props.hidden, false);
  const outcomeRows = find(panel(evidence, 'outcomes'), item => name(item) === 'ComparisonTable').props.rows as { label: string; source: string; candidate: string }[];
  assert.deepEqual(outcomeRows.map(row => row.label), ['Useful answers / cases', 'Confident errors', 'False refusals', 'Clarifications']);
  assert.equal(outcomeRows[0].source, record.arms.source.outcomes!.useful + ' / ' + record.arms.source.outcomes!.cases);
  assert.equal(outcomeRows[0].candidate, record.arms.candidate.outcomes!.useful + ' / ' + record.arms.candidate.outcomes!.cases);
  const choices = find(history, item => item.props['aria-label'] === 'Choose one release record');
  invoke(elements(choices).filter(item => item.type === 'button')[1].props.onClick);
  body = ui.render(); history = child(body, 'ReleaseHistory'); evidence = child(history, 'RehearsalEvidence');
  assert.equal(panel(evidence, 'work').props.hidden, false, 'Another paid record begins in its own work view.');
  invoke(find(history, item => item.type === 'button' && item.key === record.id).props.onClick);
  body = ui.render(); tab(body, 'Public release view', 'capacity');
  body = ui.render(); change(body, 'release-product', otherProduct.id);
  body = ui.render(); change(body, 'release-product', product.id);
  body = ui.render(); tab(body, 'Public release view', 'history');
  body = ui.render(); history = child(body, 'ReleaseHistory'); evidence = child(history, 'RehearsalEvidence');
  assert.equal(find(history, item => name(item) === 'RehearsalEvidence').props.rehearsal, record);
  assert.equal(panel(evidence, 'outcomes').props.hidden, false);
  assert.doesNotMatch(html(evidence), /<details\b|<summary\b/);
  assert.equal(canonicalStateHash(game), before);
});

test('an unexpired switch-back window remains visible when paid preparation can no longer meet its deadline', () => {
  const f = getCanaryFixture('qualifying'), lab = new NaturalBusinessCampaign(f.observed, 'release-ui-deadline');
  lab.queue({ kind: 'promote_prepared_release', releaseId: f.releaseId });
  lab.until(state => state.slices.products.preparedReleases![f.releaseId].status === 'released', 5, 'Existing prepared handover');
  const expiry = lab.state.slices.products.preparedReleases![f.releaseId].rollbackExpiresWeek!;
  lab.until(state => state.week === expiry - 2, 8, 'Visible but too late for a new paid return preparation');
  const game = lab.state, view = getPreparedReleaseView(game, f.productId);
  assert.equal(view.retained, undefined); assert.ok(expiry >= game.week);
  const quote = previewCommand(game, { kind: 'start_release_rollback', releaseId: f.releaseId });
  assert.equal(quote.accepted, false); assert.match(quote.reason!.message, /expires before/);
  const ui = retainedWorkspace(game);
  for (const pane of ['prepare', 'live', 'history', 'capacity']) {
    let body = ui.render(); tab(body, 'Public release view', pane); body = ui.render(); const markup = html(body);
    assert.match(markup, new RegExp('data-release-deadline="' + expiry + '"'));
    assert.match(markup, new RegExp('Switch-back deadline: Week ' + expiry));
    assert.equal(commandButtons(markup, 'start_release_rollback').length, 1);
    assert.match(commandButtons(markup, 'start_release_rollback')[0], /disabled=""/);
    assert.ok(markup.includes(quote.reason!.message));
  }
});

test('observers can navigate every report; keyboard tabs select and focus without enabling mutations', () => {
  const game = publishedState(), markup = renderToStaticMarkup(<PublicReleaseWorkspace {...props(game, false)} />);
  for (const [button] of markup.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)) assert.match(button, /disabled=""/);
  for (const [button] of markup.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)) assert.doesNotMatch(button, /disabled=""/);
  const ui = retainedWorkspace(game), body = ui.render();
  const tabs = child(body, 'ReleaseTabs'), first = elements(tabs).find(item => item.type === 'button')!, focus: number[] = [];
  invoke(first.props.onKeyDown, { key: 'End', preventDefault() {}, currentTarget: { parentElement: { querySelectorAll: () => [0, 1, 2, 3].map(i => ({ focus: () => focus.push(i) })) } } });
  assert.deepEqual(focus, [3]);
  assert.equal(find(ui.render(), item => name(item) === 'ReleaseTabs' && item.props.label === 'Public release view').props.value, 'capacity');
});

test('live-test detail views retain the exact week and every paged customer group without changing the campaign', () => {
  const game = publishedState(), view = getCanaryView(game), canary = view.canaries[0];
  assert.ok(canary.latest && canary.latest.incumbent.segments.length > 2);
  const before = canonicalStateHash(game);
  let selection: React.ComponentProps<typeof CanaryReport>['selection'] = { pane: 'customers', week: canary.latest.week };
  const render = () => CanaryReport({ ...props(game, false), canary, rules: view.rules, selection, onSelection: patch => { selection = { ...selection, ...patch }; } });
  let body = render(), split = child(body, 'ReleaseReportSplit');
  tab(split, 'Outcomes or Customer groups', 'detail');
  const seen = new Set<string>();
  for (let page = 0; page < Math.ceil(canary.latest.incumbent.segments.length / 2); page++) {
    body = render(); split = child(body, 'ReleaseReportSplit');
    const groupPanel = find(split, node => node.props.role === 'tabpanel' && String(node.props.id).endsWith('-panel-detail'));
    assert.equal(groupPanel.props.hidden, false);
    const table = find(groupPanel, node => node.type === 'tbody');
    const rows = elements(table).filter(node => node.type === 'tr');
    assert.ok(rows.length <= 2);
    rows.forEach(row => seen.add(String(row.key)));
    if (page + 1 < Math.ceil(canary.latest.incumbent.segments.length / 2)) {
      const pager = child(groupPanel, 'ReleasePager');
      invoke(find(pager, node => node.props['aria-label'] === 'Next customer groups').props.onClick);
    }
  }
  assert.deepEqual([...seen], canary.latest.incumbent.segments.map(item => item.segmentId));
  const retainedPage = selection.groupPage;
  body = render(); tab(body, 'Live test report', 'models');
  body = render(); split = child(body, 'ReleaseReportSplit'); tab(split, 'Model evidence or Captured options', 'detail');
  body = render(); tab(body, 'Live test report', 'customers');
  assert.equal(selection.groupPage, retainedPage);
  assert.equal(selection.details?.customers, 'detail');
  assert.equal(selection.details?.models, 'detail');
  assert.equal(selection.week, canary.latest.week);
  assert.doesNotMatch(html(render()), /<details\b|<summary\b/);
  assert.equal(canonicalStateHash(game), before);
});

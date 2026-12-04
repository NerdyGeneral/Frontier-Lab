import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { GameState } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { MARKET_SEGMENTS } from '../src/content/wave2-market';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { createInitialState } from '../src/core/engine';
import { deserializeState } from '../src/core/snapshot';
import { getMarketView } from '../src/modules/markets';
import { MarketPanel } from '../src/ui/product-panels';

const noAction = () => assert.fail('Market inspection must never queue a game command.');
const props = (game: GameState) => ({ game, view: getGameView(game), canAct: false, onQueue: noAction });
function published() {
  const decoded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(decoded.ok, decoded.ok ? undefined : decoded.error); return decoded.state;
}
type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
const name = (element: Element) => typeof element.type === 'function' ? element.type.name : element.type;
function find(node: unknown, predicate: (element: Element) => boolean) {
  const found = elements(node).find(predicate); assert.ok(found, 'Expected the production inspection control'); return found;
}
function invoke(callback: unknown, ...args: unknown[]) {
  assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args);
}
function change(node: unknown, suffix: string, value: string) {
  invoke(find(node, element => element.type === 'select' && String(element.props.id).endsWith(suffix)).props.onChange, { target: { value } });
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join(' ');
  if (React.isValidElement(node)) return text((node as Element).props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}

/** Retain the actual production hook owners. Only React's storage is adapted;
 * all market selectors and rendering functions are the shipped implementation. */
function retainedMarket() {
  type Frame = { slots: unknown[]; index: number };
  const frames = new Map<string, Frame>(); let active: Frame | undefined;
  const state = (initial: unknown) => {
    assert.ok(active); const frame = active, index = frame.index++;
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [frame.slots[index], (update: unknown) => { frame.slots[index] = typeof update === 'function' ? update(frame.slots[index]) : update; }];
  };
  const hooks = { ...React, useState: state, useId: () => state(() => 'market-test-' + frames.size + '-' + active!.index)[0] };
  const file = new URL('../src/ui/product-panels.tsx', import.meta.url), require = createRequire(file);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  new Function('require', 'module', 'exports', code)((id: string) => {
    if (id === 'react') return hooks;
    if (id === './studio-interaction-context') return { ...require(id), useStudioWorldSelection: () => null };
    return require(id);
  }, module, module.exports);
  function renderElement(key: string, element: Element) {
    let frame = frames.get(key); if (!frame) { frame = { slots: [], index: 0 }; frames.set(key, frame); }
    frame.index = 0; active = frame;
    try { return (element.type as (props: Record<string, unknown>) => unknown)(element.props); } finally { active = undefined; }
  }
  return {
    render: (game: GameState) => renderElement('market', React.createElement(module.exports.MarketPanel as React.ComponentType<Record<string, unknown>>, props(game))),
    record: (body: unknown) => renderElement('rival-record', find(body, element => name(element) === 'MarketRivalRecord')),
  };
}

test('new and progressed Market workspaces have four retained accessible views and no disclosure stack', () => {
  for (const game of [createInitialState(), published()]) {
    const before = canonicalStateHash(game), html = renderToStaticMarkup(<MarketPanel {...props(game)} />);
    assert.doesNotMatch(html, /<details\b|<summary\b/);
    const panels = [...html.matchAll(/<div\b[^>]*role="tabpanel"[^>]*>/g)].map(match => match[0]);
    assert.equal(panels.length, 4); assert.equal(panels.filter(panel => !/hidden=/.test(panel)).length, 1);
    assert.ok(panels.every(panel => /tabindex="0"/i.test(panel)));
    assert.equal([...html.matchAll(/class="rival-campaign-card"/g)].length, 1, 'Only the selected rival plan is rendered.');
    for (const segment of MARKET_SEGMENTS) assert.ok(html.includes(`value="${segment.id}"`), segment.name);
    for (const button of html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)) assert.doesNotMatch(button[0], /disabled/);
    assert.equal(canonicalStateHash(game), before);
  }
});

test('customer and rival selections survive view changes and weekly refresh without submitting work', () => {
  const game = published(), before = canonicalStateHash(game), ui = retainedMarket();
  let body = ui.render(game);
  change(body, '-segment', 'developers'); change(body, '-rival', Object.keys(game.slices.markets.rivals)[2]);
  invoke(find(body, element => name(element) === 'WorkspaceTabs').props.onChange, 'rivals'); body = ui.render(game);
  const chosenRival = find(body, element => element.type === 'select' && String(element.props.id).endsWith('-rival')).props.value;
  assert.equal(find(body, element => name(element) === 'WorkspaceTabs').props.value, 'rivals');
  invoke(find(body, element => name(element) === 'WorkspaceTabs').props.onChange, 'trust'); ui.render(game);
  const refreshed = structuredClone(game); refreshed.week++;
  body = ui.render(refreshed);
  assert.equal(find(body, element => element.type === 'select' && String(element.props.id).endsWith('-rival')).props.value, chosenRival);
  assert.equal(find(body, element => element.type === 'select' && String(element.props.id).endsWith('-segment')).props.value, 'developers');
  const heavy = find(body, element => element.type === 'button' && element.props.className === 'market-segment-link' && text(element) === 'Heavy');
  invoke(heavy.props.onClick); body = ui.render(game);
  assert.equal(find(body, element => name(element) === 'WorkspaceTabs').props.value, 'customers');
  assert.equal(find(body, element => element.type === 'select' && String(element.props.id).endsWith('-segment')).props.value, 'heavy');
  for (const element of elements(body).filter(element => element.type === 'select')) assert.notEqual(element.props.disabled, true, 'Observers can inspect each market.');
  assert.equal(canonicalStateHash(game), before);
});

test('selected customer facts and response links use the exact segment and current supplier ranking', () => {
  const game = published(), market = getMarketView(game, CONTENT), ui = retainedMarket();
  const summary = find(ui.render(game), element => element.props.className === 'compact-table market-population-table');
  const summaryRows = elements(find(summary, element => element.type === 'tbody')).filter(element => element.type === 'tr');
  assert.deepEqual(summaryRows.map(row => elements(row).filter(element => element.type === 'td').map(element => text(element))),
    market.segments.map(segment => [segment.population, segment.yours, segment.outside].map(value => value.toLocaleString('en-US')).concat(segment.eligible ? 'Qualifies' : 'Not qualified')));
  assert.equal(summaryRows.length, 6, 'The compact overview preserves every segment and exact count.');
  for (const segment of market.segments) {
    let body = ui.render(game); change(body, '-segment', segment.id); body = ui.render(game);
    const panel = find(body, element => element.props.role === 'tabpanel' && String(element.props.id).endsWith('-panel-customers'));
    const ranking = find(panel, element => element.props.className === 'compact-table market-offer-ranking');
    assert.deepEqual(elements(ranking).filter(element => element.type === 'th' && element.props.scope === 'row').map(element => text(element).trim()),
      segment.contenders.map(offer => offer.name + (offer.companyId === game.playerCompanyId ? '  · Your company' : '')));
    const links = elements(panel).filter(element => element.type === 'a');
    assert.ok(links.some(link => link.props.href === '#' + (segment.market === 'developer' ? 'developer-api' : segment.market === 'business' ? 'business-commitments' : 'product')));
    assert.ok(links.some(link => link.props.href === '#compute'));
    for (const label of ['Reference bill', 'Reference budget', 'Typical requests', 'Typical exchanges']) {
      const metric = elements(panel).find(element => name(element) === 'Metric' && element.props.label === label);
      if (metric && label.startsWith('Typical')) assert.ok(text(metric).includes(segment.exchanges.toLocaleString('en-US')));
    }
    if (segment.market === 'developer') assert.equal(text(find(panel, element => name(element) === 'Metric' && element.props.label === 'Coding requirement')), '50');
    if (segment.market === 'business') assert.ok(elements(panel).some(element => name(element) === 'Metric' && element.props.label === 'Contracts · all suppliers'));
  }
});

test('rival offer inspection retains stable IDs when another offer appears and never silently replaces a missing choice', () => {
  const game = published(), ui = retainedMarket();
  const rival = getMarketView(game, CONTENT).rivals.find(item => item.products.length)!;
  const source = Object.values(game.slices.products.offers).find(offer => offer.companyId === rival.companyId
    && game.slices.models.versions[offer.publicModelId ?? game.slices.products.deployments[offer.deploymentId].modelId]?.status === 'released')!;
  // Authored display variants exercise changing public records, not engine admission.
  game.slices.products.offers['display-second'] = { ...source, id: 'display-second', name: 'Second published offer' };
  let body = ui.render(game); change(body, '-rival', rival.companyId); body = ui.render(game);
  let record = ui.record(body); change(record, '-offer', 'display-second');
  game.slices.products.offers = { 'display-new-first': { ...source, id: 'display-new-first', name: 'Newly public first offer' }, ...game.slices.products.offers };
  record = ui.record(ui.render(game));
  assert.equal(find(record, element => element.props.className === 'market-published-offer').props['data-market-offer'], 'display-second');
  const other = getMarketView(game, CONTENT).rivals.find(item => item.companyId !== rival.companyId)!;
  body = ui.render(game); change(body, '-rival', other.companyId); ui.record(ui.render(game));
  body = ui.render(game); change(body, '-rival', rival.companyId); record = ui.record(ui.render(game));
  assert.equal(find(record, element => element.props.className === 'market-published-offer').props['data-market-offer'], 'display-second');
  delete game.slices.products.offers['display-second']; record = ui.record(ui.render(game));
  assert.equal(find(record, element => element.type === 'select').props.value, 'display-second');
  assert.ok(text(record).includes('The selected public offer is unavailable'));
  assert.ok(!elements(record).some(element => element.props.className === 'market-published-offer'));
  delete game.slices.markets.rivals[rival.companyId]; body = ui.render(game);
  assert.equal(find(body, element => element.type === 'select' && String(element.props.id).endsWith('-rival')).props.value, rival.companyId);
  assert.ok(text(body).includes('The selected rival is unavailable'));
});

test('opportunity responses are real navigation and future or historical windows are not invented', () => {
  const game = createInitialState();
  let html = renderToStaticMarkup(<MarketPanel {...props(game)} />);
  const opportunity = html.split('class="market-opportunity-section"')[1].split('Customer markets')[0];
  assert.match(opportunity, /href="#product"[^>]*>Review your offer/);
  assert.match(opportunity, /href="#compute"[^>]*>Check serving capacity/);
  assert.match(opportunity, /not guaranteed sales/);
  game.week = 10; html = renderToStaticMarkup(<MarketPanel {...props(game)} />);
  assert.match(html, /Next window announced Week 12/); assert.doesNotMatch(html, /Developer showcase/);
  assert.match(html, /class="market-window-strip"/); assert.doesNotMatch(html, /market-overview-opportunity/);
  delete game.slices.markets.opportunityCalendar;
  html = renderToStaticMarkup(<MarketPanel {...props(game)} />);
  assert.match(html, /without a buying-window calendar/);
  assert.doesNotMatch(html, /Opens Week|Next window announced Week/);
});

test('the selected rival commitment pager exposes every signed record and retains its page', () => {
  const game = published(), ui = retainedMarket(), body = ui.render(game);
  const source = Object.values(game.slices.products.commercialContracts)[0]; assert.ok(source);
  const child = find(body, element => name(element) === 'MarketRivalRecord');
  const rival = child.props.rival as ReturnType<typeof getMarketView>['rivals'][number];
  // Authored display-only records cover a longer list than this published save.
  const commitments = Array.from({ length: 6 }, (_, index) => ({ ...source, id: 'display-contract-' + index,
    companyId: rival.companyId, status: 'active' as const, termIndex: index + 1, termEndsWeek: game.week + index + 10 }));
  const selected = React.cloneElement(child, { rival: { ...rival, commitments } });
  const before = canonicalStateHash(game);
  let record = ui.record(selected);
  const rows = (node: unknown) => elements(find(node, element => element.type === 'tbody')).filter(element => element.type === 'tr').map(element => element.key);
  assert.deepEqual(rows(record), commitments.slice(0, 4).map(contract => contract.id));
  invoke(find(record, element => name(element) === 'WorkspacePager').props.onChange, 1);
  record = ui.record(selected); assert.deepEqual(rows(record), commitments.slice(4).map(contract => contract.id));
  ui.record(React.cloneElement(child, { rival: { ...rival, companyId: 'another-display-company', products: [], commitments: [] } }));
  record = ui.record(selected); assert.equal(find(record, element => name(element) === 'WorkspacePager').props.page, 1);
  assert.deepEqual(rows(record), commitments.slice(4).map(contract => contract.id));
  assert.equal(canonicalStateHash(game), before);
});

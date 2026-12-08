import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import ts from 'typescript';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import type { GameState } from '../src/contracts/types';
import type { StudioTaskId } from '../src/core/studio-tasks';

type Element = React.ReactElement<Record<string, unknown>>;
function nodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!React.isValidElement(value)) return [];
  const element = value as Element;
  return [element, ...nodes(element.props.children)];
}
function find(value: unknown, predicate: (element: Element) => boolean) {
  const element = nodes(value).find(predicate); assert.ok(element); return element;
}
function invoke(fn: unknown, ...args: unknown[]) { assert.equal(typeof fn, 'function'); return Reflect.apply(fn as (...args: unknown[]) => unknown, undefined, args); }
function componentName(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function fixture() {
  const saved = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(saved.ok, saved.ok ? '' : saved.error); return saved.state;
}

// Drive production view/pager handlers with retained hook slots. Browser QA
// separately checks focus, actual hidden DOM, input retention and layout.
function financeUI(game: GameState) {
  const slots: unknown[] = []; let index = 0, studioTask: StudioTaskId | null = null;
  const hooks = { ...React, useState: (initial: unknown) => {
    const position = index++;
    if (!(position in slots)) slots[position] = typeof initial === 'function' ? initial() : initial;
    return [slots[position], (update: unknown) => { slots[position] = typeof update === 'function' ? update(slots[position]) : update; }];
  } };
  const file = new URL('../src/ui/finance-workspace.tsx', import.meta.url), require = createRequire(file);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as Record<string, (props: unknown) => unknown> };
  new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks
    : id === './studio-interaction-context' ? { useStudioEntryTask: () => studioTask } : require(id), module, module.exports);
  const render = (state = game) => { index = 0; return module.exports.CompanyFinanceWorkspace({ game: state, view: getGameView(state), canAct: false, onQueue: () => assert.fail('Finance inspection must not submit a command.') }); };
  return { render, task: (value: StudioTaskId | null) => { studioTask = value; }, view: (body: unknown, value: string) => invoke(find(body, e => componentName(e) === 'WorkspaceTabs').props.onChange, value),
    page: (body: unknown, value: number) => invoke(find(body, e => componentName(e) === 'WorkspacePager').props.onChange, value) };
}

test('finance pagination reaches every actual weekly transaction without duplicating or mutating the ledger', () => {
  const game = fixture(), before = canonicalStateHash(game), ui = financeUI(game);
  const expected = game.slices.company.ledger.filter(entry => entry.companyId === game.playerCompanyId && entry.week === game.week);
  assert.ok(expected.length > 8, 'The progressed campaign exercises more than one page.');
  let body = ui.render(); ui.view(body, 'transactions'); body = ui.render();
  const visited: string[] = [];
  for (let page = 0; page < Math.ceil(expected.length / 8); page++) {
    ui.page(body, page); body = ui.render();
    const rows = nodes(find(body, e => e.type === 'tbody')).filter(e => e.type === 'tr');
    assert.ok(rows.length <= 8); visited.push(...rows.map(row => String(row.key)));
  }
  assert.deepEqual(visited, expected.map(entry => entry.id));
  assert.equal(canonicalStateHash(game), before);
});

test('finance view changes keep the name draft and transaction page while observers can inspect', () => {
  const game = fixture(), ui = financeUI(game); let body = ui.render();
  ui.page(body, 1); ui.view(body, 'company'); body = ui.render();
  const input = find(body, e => e.props.id === 'company-name');
  assert.equal(input.props.disabled, true);
  invoke(input.props.onChange, { target: { value: 'Unsubmitted company draft' } });
  ui.view(body, 'overview'); body = ui.render(); ui.view(body, 'transactions'); body = ui.render();
  assert.equal(find(body, e => componentName(e) === 'WorkspacePager').props.page, 1);
  ui.view(body, 'company'); body = ui.render();
  assert.equal(find(body, e => e.props.id === 'company-name').props.value, 'Unsubmitted company draft');
  assert.equal(find(body, e => e.props.id === 'company-finances-panel-company').props.hidden, false);
  assert.equal(find(body, e => e.props.id === 'company-finances-panel-transactions').props.hidden, true);
  assert.equal(game.slices.company.companies[game.playerCompanyId].name, 'Saved model lab');
});

test('a new week resets the ledger page and uses a truthful empty state after opening week', () => {
  const game = fixture(), ui = financeUI(game); let body = ui.render();
  ui.view(body, 'transactions'); ui.page(body, 1);
  body = ui.render({ ...game, week: game.week + 1 });
  assert.equal(find(body, e => componentName(e) === 'WorkspacePager').props.page, 0);
  const panel = find(body, e => e.props.id === 'company-finances-panel-transactions');
  const note = find(panel, e => e.type === 'p');
  assert.equal(note.props.children, `No company transactions were recorded in Week ${game.week + 1}.`);
});

test('finance keeps the original tabs and the capital task opens the Loans tab', () => {
  const ui = financeUI(fixture());
  const nodes = find(ui.render(), e => componentName(e) === 'WorkspaceTabs').props.items as { id: string; label: string }[];
  assert.deepEqual(nodes.map(item => item.label), ['Overview', 'Transactions', 'Loans', 'Equity & dividends', 'Company name']);
  ui.task('raise-capital'); ui.render();
  const body = ui.render();
  assert.equal(find(body, e => e.props.id === 'company-finances-panel-loans').props.hidden, false);
  ui.view(body, 'equity');
  assert.equal(find(ui.render(), e => e.props.id === 'company-finances-panel-equity').props.hidden, false);
});

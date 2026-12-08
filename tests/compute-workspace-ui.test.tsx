import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { CommandPayload, GameState } from '../src/contracts/types';
import type { StudioTaskId } from '../src/core/studio-tasks';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, canonicalStateHash, createInitialState, deserializeState, getGameView } from '../src/core/index';
import { getComputePools } from '../src/modules/compute-pools';
import { getUiCommandPreview } from '../src/ui/command-preview';
import { ComputePanel } from '../src/ui/panels';
import { StudioEntryTaskProvider } from '../src/ui/studio-interaction-context';

type Element = ReactElement<Record<string, unknown>>;
const noAction = () => assert.fail('Compute inspection must not schedule a command.');
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const item = node as Element;
  return [item, ...elements(item.props.children), ...elements(item.props.summary)];
}
const name = (item: Element) => typeof item.type === 'function' ? item.type.name : item.type;
function find(node: unknown, predicate: (item: Element) => boolean) { const item = elements(node).find(predicate); assert.ok(item, 'Expected a production compute control'); return item; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function selectView(node: unknown, value: string) { invoke(find(node, item => name(item) === 'WorkspaceTabs').props.onChange, value); }
function action(node: unknown, kind: string) { return find(node, item => name(item) === 'ActionControl' && (item.props.payload as CommandPayload | null)?.kind === kind); }

// Keep the real ComputePanel's one retained hook owner. Selectors, field
// handlers, bounds and engine-backed quotes all run unchanged.
function retainedCompute(initial: GameState) {
  let game = initial, task: StudioTaskId = 'allocate-compute', index = 0, dirty = false;
  const values: unknown[] = [];
  const hooks = { ...React, useState: (initial: unknown) => {
    const slot = index++;
    if (!(slot in values)) values[slot] = typeof initial === 'function' ? initial() : initial;
    return [values[slot], (update: unknown) => { const next = typeof update === 'function' ? update(values[slot]) : update; if (!Object.is(next, values[slot])) { values[slot] = next; dirty = true; } }];
  } };
  const file = new URL('../src/ui/panels.tsx', import.meta.url), require = createRequire(file), module = { exports: {} as { ComputePanel: (props: Record<string, unknown>) => React.ReactNode } };
  const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', source)((id: string) => id === 'react' ? hooks : id === './studio-interaction-context'
    ? { ...require(id), useStudioEntryTask: () => task, useStudioTaskActions: () => ({ openTask: (next: StudioTaskId) => { task = next; } }) } : require(id), module, module.exports);
  return { game: (next: GameState) => { game = next; }, task: (next: StudioTaskId) => { task = next; }, render: () => {
    for (let pass = 0; pass < 10; pass++) { index = 0; dirty = false; const body = module.exports.ComputePanel({ game, view: getGameView(game), canAct: true, onQueue: noAction }); if (!dirty) return body; }
    assert.fail('Task navigation must settle without resetting the compute draft.');
  } };
}

test('Compute has flat accessible retained views and keeps the three original sliders and one allocation action', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<StudioEntryTaskProvider value="allocate-compute"><ComputePanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} /></StudioEntryTaskProvider>);
  assert.doesNotMatch(html, /<details\b|<summary\b/);
  assert.equal((html.match(/role="tabpanel"/g) ?? []).length, 5);
  assert.equal((html.match(/role="tabpanel"[^>]*hidden=""/g) ?? []).length, 4);
  assert.equal((html.match(/role="tablist"/g) ?? []).length, 1, 'Allocation, rental and reports share one navigation row');
  assert.doesNotMatch(html, /aria-label="Compute decision"|compute-allocation-summary/);
  assert.equal((html.match(/class="compute-allocation-current"/g) ?? []).length, 3, 'The current allocation is shown once beside each editable workload');
  assert.equal((html.match(/type="range"/g) ?? []).length, 3);
  assert.equal((html.match(/data-studio-review="allocate_compute"/g) ?? []).length, 1);
  for (const [button] of html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)) assert.doesNotMatch(button, /disabled/);
  for (const [button] of html.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)) assert.match(button, /disabled=""/);
  for (const [, target] of html.matchAll(/aria-controls="([^"]+)"/g)) assert.ok(html.includes('id="' + target + '" role="tabpanel"'), target);
  assert.equal(canonicalStateHash(game), before);
});

test('report navigation and named allocation/rental tasks retain exact drafts and the authoritative allocation quote', () => {
  const game = createInitialState(), before = canonicalStateHash(game), ui = retainedCompute(game);
  let body = ui.render();
  for (const [id, value] of [['allocate-serving', '00.75'], ['allocate-research', '0.25'], ['cloud-total', '03']]) {
    invoke(find(body, item => item.props.id === id).props.onChange, { target: { value } }); body = ui.render();
  }
  const payload = action(body, 'allocate_compute').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'allocate_compute', serving: .75 * U, development: 2 * U, research: .25 * U });
  assert.equal(getUiCommandPreview(game, payload).accepted, true);
  for (const view of ['rent', 'usage', 'hardware', 'units', 'allocate']) {
    selectView(body, view); body = ui.render();
    assert.equal(elements(body).filter(item => item.props.role === 'tabpanel' && !item.props.hidden).length, 1);
    assert.deepEqual(action(body, 'allocate_compute').props.payload, payload);
  }
  selectView(body, 'usage'); body = ui.render();
  const advanced = advanceWeek(game); assert.ok(advanced.accepted); ui.game(advanced.state); body = ui.render();
  assert.equal(find(body, item => name(item) === 'WorkspaceTabs').props.value, 'usage', 'Weekly refresh must not change the inspected view');
  ui.task('rent-compute'); body = ui.render();
  assert.equal(find(body, item => name(item) === 'WorkspaceTabs').props.value, 'rent', 'An explicit named rental task reveals the retained form');
  assert.equal(find(body, item => item.props.id === 'cloud-total').props.value, '03');
  assert.deepEqual(action(body, 'set_cloud_capacity').props.payload, { kind: 'set_cloud_capacity', cu: 3 * U });
  ui.task('allocate-compute'); body = ui.render();
  assert.equal(find(body, item => name(item) === 'WorkspaceTabs').props.value, 'allocate');
  assert.equal(find(body, item => item.props.id === 'allocate-serving').props.value, '00.75');
  assert.deepEqual(action(body, 'allocate_compute').props.payload, payload);
  const quote = getUiCommandPreview(advanced.state, payload);
  assert.ok(renderToStaticMarkup(body).includes(quote.reason?.message ?? quote.summary));
  assert.equal(canonicalStateHash(game), before);
});

test('all real work grants and hardware groups remain reachable in bounded pages with retained report positions', () => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-appliance-published.json', import.meta.url), 'utf8')); assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  const game = loaded.state, before = canonicalStateHash(game), fleet = game.slices.compute.fleets[game.playerCompanyId], pools = getComputePools(game), ui = retainedCompute(game);
  assert.ok(fleet.lastGrants.length > 3, 'Use a genuine completed week with multiple request pages');
  assert.ok(pools.length > 1, 'Use actual cloud and owned groups');
  let body = ui.render(); selectView(body, 'usage'); body = ui.render();
  const grants = new Set<string>();
  for (let page = 0; page < Math.ceil(fleet.lastGrants.length / 3); page++) {
    invoke(find(body, item => name(item) === 'WorkspacePager' && item.props.label === 'Compute work requests').props.onChange, page); body = ui.render();
    const rows = elements(body).filter(item => item.props['data-compute-request']); assert.ok(rows.length <= 3);
    rows.forEach(item => grants.add(String(item.props['data-compute-request'])));
  }
  assert.deepEqual([...grants].sort(), fleet.lastGrants.map(grant => grant.requestId).sort());
  const expectedGrantPage = Math.ceil(fleet.lastGrants.length / 3) - 1;
  selectView(body, 'hardware'); body = ui.render(); const visitedPools = new Set<string>();
  for (let page = 0; page < pools.length; page++) {
    invoke(find(body, item => name(item) === 'WorkspacePager' && item.props.label === 'Hardware groups').props.onChange, page); body = ui.render();
    const rows = elements(body).filter(item => item.props['data-compute-pool']); assert.equal(rows.length, 1); visitedPools.add(String(rows[0].props['data-compute-pool']));
  }
  assert.deepEqual([...visitedPools].sort(), pools.map(pool => pool.id).sort());
  selectView(body, 'usage'); body = ui.render(); assert.equal(find(body, item => name(item) === 'WorkspacePager' && item.props.label === 'Compute work requests').props.page, expectedGrantPage);
  selectView(body, 'hardware'); body = ui.render(); assert.equal(find(body, item => name(item) === 'WorkspacePager' && item.props.label === 'Hardware groups').props.page, pools.length - 1);
  assert.equal(canonicalStateHash(game), before);
});

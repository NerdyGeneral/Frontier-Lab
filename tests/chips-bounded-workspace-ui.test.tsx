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
import { CHIP_FOUNDRIES } from '../src/content/silicon-market';
import { advanceWeek, canonicalStateHash, submitCommand } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { getChipView } from '../src/modules/chips';
import { getUiCommandPreview } from '../src/ui/command-preview';
import { getGen2SiliconReadyFixture } from './fixtures/wave28-silicon';

type Element = ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => unknown;
const noAction = () => assert.fail('Browsing chip work must not submit a command.');
let baseline: GameState | undefined;
function fixture() { if (!baseline) { const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-appliance-published.json', import.meta.url), 'utf8')); assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); baseline = loaded.state; } return structuredClone(baseline); }
function elements(node: unknown): Element[] { if (Array.isArray(node)) return node.flatMap(elements); if (!React.isValidElement(node)) return []; const element = node as Element; return [element, ...elements(element.props.children)]; }
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected a production chip control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function change(node: unknown, id: string, value: string) { invoke(find(node, item => item.props.id === id).props.onChange, { target: { value } }); }
function tab(node: unknown, label: string, value: string) { invoke(find(node, item => name(item) === 'WorkspaceTabs' && item.props.label === label).props.onChange, value); }
function action(node: unknown, kind: string) { return find(node, item => name(item) === 'ActionControl' && (item.props.payload as CommandPayload | null)?.kind === kind); }
const html = (node: unknown) => renderToStaticMarkup(node as React.ReactNode);
function verifyTargets(markup: string) { for (const [, id] of markup.matchAll(/role="tab"[^>]*aria-controls="([^"]+)"/g)) assert.ok(markup.includes('id="' + id + '" role="tabpanel"'), id); }

// Keep one frame per real chip/workbench owner. Only hook persistence is
// adapted; production handlers, resource calculations and quotes are unchanged.
function retainedChips() {
  const frames = new Map<string, unknown[]>(); let slots: unknown[] = [], index = 0;
  const hooks = { ...React, useMemo: (fn: () => unknown) => fn(), useState: (initial: unknown) => { const frame = slots, position = index++; if (!(position in frame)) frame[position] = typeof initial === 'function' ? initial() : initial; return [frame[position], (update: unknown) => { frame[position] = typeof update === 'function' ? update(frame[position]) : update; }]; } };
  const file = new URL('../src/ui/chips-panel.tsx', import.meta.url), require = createRequire(file), module = { exports: {} as Record<string, Component> };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
  return { render: (component: string, key: string, game: GameState, extra: Record<string, unknown> = {}) => { slots = frames.get(key) ?? []; frames.set(key, slots); index = 0; return module.exports[component]({ game, canAct: true, onQueue: noAction, ...extra }); } };
}

test('foundry comparison changes the same exact order and keeps one authoritative action beside both views', () => {
  const game = fixture(), before = canonicalStateHash(game), chips = getChipView(game), design = chips.designs[0], ui = retainedChips();
  const render = () => ui.render('ProductionPlan', design.id, game, { chips, design });
  let body = render(); change(body, design.id + '-batch-size', '2'); body = render(); tab(body, 'Production planning view', 'compare'); body = render();
  assert.equal(find(body, item => item.props.id === design.id + '-order-panel-order').props.hidden, true);
  assert.equal(find(body, item => item.props.id === design.id + '-order-panel-compare').props.hidden, false);
  const choices = elements(body).filter(item => item.props.className === 'chip-foundry-choice'); assert.equal(choices.length, Object.keys(CHIP_FOUNDRIES).length);
  invoke(choices[1].props.onClick); body = render();
  const payload = action(body, 'order_chip_batch').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'order_chip_batch', designId: design.id, racks: 2, location: 'colocation', foundry: 'express' });
  assert.equal(find(body, item => name(item) === 'HardwarePurchasePreview').props.payload, payload);
  assert.equal(elements(body).filter(item => name(item) === 'ActionControl').length, 1);
  const quote = getUiCommandPreview(game, payload, CONTENT); assert.ok(html(body).includes(quote.reason?.message ?? quote.summary));
  tab(body, 'Production planning view', 'order'); body = render(); assert.equal(find(body, item => item.props.id === design.id + '-foundry').props.value, 'express');
  assert.doesNotMatch(html(body), /<details\b|<summary\b/); verifyTargets(html(body)); assert.equal(canonicalStateHash(game), before);
});

test('production and payback drafts stay keyed to each chip and never substitute a missing destination', () => {
  let game = fixture(); const command = submitCommand(game, { kind: 'start_chip_design', name: 'Retained second chip', spec: { architecture: 'dense', target: 'training', memory: 'balanced' } }); assert.ok(command.accepted);
  const stepped = advanceWeek(command.state); assert.ok(stepped.accepted); game = stepped.state;
  const chips = getChipView(game), [first, second] = chips.designs, before = canonicalStateHash(game), ui = retainedChips();
  const render = (design: typeof first, view: 'production' | 'payback' = 'production', current = chips) => ui.render('ProductionPlan', design.id, game, { chips: current, design, view });
  let body = render(first); change(body, first.id + '-batch-size', '2'); body = render(first); change(body, first.id + '-foundry', 'express');
  body = render(first, 'payback'); change(body, first.id + '-utilization', '42.50'); body = render(first, 'payback'); tab(body, 'Payback estimate view', 'assumptions');
  body = render(second); change(body, second.id + '-batch-size', '4'); body = render(second); change(body, second.id + '-foundry', 'high-yield');
  body = render(first); assert.equal(find(body, item => item.props.id === first.id + '-batch-size').props.value, 2); assert.equal(find(body, item => item.props.id === first.id + '-foundry').props.value, 'express');
  body = render(first, 'payback'); assert.equal(find(body, item => item.props.id === first.id + '-utilization').props.value, '42.50'); assert.equal(find(body, item => name(item) === 'WorkspaceTabs' && item.props.label === 'Payback estimate view').props.value, 'assumptions');
  assert.doesNotMatch(html(body), /aria-label="Purchase preview"/);
  body = render(second); assert.equal(find(body, item => item.props.id === second.id + '-batch-size').props.value, 4);
  body = render(first, 'production', { ...chips, locations: chips.locations.filter(item => item.id !== 'colocation') });
  assert.equal(find(body, item => item.props.id === first.id + '-batch-location').props.value, 'colocation');
  assert.equal(find(body, item => name(item) === 'ActionControl').props.payload, null); assert.match(html(body), /saved location has not been replaced/);
  assert.equal(find(body, item => name(item) === 'HardwarePurchasePreview').props.payload, null);
  assert.equal(canonicalStateHash(game), before);
});

test('chip progress and resource evidence are disjoint views with the actual grant record retained', () => {
  const ready = getGen2SiliconReadyFixture(), queued = submitCommand(ready.state, { kind: 'start_chip_successor', parentDesignId: ready.parentDesignId, name: 'Resource evidence chip', improvement: 'memory' }); assert.ok(queued.accepted);
  const advanced = advanceWeek(queued.state); assert.ok(advanced.accepted); const game = advanced.state, chips = getChipView(game), design = chips.designs.find(item => item.name === 'Resource evidence chip')!;
  assert.ok(design.currentMeters.grantProof, 'The paid job records its actual grants.');
  const ui = retainedChips(), render = () => ui.render('ChipDesignWorkspace', design.id, game, { chips, design });
  let body = render(), progress = find(body, item => item.props['aria-label'] === 'Chip progress and prototype'), evidence = find(body, item => item.props['aria-label'] === 'Chip resource evidence');
  assert.equal(progress.props.hidden, false); assert.equal(evidence.props.hidden, true); assert.ok(!elements(progress).some(item => item.props.className === 'chip-work-evidence'));
  invoke(find(body, item => item.type === 'button' && item.props.children === 'Resource evidence').props.onClick); body = render();
  progress = find(body, item => item.props['aria-label'] === 'Chip progress and prototype'); evidence = find(body, item => item.props['aria-label'] === 'Chip resource evidence');
  assert.equal(progress.props.hidden, true); assert.equal(evidence.props.hidden, false);
  assert.equal(elements(evidence).filter(item => name(item) === 'ActionControl').length, 0);
  assert.match(html(evidence), /GPU work completed/); assert.match(html(evidence), /Latest connected pool/);
});

test('Gen 2 views retain an exact parent draft and the engine rejects a second successor after real funding', () => {
  const f = getGen2SiliconReadyFixture(), ui = retainedChips(); let game = f.state;
  const render = () => ui.render('SuccessorWorkbenchContent', 'successor', game, { chips: getChipView(game), idPrefix: 'bounded' });
  let body = render(); change(body, 'bounded-successor-name', 'Exact retained successor'); body = render();
  const radios = elements(body).filter(item => item.type === 'input' && item.props.type === 'radio'); invoke(radios[1].props.onChange); body = render();
  for (const view of ['costs', 'project', 'new']) { tab(body, 'Upgrade work area', view); body = render(); }
  tab(body, 'Successor design details', 'comparison'); body = render();
  assert.equal(find(body, item => item.props.id === 'bounded-successor-name').props.value, 'Exact retained successor');
  assert.equal(find(body, item => item.props.id === 'bounded-successor-parent').props.value, f.parentDesignId);
  const payload = action(body, 'start_chip_successor').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'start_chip_successor', parentDesignId: f.parentDesignId, name: 'Exact retained successor', improvement: 'throughput' });
  assert.equal(getUiCommandPreview(game, payload, CONTENT).accepted, true);
  assert.doesNotMatch(html(body), /<details\b|<summary\b/); verifyTargets(html(body));
  const queued = submitCommand(game, payload, CONTENT, 'bounded-gen2-real-funding'); assert.ok(queued.accepted); const advanced = advanceWeek(queued.state); assert.ok(advanced.accepted); game = advanced.state;
  body = render(); assert.equal(find(body, item => name(item) === 'WorkspaceTabs' && item.props.label === 'Upgrade work area').props.value, 'new');
  assert.equal(find(body, item => item.props.id === 'bounded-successor-name').props.value, 'Exact retained successor');
  assert.equal(find(body, item => name(item) === 'WorkspaceTabs' && item.props.label === 'Successor design details').props.value, 'comparison');
  const duplicate = action(body, 'start_chip_successor').props.payload as CommandPayload, rejected = getUiCommandPreview(game, duplicate, CONTENT);
  assert.equal(rejected.accepted, false); assert.match(rejected.reason!.message, /successor|already/i);
});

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
import { ChipUpgradeLadder, type UpgradeDraft } from '../src/ui/silicon-screen';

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
const labelOf = (item: Element) => elements(item.props.children).length ? '' : [item.props.children].flat().join('');
/** Press one button of a row of choices (a batch size, a foundry), found by its visible name. */
function choose(node: unknown, label: string) { invoke(find(node, item => item.type === 'button' && labelOf(item) === label).props.onClick); }
const chosen = (node: unknown, label: string) => find(node, item => item.type === 'button' && labelOf(item) === label).props['aria-pressed'];
function action(node: unknown, kind: string) { return find(node, item => name(item) === 'ActionControl' && (item.props.payload as CommandPayload | null)?.kind === kind); }
const html = (node: unknown) => renderToStaticMarkup(node as React.ReactNode);

// Keep one frame per real chip/workbench owner. Only hook persistence is
// adapted; production handlers, resource calculations and quotes are unchanged.
function retainedChips() {
  const frames = new Map<string, unknown[]>(); let slots: unknown[] = [], index = 0;
  const hooks = { ...React, useMemo: (fn: () => unknown) => fn(), useState: (initial: unknown) => { const frame = slots, position = index++; if (!(position in frame)) frame[position] = typeof initial === 'function' ? initial() : initial; return [frame[position], (update: unknown) => { frame[position] = typeof update === 'function' ? update(frame[position]) : update; }]; } };
  const file = new URL('../src/ui/chip-design-parts.tsx', import.meta.url), require = createRequire(file), module = { exports: {} as Record<string, Component> };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
  return { render: (component: string, key: string, game: GameState, extra: Record<string, unknown> = {}) => { slots = frames.get(key) ?? []; frames.set(key, slots); index = 0; return module.exports[component]({ game, canAct: true, onQueue: noAction, ...extra }); } };
}

test('batch size and foundry change the same exact order, with one action and no views inside the production view', () => {
  const game = fixture(), before = canonicalStateHash(game), chips = getChipView(game), design = chips.designs[0], ui = retainedChips();
  const render = () => ui.render('ProductionPlan', design.id, game, { chips, design });
  let body = render(); choose(body, '2 racks'); body = render();
  const choices = elements(body).filter(item => item.props.className === 'chip-foundry-choice'); assert.equal(choices.length, Object.keys(CHIP_FOUNDRIES).length);
  choose(body, CHIP_FOUNDRIES.express.name); body = render();
  const payload = action(body, 'order_chip_batch').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'order_chip_batch', designId: design.id, racks: 2, location: 'colocation', foundry: 'express' });
  assert.equal(find(body, item => name(item) === 'HardwarePurchasePreview').props.payload, payload);
  assert.equal(elements(body).filter(item => name(item) === 'ActionControl').length, 1);
  const quote = getUiCommandPreview(game, payload, CONTENT); assert.ok(html(body).includes(quote.reason?.message ?? quote.summary));
  assert.equal(chosen(body, CHIP_FOUNDRIES.express.name), true); assert.equal(chosen(body, CHIP_FOUNDRIES.standard.name), false); assert.equal(chosen(body, '2 racks'), true);
  // The order form and the foundry prices are on screen together: nothing to switch between.
  const markup = html(body); assert.match(markup, /Foundry for 2 racks/); assert.match(markup, /Order production/);
  assert.doesNotMatch(markup, /role="tab(list)?"|<details\b|<summary\b|<select[^>]*-(batch-size|foundry)"/); assert.equal(canonicalStateHash(game), before);
});

test('production and payback drafts stay keyed to each chip and never substitute a missing destination', () => {
  let game = fixture(); const command = submitCommand(game, { kind: 'start_chip_design', name: 'Retained second chip', spec: { architecture: 'dense', target: 'training', memory: 'balanced' } }); assert.ok(command.accepted);
  const stepped = advanceWeek(command.state); assert.ok(stepped.accepted); game = stepped.state;
  const chips = getChipView(game), [first, second] = chips.designs, before = canonicalStateHash(game), ui = retainedChips();
  const render = (design: typeof first, view: 'production' | 'payback' = 'production', current = chips) => ui.render('ProductionPlan', design.id, game, { chips: current, design, view });
  let body = render(first); choose(body, '2 racks'); body = render(first); choose(body, CHIP_FOUNDRIES.express.name);
  body = render(first, 'payback'); change(body, first.id + '-utilization', '42.50');
  body = render(second); choose(body, '4 racks'); body = render(second); choose(body, CHIP_FOUNDRIES['high-yield'].name);
  body = render(first); assert.equal(chosen(body, '2 racks'), true); assert.equal(chosen(body, CHIP_FOUNDRIES.express.name), true);
  body = render(first, 'payback'); assert.equal(find(body, item => item.props.id === first.id + '-utilization').props.value, '42.50');
  // The estimate and its assumptions are shown together, for the batch and foundry chosen in Production.
  assert.match(html(body), /<h4>Estimate<\/h4>[\s\S]*<h4>Assumptions<\/h4>/); assert.match(html(body), /Uses the 2-rack batch/);
  assert.equal(find(body, item => item.props['aria-label'] === 'Production order').props.hidden, true); assert.doesNotMatch(html(body), /aria-label="Purchase preview"/);
  body = render(second); assert.equal(chosen(body, '4 racks'), true); assert.equal(chosen(body, CHIP_FOUNDRIES['high-yield'].name), true);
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

test('the upgrade ladder funds the exact Gen 2 draft and the engine rejects the same improvement again', () => {
  const f = getGen2SiliconReadyFixture(); let game = f.state;
  let draft: UpgradeDraft = { name: 'Gen 2 draft', improvement: 'memory' };
  const render = () => { const chips = getChipView(game); return ChipUpgradeLadder({ game, canAct: true, onQueue: noAction, generation: 1, unlockedGeneration: chips.successor.unlockedGeneration,
    parent: chips.successor.parents.find(parent => parent.id === f.parentDesignId), draft, onDraft: (next: UpgradeDraft) => { draft = next; } }); };
  let body = render();
  invoke(find(body, item => item.type === 'input' && item.props.value === 'Gen 2 draft').props.onChange, { target: { value: 'Exact retained successor' } });
  body = render();
  invoke(find(body, item => item.type === 'input' && item.props.type === 'radio' && item.props.value === 'throughput').props.onChange); body = render();
  const payload = action(body, 'start_chip_successor').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'start_chip_successor', parentDesignId: f.parentDesignId, name: 'Exact retained successor', improvement: 'throughput' });
  assert.equal(getUiCommandPreview(game, payload, CONTENT).accepted, true);
  const queued = submitCommand(game, payload, CONTENT, 'bounded-gen2-real-funding'); assert.ok(queued.accepted); const advanced = advanceWeek(queued.state); assert.ok(advanced.accepted); game = advanced.state;
  body = render();
  assert.equal(find(body, item => item.type === 'input' && item.props.type === 'radio' && item.props.value === 'throughput').props.disabled, true);
  assert.match(html(body), /already used from this design/);
  const rejected = getUiCommandPreview(game, payload, CONTENT);
  assert.equal(rejected.accepted, false); assert.match(rejected.reason!.message, /successor|already/i);
});

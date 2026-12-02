import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { SYSTEM_RULES } from '../src/content/wave4-research';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { getAppliedResearchView } from '../src/modules/applied-research';
import { getAdapterBankView } from '../src/modules/adapter-bank';
import { getUiCommandPreview } from '../src/ui/command-preview';
import { AdapterRecords, initialAdapterBankSelection } from '../src/ui/adapter-bank-panel';
import { AppliedResearchPanel, OtherApplications, VariantRecords } from '../src/ui/applied-research-panel';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

type Element = ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => unknown;
const noAction = () => assert.fail('Application inspection must not queue work.');
const props = (game: GameState) => ({ game, view: getGameView(game), canAct: true, onQueue: noAction });
let baseline: GameState | undefined;
function fixture() { if (!baseline) { const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-canary-published.json', import.meta.url), 'utf8')); assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); baseline = loaded.state; } return structuredClone(baseline); }
function elements(node: unknown): Element[] { if (Array.isArray(node)) return node.flatMap(elements); if (!React.isValidElement(node)) return []; const element = node as Element; return [element, ...elements(element.props.children)]; }
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected a production application control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function child(node: unknown, component: string) { const element = find(node, item => name(item) === component); return (element.type as Component)(element.props); }
function tab(node: unknown, label: string, value: string) { invoke(find(node, item => name(item) === 'WorkspaceTabs' && item.props.label === label).props.onChange, value); }
function change(node: unknown, id: string, value: string) { invoke(find(node, item => item.props.id === id).props.onChange, { target: { value } }); }
const html = (node: unknown) => renderToStaticMarkup(node as React.ReactNode);
function verifyTabTargets(markup: string) { for (const [, id] of markup.matchAll(/role="tab"[^>]*aria-controls="([^"]+)"/g)) assert.ok(markup.includes('id="' + id + '" role="tabpanel"'), id); }

// Retain the production parent hooks; descendants and engine selectors/quotes
// remain the actual modules. Hidden work areas do not own a second draft.
function retainedApplied(initial: GameState) {
  let game = initial, index = 0; const slots: unknown[] = [];
  const hooks = { ...React, useEffect: () => undefined, useState: (initial: unknown) => { const slot = index++; if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial; return [slots[slot], (update: unknown) => { slots[slot] = typeof update === 'function' ? update(slots[slot]) : update; }]; } };
  const file = new URL('../src/ui/applied-research-panel.tsx', import.meta.url), require = createRequire(file);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as { AppliedResearchPanel?: Component } };
  new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
  return { render: () => { index = 0; return module.exports.AppliedResearchPanel!(props(game)); }, game: (next: GameState) => { game = next; } };
}

test('every applied work area is flat, selects one body, and exposes valid keyboard tab targets', () => {
  const game = fixture(), before = canonicalStateHash(game), ui = retainedApplied(game);
  for (const area of ['variants', 'supervision', 'assistance', 'adapters', 'applications']) {
    let body = ui.render(); tab(body, 'Applied research work area', area); body = ui.render(); const markup = html(body);
    assert.doesNotMatch(markup, /<details\b|<summary\b/); verifyTabTargets(markup);
    assert.equal(elements(body).filter(item => item.props.role === 'tabpanel' && String(item.props.id).startsWith('applied-research-areas-panel-') && item.props.hidden === false).length, 1);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('variant source and unresearched format remain exact across work areas, records and fresh state', () => {
  const game = fixture(), ui = retainedApplied(game), sourceId = getAppliedResearchView(game, game.playerCompanyId).teachers[0].id;
  let body = ui.render(), form = child(body, 'VariantForm'); change(form, 'variant-source', sourceId);
  body = ui.render(); form = child(body, 'VariantForm'); change(form, 'variant-method', 'memory-format');
  body = ui.render(); form = child(body, 'VariantForm'); const payload = find(form, item => name(item) === 'ActionControl').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'create_model_variant', modelId: sourceId, variant: 'memory-format' });
  const quote = getUiCommandPreview(game, payload, CONTENT); assert.equal(quote.accepted, false); assert.ok(html(body).includes(quote.reason!.message));
  tab(body, 'Deployment variant view', 'saved'); body = ui.render(); tab(body, 'Applied research work area', 'supervision'); body = ui.render();
  tab(body, 'Applied research work area', 'variants'); body = ui.render(); assert.equal(find(body, item => name(item) === 'WorkspaceTabs' && item.props.label === 'Deployment variant view').props.value, 'saved');
  tab(body, 'Deployment variant view', 'create'); ui.game(structuredClone(game)); body = ui.render(); form = child(body, 'VariantForm');
  assert.equal(find(form, item => item.props.id === 'variant-source').props.value, sourceId);
  assert.equal(find(form, item => item.props.id === 'variant-method').props.value, 'memory-format');
  const unavailable = structuredClone(game); delete unavailable.slices.models.versions[sourceId]; ui.game(unavailable); body = ui.render(); form = child(body, 'VariantForm');
  assert.equal(find(form, item => item.props.id === 'variant-source').props.value, sourceId);
  assert.equal(find(form, item => name(item) === 'ActionControl').props.payload, null);
  assert.match(html(body), /selected model is unavailable/i);
});

test('assistant numeric draft survives Settings, meter and work-area navigation; disable targets saved live settings', () => {
  const game = fixture(), a = getAppliedResearchView(game, game.playerCompanyId), rule = SYSTEM_RULES['research-assistant'];
  // Presentation fixture for an installed assistant. These meters are never
  // submitted as paid proof or used to claim engine performance.
  game.slices.research.systemRollouts['ui-assistant'] = { id: 'ui-assistant', companyId: game.playerCompanyId, method: 'research-assistant', startedWeek: 1, requiredWork: rule.work, completedWork: rule.work, requiredStaff: rule.staff, completedStaff: rule.staff, status: 'active', readyWeek: 2, lastBottleneck: '' };
  game.slices.research.assistantsByCompany[game.playerCompanyId] = { companyId: game.playerCompanyId, modelId: a.teachers[0].id, enabled: true, maxAssistedFte: U, lastWeek: game.week, requestedWork: U, executedWork: U / 2, physicalWork: U / 2, reviewStaff: U / 10, assistedStaff: U / 2, bonusStaff: U / 10, lastBottleneck: 'Recorded serving limit.' };
  const ui = retainedApplied(game); let body = ui.render(); tab(body, 'Applied research work area', 'assistance'); body = ui.render();
  let system = child(body, 'SystemApplication'), form = child(system, 'AssistantForm'); change(form, 'research-assistant-model', a.teachers[1].id);
  body = ui.render(); system = child(body, 'SystemApplication'); form = child(system, 'AssistantForm'); change(form, 'assistant-fte', '035');
  body = ui.render(); system = child(body, 'SystemApplication'); tab(system, 'Research assistance view', 'meter'); body = ui.render(); system = child(body, 'SystemApplication');
  const meter = child(system, 'AssistantMeter'), disable = find(meter, item => name(item) === 'ActionControl').props.payload;
  assert.deepEqual(disable, { kind: 'configure_research_assistant', modelId: a.teachers[0].id, maxAssistedFte: U, enabled: false });
  assert.match(html(body), /Recorded serving limit/); assert.doesNotMatch(html(body), /id="assistant-fte"/);
  tab(body, 'Applied research work area', 'adapters'); body = ui.render(); tab(body, 'Applied research work area', 'assistance'); body = ui.render();
  system = child(body, 'SystemApplication'); assert.equal(find(system, item => name(item) === 'WorkspaceTabs').props.value, 'meter');
  tab(system, 'Research assistance view', 'settings'); body = ui.render(); form = child(child(body, 'SystemApplication'), 'AssistantForm');
  assert.equal(find(form, item => item.props.id === 'assistant-fte').props.value, '035');
  const update = find(form, item => name(item) === 'ActionControl').props.payload as Extract<CommandPayload, { kind: 'configure_research_assistant' }>;
  assert.equal(update.modelId, a.teachers[1].id); assert.equal(update.maxAssistedFte, U * 1.75);
});

test('variant records and adapters page through every record while inspecting only one exact selection', () => {
  const game = fixture(), applied = getAppliedResearchView(game, game.playerCompanyId), group = getAdapterBankView(game).groups[0];
  assert.ok(group);
  // Extra display rows exercise bounded presentation only; no game records are changed.
  const expanded = { ...applied, variants: Array.from({ length: 8 }, (_, i) => ({ ...applied.variants[0], id: 'display-variant-' + i, name: 'Display variant ' + i })) };
  let selection = { page: 0, id: null as string | null };
  const render = () => VariantRecords({ ...props(game), applied: expanded, mode: 'saved', selection, onSelection: next => { selection = next; } });
  let body = render(); assert.equal(elements(body).filter(item => item.props['data-variant-choice']).length, 3);
  invoke(find(child(body, 'WorkspacePager'), item => item.type === 'button' && item.props.children === 'Next').props.onClick);
  body = render(); invoke(find(body, item => item.props['data-variant-choice'] === 'display-variant-4').props.onClick); body = render();
  assert.match(html(body), /data-selected-variant="display-variant-4"/); assert.equal([...html(body).matchAll(/data-selected-variant="/g)].length, 1);
  invoke(find(child(body, 'WorkspacePager'), item => item.type === 'button' && item.props.children === 'Next').props.onClick); body = render();
  assert.equal(elements(body).filter(item => item.props['data-variant-choice']).length, 2); assert.match(html(body), /data-selected-variant="display-variant-4"/);
  const many = { ...group, adapters: Array.from({ length: 8 }, (_, i) => ({ ...group.adapters[0], id: 'display-adapter-' + i, name: 'Display adapter ' + i, activeProducts: Array.from({ length: 7 }, (_, j) => 'Product ' + j) })) };
  let bank = initialAdapterBankSelection(); const renderBank = () => AdapterRecords({ group: many, selection: bank, update: patch => { bank = { ...bank, ...patch }; } });
  body = renderBank(); assert.equal(elements(body).filter(item => item.props['data-adapter-choice']).length, 3);
  const pager = find(body, item => name(item) === 'WorkspacePager' && item.props.label === 'Adapters'); invoke(pager.props.onChange, 1);
  body = renderBank(); invoke(find(body, item => item.props['data-adapter-choice'] === 'display-adapter-5').props.onClick); body = renderBank();
  assert.match(html(body), /data-selected-adapter="display-adapter-5"/); assert.equal(elements(body).filter(item => item.type === 'li').length, 3);
  invoke(find(body, item => name(item) === 'WorkspacePager' && item.props.label === 'Adapter products').props.onChange, 2); body = renderBank();
  assert.equal(elements(body).filter(item => item.type === 'li').length, 1); assert.match(html(body), /Product 6/);
});

test('a genuine running variant retains one canonical pause action and its recorded resource blocker', () => {
  const game = fixture(), lab = new NaturalBusinessCampaign(game, 'applied-ui-job');
  lab.queue({ kind: 'allocate_compute', ...lab.fleet.allocation, development: 0 }); lab.step();
  const applied = getAppliedResearchView(lab.state, lab.state.playerCompanyId);
  const source = applied.teachers.find(model => !lab.state.slices.models.versions[model.id].runtimeVariant && !applied.applications.some(item => item.sourceModelId === model.id))!;
  const id = lab.queue({ kind: 'create_model_variant', modelId: source.id, variant: 'compression' }); lab.step();
  const jobId = 'application:' + id, job = lab.state.slices.models.applicationRuns[jobId]; assert.equal(job.status, 'running');
  const before = canonicalStateHash(lab.state), current = getAppliedResearchView(lab.state, lab.state.playerCompanyId);
  const body = VariantRecords({ ...props(lab.state), applied: current, mode: 'jobs', selection: { page: 0, id: jobId }, onSelection: noAction });
  const record = child(body, 'ApplicationRow'), payload = find(record, item => name(item) === 'ActionControl').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'set_job_paused', jobId, paused: true });
  assert.equal(getUiCommandPreview(lab.state, payload, CONTENT).accepted, true);
  assert.equal([...html(body).matchAll(/data-studio-review="set_job_paused"/g)].length, 1);
  assert.ok(html(body).includes(job.lastBottleneck)); assert.equal(canonicalStateHash(lab.state), before);
});

test('application links and adapter subviews remain reachable with retained bank selection and observer controls', () => {
  const game = fixture(), before = canonicalStateHash(game), applied = getAppliedResearchView(game, game.playerCompanyId), ui = retainedApplied(game);
  let body = ui.render(); tab(body, 'Applied research work area', 'adapters'); body = ui.render();
  const bank = find(body, item => name(item) === 'AdapterBankPanel'), group = getAdapterBankView(game).groups[0];
  invoke(bank.props.onSelection, { ...initialAdapterBankSelection(), view: 'models', baseId: group.baseModelId, adapterIds: { [group.baseModelId]: group.adapters[1].id } });
  body = ui.render(); assert.match(html(body), new RegExp('data-selected-adapter="' + group.adapters[1].id + '"'));
  tab(body, 'Applied research work area', 'variants'); body = ui.render(); tab(body, 'Applied research work area', 'adapters'); body = ui.render();
  assert.equal((find(body, item => name(item) === 'AdapterBankPanel').props.selection as { view: string }).view, 'models');
  verifyTabTargets(html(body));
  const links = [0, 1, 2].map(page => html(<OtherApplications applied={applied} page={page} onPage={noAction} />)).join('');
  for (const target of ['data', 'business-commitments', 'capacity-forecast', 'agents', 'models', 'lab-projects']) assert.ok(links.includes('href="#' + target + '"'), target);
  const observer = renderToStaticMarkup(<AppliedResearchPanel {...props(game)} canAct={false} />);
  for (const [button] of observer.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)) assert.match(button, /disabled=""/);
  assert.equal(canonicalStateHash(game), before);
});

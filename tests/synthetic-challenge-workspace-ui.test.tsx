import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { canonicalStateHash, deserializeState } from '../src/core/index';
import { MODEL_CHALLENGES } from '../src/content/model-challenges';
import { getCorpusEvidence } from '../src/modules/lab-planner';
import { ModelChallengesPanel } from '../src/ui/model-challenges-panel';
import { SyntheticDataPanel, ModelCorpusComparison } from '../src/ui/synthetic-data-panel';

type Element = ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => unknown;
function elements(node: unknown): Element[] { if (Array.isArray(node)) return node.flatMap(elements); if (!React.isValidElement(node)) return []; const item = node as Element; return [item, ...elements(item.props.children)]; }
const name = (item: Element) => typeof item.type === 'function' ? item.type.name : item.type;
function find(node: unknown, predicate: (item: Element) => boolean) { const item = elements(node).find(predicate); assert.ok(item, 'Expected production workspace control'); return item; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function tab(node: unknown, label: string, value: string) { invoke(find(node, item => name(item) === 'WorkspaceTabs' && item.props.label === label).props.onChange, value); }
const noAction = () => assert.fail('Inspecting workspaces must not submit a command.');
function fixture() { const result = deserializeState(readFileSync(new URL('./fixtures/wave26-published.json', import.meta.url), 'utf8')); assert.ok(result.ok, result.ok ? undefined : result.error); return result.state; }

/** Execute production hook owners with retained storage. Child workspaces are
 * rendered independently so switching a hidden view cannot reset its inputs. */
function retained() {
  type Frame = { slots: unknown[]; index: number; dirty: boolean };
  const frames = new Map<string, Frame>(); let active: Frame | undefined;
  const state = (initial: unknown) => { assert.ok(active); const frame = active, index = frame.index++; if (!(index in frame.slots)) frame.slots[index] = typeof initial === 'function' ? initial() : initial; return [frame.slots[index], (update: unknown) => { const next = typeof update === 'function' ? update(frame.slots[index]) : update; if (!Object.is(next, frame.slots[index])) { frame.slots[index] = next; frame.dirty = true; } }]; };
  const hooks = { ...React, useState: state, useId: () => state(() => 'test-' + frames.size + '-' + active!.index)[0], useMemo: (factory: () => unknown) => factory(), useEffect: () => {}, useRef: (initial: unknown) => state(() => ({ current: initial }))[0] };
  const modules = new Map<string, Record<string, Component>>();
  function load(moduleName: string) {
    if (modules.has(moduleName)) return modules.get(moduleName)!;
    const file = new URL('../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
    const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const module = { exports: {} };
    const extra = moduleName === 'synthetic-data-panel' ? '; return { ...module.exports, SyntheticGeneration, TargetedTraining, CorpusComparison, CorpusPicker, ComparisonTable };' : '; return module.exports;';
    const loaded = new Function('require', 'module', 'exports', source + extra)((id: string) => id === 'react' ? hooks : require(id), module, module.exports) as Record<string, Component>;
    modules.set(moduleName, loaded); return loaded;
  }
  function render(moduleName: string, component: string, props: Record<string, unknown>, key = component) {
    const owner = load(moduleName)[component]; assert.ok(owner);
    let frame = frames.get(key); if (!frame) { frame = { slots: [], index: 0, dirty: false }; frames.set(key, frame); }
    for (let pass = 0; pass < 10; pass++) { frame.index = 0; frame.dirty = false; active = frame; let result; try { result = owner(props); } finally { active = undefined; } if (!frame.dirty) return result; }
    assert.fail('Production hooks must settle');
  }
  return { render };
}

test('synthetic stages and generation details retain the exact teacher, source and target without dispatch', () => {
  const game = fixture(), before = canonicalStateHash(game), ui = retained(), props = { game, canAct: true, onQueue: noAction };
  let body = ui.render('synthetic-data-panel', 'SyntheticDataPanel', props);
  const generationProps = find(body, item => name(item) === 'SyntheticGeneration').props;
  let generation = ui.render('synthetic-data-panel', 'SyntheticGeneration', generationProps);
  const source = Object.values(game.slices.data.syntheticJobs!)[0]; assert.ok(source);
  const change = (id: string, value: string) => invoke(find(generation, item => item.type === 'select' && item.props.id === id).props.onChange, { target: { value } });
  change('synthetic-domain', source.domain); change('synthetic-teacher', source.teacherModelId); change('synthetic-source', source.sourcePacketId);
  generation = ui.render('synthetic-data-panel', 'SyntheticGeneration', generationProps);
  const expected = { kind: 'start_synthetic_generation', teacherModelId: source.teacherModelId, sourcePacketId: source.sourcePacketId, domain: source.domain };
  assert.deepEqual(find(generation, item => name(item) === 'ActionControl').props.payload, expected);
  tab(generation, 'Generation setup', 'requirements');
  for (const view of ['review', 'train', 'test', 'generate']) { tab(body, 'Synthetic data workflow', view); body = ui.render('synthetic-data-panel', 'SyntheticDataPanel', props); assert.equal(elements(body).filter(item => item.props.role === 'tabpanel' && !item.props.hidden).length, 1); assert.equal(elements(body).filter(item => ['SyntheticGeneration', 'TargetedTraining', 'SyntheticCandidates'].includes(String(name(item)))).length, 3); }
  generation = ui.render('synthetic-data-panel', 'SyntheticGeneration', generationProps);
  assert.equal(find(generation, item => name(item) === 'WorkspaceTabs').props.value, 'requirements');
  assert.deepEqual(find(generation, item => name(item) === 'ActionControl').props.payload, expected);
  change('synthetic-source', 'starter-public');
  generation = ui.render('synthetic-data-panel', 'SyntheticGeneration', generationProps);
  const facts = find(generation, item => item.props.className === 'synthetic-facts');
  const factValues = elements(facts).filter(item => item.type === 'dt' || item.type === 'dd').map(item => item.props.children);
  assert.deepEqual(factValues.slice(-4, -2), ['Data generation', 1]);
  assert.match(renderToStaticMarkup(facts), /<dt>Expected quality<\/dt><dd>\d+(\.\d+)?%<\/dd>/);
  assert.equal(canonicalStateHash(game), before);
});

test('corpus paging keeps all dataset selections and comparisons use their real source evidence', () => {
  const game = fixture(), before = canonicalStateHash(game), ui = retained();
  let body = ui.render('synthetic-data-panel', 'CorpusComparison', { game });
  const seen: string[] = [], selected: string[] = [];
  for (let requestedPage = 0; ; requestedPage++) {
    const picker = find(body, item => name(item) === 'CorpusPicker' && item.props.label === 'Data group A');
    let rendered = ui.render('synthetic-data-panel', 'CorpusPicker', picker.props, 'group-a');
    const pager = find(rendered, item => name(item) === 'WorkspacePager');
    invoke(pager.props.onChange, requestedPage); rendered = ui.render('synthetic-data-panel', 'CorpusPicker', picker.props, 'group-a');
    const inputs = elements(rendered).filter(item => item.type === 'input'); assert.ok(inputs.length <= 4);
    for (const input of inputs) seen.push(String(input.props.id).replace('synthetic-corpus-a-', ''));
    if (inputs[0]) { const packetId = String(inputs[0].props.id).replace('synthetic-corpus-a-', ''); selected.push(packetId); invoke(inputs[0].props.onChange, { target: { checked: true } }); body = ui.render('synthetic-data-panel', 'CorpusComparison', { game }); }
    if ((requestedPage + 1) * 4 >= Number(pager.props.count)) break;
  }
  const owned = Object.values(game.slices.data.packets).filter(packet => packet.companyId === game.playerCompanyId && packet.prepared);
  assert.deepEqual([...new Set(seen)].sort(), owned.map(packet => packet.id).sort());
  tab(body, 'Data comparison views', 'comparison'); body = ui.render('synthetic-data-panel', 'CorpusComparison', { game });
  const evidence = getCorpusEvidence(game, game.playerCompanyId, selected), rows = find(body, item => name(item) === 'ComparisonTable').props.rows as { label: string; left: unknown }[];
  assert.equal(rows.find(row => row.label === 'Distinct sources')?.left, evidence.sourceIds.length);
  assert.equal(rows.find(row => row.label === 'Selected packets')?.left, selected.length);
  tab(body, 'Data comparison views', 'selection'); body = ui.render('synthetic-data-panel', 'CorpusComparison', { game });
  assert.deepEqual(find(body, item => name(item) === 'CorpusPicker' && item.props.label === 'Data group A').props.selected, selected);
  assert.equal(canonicalStateHash(game), before);
});

test('all seven challenges remain selectable with one exact action and bounded retained requirements', () => {
  const game = fixture(), before = canonicalStateHash(game), ui = retained(), props = { game, canAct: true, onQueue: noAction };
  let body = ui.render('model-challenges-panel', 'ModelChallengesPanel', props);
  for (const tier of MODEL_CHALLENGES) {
    invoke(find(body, item => item.type === 'select' && String(item.props.id).startsWith('challenge-suite-')).props.onChange, { target: { value: tier.id } });
    body = ui.render('model-challenges-panel', 'ModelChallengesPanel', props);
    const actions = elements(body).filter(item => name(item) === 'ActionControl'); assert.equal(actions.length, 1);
    const modelId = find(body, item => item.type === 'select' && String(item.props.id).startsWith('challenge-model-')).props.value;
    assert.deepEqual(actions[0].props.payload, { kind: 'evaluate_model', modelId, suiteId: tier.id });
    tab(body, 'Challenge views', 'requirements'); body = ui.render('model-challenges-panel', 'ModelChallengesPanel', props);
    const panel = find(body, item => item.props.role === 'tabpanel' && !item.props.hidden);
    assert.ok(elements(panel).filter(item => item.type === 'li').length <= 3);
    const pager = find(panel, item => name(item) === 'WorkspacePager');
    const count = Number(pager.props.count), visited = new Set<number>();
    for (let page = 0; page < Math.ceil(count / 3); page++) {
      invoke(pager.props.onChange, page); body = ui.render('model-challenges-panel', 'ModelChallengesPanel', props);
      const visible = find(body, item => item.props.role === 'tabpanel' && !item.props.hidden);
      elements(visible).filter(item => item.type === 'li').forEach(item => visited.add(Number(item.key)));
    }
    assert.equal(visited.size, tier.cases);
  }
  const chosen = find(body, item => item.type === 'select' && String(item.props.id).startsWith('challenge-model-')).props.value as string;
  const next = structuredClone(game); delete next.slices.models.versions[chosen];
  body = ui.render('model-challenges-panel', 'ModelChallengesPanel', { ...props, game: next });
  assert.equal(find(body, item => name(item) === 'ActionControl').props.payload, null);
  assert.equal(find(body, item => item.type === 'select' && String(item.props.id).startsWith('challenge-model-')).props.value, chosen);
  assert.equal(canonicalStateHash(game), before);
});

test('flat synthetic, comparison and challenge tabs identify real retained panels', () => {
  const game = fixture();
  for (const node of [<SyntheticDataPanel key="synthetic" game={game} canAct onQueue={noAction} />, <ModelCorpusComparison key="compare" game={game} />, <ModelChallengesPanel key="challenges" game={game} canAct onQueue={noAction} />]) {
    const html = renderToStaticMarkup(node); assert.doesNotMatch(html, /<details\b|<summary\b/);
    for (const [, target] of html.matchAll(/aria-controls="([^"]+)"/g)) assert.ok(html.includes('id="' + target + '"'), 'Tab must control an existing retained panel: ' + target);
  }
});

test('synthetic batch detail survives record changes and a completed selected run never retargets pause', () => {
  const game = fixture(), ui = retained(), props = { game, canAct: true, onQueue: noAction };
  const originalJob = Object.values(game.slices.data.syntheticJobs!)[0]; assert.ok(originalJob);
  // A second presentation record exercises selection only. It is never used as
  // earned evidence or submitted to an engine command.
  const secondId = originalJob.id + '-display-only';
  game.slices.data.syntheticJobs![secondId] = { ...structuredClone(originalJob), id: secondId };
  let body = ui.render('synthetic-data-panel', 'SyntheticDataPanel', props);
  tab(body, 'Synthetic data workflow', 'review'); body = ui.render('synthetic-data-panel', 'SyntheticDataPanel', props);
  const selectBatch = (value: string) => invoke(find(body, item => item.type === 'select').props.onChange, { target: { value } });
  selectBatch(originalJob.id); body = ui.render('synthetic-data-panel', 'SyntheticDataPanel', props);
  invoke(find(body, item => name(item) === 'SyntheticJobCard').props.onDetail, 'history');
  body = ui.render('synthetic-data-panel', 'SyntheticDataPanel', props); selectBatch(secondId);
  body = ui.render('synthetic-data-panel', 'SyntheticDataPanel', props); selectBatch(originalJob.id);
  body = ui.render('synthetic-data-panel', 'SyntheticDataPanel', props);
  assert.equal(find(body, item => name(item) === 'SyntheticJobCard').props.detail, 'history');

  const trainingProps = find(body, item => name(item) === 'TargetedTraining').props;
  const savedRun = (trainingProps.runs as { id: string; status: string }[])[0]; assert.ok(savedRun);
  const runs = [{ ...savedRun, id: 'display-run-a', status: 'paused' }, { ...savedRun, id: 'display-run-b', status: 'paused' }];
  const current = { ...trainingProps, runs };
  let training = ui.render('synthetic-data-panel', 'TargetedTraining', current);
  tab(training, 'Synthetic training views', 'running'); training = ui.render('synthetic-data-panel', 'TargetedTraining', current);
  const running = find(training, item => item.props.role === 'tabpanel' && !item.props.hidden);
  invoke(find(running, item => item.type === 'select').props.onChange, { target: { value: 'display-run-a' } });
  training = ui.render('synthetic-data-panel', 'TargetedTraining', current);
  assert.deepEqual(find(training, item => name(item) === 'ActionControl' && (item.props.payload as { kind?: string })?.kind === 'set_job_paused').props.payload, { kind: 'set_job_paused', jobId: 'display-run-a', paused: false });
  training = ui.render('synthetic-data-panel', 'TargetedTraining', { ...current, runs: [{ ...runs[0], status: 'complete' }, runs[1]] });
  const next = find(training, item => item.props.role === 'tabpanel' && !item.props.hidden);
  assert.equal(find(next, item => item.type === 'select').props.value, 'display-run-a');
  assert.ok(!elements(next).some(item => name(item) === 'ActionControl'));
  assert.ok(elements(next).some(item => item.props.role === 'status'));
});

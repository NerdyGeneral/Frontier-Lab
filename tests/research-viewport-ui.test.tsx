import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { canonicalStateHash, freezeDeep } from '../src/core/canonical';
import { advanceWeek } from '../src/core/engine';
import { deserializeState } from '../src/core/snapshot';
import { researchExperimentBaseline } from '../src/modules/research-programs';
import { getStudioResearchPage, getStudioResearchPageCapacity, getStudioResearchTreeNodes, RESEARCH_MAX_PAGE_SIZE, StudioResearchTree } from '../src/ui/studio-research-tree';
import { StudioResearchMethod } from '../src/ui/studio-research-method';
import { ResearchProgramsWorkspace } from '../src/ui/research-programs-workspace';
import { createPlayerOnlyState } from './fixtures/player-only';
import { advanceResearchWeek, assignResearchRole, queueResearchChoice } from './fixtures/customization-research';

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element; return [element, ...elements(element.props.children)];
}
function find(node: unknown, predicate: (element: Element) => boolean) {
  const found = elements(node).find(predicate); assert.ok(found, 'Expected production control'); return found;
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join(' ');
  if (React.isValidElement(node)) return text((node as Element).props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
const name = (element: Element) => typeof element.type === 'function' ? element.type.name : element.type;
const noAction = () => assert.fail('Research inspection must not submit work.');
function published() {
  const decoded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(decoded.ok, decoded.ok ? undefined : decoded.error);
  if (decoded.state.slices.campaign.progression) return decoded.state;
  const next = advanceWeek(decoded.state, CONTENT); assert.ok(next.accepted, next.reason?.message); return next.state;
}

/** Run production components with retained hook storage. Navigation, models,
 * quotes and catalogue logic remain the real implementation. */
function retainedResearch() {
  type Frame = { slots: unknown[]; index: number; dirty: boolean };
  const frames = new Map<string, Frame>(); let active: Frame | undefined;
  const state = (initial: unknown) => {
    assert.ok(active); const frame = active, index = frame.index++;
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [frame.slots[index], (update: unknown) => { const value = typeof update === 'function' ? update(frame.slots[index]) : update; if (!Object.is(frame.slots[index], value)) { frame.slots[index] = value; frame.dirty = true; } }];
  };
  const hooks = { ...React, useState: state, useId: () => state(() => 'research-test-' + frames.size + '-' + active!.index)[0], useMemo: (factory: () => unknown) => factory(), useRef: (initial: unknown) => state(() => ({ current: initial }))[0], useEffect: () => {} };
  const loaded = new Map<string, Record<string, unknown>>();
  function load(moduleName: string): Record<string, unknown> {
    const previous = loaded.get(moduleName); if (previous) return previous;
    const file = new URL('../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const module = { exports: {} as Record<string, unknown> }; loaded.set(moduleName, module.exports);
    new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : id === './model-workspace-context' ? { useModelWorkspace: () => null } : id === './studio-interaction-context' ? { useContinueTraining: () => null, useStudioTaskActions: () => null, useStudioCommandFlow: () => null } : ['./research-programs-panel', './model-research-panel', './studio-research-tree', './components'].includes(id) ? load(id.slice(2)) : require(id), module, module.exports);
    return module.exports;
  }
  function render(module: string, component: string, props: Record<string, unknown>, key = component) {
    let frame = frames.get(key); if (!frame) { frame = { slots: [], index: 0, dirty: false }; frames.set(key, frame); }
    let result: unknown;
    for (let pass = 0; pass < 12; pass++) {
      frame.index = 0; frame.dirty = false; active = frame;
      try { result = (load(module)[component] as (props: Record<string, unknown>) => unknown)(props); } finally { active = undefined; }
      if (!frame.dirty) return result;
    }
    assert.fail('Production state should settle after consuming a navigation intent.');
  }
  return { render };
}

const props = (game: GameState) => ({ game, canAct: true, onQueue: noAction, onOpenPanel: noAction, onOpenMethod: noAction });

test('viewport capacity pages every discovery without dropping methods at compact heights', () => {
  const nodes = getStudioResearchTreeNodes(createPlayerOnlyState());
  assert.equal(nodes.length, CONTENT.research.length);
  for (const height of [210, 300, 380, 520, 900]) {
    const capacity = getStudioResearchPageCapacity(height); assert.ok(capacity >= 2 && capacity <= 5);
    const first = getStudioResearchPage(nodes, 0, capacity);
    const visited = Array.from({ length: first.pageCount }, (_, page) => getStudioResearchPage(nodes, page, capacity).items).flat();
    assert.deepEqual(visited.map(node => node.id), CONTENT.research.map(node => node.id));
  }
  assert.equal(getStudioResearchPageCapacity(300), 3);
  assert.equal(getStudioResearchPageCapacity(Number.NaN), 5);
  // A height-bounded desktop explorer now fills its height with measured rows, up to fourteen.
  assert.equal(getStudioResearchPageCapacity(477, 71, RESEARCH_MAX_PAGE_SIZE), 6);
  assert.equal(getStudioResearchPageCapacity(2000, 71, RESEARCH_MAX_PAGE_SIZE), RESEARCH_MAX_PAGE_SIZE);
  assert.equal(getStudioResearchPageCapacity(477, Number.NaN, RESEARCH_MAX_PAGE_SIZE), 5);
});

test('discovery and method workspaces keep a single selected view and action outside it', () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game);
  const tree = renderToStaticMarkup(<StudioResearchTree {...props(game)} />);
  assert.doesNotMatch(tree, /research-tree-intro|research-available-now|research-tree-programs-link|<details\b/);
  assert.match(tree, /aria-label="Pan research map"/); assert.match(tree, /aria-label="Research map zoom"/);
  const panes = [...tree.matchAll(/<section[^>]*id="[^"]+-research-(?:benefits|timing|application|path)"[^>]*>/g)].map(match => match[0]);
  assert.equal(panes.length, 4); assert.equal(panes.filter(pane => !/hidden=/.test(pane)).length, 1);
  assert.match(tree, /Path &amp; requirements/);
  assert.doesNotMatch(tree, /id="[^"]+-research-requirements"|research-tree-open-method/);
  const treeAction = tree.split('class="research-decision-action"')[1];
  assert.equal((treeAction.match(/data-studio-review="start_research"/g) ?? []).length, 1);
  assert.doesNotMatch(treeAction, /hidden=/);
  const method = renderToStaticMarkup(<StudioResearchMethod {...props(game)} researchId="R1" />);
  assert.doesNotMatch(method, /<details\b|<summary\b/);
  assert.match(method, /role="tablist" aria-label="Research method views"/);
  const action = method.split('class="studio-method-decision"')[1];
  assert.equal((action.match(/data-studio-review="start_research"/g) ?? []).length, 1);
  assert.doesNotMatch(action, /hidden=/);
  assert.match(method, /Needs staff and compute/);
  assert.equal(canonicalStateHash(game), before);
});

function preparedResearchLab() {
  let game = queueResearchChoice(createPlayerOnlyState(), { kind: 'prepare_data', packetId: CONTENT.starterData.id }, 'canonical-research-data');
  for (let elapsed = 0; elapsed < 12 && !game.slices.data.packets[CONTENT.starterData.id].prepared; elapsed++) game = advanceResearchWeek(game);
  assert.equal(game.slices.data.packets[CONTENT.starterData.id].prepared, true);
  return game;
}

test('the canonical discovery action stays exact through all four detail views and read-only inspection', () => {
  const ui = retainedResearch(), game = preparedResearchLab(), before = canonicalStateHash(game), queued: CommandPayload[] = [];
  freezeDeep(game);
  const current = { ...props(game), onQueue: (payload: CommandPayload) => queued.push(payload), selection: { intentId: 19, researchId: 'R3' } };
  let body = ui.render('studio-research-tree', 'StudioResearchTree', current);
  for (const view of ['Overview', 'Resources', 'Application', 'Path & requirements']) {
    const navigation = find(body, node => node.props['aria-label'] === 'Selected discovery details');
    invoke(find(navigation, node => node.type === 'button' && text(node) === view).props.onClick);
    body = ui.render('studio-research-tree', 'StudioResearchTree', current);
    const detailPanes = elements(body).filter(node => node.type === 'section' && /-research-(?:benefits|timing|application|path)$/.test(String(node.props.id)));
    assert.equal(detailPanes.length, 4); assert.equal(detailPanes.filter(node => !node.props.hidden).length, 1);
    const controls = elements(body).filter(node => name(node) === 'ActionControl');
    assert.equal(controls.length, 1);
    assert.deepEqual(controls[0].props.payload, { kind: 'start_research', researchId: 'R3' });
    const action = ui.render('components', 'ActionControl', controls[0].props, 'direct-funding');
    const button = find(action, node => node.type === 'button');
    assert.equal(button.props.disabled, false);
    assert.equal(button.props['data-studio-action-flow'], 'direct');
    assert.equal(button.props['data-studio-primary-for'], 'research-method');
  }
  const control = find(body, node => name(node) === 'ActionControl');
  invoke(find(ui.render('components', 'ActionControl', control.props, 'direct-funding'), node => node.type === 'button').props.onClick);
  assert.deepEqual(queued, [{ kind: 'start_research', researchId: 'R3' }], 'One click sends the exact selected discovery directly to the ordinary queue.');
  body = ui.render('studio-research-tree', 'StudioResearchTree', { ...current, canAct: false });
  for (const button of elements(find(body, node => node.props['aria-label'] === 'Selected discovery details')).filter(node => node.type === 'button')) assert.notEqual(button.props.disabled, true);
  const readonlyControl = find(body, node => name(node) === 'ActionControl');
  const readonlyAction = ui.render('components', 'ActionControl', readonlyControl.props, 'direct-funding');
  assert.equal(find(readonlyAction, node => node.type === 'button').props.disabled, true);
  assert.deepEqual(readonlyControl.props.payload, { kind: 'start_research', researchId: 'R3' });
  body = ui.render('studio-research-tree', 'StudioResearchTree', { ...current, selection: { intentId: 20, researchId: 'M13' } });
  const lockedControl = find(body, node => name(node) === 'ActionControl');
  assert.deepEqual(lockedControl.props.payload, { kind: 'start_research', researchId: 'M13' }, 'A locked method never borrows a fundable discovery’s identity.');
  assert.equal(find(ui.render('components', 'ActionControl', lockedControl.props, 'direct-funding'), node => node.type === 'button').props.disabled, true);
  assert.equal(queued.length, 1);
  assert.equal(canonicalStateHash(game), before);
});

test('the discovery owner follows paid queued, pause, resume and pending states without duplicate funding', () => {
  const ui = retainedResearch(), emitted: CommandPayload[] = [];
  let game = preparedResearchLab();
  game = assignResearchRole(game, 'ml', 'canonical-research-role');
  game = queueResearchChoice(game, { kind: 'allocate_compute', serving: 0, development: 0, research: 2 * U }, 'canonical-research-compute');
  game = queueResearchChoice(game, { kind: 'start_research', researchId: 'R3' }, 'canonical-research-run');
  const render = () => {
    const before = canonicalStateHash(game); freezeDeep(game);
    const body = ui.render('studio-research-tree', 'StudioResearchTree', { ...props(game), onQueue: (payload: CommandPayload) => emitted.push(payload), selection: { intentId: 30, researchId: 'R3' } });
    assert.equal(canonicalStateHash(game), before); return body;
  };
  const action = (body: unknown) => {
    const controls = elements(body).filter(node => name(node) === 'ActionControl'); assert.equal(controls.length, 1);
    return { control: controls[0], rendered: ui.render('components', 'ActionControl', controls[0].props, 'lifecycle-action') };
  };
  let body = render(), current = action(body);
  assert.deepEqual(current.control.props.payload, { kind: 'start_research', researchId: 'R3' });
  assert.equal(find(current.rendered, node => node.type === 'button').props.disabled, true);
  assert.match(text(current.rendered), new RegExp('Scheduled for Week ' + (game.week + 1)));
  assert.match(text(find(body, node => node.props.className === 'research-decision-action')), /reserved entry fee/);
  game = advanceResearchWeek(game);
  const projectId = 'research-canonical-research-run';
  assert.equal(game.slices.research.projects[projectId].status, 'running');
  const progress = { work: game.slices.research.projects[projectId].completedWork, staff: game.slices.research.projects[projectId].completedStaff };
  body = render(); current = action(body);
  assert.deepEqual(current.control.props.payload, { kind: 'set_research_paused', projectId, paused: true });
  assert.equal(find(current.rendered, node => node.type === 'button').props.disabled, false);
  invoke(find(current.rendered, node => node.type === 'button').props.onClick);
  assert.deepEqual(emitted.at(-1), { kind: 'set_research_paused', projectId, paused: true });
  game = queueResearchChoice(game, emitted.at(-1)!, 'canonical-research-pause');
  body = render(); current = action(body);
  assert.equal(find(current.rendered, node => node.type === 'button').props.disabled, true, 'A queued pause cannot be sent twice.');
  game = advanceResearchWeek(game);
  assert.equal(game.slices.research.projects[projectId].status, 'paused');
  assert.deepEqual({ work: game.slices.research.projects[projectId].completedWork, staff: game.slices.research.projects[projectId].completedStaff }, progress);
  body = render(); current = action(body);
  assert.deepEqual(current.control.props.payload, { kind: 'set_research_paused', projectId, paused: false });
  invoke(find(current.rendered, node => node.type === 'button').props.onClick);
  assert.deepEqual(emitted.at(-1), { kind: 'set_research_paused', projectId, paused: false });
  game = queueResearchChoice(game, emitted.at(-1)!, 'canonical-research-resume');
  body = render(); current = action(body);
  assert.equal(find(current.rendered, node => node.type === 'button').props.disabled, true, 'A queued resume keeps the same project and cannot be submitted twice.');
  for (let elapsed = 0; elapsed < 12 && game.slices.research.projects[projectId].status !== 'complete'; elapsed++) game = advanceResearchWeek(game);
  assert.equal(getStudioResearchTreeNodes(game).find(node => node.id === 'R3')?.status, 'pending');
  body = render();
  assert.equal(elements(body).filter(node => name(node) === 'ActionControl').length, 0);
  const pending = find(body, node => node.props.className === 'research-decision-action');
  assert.match(text(pending), /Ready next week/);
  assert.equal(elements(pending).filter(node => node.type === 'button').length, 0, 'Finished work waits for its real availability week without funding, pause, or application actions.');
  game = advanceResearchWeek(game); body = render();
  const available = find(body, node => node.props.className === 'research-decision-action');
  assert.equal(elements(body).filter(node => name(node) === 'ActionControl').length, 0);
  assert.equal(elements(available).filter(node => node.props['data-research-application'] === 'R3').length, 1);
  assert.equal(Object.values(game.slices.research.projects).filter(project => project.researchId === 'R3' && project.companyId === game.playerCompanyId).length, 1);
  assert.equal(emitted.length, 2, 'Only the explicit pause and resume clicks emit commands during this lifecycle.');
});

test('filtering and paging preserve the exact discovery while missing navigation never substitutes a method', () => {
  const ui = retainedResearch(), game = createPlayerOnlyState();
  const current = { ...props(game), selection: { intentId: 1, researchId: 'R8B' } };
  let body = ui.render('studio-research-tree', 'StudioResearchTree', current);
  assert.equal(find(body, node => node.type === 'aside').props['data-research-method'], 'R8B');
  invoke(find(body, node => node.type === 'input' && node.props.type === 'search').props.onChange, { target: { value: 'synthetic' } });
  body = ui.render('studio-research-tree', 'StudioResearchTree', current);
  assert.equal(find(body, node => node.type === 'aside').props['data-research-method'], 'R8B');
  invoke(find(body, node => node.type === 'button' && text(node) === 'Application').props.onClick);
  body = ui.render('studio-research-tree', 'StudioResearchTree', current);
  assert.equal(find(body, node => node.props['aria-label'] === 'Discovery application').props.hidden, false);
  body = ui.render('studio-research-tree', 'StudioResearchTree', { ...current, selection: { intentId: 2, researchId: 'deleted-discovery' } });
  assert.match(text(body), /This discovery is unavailable/);
  assert.ok(!elements(body).some(node => name(node) === 'ActionControl' || node.props['data-research-method']));
});

test('search crosses era boundaries and selects the exact discovery without scheduling it', () => {
  const ui = retainedResearch(), game = createPlayerOnlyState(), before = canonicalStateHash(game);
  const current = { ...props(game), selection: { intentId: 1, era: 1 } };
  let body = ui.render('studio-research-tree', 'StudioResearchTree', current);
  assert.equal(elements(body).some(node => node.props.id && String(node.props.id).endsWith('-item-frontier2')), false);
  invoke(find(body, node => node.type === 'input' && node.props.type === 'search').props.onChange, { target: { value: 'frontier2' } });
  body = ui.render('studio-research-tree', 'StudioResearchTree', current);
  const result = find(body, node => node.type === 'button' && String(node.props.id).endsWith('-item-frontier2'));
  assert.match(text(result), /Era\s+2/);
  invoke(result.props.onClick);
  body = ui.render('studio-research-tree', 'StudioResearchTree', current);
  assert.equal(find(body, node => node.type === 'aside').props['data-research-method'], 'frontier2');
  assert.equal(canonicalStateHash(game), before);
});

test('method view changes preserve the authoritative exact action and unavailable identity remains explicit', () => {
  const ui = retainedResearch(), game = createPlayerOnlyState(), current = { ...props(game), researchId: 'R1' };
  let body = ui.render('studio-research-method', 'StudioResearchMethod', current);
  for (const view of ['resources', 'record', 'requirements', 'summary']) {
    invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, view);
    body = ui.render('studio-research-method', 'StudioResearchMethod', current);
    const control = find(body, node => name(node) === 'ActionControl');
    assert.deepEqual(control.props.payload, { kind: 'start_research', researchId: 'R1' });
    assert.equal(elements(body).filter(node => node.props.role === 'tabpanel' && !node.props.hidden).length, 1);
  }
  body = ui.render('studio-research-method', 'StudioResearchMethod', { ...current, researchId: 'missing' });
  assert.match(text(body), /This method is unavailable/);
  assert.ok(!elements(body).some(node => name(node) === 'ActionControl'));
});

test('systems candidate drafts survive program and evidence views, and a removed explicit candidate never falls back', () => {
  const ui = retainedResearch(), game = published(), before = canonicalStateHash(game), current = props(game);
  const candidates = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && researchExperimentBaseline(game, model.id));
  assert.ok(candidates.length >= 2);
  let body = ui.render('research-programs-panel', 'ResearchProgramsPanel', current);
  const changeModel = (id: string) => invoke(find(body, node => node.type === 'select' && String(node.props.id).startsWith('program-model-')).props.onChange, { target: { value: id } });
  const chooseProgram = (label: string) => invoke(find(body, node => node.type === 'button' && text(node).startsWith(label)).props.onClick);
  changeModel(candidates[0].id);
  body = ui.render('research-programs-panel', 'ResearchProgramsPanel', current);
  chooseProgram('Verified systems'); body = ui.render('research-programs-panel', 'ResearchProgramsPanel', current); changeModel(candidates[1].id);
  body = ui.render('research-programs-panel', 'ResearchProgramsPanel', current);
  invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, 'evidence');
  body = ui.render('research-programs-panel', 'ResearchProgramsPanel', current);
  chooseProgram('Efficient systems'); body = ui.render('research-programs-panel', 'ResearchProgramsPanel', current);
  assert.equal(find(body, node => node.type === 'select' && String(node.props.id).startsWith('program-model-')).props.value, candidates[0].id);
  chooseProgram('Verified systems'); body = ui.render('research-programs-panel', 'ResearchProgramsPanel', current);
  assert.equal(find(body, node => node.type === 'select' && String(node.props.id).startsWith('program-model-')).props.value, candidates[1].id);
  assert.equal(canonicalStateHash(game), before);
  const changed = structuredClone(game); delete changed.slices.models.versions[candidates[1].id];
  body = ui.render('research-programs-panel', 'ResearchProgramsPanel', { ...current, game: changed });
  assert.match(text(body), /Selected candidate unavailable/);
  assert.equal(find(body, node => node.type === 'select' && String(node.props.id).startsWith('program-model-')).props.value, candidates[1].id);
  assert.ok(!elements(body).some(node => name(node) === 'ActionControl'), 'A disappeared explicit candidate must not create a payload for a different model');
});

test('program type changes retain mounted architecture focus and all program views remain flat', () => {
  const ui = retainedResearch(), game = createPlayerOnlyState(), current = props(game);
  let workspace = ui.render('research-programs-workspace', 'ResearchProgramsWorkspace', current);
  assert.equal(elements(workspace).filter(node => ['ModelResearchPanel', 'ResearchProgramsPanel'].includes(String(name(node)))).length, 2);
  let architecture = ui.render('model-research-panel', 'ModelResearchPanel', current);
  invoke(find(architecture, node => node.type === 'select' && String(node.props.id).startsWith('architecture-focus-')).props.onChange, { target: { value: 'reliability' } });
  architecture = ui.render('model-research-panel', 'ModelResearchPanel', current);
  invoke(find(architecture, node => name(node) === 'WorkspaceTabs').props.onChange, 'history');
  invoke(find(workspace, node => node.type === 'button' && text(node).includes('Architecture program')).props.onClick);
  workspace = ui.render('research-programs-workspace', 'ResearchProgramsWorkspace', current);
  invoke(find(workspace, node => node.type === 'button' && text(node).includes('Systems experiments')).props.onClick);
  workspace = ui.render('research-programs-workspace', 'ResearchProgramsWorkspace', current);
  architecture = ui.render('model-research-panel', 'ModelResearchPanel', current);
  assert.equal(find(architecture, node => node.type === 'select' && String(node.props.id).startsWith('architecture-focus-')).props.value, 'reliability');
  assert.equal(find(architecture, node => name(node) === 'WorkspaceTabs').props.value, 'history');
  assert.deepEqual(find(architecture, node => name(node) === 'ActionControl').props.payload, { kind: 'start_model_research', focus: 'reliability' });
  const html = renderToStaticMarkup(<ResearchProgramsWorkspace {...current} />);
  assert.doesNotMatch(html, /<details\b|<summary\b/);
  assert.match(html, /Paid evidence/); assert.match(html, /Earned knowledge/); assert.match(html, /Paid history/);
});

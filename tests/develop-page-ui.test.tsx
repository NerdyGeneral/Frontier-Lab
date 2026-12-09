import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import * as React from 'react';
import ts from 'typescript';
import { CONTENT } from '../src/content/catalog';
import { MODEL_CUSTOMIZATION_OPTIONS } from '../src/content/model-customization';
import { TRAINING_WORKSPACES } from '../src/content/model-designs';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { CommandPayload } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { ModelWorkspaceController, type ModelWorkspacePersistence } from '../src/persistence/model-workspace';
import type { TrainingOptions, TrainingPreview } from '../src/modules/lab-planner';
import { designResearchSection, type DevelopFocus } from '../src/ui/develop-page';
import type { ModelWorkspace } from '../src/ui/model-workspace-context';
import { componentName as name, elements, find, invoke, retainedTrainingUi, type Element } from './helpers/retained-training-ui';
import { createPlayerOnlyState } from './fixtures/player-only';

const child = (node: unknown, component: string) => find(node, element => name(element) === component);
const byId = (node: unknown, id: string) => find(node, element => element.props.id === id);
const change = (control: Element, value: string) => invoke(control.props.onChange, { target: { value } });
const payload = (body: unknown) => child(body, 'ActionControl').props.payload as Extract<CommandPayload, { kind: 'start_training' }>;
const chooseCustom = (body: unknown) => invoke(find(body, element => element.type === 'button' && element.props['aria-label'] === 'Use your custom design').props.onClick);

/** Runs the settings-tab hook with state that persists and effects that fire at once, against a fake page. */
function sectionTabHook() {
  const file = new URL('../src/ui/develop-page.tsx', import.meta.url), require = createRequire(file);
  const slots: { current: unknown }[] = [];
  let index = 0;
  const slot = (value: unknown) => (slots[index++] ??= { current: value });
  const hooks = { ...React, useRef: slot, useEffect: (effect: () => void) => { effect(); },
    useState: (value: unknown) => { const state = slot(value); return [state.current, (next: unknown) => { state.current = next; }]; } };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
  const hook = module.exports.useDevelopSection as (formId: string, focus: DevelopFocus | null) => [string, (section: string) => void];
  return (formId: string, focus: DevelopFocus | null) => { index = 0; hook(formId, focus); index = 0; return hook(formId, focus); };
}

test('a research deep link lands on the section its unlock changes', () => {
  const option = (key: keyof typeof MODEL_CUSTOMIZATION_OPTIONS) => MODEL_CUSTOMIZATION_OPTIONS[key].find(item => item.requiredResearch)!.requiredResearch!;
  assert.equal(designResearchSection(option('attention')), 'architecture');
  assert.equal(designResearchSection(option('contextWindow')), 'architecture');
  assert.equal(designResearchSection(option('precision')), 'architecture');
  assert.equal(designResearchSection(option('objective')), 'learning');
  assert.equal(designResearchSection(option('behavior')), 'learning');
  assert.equal(designResearchSection('A1'), 'system', 'AI-system research opens the AI system section');
  const workspace = Object.values(TRAINING_WORKSPACES).find(item => item.researchId)!.researchId!;
  assert.equal(designResearchSection(workspace), 'budget', 'a training workspace is a budget choice');
  for (const id of ['T5', 'T6', 'T13', 'T16']) assert.equal(designResearchSection(id), 'architecture', id);
});

test('a deep link opens its settings tab and focuses that tab once per request', () => {
  const run = sectionTabHook(), focused: string[] = [], previous = globalThis.document;
  Object.assign(globalThis, { document: { getElementById: (id: string) => ({ focus: () => focused.push(id) }) } });
  try {
    assert.equal(run('form', null)[0], 'plan', 'The page opens on the Plan tab.');
    assert.equal(run('form', { section: 'mix', requestId: 4 })[0], 'mix');
    const [, choose] = run('form', { section: 'mix', requestId: 4 });
    choose('budget');
    assert.equal(run('form', { section: 'mix', requestId: 4 })[0], 'budget', 'A repeated request does not pull the player back from the tab they chose.');
    assert.equal(run('form', { section: 'architecture', requestId: 5 })[0], 'architecture');
    assert.equal(run('form', null)[0], 'architecture');
  } finally { Object.assign(globalThis, { document: previous }); }
  assert.deepEqual(focused, ['form-tab-mix', 'form-tab-architecture']);
  const opened = sectionTabHook();
  assert.equal(opened('form', { section: 'system', requestId: 9 })[0], 'system', 'A page opened by a deep link starts on its tab.');
});

test('studio intents ask the form for the section they belong to', () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const render = () => ui.render('lab-panels', 'LabPanel', 'intent-focus');
  const focus = () => child(render(), 'ModelDesigner').props.focus;
  ui.training({ intentId: 901, packetId: CONTENT.starterData.id });
  assert.deepEqual(focus(), { section: 'mix', requestId: 901 }, 'choosing a dataset elsewhere opens the Data mix section');
  ui.training({ intentId: 902, designer: 'custom' });
  assert.deepEqual(focus(), { section: 'learning', requestId: 902 });
  ui.training({ intentId: 903, eraSized: 2 });
  assert.deepEqual(focus(), { section: 'architecture', requestId: 903 });
  const research = MODEL_CUSTOMIZATION_OPTIONS.contextWindow.find(item => item.requiredResearch)!.requiredResearch!;
  ui.training({ intentId: 904, designResearchId: research });
  assert.deepEqual(focus(), { section: 'architecture', requestId: 904 });
  ui.training({ intentId: 905, guidedRecipeId: 'calibration-curriculum' });
  assert.equal((focus() as DevelopFocus).section, 'learning');
  assert.equal(canonicalStateHash(game), before);
});

test('the summary follows the form: a standard recipe change and a custom design change both reach the forecast and the phone bar', () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const render = () => ui.render('lab-panels', 'LabPanel', 'summary-follows');
  let body = render();
  const guided = () => child(body, 'GuidedTrainingForecast').props;
  const firstForecast = guided().forecast as TrainingPreview;
  change(byId(body, 'training-profile'), 'ambitious'); body = render();
  assert.equal((guided().options as TrainingOptions).profile, 'ambitious');
  assert.equal(payload(body).profile, 'ambitious', 'the start action and the summary read the same choices');
  assert.notDeepEqual(guided().forecast, firstForecast, 'a larger profile changes the forecast');
  assert.equal(child(body, 'DevelopHeadline').props.forecast, guided().forecast, 'the phone bar reads the same forecast');

  chooseCustom(body); body = render();
  const designer = child(body, 'ModelDesigner').props, value = designer.value as ModelDesignSpec;
  const budget = value.computeBudgetCUw * 2;
  invoke(designer.onChange, { ...value, computeBudgetCUw: budget }); body = render();
  assert.equal((child(body, 'ModelDesignForecast').props.value as ModelDesignSpec).computeBudgetCUw, budget);
  assert.equal(payload(body).modelDesign?.computeBudgetCUw, budget);
  assert.equal((child(body, 'DevelopHeadline').props.forecast as TrainingPreview).workCUw, budget, 'the phone bar shows the new budget');
  assert.equal(child(body, 'DevelopLayout').props.stale, false, 'the harness applies the deferred forecast at once');
  assert.equal(canonicalStateHash(game), before);
});

const binding = (bytes: string) => ({ algorithm: 'SHA-256' as const, digest: createHash('sha256').update(bytes).digest('hex'), byteLength: Buffer.byteLength(bytes) });
function savedPlans() {
  let metadata: string | null = null, tokens = 0;
  const io: ModelWorkspacePersistence = { read: () => metadata, write: text => { metadata = text; }, remove: () => { metadata = null; },
    snapshotMatches: bytes => bytes === 'campaign', hash: async bytes => binding(bytes), token: () => (++tokens).toString(16).padStart(32, '0') };
  const controller = new ModelWorkspaceController(io);
  controller.open({ playerId: 'player', mode: 'owner', savedBytes: 'campaign' });
  const snapshot = (): ModelWorkspace => ({ ...controller.getSnapshot(), setDraft: controller.setDraft, saveBlueprint: controller.saveBlueprint,
    deleteBlueprint: controller.deleteBlueprint, setDevelopmentGoal: controller.setDevelopmentGoal });
  return { controller, snapshot };
}

test('saved plans save the current plan, load it back into the form and delete it', async () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game), ui = retainedTrainingUi(game), plans = savedPlans();
  await new Promise<void>(resolve => setImmediate(resolve));
  ui.workspace(plans.snapshot());
  const render = () => { ui.workspace(plans.snapshot()); return ui.render('lab-panels', 'LabPanel', 'saved-plans'); };
  const menu = (body: unknown) => ui.renderElement('saved-plans-menu', child(body, 'SavedPlansMenu'));
  const buttonIn = (node: unknown, text: string) => find(node, element => element.type === 'button' && ([element.props.children].flat().join('') === text || element.props['aria-label'] === text));
  let body = render();
  change(byId(body, 'training-profile'), 'ambitious'); body = render();
  const saved = payload(body);
  assert.equal(child(body, 'SavedPlansMenu').props.training, saved, 'the menu saves exactly what the start action would start');
  invoke(buttonIn(menu(body), 'Save current plan').props.onClick);
  assert.match(String(elements(menu(body)).find(element => element.props.role === 'status')?.props.children), /name/, 'an unnamed standard plan asks for a name');
  change(find(menu(body), element => element.type === 'input'), 'Ambitious starter');
  invoke(buttonIn(menu(body), 'Save current plan').props.onClick);
  assert.equal(plans.controller.getSnapshot().blueprints.length, 1);
  assert.deepEqual(plans.controller.getSnapshot().blueprints[0].training, saved);
  change(byId(body = render(), 'training-profile'), 'balanced'); body = render();
  assert.equal(payload(body).profile, 'balanced');
  const name = plans.controller.getSnapshot().blueprints[0].name;
  let opened = true;
  invoke(buttonIn(menu(body), 'Load').props.onClick, { currentTarget: { closest: () => ({ removeAttribute: () => { opened = false; } }) } });
  body = render();
  assert.equal(payload(body).profile, 'ambitious', 'loading restores the saved choices into the form');
  assert.equal(byId(body, 'training-profile').props.value, 'ambitious');
  assert.equal(opened, false, 'the menu closes after loading');
  assert.match(String(elements(menu(body)).find(element => element.props.role === 'status')?.props.children), /Loaded/);
  invoke(buttonIn(menu(body), `Delete ${name}`).props.onClick); body = render();
  assert.equal(plans.controller.getSnapshot().blueprints.length, 0);
  assert.ok(elements(menu(body)).some(element => element.props.children === 'No saved plans yet.'));
  assert.equal(payload(body).profile, 'ambitious', 'deleting a plan leaves the form as it is');
  assert.equal(canonicalStateHash(game), before);
});

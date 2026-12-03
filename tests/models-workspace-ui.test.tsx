import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { EvaluationReport, GameState } from '../src/contracts/types';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { ModelsPanel } from '../src/ui/lab-panels';
import { ModelEvaluationReport } from '../src/ui/model-evaluation-report';
import { IndependentHoldoutDetails } from '../src/ui/independent-holdout-details';
import { PolicyHoldoutDetails } from '../src/ui/policy-details';
import { ModelChallengeReportDetails } from '../src/ui/model-challenges-panel';
import { ReplayReceiptDetails } from '../src/ui/replay-training-controls';
import { StudioModelSelectionProvider } from '../src/ui/studio-interaction-context';
import type { StudioModelSelection, StudioResearchApplicationSelection } from '../src/ui/studio-interaction-context';

type Element = ReactElement<Record<string, unknown>>;
type Frame = { slots: unknown[]; index: number; changed: boolean };
const noAction = () => assert.fail('Inspecting models must not queue a game command.');
function fixture() {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
function reports(game: GameState) { return Object.values(game.slices.models.reports).filter(report => report.companyId === game.playerCompanyId); }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children), ...elements(element.props.trainingRecord)];
}
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) { const result = elements(node).find(predicate); assert.ok(result, 'Expected a production control'); return result; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function change(node: unknown, id: string, value: string) { invoke(find(node, element => element.props.id === id).props.onChange, { target: { value } }); }
function tabs(node: unknown, label: string) { return find(node, element => name(element) === 'WorkspaceTabs' && element.props.label === label); }

// Run the production hook owners with retained frames. Only React hook storage
// and navigation context are adapted; model/report records and handlers are real.
function retainedUi(game: GameState) {
  const frames = new Map<string, Frame>(), modules = new Map<string, Record<string, unknown>>();
  let active: Frame | undefined, modelSelection: StudioModelSelection | null = null, application: StudioResearchApplicationSelection | null = null;
  const continued: string[] = [];
  function useState(initial: unknown) {
    assert.ok(active); const owner = active, index = owner.index++;
    if (!(index in owner.slots)) owner.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [owner.slots[index], (update: unknown) => {
      const next = typeof update === 'function' ? update(owner.slots[index]) : update;
      if (!Object.is(next, owner.slots[index])) { owner.slots[index] = next; owner.changed = true; }
    }];
  }
  const hooks = {
    ...React, useState,
    useId: () => useState(() => 'models-test-' + frames.size + '-' + active!.index)[0],
    useRef: (initial: unknown) => useState(() => ({ current: initial }))[0],
  };
  const context = {
    useStudioModelSelection: () => modelSelection, useStudioResearchApplicationSelection: () => application,
    useStudioTaskMode: () => 'evaluate-model', useContinueTraining: () => (modelId: string) => continued.push(modelId),
    useStudioTaskActions: () => ({ launchBasicChat: noAction, reviewResources: noAction, openResearchApplication: noAction }),
  };
  const adapted = ['lab-panels', 'model-evaluation-report', 'model-development-charts', 'workload-evaluation-panel'];
  function load(moduleName: string): Record<string, unknown> {
    const cached = modules.get(moduleName); if (cached) return cached;
    const file = new URL('../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const module = { exports: {} as Record<string, unknown> }; modules.set(moduleName, module.exports);
    new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : id === './studio-interaction-context' ? context
      : id.startsWith('./') && adapted.includes(id.slice(2)) ? load(id.slice(2)) : require(id), module, module.exports);
    return module.exports;
  }
  function renderElement(key: string, element: Element) {
    let owner = frames.get(key); if (!owner) { owner = { slots: [], index: 0, changed: false }; frames.set(key, owner); }
    for (let pass = 0; pass < 15; pass++) {
      owner.index = 0; owner.changed = false; active = owner;
      let output: unknown;
      try { output = (element.type as (props: Record<string, unknown>) => unknown)(element.props); } finally { active = undefined; }
      if (!owner.changed) return output;
    }
    assert.fail('Model navigation must settle without a render loop.');
  }
  function render(moduleName: string, component: string, key: string, extra: Record<string, unknown> = {}) {
    return renderElement(key, React.createElement(load(moduleName)[component] as React.ComponentType<Record<string, unknown>>,
      { game, view: getGameView(game), canAct: false, onQueue: noAction, ...extra }));
  }
  return { render, renderElement, continued, model: (value: StudioModelSelection) => { modelSelection = value; }, application: (value: StudioResearchApplicationSelection) => { application = value; } };
}

test('progressed Models has three retained flat views and one standard evaluation command for observers', () => {
  const game = fixture(), hash = canonicalStateHash(game);
  const tested = reports(game).find(report => report.suiteId === 'expanded-capabilities-1' && !reports(game).some(other => other.modelId === report.modelId && other.suiteId === 'basic-conversation-1'))!;
  const html = renderToStaticMarkup(<StudioModelSelectionProvider value={{ intentId: 1, modelId: tested.modelId }}>
    <ModelsPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />
  </StudioModelSelectionProvider>);
  assert.doesNotMatch(html, /<(?:details|summary)\b/);
  for (const label of ['Evaluation', 'Model profile', 'History']) assert.ok(html.includes('>' + label + '</button>'));
  assert.equal((html.match(/class="models-workspace-view"/g) ?? []).length, 3);
  assert.equal((html.match(/class="models-workspace-view"[^>]*hidden=""/g) ?? []).length, 2);
  const standard = html.split('class="models-standard-view"')[1].split('class="models-profile-grid"')[0];
  const command = [...standard.matchAll(/<button\b[^>]*data-studio-primary-for="evaluate-model"[^>]*>/g)];
  assert.equal(command.length, 1); assert.match(command[0][0], /disabled=""/);
  for (const [button] of html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)) assert.doesNotMatch(button, /disabled=/);
  for (const id of ['inspect-model', 'evaluation-suite']) assert.doesNotMatch(html.match(new RegExp('<select\\b[^>]*id="' + id + '"[^>]*>'))?.[0] ?? '', /disabled=/);
  assert.equal(canonicalStateHash(game), hash);
});

test('exact report and research intents open Evaluation once without taking over later view choices', () => {
  const game = fixture(), ui = retainedUi(game), hash = canonicalStateHash(game), report = reports(game).find(item => item.suiteId === 'expanded-capabilities-1')!;
  const render = () => ui.render('lab-panels', 'ModelsPanel', 'models');
  ui.model({ intentId: 1, modelId: report.modelId, reportId: report.id });
  let body = render(); assert.equal(tabs(body, 'Models workspace views').props.value, 'evaluation');
  assert.equal(find(body, element => element.props.id === 'evaluation-suite').props.value, report.suiteId);
  assert.equal((find(body, element => name(element) === 'ModelEvaluationReport').props.report as EvaluationReport).id, report.id);
  invoke(tabs(body, 'Models workspace views').props.onChange, 'history'); body = render();
  assert.equal(tabs(body, 'Models workspace views').props.value, 'history');
  assert.ok(find(body, element => name(element) === 'ModelEvaluationReport'));
  assert.ok(find(body, element => name(element) === 'WorkloadEvaluationWorkspace'));
  ui.application({ intentId: 2, researchId: 'R1B', modelId: report.modelId }); body = render();
  assert.equal(tabs(body, 'Models workspace views').props.value, 'evaluation');
  assert.equal(find(body, element => element.props.id === 'evaluation-suite').props.value, 'workload-slices-1');
  change(body, 'evaluation-suite', 'behavior-cases-1');
  invoke(tabs(body, 'Models workspace views').props.onChange, 'profile'); body = render();
  assert.equal(tabs(body, 'Models workspace views').props.value, 'profile');
  assert.equal(find(body, element => element.props.id === 'evaluation-suite').props.value, 'behavior-cases-1');
  ui.model({ intentId: 3, modelId: 'missing-exact-model', reportId: report.id }); body = render();
  assert.equal(find(body, element => element.props.id === 'inspect-model').props.value, '');
  assert.ok(!elements(body).some(element => name(element) === 'ActionControl'));
  assert.equal(canonicalStateHash(game), hash);
});

test('the workload pair and exact unavailable report remain mounted through Models views and suite changes', () => {
  const game = fixture(), ui = retainedUi(game), owned = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId);
  const [primary, comparison] = owned.filter(model => model.id !== 'seed-0');
  ui.application({ intentId: 1, researchId: 'R1B', modelId: primary.id });
  const render = () => ui.render('lab-panels', 'ModelsPanel', 'models');
  const comparisonView = (body: unknown) => ui.renderElement('comparison', find(body, element => name(element) === 'WorkloadEvaluationWorkspace'));
  let parent = render(), body = comparisonView(parent);
  const select = find(body, element => element.type === 'select' && String(element.props.id).endsWith('-comparison-model'));
  invoke(select.props.onChange, { target: { value: comparison.id } }); body = comparisonView(render());
  invoke(find(body, element => name(element) === 'WorkloadReportSelect' && element.props.label === 'Saved comparison evidence').props.onChange, 'exact-unavailable-report');
  parent = render(); invoke(tabs(parent, 'Models workspace views').props.onChange, 'history'); parent = render();
  assert.equal(tabs(parent, 'Models workspace views').props.value, 'history'); body = comparisonView(parent);
  assert.equal(find(body, element => element.type === 'select' && String(element.props.id).endsWith('-comparison-model')).props.value, comparison.id);
  change(parent, 'evaluation-suite', 'basic-conversation-1'); body = comparisonView(render());
  assert.equal(find(body, element => name(element) === 'WorkloadReportSelect' && element.props.label === 'Saved comparison evidence').props.value, 'exact-unavailable-report');
  parent = render(); change(parent, 'evaluation-suite', 'workload-slices-1'); invoke(tabs(parent, 'Models workspace views').props.onChange, 'evaluation'); body = comparisonView(render());
  assert.equal(find(body, element => element.type === 'select' && String(element.props.id).endsWith('-comparison-model')).props.value, comparison.id);
  assert.equal(find(body, element => name(element) === 'WorkloadReportSelect' && element.props.label === 'Saved comparison evidence').props.value, 'exact-unavailable-report');
});

test('report case pages are bounded and retained per exact report across result and model comparisons', () => {
  const game = fixture(), ui = retainedUi(game), [report, other] = reports(game).filter(item => item.suiteId === 'expanded-capabilities-1');
  const render = (selected = report) => ui.render('model-evaluation-report', 'ModelEvaluationReport', 'report', { report: selected, model: game.slices.models.versions[selected.modelId], basicChatEligible: true });
  let body = render(); invoke(tabs(body, 'Evaluation report views').props.onChange, 'cases'); body = render();
  const pager = find(body, element => name(element) === 'WorkspacePager'); assert.equal(pager.props.count, 100); assert.equal(pager.props.size, 10);
  assert.equal(elements(body).filter(element => element.type === 'li').length, 10);
  invoke(pager.props.onChange, 9); body = render();
  assert.equal(find(body, element => element.type === 'ol').props.start, 91);
  invoke(tabs(body, 'Evaluation report views').props.onChange, 'result'); body = render();
  assert.equal(find(body, element => name(element) === 'WorkspacePager').props.page, 9);
  body = render(other); assert.equal(tabs(body, 'Evaluation report views').props.value, 'result');
  assert.equal(find(body, element => name(element) === 'WorkspacePager').props.page, 0);
  body = render(); assert.equal(find(body, element => name(element) === 'WorkspacePager').props.page, 9);
  invoke(tabs(body, 'Evaluation report views').props.onChange, 'cases'); body = render();
  assert.equal(find(body, element => element.type === 'ol').props.start, 91);
});

test('all saved report types and replay receipts flatten only in the Models presentation', () => {
  const game = fixture(), own = reports(game), hash = canonicalStateHash(game);
  for (const report of [own.find(item => item.holdout), own.find(item => item.policy), own.find(item => item.challenge)]) {
    assert.ok(report); const model = game.slices.models.versions[report.modelId];
    const html = renderToStaticMarkup(<ModelEvaluationReport report={report} model={model} basicChatEligible={false} />);
    assert.doesNotMatch(html, /<(?:details|summary)\b/);
    const standalone = report.holdout ? <IndependentHoldoutDetails report={report} /> : report.policy ? <PolicyHoldoutDetails report={report} /> : <ModelChallengeReportDetails report={report} model={model} />;
    assert.match(renderToStaticMarkup(standalone), /<details/);
    if (report.holdout) {
      const cases = html.split('aria-label="Reserved case outcomes"')[1];
      assert.equal((cases.match(/<tr>/g) ?? []).length, 11, 'A 100-case holdout renders 10 rows plus its header.');
    }
  }
  const replay = Object.values(game.slices.models.trainingRuns).find(run => run.companyId === game.playerCompanyId && run.plan?.replay)?.plan?.replay;
  assert.ok(replay);
  assert.doesNotMatch(renderToStaticMarkup(<ReplayReceiptDetails replay={replay} embedded />), /<details/);
  assert.match(renderToStaticMarkup(<ReplayReceiptDetails replay={replay} />), /<details/);
  assert.equal(canonicalStateHash(game), hash);
});

test('history keeps the selected skill and page while bounding a long saved branch to eight rows', () => {
  const game = createInitialState(), root = Object.values(game.slices.models.versions).find(model => model.companyId === game.playerCompanyId)!;
  let model = root;
  for (let i = 1; i <= 22; i++) {
    model = { ...model, id: 'history-' + i, name: 'Saved version ' + i, parentModelId: model.id, createdWeek: i, capabilityBps: { ...model.capabilityBps, conversation: 2000 + i * 100 } };
    game.slices.models.versions[model.id] = model;
  }
  const ui = retainedUi(game), hash = canonicalStateHash(game);
  const render = () => ui.render('model-development-charts', 'ModelVersionHistoryChart', 'history', { model });
  let body = render(); const skill = find(body, element => element.type === 'select'); invoke(skill.props.onChange, { target: { value: 'documents' } });
  invoke(tabs(body, 'Model history views').props.onChange, 'versions'); body = render();
  const versionRows = () => elements(find(body, element => element.props.role === 'tabpanel' && String(element.props.id).endsWith('-panel-versions'))).filter(element => element.type === 'th' && element.props.scope === 'row');
  assert.equal(versionRows().length, 8); assert.equal(versionRows()[0].props.children, 'Saved version 22');
  const pager = find(body, element => name(element) === 'WorkspacePager'); assert.equal(pager.props.count, 23);
  invoke(pager.props.onChange, 2); body = render(); assert.equal(versionRows().length, 7);
  invoke(tabs(body, 'Model history views').props.onChange, 'trend'); body = render();
  assert.equal(find(body, element => element.type === 'select').props.value, 'documents');
  invoke(tabs(body, 'Model history views').props.onChange, 'versions'); body = render();
  assert.equal(find(body, element => name(element) === 'WorkspacePager').props.page, 2); assert.equal(versionRows().length, 7);
  const html = renderToStaticMarkup(body as React.ReactElement); assert.doesNotMatch(html, /<details/);
  assert.equal(canonicalStateHash(game), hash);
});

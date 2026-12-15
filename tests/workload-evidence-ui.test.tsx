import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { getStudioSection } from '../src/core/studio-navigation';
import { deserializeState } from '../src/core/snapshot';
import { resolveProductRouting } from '../src/modules/calibrated-routing';
import { efficiencyInstall } from '../src/modules/product-efficiency';
import { renderModels, selectedModelId } from './helpers/models-screen';
import { ProductRoutingControls, RoutingModeChoices } from '../src/ui/calibrated-routing-controls';
import { ProductControlSectionsProvider } from '../src/ui/product-control-section';
import { StudioResearchTree } from '../src/ui/studio-research-tree';
import { getResearchApplicationNavigation } from '../src/ui/research-method-navigation';
import { StudioResearchApplicationProvider } from '../src/ui/studio-interaction-context';
import type { StudioModelSelection, StudioResearchApplicationSelection } from '../src/ui/studio-interaction-context';
import { paidWorkloadScenario, type PaidWorkloadScenario } from './fixtures/workload-evaluation';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { queueingCommandFlow } from './helpers/command-flow';

type Element = ReactElement<Record<string, unknown>>;
type RetainedUi = { render: (moduleName: string, componentName: string, key: string, extra?: Record<string, unknown>) => unknown };
/** Products → Offers as the shell mounts it, rendered through the retained hook frame. */
function offersScreen(ui: RetainedUi, key: string) {
  return ui.render('offers-screen', 'OffersScreen', key, { paused: true, section: getStudioSection('offers'), requestedPanel: null, intent: null, requestId: 0, onOpenPanel: noAction });
}
/** Which offer is open and on which tab, read from the table's own detail row. */
function openedOffer(body: unknown) {
  const table = find(body, element => name(element) === 'OffersTable');
  const offerId = table.props.selectedId as string | null;
  const detail = (table.props.renderDetail as (row: unknown) => Element)({ offer: { id: offerId } });
  return Object.defineProperty({ offerId, tab: detail.props.tab as string }, 'onTab', { value: detail.props.onTab, enumerable: false }) as { offerId: string | null; tab: string; onTab?: unknown };
}
type Component = (props: Record<string, unknown>) => unknown;
type Frame = { slots: unknown[]; effects: Array<() => void>; index: number; changed: boolean };
const noAction = () => assert.fail('Inspection must not submit work.');
let saved: PaidWorkloadScenario | undefined;
function fixture() { return structuredClone(saved ??= paidWorkloadScenario()); }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children), ...elements(element.props.summary)];
}
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected a production control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function change(node: unknown, id: string, value: string) { invoke(find(node, element => element.props.id === id).props.onChange, { target: { value } }); }

// Invoke the production hook owners and ActionControl handlers. The adapters
// supply retained hook frames and navigation contexts, never game mechanics.
function retainedUi(lab: NaturalBusinessCampaign) {
  const frames = new Map<string, Frame>(); let active: Frame | undefined;
  let application: StudioResearchApplicationSelection | null = null, modelSelection: StudioModelSelection | null = null;
  const frame = () => { assert.ok(active); return active; };
  function useState(initial: unknown) {
    const owner = frame(), index = owner.index++;
    if (!(index in owner.slots)) owner.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [owner.slots[index], (update: unknown) => {
      const next = typeof update === 'function' ? update(owner.slots[index]) : update;
      if (!Object.is(next, owner.slots[index])) { owner.slots[index] = next; owner.changed = true; }
    }];
  }
  const hooks = { ...React, useState, useContext: () => null,
    useMemo: (read: () => unknown) => read(),
    useRef: (initial: unknown) => useState(() => ({ current: initial }))[0],
    useId: () => useState(() => 'evidence-ui-' + frames.size + '-' + frame().index)[0],
    useEffect: (effect: () => void, dependencies?: unknown[]) => {
      const owner = frame(), index = owner.index++, previous = owner.slots[index] as unknown[] | undefined;
      if (!previous || !dependencies || dependencies.some((value, i) => !Object.is(value, previous[i]))) owner.effects.push(effect);
      owner.slots[index] = dependencies;
    },
  };
  const submitted: CommandPayload[] = [], navigated: [string, string | undefined, string | undefined][] = [];
  const queue = (payload: CommandPayload) => { submitted.push(structuredClone(payload)); lab.queue(payload); };
  const context = {
    useStudioResearchApplicationSelection: () => application, useStudioModelSelection: () => modelSelection, useStudioFleetSelection: () => null,
    useStudioLaunchSelection: () => null, useStudioEntryTask: () => 'evaluate-model', useContinueTraining: () => undefined,
    useStudioTaskActions: () => ({ openResearchApplication: (researchId: string, modelId?: string, productId?: string) => navigated.push([researchId, modelId, productId]) }),
    useStudioCommandFlow: () => queueingCommandFlow(() => lab.state, queue),
  };
  const modules = new Map<string, Record<string, unknown>>();
  const adapted = ['models-screen', 'model-detail', 'offers-screen', 'offer-change-model', 'offer-forms', 'business-panels', 'screen-tabs', 'workload-evaluation-panel', 'calibrated-routing-controls', 'product-strategy-controls', 'components'];
  function load(moduleName: string): Record<string, unknown> {
    const cached = modules.get(moduleName); if (cached) return cached;
    const file = new URL('../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const module = { exports: {} as Record<string, unknown> }; modules.set(moduleName, module.exports);
    new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : id === './studio-interaction-context' ? context
      // Without a page to measure, a paged list shows its fallback number of rows.
      : id === './fit-rows' ? { useFitRows: ({ fallback }: { fallback: number }) => [{ current: null }, fallback] }
      : id.startsWith('./') && adapted.includes(id.slice(2)) ? load(id.slice(2)) : require(id), module, module.exports);
    return module.exports;
  }
  function renderElement(key: string, element: Element) {
    let owner = frames.get(key); if (!owner) { owner = { slots: [], effects: [], index: 0, changed: false }; frames.set(key, owner); }
    for (let pass = 0; pass < 15; pass++) {
      owner.index = 0; owner.effects = []; owner.changed = false; active = owner;
      let output: unknown;
      try { output = (element.type as Component)(element.props); } finally { active = undefined; }
      for (const effect of owner.effects) effect();
      if (!owner.changed) return output;
    }
    assert.fail('UI navigation must settle without a render loop.');
  }
  function props() { return { game: lab.state, view: getGameView(lab.state), canAct: true, onQueue: noAction }; }
  function render(moduleName: string, componentName: string, key: string, extra: Record<string, unknown> = {}) {
    return renderElement(key, React.createElement(load(moduleName)[componentName] as React.ComponentType<Record<string, unknown>>, { ...props(), ...extra }));
  }
  function action(node: unknown, kind: string) { return find(node, element => name(element) === 'ActionControl' && (element.props.payload as CommandPayload | undefined)?.kind === kind); }
  return { render, renderElement, props, action, submitted, navigated,
    application: (selection: StudioResearchApplicationSelection) => { application = selection; },
    model: (selection: StudioModelSelection) => { modelSelection = selection; },
    clickAction: (element: Element) => {
      const button = find(renderElement('action:' + JSON.stringify(element.props.payload), element), item => item.type === 'button');
      assert.equal(button.props.disabled, false, String(button.props['data-studio-blocked-reason'])); invoke(button.props.onClick);
    },
  };
}

test('paid slice reports render eight readable rows and an honest flat scope; observers retain inspection', () => {
  const f = fixture(), game = f.state, before = canonicalStateHash(game);
  const html = renderModels(game, { application: { intentId: 2, researchId: 'R1B' }, model: { intentId: 1, modelId: f.primaryModelId }, canAct: false });
  assert.equal(selectedModelId(html), f.primaryModelId);
  assert.match(html, /<details id="models-workload"[^>]*open=""/, 'The research handoff opens the workload slices');
  const workload = html.split('id="models-workload"')[1].split('id="models-reports"')[0];
  const results = workload.split('40 fixed cases per slice')[1].split('</table>')[0];
  assert.equal([...results.matchAll(/<th scope="row">/g)].length, 8);
  assert.equal([...results.matchAll(/scope="colgroup" colSpan="3"|scope="colgroup" colSpan="3"/g)].length, 2);
  assert.match(workload, /not a confidence interval/); assert.match(workload, /retrieval-assisted requests/);
  assert.match(workload, /capability report for release/); assert.match(workload, /40 Research points and 8 development CUw/);
  for (const [button] of workload.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)) assert.doesNotMatch(button, /disabled/);
  assert.equal(canonicalStateHash(game), before);
});

test('exact research and report handoffs open the workload slices once on the right model and keep later choices', () => {
  const f = fixture(), lab = new NaturalBusinessCampaign(f.state, 'ui-navigation'), ui = retainedUi(lab);
  const screen = { section: null, requestedPanel: null, intent: null, requestId: 1, paused: true, onOpenPanel: noAction };
  const render = () => ui.render('models-screen', 'ModelsScreen', 'models', screen);
  const detail = (body: unknown) => find(body, element => name(element) === 'ModelDetail');
  // Workload slices are a row inside Tests, which the handoff opens too.
  const workload = (body: unknown) => {
    const tests = find(ui.renderElement('detail', detail(body)), element => name(element) === 'Part' && element.props.id === 'models-evaluation');
    assert.notEqual(tests.props.request, null, 'The handoff opens Tests');
    return find(invoke(tests.props.children), element => name(element) === 'Part' && element.props.id === 'models-workload');
  };
  ui.application({ intentId: 1, researchId: 'R1B', modelId: f.primaryModelId });
  let body = render();
  assert.equal((detail(body).props.model as { id: string }).id, f.primaryModelId);
  const opened = workload(body).props.request; assert.notEqual(opened, null);
  body = render(); assert.equal(workload(body).props.request, opened, 'A later render does not reopen the slices');
  ui.application({ intentId: 2, researchId: 'R1B', modelId: f.secondaryModelId }); body = render();
  assert.equal((detail(body).props.model as { id: string }).id, f.secondaryModelId);
  ui.model({ intentId: 3, modelId: f.primaryModelId, reportId: f.primaryReportId! }); body = render();
  assert.equal((detail(body).props.model as { id: string }).id, f.primaryModelId);
  const part = workload(body); assert.notEqual(part.props.request, null);
  assert.equal((invoke(part.props.children) as Element).props.reportId, f.primaryReportId);
  assert.equal(ui.submitted.length, 0);
});

test('comparison model and report choices remain exact through primary changes and unavailable evidence', () => {
  const f = fixture(), lab = new NaturalBusinessCampaign(f.state, 'ui-comparison'), ui = retainedUi(lab), before = canonicalStateHash(lab.state);
  const models = Object.values(lab.state.slices.models.versions).filter(model => model.companyId === lab.state.playerCompanyId);
  const render = (modelId = f.primaryModelId) => ui.render('workload-evaluation-panel', 'WorkloadEvaluationWorkspace', 'comparison', { model: lab.state.slices.models.versions[modelId], models, onChooseReport: noAction });
  let body = render(); const select = find(body, element => element.type === 'select' && String(element.props.id).endsWith('-comparison-model'));
  invoke(select.props.onChange, { target: { value: f.secondaryModelId } }); body = render();
  let report = find(body, element => name(element) === 'WorkloadReportSelect' && element.props.label === 'Saved comparison evidence');
  invoke(report.props.onChange, 'missing-exact-report'); body = render();
  report = find(body, element => name(element) === 'WorkloadReportSelect' && element.props.label === 'Saved comparison evidence'); assert.equal(report.props.value, 'missing-exact-report');
  body = render(f.secondaryModelId);
  assert.equal(find(body, element => element.type === 'select' && String(element.props.id).endsWith('-comparison-model')).props.value, f.secondaryModelId);
  assert.ok(elements(body).some(element => element.type === 'option' && element.props.value === f.secondaryModelId));
  body = render(); assert.equal(find(body, element => name(element) === 'WorkloadReportSelect' && element.props.label === 'Saved comparison evidence').props.value, 'missing-exact-report');
  assert.equal(ui.submitted.length, 0); assert.equal(canonicalStateHash(lab.state), before);
});

test('the live floor changes coverage and work, installs the exact pair once, and audience-only edits preserve calibration', () => {
  const f = fixture(), lab = new NaturalBusinessCampaign(f.state, 'ui-calibration'), ui = retainedUi(lab);
  const route = () => ui.render('calibrated-routing-controls', 'ProductRoutingControls', 'routing', { productId: f.productId });
  const editor = () => ui.renderElement('editor', find(route(), element => name(element) === 'CalibratedRoutingEditor'));
  const strategy = () => ui.render('product-strategy-controls', 'ProductStrategyControls', 'strategy', { productId: f.productId });
  strategy(); // Keep the real strategy form mounted while the install completes.
  let body = route(); change(body, f.productId + '-routing-secondary', f.secondaryModelId);
  body = editor(); const floor = find(body, element => element.type === 'input' && element.props.type === 'range');
  invoke(floor.props.onChange, { target: { value: '0' } }); body = editor();
  const metric = (node: unknown, label: string) => find(node, element => name(element) === 'Metric' && element.props.label === label).props.children;
  const widerShare = parseFloat(String(metric(body, 'Secondary coverage'))), widerWork = metric(body, 'Serving work / 1,000 requests');
  invoke(find(body, element => element.type === 'input' && element.props.type === 'range').props.onChange, { target: { value: '100' } });
  body = editor(); assert.ok(widerShare > parseFloat(String(metric(body, 'Secondary coverage')))); assert.notDeepEqual(metric(body, 'Serving work / 1,000 requests'), widerWork);
  assert.ok(elements(body).some(element => element.props.role === 'status' && Array.isArray(element.props.children)));
  invoke(find(body, element => element.type === 'input' && element.props.type === 'range').props.onChange, { target: { value: '0' } }); body = editor();
  const install = ui.action(body, 'install_product_efficiency');
  assert.deepEqual(install.props.payload, { kind: 'install_product_efficiency', productId: f.productId, method: 'routing', secondaryModelId: f.secondaryModelId,
    calibration: { primaryReportId: f.primaryReportId, secondaryReportId: f.secondaryReportId, qualityFloorBps: 0 } });
  ui.clickAction(install); assert.equal(ui.submitted.length, 1);
  lab.until(state => efficiencyInstall(state, f.productId, 'routing')?.status === 'active', 12, 'UI-funded routing installation');
  assert.equal(resolveProductRouting(lab.state, lab.state.slices.products.offers[f.productId]).status, 'calibrated');
  body = strategy(); assert.ok(elements(find(body, element => element.props.id === f.productId + '-serving-policy')).some(element => element.type === 'strong' && element.props.children === 'Evidence calibrated'));
  change(body, f.productId + '-audience', 'value'); body = strategy();
  const audience = ui.action(body, 'set_product_strategy'); assert.equal((audience.props.payload as Extract<CommandPayload, { kind: 'set_product_strategy' }>).routingMode, 'calibrated');
  ui.clickAction(audience); lab.step(); assert.equal(efficiencyInstall(lab.state, f.productId, 'routing')?.routingMode, 'calibrated');
  body = route(); change(body, f.productId + '-routing-preset', 'balanced'); body = route();
  const preset = ui.action(body, 'set_product_strategy'); assert.equal(preset.props.extraDisabled, false);
  assert.equal((preset.props.payload as Extract<CommandPayload, { kind: 'set_product_strategy' }>).routingMode, 'preset');
  ui.clickAction(preset); lab.step(); assert.equal(efficiencyInstall(lab.state, f.productId, 'routing')?.routingMode, 'preset');
  body = route(); change(body, f.productId + '-routing-preset', 'quality'); body = route(); ui.clickAction(ui.action(body, 'set_product_strategy')); lab.step();
  body = strategy(); change(body, f.productId + '-audience', 'professional'); body = strategy();
  const audienceWithQuality = ui.action(body, 'set_product_strategy');
  assert.equal((audienceWithQuality.props.payload as Extract<CommandPayload, { kind: 'set_product_strategy' }>).routingPolicy, 'quality');
  ui.clickAction(audienceWithQuality); lab.step();
  body = editor(); ui.clickAction(ui.action(body, 'set_product_strategy')); lab.step();
  body = strategy(); change(body, f.productId + '-audience', 'broad'); body = strategy();
  const audienceAfterRestore = ui.action(body, 'set_product_strategy');
  assert.equal((audienceAfterRestore.props.payload as Extract<CommandPayload, { kind: 'set_product_strategy' }>).routingMode, 'calibrated');
  assert.equal((audienceAfterRestore.props.payload as Extract<CommandPayload, { kind: 'set_product_strategy' }>).routingPolicy, 'quality');
  ui.clickAction(audienceAfterRestore); lab.step(); assert.equal(efficiencyInstall(lab.state, f.productId, 'routing')?.routingMode, 'calibrated');
});

test('routing inspection is flat and keyboard accessible for observers; missing reports never fall back to another selection', () => {
  const f = fixture(), game = f.state, before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<ProductControlSectionsProvider value={true}><StudioResearchApplicationProvider value={{ intentId: 1, researchId: 'R8B', productKind: 'basic-chat' }}><ProductRoutingControls game={game} view={getGameView(game)} productId={f.productId} canAct={false} onQueue={noAction} /></StudioResearchApplicationProvider></ProductControlSectionsProvider>);
  assert.doesNotMatch(html, /<details\b|<summary\b/); assert.match(html, /type="range"/); assert.match(html, /Minimum secondary routing score/);
  for (const [button] of html.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)) assert.match(button, /disabled=""/);
  for (const [button] of html.matchAll(/<button\b[^>]*aria-pressed="[^"]+"[^>]*>/g)) assert.doesNotMatch(button, /disabled=""/);
  const lab = new NaturalBusinessCampaign(game, 'ui-unavailable'), ui = retainedUi(lab);
  const render = () => ui.render('calibrated-routing-controls', 'CalibratedRoutingEditor', 'missing-evidence', { productId: f.productId, primary: game.slices.models.versions[f.primaryModelId], secondary: game.slices.models.versions[f.secondaryModelId] });
  let body = render(); invoke(find(body, element => name(element) === 'WorkloadReportSelect' && String(element.props.label).startsWith('Primary evidence')).props.onChange, 'missing-exact-report');
  body = render(); assert.equal(find(body, element => name(element) === 'WorkloadReportSelect' && String(element.props.label).startsWith('Primary evidence')).props.value, 'missing-exact-report');
  const action = find(body, element => name(element) === 'ActionControl'); assert.equal(action.props.extraDisabled, true);
  assert.equal(ui.submitted.length, 0); assert.equal(canonicalStateHash(game), before);
  const choices: string[] = [], focused: number[] = [];
  const tabs = RoutingModeChoices({ value: 'preset', onChange: choice => choices.push(choice) });
  const first = elements(tabs).find(element => element.type === 'button')!;
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) invoke(first.props.onKeyDown, { key, preventDefault() {}, currentTarget: { parentElement: { querySelectorAll: () => [{ focus: () => focused.push(0) }, { focus: () => focused.push(1) }] } } } as unknown as KeyboardEvent<HTMLButtonElement>);
  assert.deepEqual(choices, ['calibrated', 'calibrated', 'preset', 'calibrated']); assert.deepEqual(focused, [1, 1, 0, 1]);
});

test('completed discoveries expose exact application links and open retained product efficiency only once', () => {
  const f = fixture(), game = f.state, opened: [string, string | undefined][] = [];
  for (const researchId of ['R1B', 'R8B'] as const) {
    let body: unknown;
    function Capture() { body = StudioResearchTree({ game, canAct: false, onQueue: noAction, onOpenPanel: (panel, id) => opened.push([panel, id]), selection: { requestId: 1, researchId } }); const tree = body as React.ReactNode;
      // The selected discovery's detail is a plain component; render its body so its handlers are reachable.
      const detail = find(tree, element => name(element) === 'DiscoveryDetail');
      body = (detail.type as (props: unknown) => unknown)(detail.props); return tree; }
    const html = renderToStaticMarkup(<Capture />), footer = html.split('aria-label="How to use it"')[1];
    assert.match(footer, new RegExp('data-research-application="' + researchId + '"'));
    invoke(find(body, element => element.props['data-research-application'] === researchId).props.onClick);
    assert.deepEqual(opened.at(-1), [researchId === 'R1B' ? 'models' : 'product', researchId]);
    const destination = getResearchApplicationNavigation(game, researchId, 15);
    assert.equal(destination.panelId, researchId === 'R1B' ? 'models' : 'product'); assert.equal(destination.selection.researchId, researchId);
  }
  const lab = new NaturalBusinessCampaign(game, 'ui-product-intent'), ui = retainedUi(lab);
  const chat = Object.values(game.slices.products.offers).find(item => item.companyId === game.playerCompanyId && item.kind === 'basic-chat')!;
  ui.application({ intentId: 1, researchId: 'R8B', productKind: 'basic-chat' }); let body = offersScreen(ui, 'product-shell');
  assert.deepEqual(openedOffer(body), { offerId: chat.id, tab: 'efficiency' });
  invoke(openedOffer(body).onTab, 'settings'); body = offersScreen(ui, 'product-shell');
  assert.deepEqual(openedOffer(body), { offerId: chat.id, tab: 'settings' }, 'the discovery opens efficiency once and keeps later navigation');
  assert.equal(ui.submitted.length, 0);
});

test('evaluating API or Business routing evidence returns to the exact originating offer and keeps missing targets unavailable', () => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  for (const kind of ['developer-api', 'business-docs'] as const) {
    const game: GameState = structuredClone(loaded.state);
    const product = Object.values(game.slices.products.offers).find(item => item.companyId === game.playerCompanyId && item.kind === kind)!;
    const modelId = game.slices.products.deployments[product.deploymentId].modelId;
    const lab = new NaturalBusinessCampaign(game, 'origin-' + kind), ui = retainedUi(lab);
    const editor = ui.render('calibrated-routing-controls', 'CalibratedRoutingEditor', 'origin-editor', { productId: product.id, primary: game.slices.models.versions[modelId] });
    invoke(find(editor, element => element.type === 'button' && element.props.children === 'Evaluate primary slices').props.onClick);
    assert.deepEqual(ui.navigated.at(-1), ['R1B', modelId, product.id]);
    const evaluation = getResearchApplicationNavigation(game, 'R1B', 1, modelId, product.id);
    ui.application(evaluation.selection);
    const report = ui.render('workload-evaluation-panel', 'WorkloadEvaluationWorkspace', 'origin-report', {
      model: game.slices.models.versions[modelId], models: Object.values(game.slices.models.versions).filter(item => item.companyId === game.playerCompanyId), onChooseReport: noAction,
    });
    invoke(find(report, element => element.type === 'button' && element.props.children === 'Return to ' + product.name + ' routing').props.onClick);
    assert.deepEqual(ui.navigated.at(-1), ['R8B', undefined, product.id]);
    const back = getResearchApplicationNavigation(game, 'R8B', 2, undefined, product.id);
    assert.equal(back.panelId, kind === 'developer-api' ? 'developer-api' : 'business-commitments');
    ui.application(back.selection);
    if (kind === 'developer-api') assert.deepEqual(openedOffer(offersScreen(ui, 'origin-shell')), { offerId: product.id, tab: 'efficiency' });
    else {
      const shell = ui.render('business-panels', 'BusinessCommitmentsPanel', 'origin-shell');
      const body = ui.renderElement('origin-owner', find(shell, element => name(element) === 'BusinessDocuments'));
      assert.equal(find(body, element => name(element) === 'ProductPortfolioPicker').props.value, product.id);
      assert.equal(find(body, element => name(element) === 'ProductModelChoices').props.value, 'efficiency');
    }
    assert.equal(ui.submitted.length, 0);
  }
  const game = loaded.state, ui = retainedUi(new NaturalBusinessCampaign(game, 'missing-origin'));
  ui.application(getResearchApplicationNavigation(game, 'R8B', 7, undefined, 'missing-origin-product').selection);
  const before = openedOffer(offersScreen(ui, 'missing-shell'));
  for (let pass = 0; pass < 2; pass++) {
    const body = offersScreen(ui, 'missing-shell');
    assert.ok(elements(body).some(element => element.props.role === 'status' && element.props.children === 'The requested product is unavailable. Choose an available offer explicitly to continue.'));
    assert.notEqual(openedOffer(body).tab, 'efficiency', 'a missing target never falls back to another offer');
    assert.deepEqual(openedOffer(body), before);
  }
});

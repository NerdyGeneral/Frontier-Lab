import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { getBusinessView } from '../src/modules/business';
import { BusinessCommitmentsPanel, BusinessWorkspaceTabs, type BusinessWorkspacePage } from '../src/ui/business-panels';
import { StudioLaunchSelectionProvider, type StudioLaunchSelection } from '../src/ui/studio-interaction-context';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { queueingCommandFlow } from './helpers/command-flow';

type Element = ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => unknown;
type Frame = { slots: unknown[]; effects: Array<() => void>; index: number; changed: boolean };
type FormName = 'BusinessDocumentTerms' | 'BusinessContractForm' | 'ReplaceModel';
const noAction = () => assert.fail('Reading a workspace must not submit a command.');
let saved: GameState | undefined, caseId = 0;
function campaign() {
  if (!saved) {
    const result = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
    assert.ok(result.ok, result.ok ? '' : result.error); saved = result.state;
  }
  return new NaturalBusinessCampaign(structuredClone(saved), 'business-workspace-' + ++caseId);
}
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children), ...elements(element.props.summary)];
}
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) {
  const element = elements(node).find(predicate); assert.ok(element, 'Expected production element'); return element;
}
function invoke(callback: unknown, ...args: unknown[]) {
  assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args);
}

// Retain real component hooks and invoke the production ActionControl handler.
// The only adapters are React's hook owner and external Studio contexts.
function retainedBusinessUi(lab: NaturalBusinessCampaign, intercepted = true) {
  const frames = new Map<string, Frame>();
  let active: Frame | undefined, launch: StudioLaunchSelection | null = null, output: unknown;
  const frame = () => { assert.ok(active); return active; };
  function useState(initial: unknown) {
    const owner = frame(), index = owner.index++;
    if (!(index in owner.slots)) owner.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [owner.slots[index], (update: unknown) => {
      const next = typeof update === 'function' ? update(owner.slots[index]) : update;
      if (!Object.is(next, owner.slots[index])) { owner.slots[index] = next; owner.changed = true; }
    }];
  }
  const hooks = { ...React, useState,
    useRef: (initial: unknown) => useState(() => ({ current: initial }))[0],
    useId: () => useState(() => 'business-test-' + frame().index)[0],
    useEffect: (effect: () => void, dependencies?: unknown[]) => {
      const owner = frame(), index = owner.index++, previous = owner.slots[index] as unknown[] | undefined;
      if (!previous || !dependencies || dependencies.some((value, i) => !Object.is(value, previous[i]))) owner.effects.push(effect);
      owner.slots[index] = dependencies;
    },
  };
  const submitted: string[] = [];
  let fallbackCalls = 0;
  const queue = (payload: CommandPayload) => { submitted.push(lab.queue(payload)); };
  const context = { useStudioLaunchSelection: () => launch, useStudioResearchApplicationSelection: () => null, useStudioEntryTask: () => null, useStudioTaskActions: () => null,
    useStudioCommandFlow: () => intercepted ? queueingCommandFlow(() => lab.state, queue) : null,
  };
  const modules = new Map<string, Record<string, unknown>>();
  function load(moduleName: 'business-panels' | 'product-panels' | 'components'): Record<string, unknown> {
    const cached = modules.get(moduleName); if (cached) return cached;
    const file = new URL('../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    const module = { exports: {} as Record<string, unknown> }; modules.set(moduleName, module.exports);
    new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks
      : id === './studio-interaction-context' ? context : id === './components' ? load('components')
        : id === './product-panels' ? load('product-panels') : require(id), module, module.exports);
    return module.exports;
  }
  const components = load('business-panels');
  function renderComponent(key: string, element: Element) {
    let owner = frames.get(key);
    if (!owner) { owner = { slots: [], effects: [], index: 0, changed: false }; frames.set(key, owner); }
    for (let pass = 0; pass < 12; pass++) {
      owner.index = 0; owner.effects = []; owner.changed = false; active = owner;
      let result: unknown;
      try { result = (element.type as Component)(element.props); } finally { active = undefined; }
      for (const effect of owner.effects) effect();
      if (!owner.changed) return result;
    }
    assert.fail('Retained Business hook updates must settle.');
  }
  function render() {
    const Panel = components.BusinessCommitmentsPanel as Component;
    const shell = Panel({ game: lab.state, view: getGameView(lab.state), canAct: true,
      onQueue: (payload: CommandPayload) => { fallbackCalls++; assert.equal(intercepted, false); queue(payload); } });
    output = renderComponent('documents', find(shell, element => name(element) === 'BusinessDocuments'));
  }
  function owner(ownerName: string) { return renderComponent(ownerName, find(output, element => name(element) === ownerName)); }
  function form(formName: FormName) {
    const parent = formName === 'BusinessContractForm' ? owner('BusinessContractWorkspace') : output;
    const element = find(parent, item => name(item) === formName);
    return renderComponent('form:' + formName + ':' + element.key, element);
  }
  function edit(formName: FormName, id: string, value: string) { invoke(find(form(formName), element => element.props.id === id).props.onChange, { target: { value } }); }
  return {
    render, submitted, output: () => output, form, edit, fallbackCalls: () => fallbackCalls,
    selected: () => find(output, element => name(element) === 'ProductPortfolioPicker').props.value,
    choose: (id: string) => { invoke(find(output, element => name(element) === 'ProductPortfolioPicker').props.onChange, id); render(); },
    page: () => find(output, element => name(element) === 'BusinessWorkspaceTabs').props.value,
    selectPage: (page: BusinessWorkspacePage) => { invoke(find(output, element => name(element) === 'BusinessWorkspaceTabs').props.onChange, page); render(); },
    contractView: (view: string) => { invoke(find(owner('BusinessContractWorkspace'), element => name(element) === 'BusinessViewChoices').props.onChange, view); },
    handoff: (selection: StudioLaunchSelection) => { launch = selection; render(); },
    deploy: () => {
      const action = find(form('BusinessDocumentTerms'), element => name(element) === 'ActionControl');
      const button = find(renderComponent('deploy', action), element => element.type === 'button');
      assert.equal(button.props.disabled, false, String(button.props['data-studio-blocked-reason']));
      invoke(button.props.onClick); return submitted.at(-1)!;
    },
    invoiceTable: (label: string, nextPage?: number) => {
      const table = find(owner('BusinessBilling'), element => name(element) === 'BusinessInvoiceTable' && element.props.label === label);
      let rendered = renderComponent('invoice:' + label, table);
      if (nextPage !== undefined) { invoke(find(rendered, element => name(element) === 'BusinessPagination').props.onChange, nextPage); rendered = renderComponent('invoice:' + label, table); }
      return rendered;
    },
  };
}

test('progressed Business exposes six flat retained pages and keeps inspection available to observers', () => {
  const { state: game } = campaign(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<BusinessCommitmentsPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />);
  assert.doesNotMatch(html, /<(?:details|summary)\b/);
  const tabs = [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)];
  const panels = [...html.matchAll(/<div\b[^>]*class="business-workspace-panel"[^>]*>/g)];
  assert.equal(tabs.length, 6); assert.equal(panels.length, 6);
  assert.equal(panels.filter(([panel]) => !/hidden=""/.test(panel)).length, 1);
  for (const [tab] of tabs) assert.doesNotMatch(tab, /\sdisabled=/);
  for (const [action] of html.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)) assert.match(action, /\sdisabled=""/);
  assert.match(html, /id="business-documents-price"[^>]*disabled=""/);
  assert.match(html, /Subscription invoices/); assert.match(html, /Customer contract invoices/);
  assert.doesNotMatch(html, /ML deployment effort|ML delivery/);
  assert.equal(canonicalStateHash(game), before);
});

test('an intercepted Business launch follows the newly committed offer even after the workbench skipped queue and settlement renders', () => {
  const lab = campaign(), ui = retainedBusinessUi(lab), original = lab.offers().find(product => product.kind === 'business-docs')!;
  const modelId = lab.state.slices.products.deployments[original.deploymentId].modelId;
  ui.render(); ui.choose('new'); assert.equal(ui.page(), 'offer');
  ui.edit('BusinessDocumentTerms', 'business-documents-model', modelId);
  ui.edit('BusinessDocumentTerms', 'business-new-offer-name', 'A second document service');
  const commandId = ui.deploy(); lab.step(); ui.render();
  assert.equal(ui.selected(), 'product:' + commandId); assert.equal(ui.page(), 'overview');
  assert.equal(ui.fallbackCalls(), 0);
  assert.equal(lab.state.slices.products.offers['product:' + commandId].name, 'A second document service');
  assert.equal(lab.state.slices.products.offers[original.id].name, original.name);
});

test('explicit existing-offer navigation during a new launch wins when that launch commits through Classic', () => {
  const lab = campaign(), ui = retainedBusinessUi(lab, false), original = lab.offers().find(product => product.kind === 'business-docs')!;
  ui.render(); ui.choose('new'); ui.edit('BusinessDocumentTerms', 'business-documents-model', lab.state.slices.products.deployments[original.deploymentId].modelId);
  const commandId = ui.deploy(); ui.choose(original.id); lab.step(); ui.render();
  assert.ok(lab.state.slices.products.offers['product:' + commandId]);
  assert.equal(ui.selected(), original.id); assert.equal(ui.fallbackCalls(), 1);
});

test('public-offer and contract drafts survive all workspace and contract views without queueing or normalizing invalid input', () => {
  const lab = campaign(), ui = retainedBusinessUi(lab), before = canonicalStateHash(lab.state);
  ui.render(); ui.choose('new');
  ui.edit('BusinessDocumentTerms', 'business-new-offer-name', 'Unsubmitted Business draft');
  ui.edit('BusinessDocumentTerms', 'business-documents-price', '295.25');
  invoke(find(ui.form('BusinessContractForm'), element => element.props['data-contract-kind'] === 'customer-hosted').props.onClick);
  invoke(find(ui.form('BusinessContractForm'), element => element.type === 'button' && element.props.children === 'Company-wide').props.onClick);
  const payload = (formName: FormName) => find(ui.form(formName), element => name(element) === 'ActionControl').props.payload;
  const publicDraft = structuredClone(payload('BusinessDocumentTerms')), contractDraft = structuredClone(payload('BusinessContractForm'));
  assert.ok(contractDraft && typeof contractDraft === 'object' && 'expanded' in contractDraft && contractDraft.expanded === true);
  for (const page of ['overview', 'retrieval', 'model', 'billing', 'contracts', 'offer'] as const) {
    ui.selectPage(page); ui.contractView('new'); ui.contractView('history'); ui.contractView('active');
    assert.deepEqual(payload('BusinessDocumentTerms'), publicDraft);
    assert.deepEqual(payload('BusinessContractForm'), contractDraft);
  }
  ui.edit('BusinessDocumentTerms', 'business-documents-price', '-2'); ui.selectPage('contracts'); ui.selectPage('offer');
  assert.equal(payload('BusinessDocumentTerms'), null);
  assert.equal(ui.selected(), 'new'); assert.equal(ui.submitted.length, 0); assert.equal(canonicalStateHash(lab.state), before);
});

test('Business replacement handoffs open Model once and preserve an unavailable exact model instead of choosing another', () => {
  const lab = campaign(), ui = retainedBusinessUi(lab); ui.render(); ui.selectPage('billing');
  ui.handoff({ intentId: 51, productKind: 'business-docs', modelId: 'missing-model', reportId: 'missing-report' });
  assert.equal(ui.page(), 'model');
  const replacement = ui.form('ReplaceModel');
  assert.equal(find(replacement, element => element.type === 'select').props.value, '');
  assert.equal(find(replacement, element => name(element) === 'ActionControl').props.payload, null);
  ui.selectPage('offer'); ui.render(); assert.equal(ui.page(), 'offer');
  assert.equal(find(ui.form('ReplaceModel'), element => name(element) === 'ActionControl').props.payload, null);
  assert.equal(ui.submitted.length, 0);
});

test('Business invoices use bounded pages while preserving access to all retained public and contract receipts', () => {
  const lab = campaign(), ui = retainedBusinessUi(lab); ui.render();
  for (const label of ['Subscription invoices', 'Customer contract invoices']) {
    const first = ui.invoiceTable(label), pagination = find(first, element => name(element) === 'BusinessPagination');
    assert.ok(Number(pagination.props.count) > 8);
    const rows = (node: unknown) => elements(find(node, element => element.type === 'tbody')).filter(element => element.type === 'tr');
    const firstRows = rows(first), secondRows = rows(ui.invoiceTable(label, 1));
    assert.equal(firstRows.length, 8); assert.equal(secondRows.length, 8);
    assert.equal(new Set([...firstRows, ...secondRows].map(row => row.key)).size, 16);
  }
});

test('Business section keyboard navigation moves focus and selection without acting on the campaign', () => {
  const selected: BusinessWorkspacePage[] = [], focused: number[] = [];
  const tabs = BusinessWorkspaceTabs({ id: 'business-keys', value: 'overview', onChange: page => selected.push(page) });
  const buttons = React.Children.toArray(tabs.props.children), first = buttons[0];
  assert.equal(buttons.length, 6);
  assert.ok(React.isValidElement<{ onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void }>(first));
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
    let prevented = false;
    first.props.onKeyDown({ key, preventDefault: () => { prevented = true; }, currentTarget: { parentElement: {
      querySelectorAll: () => [0, 1, 2, 3, 4, 5].map(index => ({ focus: () => focused.push(index) })),
    } } } as unknown as KeyboardEvent<HTMLButtonElement>);
    assert.ok(prevented);
  }
  assert.deepEqual(selected, ['contracts', 'offer', 'overview', 'contracts']); assert.deepEqual(focused, [5, 1, 0, 5]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { getRuntimeGuardrailView } from '../src/modules/runtime-guardrails';
import { getUiCommandPreview } from '../src/ui/command-preview';
import { RuntimeGuardrailsPanel } from '../src/ui/runtime-guardrails-panel';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { activeGuardrailScenario, deployedGuardrailScenario, installGuardrail } from './fixtures/wave12-guardrails';

type Element = ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => React.ReactNode;
const noAction = () => assert.fail('Inspecting guardrails must never queue a game command.');
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const item = node as Element;
  return [item, ...elements(item.props.children)];
}
const name = (item: Element) => typeof item.type === 'function' ? item.type.name : item.type;
function find(node: unknown, predicate: (item: Element) => boolean) { const item = elements(node).find(predicate); assert.ok(item, 'Expected a production guardrail control'); return item; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function tab(node: unknown, label: string, value: string) { invoke(find(node, item => name(item) === 'WorkspaceTabs' && item.props.label === label).props.onChange, value); }
function action(node: unknown, kind: string) { return find(node, item => name(item) === 'ActionControl' && (item.props.payload as CommandPayload | null)?.kind === kind); }
function report(node: unknown) { const item = find(node, item => name(item) === 'AuditReport'); return (item.type as Component)(item.props); }
const html = (node: unknown) => renderToStaticMarkup(node as React.ReactNode);

// Retain the real component's hook owner while using its original selectors,
// event handlers, descendants and engine-backed command quotes.
function retainedGuardrails(initial: GameState, initialProductId: string) {
  let game = initial, productId = initialProductId, index = 0; const slots: unknown[] = [];
  const hooks = { ...React, useId: () => 'guardrail-test', useState: (initial: unknown) => {
    const slot = index++;
    if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
    return [slots[slot], (update: unknown) => { slots[slot] = typeof update === 'function' ? update(slots[slot]) : update; }];
  } };
  const file = new URL('../src/ui/runtime-guardrails-panel.tsx', import.meta.url), require = createRequire(file);
  const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as { RuntimeGuardrailsPanel: Component } };
  new Function('require', 'module', 'exports', source)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
  return { game: (next: GameState, nextProductId = productId) => { game = next; productId = nextProductId; }, render: () => {
    index = 0; return module.exports.RuntimeGuardrailsPanel({ game, productId, view: getGameView(game), canAct: true, onQueue: noAction });
  } };
}
function profile(node: unknown) { return find(node, item => item.type === 'select' && String(item.props.id).endsWith('-profile')); }
function auditPicker(node: unknown) { return find(node, item => item.type === 'select' && String(item.props.id).endsWith('-audit')); }

test('guardrails expose flat accessible views and one canonical operating and install action', () => {
  const { state, productId } = activeGuardrailScenario(), before = canonicalStateHash(state);
  const markup = renderToStaticMarkup(<RuntimeGuardrailsPanel game={state} productId={productId} view={getGameView(state)} canAct={false} onQueue={noAction} />);
  assert.doesNotMatch(markup, /<details\b|<summary\b/);
  assert.equal((markup.match(/data-studio-review="install_runtime_guardrail"/g) ?? []).length, 1);
  assert.equal((markup.match(/data-studio-review="set_runtime_guardrail_enabled"/g) ?? []).length, 1);
  for (const [button] of markup.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)) assert.doesNotMatch(button, /disabled/);
  for (const [button] of markup.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)) assert.match(button, /disabled=""/);
  for (const [, target] of markup.matchAll(/role="tab"[^>]*aria-controls="([^"]+)"/g)) assert.ok(markup.includes('id="' + target + '" role="tabpanel"'), target);
  assert.equal((markup.match(/data-guardrail-case="/g) ?? []).length, 5);
  assert.ok(markup.includes(getRuntimeGuardrailView(state, productId).status));
  assert.equal(canonicalStateHash(state), before);
});

test('profile and inspected audit views survive navigation, weekly refresh and switching exact products', () => {
  const api = activeGuardrailScenario(), chat = activeGuardrailScenario('balanced', 'basic-chat'), ui = retainedGuardrails(api.state, api.productId);
  let body = ui.render(); invoke(profile(body).props.onChange, { target: { value: 'strict' } }); body = ui.render();
  const payload = action(body, 'install_runtime_guardrail').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'install_runtime_guardrail', productId: api.productId, profile: 'strict' });
  assert.equal(getUiCommandPreview(api.state, payload).accepted, true);
  tab(body, 'Guardrail workspace', 'audit'); body = ui.render(); tab(report(body), 'Guardrail audit report', 'cases'); body = ui.render();
  invoke(find(report(body), item => name(item) === 'WorkspacePager').props.onChange, 3); body = ui.render();
  for (const area of ['usage', 'scope', 'setup', 'audit']) { tab(body, 'Guardrail workspace', area); body = ui.render(); }
  ui.game(chat.state, chat.productId); body = ui.render();
  assert.equal(profile(body).props.value, 'balanced');
  assert.deepEqual(action(body, 'install_runtime_guardrail').props.payload, { kind: 'install_runtime_guardrail', productId: chat.productId, profile: 'balanced' });
  const fresh = new NaturalBusinessCampaign(api.state, 'guardrail-ui-refresh'); fresh.step(); ui.game(fresh.state, api.productId); body = ui.render();
  assert.equal(profile(body).props.value, 'strict');
  assert.deepEqual(action(body, 'install_runtime_guardrail').props.payload, payload);
  assert.equal(find(body, item => name(item) === 'WorkspaceTabs').props.value, 'audit');
  const inspected = find(body, item => name(item) === 'AuditReport');
  assert.equal(inspected.props.area, 'cases'); assert.equal(inspected.props.page, 3);
  assert.equal(auditPicker(body).props.value, api.installationId);
  assert.ok(html(body).includes(getUiCommandPreview(fresh.state, payload).summary));
});

test('all paid cases remain reachable and each exact audit retains its view and page without missing-record fallback', () => {
  const base = activeGuardrailScenario(), run = new NaturalBusinessCampaign(base.state, 'guardrail-ui-second-audit');
  const newerId = installGuardrail(run, base.productId, 'strict'), before = canonicalStateHash(run.state), ui = retainedGuardrails(run.state, base.productId);
  let body = ui.render(); tab(body, 'Guardrail workspace', 'audit'); body = ui.render();
  invoke(auditPicker(body).props.onChange, { target: { value: base.installationId } }); body = ui.render();
  tab(report(body), 'Guardrail audit report', 'cases'); body = ui.render();
  const visited = new Set<string>(), audit = run.state.slices.products.runtimeGuardrails![base.installationId].audit!;
  for (let page = 0; page < Math.ceil(audit.cases.length / 5); page++) {
    invoke(find(report(body), item => name(item) === 'WorkspacePager').props.onChange, page); body = ui.render();
    const rows = elements(report(body)).filter(item => item.props['data-guardrail-case']); assert.ok(rows.length <= 5);
    rows.forEach(item => visited.add(String(item.props['data-guardrail-case'])));
  }
  assert.deepEqual([...visited].sort(), audit.cases.map(item => item.id).sort());
  invoke(auditPicker(body).props.onChange, { target: { value: newerId } }); body = ui.render();
  assert.equal(find(body, item => name(item) === 'AuditReport').props.area, 'result');
  tab(report(body), 'Guardrail audit report', 'costs'); body = ui.render();
  invoke(auditPicker(body).props.onChange, { target: { value: base.installationId } }); body = ui.render();
  assert.equal(find(body, item => name(item) === 'AuditReport').props.area, 'cases');
  assert.equal(find(body, item => name(item) === 'AuditReport').props.page, 19);
  invoke(auditPicker(body).props.onChange, { target: { value: newerId } }); body = ui.render();
  assert.equal(find(body, item => name(item) === 'AuditReport').props.area, 'costs');
  ui.game(base.state); body = ui.render();
  assert.equal(auditPicker(body).props.value, newerId);
  assert.equal(elements(body).some(item => name(item) === 'AuditReport'), false);
  assert.match(html(body), /selected paid audit is unavailable/i);
  assert.equal(canonicalStateHash(run.state), before);
});

test('pending work and stale checker rejection stay visible without creating a second setup action', () => {
  const base = deployedGuardrailScenario(), pendingRun = new NaturalBusinessCampaign(base.state, 'guardrail-ui-pending');
  pendingRun.queue({ kind: 'install_runtime_guardrail', productId: base.productId, profile: 'balanced' }); pendingRun.step();
  const pending = retainedGuardrails(pendingRun.state, base.productId); let body = pending.render();
  assert.ok(getRuntimeGuardrailView(pendingRun.state, base.productId).pending);
  assert.equal(elements(body).some(item => name(item) === 'ActionControl' && (item.props.payload as CommandPayload)?.kind === 'install_runtime_guardrail'), false);
  assert.match(html(body), /Development work|Design implementation/);
  const active = activeGuardrailScenario(), staleRun = new NaturalBusinessCampaign(active.state, 'guardrail-ui-stale');
  staleRun.queue({ kind: 'set_runtime_guardrail_enabled', productId: active.productId, enabled: false });
  staleRun.queue({ kind: 'set_product_features', productId: active.productId, features: { memory: true, extendedContext: false, deepReasoning: false } }); staleRun.step();
  const stale = retainedGuardrails(staleRun.state, active.productId), status = getRuntimeGuardrailView(staleRun.state, active.productId).status;
  assert.match(status, /stale/);
  body = stale.render();
  const enable = action(body, 'set_runtime_guardrail_enabled').props.payload as CommandPayload;
  assert.deepEqual(enable, { kind: 'set_runtime_guardrail_enabled', productId: active.productId, enabled: true });
  const quote = getUiCommandPreview(staleRun.state, enable); assert.equal(quote.accepted, false);
  for (const area of ['usage', 'audit', 'scope', 'setup']) {
    tab(body, 'Guardrail workspace', area); body = stale.render();
    const strip = find(body, item => String(item.props.className).startsWith('guardrail-current-state'));
    assert.notEqual(strip.props.hidden, true); assert.ok(html(strip).includes(status));
    assert.ok(html(strip).includes(quote.reason!.message));
    assert.equal(elements(body).filter(item => name(item) === 'ActionControl' && (item.props.payload as CommandPayload)?.kind === 'set_runtime_guardrail_enabled').length, 1);
  }
});

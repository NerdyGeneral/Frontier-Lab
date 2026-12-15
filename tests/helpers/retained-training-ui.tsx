import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import ts from 'typescript';
import type { GameState } from '../../src/contracts/types';
import { getGameView } from '../../src/core/index';
import type { StudioDevelopmentSelection, StudioTrainingSelection } from '../../src/ui/studio-interaction-context';
import type { ModelWorkspace } from '../../src/ui/model-workspace-context';

export type Element = React.ReactElement<Record<string, unknown>>;
type Frame = { slots: unknown[]; index: number; changed: boolean };
export function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  const items = Array.isArray(element.props.items) ? element.props.items as { content?: unknown }[] : [];
  // The Develop page passes its form, forecast and standard-recipe rows as element props.
  const recipe = element.props.recipe && typeof element.props.recipe === 'object' && !React.isValidElement(element.props.recipe) ? Object.values(element.props.recipe) : [];
  return [element, ...elements(element.props.children), ...elements(element.props.summary), ...elements(element.props.form), ...elements(element.props.bar),
    ...elements(element.props.dataChoices), ...elements(element.props.extraTemplates), ...elements(element.props.planLead), ...elements(element.props.costLead), ...recipe.flatMap(elements), ...items.flatMap(item => elements(item.content))];
}
export function componentName(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
export function find(node: unknown, predicate: (element: Element) => boolean): Element {
  const result = elements(node).find(predicate); assert.ok(result, 'Expected a production control'); return result;
}
export function invoke(callback: unknown, ...args: unknown[]) {
  assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args);
}
export function tabs(node: unknown, label: string) { return find(node, element => componentName(element) === 'WorkspaceTabs' && element.props.label === label); }
export function retainedTrainingUi(game: GameState) {
  const frames = new Map<string, Frame>(), modules = new Map<string, Record<string, unknown>>();
  let active: Frame | undefined, training: StudioTrainingSelection | null = null, development: StudioDevelopmentSelection | null = null, workspace: ModelWorkspace | null = null;
  const noAction = () => assert.fail('Navigation must not submit work or mutate the campaign.');
  function useState(initial: unknown) {
    assert.ok(active); const owner = active, index = owner.index++;
    if (!(index in owner.slots)) owner.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [owner.slots[index], (update: unknown) => { const next = typeof update === 'function' ? update(owner.slots[index]) : update;
      if (!Object.is(next, owner.slots[index])) { owner.slots[index] = next; owner.changed = true; } }];
  }
  const hooks = { ...React, useState, useContext: () => null, useId: () => useState(() => 'training-test-' + frames.size + '-' + active!.index)[0],
    useMemo: (create: () => unknown) => create(), useDeferredValue: (value: unknown) => value, useCallback: (callback: unknown) => callback,
    useEffect: () => undefined, useLayoutEffect: () => undefined, useRef: (value: unknown) => useState(() => ({ current: value }))[0] };
  const context = {
    useStudioTrainingSelection: () => training, useStudioDevelopmentSelection: () => development,
    useStudioEntryTask: () => null, useStudioTaskActions: () => null, useOpenTrainingDataLibrary: () => null,
    useStudioResearchApplicationSelection: () => null, useStudioModelSelection: () => null, useContinueTraining: () => null,
  };
  const adapted = ['lab-panels', 'development-plans-panel', 'training-task-views', 'training-dataset-choices', 'training-work-queue', 'training-experiments-panel', 'training-curriculum-controls', 'studio-appliance-desk', 'model-designer', 'model-evaluation-report', 'develop-page', 'model-blueprint-tools'];
  function load(moduleName: string): Record<string, unknown> {
    const existing = modules.get(moduleName); if (existing) return existing;
    const file = new URL('../../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const module = { exports: {} as Record<string, unknown> }; modules.set(moduleName, module.exports);
    new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : id === './studio-interaction-context' ? context
      : id === './model-workspace-context' ? { useModelWorkspace: () => workspace }
        : id.startsWith('./') && adapted.includes(id.slice(2)) ? load(id.slice(2)) : require(id), module, module.exports);
    return module.exports;
  }
  function renderElement(key: string, element: Element) {
    let owner = frames.get(key); if (!owner) { owner = { slots: [], index: 0, changed: false }; frames.set(key, owner); }
    for (let pass = 0; pass < 20; pass++) {
      owner.index = 0; owner.changed = false; active = owner;
      let output: unknown; try { output = (element.type as (props: Record<string, unknown>) => unknown)(element.props); } finally { active = undefined; }
      if (!owner.changed) return output;
    }
    assert.fail('The retained training owner must settle.');
  }
  function render(moduleName: string, component: string, key: string, extra: Record<string, unknown> = {}) {
    return renderElement(key, React.createElement(load(moduleName)[component] as React.ComponentType<Record<string, unknown>>,
      { game, view: getGameView(game), canAct: true, onQueue: noAction, ...extra }));
  }
  return { render, renderElement, training: (value: StudioTrainingSelection) => { training = value; },
    development: (value: StudioDevelopmentSelection) => { development = value; }, workspace: (value: ModelWorkspace) => { workspace = value; } };
}

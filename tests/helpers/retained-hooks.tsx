import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import ts from 'typescript';

/* Calls a production component as a plain function with retained hook slots,
 * so a test can press its controls and render again without a DOM. Only the
 * module's own components are called; child components stay unrendered
 * elements in the returned tree. Effects never run. */

export type Element = React.ReactElement<Record<string, unknown>>;
export function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
export const componentName = (element: Element) => typeof element.type === 'function' ? element.type.name : element.type;
export function find(node: unknown, predicate: (element: Element) => boolean, message = 'Expected a production control'): Element {
  const result = elements(node).find(predicate); assert.ok(result, message); return result;
}
export function invoke(callback: unknown, ...args: unknown[]) {
  assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args);
}
export const text = (node: unknown): string => Array.isArray(node) ? node.map(text).join('')
  : React.isValidElement(node) ? text((node as Element).props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';

export function retainedModule(moduleName: string, replacements: Record<string, unknown> = {}) {
  type Frame = { slots: unknown[]; index: number };
  const frames = new Map<string, Frame>(); let active: Frame | undefined; let ids = 0;
  const useState = (initial: unknown) => {
    assert.ok(active, 'Hooks run only while a component renders'); const frame = active, index = frame.index++;
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    return [frame.slots[index], (update: unknown) => { frame.slots[index] = typeof update === 'function' ? (update as (value: unknown) => unknown)(frame.slots[index]) : update; }];
  };
  const hooks = { ...React, useState, useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn,
    useRef: (initial: unknown) => useState(() => ({ current: initial }))[0], useEffect: () => undefined, useLayoutEffect: () => undefined,
    useId: () => useState(() => 'test-id-' + ++ids)[0] };
  const file = new URL('../../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : id in replacements ? replacements[id] : require(id), module, module.exports);
  return {
    exports: module.exports,
    render(component: string, props: Record<string, unknown>, key = component): unknown {
      let frame = frames.get(key); if (!frame) { frame = { slots: [], index: 0 }; frames.set(key, frame); }
      frame.index = 0; active = frame;
      try { return (module.exports[component] as (props: Record<string, unknown>) => unknown)(props); } finally { active = undefined; }
    },
  };
}

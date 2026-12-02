import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import ts from 'typescript';
import { advanceWeek, canonicalStateHash, deserializeState } from '../src/core/index';
import { ProductModelChoices } from '../src/ui/product-panels';
import type { GameState } from '../src/contracts/types';

type Invoice = GameState['slices']['products']['invoices'][number];
type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] { if (Array.isArray(node)) return node.flatMap(elements); if (!React.isValidElement(node)) return []; return [node as Element, ...elements((node as Element).props.children)]; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected the production invoice control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function text(node: unknown): string { if (Array.isArray(node)) return node.map(text).join(' '); if (React.isValidElement(node)) return text((node as Element).props.children); return typeof node === 'string' || typeof node === 'number' ? String(node) : ''; }
let cached: GameState | undefined;
function fixture() { if (!cached) { const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8')); assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error); cached = loaded.state; } return cached; }
function ownInvoices(game: GameState) { const product = Object.values(game.slices.products.offers).find(item => item.companyId === game.playerCompanyId && item.kind === 'basic-chat')!; return game.slices.products.invoices.filter(invoice => invoice.productId === product.id && invoice.companyId === game.playerCompanyId); }

function retainedInvoices() {
  const slots: unknown[] = []; let index = 0;
  const hooks = { ...React, useState(initial: unknown) { const slot = index++; if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial; return [slots[slot], (update: unknown) => { slots[slot] = typeof update === 'function' ? update(slots[slot]) : update; }]; } };
  const file = new URL('../src/ui/product-panels.tsx', import.meta.url), require = createRequire(file);
  const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as { ProductInvoiceHistory: (props: { invoices: Invoice[] }) => unknown } };
  new Function('require', 'module', 'exports', source)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
  return (invoices: Invoice[]) => { index = 0; return module.exports.ProductInvoiceHistory({ invoices }); };
}

const rowIds = (body: unknown) => elements(body).filter(element => Boolean(element.props['data-invoice-id'])).map(element => String(element.props['data-invoice-id']));

test('every saved paid invoice remains reachable in four-row pages with exact IDs and weeks', () => {
  const game = fixture(), before = canonicalStateHash(game), invoices = ownInvoices(game), render = retainedInvoices(); assert.ok(invoices.length > 6);
  const seen: string[] = []; let body = render(invoices);
  for (let page = 0; page < Math.ceil(invoices.length / 4); page++) {
    const rows = elements(body).filter(element => Boolean(element.props['data-invoice-id'])); assert.ok(rows.length > 0 && rows.length <= 4);
    for (const row of rows) { const record = invoices.find(invoice => invoice.id === row.props['data-invoice-id'])!; assert.ok(text(row).includes(record.id)); assert.ok(text(row).includes(String(record.week))); }
    seen.push(...rowIds(body)); const older = find(body, element => element.type === 'button' && text(element) === 'Older');
    if (!older.props.disabled) { invoke(older.props.onClick); body = render(invoices); }
  }
  assert.deepEqual(seen, invoices.slice().reverse().map(invoice => invoice.id)); assert.equal(new Set(seen).size, seen.length);
  assert.equal(canonicalStateHash(game), before);
});

test('new paid weeks keep an older invoice page anchored; unavailable receipts never become another page', () => {
  const game = fixture(), invoices = ownInvoices(game), render = retainedInvoices(); let body = render(invoices);
  invoke(find(body, element => element.type === 'button' && text(element) === 'Older').props.onClick); body = render(invoices);
  const olderIds = rowIds(body); assert.equal(olderIds.length, 4);
  const next = advanceWeek(game); assert.ok(next.accepted, next.reason?.message); const updated = ownInvoices(next.state); assert.ok(updated.some(invoice => invoice.week > invoices.at(-1)!.week));
  body = render(updated); assert.deepEqual(rowIds(body), olderIds);
  body = render(updated.filter(invoice => invoice.id !== olderIds[0])); assert.deepEqual(rowIds(body), []); assert.match(text(body), /exact invoice that anchored this page is no longer retained/);
  invoke(find(body, element => element.type === 'button' && text(element) === 'Show latest invoices').props.onClick);
  body = render(updated); assert.deepEqual(rowIds(body), updated.slice(-4).reverse().map(invoice => invoice.id));
});

test('hosted Model keeps direct deployment separate from paid release work while the legacy Business contract keeps two choices', () => {
  const selected: string[] = [], focused: number[] = [];
  const choices = ProductModelChoices({ id: 'model', value: 'replacement', separateReplacement: true, onChange: value => selected.push(value) });
  const buttons = elements(choices).filter(element => element.type === 'button'); assert.equal(buttons.length, 3);
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) invoke(buttons[0].props.onKeyDown, { key, preventDefault() {}, currentTarget: { parentElement: { querySelectorAll: () => [0, 1, 2].map(index => ({ focus: () => focused.push(index) })) } } });
  assert.deepEqual(selected, ['efficiency', 'release', 'replacement', 'efficiency']);
  assert.deepEqual(focused, [2, 1, 0, 2]);
  const legacy = ProductModelChoices({ id: 'business', value: 'release', onChange: value => selected.push(value) });
  assert.equal(elements(legacy).filter(element => element.type === 'button').length, 2); assert.match(text(legacy), /Model & release/);
});

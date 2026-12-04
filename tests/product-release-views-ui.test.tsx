import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { GameState } from '../src/contracts/types';
import type { PreparedRelease } from '../src/contracts/wave9-releases';
import { canonicalStateHash, getGameView, previewCommand } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { getPreparedReleaseView } from '../src/modules/prepared-releases';
import { getQualifiedReleaseRehearsal } from '../src/modules/release-rehearsals';
import { ProductControlSectionsProvider } from '../src/ui/product-control-section';
import { ReleaseOperationsControls } from '../src/ui/release-operations-controls';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

type Element = React.ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => unknown;
const noAction = () => assert.fail('Inspecting release views must never queue a command.');
function elements(node: unknown): Element[] { if (Array.isArray(node)) return node.flatMap(elements); if (!React.isValidElement(node)) return []; return [node as Element, ...elements((node as Element).props.children)]; }
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected a production release control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function text(node: unknown): string { if (Array.isArray(node)) return node.map(text).join(' '); if (React.isValidElement(node)) return text((node as Element).props.children); return typeof node === 'string' || typeof node === 'number' ? String(node) : ''; }
function loadFixture(file: string) { const loaded = deserializeState(readFileSync(new URL('./fixtures/' + file, import.meta.url), 'utf8')); assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error); return loaded.state; }
const props = (game: GameState, productId: string, canAct = true) => ({ game, productId, view: getGameView(game), canAct, onQueue: noAction });

// Only React's hook frame and the hosted presentation context are adapted.
// Every selector, event handler, candidate quote and command is production code.
function retained(moduleName: string, componentName: string) {
  const slots: unknown[] = []; let index = 0;
  const hooks = { ...React, useId: () => 'retained-' + componentName, useState(initial: unknown) {
    const owner = index++; if (!(owner in slots)) slots[owner] = typeof initial === 'function' ? initial() : initial;
    return [slots[owner], (update: unknown) => { slots[owner] = typeof update === 'function' ? update(slots[owner]) : update; }];
  } };
  const file = new URL('../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
  const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as Record<string, Component> };
  new Function('require', 'module', 'exports', source)((id: string) => id === 'react' ? hooks : id === './product-control-section' ? { ...require(id), useProductControlSections: () => true } : require(id), module, module.exports);
  return (input: Record<string, unknown>) => { index = 0; return module.exports[componentName](input); };
}

test('hosted release views retain one preparation owner and the exact stopped-canary gate across navigation', () => {
  const game = loadFixture('wave27-canary-published.json'), before = canonicalStateHash(game);
  const canary = Object.values(game.slices.products.canaryReleases ?? {}).find(item => item.status === 'stopped')!;
  const quote = previewCommand(game, { kind: 'promote_prepared_release', releaseId: canary.releaseId }); assert.equal(quote.accepted, false);
  const input = props(game, canary.productId, false), render = retained('release-operations-controls', 'ReleaseOperationsControls');
  let body = render(input); const identity = find(body, element => name(element) === 'PreparedReleasesPanel').type;
  for (const [label, section] of [['History', 'history'], ['How it works', 'guide'], ['Compare models', 'compare'], ['Prepare release', 'prepare']] as const) {
    const button = find(body, element => element.type === 'button' && text(element) === label); assert.equal(button.props.disabled, undefined);
    invoke(button.props.onClick); body = render(input);
    assert.match(text(find(body, element => element.props.className === 'product-release-status')), /Canary stopped · handover blocked/);
    assert.ok(text(body).includes(quote.reason!.message));
    const preparation = elements(body).filter(element => name(element) === 'PreparedReleasesPanel'); assert.equal(preparation.length, 1); assert.equal(preparation[0].type, identity);
    assert.equal(preparation[0].props.section, section === 'compare' ? 'prepare' : section);
    assert.equal(find(body, element => element.type === 'button' && text(element) === label).props['aria-pressed'], true);
  }
  const markup = renderToStaticMarkup(<ProductControlSectionsProvider value={true}><ReleaseOperationsControls {...props(game, canary.productId)} /></ProductControlSectionsProvider>);
  assert.match(markup, /Preparation complete · handover blocked/);
  const promote = markup.match(/<button[^>]*data-studio-review="promote_prepared_release"[^>]*>/)?.[0];
  assert.ok(promote); assert.match(promote, /disabled=""/);
  assert.equal([...markup.matchAll(/data-studio-review="discard_prepared_release"/g)].length, 1);
  assert.doesNotMatch(markup, /<details\b/); assert.equal(canonicalStateHash(game), before);
});

test('a rehearsed candidate stays exact through preparation, guidance and history, and cannot silently substitute when unavailable', () => {
  const run = new NaturalBusinessCampaign(loadFixture('wave7-snapshot.json'), 'product-release-retained-candidate');
  const productId = 'product:natural-business-command-8', candidateModelId = 'model-wave7-natural-command-9';
  run.queue({ kind: 'start_release_rehearsal', productId, candidateModelId });
  run.until(state => !!getQualifiedReleaseRehearsal(state, productId, candidateModelId), 10, 'completed comparison');
  const game = run.state, before = canonicalStateHash(game), render = retained('prepared-releases-panel', 'PreparedReleasesPanel');
  let body = render({ ...props(game, productId), section: 'prepare', regionId: 'release-test' });
  invoke(find(body, element => element.type === 'select' && element.props.id === 'prepared-candidate-' + productId).props.onChange, { target: { value: candidateModelId } });
  for (const section of ['guide', 'history', 'prepare']) {
    body = render({ ...props(game, productId), section, regionId: 'release-test' });
    assert.equal(find(body, element => element.type === 'select' && element.props.id === 'prepared-candidate-' + productId).props.value, candidateModelId);
    for (const part of ['prepare', 'guide', 'history']) { const region = find(body, element => element.props.id === 'release-test-' + part); assert.equal(region.props.hidden, part !== section); assert.equal(region.props.tabIndex, 0); }
    assert.deepEqual(find(body, element => name(element) === 'ActionControl' && element.props.label === 'Prepare rehearsed release').props.payload, { kind: 'start_prepared_release', productId, candidateModelId });
  }
  const archived = new NaturalBusinessCampaign(game, 'archive-rehearsed-candidate');
  archived.queue({ kind: 'set_model_archived', modelId: candidateModelId, archived: true });
  archived.step();
  body = render({ ...props(archived.state, productId), section: 'prepare', regionId: 'release-test' });
  assert.match(text(body), /Selected candidate unavailable/);
  assert.equal(find(body, element => name(element) === 'ActionControl' && element.props.label === 'Prepare rehearsed release').props.payload, null);
  assert.ok(getPreparedReleaseView(archived.state, productId).candidates.some(model => model.id === candidateModelId), 'Historical rehearsal evidence stays available.');

  // Presentation-only removal represents an exact record no longer available;
  // it is never submitted as a new game state or claimed as paid evidence.
  const unavailable = structuredClone(game);
  for (const [id, rehearsal] of Object.entries(unavailable.slices.products.releaseRehearsals ?? {})) if (rehearsal.productId === productId && rehearsal.candidateModelId === candidateModelId) delete unavailable.slices.products.releaseRehearsals![id];
  body = render({ ...props(unavailable, productId), section: 'prepare', regionId: 'release-test' });
  assert.match(text(body), /Selected candidate unavailable/);
  assert.equal(find(body, element => name(element) === 'ActionControl' && element.props.label === 'Prepare rehearsed release').props.payload, null);
  assert.equal(canonicalStateHash(game), before);
});

test('saved preparation history pages every receipt by exact identity and keeps explicit selection across products and record changes', () => {
  const game = loadFixture('wave27-canary-published.json'), before = canonicalStateHash(game);
  const source = Object.values(game.slices.products.preparedReleases ?? {})[0]; assert.ok(source);
  // Additional IDs are display-only receipts passed directly to the view.
  const records: PreparedRelease[] = Array.from({ length: 8 }, (_, index) => ({ ...source, id: 'display-release-' + index, startedWeek: source.startedWeek - index }));
  const render = retained('prepared-releases-panel', 'PreparedReleaseHistory');
  let body = render({ ...props(game, source.productId, false), releases: records }); const seen: string[] = [];
  for (let page = 0; page < records.length; page++) {
    const record = find(body, element => name(element) === 'ReleaseHistory').props.release as PreparedRelease; seen.push(record.id); assert.equal(record.startedWeek, records[page].startedWeek);
    assert.equal(elements(body).filter(element => name(element) === 'ReleaseHistory').length, 1);
    assert.equal(elements(body).filter(element => name(element) === 'ActionControl').length, 0);
    const pager = find(body, element => name(element) === 'WorkspacePager'); assert.equal(pager.props.size, 1); assert.equal(pager.props.count, 8);
    if (page < 7) { invoke(pager.props.onChange, page + 1); body = render({ ...props(game, source.productId, false), releases: records }); }
  }
  assert.deepEqual(seen, records.map(record => record.id));
  render({ ...props(game, 'another-product', false), releases: records.slice(0, 1) });
  body = render({ ...props(game, source.productId, false), releases: records });
  assert.equal((find(body, element => name(element) === 'ReleaseHistory').props.release as PreparedRelease).id, records[7].id);
  body = render({ ...props(game, source.productId, false), releases: records.slice(0, 7) });
  assert.match(text(body), /exact paid release record is unavailable/); assert.equal(elements(body).filter(element => name(element) === 'ReleaseHistory').length, 0);
  assert.equal(canonicalStateHash(game), before);
});

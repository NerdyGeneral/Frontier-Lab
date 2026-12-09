import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { GameState } from '../src/contracts/types';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { getFacilitySpecializationView } from '../src/modules/facility-specialization';
import { getFacilityRetrofitsView } from '../src/modules/facility-retrofits';
import { SiteProfileWorkspace } from '../src/ui/site-profile-workspace';
import { FacilityRetrofitsPanel } from '../src/ui/facility-retrofits-panel';
import { getFacilityFixture } from './fixtures/wave28-facilities';

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] { if (Array.isArray(node)) return node.flatMap(elements); if (!React.isValidElement(node)) return []; const element = node as Element; return [element, ...elements(element.props.children)]; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected production facility control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
const name = (element: Element) => typeof element.type === 'function' ? element.type.name : element.type;
function text(node: unknown): string { if (Array.isArray(node)) return node.map(text).join(' '); if (React.isValidElement(node)) return text((node as Element).props.children); return typeof node === 'string' || typeof node === 'number' ? String(node) : ''; }
const noAction = () => assert.fail('Inspection must not fund a site or change a paid project.');
const props = (game: GameState) => ({ game, view: getGameView(game), canAct: true, onQueue: noAction, onOpenPanel: noAction });

/** Retain the production hook owners. Private presentational components are
 * exported only by this in-memory test module; domain selectors are unchanged. */
function retainedFacilities() {
  type Frame = { slots: unknown[]; index: number }; const frames = new Map<string, Frame>(); let active: Frame | undefined;
  const state = (initial: unknown) => { assert.ok(active); const frame = active, index = frame.index++; if (!(index in frame.slots)) frame.slots[index] = typeof initial === 'function' ? initial() : initial; return [frame.slots[index], (update: unknown) => { frame.slots[index] = typeof update === 'function' ? update(frame.slots[index]) : update; }]; };
  const hooks = { ...React, useState: state, useId: () => state(() => 'facility-test-' + frames.size + '-' + active!.index)[0], useMemo: (factory: () => unknown) => factory() };
  const loaded = new Map<string, Record<string, unknown>>();
  function load(moduleName: string) {
    const prior = loaded.get(moduleName); if (prior) return prior;
    const file = new URL('../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
    const source = readFileSync(file, 'utf8') + (moduleName === 'site-profile-workspace' ? '\nexport { ProfileProject };' : '');
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const module = { exports: {} as Record<string, unknown> };
    new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
    loaded.set(moduleName, module.exports); return module.exports;
  }
  return { render(moduleName: string, component: string, current: Record<string, unknown>) { let frame = frames.get(component); if (!frame) { frame = { slots: [], index: 0 }; frames.set(component, frame); } frame.index = 0; active = frame; try { return (load(moduleName)[component] as (props: Record<string, unknown>) => unknown)(current); } finally { active = undefined; } } };
}

test('A site row\'s profile workspace uses flat views and renders one hardware pool and one paid profile record', () => {
  const flow = getFacilityFixture();
  for (const game of [flow.beforeRetrofit, flow.building, flow.trainingActive]) {
    const before = canonicalStateHash(game), html = renderToStaticMarkup(<SiteProfileWorkspace {...props(game)} siteId={flow.facilityId} />);
    assert.doesNotMatch(html, /<details\b|<summary\b|campus-intro-art/);
    assert.match(html, /role="tablist" aria-label="Site profile views"/);
    for (const label of ['Hardware comparison', 'Retrofit progress', 'Paid history']) assert.ok(html.includes(label));
    assert.equal((html.match(/class="campus-pool"/g) ?? []).length, 1);
    assert.ok((html.match(/data-profile-id=/g) ?? []).length <= 1, 'Only the selected historical receipt is rendered');
    if (game === flow.building) assert.match(html, /class="campus-persistent-status" role="status"/);
    assert.equal(canonicalStateHash(game), before);
  }
});

test('profile draft survives view changes, and a site that is not open shows a plain note', () => {
  const { beforeRetrofit: game, facilityId } = getFacilityFixture(), before = canonicalStateHash(game), ui = retainedFacilities();
  const site = { ...props(game), siteId: facilityId };
  let body = ui.render('site-profile-workspace', 'SiteProfileWorkspace', site);
  invoke(find(body, node => node.type === 'input' && node.props.value === 'training').props.onChange);
  body = ui.render('site-profile-workspace', 'SiteProfileWorkspace', site);
  for (const view of ['pools', 'progress', 'history', 'profile']) {
    invoke(find(body, node => name(node) === 'WorkspaceTabs' && node.props.label === 'Site profile views').props.onChange, view);
    body = ui.render('site-profile-workspace', 'SiteProfileWorkspace', site);
    assert.deepEqual(find(body, node => name(node) === 'ActionControl').props.payload, { kind: 'start_facility_specialization', facilityId, profile: 'training' });
  }
  const html = renderToStaticMarkup(<SiteProfileWorkspace {...props(game)} siteId="a-site-that-does-not-exist" />);
  assert.match(html, /Site profiles become available once this site is open/);
  assert.doesNotMatch(html, /a-site-that-does-not-exist/);
  assert.equal(canonicalStateHash(game), before);
});

test('older paid profile selection persists and missing evidence or hardware never selects a replacement', () => {
  const { trainingActive: game, servingId, facilityId } = getFacilityFixture(), ui = retainedFacilities();
  const site = (state: GameState) => ({ ...props(state), siteId: facilityId });
  let body = ui.render('site-profile-workspace', 'SiteProfileWorkspace', site(game));
  const history = () => find(body, node => node.type === 'select' && String(node.props.id).endsWith('-history'));
  invoke(history().props.onChange, { target: { value: servingId } });
  body = ui.render('site-profile-workspace', 'SiteProfileWorkspace', site(game));
  invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, 'history');
  body = ui.render('site-profile-workspace', 'SiteProfileWorkspace', site(game));
  assert.equal(find(body, node => Boolean(node.props['data-profile-id'])).props['data-profile-id'], servingId);
  const pool = getFacilitySpecializationView(game).sites[0].pools[0];
  invoke(find(body, node => node.type === 'select' && String(node.props.id).endsWith('-pool')).props.onChange, { target: { value: pool.id } });
  const missing = structuredClone(game); delete missing.slices.compute.facilitySpecializations![servingId];
  missing.slices.compute.racks = Object.fromEntries(Object.entries(missing.slices.compute.racks).filter(([, rack]) => rack.location !== getFacilitySpecializationView(game).sites[0].id));
  body = ui.render('site-profile-workspace', 'SiteProfileWorkspace', site(missing));
  assert.match(text(body), /This exact paid profile is unavailable/);
  assert.match(text(body), /This exact pool is no longer available/);
  assert.ok(!elements(body).some(node => node.props['data-profile-id'] || name(node) === 'PoolComparison'));
  assert.equal(history().props.value, servingId);
});

test('retrofit receipt views retain the exact pause command and visible pending status', () => {
  const { building: game, servingId } = getFacilityFixture(), ui = retainedFacilities(), project = game.slices.compute.facilitySpecializations![servingId];
  const body = ui.render('site-profile-workspace', 'ProfileProject', { ...props(game), project });
  assert.deepEqual(find(body, node => name(node) === 'ActionControl').props.payload, { kind: 'set_facility_specialization_paused', specializationId: servingId, paused: true });
  // Progress and the latest resources sit side by side: a site's detail has one row of tabs, and this card is already under it.
  assert.equal(elements(body).filter(node => name(node) === 'WorkspaceTabs' || node.props.role === 'tabpanel').length, 0);
  assert.deepEqual(elements(body).filter(node => node.type === 'section' && node.props['aria-label']).map(node => node.props['aria-label']), ['Progress', 'Latest resources used']);
  const site = ui.render('site-profile-workspace', 'SiteProfileWorkspace', { ...props(game), siteId: getFacilityFixture().facilityId });
  const status = find(site, node => node.props.className === 'campus-persistent-status');
  assert.match(text(status), /in progress/); assert.ok(text(status).includes(project.lastBottleneck));
});

test('standalone retrofit inspection is flat and preserves the exact selected paid extension', () => {
  const { beforeRetrofit: game, facilityId } = getFacilityFixture(), ui = retainedFacilities();
  const choices = getFacilityRetrofitsView(game, facilityId).choices;
  assert.equal(choices.length, 2);
  let body = ui.render('facility-retrofits-panel', 'FacilityRetrofitsPanel', { ...props(game), facilityId });
  invoke(find(body, node => node.type === 'button' && text(node) === 'Cooling expansion').props.onClick);
  body = ui.render('facility-retrofits-panel', 'FacilityRetrofitsPanel', { ...props(game), facilityId });
  assert.equal(find(body, node => Boolean(node.props['data-retrofit-kind'])).props['data-retrofit-kind'], 'cooling-loop');
  const html = renderToStaticMarkup(<FacilityRetrofitsPanel {...props(game)} facilityId={facilityId} retrofitKind="cooling-loop" />);
  assert.doesNotMatch(html, /<details\b|<summary\b/);
  assert.match(html, /data-retrofit-kind="cooling-loop"/);
  assert.ok(html.includes(choices.find(choice => choice.kind === 'cooling-loop')!.name));
});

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
import { StudioCampus } from '../src/ui/studio-campus';
import { InfrastructurePanel } from '../src/ui/infrastructure-panel';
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
    const source = readFileSync(file, 'utf8') + (moduleName === 'studio-campus' ? '\nexport { FacilityWorkspace, ProfileProject };' : '');
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const module = { exports: {} as Record<string, unknown> };
    new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
    loaded.set(moduleName, module.exports); return module.exports;
  }
  return { render(moduleName: string, component: string, current: Record<string, unknown>) { let frame = frames.get(component); if (!frame) { frame = { slots: [], index: 0 }; frames.set(component, frame); } frame.index = 0; active = frame; try { return (load(moduleName)[component] as (props: Record<string, unknown>) => unknown)(current); } finally { active = undefined; } } };
}

test('Campus uses flat retained views and renders one hardware pool and one paid profile record', () => {
  const flow = getFacilityFixture();
  for (const game of [flow.beforeRetrofit, flow.building, flow.trainingActive]) {
    const before = canonicalStateHash(game), html = renderToStaticMarkup(<StudioCampus {...props(game)} />);
    assert.doesNotMatch(html, /<details\b|<summary\b|campus-intro-art/);
    assert.match(html, /role="tablist" aria-label="Site profile views"/);
    for (const label of ['Hardware comparison', 'Retrofit progress', 'Operations', 'Paid history']) assert.ok(html.includes(label));
    assert.equal((html.match(/class="campus-pool"/g) ?? []).length, 1);
    assert.ok((html.match(/data-profile-id=/g) ?? []).length <= 1, 'Only the selected historical receipt is rendered');
    if (game === flow.building) assert.match(html, /class="campus-persistent-status" role="status"/);
    assert.equal(canonicalStateHash(game), before);
  }
});

test('profile draft and exact site survive view changes and a temporary empty selection', () => {
  const { beforeRetrofit: game, facilityId } = getFacilityFixture(), before = canonicalStateHash(game), ui = retainedFacilities();
  let body = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  invoke(find(body, node => node.type === 'input' && node.props.value === 'training').props.onChange);
  body = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  for (const view of ['pools', 'operations', 'history', 'profile']) {
    invoke(find(body, node => name(node) === 'WorkspaceTabs' && node.props.label === 'Site profile views').props.onChange, view);
    body = ui.render('studio-campus', 'FacilityWorkspace', props(game));
    assert.deepEqual(find(body, node => name(node) === 'ActionControl').props.payload, { kind: 'start_facility_specialization', facilityId, profile: 'training' });
  }
  invoke(find(body, node => node.type === 'select' && node.props.id === 'campus-site').props.onChange, { target: { value: '' } });
  body = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  assert.match(text(body), /Select one of your owned sites/);
  assert.ok(!elements(body).some(node => name(node) === 'ActionControl'));
  invoke(find(body, node => node.type === 'select' && node.props.id === 'campus-site').props.onChange, { target: { value: facilityId } });
  body = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  assert.equal(find(body, node => node.type === 'input' && node.props.value === 'training').props.checked, true);
  assert.equal(canonicalStateHash(game), before);
});

test('older paid profile selection persists and missing evidence or hardware never selects a replacement', () => {
  const { trainingActive: game, servingId } = getFacilityFixture(), ui = retainedFacilities();
  let body = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  const history = () => find(body, node => node.type === 'select' && String(node.props.id).endsWith('-history'));
  invoke(history().props.onChange, { target: { value: servingId } });
  body = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, 'history');
  body = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  assert.equal(find(body, node => Boolean(node.props['data-profile-id'])).props['data-profile-id'], servingId);
  const pool = getFacilitySpecializationView(game).sites[0].pools[0];
  invoke(find(body, node => node.type === 'select' && String(node.props.id).endsWith('-pool')).props.onChange, { target: { value: pool.id } });
  const missing = structuredClone(game); delete missing.slices.compute.facilitySpecializations![servingId];
  missing.slices.compute.racks = Object.fromEntries(Object.entries(missing.slices.compute.racks).filter(([, rack]) => rack.location !== getFacilitySpecializationView(game).sites[0].id));
  body = ui.render('studio-campus', 'FacilityWorkspace', props(missing));
  assert.match(text(body), /This exact paid profile is unavailable/);
  assert.match(text(body), /This exact pool is no longer available/);
  assert.ok(!elements(body).some(node => node.props['data-profile-id'] || name(node) === 'PoolComparison'));
  assert.equal(history().props.value, servingId);
});

test('retrofit receipt views retain the exact pause command and visible pending status', () => {
  const { building: game, servingId } = getFacilityFixture(), ui = retainedFacilities(), project = game.slices.compute.facilitySpecializations![servingId];
  let body = ui.render('studio-campus', 'ProfileProject', { ...props(game), project });
  invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, 'resources');
  body = ui.render('studio-campus', 'ProfileProject', { ...props(game), project });
  assert.deepEqual(find(body, node => name(node) === 'ActionControl').props.payload, { kind: 'set_facility_specialization_paused', specializationId: servingId, paused: true });
  assert.equal(elements(body).filter(node => node.props.role === 'tabpanel' && !node.props.hidden).length, 1);
  let site = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  invoke(find(site, node => name(node) === 'WorkspaceTabs').props.onChange, 'operations');
  site = ui.render('studio-campus', 'FacilityWorkspace', props(game));
  const status = find(site, node => node.props.className === 'campus-persistent-status');
  assert.match(text(status), /in progress/); assert.ok(text(status).includes(project.lastBottleneck));
});

test('Infrastructure keeps both upgrade views mounted with unique IDs and rejects a missing selected site', () => {
  const { beforeRetrofit: game, facilityId } = getFacilityFixture(), before = canonicalStateHash(game), ui = retainedFacilities();
  let body = ui.render('infrastructure-panel', 'InfrastructurePanel', props(game));
  invoke(find(body, node => node.type === 'button' && text(node) === 'Facilities').props.onClick);
  body = ui.render('infrastructure-panel', 'InfrastructurePanel', props(game));
  invoke(find(body, node => name(node) === 'WorkspaceTabs' && node.props.label === 'Selected facility views').props.onChange, 'cooling-loop');
  body = ui.render('infrastructure-panel', 'InfrastructurePanel', props(game));
  assert.equal(find(body, node => name(node) === 'WorkspaceTabs' && node.props.label === 'Selected facility views').props.value, 'cooling-loop');
  const upgrades = elements(body).filter(node => name(node) === 'FacilityRetrofitsPanel');
  assert.equal(upgrades.length, 2); assert.ok(upgrades.every(node => node.props.facilityId === facilityId));
  const html = renderToStaticMarkup(<InfrastructurePanel {...props(game)} />), ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'Power and cooling have distinct retained panel and control identities');
  const missing = structuredClone(game); delete missing.slices.compute.facilities[facilityId];
  body = ui.render('infrastructure-panel', 'InfrastructurePanel', props(missing));
  const facility = find(body, node => node.props.id === 'infrastructure-facilities');
  assert.match(text(facility), /The selected site is unavailable/);
  assert.ok(!elements(facility).some(node => name(node) === 'ActionControl'));
  assert.equal(canonicalStateHash(game), before);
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

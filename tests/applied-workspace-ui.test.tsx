import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { SYSTEM_RULES } from '../src/content/wave4-research';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { getAppliedResearchView } from '../src/modules/applied-research';
import { getAdapterBankView } from '../src/modules/adapter-bank';
import { getUiCommandPreview } from '../src/ui/command-preview';
import { AdapterRecords, initialAdapterBankSelection } from '../src/ui/adapter-bank-panel';
import { AiStaffPanel } from '../src/ui/ai-staff-panel';
import { DeploymentVariantsPanel, VariantRecords } from '../src/ui/deployment-variants-panel';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

type Element = ReactElement<Record<string, unknown>>;
type Component = (props: Record<string, unknown>) => unknown;
const noAction = () => assert.fail('Inspection must not queue work.');
const props = (game: GameState) => ({ game, view: getGameView(game), canAct: true, onQueue: noAction });
let baseline: GameState | undefined;
function fixture() {
  if (!baseline) {
    const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-canary-published.json', import.meta.url), 'utf8'));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); baseline = loaded.state;
  }
  return structuredClone(baseline);
}
function elements(node: unknown): Element[] { if (Array.isArray(node)) return node.flatMap(elements); if (!React.isValidElement(node)) return []; const element = node as Element; return [element, ...elements(element.props.children)]; }
function name(element: Element) { return typeof element.type === 'function' ? element.type.name : element.type; }
function find(node: unknown, predicate: (element: Element) => boolean) { const found = elements(node).find(predicate); assert.ok(found, 'Expected a production control'); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
function child(node: unknown, component: string) { const element = find(node, item => name(item) === component); return (element.type as Component)(element.props); }
const html = (node: unknown) => renderToStaticMarkup(node as React.ReactNode);

test('Deployment variants is its own Models panel: create, jobs, saved variants and the adapter bank, no format dropdown', () => {
  const game = fixture(), before = canonicalStateHash(game);
  const markup = renderToStaticMarkup(<DeploymentVariantsPanel {...props(game)} />);
  assert.match(markup, /id="deployment-variants"/);
  assert.match(markup, /aria-label="Deployment variant view"/);
  assert.match(markup, /name="variant-method"/);
  assert.doesNotMatch(markup, /<select[^>]*id="variant-method"/);
  assert.match(markup, /data-studio-review="create_model_variant"/);
  assert.doesNotMatch(markup, /Run supervisor|Research assistant/, 'Team owns the run supervisor and research assistant.');
  const observer = renderToStaticMarkup(<DeploymentVariantsPanel {...props(game)} canAct={false} />);
  for (const [button] of observer.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)) assert.match(button, /disabled=""/);
  assert.equal(canonicalStateHash(game), before);
});

test('an installed research assistant is assigned and read from Team, with its recorded work', () => {
  const game = fixture(), companyId = game.playerCompanyId, a = getAppliedResearchView(game, companyId), rule = SYSTEM_RULES['research-assistant'];
  // Presentation fixture: the saved Fleet receipt supplies the displayed numbers.
  game.slices.research.systemRollouts['ui-assistant'] = { id: 'ui-assistant', companyId, method: 'research-assistant', startedWeek: 1, requiredWork: rule.work, completedWork: rule.work, requiredStaff: rule.staff, completedStaff: rule.staff, status: 'active', readyWeek: 2, lastBottleneck: '' };
  const modelId = a.teachers[0].id, report = Object.values(game.slices.models.reports).find(item => item.modelId === modelId && item.companyId === companyId);
  assert.ok(report);
  const assignmentId = companyId + ':research-assistant';
  game.slices.fleet.assignments[assignmentId] = { id: assignmentId, companyId, slotId: 'research-assistant', siteId: null, modelId, reportId: report.id,
    assignedWeek: game.week - 1, commandId: 'ui-assignment', status: 'active', scaleCU: U, oversightBps: 5000,
    automation: {}, logCarry: 0, firstOutputWeek: game.week, totals: { outputUnits: U / 2, executedCUw: U / 2, faults: 0, incidents: 0, logUnits: 0 }, previous: null };
  game.slices.fleet.receipts[assignmentId] = { assignmentId, week: game.week, modelId, fitBps: 5000, outputBps: 9000, safetyBps: 6000,
    planningBps: 4000, demandUnits: U, requestedCUw: U, executedCUw: U / 2, physicalCUw: U / 2, memoryMU: U, oversightStaff: U / 10,
    outputUnits: U / 2, riskMicro: 1000, fault: false, logUnits: 0, logQualityBps: 0, effects: [], bottleneck: 'Recorded serving limit.' };
  const before = canonicalStateHash(game);
  const markup = renderToStaticMarkup(<AiStaffPanel game={game} canAct onQueue={noAction} />);
  const section = markup.match(/<section[^>]*data-ai-staff="research-assistant"[\s\S]*?<\/section><\/section>/)?.[0] ?? markup;
  assert.match(section, /Recorded serving limit/);
  assert.match(section, /data-studio-review="set_slot_paused"/);
  assert.doesNotMatch(section, /Install research assistant/, 'An active install is not offered again.');
  assert.match(markup, /data-staff-option="ai" data-assigned="true"/);
  assert.equal(canonicalStateHash(game), before);
});

test('variant records and adapters page through every record while inspecting only one exact selection', () => {
  const game = fixture(), applied = getAppliedResearchView(game, game.playerCompanyId), group = getAdapterBankView(game).groups[0];
  assert.ok(group);
  // Extra display rows exercise bounded presentation only; no game records are changed.
  const expanded = { ...applied, variants: Array.from({ length: 8 }, (_, i) => ({ ...applied.variants[0], id: 'display-variant-' + i, name: 'Display variant ' + i })) };
  let selection = { page: 0, id: null as string | null };
  const render = () => VariantRecords({ ...props(game), applied: expanded, mode: 'saved', selection, onSelection: next => { selection = next; } });
  let body = render(); assert.equal(elements(body).filter(item => item.props['data-variant-choice']).length, 3);
  invoke(find(child(body, 'WorkspacePager'), item => item.type === 'button' && item.props.children === 'Next').props.onClick);
  body = render(); invoke(find(body, item => item.props['data-variant-choice'] === 'display-variant-4').props.onClick); body = render();
  assert.match(html(body), /data-selected-variant="display-variant-4"/); assert.equal([...html(body).matchAll(/data-selected-variant="/g)].length, 1);
  invoke(find(child(body, 'WorkspacePager'), item => item.type === 'button' && item.props.children === 'Next').props.onClick); body = render();
  assert.equal(elements(body).filter(item => item.props['data-variant-choice']).length, 2); assert.match(html(body), /data-selected-variant="display-variant-4"/);
  const many = { ...group, adapters: Array.from({ length: 8 }, (_, i) => ({ ...group.adapters[0], id: 'display-adapter-' + i, name: 'Display adapter ' + i, activeProducts: Array.from({ length: 7 }, (_, j) => 'Product ' + j) })) };
  let bank = initialAdapterBankSelection(); const renderBank = () => AdapterRecords({ group: many, selection: bank, update: patch => { bank = { ...bank, ...patch }; } });
  body = renderBank(); assert.equal(elements(body).filter(item => item.props['data-adapter-choice']).length, 3);
  const pager = find(body, item => name(item) === 'WorkspacePager' && item.props.label === 'Adapters'); invoke(pager.props.onChange, 1);
  body = renderBank(); invoke(find(body, item => item.props['data-adapter-choice'] === 'display-adapter-5').props.onClick); body = renderBank();
  assert.match(html(body), /data-selected-adapter="display-adapter-5"/); assert.equal(elements(body).filter(item => item.type === 'li').length, 3);
  invoke(find(body, item => name(item) === 'WorkspacePager' && item.props.label === 'Adapter products').props.onChange, 2); body = renderBank();
  assert.equal(elements(body).filter(item => item.type === 'li').length, 1); assert.match(html(body), /Product 6/);
});

test('a genuine running variant retains one canonical pause action and its recorded resource blocker', () => {
  const game = fixture(), lab = new NaturalBusinessCampaign(game, 'applied-ui-job');
  lab.queue({ kind: 'allocate_compute', ...lab.fleet.allocation, development: 0 }); lab.step();
  const applied = getAppliedResearchView(lab.state, lab.state.playerCompanyId);
  const source = applied.teachers.find(model => !lab.state.slices.models.versions[model.id].runtimeVariant && !applied.applications.some(item => item.sourceModelId === model.id))!;
  const id = lab.queue({ kind: 'create_model_variant', modelId: source.id, variant: 'compression' }); lab.step();
  const jobId = 'application:' + id, job = lab.state.slices.models.applicationRuns[jobId]; assert.equal(job.status, 'running');
  const before = canonicalStateHash(lab.state), current = getAppliedResearchView(lab.state, lab.state.playerCompanyId);
  const body = VariantRecords({ ...props(lab.state), applied: current, mode: 'jobs', selection: { page: 0, id: jobId }, onSelection: noAction });
  const record = child(body, 'ApplicationRow'), payload = find(record, item => name(item) === 'ActionControl').props.payload as CommandPayload;
  assert.deepEqual(payload, { kind: 'set_job_paused', jobId, paused: true });
  assert.equal(getUiCommandPreview(lab.state, payload, CONTENT).accepted, true);
  assert.equal([...html(body).matchAll(/data-studio-review="set_job_paused"/g)].length, 1);
  assert.ok(html(body).includes(job.lastBottleneck)); assert.equal(canonicalStateHash(lab.state), before);
});

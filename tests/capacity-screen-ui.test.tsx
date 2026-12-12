import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import type { StudioPlanDraft } from '../src/contracts/wave25-studio';
import { advanceWeek, canonicalStateHash, createInitialState, deserializeState, getGameView, submitCommand } from '../src/core/index';
import { selectCapacityPlan } from '../src/core/capacity-plan';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { submitStudioPlan } from '../src/core/studio-planning';
import type { StudioPanelId, StudioTaskId } from '../src/core/studio-tasks';
import { allocationTotal } from '../src/modules/compute-allocation-fit';
import { BatchPlanningPanel } from '../src/ui/batch-planning-panel';
import { CAPACITY_PART_IDS, CAPACITY_TABS, CapacityScreen, capacityPartFor } from '../src/ui/capacity-screen';
import { CapacityScreen as LazyCapacityScreen } from '../src/ui/lazy-panels';
import { ProductControlSectionsProvider } from '../src/ui/product-control-section';
import { getStudioSection } from '../src/core/studio-navigation';
import { STUDIO_SECTION_SCREENS } from '../src/ui/studio-section-screens';
import { batchScenario } from './fixtures/wave14-batch';

type Element = ReactElement<Record<string, unknown>>;
const noAction = () => assert.fail('Reading Capacity must not queue a command');
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, '\'').replace(/\s+/g, ' ').trim();
let ids = 0;
function queue(state: GameState, payload: CommandPayload): GameState {
  const result = submitCommand(state, payload, CONTENT, 'capacity-ui-' + ids++);
  assert.ok(result.accepted, `${payload.kind}: ${result.reason?.message}`);
  return result.state;
}
function step(state: GameState): GameState {
  const tick = advanceWeek(state, CONTENT);
  assert.ok(tick.accepted, tick.reason?.message);
  return tick.state;
}
function fixture(name: string): GameState {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
const fleetOf = (state: GameState) => state.slices.compute.fleets[state.playerCompanyId];

/** A new lab whose whole rental is allocated: the owner's failing case. */
function fullyAllocatedLab(): GameState {
  let state = createInitialState();
  const total = fleetOf(state).cloudCU + fleetOf(state).ownedCU;
  assert.ok(total >= 3 * U, 'the opening rental has room for three uses');
  state = queue(state, { kind: 'allocate_compute', serving: total - 2 * U, development: U, research: U });
  state = step(state);
  assert.equal(allocationTotal(fleetOf(state).allocation), fleetOf(state).cloudCU + fleetOf(state).ownedCU, 'everything is allocated');
  return state;
}

/** The row of tabs as text, the open one starred. */
const tabRow = (html: string) => [...html.matchAll(/role="tab"[^>]*aria-selected="(true|false)"[^>]*>([^<]+)<\/button>/g)].map(match => (match[1] === 'true' ? '*' : '') + match[2]);
/** The parts that are open (not hidden behind another tab). */
const openParts = (html: string) => [...html.matchAll(/<section class="capacity-part"([^>]*)>/g)].filter(match => !/ hidden=""/.test(match[1])).map(match => /data-capacity-part="([a-z]+)"/.exec(match[1])![1]);

function renderScreen(game: GameState, extra: { requestedPanel?: StudioPanelId | null; canAct?: boolean } = {}) {
  return renderToStaticMarkup(<CapacityScreen game={game} view={getGameView(game)} canAct={extra.canAct ?? true} onQueue={noAction} paused
    section={getStudioSection('capacity')} requestedPanel={extra.requestedPanel ?? null} intent={null} requestId={0} onOpenPanel={noAction} />);
}

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const item = node as Element;
  return [item, ...elements(item.props.children)];
}
const name = (item: Element) => typeof item.type === 'function' ? item.type.name : item.type;
function find(node: unknown, predicate: (item: Element) => boolean, what: string) {
  const item = elements(node).find(predicate);
  assert.ok(item, 'Expected ' + what);
  return item;
}
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }

/** The real CapacityChange with one retained set of hooks: its selectors, fit, preview and
 * confirmation all run unchanged; effects run when their dependencies change. */
function retainedChange(initial: GameState, handlers: { onApplyPlan?: (draft: StudioPlanDraft, hash: string) => { accepted: boolean; message?: string }; onWithdraw?: (id: string) => void }) {
  let game = initial, index = 0, dirty = false;
  const values: unknown[] = [], deps: unknown[][] = [];
  const hooks = {
    ...React,
    useId: () => 'cap',
    useRef: (value: unknown) => ({ current: value }),
    useMemo: (factory: () => unknown, list: unknown[]) => {
      const slot = index++;
      if (!deps[slot] || !list.every((value, at) => Object.is(value, deps[slot][at]))) { deps[slot] = list; values[slot] = factory(); }
      return values[slot];
    },
    useEffect: (effect: () => void | (() => void), list: unknown[]) => {
      const slot = index++;
      if (deps[slot] && list.every((value, at) => Object.is(value, deps[slot][at]))) return;
      deps[slot] = list; effect();
    },
    useState: (start: unknown) => {
      const slot = index++;
      if (!(slot in values)) values[slot] = typeof start === 'function' ? start() : start;
      return [values[slot], (update: unknown) => { const next = typeof update === 'function' ? update(values[slot]) : update; if (!Object.is(next, values[slot])) { values[slot] = next; dirty = true; } }];
    },
  };
  const file = new URL('../src/ui/capacity-screen.tsx', import.meta.url), require = createRequire(file);
  const module = { exports: {} as { CapacityChange: (props: Record<string, unknown>) => ReactNode } };
  const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const paused: string[] = [];
  new Function('require', 'module', 'exports', source)((id: string) => id === 'react' ? hooks : id === './studio-interaction-context'
    ? { ...require(id), useStudioCommandFlow: () => ({ pause: () => paused.push('pause') }) } : require(id), module, module.exports);
  const previous = (globalThis as { window?: unknown }).window;
  const render = () => {
    (globalThis as { window?: unknown }).window = { setTimeout: (callback: () => void) => { callback(); return 1; }, clearTimeout: () => {} };
    try {
      for (let pass = 0; pass < 10; pass++) {
        index = 0; dirty = false;
        const body = module.exports.CapacityChange({ game, canAct: true, paused: true, ...handlers });
        if (!dirty) return body;
      }
    } finally { (globalThis as { window?: unknown }).window = previous; }
    assert.fail('The change form must settle');
  };
  return { render, html: () => renderToStaticMarkup(<>{render()}</>), setGame: (next: GameState) => { game = next; }, paused };
}

test('the owner\'s case: with everything allocated, lowering the rent previews the shrink and confirms in one step', () => {
  const game = fullyAllocatedLab(), fleet = fleetOf(game), before = canonicalStateHash(game);
  const applied: { state: GameState }[] = [];
  const ui = retainedChange(game, { onApplyPlan: (draft, hash) => {
    const result = submitStudioPlan(game, draft, hash);
    if (result.accepted) applied.push({ state: result.state });
    return { accepted: result.accepted, message: result.reason?.message };
  } });
  let body = ui.render();
  let html = ui.html();
  assert.match(html, /No change to confirm/);
  assert.equal(find(body, item => name(item) === 'button' && item.props.className === 'studio-primary', 'the confirm button').props.disabled, true);

  // One click on "Rent 1 CU less", then type a value: each is fitted and previewed at once.
  invoke(find(body, item => item.props['aria-label'] === 'Rent 1 CU less', 'the rent stepper').props.onClick);
  body = ui.render();
  assert.equal(find(body, item => name(item) === 'UnitField' && String(item.props.id).endsWith('-cloud'), 'the rental field').props.value, fleet.cloudCU - U);
  invoke(find(body, item => name(item) === 'UnitField' && String(item.props.id).endsWith('-cloud'), 'the rental field').props.onCommit, fleet.cloudCU - 2 * U);
  body = ui.render(); html = ui.html();
  const view = selectCapacityPlan(game, { cloudCU: fleet.cloudCU - 2 * U });
  assert.ok(view.autoReducedCU > 0);
  const visible = text(html);
  assert.ok(visible.includes(view.autoReduction), 'the automatic cut is said before confirming');
  assert.match(visible, /Rented cloud [\d.,]+ CU [\d.,]+ CU/);
  assert.match(visible, /Cloud rent falls by/);
  assert.match(visible, /Cash after Week \d+:/, 'the real next-week forecast runs before confirming');
  assert.doesNotMatch(html, /role="alert"/, 'no error for an allocation larger than the new rental');
  assert.doesNotMatch(visible, /doesn.t add up|Lower an allocation first|exceeds/i);
  const confirm = find(body, item => name(item) === 'button' && item.props.className === 'studio-primary', 'the confirm button');
  assert.equal(confirm.props.disabled, false);
  assert.match(text(renderToStaticMarkup(confirm)), /Confirm for Week \d+/);

  invoke(confirm.props.onClick);
  assert.deepEqual(ui.paused, ['pause'], 'confirming pauses the clock first');
  assert.equal(applied.length, 1, 'one confirmation queues the change');
  assert.match(text(ui.html()), /Scheduled for Week \d+/);
  const next = step(applied[0].state);
  assert.equal(fleetOf(next).cloudCU, fleet.cloudCU - 2 * U);
  assert.deepEqual(fleetOf(next).allocation, view.proposed.allocation, 'the outcome is the preview');
  assert.equal(canonicalStateHash(game), before, 'previewing changed nothing');
});

test('queued changes are shown, the edit starts from them, and confirming replaces them or Withdraw removes them', () => {
  let game = createInitialState();
  game = queue(game, { kind: 'set_cloud_capacity', cu: 6 * U });
  const queuedIds = game.queuedCommands.filter(command => command.companyId === game.playerCompanyId).map(command => command.id);
  const withdrawn: string[] = [];
  let replaced: GameState | null = null;
  const ui = retainedChange(game, {
    onWithdraw: id => { withdrawn.push(id); },
    onApplyPlan: (draft, hash) => { const result = submitStudioPlan(game, draft, hash); replaced = result.accepted ? result.state : null; return { accepted: result.accepted }; },
  });
  let body = ui.render();
  const visible = text(ui.html());
  assert.match(visible, /Week \d+ already has changes queued/);
  assert.equal(find(body, item => name(item) === 'UnitField' && String(item.props.id).endsWith('-cloud'), 'the rental field').props.value, 6 * U, 'the edit starts from the queue');
  invoke(find(body, item => name(item) === 'button' && /Withdraw queued compute changes/.test(text(renderToStaticMarkup(item))), 'Withdraw').props.onClick);
  assert.deepEqual(withdrawn, queuedIds);

  invoke(find(body, item => name(item) === 'UnitField' && String(item.props.id).endsWith('-cloud'), 'the rental field').props.onCommit, 5 * U);
  body = ui.render();
  invoke(find(body, item => name(item) === 'button' && item.props.className === 'studio-primary', 'the confirm button').props.onClick);
  assert.ok(replaced, 'the new plan was accepted');
  const own = (replaced as GameState).queuedCommands.filter(command => command.companyId === game.playerCompanyId);
  assert.deepEqual(own.map(command => command.payload.kind), ['apply_studio_plan'], 'the old rental change was replaced');
  assert.equal(fleetOf(step(replaced as GameState)).cloudCU, 5 * U);
});

test('Capacity is one row of tabs with every part mounted, and each old panel id, task and deep link opens its tab', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderScreen(game);
  assert.match(html, /<h2>Capacity<\/h2>/);
  const order = [...html.matchAll(/data-capacity-part="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(order, ['now', 'change', 'automation', 'forecast', 'costs', 'sell'], 'a new lab owns no hardware, so the operations part is absent');
  assert.equal((html.match(/role="tablist"/g) ?? []).length, 1, 'one row of tabs, with no tabs inside a tab');
  assert.ok(html.indexOf('<h2>Capacity</h2>') < html.indexOf('role="tablist"') && html.indexOf('role="tablist"') < html.indexOf('data-capacity-part="now"'), 'the tabs sit under the heading, above the parts');
  assert.deepEqual(tabRow(html), ['*Now and next week', 'Change capacity', 'Automation', 'Forecast', 'Costs', 'Sell spare capacity'], 'plain navigation opens the first tab');
  assert.deepEqual(openParts(html), ['now'], 'the other parts stay mounted behind their tabs');
  assert.deepEqual(CAPACITY_TABS.map(tab => tab.id), ['now', 'change', 'automation', 'forecast', 'costs', 'sell', 'staff']);
  for (const tab of CAPACITY_TABS.filter(item => item.id !== 'staff')) {
    const id = CAPACITY_PART_IDS[tab.id];
    assert.match(html, new RegExp('role="tab" id="' + id + '-tab"[^>]*aria-controls="' + id + '"'), tab.id + ' tab opens its part');
    assert.match(html, new RegExp('<section class="capacity-part" id="' + id + '" role="tabpanel" aria-labelledby="' + id + '-tab"'), tab.id + ' part keeps its anchor id');
    assert.ok(html.includes('<h3 class="visually-hidden" id="' + id + '-title">' + tab.title + '</h3>'), tab.id + ' keeps its heading for screen readers');
  }
  const visible = text(html);
  assert.match(visible, /Compute you have [\d.,]+ CU usable this week Rented cloud/);
  assert.match(visible, /Where it goes .*Serving customers .*Training & evaluation .*Research .*Not allocated/);
  assert.match(visible, /Weekly cost \$[\d.,]+ a week/);
  assert.match(visible, /Nothing limits you now|What limits you now/);
  assert.match(visible, /Research Enterprise operations/, 'forecast and costs show their lock text');
  assert.doesNotMatch(html, /type="range"[^>]*disabled=""[^>]*>[\s\S]*No change to confirm[\s\S]*role="alert"/);

  const cases: [StudioPanelId | null, StudioTaskId | null, keyof typeof CAPACITY_PART_IDS][] = [
    [null, null, 'now'], ['compute', null, 'now'], ['capacity', null, 'change'], ['capacity-forecast', null, 'forecast'],
    ['compute-costs', null, 'costs'], ['cloud-sales', null, 'sell'],
    [null, 'allocate-compute', 'change'], [null, 'rent-compute', 'change'], [null, 'plan-week', 'change'], [null, 'compute-decision', 'change'],
    [null, 'cloud-sale', 'sell'], [null, 'compute-cost-decision', 'costs'], [null, 'forecast-decision', 'forecast'],
  ];
  for (const [panel, task, part] of cases) {
    assert.equal(capacityPartFor(panel, task), part, `${panel} / ${task}`);
    assert.equal((html.match(new RegExp('id="' + CAPACITY_PART_IDS[part] + '"', 'g')) ?? []).length, 1, part + ' has one anchor');
  }
  for (const [hash, part] of [['#cloud-sales/contract-1', 'sell'], ['#compute-costs', 'costs'], ['#capacity-forecast', 'forecast'], ['#compute', 'now'], ['#capacity', 'change']] as const) {
    const target = resolveStudioHash(hash);
    assert.ok(target?.panel, hash);
    assert.equal(capacityPartFor(target.panel), part, hash);
    const requested = renderScreen(game, { requestedPanel: target.panel });
    assert.match(requested, new RegExp('id="' + CAPACITY_PART_IDS[part] + '"[^>]*data-capacity-part="' + part + '" data-requested="true"'), hash);
    assert.deepEqual(openParts(requested), [part], hash + ' opens only its own part');
    assert.deepEqual(tabRow(requested).filter(label => label.startsWith('*')), ['*' + CAPACITY_TABS.find(tab => tab.id === part)!.label], hash + ' selects its tab');
    assert.equal([...requested.matchAll(/data-capacity-part="/g)].length, 6, hash + ' keeps every part mounted');
  }
  // A task opens its tab the same way.
  for (const [task, part] of [['rent-compute', 'change'], ['cloud-sale', 'sell'], ['compute-cost-decision', 'costs'], ['forecast-decision', 'forecast']] as const) {
    const opened = renderToStaticMarkup(<CapacityScreen game={game} view={getGameView(game)} canAct onQueue={noAction} paused
      section={getStudioSection('capacity')} requestedPanel={null} intent={{ kind: 'task', task }} requestId={1} onOpenPanel={noAction} />);
    assert.deepEqual(openParts(opened), [part], task);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('an observer can read Capacity but every control is disabled', () => {
  const html = renderScreen(createInitialState(), { canAct: false });
  const change = html.slice(html.indexOf('id="capacity-change"'), html.indexOf('id="capacity-forecast"'));
  for (const tag of [...change.matchAll(/<(input|button)\b[^>]*>/g)].map(match => match[0])) assert.match(tag, /disabled=""/, tag);
});

test('when operations staff bind, the screen says how much they cover and what one more hire adds', () => {
  const late = fixture('act-iii-complete.json');
  for (const [id, member] of Object.entries(late.slices.company.staff)) if (member.companyId === late.playerCompanyId && member.role === 'infrastructure') delete late.slices.company.staff[id];
  const html = renderScreen(late), visible = text(html);
  assert.match(visible, /What limits you now: Operations staff cover [\d.,]+ of [\d.,]+ owned CU: one more operations hire covers [\d.,]+ CU more/);
  assert.match(visible, /Hire operations staff in Team/);
  assert.match(html, /data-capacity-part="staff"/);
  assert.deepEqual(tabRow(html), ['*Now and next week', 'Change capacity', 'Automation', 'Forecast', 'Costs', 'Sell spare capacity', 'Operations staff'], 'owned hardware adds the Operations staff tab');
  assert.match(html, /<section class="capacity-part" id="capacity-staff" role="tabpanel" aria-labelledby="capacity-staff-tab" hidden=""/);
  assert.match(visible, /Owned racks need [\d.,]+ Operations points a week to run/);
  assert.match(visible, /Hardware groups: \d+ connected pools?/);
  assert.match(visible, /Last week’s work: \d+ requests?/);
});

test('the planner is gone, Capacity is the registered screen, and the batch comparison links here without changing compute', () => {
  assert.equal(STUDIO_SECTION_SCREENS.capacity, LazyCapacityScreen);
  assert.equal(existsSync(new URL('../src/ui/studio-planner.tsx', import.meta.url)), false);
  const { state, productId, modelId } = batchScenario();
  const html = renderToStaticMarkup(<ProductControlSectionsProvider value>
    <BatchPlanningPanel game={state} view={getGameView(state)} canAct onQueue={noAction} options={{ productId, modelId, orderId: 'archive-tagging', weeklyWorkCapCUw: 4 * U }} poolId="auto" onPoolChange={() => {}} />
  </ProductControlSectionsProvider>);
  assert.match(html, /<a href="#capacity">Adjust in Capacity<\/a>/);
  assert.match(text(html), /Comparing here changes nothing/);
  assert.doesNotMatch(html, /set_batch_capacity|Apply compared capacity/);
});

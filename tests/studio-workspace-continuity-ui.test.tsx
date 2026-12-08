import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { CONTENT } from '../src/content/catalog';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { getStudioView } from '../src/core/studio';
import { getStudioDestinationForPanel, getStudioScreenTarget, resolveStudioHash } from '../src/core/studio-navigation';
import type { StudioScreen } from '../src/core/studio-navigation';
import { getStudioTaskForPanel, isStudioPanelId, resolveStudioIntent, STUDIO_TASKS } from '../src/core/studio-tasks';
import type { StudioPanelId, StudioReturnTarget, StudioTaskId } from '../src/core/studio-tasks';
import { getGameSectionVisibility } from '../src/ui/guide-links';
import { developmentPlanCounts } from '../src/ui/development-plans-panel';
import { getStudioPanelLock } from '../src/ui/studio-navigation';
import { getResearchMethodNavigation } from '../src/ui/research-method-navigation';
import { StudioShell } from '../src/ui/studio-shell';

const source = readFileSync(new URL('../src/ui/studio-shell.tsx', import.meta.url), 'utf8');
const tree = ts.createSourceFile('studio-shell.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const compiled = new Map<string, string>();
const noGameAction = () => assert.fail('Workspace navigation must not queue work, advance time or apply a resource plan');

function callbackSource(name: string): string {
  let expression: string | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) expression = node.getText(tree);
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === name && node.initializer) {
      expression = (ts.isCallExpression(node.initializer) ? node.initializer.arguments[0] : node.initializer).getText(tree);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  assert.ok(expression, `Missing production callback ${name}`);
  return expression;
}

function jsxSource(tag: string, prop: string, matches: (node: ts.JsxOpeningLikeElement) => boolean = () => true): string {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(tree) === tag && matches(node)) {
      const attribute = node.attributes.properties.find(item => ts.isJsxAttribute(item) && item.name.getText(tree) === prop);
      if (attribute && ts.isJsxAttribute(attribute) && attribute.initializer && ts.isJsxExpression(attribute.initializer) && attribute.initializer.expression) {
        found.push(attribute.initializer.expression.getText(tree));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  assert.equal(found.length, 1, `Expected one production ${tag}.${prop} binding`);
  return found[0];
}

function bind(expression: string, closure: Record<string, unknown>): (...args: unknown[]) => unknown {
  let js = compiled.get(expression);
  if (!js) {
    js = ts.transpileModule('const callback = ' + expression + ';', {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    compiled.set(expression, js);
  }
  return new Function(...Object.keys(closure), js + '\nreturn callback;')(...Object.values(closure));
}

// Execute production callbacks and JSX event bindings with the shell's own state.
// Explicit remember() calls model the navigation effect after a committed render;
// this does not mount React, test browser focus, or verify retained form field DOM.
function navigationHarness() {
  const game = createInitialState();
  const before = canonicalStateHash(game);
  const state = {
    screen: 'studio' as StudioScreen, panel: null as StudioPanelId | null, projectTab: 'work' as 'work' | 'plan',
    queueView: 'jobs', projectFilter: 'blocked', menuQuery: '', menuWorkspace: 'all', recentIds: [] as string[],
    plannerEpoch: 4, menusOpen: false, resultsOpen: false, submitting: false,
    entryTask: null as { panel: StudioPanelId; task: StudioTaskId } | null,
    plannerReturn: null as StudioReturnTarget | null, plannerGeneration: 0,
    forceSaveOpen: false, busy: false, pauses: 0,
    hash: '', scrollX: 0, scrollY: 0,
    researchSelection: null as { intentId: number; researchId: string } | null,
  };
  const workspaceVisits = { current: { epoch: state.plannerEpoch, targets: {} as Partial<Record<StudioScreen, StudioReturnTarget>> } };
  const refs: Record<string, { current: unknown }> = Object.fromEntries([
    'inFlight', 'menuReturnFocusRef', 'returnFocusRef', 'inspectorRef', 'shellRef', 'resultsReturnFocusRef',
  ].map(name => [name, { current: null }]));
  refs.menuReturnScrollRef = { current: { left: 0, top: 0 } };
  const focusRequested = { current: false }, nextIntentId = { current: 1 };
  const focused: string[] = [];
  let openerFocusOptions: FocusOptions | undefined;
  class FocusTarget {
    isConnected = true;
    getClientRects() { return [1]; }
    focus(options?: FocusOptions) { openerFocusOptions = options; focused.push('menu-origin'); }
  }
  class ClickedAnchor {
    constructor(readonly href: string) {}
    closest() { return { getAttribute: () => this.href }; }
  }
  const activeElement = new FocusTarget();
  const document = {
    activeElement,
    querySelector: (selector: string) => ({ focus: () => focused.push(selector) }),
    getElementById: (id: string) => ({ focus: () => focused.push('#' + id), scrollIntoView: () => {} }),
  };
  const methods = ['rememberWorkspaceSection', 'selectWorkspace', 'selectScreen', 'openPanel', 'openMenus', 'closeMenus',
    'navigateMenuTarget', 'openResults', 'viewQueuedDecision', 'openPlannerWithContext', 'openTask', 'openNamedTask', 'openResultTask', 'revealClassicPanel',
    'taskForPanel', 'applyReturnTarget', 'openResearchTree', 'openResearchMethod', 'followLink', 'followHash'];
  const functions = Object.fromEntries(methods.map(name => [name, (...args: unknown[]) => invoke(name, ...args)]));
  const ignore = () => {};
  const setters = Object.fromEntries(['ResultActionError', 'CommandError', 'InspectedProjectId', 'NavigationMessage', 'ProjectFilter',
    'PlannerContext', 'ProgramSelection', 'ResearchSelection', 'StaffingSelection', 'DataSelection', 'TrainingSelection',
    'ModelSelection', 'LaunchSelection', 'JourneyFocus'].map(name => ['set' + name, ignore]));
  function closure(extra: Record<string, unknown> = {}) {
    return {
      ...state, ...refs, ...functions, ...setters, game, mode: 'studio', CONTENT, STUDIO_TASKS,
      sections: getGameSectionVisibility(game, getGameView(game, CONTENT)), workspaceVisits, focusRequested, nextIntentId,
      getStudioScreenTarget, getStudioDestinationForPanel, resolveStudioHash, isStudioPanelId, getStudioPanelLock,
      getStudioTaskForPanel, resolveStudioIntent, getResearchMethodNavigation, developmentPlanCounts, document, HTMLElement: FocusTarget,
      requestAnimationFrame: (callback: () => void) => { callback(); return 1; },
      window: { get scrollX() { return state.scrollX; }, get scrollY() { return state.scrollY; }, location: { hash: state.hash },
        scrollTo: ({ left, top }: ScrollToOptions) => { state.scrollX = left ?? state.scrollX; state.scrollY = top ?? state.scrollY; } },
      Element: ClickedAnchor,
      setScreen: (value: StudioScreen) => { state.screen = value; },
      setPanel: (value: StudioPanelId | null) => { state.panel = value; },
      setEntryTask: (value: typeof state.entryTask) => { state.entryTask = value; },
      setPlannerReturn: (value: StudioReturnTarget | null) => { state.plannerReturn = value; },
      setProjectTab: (value: 'work' | 'plan') => { state.projectTab = value; },
      setMenusOpen: (value: boolean) => { state.menusOpen = value; },
      setResultsOpen: (value: boolean) => { state.resultsOpen = value; },
      setMenuQuery: (value: string) => { state.menuQuery = value; },
      setMenuWorkspace: (value: string) => { state.menuWorkspace = value; },
      setQueueView: (value: string) => { state.queueView = value; },
      setProjectFilter: (value: string) => { state.projectFilter = value; },
      recordVisit: (value: string) => { state.recentIds.push(value); },
      isStudioFocusTarget: (element: FocusTarget | null | undefined) => !!element?.isConnected,
      focusStudioTarget: (element: { focus(): void } | null | undefined) => { element?.focus(); return !!element; },
      setResearchSelection: (value: typeof state.researchSelection) => { state.researchSelection = value; },
      onPause: () => { state.pauses++; }, onQueue: noGameAction, onStep: noGameAction, onApplyPlan: noGameAction, requestSection: ignore,
      showUnavailableTarget: (reason: string) => assert.fail(reason), ...extra,
    };
  }
  function invoke(name: string, ...args: unknown[]) { return bind(callbackSource(name), closure())(...args); }
  const remember = () => invoke('rememberWorkspaceSection');
  const jsx = (tag: string, prop: string, args: unknown[], matches?: (node: ts.JsxOpeningLikeElement) => boolean, extra?: Record<string, unknown>) =>
    bind(jsxSource(tag, prop, matches), closure(extra))(...args);
  const sidebar = (screen: StudioScreen) => jsx('StudioNavigation', 'onSelect', [screen]);
  const route = () => ({ screen: state.screen, panel: state.panel, projectTab: state.projectTab });
  const unchanged = () => assert.equal(canonicalStateHash(game), before);
  const link = (hash: string) => { let prevented = false; invoke('followLink', { target: new ClickedAnchor(hash), preventDefault: () => { prevented = true; } }); assert.equal(prevented, true); };
  const hashchange = (hash: string) => { state.hash = hash; invoke('followHash'); };
  return { game, state, workspaceVisits, focused, get openerFocusOptions() { return openerFocusOptions; },
    activeElement, invoke, remember, sidebar, jsx, route, refs, unchanged, link, hashchange };
}

test('sidebar round trips restore independent regular sections, including canonical screen aliases', () => {
  const ui = navigationHarness();
  ui.invoke('openPanel', 'data'); ui.remember();
  ui.sidebar('company'); ui.invoke('openPanel', 'company-log'); ui.remember();
  ui.sidebar('research'); ui.invoke('openPanel', 'research-programs'); ui.remember();
  ui.sidebar('projects');
  assert.deepEqual(ui.route(), { screen: 'projects', panel: 'data', projectTab: 'work' });
  ui.sidebar('finance');
  assert.deepEqual(ui.route(), { screen: 'company', panel: 'company-log', projectTab: 'work' });
  ui.sidebar('research');
  assert.deepEqual(ui.route(), { screen: 'research', panel: 'research-programs', projectTab: 'work' });
  assert.equal(ui.state.pauses, 0);
  assert.equal(ui.state.entryTask, null);
  ui.unchanged();
});

test('a named task opens its owner panel in place, which is an ordinary remembered section', () => {
  const ui = navigationHarness();
  ui.invoke('openPanel', 'data'); ui.remember();
  ui.invoke('openTask', 'train-model');
  assert.deepEqual(ui.route(), { screen: 'projects', panel: 'lab-projects', projectTab: 'work' });
  assert.deepEqual(ui.state.entryTask, { panel: 'lab-projects', task: 'train-model' });
  assert.equal(ui.state.resultsOpen, false);
  assert.equal(ui.state.pauses, 1, 'Entering a named decision keeps its ordinary pause behavior.');
  ui.remember();
  assert.equal(ui.workspaceVisits.current.targets.projects?.panel, 'lab-projects');
  ui.sidebar('company'); ui.remember(); ui.sidebar('projects');
  assert.deepEqual(ui.route(), { screen: 'projects', panel: 'lab-projects', projectTab: 'work' });
  assert.equal(ui.state.entryTask, null, 'Returning to a section does not re-enter the named task.');
  assert.equal(ui.state.pauses, 1);
  ui.invoke('openPanel', 'data');
  assert.equal(ui.state.entryTask, null);
  ui.unchanged();
});

test('workspace history is usable in the same company epoch and rejected immediately in a new epoch', () => {
  const ui = navigationHarness();
  ui.invoke('openPanel', 'data'); ui.remember();
  ui.invoke('openPanel', 'research-programs'); ui.remember();
  ui.sidebar('projects');
  assert.equal(ui.state.panel, 'data');
  ui.state.plannerEpoch++;
  ui.sidebar('research');
  assert.equal(ui.state.panel, null, 'The sidebar rejects prior-company history even before the effect runs.');
  ui.remember();
  assert.equal(ui.workspaceVisits.current.epoch, ui.state.plannerEpoch);
  assert.deepEqual(ui.workspaceVisits.current.targets, {});
  ui.sidebar('projects');
  assert.equal(ui.state.panel, null);
  ui.invoke('openPanel', 'models'); ui.remember();
  ui.sidebar('company'); ui.remember(); ui.sidebar('projects');
  assert.equal(ui.state.panel, 'models', 'The new company can establish its own independent history.');
  ui.unchanged();
});

test('explicit All menus screens, Work queue and brand remain exact despite remembered sections', () => {
  const ui = navigationHarness();
  ui.invoke('openPanel', 'data'); ui.remember();
  ui.invoke('openPanel', 'research-programs'); ui.remember();
  ui.invoke('openMenus');
  ui.jsx('StudioMenuDirectory', 'onNavigate', [{ kind: 'screen', screen: 'projects' }]);
  assert.deepEqual(ui.route(), { screen: 'projects', panel: null, projectTab: 'work' });
  assert.equal(ui.state.menusOpen, false);
  ui.jsx('StudioMenuDirectory', 'onNavigate', [{ kind: 'screen', screen: 'research' }]);
  assert.deepEqual(ui.route(), { screen: 'research', panel: null, projectTab: 'work' });
  ui.jsx('StudioMenuDirectory', 'onNavigate', [{ kind: 'panel', panel: 'models' }]);
  assert.equal(ui.state.panel, 'models');
  ui.jsx('StudioWorkspaceHeader', 'onNavigate', [{ kind: 'screen', screen: 'projects' }]);
  assert.deepEqual(ui.route(), { screen: 'projects', panel: null, projectTab: 'work' });
  ui.jsx('button', 'onClick', [], node => node.getText(tree).includes('className="studio-brand"'));
  assert.deepEqual(ui.route(), { screen: 'studio', panel: null, projectTab: 'work' });
  assert.equal(ui.state.pauses, 0);
  assert.equal(ui.state.entryTask, null);
  ui.unchanged();
});

test('search opens Results and Queued changes exactly, preserving the Work queue filter and never applying a change', () => {
  const ui = navigationHarness();
  ui.invoke('openPanel', 'data');
  ui.state.scrollY = 721;
  ui.invoke('openMenus');
  ui.state.scrollY = 0;
  ui.state.menuQuery = 'resu';
  ui.state.menuWorkspace = 'projects';
  ui.invoke('closeMenus');
  assert.equal(ui.state.menuQuery, 'resu');
  assert.equal(ui.state.menuWorkspace, 'projects');
  assert.equal(ui.focused.at(-1), 'menu-origin');
  assert.deepEqual(ui.openerFocusOptions, { preventScroll: true });
  assert.equal(ui.state.scrollY, 721);

  ui.invoke('openMenus');
  ui.jsx('StudioMenuDirectory', 'onNavigate', [{ kind: 'utility', utility: 'results' }]);
  assert.equal(ui.state.resultsOpen, true);
  assert.equal(ui.state.panel, 'data');
  assert.equal(ui.state.menuQuery, '');
  assert.equal(ui.state.menuWorkspace, 'all');
  assert.deepEqual(ui.state.recentIds, ['utility:results']);

  ui.invoke('openMenus');
  ui.jsx('StudioMenuDirectory', 'onNavigate', [{ kind: 'utility', utility: 'queued-changes' }]);
  assert.deepEqual(ui.route(), { screen: 'projects', panel: null, projectTab: 'work' });
  assert.equal(ui.state.queueView, 'queued');
  assert.equal(ui.state.projectFilter, 'blocked');
  assert.equal(ui.state.resultsOpen, false);
  assert.equal(ui.state.pauses, 0);
  ui.unchanged();
});

test('capacity opens as an ordinary Operations screen with pause and inspector focus', () => {
  // Rule change: Capacity replaced the separate planner host, so it no longer keeps its own
  // return target or close action; the sidebar and breadcrumbs are the way back.
  const ui = navigationHarness();
  ui.invoke('openPanel', 'data'); ui.remember();
  ui.invoke('openPlannerWithContext'); ui.remember();
  assert.deepEqual(ui.route(), { screen: 'operations', panel: 'capacity', projectTab: 'work' });
  ui.sidebar('company'); ui.remember();
  ui.sidebar('operations');
  assert.deepEqual(ui.route(), { screen: 'operations', panel: 'capacity', projectTab: 'work' });
  assert.equal(ui.state.pauses, 2);
  assert.notEqual(ui.focused.at(-1), '#studio-plan-workbench');
  ui.sidebar('projects');
  assert.deepEqual(ui.route(), { screen: 'projects', panel: 'data', projectTab: 'work' }, 'the way back is ordinary section memory');
  ui.unchanged();
});

test('canonical Research panel, anchor and hash entries are ordinary navigation away from Training', () => {
  for (const entry of ['panel', 'link', 'hash'] as const) {
    for (const hash of ['#research', '#%72esearch', '#studio-research-tree']) {
      const ui = navigationHarness();
      ui.invoke('openTask', 'train-model', { kind: 'training-data', packetId: CONTENT.starterData.id });
      if (entry === 'panel') ui.invoke('openPanel', 'research');
      else if (entry === 'link') ui.link(hash);
      else ui.hashchange(hash);
      assert.deepEqual(ui.route(), { screen: 'research', panel: null, projectTab: 'work' });
      assert.equal(ui.state.entryTask, null);
      ui.invoke('openPanel', 'lab-projects');
      assert.deepEqual(ui.route(), { screen: 'projects', panel: 'lab-projects', projectTab: 'work' });
      ui.unchanged();
    }
  }
});

test('an inline Training requirement opens its exact Research detail, and Training is one ordinary step back', () => {
  const ui = navigationHarness();
  ui.invoke('openPanel', 'lab-projects'); ui.remember();
  ui.invoke('openResearchMethod', 'M13');
  assert.deepEqual(ui.route(), { screen: 'research', panel: null, projectTab: 'work' });
  assert.equal(ui.state.researchSelection?.researchId, 'M13');
  assert.equal(ui.focused.at(-1), '#research-tree-details');
  assert.equal(ui.state.entryTask, null);
  ui.sidebar('projects');
  assert.deepEqual(ui.route(), { screen: 'projects', panel: 'lab-projects', projectTab: 'work' });
  ui.unchanged();
});

test('opening and closing read-only All menus leaves the clock and current regular section alone', () => {
  const ui = navigationHarness();
  ui.invoke('openPanel', 'data'); ui.remember();
  const visits = structuredClone(ui.workspaceVisits.current);
  ui.state.resultsOpen = true;
  ui.invoke('openMenus'); ui.remember();
  assert.equal(ui.state.menusOpen, true);
  assert.equal(ui.state.resultsOpen, false);
  assert.equal(ui.state.panel, 'data');
  assert.deepEqual(ui.workspaceVisits.current, visits);
  ui.invoke('closeMenus'); ui.remember();
  assert.equal(ui.state.menusOpen, false);
  assert.equal(ui.state.pauses, 0);
  assert.equal(ui.focused.at(-1), 'menu-origin');
  assert.deepEqual(ui.workspaceVisits.current, visits);
  ui.unchanged();
});

test('forced save and an in-flight command still prevent sidebar restoration or menu opening', () => {
  const ui = navigationHarness();
  ui.invoke('openPanel', 'data'); ui.remember();
  ui.invoke('openTask', 'train-model');
  ui.state.submitting = true; ui.refs.inFlight.current = {};
  const route = ui.route();
  ui.sidebar('projects'); ui.invoke('openMenus');
  assert.deepEqual(ui.route(), route);
  assert.equal(ui.state.menusOpen, false);
  ui.state.submitting = false; ui.refs.inFlight.current = null;
  ui.state.forceSaveOpen = true;
  ui.sidebar('projects'); ui.invoke('openMenus');
  assert.deepEqual(ui.route(), route);
  assert.equal(ui.state.menusOpen, false);
  ui.unchanged();
});

test('room workstation controls render as direct buttons and open their exact ordinary workbench', () => {
  const ui = navigationHarness();
  const html = renderToStaticMarkup(<StudioShell game={ui.game} paused={false} speed={1} canAct isController
    notice="" saveMessage="" forceSaveOpen={false} plannerEpoch={4} onToggleRunning={noGameAction}
    onStep={noGameAction} onSpeed={noGameAction} onPause={noGameAction} onQueue={noGameAction}
    onApplyPlan={noGameAction}><p>Retained workbenches</p></StudioShell>);
  const stationButtons = [...html.matchAll(/<button\b([^>]*class="studio-hotspot[^>]*)>/g)];
  const stations = getStudioView(ui.game, CONTENT).stations;
  assert.equal(stationButtons.length, stations.length);
  assert.ok(stationButtons.every(match => /aria-label="Open /.test(match[1])));
  assert.ok(stationButtons.every(match => !/aria-haspopup|aria-expanded/.test(match[1])));
  assert.doesNotMatch(html, /role="dialog"/);
  for (const item of stations) {
    ui.jsx('button', 'onClick', [], node => node.getText(tree).includes("'studio-hotspot status-'"), { item });
    assert.equal(ui.state.panel, item.targetPanel === 'research' ? null : item.targetPanel);
    assert.equal(ui.state.screen, getStudioDestinationForPanel(item.targetPanel));
    assert.equal(ui.state.entryTask, null);
  }
  assert.equal(ui.state.pauses, 0);
  ui.unchanged();
});

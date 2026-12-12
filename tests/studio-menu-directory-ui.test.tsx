import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { STUDIO_MENU_ENTRIES, STUDIO_MENU_GROUPS } from '../src/core/studio-menu-catalog';
import type { StudioMenuTarget } from '../src/core/studio-menu-catalog';
import { StudioMenuDirectory } from '../src/ui/studio-menu-directory';
import type { StudioMenuDirectoryProps } from '../src/ui/studio-menu-directory';
import { StudioWorkspaceHeader, getStudioPanelLock, getStudioWorkspaceSections } from '../src/ui/studio-navigation';
import { getStudioDestinationForPanel } from '../src/core/studio-navigation';
import type { GameSectionVisibility } from '../src/ui/guide-links';

const locked: GameSectionVisibility = {
  market: false, campaign: false, agents: false, research: false, appliedResearch: false,
  developerApi: false, businessCommitments: false, infrastructure: false, chips: false, capacityForecast: false,
};
const noAction = () => assert.fail('Rendering a navigation entry must not open or schedule it');
const browseProps = { query: '', workspace: 'all', onQueryChange: noAction, onWorkspaceChange: noAction } as const;
const text = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&');
const buttons = (html: string) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(match => ({ attributes: match[1], text: text(match[2]) }));

test('All menus keeps every feature and shortcut inside compact native workspace groups', () => {
  const html = renderToStaticMarkup(<StudioMenuDirectory {...browseProps} sections={locked} onNavigate={noAction} onClose={noAction} />);
  assert.match(html, /role="search" aria-label="Find a feature or action"/);
  assert.match(html, /<label[^>]*>Search features and actions<\/label>/);
  const entries = buttons(html).filter(item => item.attributes.includes('class="studio-menu-item"'));
  assert.equal(entries.length, STUDIO_MENU_ENTRIES.length);
  assert.deepEqual([...html.matchAll(/data-menu-feature="([^"]+)"/g)].map(match => match[1]).sort(), STUDIO_MENU_ENTRIES.map(entry => entry.id).sort());
  assert.equal(entries.some(item => item.attributes.includes('disabled')), false, 'Locked features remain inspectable');
  assert.equal(entries.some(item => /^(Developer API|Release desk)/.test(item.text)), false, 'Developer API and the release desk are parts of Offers');
  const offers = entries.filter(item => item.text.startsWith('Offers'));
  assert.equal(offers.length, 1);
  assert.doesNotMatch(offers[0].text, /Locked/, 'Basic Chat is always available from Offers');
  const racks = entries.find(item => item.text.startsWith('Racks & facilities'))!;
  assert.match(racks.text, /Locked/);
  assert.match(racks.text, /Make your first sale/);
  for (const label of ['Accreditation', 'Deployment variants', 'Discoveries']) assert.ok(entries.some(item => item.text.startsWith(label)), label);
  assert.equal(entries.some(item => /^(Research programs|Research applications|Sandboxes)/.test(item.text)), false, 'Moved places are not separate rows');
  assert.equal(entries.filter(item => item.text.startsWith('Develop a model')).length, 1);
  assert.equal(entries.filter(item => item.text.startsWith('Capacity')).length, 1);
  assert.doesNotMatch(html, /Menus and tasks|value="task"|data-menu-kind/);
  const shortcuts = buttons(html).filter(item => item.attributes.includes('class="studio-menu-shortcut"'));
  for (const label of ['Architecture program', 'Prove a technology', 'Systems experiment', 'Fab qualification test', 'Create a variant']) assert.ok(shortcuts.some(item => item.text.startsWith(label)), label);
  for (const label of ['Forecast', 'Costs']) {
    const shortcut = shortcuts.find(item => item.text.startsWith(label))!;
    assert.match(shortcut.text, /Locked/);
    assert.match(shortcut.text, /Research Enterprise operations/);
  }
  assert.equal(shortcuts.some(item => item.attributes.includes('disabled')), false, 'Locked shortcuts remain inspectable');
  assert.match(html, /class="studio-menu-lock"/);
  const groups = [...html.matchAll(/<details\b([^>]*)>/g)];
  assert.equal(groups.length, STUDIO_MENU_GROUPS.length);
  assert.ok(groups.every(group => !group[1].includes('open=""')));
  assert.equal([...html.matchAll(/<summary>/g)].length, STUDIO_MENU_GROUPS.length);
  assert.equal(shortcuts.length, STUDIO_MENU_ENTRIES.reduce((count, entry) => count + entry.actions.length, 0));
  assert.doesNotMatch(html, /role="dialog"|aria-modal/);
});

test('the current workspace alone starts expanded, including the separate Save utility', () => {
  for (const currentWorkspace of STUDIO_MENU_GROUPS.map(group => group.id)) {
    const html = renderToStaticMarkup(<StudioMenuDirectory {...browseProps} currentWorkspace={currentWorkspace} sections={locked} onNavigate={noAction} />);
    const openGroups = [...html.matchAll(/<details\b([^>]*)>/g)].filter(group => group[1].includes('open=""'));
    assert.equal(openGroups.length, 1);
    assert.ok(openGroups[0][1].includes(`data-menu-workspace="${currentWorkspace}"`));
  }
});

test('pending operations disable directory navigation while leaving search and return available', () => {
  const html = renderToStaticMarkup(<StudioMenuDirectory {...browseProps} sections={locked} disabled onNavigate={noAction} onClose={noAction} />);
  const entries = buttons(html).filter(item => /class="studio-menu-(?:item|shortcut)"/.test(item.attributes));
  assert.ok(entries.every(item => item.attributes.includes('disabled=""')));
  const close = buttons(html).find(item => item.text === 'Back to work');
  assert.ok(close);
  assert.doesNotMatch(close.attributes, /disabled/);
  assert.doesNotMatch(html.match(/<input[^>]+>/)?.[0] ?? '', /disabled/);
});

test('Discoveries owns the architecture program and trials, and locked deployment variants stay inspectable in Models', () => {
  const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="research" panel="research-programs" projectTab="work" activeTask="architecture-research"
    sections={locked} disabled={false} onNavigate={noAction} />);
  const entries = buttons(html);
  assert.equal(getStudioWorkspaceSections('projects').filter(item => item.id === 'model-corpus-compare').length, 1);
  assert.equal(getStudioDestinationForPanel('model-corpus-compare'), 'projects');
  assert.deepEqual(entries.filter(item => item.attributes.includes('aria-selected="true"')).map(item => item.text), ['Discoveries']);
  assert.doesNotMatch(html, /studio-section-subrow/, 'Discoveries is one screen with no sub-row');
  for (const panel of ['research-programs', 'applied-research', 'sandboxes-trials'] as const) assert.equal(getStudioDestinationForPanel(panel), 'research', panel);
  const models = renderToStaticMarkup(<StudioWorkspaceHeader screen="projects" panel="models" projectTab="work" sections={locked} disabled={false} onNavigate={noAction} />);
  assert.doesNotMatch(models, /studio-section-subrow/, 'Models is one screen with no sub-row');
  const memberRow = renderToStaticMarkup(<StudioWorkspaceHeader screen="projects" panel="models" projectTab="work" sections={locked} sectionScreens={{}} disabled={false} onNavigate={noAction} />);
  const variants = buttons(memberRow).find(item => item.attributes.includes('data-section-member="deployment-variants"'))!;
  assert.doesNotMatch(variants.attributes, /disabled/);
  assert.match(variants.attributes, /data-locked="true"/);
  const selected = renderToStaticMarkup(<StudioWorkspaceHeader screen="projects" panel="deployment-variants" projectTab="work"
    sections={locked} disabled={false} onNavigate={noAction} />);
  assert.doesNotMatch(text(selected), /Research a smaller deployment format/, 'the Models screen states this lock in place, not the header');
  assert.match(getStudioPanelLock('deployment-variants', locked) ?? '', /Research a smaller deployment format/);
});

type Element = ReactElement<Record<string, unknown>>;
function elements(node: ReactNode): Element[] {
  return React.Children.toArray(node).flatMap(child => React.isValidElement<Record<string, unknown>>(child)
    ? [child, ...elements(child.props.children as ReactNode)] : []);
}

// Run the production component's input callbacks and render the resulting tree.
// Browser focus and native disclosure interaction remain part of the live UI check.
function directoryHarness(options: Partial<Pick<StudioMenuDirectoryProps, 'currentWorkspace' | 'disabled' | 'query' | 'workspace' | 'recentIds'>> = {}) {
  const source = new URL('../src/ui/studio-menu-directory.tsx', import.meta.url);
  const requireSource = createRequire(source);
  const compiled = ts.transpileModule(readFileSync(source, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const state: unknown[] = [];
  let cursor = 0;
  const hookReact = { ...React, useId: () => 'menu-test', useEffect: () => {}, useRef: () => ({ current: null }),
    useMemo: (factory: () => unknown) => factory(),
    useState: (initial: unknown) => {
      const slot = cursor++;
      if (!(slot in state)) state[slot] = typeof initial === 'function' ? initial() : initial;
      return [state[slot], (next: unknown) => { state[slot] = typeof next === 'function' ? next(state[slot]) : next; }];
    },
  };
  const module = { exports: {} as { StudioMenuDirectory: typeof StudioMenuDirectory } };
  new Function('require', 'module', 'exports', compiled)(
    (name: string) => name === 'react' ? hookReact : requireSource(name), module, module.exports,
  );
  const navigations: { target: StudioMenuTarget; id: string }[] = [];
  let query = options.query ?? '', workspace = options.workspace ?? 'all', dismissals = 0;
  const render = () => {
    cursor = 0;
    return module.exports.StudioMenuDirectory({ currentWorkspace: 'operations', ...options, query, workspace, sections: locked,
      onQueryChange: value => { query = value; }, onWorkspaceChange: value => { workspace = value; },
      onNavigate: (target, id) => navigations.push({ target, id }), onClose: () => { dismissals++; } });
  };
  const change = (tag: 'input' | 'select', value: string) => {
    const control = elements(render()).find(element => element.type === tag)!;
    (control.props.onChange as (event: { target: { value: string } }) => void)({ target: { value } });
  };
  const key = (keyName: string, isComposing = false) => {
    const directory = render(), input = elements(directory).find(element => element.type === 'input')!;
    const event = { key: keyName, nativeEvent: { isComposing }, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    (input.props.onKeyDown as (event: unknown) => void)(event);
    (directory.props.onKeyDown as (event: unknown) => void)(event);
    return event.defaultPrevented;
  };
  return { render, change, key, navigations, controls: () => ({ query, workspace, dismissals }) };
}

test('ranked results flatten features and exact locked actions, then clear restores compact browsing', () => {
  const directory = directoryHarness();
  directory.change('input', 'compute costs');
  let tree = directory.render(), html = renderToStaticMarkup(tree);
  assert.doesNotMatch(html, /<details\b/);
  const flattened = elements(tree).filter(element => element.props.role === 'option');
  assert.equal(flattened[0].props['data-menu-result'], 'panel:compute-costs');
  assert.equal(flattened[0].props['aria-selected'], true);
  assert.match(text(html), /Operations/);
  assert.ok(text(html).includes(getStudioPanelLock('compute-costs', locked)!));
  const costs = flattened[0];
  (costs.props.onClick as () => void)();
  assert.deepEqual(directory.navigations, [{ target: { kind: 'panel', panel: 'compute-costs' }, id: 'panel:compute-costs' }]);
  const clear = elements(tree).find(element => element.props['aria-label'] === 'Clear menu search')!;
  (clear.props.onClick as () => void)();
  tree = directory.render(); html = renderToStaticMarkup(tree);
  assert.equal([...html.matchAll(/<details\b/g)].length, STUDIO_MENU_GROUPS.length);
  assert.equal(elements(tree).filter(element => element.props['data-menu-feature']).length, STUDIO_MENU_ENTRIES.length);
  assert.match(html, /<details[^>]*open=""[^>]*data-menu-workspace="operations"/);
  assert.equal(directory.navigations.length, 1, 'Searching and clearing never navigate or queue anything.');
});

test('workspace filtering exposes its whole group and empty-result recovery restores every destination', () => {
  const directory = directoryHarness({ currentWorkspace: 'projects' });
  directory.change('select', 'research');
  let tree = directory.render(), html = renderToStaticMarkup(tree);
  assert.match(html, /<details[^>]*open=""[^>]*data-menu-workspace="research"/);
  assert.deepEqual(elements(tree).filter(element => element.props['data-menu-feature']).map(element => element.props['data-menu-feature']).sort(),
    STUDIO_MENU_ENTRIES.filter(entry => entry.workspace === 'research').map(entry => entry.id).sort());
  assert.match(html, /data-menu-category="discoveries"[^>]*><h3[^>]*>Discoveries<\/h3>/);
  assert.match(html, /data-menu-category="data-generation"[^>]*><h3[^>]*>Data generation<\/h3>/);
  assert.match(html, /data-menu-category="partnerships"[^>]*><h3[^>]*>Partnerships<\/h3>/);
  const architecture = elements(tree).find(element => element.props['data-menu-action'] === 'task:architecture-research')!;
  (architecture.props.onClick as () => void)();
  assert.deepEqual(directory.navigations, [{ target: { kind: 'task', task: 'architecture-research' }, id: 'task:architecture-research' }]);
  directory.change('input', 'no-such-feature-39751');
  tree = directory.render(); html = renderToStaticMarkup(tree);
  assert.match(text(html), /No matching menu item/);
  const reset = elements(tree).find(element => element.type === 'button' && element.props.children === 'Browse all workspaces')!;
  (reset.props.onClick as () => void)();
  tree = directory.render(); html = renderToStaticMarkup(tree);
  assert.equal(elements(tree).filter(element => element.props['data-menu-feature']).length, STUDIO_MENU_ENTRIES.length);
  assert.equal([...html.matchAll(/<details\b/g)].length, STUDIO_MENU_GROUPS.length);
  assert.match(html, /<details[^>]*open=""[^>]*data-menu-workspace="projects"/);
});

test('arrows select ranked rows, Enter opens the exact result, and Escape keeps query and workspace', () => {
  const directory = directoryHarness({ query: 'research', workspace: 'research' });
  const active = () => {
    const tree = elements(directory.render());
    const selected = tree.find(element => element.props['aria-selected'] === true)!;
    assert.equal(tree.find(element => element.type === 'input')?.props['aria-activedescendant'], selected.props.id);
    return selected.props['data-menu-result'];
  };
  const first = active();
  assert.equal(directory.key('ArrowDown'), true);
  assert.notEqual(active(), first);
  assert.equal(directory.key('ArrowUp'), true);
  assert.equal(active(), first);
  assert.equal(directory.key('Escape', true), false, 'Composition keeps control of Escape.');
  assert.equal(directory.key('Escape'), true);
  assert.deepEqual(directory.controls(), { query: 'research', workspace: 'research', dismissals: 1 });
  assert.deepEqual(directory.navigations, []);

  directory.change('select', 'all');
  for (const [query, id, target] of [
    ['Results', 'utility:results', { kind: 'utility', utility: 'results' }],
    ['Queued changes', 'utility:queued-changes', { kind: 'utility', utility: 'queued-changes' }],
    ['hardware upkeep', 'panel:reliability', { kind: 'panel', panel: 'reliability' }],
    ['buy data', 'data-catalog', { kind: 'data-catalog' }],
    ['Data catalog', 'data-catalog', { kind: 'data-catalog' }],
  ] as const) {
    directory.change('input', query);
    assert.equal(active(), id);
    assert.equal(directory.key('Enter', true), false, 'Composition keeps control of Enter.');
    assert.equal(directory.key('Enter'), true);
    assert.deepEqual(directory.navigations.at(-1), { target, id });
    assert.equal(directory.controls().query, query, 'Only the shell clears search after successful navigation.');
  }
  assert.equal(directory.navigations.length, 5);
});

test('browse recents open exact known destinations in their supplied order and ignore stale IDs', () => {
  const directory = directoryHarness({ recentIds: ['panel:models', 'retired-destination', 'panel:reliability'] });
  let tree = directory.render();
  const recent = elements(tree).filter(element => element.props['data-menu-recent']);
  assert.deepEqual(recent.map(element => element.props['data-menu-recent']), ['panel:models', 'panel:reliability']);
  (recent[0].props.onClick as () => void)();
  assert.deepEqual(directory.navigations, [{ target: { kind: 'panel', panel: 'models' }, id: 'panel:models' }]);
  directory.change('input', 'hardware upkeep');
  tree = directory.render();
  assert.equal(elements(tree).some(element => element.props['data-menu-recent']), false);
});

test('pending navigation permissions keep results inspectable and prevent exact activation', () => {
  const directory = directoryHarness({ query: 'Results', disabled: true });
  const option = elements(directory.render()).find(element => element.props['data-menu-result'] === 'utility:results')!;
  assert.equal(option.props['aria-disabled'], true);
  (option.props.onClick as () => void)();
  assert.equal(directory.key('Enter'), false);
  assert.equal(directory.key('Escape'), true);
  assert.deepEqual(directory.controls(), { query: 'Results', workspace: 'all', dismissals: 1 });
  assert.deepEqual(directory.navigations, []);
});

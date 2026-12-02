import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getSystemWorkspaceListTarget, getSystemWorkspaceTabTarget, SystemWorkspace } from './system-workspace';
import type { SystemWorkspaceProps } from './system-workspace';

type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}

function props(overrides: Partial<SystemWorkspaceProps> = {}): SystemWorkspaceProps {
  return {
    id: 'fleet', label: 'Fleet', listLabel: 'Model versions', selectedId: 'support',
    onSelect: () => assert.fail('Rendering must not select'),
    status: { label: 'Fleet status', items: [
      { id: 'slots', label: 'Jobs filled', value: '2 / 3' },
      { id: 'compute', label: 'Serving compute', value: '4 CU', tone: 'warning', bottleneck: true },
    ] },
    groups: [
      { id: 'working', label: 'Working', items: [
        { id: 'support', title: 'Support model', code: 'S1', meta: 'Customer support · $1,200 / week', badge: { label: 'Working', tone: 'good' } },
        { id: 'curator', title: 'Data curator', meta: 'Data · paused', badge: { label: 'Paused', tone: 'warning' } },
      ] },
      { id: 'locked', label: 'Not yet available', items: [
        { id: 'monitor', title: 'Service monitor', badge: { label: 'Locked' }, lockedReason: 'Research Service monitoring first.' },
      ] },
      { id: 'empty-group', label: 'Retired', items: [] },
    ],
    detail: {
      title: 'Support model', eyebrow: 'S1 · Customer support', badge: { label: 'Working', tone: 'good' }, tabsLabel: 'Model details', activeTab: 'economics',
      onTabChange: () => assert.fail('Rendering must not change tabs'),
      tabs: [
        { id: 'overview', label: 'Overview', content: <p>Answers customer questions.</p> },
        { id: 'slot', label: 'Model slot', content: <p>Slot settings</p>, hidden: true },
        { id: 'economics', label: 'Economics', content: <p>Earns $1,200 a week.</p> },
        { id: 'history', label: 'History', content: <p>Assigned in Week 3.</p>, panelLabel: 'Assignment history' },
      ],
      action: <button type="button">Replace model</button>,
    },
    ...overrides,
  };
}

test('renders the status strip, labelled groups, the selected item and locked items with their reason', () => {
  const html = renderToStaticMarkup(<SystemWorkspace {...props()} />);
  assert.match(html, /^<section class="system-workspace" aria-label="Fleet" data-system-workspace="">/);
  assert.match(html, /role="group" aria-label="Fleet status"/);
  assert.match(html, /data-bottleneck="true"><dt>Serving compute<span class="system-workspace-bottleneck"> · Bottleneck<\/span><\/dt><dd>4 CU<\/dd>/);
  assert.match(html, /role="group" aria-label="Model versions" data-workspace-part="list"/);
  assert.match(html, /role="group" aria-labelledby="fleet-group-working"[^>]*><h4 id="fleet-group-working" class="system-workspace-group-label">Working<\/h4>/);
  assert.doesNotMatch(html, /Retired/, 'An empty group is left out');
  const support = html.match(/<article class="system-workspace-item is-selected"[^>]*><button[^>]*>/)?.[0];
  assert.ok(support);
  assert.match(support, /id="fleet-item-support"/);
  assert.match(support, /aria-pressed="true" aria-controls="fleet-detail"/);
  assert.match(html, /<button[^>]*id="fleet-item-curator"[^>]*aria-pressed="false"/);
  assert.match(html, /<span class="system-workspace-item-code">S1<\/span>/);
  assert.match(html, /<span class="system-workspace-badge tone-good">Working<\/span>/);
  const locked = html.match(/<button[^>]*id="fleet-item-monitor"[^>]*>[\s\S]*?<\/button>/)?.[0];
  assert.ok(locked, 'Locked items stay in the list');
  assert.match(locked, /aria-describedby="fleet-item-monitor-locked"/);
  assert.match(locked, /<small id="fleet-item-monitor-locked" class="system-workspace-locked-reason">Research Service monitoring first\.<\/small>/);
});

test('detail tabs follow the tabs pattern, leave hidden tabs out and keep the action outside the panels', () => {
  const html = renderToStaticMarkup(<SystemWorkspace {...props()} />);
  assert.match(html, /<aside class="system-workspace-detail" id="fleet-detail" tabindex="-1" aria-labelledby="fleet-title"/);
  assert.match(html, /<h3 id="fleet-title">Support model<\/h3>/);
  assert.match(html, /role="tablist" aria-label="Model details"/);
  const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)<\/button>/g)];
  assert.deepEqual(tabs.map(tab => tab[1]), ['Overview', 'Economics', 'History']);
  const economics = tabs.find(tab => tab[1] === 'Economics')![0];
  assert.match(economics, /id="fleet-economics-tab" aria-selected="true" aria-controls="fleet-economics" tabindex="0"/);
  for (const tab of tabs.filter(tab => tab[1] !== 'Economics')) assert.match(tab[0], /aria-selected="false"[^>]*tabindex="-1"/);
  const panels = [...html.matchAll(/<section id="fleet-([a-z]+)"[^>]*role="tabpanel"[^>]*>/g)];
  assert.deepEqual(panels.map(panel => panel[1]), ['overview', 'economics', 'history']);
  assert.deepEqual(panels.filter(panel => !panel[0].includes('hidden')).map(panel => panel[1]), ['economics']);
  assert.match(panels[1][0], /aria-labelledby="fleet-economics-tab"/);
  assert.match(panels[2][0], /aria-label="Assignment history"/);
  assert.doesNotMatch(html, /Slot settings/);
  const action = html.split('data-workspace-part="action"')[1];
  assert.match(action, /^><button type="button">Replace model<\/button><\/div>/);
  assert.match(html, /class="system-workspace-back" data-workspace-part="back">[\s\S]*?Back to list<\/button>/);
});

test('an unknown active tab falls back to the first visible one', () => {
  const base = props();
  const html = renderToStaticMarkup(<SystemWorkspace {...base} detail={{ ...base.detail!, activeTab: 'slot' }} />);
  assert.match(html, /id="fleet-overview-tab" aria-selected="true"/);
});

test('selection and tab changes report the chosen ids', () => {
  const selected: string[] = [], tabs: string[] = [];
  const base = props();
  const tree = SystemWorkspace({ ...base, focusDetailOnSelect: false, onSelect: id => selected.push(id), detail: { ...base.detail!, onTabChange: id => tabs.push(id) } });
  const all = elements(tree);
  const item = all.find(element => element.props.id === 'fleet-item-monitor')!;
  (item.props.onClick as () => void)();
  const tab = all.find(element => element.props.id === 'fleet-history-tab')!;
  (tab.props.onClick as () => void)();
  assert.deepEqual(selected, ['monitor']);
  assert.deepEqual(tabs, ['history']);
});

test('keyboard targets follow the tabs pattern and a non-wrapping list', () => {
  const ids = ['overview', 'economics', 'history'];
  assert.equal(getSystemWorkspaceTabTarget(ids, 'overview', 'ArrowRight'), 'economics');
  assert.equal(getSystemWorkspaceTabTarget(ids, 'history', 'ArrowRight'), 'overview');
  assert.equal(getSystemWorkspaceTabTarget(ids, 'overview', 'ArrowLeft'), 'history');
  assert.equal(getSystemWorkspaceTabTarget(ids, 'economics', 'Home'), 'overview');
  assert.equal(getSystemWorkspaceTabTarget(ids, 'economics', 'End'), 'history');
  assert.equal(getSystemWorkspaceTabTarget(ids, 'economics', 'Enter'), null);
  assert.equal(getSystemWorkspaceListTarget(4, 0, 'ArrowDown'), 1);
  assert.equal(getSystemWorkspaceListTarget(4, 3, 'ArrowDown'), 3);
  assert.equal(getSystemWorkspaceListTarget(4, 0, 'ArrowUp'), 0);
  assert.equal(getSystemWorkspaceListTarget(4, 2, 'Home'), 0);
  assert.equal(getSystemWorkspaceListTarget(4, 1, 'End'), 3);
  assert.equal(getSystemWorkspaceListTarget(4, 1, 'a'), null);
  assert.equal(getSystemWorkspaceListTarget(0, 0, 'ArrowDown'), null);
});

test('an empty list shows the empty state, and no selection shows the placeholder', () => {
  const html = renderToStaticMarkup(<SystemWorkspace {...props({
    status: null, selectedId: null, detail: null, groups: [{ id: 'all', items: [] }],
    empty: <p className="fleet-empty">No models yet. Train one to fill a job.</p>, placeholder: <p>Choose a model to see its jobs.</p>,
  })} />);
  assert.doesNotMatch(html, /data-workspace-part="status"/);
  assert.match(html, /data-workspace-part="list"><p class="fleet-empty">No models yet\. Train one to fill a job\.<\/p><\/div>/);
  assert.match(html, /<aside[^>]*aria-label="Model versions"[^>]*>/);
  assert.match(html, /data-workspace-part="placeholder"><p>Choose a model to see its jobs\.<\/p>/);
  assert.doesNotMatch(html, /role="tablist"|data-workspace-part="action"/);
});

test('screens can keep their own class names, an alternate view and pager, and leave out the back control', () => {
  const html = renderToStaticMarkup(<SystemWorkspace {...props({
    view: 'map', attributes: { 'data-scope': 'all' }, listReturnLabel: null,
    classNames: { root: 'research-tree', list: 'research-decision-list', item: 'research-tree-list-card' },
    groups: [{ id: 'all', items: [{ id: 'R1', title: 'Evaluation suite', className: 'status-available' }] }], selectedId: 'R1',
    alternateView: <div className="research-tree-map-view">Map</div>, listFooter: <nav aria-label="Pages">1–1 of 1</nav>,
  })} />);
  assert.match(html, /^<section class="research-tree" aria-label="Fleet" data-view="map" data-system-workspace="" data-scope="all">/);
  assert.match(html, /data-workspace-part="explorer"><div class="research-tree-map-view">Map<\/div><div class="system-workspace-list-view"/);
  assert.match(html, /<div class="research-decision-list" role="group" aria-label="Model versions" data-workspace-part="list"><article class="research-tree-list-card status-available is-selected"/);
  assert.match(html, /<\/div><nav aria-label="Pages">1–1 of 1<\/nav><\/div><\/div><aside/);
  assert.doesNotMatch(html, /data-workspace-part="back"/);
});

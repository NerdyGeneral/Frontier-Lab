import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Children, isValidElement } from 'react';
import type { ReactNode, ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { createInitialState, canonicalStateHash, getGameView, deserializeState } from '../src/core/index';
import { STUDIO_DESTINATIONS, getStudioDestinationForPanel } from '../src/core/studio-navigation';
import type { StudioScreen } from '../src/core/studio-navigation';
import { STUDIO_TASKS } from '../src/core/studio-tasks';
import type { StudioPanelId } from '../src/core/studio-tasks';
import { getGameSectionVisibility } from '../src/ui/guide-links';
import type { GameSectionVisibility } from '../src/ui/guide-links';
import { StudioNavigation, StudioWorkspaceHeader, StudioLockedWorkbench, getStudioWorkspaceSections, getStudioPanelLock } from '../src/ui/studio-navigation';
import { StudioShell } from '../src/ui/studio-shell';

const noAction = () => assert.fail('Rendering navigation must not invoke an action');
const textOnly = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&');
const buttons = (html: string) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(match => ({ attributes: match[1], text: textOnly(match[2]) }));
const breadcrumb = (html: string) => [...(html.match(/<nav aria-label="Workspace location">([\s\S]*?)<\/nav>/)?.[1] ?? '')
  .matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(match => textOnly(match[1]));
type AnyElement = ReactElement<Record<string, unknown>>;
function elementTree(node: ReactNode): AnyElement[] {
  return Children.toArray(node).flatMap(child => isValidElement<Record<string, unknown>>(child)
    ? [child, ...elementTree(child.props.children as ReactNode)] : []);
}
const advanced = () => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/wave16-snapshot.json', import.meta.url), 'utf8'));
  if (!loaded.ok) throw new Error(loaded.error);
  return loaded.state;
};

test('W30D-NU01: all seven named destinations stay directly visible while utilities remain separate', () => {
  const html = renderToStaticMarkup(<StudioNavigation screen="studio" disabled={false} projectCount={3} onSelect={noAction} />);
  const items = buttons(html);
  assert.deepEqual(items.map(item => item.text.replace(/3$/, '')), STUDIO_DESTINATIONS.map(item => item.label));
  assert.equal(items.length, 7);
  assert.doesNotMatch(html, /studio-nav-secondary|studio-nav-more|More destinations|aria-haspopup="menu"/);
  assert.equal(items.filter(item => item.attributes.includes('aria-current="page"')).length, 1);
  assert.doesNotMatch(textOnly(html), /Save|Settings|Release Desk|Campus/);
});

test('W30D-NU02: legacy screens highlight their canonical destination and pending import disables navigation', () => {
  const cases: [StudioScreen, string][] = [['release', 'Products'], ['market', 'Products'], ['campus', 'Operations'], ['finance', 'Company']];
  for (const [screen, current] of cases) {
    const html = renderToStaticMarkup(<StudioNavigation screen={screen} disabled projectCount={0} onSelect={noAction} />);
    const items = buttons(html);
    assert.equal(items.every(item => item.attributes.includes('disabled=""')), true);
    assert.match(items.find(item => item.text === current)!.attributes, /aria-current="page"/);
  }
  const save = renderToStaticMarkup(<StudioNavigation screen="save" disabled={false} projectCount={0} onSelect={noAction} />);
  assert.doesNotMatch(save, /aria-current="page"/);
});

test('W30D-NU03: workspace sections group related management owners under one canonical destination', () => {
  const all = STUDIO_DESTINATIONS.flatMap(destination => getStudioWorkspaceSections(destination.id).map(section => ({ destination: destination.id, section })));
  for (const { destination, section } of all) {
    assert.ok(section.label.trim());
    if (section.id !== 'work') assert.equal(getStudioDestinationForPanel(section.id), destination);
  }
  const ids = all.map(item => item.section.id);
  assert.equal(new Set(ids).size, ids.length, 'A workbench has one canonical section');
  const groupedOwners: Record<string, string> = { planner: 'capacity', 'development-plans': 'work', compute: 'capacity', 'compute-costs': 'capacity', 'capacity-forecast': 'capacity' };
  for (const task of Object.values(STUDIO_TASKS)) {
    assert.ok(new Set<string>(ids).has(groupedOwners[task.owner] ?? task.owner), task.owner);
  }
  assert.deepEqual(getStudioWorkspaceSections('save'), []);
  assert.deepEqual(getStudioWorkspaceSections('projects').map(section => section.label), [
    'Work queue', 'Datasets', 'Develop a model', 'Models & evaluations', 'Compare models & data', 'Fleet', 'Sandboxes & trials', 'Challenges',
  ]);
  assert.ok(getStudioWorkspaceSections('operations').some(section => section.id === 'capacity'));
  assert.equal(getStudioWorkspaceSections('company').some(section => section.id === 'compute-costs' || section.id === 'capacity-forecast'), false);
  assert.ok(getStudioWorkspaceSections('company').some(section => section.id === 'campaign' && section.label === 'Chapters & ambitions'));
  assert.ok(getStudioWorkspaceSections('company').some(section => section.id === 'public-trust' && section.label === 'Public trust'));
});

test('Capacity keeps allocation, forecast, costs and cloud sales within Operations with visible locked report links', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const labels = { capacity: 'Plan resources', compute: 'Allocation & rental', 'capacity-forecast': 'Forecast', 'compute-costs': 'Costs' } as const;
  for (const panel of ['capacity', 'compute', 'capacity-forecast', 'compute-costs'] as const) {
    const header = renderToStaticMarkup(<StudioWorkspaceHeader screen="operations" panel={panel} projectTab="work" sections={sections} disabled={false} onNavigate={noAction} />);
    assert.deepEqual(buttons(header).filter(item => item.attributes.includes('aria-selected="true"')).map(item => item.text), ['Capacity']);
    assert.deepEqual(breadcrumb(header), ['Operations', 'Capacity', labels[panel]]);
    const views = buttons(header).filter(item => item.attributes.includes('data-section-member'));
    assert.deepEqual(views.map(item => item.text.replace(/ — locked$/, '')), ['Plan resources', 'Allocation & rental', 'Forecast', 'Costs', 'Cloud capacity sales']);
    assert.deepEqual(views.filter(item => item.attributes.includes('aria-current="page"')).map(item => item.text.replace(/ — locked$/, '')), [labels[panel]]);
    for (const label of ['Forecast', 'Costs']) {
      const report = views.find(item => item.text.startsWith(label))!;
      assert.match(report.attributes, /aria-description="Research Enterprise operations/);
      assert.doesNotMatch(report.attributes, /disabled/);
    }
  }
});

test('Programs stays visible before unlocks and owns both programs and architecture research navigation', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const cases = [
    { panel: null, activeTask: undefined, selected: 'All discoveries' },
    { panel: 'research-programs', activeTask: undefined, selected: 'Research programs' },
    { panel: 'research-programs', activeTask: 'research-program', selected: 'Research programs' },
    { panel: 'research', activeTask: 'architecture-research', selected: 'Research programs' },
  ] as const;
  for (const { panel, activeTask, selected } of cases) {
    const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="research" panel={panel} projectTab="work" activeTask={activeTask} sections={sections} disabled={false} onNavigate={noAction} />);
    const tabs = buttons(html).filter(item => item.attributes.includes('role="tab"'));
    assert.deepEqual(tabs.map(item => item.text), ['Discoveries', 'Data generation', 'Partnerships']);
    assert.deepEqual(tabs.filter(item => item.attributes.includes('aria-selected="true"')).map(item => item.text), ['Discoveries']);
    assert.ok(tabs.every(item => !item.attributes.includes('aria-haspopup') && !item.attributes.includes('disabled=""')));
    assert.deepEqual(breadcrumb(html), ['Research', 'Discoveries', selected]);
  }
});

test('the Discoveries tree remains available before the research catalog opens', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  assert.ok(getStudioPanelLock('research', sections));
  const destinations: unknown[] = [];
  const tree = elementTree(StudioWorkspaceHeader({ screen: 'research', panel: 'research-programs', projectTab: 'work', sections, disabled: false,
    onNavigate: destination => destinations.push(destination) }));
  const discoveries = tree.find(element => element.props['data-section-member'] === 'board')!;
  assert.equal(discoveries.props['data-locked'], undefined);
  assert.equal(discoveries.props['data-prefetch-panel'], 'research-tree');
  (discoveries.props.onClick as () => void)();
  const tab = tree.find(element => element.props['data-section'] === 'discoveries')!;
  assert.equal(tab.props['data-locked'], undefined);
  (tab.props.onClick as () => void)();
  assert.deepEqual(destinations, [{ kind: 'screen', screen: 'research' }, { kind: 'screen', screen: 'research' }]);
});

test('the Develop tab opens the same development workbench as other menus, with no separate designer shortcut', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const destinations: unknown[] = [];
  const tree = elementTree(StudioWorkspaceHeader({ screen: 'projects', panel: 'models', projectTab: 'work', sections, disabled: false,
    onNavigate: destination => destinations.push(destination) }));
  (tree.find(element => element.props['data-section'] === 'develop')!.props.onClick as () => void)();
  assert.deepEqual(destinations, [{ kind: 'panel', panel: 'lab-projects' }]);
  assert.equal(tree.some(element => element.props.className === 'studio-workspace-designer'), false);
});

test('the Release desk is a member of Offers with its own breadcrumb', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="products" panel="release-desk" projectTab="work"
    sections={sections} disabled={false} onNavigate={noAction} favoriteControl={<button type="button">Pin current page</button>} />);
  assert.deepEqual(breadcrumb(html), ['Products', 'Offers', 'Release desk']);
  const items = buttons(html);
  assert.deepEqual(items.filter(item => item.attributes.includes('role="tab"')).map(item => item.text), ['Offers', 'Customers & contracts', 'Market']);
  assert.equal(items[0].text, 'Pin current page');
  const release = items.find(item => item.attributes.includes('data-section-member="release-desk"'))!;
  assert.match(release.attributes, /aria-current="page"/);
  assert.match(release.attributes, /data-prefetch-panel="release-desk"/);
  assert.doesNotMatch(html, /aria-haspopup/);
});

test('Queued changes keeps the Work queue section current', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="projects" panel={null} projectTab="work" queueView="queued"
    sections={sections} disabled={false} onNavigate={noAction} />);
  assert.deepEqual(breadcrumb(html), ['Projects', 'Work queue']);
  assert.deepEqual(buttons(html).filter(item => item.attributes.includes('aria-selected="true"')).map(item => item.text), ['Work queue']);
});

test('strategy workbenches expose the chapter and market briefing from the opening, with stable visible panel hosts', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  for (const panel of ['campaign', 'market', 'development-plans', 'model-challenges'] as const) assert.equal(getStudioPanelLock(panel, sections), null, panel);
  assert.equal(sections.market, true); assert.equal(sections.campaign, true);
  const css = readFileSync(new URL('../app/studio.css', import.meta.url), 'utf8');
  for (const panel of ['development-plans', 'model-challenges']) assert.ok(css.includes(`.studio-mode[data-studio-panel="${panel}"] .studio-content #${panel}`), `${panel} must be visible when selected`);
});

test('W30D-NU04: unavailable workspaces remain labelled and explain the authoritative visibility gate', () => {
  const gates: [StudioPanelId, keyof GameSectionVisibility][] = [
    ['research', 'research'], ['applied-research', 'appliedResearch'], ['developer-api', 'developerApi'],
    ['business-commitments', 'businessCommitments'], ['agents', 'agents'], ['market', 'market'],
    ['infrastructure', 'infrastructure'], ['chips', 'chips'], ['compute-costs', 'capacityForecast'],
    ['capacity-forecast', 'capacityForecast'], ['campaign', 'campaign'],
  ];
  for (const game of [createInitialState(), advanced()]) {
    const before = canonicalStateHash(game);
    const sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
    for (const [panel, gate] of gates) assert.equal(getStudioPanelLock(panel, sections) === null, sections[gate], panel);
    assert.equal(canonicalStateHash(game), before);
  }
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="products" panel="developer-api" projectTab="work" sections={sections} disabled={false} onNavigate={noAction} />);
  const offers = buttons(html).find(item => item.text === 'Offers')!;
  assert.deepEqual(breadcrumb(html), ['Products', 'Offers', 'Developer API']);
  assert.match(offers.attributes, /aria-selected="true"/);
  assert.doesNotMatch(offers.attributes, /disabled/);
  assert.match(textOnly(html), /Make your first sale to unlock the Developer API/);
  const locked = renderToStaticMarkup(<StudioLockedWorkbench title="Developer API" reason={getStudioPanelLock('developer-api', sections)!} onResearch={noAction} onStudio={noAction} />);
  assert.match(textOnly(locked), /first sale/);
  assert.deepEqual(buttons(locked).map(item => item.text), ['Explore research', 'Return to your current goal']);
});

test('W30D-NU05: cold shell exposes Results, Save, settings and status without opening a decision or changing time', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<StudioShell game={game} paused={false} speed={1} canAct isController
    notice="The lab is running." saveMessage="Saved in this browser." forceSaveOpen={false} plannerEpoch={0}
    onToggleRunning={noAction} onStep={noAction} onSpeed={noAction} onPause={noAction} onQueue={noAction}
    onApplyPlan={() => assert.fail('No resource commitment during navigation render')}><p>Retained workbenches</p></StudioShell>);
  assert.match(html, /aria-label="Lab utilities"/);
  assert.match(html, /aria-label="Settings and utilities"/);
  assert.match(html, /aria-label="Open Results, 0 unreviewed"/);
  assert.ok(buttons(html).some(item => item.text === 'Save'));
  assert.match(html, /Company cash/);
  assert.match(html, /The lab is running/);
  assert.match(html, /Saved in this browser/);
  assert.doesNotMatch(html, /role="dialog"/);
  assert.equal(canonicalStateHash(game), before);
});

test('the consultancy sees its signed brief and deadline in Studio before its first sale', () => {
  const game = createInitialState(CONTENT, 'consultancy');
  const html = renderToStaticMarkup(<StudioShell game={game} paused speed={1} canAct isController
    notice="" saveMessage="" forceSaveOpen={false} plannerEpoch={0}
    onToggleRunning={noAction} onStep={noAction} onSpeed={noAction} onPause={noAction} onQueue={noAction}
    onApplyPlan={() => assert.fail('Viewing a client brief must not submit a plan')}><p>Workbenches</p></StudioShell>);
  assert.equal(game.week, 0);
  assert.match(textOnly(html), /Due week 8/);
  assert.match(textOnly(html), /Deliver the chat pilot/);
  assert.ok(buttons(html).some(item => item.text === 'Review delivery'));
  const sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  assert.equal(getStudioPanelLock('customer-briefs', sections), null);
  assert.ok(getStudioWorkspaceSections('products').some(section => section.id === 'customer-briefs'));
});

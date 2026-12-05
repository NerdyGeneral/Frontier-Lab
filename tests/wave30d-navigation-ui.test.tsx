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
import { StudioNavigation, StudioWorkspaceHeader, StudioCapacityNavigation, StudioLockedWorkbench, getStudioWorkspaceSections, getStudioPanelLock } from '../src/ui/studio-navigation';
import { StudioShell } from '../src/ui/studio-shell';
import { StudioContextMenu } from '../src/ui/studio-surfaces';
import type { StudioContextMenuProps } from '../src/ui/studio-surfaces';

const noAction = () => assert.fail('Rendering navigation must not invoke an action');
const textOnly = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&');
const buttons = (html: string) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(match => ({ attributes: match[1], text: textOnly(match[2]) }));
const breadcrumb = (html: string) => [...(html.match(/<nav aria-label="Workspace location">([\s\S]*?)<\/nav>/)?.[1] ?? '')
  .matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(match => textOnly(match[1]));
function workspaceControls(header: ReturnType<typeof StudioWorkspaceHeader>) {
  const controls = Children.toArray(header?.props.children).find((child): child is ReactElement<{ role: string; children: ReactNode }> =>
    isValidElement<{ role: string; children: ReactNode }>(child) && child.props.role === 'group');
  return Children.toArray(controls?.props.children);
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
    if (section.id !== 'work' && section.id !== 'plan') assert.equal(getStudioDestinationForPanel(section.id), destination);
  }
  const ids = all.map(item => item.section.id);
  assert.equal(new Set(ids).size, ids.length, 'A workbench has one canonical section');
  const groupedOwners: Record<string, string> = { planner: 'capacity', 'development-plans': 'work', compute: 'capacity', 'compute-costs': 'capacity', 'capacity-forecast': 'capacity' };
  for (const task of Object.values(STUDIO_TASKS)) {
    assert.ok(new Set<string>(ids).has(groupedOwners[task.owner] ?? task.owner), task.owner);
  }
  assert.deepEqual(getStudioWorkspaceSections('save'), []);
  assert.deepEqual(getStudioWorkspaceSections('projects').map(section => section.label), [
    'Develop a model', 'Datasets', 'Models & evaluations', 'Compare models & data', 'Sandboxes & trials', 'Work queue', 'Fleet',
  ]);
  assert.ok(getStudioWorkspaceSections('operations').some(section => section.id === 'capacity'));
  assert.equal(getStudioWorkspaceSections('company').some(section => section.id === 'compute-costs' || section.id === 'capacity-forecast'), false);
  assert.ok(getStudioWorkspaceSections('company').some(section => section.id === 'campaign' && section.label === 'Chapters & ambitions'));
  assert.ok(getStudioWorkspaceSections('company').some(section => section.id === 'public-trust' && section.label === 'Public trust'));
});

test('Capacity keeps allocation, forecast and costs within Operations with visible locked report links', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  for (const panel of ['capacity', 'compute', 'capacity-forecast', 'compute-costs'] as const) {
    const header = renderToStaticMarkup(<StudioWorkspaceHeader screen="operations" panel={panel} projectTab="work" sections={sections} disabled={false} onNavigate={noAction} />);
    assert.deepEqual(buttons(header).filter(item => item.attributes.includes('data-current="true"')).map(item => item.text), ['Team & capacity']);
    assert.deepEqual(breadcrumb(header).slice(0, 3), ['Operations', 'Team & capacity', 'Capacity']);
    const html = renderToStaticMarkup(<StudioCapacityNavigation panel={panel} sections={sections} disabled={false} onSelect={noAction} />);
    const views = buttons(html);
    assert.deepEqual(views.map(item => item.text.replace(/ — locked$/, '')), ['Plan resources', 'Allocation & rental', 'Forecast', 'Costs']);
    assert.equal(views.filter(item => item.attributes.includes('aria-current="page"')).length, 1);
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
    { panel: null, activeTask: undefined, selected: 'Discoveries' },
    { panel: 'research-programs', activeTask: undefined, selected: 'Research programs' },
    { panel: 'research-programs', activeTask: 'research-program', selected: 'Research programs' },
    { panel: 'research', activeTask: 'architecture-research', selected: 'Research programs' },
  ] as const;
  for (const { panel, activeTask, selected } of cases) {
    const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="research" panel={panel} projectTab="work" activeTask={activeTask} sections={sections} disabled={false} onNavigate={noAction} />);
    const items = buttons(html);
    assert.deepEqual(items.map(item => item.text), ['Discover', 'Apply', 'Collaborate']);
    assert.deepEqual(items.filter(item => item.attributes.includes('data-current="true"')).map(item => item.text), ['Discover']);
    assert.ok(items.every(item => item.attributes.includes('aria-haspopup="menu"') && !item.attributes.includes('disabled=""')));
    assert.deepEqual(breadcrumb(html).slice(0, 3), ['Research', 'Discover', selected]);
  }
});

test('the Discoveries tree remains available before the research catalog opens', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  assert.ok(getStudioPanelLock('research', sections));
  const destinations: unknown[] = [];
  const controls = workspaceControls(StudioWorkspaceHeader({ screen: 'research', panel: null, projectTab: 'work', sections, disabled: false,
    onNavigate: destination => destinations.push(destination) }));
  const discover = controls.find((child): child is ReactElement<StudioContextMenuProps> =>
    isValidElement<StudioContextMenuProps>(child) && child.type === StudioContextMenu && child.props.label === 'Discover');
  const discoveries = discover?.props.items.find(item => item.label === 'Discoveries');
  assert.equal(discoveries?.locked, false);
  assert.equal(discoveries?.prefetchPanel, 'research-tree');
  discoveries?.onSelect();
  assert.deepEqual(destinations, [{ kind: 'screen', screen: 'research' }]);
});

test('Build opens the same development workbench as other menus and keeps a separate direct designer action', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const destinations: unknown[] = [];
  let designerOpens = 0;
  const controls = workspaceControls(StudioWorkspaceHeader({ screen: 'projects', panel: 'models', projectTab: 'work', sections, disabled: false,
    onNavigate: destination => destinations.push(destination), onDevelop: () => { designerOpens++; } }));
  const build = controls.find((child): child is ReactElement<StudioContextMenuProps> =>
    isValidElement<StudioContextMenuProps>(child) && child.type === StudioContextMenu && child.props.label === 'Build');
  build?.props.items.find(item => item.label === 'Develop a model')?.onSelect();
  assert.deepEqual(destinations, [{ kind: 'panel', panel: 'lab-projects' }]);
  assert.equal(designerOpens, 0);
  const designer = controls.find((child): child is ReactElement<{ children: string; onClick: () => void }> =>
    isValidElement<{ children: string; onClick: () => void }>(child) && child.type === 'button' && child.props.children === 'Open model designer');
  designer?.props.onClick();
  assert.equal(designerOpens, 1);
});

test('Release desk is a direct workspace destination with its own breadcrumb', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="products" panel="release-desk" projectTab="work"
    sections={sections} disabled={false} onNavigate={noAction} favoriteControl={<button type="button">Pin current page</button>} />);
  assert.deepEqual(breadcrumb(html), ['Products', 'Release desk']);
  const items = buttons(html);
  assert.deepEqual(items.map(item => item.text), ['Pin current page', 'Services', 'Customers & markets', 'Release desk']);
  const release = items.at(-1)!;
  assert.match(release.attributes, /aria-current="page"/);
  assert.match(release.attributes, /data-prefetch-panel="release-desk"/);
  assert.doesNotMatch(release.attributes, /aria-haspopup/);
});

test('Queued changes keeps the Track group current while using its exact view name', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game, CONTENT));
  const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="projects" panel={null} projectTab="work" queueView="queued"
    sections={sections} disabled={false} onNavigate={noAction} />);
  assert.deepEqual(breadcrumb(html), ['Projects', 'Track', 'Queued changes']);
  assert.deepEqual(buttons(html).filter(item => item.attributes.includes('data-current="true"')).map(item => item.text), ['Track']);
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
  const services = buttons(html).find(item => item.text === 'Services')!;
  assert.deepEqual(breadcrumb(html), ['Products', 'Services', 'Developer API']);
  assert.match(services.attributes, /data-current="true"/);
  assert.doesNotMatch(services.attributes, /disabled/);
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

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Children, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { createInitialState, getGameView } from '../src/core/index';
import { deserializePortableSave } from '../src/persistence/portable-save';
import {
  STUDIO_DESTINATIONS, STUDIO_SECTIONS, getStudioDestinationForPanel, getStudioSection, getStudioSectionForLocation,
  getStudioSectionForPanel, getStudioSectionHash, getStudioSectionHome, getStudioWorkspaceSectionList, resolveStudioHash,
} from '../src/core/studio-navigation';
import type { StudioSectionId } from '../src/core/studio-navigation';
import { STUDIO_PANEL_TITLES } from '../src/core/studio-tasks';
import type { StudioPanelId } from '../src/core/studio-tasks';
import { getStudioMenuResult, rankStudioMenuResults } from '../src/core/studio-menu-catalog';
import { getGameSectionVisibility } from '../src/ui/guide-links';
import { StudioWorkspaceHeader, getStudioSectionLock, getStudioWorkspaceLocation, moveStudioSectionTabFocus } from '../src/ui/studio-navigation';
import { StudioMoreSheet } from '../src/ui/studio-more-nav';
import { STUDIO_SECTION_SCREENS, StudioSectionScreenHost, getStudioSectionScreen } from '../src/ui/studio-section-screens';
import type { StudioSectionScreenProps } from '../src/ui/studio-section-screens';
import { WORLD_UNLOCK_RULE } from '../src/ui/world-unlock';

const noAction = () => assert.fail('Rendering navigation must not invoke an action');
const textOnly = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&');
const buttons = (html: string) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(match => ({ attributes: match[1], text: textOnly(match[2]) }));
const breadcrumb = (html: string) => [...(html.match(/<nav aria-label="Workspace location">([\s\S]*?)<\/nav>/)?.[1] ?? '')
  .matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(match => textOnly(match[1]));
type AnyElement = ReactElement<Record<string, unknown>>;
const elementTree = (node: ReactNode): AnyElement[] => Children.toArray(node).flatMap(child => isValidElement<Record<string, unknown>>(child)
  ? [child, ...elementTree(child.props.children as ReactNode)] : []);
const fresh = () => { const game = createInitialState(); return getGameSectionVisibility(game, getGameView(game, CONTENT)); };
const late = () => {
  const loaded = deserializePortableSave(readFileSync(new URL('./fixtures/expansion15-alpha143-act-iv-fab-queued.json', import.meta.url), 'utf8'));
  if (!loaded.ok) throw new Error(loaded.error);
  return getGameSectionVisibility(loaded.state, getGameView(loaded.state, CONTENT));
};
const workspaces = STUDIO_DESTINATIONS.filter(destination => destination.id !== 'studio');

test('every panel id except Save belongs to exactly one section, in the workspace that shows it', () => {
  const owners = new Map<StudioPanelId, string[]>();
  for (const section of STUDIO_SECTIONS) for (const member of [...section.members, ...section.redirects]) {
    if (member !== 'board') owners.set(member, [...owners.get(member) ?? [], section.id]);
  }
  for (const panel of Object.keys(STUDIO_PANEL_TITLES) as StudioPanelId[]) {
    if (panel === 'save') { assert.equal(owners.has(panel), false); assert.equal(getStudioSectionForPanel(panel), undefined); continue; }
    assert.equal(owners.get(panel)?.length, 1, panel + ' has exactly one section');
    const section = getStudioSectionForPanel(panel)!;
    assert.equal(getStudioDestinationForPanel(panel), section.workspace, panel);
  }
  assert.equal(new Set(STUDIO_SECTIONS.map(section => section.id)).size, STUDIO_SECTIONS.length);
  const expected = {
    projects: ['Work queue', 'Data', 'Develop', 'Models'], products: ['Offers', 'Customers & contracts', 'Market'],
    research: ['Discoveries', 'Data generation', 'Partnerships'], operations: ['Team', 'Capacity', 'Sites & power', 'Silicon'],
    company: ['Finances', 'Goals', 'Reputation'], world: ['Jurisdictions', 'Safety'],
  } as const;
  for (const [workspace, labels] of Object.entries(expected)) {
    assert.deepEqual(getStudioWorkspaceSectionList(workspace as keyof typeof expected).map(section => section.label), labels);
  }
  assert.deepEqual(getStudioWorkspaceSectionList('studio'), []);
  assert.deepEqual(getStudioWorkspaceSectionList('save'), []);
});

test('old hashes land on the expected workspace, section and panel; section hashes open the section home', () => {
  const cases: [string, string, StudioSectionId, StudioPanelId | null][] = [
    ['#models', 'projects', 'models', 'models'], ['#fleet', 'projects', 'models', 'fleet'], ['#fleet/model/m-1', 'projects', 'models', 'fleet'],
    ['#sandboxes-trials', 'research', 'discoveries', 'sandboxes-trials'], ['#sandbox/run-1', 'projects', 'models', 'fleet'],
    ['#sandboxes-trials/sandboxes', 'projects', 'models', 'fleet'], ['#trial/t-1', 'research', 'discoveries', 'sandboxes-trials'],
    ['#research-programs', 'research', 'discoveries', 'research-programs'], ['#applied-research', 'research', 'discoveries', 'applied-research'],
    ['#research-experiment/e-1', 'products', 'customers', 'accreditation'], ['#applied-research/research-assistant', 'operations', 'team', 'people'],
    ['#deployment-variants', 'projects', 'models', 'deployment-variants'],
    ['#model-challenges', 'projects', 'models', 'model-challenges'], ['#model-corpus-compare', 'projects', 'models', 'model-corpus-compare'],
    ['#development-plans', 'projects', 'work-queue', null], ['#lab-projects', 'projects', 'develop', 'lab-projects'], ['#data', 'projects', 'data', 'data'],
    ['#release-desk', 'products', 'offers', 'release-desk'], ['#product/replace/p-1', 'products', 'offers', 'product'],
    ['#rival-intelligence', 'products', 'market', 'market'], ['#contracts-tenders/t-1', 'products', 'customers', 'contracts-tenders'],
    ['#agents', 'products', 'customers', 'agents'], ['#cloud-sales', 'operations', 'capacity', 'cloud-sales'],
    ['#cloud-sales/r-1', 'operations', 'capacity', 'cloud-sales'], ['#capacity', 'operations', 'capacity', 'capacity'], ['#planner', 'operations', 'capacity', 'capacity'],
    ['#compute', 'operations', 'capacity', 'compute'], ['#world-map', 'operations', 'sites-power', 'world-map'],
    ['#world-map/north-america', 'operations', 'sites-power', 'world-map'], ['#reliability/rack/r-1', 'operations', 'sites-power', 'reliability'],
    ['#supply-chain/markets/east-asia/kits', 'operations', 'silicon', 'supply-chain'], ['#chips/fabs', 'operations', 'silicon', 'chips'],
    ['#research', 'research', 'discoveries', null], ['#architecture-research', 'research', 'discoveries', 'research-programs'],
    ['#technology/R1', 'research', 'discoveries', null], ['#synthetic-data', 'research', 'data-generation', 'synthetic-data'],
    ['#consortiums/c-1', 'research', 'partnerships', 'consortiums'], ['#patent/p-1', 'research', 'partnerships', 'patents-licensing'],
    ['#business/loans', 'company', 'finances', 'business'], ['#campaign', 'company', 'goals', 'campaign'], ['#company-log', 'company', 'reputation', 'company-log'],
    ['#public-trust/i-1', 'company', 'reputation', 'public-trust'], ['#world-governments/eu', 'world', 'jurisdictions', 'world-governments'],
    ['#world-crisis', 'world', 'safety', 'world-crisis'], ['#world-containment/threat', 'world', 'safety', 'world-containment'],
  ];
  for (const [hash, workspace, section, panel] of cases) {
    const target = resolveStudioHash(hash);
    assert.ok(target, hash);
    assert.equal(target.screen, workspace, hash);
    assert.equal(target.panel, panel, hash);
    assert.equal(getStudioSectionForLocation(target.screen, target.panel)?.id, section, hash);
  }
  for (const section of STUDIO_SECTIONS) {
    const hash = getStudioSectionHash(getStudioSection(section.id));
    assert.equal(hash, '#' + section.workspace + '/' + section.id);
    assert.equal(Object.hasOwn(STUDIO_PANEL_TITLES, hash.slice(1)), false, 'A section hash never shadows a panel anchor');
    assert.deepEqual(resolveStudioHash(hash), { screen: section.workspace, panel: getStudioSectionHome(getStudioSection(section.id)) }, hash);
    assert.equal(getStudioSectionForLocation(section.workspace, getStudioSectionHome(getStudioSection(section.id)))?.id, section.id, hash);
  }
  assert.deepEqual(resolveStudioHash('#projects/models'), { screen: 'projects', panel: 'models' });
  assert.equal(resolveStudioHash('#world/models'), null, 'A section hash names its own workspace');
  assert.equal(resolveStudioHash('#projects/no-such-section'), null);
});

test('pins, favourites and All menus keep every old destination id and find renamed places by their old names', () => {
  for (const panel of Object.keys(STUDIO_PANEL_TITLES) as StudioPanelId[]) {
    const result = getStudioMenuResult('panel:' + panel);
    if (result) assert.equal(result.workspace, getStudioDestinationForPanel(panel), panel);
  }
  const finds: [string, string, string][] = [
    ['Release desk', 'panel:release-desk', 'Products › Offers'], ['Fleet', 'panel:fleet', 'Projects › Models'],
    ['Sandboxes', 'task:sandbox-run', 'Projects › Models'], ['Research programs', 'task:architecture-research', 'Research › Discoveries'],
    ['Technology trials', 'task:technology-trial', 'Research › Discoveries'], ['AI staff', 'task:hire-staff', 'Operations › Team'], ['Challenges', 'panel:model-challenges', 'Projects › Models'],
    ['World map', 'panel:world-map', 'Operations › Sites & power'], ['Compare', 'panel:model-corpus-compare', 'Projects › Models'],
    ['Cloud capacity sales', 'panel:cloud-sales', 'Operations › Capacity'], ['Sites & power', 'panel:infrastructure', 'Operations › Sites & power'],
  ];
  for (const [query, id, path] of finds) {
    const results = rankStudioMenuResults({ query });
    const match = results.find(result => result.id === id || result.entry.id === id);
    assert.ok(match, query + ' finds ' + id);
    assert.equal(match.path, path, query);
  }
});

test('each workspace renders its sections as real tabs with no dropdown menus', () => {
  for (const sections of [fresh(), late()]) for (const workspace of workspaces) {
    const list = getStudioWorkspaceSectionList(workspace.id);
    for (const section of list) {
      const home = getStudioSectionHome(section);
      const html = renderToStaticMarkup(<StudioWorkspaceHeader screen={workspace.id} panel={home} projectTab="work" sections={sections} disabled={false} onNavigate={noAction} />);
      assert.match(html, new RegExp(`role="tablist" aria-label="${workspace.label} sections"`));
      const tabs = buttons(html).filter(item => item.attributes.includes('role="tab"'));
      assert.deepEqual(tabs.map(item => item.text.replace(/ — locked$/, '')), list.map(item => item.label));
      assert.deepEqual(tabs.filter(item => /aria-selected="true"/.test(item.attributes)).map(item => item.text.replace(/ — locked$/, '')), [section.label]);
      assert.equal(tabs.filter(item => /aria-current="page"/.test(item.attributes)).length, 1);
      assert.equal(tabs.filter(item => /tabindex="0"/.test(item.attributes)).length, 1, 'One tab stop per row');
      assert.doesNotMatch(html, /aria-haspopup|role="menu"|<select/);
      assert.equal(breadcrumb(html)[0], workspace.label);
      assert.equal(breadcrumb(html)[1], section.label);
      assert.ok(breadcrumb(html).length <= 3);
      const subrow = /class="studio-section-subrow"/.test(html);
      // A section with its own registered screen (Capacity) has no sub-row.
      assert.equal(subrow, section.members.length > 1 && !(section.id in STUDIO_SECTION_SCREENS), section.id);
    }
  }
});

test('a locked section stays visible with its requirement and only locks when every member is locked', () => {
  const sections = fresh();
  const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="world" panel="world-governments" projectTab="work" sections={sections} disabled={false} onNavigate={noAction} />);
  for (const tab of buttons(html).filter(item => item.attributes.includes('role="tab"'))) {
    assert.match(tab.attributes, /data-locked="true"/);
    assert.ok(tab.attributes.includes('aria-description="' + WORLD_UNLOCK_RULE + '"'), 'the lock says what opens World');
    assert.doesNotMatch(tab.attributes, /disabled/);
  }
  assert.ok(textOnly(html).includes(WORLD_UNLOCK_RULE));
  // Reputation holds a locked Public trust and an always-open Journal: the tab stays open.
  const reputation = getStudioSection('reputation');
  assert.ok(sections.publicTrust === false);
  assert.equal(getStudioSectionLock(reputation, sections), null);
  const company = renderToStaticMarkup(<StudioWorkspaceHeader screen="company" panel="business" projectTab="work" sections={sections} disabled={false} onNavigate={noAction} />);
  assert.doesNotMatch(buttons(company).find(item => item.text === 'Reputation')!.attributes, /data-locked/);
  // Reputation is one screen: its tab opens at the top (trust), not further down on the journal,
  // and the header shows no lock while the journal part is open.
  const opened: unknown[] = [];
  const tree = elementTree(StudioWorkspaceHeader({ screen: 'company', panel: 'business', projectTab: 'work', sections, disabled: false, onNavigate: target => opened.push(target) }));
  (tree.find(element => element.props['data-section'] === 'reputation')!.props.onClick as () => void)();
  assert.deepEqual(opened, [{ kind: 'panel', panel: 'public-trust' }]);
  const onTrust = renderToStaticMarkup(<StudioWorkspaceHeader screen="company" panel="public-trust" projectTab="work" sections={sections} disabled={false} onNavigate={noAction} sectionScreens={STUDIO_SECTION_SCREENS} />);
  assert.doesNotMatch(onTrust, /studio-navigation-lock-note/);
  assert.ok(getStudioSectionLock(getStudioSection('jurisdictions'), sections));
  assert.equal(getStudioSectionLock(getStudioSection('jurisdictions'), late()), null);
});

test('a registered section screen replaces the sub-row and receives the requested panel id and intent', () => {
  const sections = late();
  const received: StudioSectionScreenProps[] = [];
  const ModelsScreen = (props: StudioSectionScreenProps) => { received.push(props); return <p>Unified models for {props.requestedPanel}</p>; };
  const registry = { models: ModelsScreen };
  for (const id of Object.keys(STUDIO_SECTION_SCREENS)) assert.equal(getStudioSection(id as Parameters<typeof getStudioSection>[0])?.id, id, 'Shared screens are registered under section ids');
  // Without a registered screen the section shows its sub-row (the shipped registry has Models' own screen).
  const withRow = renderToStaticMarkup(<StudioWorkspaceHeader screen="projects" panel="fleet" projectTab="work" sections={sections} disabled={false} onNavigate={noAction} sectionScreens={{}} />);
  assert.match(withRow, /class="studio-section-subrow"/);
  assert.deepEqual(breadcrumb(withRow), ['Projects', 'Models', 'Where models work']);
  assert.doesNotMatch(renderToStaticMarkup(<StudioWorkspaceHeader screen="projects" panel="fleet" projectTab="work" sections={sections} disabled={false} onNavigate={noAction} />), /studio-section-subrow/);
  const unified = renderToStaticMarkup(<StudioWorkspaceHeader screen="projects" panel="fleet" projectTab="work" sections={sections} disabled={false} onNavigate={noAction} sectionScreens={registry} />);
  assert.doesNotMatch(unified, /studio-section-subrow/);
  assert.deepEqual(breadcrumb(unified), ['Projects', 'Models']);
  // The old panel id still resolves to the section whose screen is registered.
  const target = resolveStudioHash('#fleet/model/m-7')!;
  const location = getStudioWorkspaceLocation(target.screen, target.panel);
  assert.equal(location.section?.id, 'models');
  const Screen = getStudioSectionScreen(registry, location.section, 'studio');
  assert.equal(Screen, ModelsScreen);
  assert.equal(getStudioSectionScreen(registry, location.section, 'classic'), undefined);
  assert.equal(getStudioSectionScreen(registry, getStudioSection('data'), 'studio'), undefined);
  const game = createInitialState();
  const html = renderToStaticMarkup(<StudioSectionScreenHost screen={Screen!} game={game} view={getGameView(game, CONTENT)} canAct onQueue={noAction}
    paused section={location.section!} requestedPanel={target.panel} intent={target.intent ?? null} requestId={3} onOpenPanel={noAction} />);
  assert.match(html, /data-section-screen="models"/);
  assert.match(html, /Unified models for fleet/);
  assert.equal(received[0].requestedPanel, 'fleet');
  assert.deepEqual(received[0].intent, { kind: 'fleet-model', modelId: 'm-7' });
  assert.equal(received[0].requestId, 3);
});

test('arrow keys, Home and End move focus between section tabs', () => {
  const focused: string[] = [];
  const tab = (id: string) => ({ id, focus: () => focused.push(id) });
  const tabs = ['offers', 'customers', 'market'].map(tab);
  const row = { querySelectorAll: () => tabs } as unknown as Pick<ParentNode, 'querySelectorAll'>;
  const press = (key: string, from: number) => {
    let prevented = false;
    moveStudioSectionTabFocus({ key, target: tabs[from] as unknown as EventTarget, currentTarget: row, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(press('ArrowRight', 0), true);
  assert.equal(press('ArrowRight', 2), true);
  assert.equal(press('ArrowLeft', 0), true);
  assert.equal(press('Home', 2), true);
  assert.equal(press('End', 0), true);
  assert.equal(press('Enter', 1), false, 'Enter activates the focused tab natively');
  assert.deepEqual(focused, ['customers', 'offers', 'market', 'offers', 'market']);
  const html = renderToStaticMarkup(<StudioWorkspaceHeader screen="products" panel="market" projectTab="work" sections={fresh()} disabled={false} onNavigate={noAction} />);
  const tabsHtml = buttons(html).filter(item => item.attributes.includes('role="tab"'));
  assert.deepEqual(tabsHtml.map(item => /tabindex="0"/.test(item.attributes)), [false, false, true]);
});

test('on a phone, More lists Operations, Company and World with their sections', () => {
  const sections = fresh();
  const opened: unknown[] = [];
  const props = { id: 'more', screen: 'operations' as const, panel: 'cloud-sales' as const, sections, navigationDisabled: false, utilitiesDisabled: false, unreadCount: 0,
    menusOpen: false, settingsOpen: false, settingsItems: [], onSelect: noAction, onAllMenus: noAction, onResults: noAction, onSave: noAction,
    onToggleSettings: noAction, onSetting: noAction, onSection: (target: unknown) => opened.push(target) };
  const html = renderToStaticMarkup(<StudioMoreSheet {...props} />);
  for (const workspace of ['operations', 'company', 'world'] as const) {
    const list = html.match(new RegExp(`aria-label="${STUDIO_DESTINATIONS.find(item => item.id === workspace)!.label} sections">([\\s\\S]*?)</ul>`))?.[1] ?? '';
    assert.deepEqual(buttons(list).map(item => item.text.replace(/ — locked$/, '')), getStudioWorkspaceSectionList(workspace).map(section => section.label));
  }
  assert.match(html, /aria-current="true"[^>]*>[^<]*<span>Capacity<\/span>|data-section="capacity"[^>]*aria-current="true"/);
  const tree = elementTree(StudioMoreSheet(props));
  (tree.find(element => element.props['data-section'] === 'safety')!.props.onClick as () => void)();
  assert.deepEqual(opened, [{ kind: 'panel', panel: 'world-containment' }]);
});

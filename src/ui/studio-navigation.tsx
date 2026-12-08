'use client';

import type { ReactNode } from 'react';
import { BookOpen, Building2, ChevronRight, Globe2, LayoutGrid, ListTodo, LockKeyhole, Rocket, Wallet } from 'lucide-react';
import { STUDIO_DESTINATIONS, getStudioScreenTarget, getStudioSection, getStudioSectionForLocation, getStudioSectionMemberPanel, getStudioWorkspaceSectionList } from '../core/studio-navigation';
import type { StudioDestination, StudioScreen, StudioSection, StudioSectionMember } from '../core/studio-navigation';
import type { StudioPanelId, StudioTaskId } from '../core/studio-tasks';
import { getStudioActiveMenuResult, getStudioSectionMemberLabel, getStudioWorkspaceMenuSections } from '../core/studio-menu-catalog';
import type { StudioMenuTarget } from '../core/studio-menu-catalog';
import type { GameSectionVisibility } from './guide-links';
import { StudioLockNote } from './studio-lock-note';
import { WORLD_UNLOCK_RULE } from './world-unlock';
import { STUDIO_SECTION_SCREENS } from './studio-section-screens';
import type { StudioSectionScreenRegistry } from './studio-section-screens';

const ICONS = { studio: LayoutGrid, projects: ListTodo, research: BookOpen, products: Rocket, operations: Building2, company: Wallet, world: Globe2 };

export function StudioNavigation({ screen, disabled, projectCount, onSelect }: {
  screen: StudioScreen; disabled: boolean; projectCount: number; onSelect: (screen: StudioDestination) => void;
}) {
  const current = getStudioScreenTarget(screen).screen;
  return <nav className="studio-nav" aria-label="Studio navigation">
    {STUDIO_DESTINATIONS.map(destination => {
      const Icon = ICONS[destination.id];
      return <button type="button" key={destination.id} data-prefetch-destination={destination.id}
        disabled={disabled} aria-current={current === destination.id ? 'page' : undefined} title={destination.description} aria-description={destination.description} onClick={() => onSelect(destination.id)}>
        <Icon size={18} strokeWidth={1.7} aria-hidden="true" /><span>{destination.label}</span>
        {destination.id === 'projects' && projectCount > 0 && <small>{projectCount}</small>}
      </button>;
    })}
    <span className="studio-nav-caption">FRONTIER LAB</span>
  </nav>;
}

/** Visibility describes discoverability only. It never admits a command or
 * fabricates an unlock; existing workbenches keep their authoritative gates. */
export function getStudioPanelLock(panel: StudioPanelId, sections: GameSectionVisibility): string | null {
  if (panel === 'energy' && !sections.industryEnergy) return 'Complete Industrial operations (IND1) to open energy.';
  if (panel === 'reliability' && !(sections.hardwareReliability || sections.industryEnergy)) return 'Install a rack or complete Industrial operations (IND1) to open hardware reliability.';
  if (panel === 'fabs' && !sections.industryFabs) return 'Complete Owned fabrication (IND2) to build a fab.';
  if (panel === 'sites' && !sections.industrySites) return 'Finish an owned facility under Racks & facilities to open Sites & regions.';
  if (panel === 'cloud-sales' && !sections.cloudSales) return 'Complete Compute resale (IND6) to offer owned compute to customers.';
  if (['world-map', 'world-governments', 'world-containment', 'world-crisis', 'contracts-tenders', 'rival-intelligence', 'consortiums'].includes(panel) && !sections.worldGovernance) return WORLD_UNLOCK_RULE;
  if (panel === 'public-trust' && !sections.publicTrust) return 'Public trust starts four weeks after your first recurring revenue.';
  if (panel === 'research' && !sections.research) return 'Prepare your starter data to open the research catalog. Discoveries need money, staff and compute.';
  if (panel === 'deployment-variants' && !sections.appliedResearch) return 'Research a smaller deployment format (quantization, distillation or adapter banks) to create deployment variants. Discoveries shows what each needs.';
  if (panel === 'developer-api' && !sections.developerApi) return 'Make your first sale to unlock the Developer API. You can also enter with an existing API, batch scheduler or Enterprise operations research.';
  if (panel === 'business-commitments' && !sections.businessCommitments) return 'Make your first sale, or research Retrieval or Enterprise operations, to find business customers. You can also manage existing business services here.';
  if (panel === 'agents' && !sections.agents) return 'Make your first sale or research Defined workflows to unlock agent services. Existing jobs are also available here.';
  if (panel === 'infrastructure' && !sections.infrastructure) return 'Make your first sale to unlock racks and data centers. Existing hardware and building projects are also available here.';
  if (panel === 'chips' && !sections.chips) return 'Start Chip feasibility, finish Sparse architecture, or research both Compression and Enterprise operations to open this menu. Existing chip and network projects are also available here.';
  if ((panel === 'compute-costs' || panel === 'capacity-forecast') && !sections.capacityForecast) return 'Research Enterprise operations or Capacity forecast to unlock these reports. Check Research for costs and requirements.';
  return null;
}

/** Every member destination of a workspace in tab order, flattened. `work` is
 * the Projects work queue and `research` the Discoveries tree. */
export type StudioWorkspaceSection = { id: StudioPanelId | 'work' | 'research'; label: string };

export function getStudioWorkspaceSections(screen: StudioScreen): readonly StudioWorkspaceSection[] {
  return getStudioWorkspaceMenuSections(screen).flatMap(section => section.entries.flatMap(entry => {
    const root = entry.target.kind === 'screen' ? entry.target.screen : undefined;
    const id = root === 'projects' ? 'work' : root === 'research' ? 'research' : entry.target.kind === 'panel' ? entry.target.panel : entry.panel;
    return id ? [{ id, label: entry.label }] : [];
  }));
}

/** A section is locked only when every member is locked; the reason shown is
 * its home's requirement. A workspace board is never locked. */
export function getStudioSectionLock(section: StudioSection, sections: GameSectionVisibility): string | null {
  const locks = section.members.map(member => member === 'board' ? null : getStudioPanelLock(member, sections));
  return locks.every(Boolean) ? locks[0] : null;
}

/** A tab opens the section's home, or its first open member while the home is locked.
 * A section with a unified screen always opens at its home: the screen shows a locked
 * part in place, so the player starts at the top instead of further down the page. */
export function getStudioSectionLanding(section: StudioSection, sections: GameSectionVisibility, screens: StudioSectionScreenRegistry = STUDIO_SECTION_SCREENS): StudioSectionMember {
  if (screens[section.id]) return section.members[0];
  return section.members.find(member => member === 'board' || !getStudioPanelLock(member, sections)) ?? section.members[0];
}

export function getStudioSectionMemberTarget(section: StudioSection, member: StudioSectionMember): StudioMenuTarget {
  return member === 'board' ? { kind: 'screen', screen: section.workspace } : { kind: 'panel', panel: member };
}

function prefetchPanel(member: StudioSectionMember, section: StudioSection): string | undefined {
  return member !== 'board' ? member : section.workspace === 'research' ? 'research-tree' : undefined;
}

export interface StudioWorkspaceLocation {
  section?: StudioSection;
  member?: StudioSectionMember;
}

/** Which section and member the shell is showing. Older panel ids that a
 * section absorbed (redirects) show the section's home member as current. */
export function getStudioWorkspaceLocation(screen: StudioScreen, panel: StudioPanelId | null, { projectTab = 'work', queueView, activeTask }: {
  projectTab?: 'work' | 'plan'; queueView?: 'jobs' | 'plans' | 'queued'; activeTask?: StudioTaskId | null;
} = {}): StudioWorkspaceLocation {
  const canonical = getStudioScreenTarget(screen).screen;
  const activePanel = canonical === 'projects' && panel === null && projectTab === 'plan' ? 'capacity' : panel;
  const active = getStudioActiveMenuResult(screen, activePanel, { queueView, activeTask });
  const section = (active?.entry.section && getStudioSection(active.entry.section.id)) || getStudioSectionForLocation(screen, activePanel);
  if (!section || section.workspace !== canonical) return {};
  const wanted: StudioSectionMember = active?.panel ?? activePanel ?? 'board';
  return { section, member: section.members.find(member => member === wanted) ?? section.members[0] };
}

/** Arrow keys, Home and End move focus between tabs; Enter or Space opens one. */
export function moveStudioSectionTabFocus(event: { key: string; target: EventTarget | null; currentTarget: Pick<ParentNode, 'querySelectorAll'>; preventDefault: () => void }) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not(:disabled)'));
  const index = tabs.indexOf(event.target as HTMLElement);
  if (index < 0 || !tabs.length) return;
  const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length
    : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
  if (next < 0) return;
  event.preventDefault();
  tabs[next].focus();
}

/** Keeps the current tab or sub-row link visible in a row that scrolls sideways on a phone,
 * without scrolling the page. */
function revealCurrentTab(tab: HTMLButtonElement | null) {
  const row = tab?.parentElement;
  if (!tab || !row || row.scrollWidth <= row.clientWidth) return;
  const start = tab.offsetLeft - row.offsetLeft, end = start + tab.offsetWidth;
  if (start < row.scrollLeft) row.scrollLeft = Math.max(0, start - 16);
  else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth + 16;
}

export function StudioWorkspaceHeader({ screen, panel, projectTab, queueView, activeTask, sections, disabled, onNavigate, favoriteControl, sectionScreens = STUDIO_SECTION_SCREENS }: {
  screen: StudioScreen;
  panel: StudioPanelId | null;
  projectTab: 'work' | 'plan';
  queueView?: 'jobs' | 'plans' | 'queued';
  activeTask?: StudioTaskId | null;
  sections: GameSectionVisibility;
  disabled: boolean;
  onNavigate: (target: StudioMenuTarget) => void;
  favoriteControl?: ReactNode;
  /** Sections with a registered unified screen show no sub-row. */
  sectionScreens?: StudioSectionScreenRegistry;
}) {
  const canonical = getStudioScreenTarget(screen).screen;
  const workspace = STUDIO_DESTINATIONS.find(destination => destination.id === canonical);
  const sectionList = getStudioWorkspaceSectionList(screen);
  if (!workspace || !sectionList.length) return null;
  const { section: current, member } = getStudioWorkspaceLocation(screen, panel, { projectTab, queueView, activeTask });
  const showSubrow = !!current && current.members.length > 1 && !sectionScreens[current.id];
  const memberLabel = current && member && showSubrow ? getStudioSectionMemberLabel(current, member) : undefined;
  const breadcrumb = [current?.label, memberLabel === current?.label ? undefined : memberLabel].filter((label): label is string => !!label);
  const currentPanel = member && member !== 'board' ? member : panel;
  // A unified screen shows its locked parts in place, so the header names a lock only when the whole section is locked.
  const selectedLock = current && sectionScreens[current.id] ? getStudioSectionLock(current, sections)
    : currentPanel ? getStudioPanelLock(currentPanel, sections) : null;
  return <section className="studio-workspace-heading studio-only is-compact" aria-label={`${workspace.label} workspace`} data-workspace={canonical}>
    <div className="studio-workspace-location">
      <nav aria-label="Workspace location"><ol>
        <li aria-current={!breadcrumb.length ? 'page' : undefined}><h1>{workspace.label}</h1></li>
        {breadcrumb.map((label, index) => <li key={`${index}:${label}`} aria-current={index === breadcrumb.length - 1 ? 'page' : undefined}>
          <ChevronRight size={14} aria-hidden="true" /><span>{label}</span>
        </li>)}
      </ol></nav>
      {favoriteControl}
    </div>
    <div className="studio-section-tabs" role="tablist" aria-label={`${workspace.label} sections`} onKeyDown={moveStudioSectionTabFocus}>
      {sectionList.map((section, index) => {
        const selected = section.id === current?.id;
        const lock = getStudioSectionLock(section, sections);
        const landing = getStudioSectionLanding(section, sections, sectionScreens);
        return <button key={section.id} type="button" role="tab" id={'studio-section-tab-' + section.id} aria-selected={selected}
          aria-current={selected ? 'page' : undefined} tabIndex={selected || (!current && index === 0) ? 0 : -1} disabled={disabled}
          data-section={section.id} data-locked={lock ? 'true' : undefined} data-prefetch-panel={prefetchPanel(landing, section)}
          title={lock ?? section.description} aria-description={lock ?? section.description} ref={selected ? revealCurrentTab : undefined}
          onClick={() => onNavigate(getStudioSectionMemberTarget(section, landing))}>
          <span>{section.label}</span>{lock && <><LockKeyhole size={13} aria-hidden="true" /><span className="visually-hidden"> — locked</span></>}
        </button>;
      })}
    </div>
    {showSubrow && current && <nav className="studio-section-subrow" aria-label={`${current.label} pages`}>
      {current.members.map(item => {
        const itemPanel = getStudioSectionMemberPanel(item);
        const lock = itemPanel ? getStudioPanelLock(itemPanel, sections) : null;
        return <button key={item} type="button" aria-current={item === member ? 'page' : undefined} disabled={disabled} ref={item === member ? revealCurrentTab : undefined}
          data-section-member={item} data-locked={lock ? 'true' : undefined} data-prefetch-panel={prefetchPanel(item, current)}
          title={lock ?? undefined} aria-description={lock ?? undefined} onClick={() => onNavigate(getStudioSectionMemberTarget(current, item))}>
          {getStudioSectionMemberLabel(current, item)}{lock && <><LockKeyhole size={12} aria-hidden="true" /><span className="visually-hidden"> — locked</span></>}
        </button>;
      })}
    </nav>}
    {selectedLock && <StudioLockNote>{selectedLock}</StudioLockNote>}
  </section>;
}

export function StudioLockedWorkbench({ title, reason, onResearch, onStudio, progress }: {
  title: string; reason: string; onResearch: () => void; onStudio: () => void;
  /** Where the lab stands on the way to the unlock, when the menu can say. */
  progress?: ReactNode;
}) {
  return <section className="studio-locked-workbench" aria-label={`${title} availability`}>
    <LockKeyhole size={28} /><h3>Unlock this menu as your lab grows.</h3><p>{reason}</p>{progress}
    <div><button type="button" onClick={onResearch}>Explore research<ChevronRight size={14} /></button>
      <button type="button" onClick={onStudio}>Return to your current goal<ChevronRight size={14} /></button></div>
  </section>;
}

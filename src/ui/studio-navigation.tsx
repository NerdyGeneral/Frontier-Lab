'use client';

import type { ReactNode } from 'react';
import { BookOpen, Building2, ChevronDown, ChevronRight, Globe2, LayoutGrid, ListTodo, LockKeyhole, Rocket, Wallet } from 'lucide-react';
import { STUDIO_DESTINATIONS, getStudioScreenTarget } from '../core/studio-navigation';
import type { StudioDestination, StudioScreen } from '../core/studio-navigation';
import type { StudioPanelId, StudioTaskId } from '../core/studio-tasks';
import { getStudioActiveMenuResult, getStudioWorkspaceMenuGroups } from '../core/studio-menu-catalog';
import type { StudioMenuEntry, StudioMenuTarget } from '../core/studio-menu-catalog';
import type { GameSectionVisibility } from './guide-links';
import { StudioContextMenu } from './studio-surfaces';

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
  if (['world-map', 'world-governments', 'world-containment', 'world-crisis', 'contracts-tenders', 'rival-intelligence', 'consortiums'].includes(panel) && !sections.worldGovernance) return 'Act IV opens when Act III is complete.';
  if (panel === 'public-trust' && !sections.publicTrust) return 'Public trust starts four weeks after your first recurring revenue.';
  if (panel === 'research' && !sections.research) return 'Prepare your starter data to open the research catalog. Discoveries need money, staff and compute.';
  if (panel === 'applied-research' && !sections.appliedResearch) return 'Finish a discovery with an upgrade you can build. Open Research to see what to unlock and how to use it.';
  if (panel === 'developer-api' && !sections.developerApi) return 'Make your first sale to unlock the Developer API. You can also enter with an existing API, batch scheduler or Enterprise operations research.';
  if (panel === 'business-commitments' && !sections.businessCommitments) return 'Make your first sale, or research Retrieval or Enterprise operations, to find business customers. You can also manage existing business services here.';
  if (panel === 'agents' && !sections.agents) return 'Make your first sale or research Defined workflows to unlock agent services. Existing jobs are also available here.';
  if (panel === 'infrastructure' && !sections.infrastructure) return 'Make your first sale to unlock racks and data centers. Existing hardware and building projects are also available here.';
  if (panel === 'chips' && !sections.chips) return 'Start Chip feasibility, finish Sparse architecture, or research both Compression and Enterprise operations to open this menu. Existing chip and network projects are also available here.';
  if ((panel === 'compute-costs' || panel === 'capacity-forecast') && !sections.capacityForecast) return 'Research Enterprise operations or Capacity forecast to unlock these reports. Check Research for costs and requirements.';
  return null;
}

export type StudioWorkspaceSection = { id: StudioPanelId | 'work' | 'plan'; label: string };

export function isCapacityPanel(panel: StudioPanelId | null): boolean {
  return panel === 'capacity' || panel === 'compute' || panel === 'capacity-forecast' || panel === 'compute-costs';
}

/** Allocation, cost and forecast are views of the same resource decision. */
export function StudioCapacityNavigation({ panel, sections, disabled, onSelect }: {
  panel: StudioPanelId | null; sections: GameSectionVisibility; disabled: boolean;
  onSelect: (panel: StudioPanelId) => void;
}) {
  if (!isCapacityPanel(panel)) return null;
  const views = [
    { id: 'capacity', label: 'Plan resources' },
    { id: 'compute', label: 'Allocation & rental' },
    { id: 'capacity-forecast', label: 'Forecast' },
    { id: 'compute-costs', label: 'Costs' },
  ] as const;
  return <nav className="studio-capacity-navigation" aria-label="Capacity views">
    {views.map(view => {
      const reason = getStudioPanelLock(view.id, sections);
      return <button key={view.id} type="button" data-prefetch-panel={view.id} aria-current={panel === view.id ? 'page' : undefined}
        disabled={disabled} title={reason ?? undefined} aria-description={reason ?? undefined}
        onClick={() => onSelect(view.id)}>{view.label}{reason && <><LockKeyhole size={13} aria-hidden="true" /><span className="visually-hidden"> — locked</span></>}</button>;
    })}
  </nav>;
}

export function getStudioWorkspaceSections(screen: StudioScreen): readonly StudioWorkspaceSection[] {
  return getStudioWorkspaceMenuGroups(screen).flatMap(group => group.entries.flatMap(entry => {
    const root = entry.target.kind === 'screen' ? entry.target.screen : undefined;
    const id = root === 'projects' ? 'work' : root === 'research' ? 'research' : workspaceEntryPanel(entry);
    return id ? [{ id, label: entry.label }] : [];
  }));
}

function workspaceEntryPanel(entry: StudioMenuEntry): StudioPanelId | undefined {
  return entry.target.kind === 'panel' ? entry.target.panel : entry.panel;
}

export function StudioWorkspaceHeader({ screen, panel, projectTab, queueView, activeTask, sections, disabled, onNavigate, onDevelop, favoriteControl }: {
  screen: StudioScreen;
  panel: StudioPanelId | null;
  projectTab: 'work' | 'plan';
  queueView?: 'jobs' | 'plans' | 'queued';
  activeTask?: StudioTaskId | null;
  sections: GameSectionVisibility;
  disabled: boolean;
  onNavigate: (target: StudioMenuTarget) => void;
  onDevelop?: () => void;
  favoriteControl?: ReactNode;
}) {
  const canonical = getStudioScreenTarget(screen).screen;
  const workspace = STUDIO_DESTINATIONS.find(destination => destination.id === canonical);
  const groups = getStudioWorkspaceMenuGroups(screen);
  if (!workspace || !groups.length) return null;
  const activePanel = canonical === 'projects' && panel === null && projectTab === 'plan' ? 'capacity' : panel;
  const active = getStudioActiveMenuResult(screen, activePanel, { queueView, activeTask });
  const activeGroup = groups.find(group => group.entries.some(entry => entry.id === active?.entry.id))
    ?? groups.find(group => group.label === active?.groupLabel);
  const activeEntry = activeGroup?.entries.find(entry => entry.id === active?.entry.id);
  const currentPanel = active?.panel ?? panel;
  const selectedLock = currentPanel ? getStudioPanelLock(currentPanel, sections) : null;
  const breadcrumb = [activeGroup?.direct ? undefined : activeGroup?.label, activeEntry?.label,
    active?.label === activeEntry?.label ? undefined : active?.label].filter((label): label is string => !!label);
  return <section className="studio-workspace-heading studio-only is-compact" aria-label={`${canonical} workspace`}>
    <div className="studio-workspace-location">
      <nav aria-label="Workspace location"><ol>
        <li aria-current={!breadcrumb.length ? 'page' : undefined}><h1>{workspace.label}</h1></li>
        {breadcrumb.map((label, index) => <li key={`${index}:${label}`} aria-current={index === breadcrumb.length - 1 ? 'page' : undefined}>
          <ChevronRight size={14} aria-hidden="true" /><span>{label}</span>
        </li>)}
      </ol></nav>
      {favoriteControl}
    </div>
    <div className="studio-workspace-sections studio-grouped-sections" role="group" aria-label={`${canonical} workspace sections`}>
      {groups.map(group => {
        const current = group.id === activeGroup?.id;
        if (group.direct) {
          const [entry] = group.entries;
          const entryPanel = entry && workspaceEntryPanel(entry);
          const lock = entryPanel ? getStudioPanelLock(entryPanel, sections) : null;
          return entry && <button key={group.id} type="button" disabled={disabled} aria-current={current ? 'page' : undefined}
            data-workspace-group={group.id} data-current={current || undefined} data-locked={lock ? 'true' : undefined}
            data-prefetch-panel={entryPanel} title={lock ?? undefined} onClick={() => onNavigate(entry.target)}>
            {entry.label}{lock && <><LockKeyhole size={13} aria-hidden="true" /><span className="visually-hidden"> — locked</span></>}
          </button>;
        }
        return <StudioContextMenu key={group.id} label={group.label} trigger={<button type="button" disabled={disabled}
          data-workspace-group={group.id} data-current={current || undefined}>
          {group.label}<ChevronDown size={14} aria-hidden="true" />
        </button>} items={group.entries.map(entry => {
          const entryPanel = workspaceEntryPanel(entry);
          const lock = entryPanel ? getStudioPanelLock(entryPanel, sections) : null;
          const prefetchPanel = entry.target.kind === 'screen' && entry.target.screen === 'research' ? 'research-tree' : entryPanel;
          return { id: entry.id, label: entry.label, description: lock ?? undefined, locked: !!lock,
            current: entry.id === activeEntry?.id, disabled, prefetchPanel, onSelect: () => onNavigate(entry.target) };
        })} />;
      })}
      {canonical === 'projects' && panel !== 'lab-projects' && panel !== 'development-plans' && onDevelop &&
        <button type="button" className="studio-workspace-designer" data-prefetch-panel="lab-projects" disabled={disabled} onClick={onDevelop}>Open model designer</button>}
    </div>
    {selectedLock && <p className="studio-navigation-lock-note"><LockKeyhole size={14} aria-hidden="true" />{selectedLock}</p>}
  </section>;
}

export function StudioLockedWorkbench({ title, reason, onResearch, onStudio }: {
  title: string; reason: string; onResearch: () => void; onStudio: () => void;
}) {
  return <section className="studio-locked-workbench" aria-label={`${title} availability`}>
    <LockKeyhole size={28} /><h3>Unlock this menu as your lab grows.</h3><p>{reason}</p>
    <div><button type="button" onClick={onResearch}>Explore research<ChevronRight size={14} /></button>
      <button type="button" onClick={onStudio}>Return to your current goal<ChevronRight size={14} /></button></div>
  </section>;
}

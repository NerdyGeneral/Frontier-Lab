'use client';

import { createElement, Suspense, use, useEffect, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import type * as DevelopmentPlansModule from './development-plans-panel';
import type { PanelProps } from './panels';
import type { GameState } from '../contracts/types';
import type { StudioPlannerProps } from './studio-planner';
import type { StudioResearchTreeProps } from './studio-research-tree';
import type { ResearchProgramsWorkspaceProps } from './research-programs-workspace';
import type { StudioReleaseDeskProps } from './release-desk-parts';
import type { StudioCampusProps } from './studio-campus';
import { STUDIO_TASKS } from '../core/studio-tasks';
import type { StudioPanelId, StudioTaskId } from '../core/studio-tasks';
import { getStudioScreenTarget, resolveStudioHash, STUDIO_DESTINATIONS } from '../core/studio-navigation';
import type { StudioScreen } from '../core/studio-navigation';

/* Workspace panels are split into their own chunks. A player sees one panel at
 * a time, so each panel's code loads the first time it is shown, when its
 * navigation item is hovered or focused, or when the browser is idle after the
 * first paint. The exported components keep the props and names of the eager
 * ones they replace, so callers only change the import path. */

type PanelComponent<P> = (props: P) => ReactNode;

const preloaders = new Map<string, () => Promise<unknown>>();

type LoadResult<P> = { component: PanelComponent<P> } | { error: unknown };

/** Panels hosted outside the retained workbench columns, whose hosts the shell
 * shows and hides itself. Every other panel's placeholder takes the panel's
 * section id, so Studio's existing CSS shows it only while that panel is open. */
const HOSTED_PANELS: ReadonlySet<string> = new Set(['planner', 'research-tree', 'development-plan-list']);

function lazyPanel<P extends object>(name: string, load: () => Promise<PanelComponent<P>>) {
  const section = HOSTED_PANELS.has(name) ? undefined : name;
  let loaded: PanelComponent<P> | null = null;
  let pending: Promise<PanelComponent<P>> | null = null;
  let shown: Promise<LoadResult<P>> | null = null;
  /** Starts or joins the chunk fetch. A failed fetch is forgotten, so the next
   * prefetch or Retry asks the network again. */
  function preload(): Promise<PanelComponent<P>> {
    if (loaded) return Promise.resolve(loaded);
    pending ??= load().then(component => (loaded = component), (error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  }
  /** The outcome the panel area renders. It never rejects: a failed fetch is an
   * expected condition (offline, stale deploy) shown in place rather than an
   * error thrown through React. It stays settled until the player chooses Retry. */
  function outcome(): Promise<LoadResult<P>> {
    shown ??= preload().then(component => ({ component }), (error: unknown) => ({ error }));
    return shown;
  }
  function Loaded({ props, onRetry }: { props: P; onRetry: () => void }) {
    // Once the chunk has arrived the real component renders synchronously, so
    // later renders (and server renders after preloading) never suspend. The
    // component is one module-level value, so either path keeps its state.
    if (loaded) return createElement(loaded, props);
    const result = use(outcome());
    if ('error' in result) return <LazyPanelLoadError section={section} onRetry={onRetry} />;
    return createElement(result.component, props);
  }
  function LazyPanel(props: P) {
    const [attempt, setAttempt] = useState(0);
    const retry = () => { shown = null; setAttempt(value => value + 1); };
    return <Suspense key={attempt} fallback={<LazyPanelPlaceholder section={section} />}><Loaded props={props} onRetry={retry} /></Suspense>;
  }
  LazyPanel.displayName = 'Lazy(' + name + ')';
  preloaders.set(name, preload);
  return Object.assign(LazyPanel, { preload });
}

/** Stands in for a panel's own section: in Studio a retained but inactive
 * panel stays hidden like the panel itself, and in Classic its anchor still works. */
function PanelSection({ section, children }: { section?: string; children: ReactNode }) {
  return section ? <section id={section} className="lab-section lazy-panel-section">{children}</section> : children;
}

export function LazyPanelPlaceholder({ section }: { section?: string }) {
  return <PanelSection section={section}><div className="lazy-panel-status" role="status" aria-live="polite">Loading…</div></PanelSection>;
}

/** Shown in the panel area when a panel's code cannot be fetched. The rest of
 * the shell, including navigation and save controls, keeps working. Errors
 * thrown while rendering a loaded panel are not caught here and propagate as before. */
export function LazyPanelLoadError({ section, onRetry }: { section?: string; onRetry: () => void }) {
  return <PanelSection section={section}><div className="lazy-panel-status lazy-panel-error" role="alert">
    <p>This workspace could not be loaded. Check your connection and try again. If it keeps failing, reload the page; your lab is saved in this browser.</p>
    <button type="button" onClick={onRetry}>Retry</button>
  </div></PanelSection>;
}

// Classic and Studio panels rendered by FrontierLab.
export const BusinessPanel = lazyPanel<PanelProps>('business', () => import('./finance-workspace').then(m => m.CompanyFinanceWorkspace));
export const EnergyPanel = lazyPanel<PanelProps>('energy', () => import('./energy-panel').then(m => m.EnergyPanel));
export const ReliabilityPanel = lazyPanel<PanelProps>('reliability', () => import('./reliability-panel').then(m => m.ReliabilityPanel));
export const SitesPanel = lazyPanel<PanelProps>('sites', () => import('./sites-panel').then(m => m.SitesPanel));
export const SupplyChainPanel = lazyPanel<PanelProps>('supply-chain', () => import('./supply-chain-panel').then(m => m.SupplyChainPanel));
export const FabsPanel = lazyPanel<PanelProps>('fabs', () => import('./fabs-panel').then(m => m.FabsPanel));
export const WorldMapPanel = lazyPanel<PanelProps>('world-map', () => import('./world-map').then(m => m.WorldMapPanel));
export const StudioWorldHomeScene = lazyPanel<import('react').ComponentProps<typeof import('./world-map').WorldHomeScene>>('world-home', () => import('./world-map').then(m => m.WorldHomeScene));
export const GovernmentsPanel = lazyPanel<PanelProps>('world-governments', () => import('./world-governments').then(m => m.GovernmentsPanel));
export const WorldContainmentPanel = lazyPanel<PanelProps>('world-containment', () => import('./world-containment-panel').then(m => m.WorldContainmentPanel));
export const WorldCrisisPanel = lazyPanel<PanelProps>('world-crisis', () => import('./world-crisis').then(m => m.WorldCrisisPanel));
export const WorldTendersPanel = lazyPanel<PanelProps>('contracts-tenders', () => import('./world-tenders-panel').then(m => m.WorldTendersPanel));
export const WorldConsortiumsPanel = lazyPanel<PanelProps>('consortiums', () => import('./world-consortiums-panel').then(m => m.WorldConsortiumsPanel));
export const CloudSalesPanel = lazyPanel<PanelProps>('cloud-sales', () => import('./cloud-sales-panel').then(m => m.CloudSalesPanel));
export const FleetPanel = lazyPanel<PanelProps>('fleet', () => import('./fleet-panel').then(m => m.FleetPanel));
export const SandboxesTrialsPanel = lazyPanel<PanelProps>('sandboxes-trials', () => import('./sandboxes-trials-panel').then(m => m.SandboxesTrialsPanel));
export const PatentsPanel = lazyPanel<PanelProps>('patents-licensing', () => import('./patents-panel').then(m => m.PatentsPanel));
export const PublicTrustPanel = lazyPanel<PanelProps>('public-trust', () => import('./public-trust-panel').then(m => m.PublicTrustPanel));
export const PeoplePanel = lazyPanel<PanelProps>('people', () => import('./panels').then(m => m.PeoplePanel));
export const ComputePanel = lazyPanel<PanelProps>('compute', () => import('./panels').then(m => m.ComputePanel));
export const DataPanel = lazyPanel<PanelProps>('data', () => import('./data-workspace').then(m => m.DataPanel));
export const LabPanel = lazyPanel<PanelProps>('lab-projects', () => import('./lab-panels').then(m => m.LabPanel));
export const ModelsPanel = lazyPanel<PanelProps>('models', () => import('./lab-panels').then(m => m.ModelsPanel));
export const ResearchPanel = lazyPanel<PanelProps>('research', () => import('./lab-panels').then(m => m.ResearchPanel));
export const InfrastructurePanel = lazyPanel<PanelProps>('infrastructure', () => import('./infrastructure-panel').then(m => m.InfrastructurePanel));
export const ProductPanel = lazyPanel<PanelProps>('product', () => import('./product-panels').then(m => m.ProductPanel));
export const DeveloperApiPanel = lazyPanel<PanelProps>('developer-api', () => import('./product-panels').then(m => m.DeveloperApiPanel));
export const MarketPanel = lazyPanel<PanelProps>('market', () => import('./product-panels').then(m => m.MarketPanel));
export const AgentsPanel = lazyPanel<PanelProps>('agents', () => import('./agent-panels').then(m => m.AgentsPanel));
export const DevelopmentPlansPanel = lazyPanel<ComponentProps<typeof DevelopmentPlansModule.DevelopmentPlansPanel>>('development-plans', () => import('./development-plans-panel').then(m => m.DevelopmentPlansPanel));
export const ModelChallengesPanel = lazyPanel<Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>>('model-challenges', () => import('./model-challenges-panel').then(m => m.ModelChallengesPanel));
export const CustomerBriefsPanel = lazyPanel<PanelProps>('customer-briefs', () => import('./customer-briefs-panel').then(m => m.CustomerBriefsPanel));
export const BusinessCommitmentsPanel = lazyPanel<PanelProps>('business-commitments', () => import('./business-panels').then(m => m.BusinessCommitmentsPanel));
export const CampaignPanel = lazyPanel<PanelProps>('campaign', () => import('./campaign-panel').then(m => m.CampaignPanel));
export const AppliedResearchPanel = lazyPanel<PanelProps>('applied-research', () => import('./applied-research-panel').then(m => m.AppliedResearchPanel));
export const ChipsPanel = lazyPanel<PanelProps>('chips', () => import('./chips-panel').then(m => m.ChipsPanel));
export const CapacityForecastPanel = lazyPanel<PanelProps>('capacity-forecast', () => import('./capacity-forecast-panel').then(m => m.CapacityForecastPanel));
export const ComputeCostsPanel = lazyPanel<PanelProps>('compute-costs', () => import('./compute-costs-panel').then(m => m.ComputeCostsPanel));
export const SyntheticDataPanel = lazyPanel<Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>>('synthetic-data', () => import('./synthetic-data-panel').then(m => m.SyntheticDataPanel));
export const ModelCorpusComparison = lazyPanel<{ game: GameState }>('model-corpus-compare', () => import('./synthetic-data-panel').then(m => m.ModelCorpusComparison));

// Studio-only workbenches rendered by StudioShell.
export const DevelopmentPlanList = lazyPanel<ComponentProps<typeof DevelopmentPlansModule.DevelopmentPlanList>>('development-plan-list', () => import('./development-plans-panel').then(m => m.DevelopmentPlanList));
export const StudioPlanner = lazyPanel<StudioPlannerProps>('planner', () => import('./studio-planner').then(m => m.StudioPlanner));
export const StudioResearchTree = lazyPanel<StudioResearchTreeProps>('research-tree', () => import('./studio-research-tree').then(m => m.StudioResearchTree));
export const ResearchProgramsWorkspace = lazyPanel<ResearchProgramsWorkspaceProps>('research-programs', () => import('./research-programs-workspace').then(m => m.ResearchProgramsWorkspace));
const LazyReleaseDesk = lazyPanel<StudioReleaseDeskProps>('release-desk', () => import('./studio-release-desk').then(m => m.StudioReleaseDesk));
const LazyCampus = lazyPanel<StudioCampusProps>('campus', () => import('./studio-campus').then(m => m.StudioCampus));

/** Before its first activation the release desk and campus render only their
 * empty anchor sections (as the eager components did), without loading code.
 * Once shown, the real component's own memo retains it while inactive. */
function useShownOnce(active: boolean | undefined) {
  const [shown, setShown] = useState(active !== false);
  if (active !== false && !shown) setShown(true);
  return shown;
}

export function StudioReleaseDesk(props: StudioReleaseDeskProps) {
  return useShownOnce(props.active) ? <LazyReleaseDesk {...props} /> : <section id="release-desk" className="release-desk" aria-label="Release desk" />;
}
StudioReleaseDesk.preload = LazyReleaseDesk.preload;

export function StudioCampus(props: StudioCampusProps) {
  return useShownOnce(props.active) ? <LazyCampus {...props} /> : <section id="campus" className="campus-workspace" aria-label="Campus workspace" />;
}
StudioCampus.preload = LazyCampus.preload;

/** Loads every split panel. Tests that render the shell or FrontierLab to
 * static markup await this first so panels render their real content. */
export function preloadAllPanels(): Promise<void> {
  return Promise.all([...preloaders.values()].map(preload => preload())).then(() => undefined);
}

const PANEL_PRELOADS: Partial<Record<StudioPanelId | 'planner' | 'research-tree', readonly (() => Promise<unknown>)[]>> = {
  'world-map': [WorldMapPanel.preload], 'world-governments': [GovernmentsPanel.preload], 'world-containment': [WorldContainmentPanel.preload],
  'world-crisis': [WorldCrisisPanel.preload],
  'contracts-tenders': [WorldTendersPanel.preload], consortiums: [WorldConsortiumsPanel.preload], 'rival-intelligence': [MarketPanel.preload],
  energy: [EnergyPanel.preload], reliability: [ReliabilityPanel.preload], sites: [SitesPanel.preload],
  'supply-chain': [SupplyChainPanel.preload],
  fabs: [FabsPanel.preload], 'cloud-sales': [CloudSalesPanel.preload],
  'sandboxes-trials': [SandboxesTrialsPanel.preload], 'patents-licensing': [PatentsPanel.preload],
  business: [BusinessPanel.preload], people: [PeoplePanel.preload], compute: [ComputePanel.preload], fleet: [FleetPanel.preload], 'public-trust': [PublicTrustPanel.preload],
  data: [DataPanel.preload], 'development-plans': [DevelopmentPlansPanel.preload, DevelopmentPlanList.preload], 'lab-projects': [LabPanel.preload], models: [ModelsPanel.preload], research: [ResearchPanel.preload],
  infrastructure: [InfrastructurePanel.preload], product: [ProductPanel.preload], 'developer-api': [DeveloperApiPanel.preload],
  market: [MarketPanel.preload], agents: [AgentsPanel.preload], 'model-challenges': [ModelChallengesPanel.preload],
  'customer-briefs': [CustomerBriefsPanel.preload], 'business-commitments': [BusinessCommitmentsPanel.preload],
  campaign: [CampaignPanel.preload], 'applied-research': [AppliedResearchPanel.preload], chips: [ChipsPanel.preload],
  'capacity-forecast': [CapacityForecastPanel.preload], 'compute-costs': [ComputeCostsPanel.preload],
  'synthetic-data': [SyntheticDataPanel.preload], 'model-corpus-compare': [ModelCorpusComparison.preload],
  capacity: [StudioPlanner.preload], planner: [StudioPlanner.preload], 'research-tree': [StudioResearchTree.preload],
  'research-programs': [ResearchProgramsWorkspace.preload], 'release-desk': [StudioReleaseDesk.preload], campus: [StudioCampus.preload],
};

function preloadPanel(id: string | null | undefined) {
  const loaders = id ? PANEL_PRELOADS[id as keyof typeof PANEL_PRELOADS] : undefined;
  // Intent prefetching is best effort; a failure is reported when the panel opens.
  loaders?.forEach(load => { load().catch(() => undefined); });
}

function preloadScreen(screen: StudioScreen) {
  if (screen === 'research') preloadPanel('research-tree');
  if (screen === 'projects') preloadPanel('development-plans');
  preloadPanel(getStudioScreenTarget(screen).panel);
}

const DESTINATION_IDS: ReadonlySet<string> = new Set(STUDIO_DESTINATIONS.map(destination => destination.id));

/** Maps a hovered or focused navigation control to the panels it opens. */
function preloadForElement(target: EventTarget | null) {
  if (!(target instanceof Element)) return;
  const control = target.closest<HTMLElement>('[data-prefetch-panel], [data-prefetch-destination], [data-prefetch-task], a[href^="#"]');
  if (!control) return;
  const { prefetchPanel, prefetchDestination, prefetchTask } = control.dataset;
  if (prefetchPanel) preloadPanel(prefetchPanel);
  if (prefetchDestination && DESTINATION_IDS.has(prefetchDestination)) preloadScreen(prefetchDestination as StudioScreen);
  if (prefetchTask && Object.hasOwn(STUDIO_TASKS, prefetchTask)) preloadPanel(STUDIO_TASKS[prefetchTask as StudioTaskId].owner);
  if (control instanceof HTMLAnchorElement) {
    const route = resolveStudioHash(control.hash);
    if (route?.screen === 'research' && !route.panel) preloadPanel('research-tree');
    preloadPanel(route?.panel);
  }
}

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/** Prefetches panel code on navigation intent (hover or focus) and, one panel
 * per idle period, after the first paint. Mount once, in the shell. */
export function usePanelPrefetch() {
  useEffect(() => {
    const onIntent = (event: Event) => preloadForElement(event.target);
    document.addEventListener('pointerover', onIntent, { passive: true });
    document.addEventListener('focusin', onIntent);
    const idle = window as IdleWindow;
    const queue = [...preloaders.values()];
    let handle = 0;
    let stopped = false;
    const schedule = () => {
      if (stopped || !queue.length) return;
      handle = idle.requestIdleCallback ? idle.requestIdleCallback(next, { timeout: 4000 }) : window.setTimeout(next, 300);
    };
    function next() {
      const load = queue.shift();
      if (!load) return;
      load().catch(() => undefined).finally(schedule);
    }
    schedule();
    return () => {
      stopped = true;
      document.removeEventListener('pointerover', onIntent);
      document.removeEventListener('focusin', onIntent);
      if (idle.cancelIdleCallback) idle.cancelIdleCallback(handle); else window.clearTimeout(handle);
    };
  }, []);
}

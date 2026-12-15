'use client';

import {CompanyRequest,Performance,WorkProgress,OfficeActivity,MilestoneNews} from './headquarters';
import { LaunchReview } from './launch-review';
import { needsAttention, released, type Attention } from '../modules/attention';
import { StudioDirection } from './studio-direction';
import { AttentionPanel } from './attention';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { Globe2, Activity, ArrowUpRight, Check, CheckCircle2, ChevronRight, Circle, ClipboardCheck, Database, FlaskConical, Inbox, LayoutGrid, ListTodo, LockKeyhole, Pause, Pin, Play, Rocket, Save, Server, SlidersHorizontal, Sparkles, Settings, Users, Wallet, X } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import { AI_LAWS, JURISDICTION_IDS, JURISDICTIONS } from '../content/governance/jurisdictions';
import type { CommandPayload, GameState, StaffRole } from '../contracts/types';
import type { DevelopmentTrainingOrder } from '../contracts/development-plans';
import type { DevelopmentProjectDraft, ModelBlueprint } from '../persistence/model-workspace';
import { useModelWorkspace } from './model-workspace-context';
import { recommendedDesignEvaluation } from '../core/model-evaluation-goal';
import { formatMoney } from '../core/index';
import { getStudioView } from '../core/studio';
import { isActComplete } from '../modules/industry-acts';
import { getStudioQueueGroups, getStudioWorkQueue, type StudioQueueRow } from '../core/studio-work-queue';
import type { StudioProject, StudioStationId, StudioStatus } from '../core/studio';
import { getStudioJourney } from '../core/studio-journey';
import type { StudioJourneyAction, StudioJourneyFocus } from '../core/studio-journey';
import { getGameSectionVisibility } from './guide-links';
import { getGameView } from '../core/selectors';
import { commandLabel, isQueued } from './components';
import { AccreditationPanel, DevelopmentPlanList, StudioWorldHomeScene, usePanelPrefetch } from './lazy-panels';
import { developmentPlanCounts } from './development-plan-counts';
import { eraSizingForModel } from '../modules/era-sizing';
import { useStudioDesktopLayout } from './studio-desktop-layout';
import { focusStudioTarget, isStudioFocusTarget } from './studio-focus';
import { useStudioScrollMemory } from './studio-scroll-memory';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';
import { StudioQueuedChanges, StudioWorkQueueGroups } from './studio-work-queue-groups';
import { StudioQueueCancel } from './studio-queue-cancel';
import { createResearchTrainingSelection } from './research-training-intent';
import { getResearchApplicationNavigation, getResearchMethodNavigation } from './research-method-navigation';
import { getStudioDestinationForPanel, getStudioScreenTarget, resolveStudioHash } from '../core/studio-navigation';
import { StudioNavigation, StudioWorkspaceHeader, StudioLockedWorkbench, getStudioPanelLock, getStudioWorkspaceLocation } from './studio-navigation';
import { STUDIO_SECTION_SCREENS, StudioSectionScreenHost, getStudioSectionScreen } from './studio-section-screens';
import type { StudioSectionScreenRegistry } from './studio-section-screens';
import { StudioMenuDirectory } from './studio-menu-directory';
import { getStudioActiveMenuResult } from '../core/studio-menu-catalog';
import type { StudioMenuFilter, StudioMenuTarget } from '../core/studio-menu-catalog';
import { getRetainableStudioMenuEntry, STUDIO_DESTINATION_LIMIT } from '../persistence/studio-destinations';
import { StudioFavorites } from './studio-favorites';
import { useStudioDestinations } from './use-studio-destinations';
import { StudioWorkbenchPanel, StudioWorkbenchProvider } from './studio-workbench-context';
import type { StudioWorkbenchVisibility } from './studio-workbench-context';
import type { StudioPlanDraft } from '../contracts/wave25-studio';
import { getStudioTaskForPanel, industryIntentPanel, isIndustryIntent, isStudioPanelId, isWorldIntent, resolveStudioIntent, STUDIO_PANEL_TITLES, STUDIO_TASKS, trainingBaseUnavailableReason } from '../core/studio-tasks';
import type { StudioCommandAcknowledgement, StudioIntent, StudioPanelId, StudioReturnTarget, StudioScreen, StudioTaskId } from '../core/studio-tasks';
import { StudioContextMenu, StudioInspector, StudioResultCard, StudioSurface } from './studio-surfaces';
import { DevelopmentNavigationProvider, StudioDevelopmentSelectionProvider, StudioCommandFlowProvider, StudioDataSelectionProvider, StudioLaunchSelectionProvider, StudioModelSelectionProvider, StudioResearchApplicationProvider, StudioStaffingSelectionProvider, StudioTaskActionsProvider, StudioEntryTaskProvider, StudioTrainingSelectionProvider } from './studio-interaction-context';
import type { StudioBasicChatDraft, StudioCommandFlow, StudioDataSelection, StudioDevelopmentSelection, StudioTrainingSelection, StudioModelSelection, StudioLaunchSelection, StudioResearchApplicationSelection, StudioStaffingSelection, StudioTaskActions } from './studio-interaction-context';
import { StudioFleetSelectionProvider, StudioIncidentSelectionProvider, StudioTechnologyTrialSelectionProvider, StudioPatentSelectionProvider, StudioIndustrySelectionProvider, StudioWorldSelectionProvider,
  type StudioFleetSelection, type StudioIncidentSelection, type StudioIndustrySelection, type StudioPatentSelection, type StudioTechnologyTrialSelection, type StudioWorldSelection } from './studio-interaction-context';
import { StudioCommandReview } from './studio-command-review';
import { StudioCompanySummary } from './studio-company-summary';
import { getUiCommandPreview } from './command-preview';
import { activeDevelopmentPlan } from '../modules/development-plans';
import { CashCrisisBanner } from './cash-crisis';
import { WorldCrisisNotice } from './world-crisis-notice';
import { WORLD_UNLOCK_RULE, WorldUnlockProgress } from './world-unlock';
import { getCustomerBriefSpotlight } from '../modules/customer-briefs';
import { StudioOpeningJourney } from './studio-opening-journey';
import { CompanyGuide } from './company-guide';
import { StudioMoreNavigation } from './studio-more-nav';
import { StudioDeskContribution, StudioWeeklyWork } from './studio-weekly-work';
import { selectStudioAttention, selectStudioResults } from '../core/studio-results';
import type { StudioAttention, StudioResultTarget } from '../core/studio-results';
import { StudioResultsPanel } from './studio-results';
import type { StudioResultsInbox } from './use-studio-results';
import { TrainingRunProgressView } from './training-insight-views';

type Screen = StudioScreen;
type ViewMode = 'studio' | 'classic';
type ProjectFilter = 'active' | 'blocked' | 'complete';
const PREFERENCE_KEY = 'frontier-lab:studio-preferences:v1';
const PANEL_TITLES = STUDIO_PANEL_TITLES;
const STATION_ART: Record<StudioStationId, { x: number; y: number; label: string; icon: typeof Database }> = {
  data: { x: 28, y: 61, label: 'Data', icon: Database },
  lab: { x: 50, y: 35, label: 'Training', icon: FlaskConical },
  models: { x: 23, y: 29, label: 'Evaluation', icon: ClipboardCheck },
  people: { x: 61, y: 76, label: 'Team', icon: Users },
  compute: { x: 76, y: 40, label: 'Compute', icon: Server },
  product: { x: 85, y: 59, label: 'Release', icon: Rocket },
};
const STUDIO_STATION_POSITIONS: Record<StudioStationId, { x: number; y: number }> = {
  data: { x: 20, y: 60 }, lab: { x: 36, y: 26 }, models: { x: 50, y: 48 },
  people: { x: 61, y: 76 }, compute: { x: 70, y: 29 }, product: { x: 81, y: 55 },
};
const CAMPUS_STATION_POSITIONS: Record<StudioStationId, { x: number; y: number }> = {
  data: { x: 23, y: 65 }, lab: { x: 34, y: 29 }, models: { x: 47, y: 51 },
  people: { x: 52, y: 80 }, compute: { x: 80, y: 39 }, product: { x: 79, y: 65 },
};
const STATUS_LABELS: Record<StudioStatus, string> = { idle: 'Ready', working: 'Working', waiting: 'Waiting', blocked: 'Blocked', complete: 'Complete' };

interface StudioShellProps {
  game: GameState; paused: boolean; speed: 1 | 2 | 5; canAct: boolean; isController: boolean;
  notice: string; saveMessage: string; forceSaveOpen: boolean;
  busyMessage?: string; errorMessage?: string;
  saveKind?: 'waiting' | 'dirty' | 'saving' | 'saved' | 'failed' | 'memory';
  onToggleRunning: () => void; onStep: () => void; onSpeed: (speed: 1 | 2 | 5) => void;
  plannerEpoch: number; onPause: () => void;
  onQueue: (payload: CommandPayload, review?: import('../contracts/offer-results').OfferExpectation) => void;
  onSubmitTask?: (payload: CommandPayload, expectedState?: GameState, review?: import('../contracts/offer-results').OfferExpectation) => Promise<StudioCommandAcknowledgement>;
  onApplyPlan: (draft: StudioPlanDraft, sourceHash: string) => { accepted: boolean; message?: string };
  results?: StudioResultsInbox;
  children: ReactNode;
  decisionControls?: ReactNode;
  decisionRunActive?: boolean;
  onRunToDecision?: () => void;
  oldSaveNotice?: ReactNode;
  /** Take one of the player's queued changes back before next week starts. */
  onWithdraw?: (commandId: string) => void;
  /** Unified section screens; defaults to the shared registry. */
  sectionScreens?: StudioSectionScreenRegistry;
}

function StudioStageJobs({ jobs, render }: { jobs: StudioProject[]; render: (project: StudioProject) => ReactNode }) {
  const [requestedPage, setPage] = useState(0);
  const page = Math.min(requestedPage, Math.max(0, Math.ceil(jobs.length / 2) - 1));
  return <section className="studio-plan-stage-jobs" aria-label="Plan stage jobs"><h4>Stage jobs</h4><WorkspacePager label="Stage jobs" page={page} count={jobs.length} size={2} onChange={setPage} /><div className="studio-project-grid">{jobs.slice(page * 2, page * 2 + 2).map(render)}</div></section>;
}

function Status({ status }: { status: StudioStatus }) {
  const Icon = status === 'complete' ? CheckCircle2 : status === 'blocked' ? LockKeyhole : status === 'working' ? Activity : Circle;
  return <span className={'studio-status status-' + status}><Icon size={12} aria-hidden="true" />{STATUS_LABELS[status]}</span>;
}

/** The scene owns only presentation preferences. All commands, forms and saves remain in FrontierLab. */
export function StudioShell({ game, paused, speed, canAct, isController, notice, saveMessage, forceSaveOpen, busyMessage, errorMessage, saveKind, onToggleRunning, onStep, onSpeed, plannerEpoch, onPause, onQueue, onApplyPlan, onSubmitTask, results, children, decisionControls, decisionRunActive = false, onRunToDecision, oldSaveNotice, onWithdraw, sectionScreens = STUDIO_SECTION_SCREENS }: StudioShellProps) {
  usePanelPrefetch();
  const studio = useMemo(() => getStudioView(game, CONTENT), [game]);
  const resultEntries = useMemo(() => selectStudioResults(game), [game]);
  const extraIssues = useMemo(() => {
    const issues: StudioAttention[] = [];
    if (saveKind === 'failed') issues.push({ key: 'save:failed', title: 'Save needs attention', detail: saveMessage, tone: 'warning', action: { label: 'Open save and recovery', target: { kind: 'save' } } });
    if (!isController && results?.ready) issues.push({ key: 'session:observer', title: 'Another tab controls this lab', detail: 'You can look around, but another tab is running the lab. Open Save to take control here.', tone: 'info', action: { label: 'Open session controls', target: { kind: 'save' } } });
    return selectStudioAttention(game, studio.projects, issues);
  }, [game, studio.projects, saveKind, saveMessage, isController, results?.ready]);
  const [companyRequest,routeCompany]=useState<{key:string;week:number}|null>(null);
  const [releaseId,setReleaseId]=useState('');
  const releaseReport=game.slices.models.reports[releaseId];
  const decisions=needsAttention(game);
  const supplemental=extraIssues.filter(issue=>!decisions.some(d=>d.detail===issue.detail||d.job&&issue.key==='project:'+d.job||issue.key.startsWith('development:')&&d.report));
  const combined:Attention[]=[...decisions,...supplemental.map(i=>({priority:i.tone==='warning'?2:3,title:i.title,detail:i.detail,panel:'lab-projects' as const}))].sort((a,b)=>a.priority-b.priority);
  const priorities = combined.slice(0,3);
  const resultAttention=combined.map((item,i):StudioAttention=>supplemental.find(a=>a.title===item.title&&a.detail===item.detail)??{
    key:'issue:'+i,title:item.title,detail:item.detail,tone:item.priority<=2?'warning':'info',action:{label:'Review',target:{kind:'attention',item}}
  });
  const developmentPlan = useMemo(() => activeDevelopmentPlan(game) ?? Object.values(game.slices.models.developmentPlans ?? {}).filter(plan => plan.companyId===game.playerCompanyId && plan.status === 'review' && !released(game,plan.modelId)).at(-1), [game]);
  const brief = useMemo(() => getCustomerBriefSpotlight(game), [game]);
  const gameView = useMemo(() => getGameView(game, CONTENT), [game]);
  const sections = useMemo(() => getGameSectionVisibility(game, gameView), [game, gameView]);
  const [mode, setMode] = useState<ViewMode>('studio');
  const [screen, setScreen] = useState<Screen>('studio');
  const [panel, setPanel] = useState<StudioPanelId | null>(null);
  // The named task a panel was opened for picks that panel's starting view.
  const [entryTask, setEntryTask] = useState<{ panel: StudioPanelId; task: StudioTaskId } | null>(null);
  const activeEntryTask = entryTask && entryTask.panel === panel ? entryTask.task : null;
  const [submitting, setSubmitting] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [menusOpen, setMenusOpen] = useState(false);
  const [menuQuery, setMenuQuery] = useState('');
  const [menuWorkspace, setMenuWorkspace] = useState<NonNullable<StudioMenuFilter['workspace']>>('all');
  const { favoriteIds, recentIds, toggleFavorite, unpinFavorite, recordVisit } = useStudioDestinations();
  const [resultActionError, setResultActionError] = useState('');
  const [commandError, setCommandError] = useState('');
  // Results is the only presentation that covers the workspace.
  const surfaceModal = resultsOpen;
  const [modelSelection, setModelSelection] = useState<StudioModelSelection | null>(null);
  const [industrySelection, setIndustrySelection] = useState<StudioIndustrySelection | null>(null);
  const [worldSelection, setWorldSelection] = useState<StudioWorldSelection | null>(null);
  const [technologyTrialSelection, setTechnologyTrialSelection] = useState<StudioTechnologyTrialSelection | null>(null);
  const [patentSelection, setPatentSelection] = useState<StudioPatentSelection | null>(null);
  const [fleetSelection, setFleetSelection] = useState<StudioFleetSelection | null>(null);
  const [incidentSelection, setIncidentSelection] = useState<StudioIncidentSelection | null>(null);
  const [dataSelection, setDataSelection] = useState<StudioDataSelection | null>(null);
  const [trainingSelection, setTrainingSelection] = useState<StudioTrainingSelection | null>(null);
  const [developmentSelection, setDevelopmentSelection] = useState<StudioDevelopmentSelection | null>(null);
  const modelWorkspace = useModelWorkspace();
  const [modelDraftEpoch, setModelDraftEpoch] = useState(0);
  const [launchSelection, setLaunchSelection] = useState<StudioLaunchSelection | null>(null);
  const [staffingSelection, setStaffingSelection] = useState<StudioStaffingSelection | null>(null);
  const [researchApplicationSelection, setResearchApplicationSelection] = useState<StudioResearchApplicationSelection | null>(null);
  const [accreditationSelection, setAccreditationSelection] = useState<{ intentId: number; experimentId: string }>();
  const resultsReturnFocusRef = useRef<HTMLElement | null>(null);
  const [journeyFocus, setJourneyFocus] = useState<StudioJourneyFocus>({});
  const journey = useMemo(() => getStudioJourney(game, journeyFocus, studio.projects), [game, journeyFocus, studio.projects]);
  const [inspectedProjectId, setInspectedProjectId] = useState<string | null>(null);
  const [navigationMessage, setNavigationMessage] = useState('');
  // Every navigation into a section is a new request for a registered section
  // screen, carrying the deep-link intent that caused it, if any.
  const [sectionRequest, setSectionRequest] = useState<{ marketView?:import('./global-markets').MarketView; automation?:boolean; focusOffer?:string; region?:import('../contracts/expansion').Region; id: number; intent: StudioIntent | null }>({ id: 0, intent: null });
  const pendingSectionIntent = useRef<StudioIntent | null>(null);
  const requestSection = useCallback(() => {
    const intent = pendingSectionIntent.current;
    pendingSectionIntent.current = null;
    setSectionRequest(previous => ({ id: previous.id + 1, intent }));
  }, []);
  const nextIntentId = useRef(1);
  const inFlight = useRef<object | null>(null);
  // Only an explicit reset remounts a retained form with empty choices.
  const draftGenerations = useMemo<Record<string, number>>(() => ({
    'lab-projects': modelDraftEpoch, 'development-plans': modelDraftEpoch,
  }), [modelDraftEpoch]);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [sound, setSound] = useState(false);
  const [sceneVisible, setSceneVisible] = useState(true);
  const [prefsReady, setPrefsReady] = useState(false);
  const initialCapacityRoute = useRef(false);
  const initialNavigationIntent = useRef<StudioIntent | null>(null);
  const [pinned, setPinned] = useState<string[]>([]);
  const [projectFilter, setProjectFilter] = useState<ProjectFilter>('active');
  const [queueView, setQueueView] = useState<'jobs' | 'plans' | 'queued'>('jobs');
  const [queuedPage, setQueuedPage] = useState(0);
  const [projectPages, setProjectPages] = useState<Record<string, number>>({});
  const [projectTab, setProjectTab] = useState<'work' | 'plan'>('work');
  const currentMenuId = getStudioActiveMenuResult(screen, panel, { queueView: projectTab === 'work' ? queueView : undefined, activeTask: activeEntryTask })?.id;
  const currentMenuEntry = currentMenuId ? getRetainableStudioMenuEntry(currentMenuId) : undefined;
  const currentDestinationLocked = !!(panel && getStudioPanelLock(panel, sections));
  const lastMenuVisit = useRef(currentMenuId);
  const workspaceVisits = useRef<{ epoch: number; targets: Partial<Record<Screen, StudioReturnTarget>> }>({ epoch: plannerEpoch, targets: {} });
  const [completion, setCompletion] = useState('');
  const inspectorRef = useRef<HTMLElement>(null);
  const shellRef = useRef<HTMLElement>(null);
  useStudioDesktopLayout(shellRef, `${mode}:${screen}:${panel ?? ''}:${surfaceModal}`);
  useStudioScrollMemory(shellRef, plannerEpoch);
  const headerRef = useRef<HTMLElement>(null);
  const chromeRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const menuReturnFocusRef = useRef<HTMLElement | null>(null);
  const menuReturnScrollRef = useRef({ top: 0, left: 0 });
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const focusRequested = useRef(false);
  const lastFocusedIntent = useRef(0);
  const focusIntentId = Math.max(0, ...[modelSelection, industrySelection, worldSelection, technologyTrialSelection, patentSelection,
    fleetSelection, incidentSelection, dataSelection, trainingSelection, developmentSelection, launchSelection, staffingSelection, researchApplicationSelection]
    .map(selection => selection?.intentId ?? 0));
  const previousAnnouncement = useRef<number | null>(null);
  const soundRef = useRef<AudioContext | null>(null);
  const [sceneFailed, setSceneFailed] = useState(false);
  const busy = !!busyMessage;
  // A section with a registered unified screen replaces its member panels.
  const location = getStudioWorkspaceLocation(screen, panel, { projectTab, queueView: projectTab === 'work' ? queueView : undefined, activeTask: activeEntryTask });
  const SectionScreen = getStudioSectionScreen(sectionScreens, location.section, mode);
  const sectionScreenId = SectionScreen && !resultsOpen && !menusOpen ? location.section?.id : undefined;
  const workbenchVisibility = useMemo<StudioWorkbenchVisibility>(() => ({
    mode, panel: resultsOpen || menusOpen || sectionScreenId ? null : panel, epoch: plannerEpoch, draftGenerations,
    standalone: resultsOpen || menusOpen || sectionScreenId ? null : panel === null && screen === 'research' ? 'research-tree'
      : panel === 'capacity' || panel === null && screen === 'projects' && projectTab === 'plan' ? 'planner' : null,
  }), [mode, panel, screen, projectTab, plannerEpoch, draftGenerations, resultsOpen, menusOpen, sectionScreenId]);

  // Keep the sidebar below the real header even when a mature company's large
  // balances or enlarged text make a metric wrap. This is presentation only.
  useEffect(() => {
    const header = headerRef.current;
    const shell = shellRef.current;
    const sidebar = sidebarRef.current;
    const chrome = chromeRef.current;
    const documentRoot = document.documentElement;
    if (!header || !shell || !sidebar || typeof ResizeObserver === 'undefined') return;
    const syncHeader = () => {
      const viewport = window.visualViewport;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      // All menus replaces the workspace navigation, so it can use compact
      // chrome to fit the search box and an active result at high browser zoom.
      shell.dataset.studioShortViewport = String(viewportHeight < (menusOpen ? 620 : 480));
      const height = Math.ceil(header.getBoundingClientRect().height);
      if (height > 0) {
        shell.style.setProperty('--studio-measured-header-height', `${height}px`);
        documentRoot.style.setProperty('--studio-measured-header-height', `${height}px`);
      }
      // Compact headers are fixed and therefore absent from the chrome's flow
      // height. Keep both the header and decision feedback above a docked page.
      const fixedHeaderHeight = window.getComputedStyle(header).position === 'fixed' ? height : 0;
      const chromeHeight = chrome ? Math.ceil(chrome.getBoundingClientRect().height) + fixedHeaderHeight : height;
      if (chromeHeight > 0) {
        shell.style.setProperty('--studio-measured-chrome-height', `${chromeHeight}px`);
        documentRoot.style.setProperty('--studio-measured-chrome-height', `${chromeHeight}px`);
      }
      const sidebarHeight = Math.ceil(sidebar.getBoundingClientRect().height);
      if (sidebarHeight > 0) {
        shell.style.setProperty('--studio-measured-sidebar-height', `${sidebarHeight}px`);
        documentRoot.style.setProperty('--studio-measured-sidebar-height', `${sidebarHeight}px`);
      }
      shell.style.setProperty('--studio-visual-viewport-top', `${viewport?.offsetTop ?? 0}px`);
      shell.style.setProperty('--studio-visual-viewport-bottom', `${Math.max(0, window.innerHeight - (viewport?.offsetTop ?? 0) - viewportHeight)}px`);
    };
    syncHeader();
    const observer = new ResizeObserver(syncHeader);
    observer.observe(header);
    observer.observe(sidebar);
    if (chrome) observer.observe(chrome);
    window.addEventListener('resize', syncHeader);
    window.visualViewport?.addEventListener('resize', syncHeader);
    window.visualViewport?.addEventListener('scroll', syncHeader);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncHeader);
      window.visualViewport?.removeEventListener('resize', syncHeader);
      window.visualViewport?.removeEventListener('scroll', syncHeader);
      documentRoot.style.removeProperty('--studio-measured-header-height');
      documentRoot.style.removeProperty('--studio-measured-chrome-height');
      documentRoot.style.removeProperty('--studio-measured-sidebar-height');
    };
  }, [mode, menusOpen]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let stored: Record<string, unknown> = {};
    try { stored = JSON.parse(localStorage.getItem(PREFERENCE_KEY) ?? '{}') ?? {}; } catch { /* Visual preferences are optional. */ }
    setMode(stored.mode === 'classic' ? 'classic' : 'studio');
    setReducedMotion(typeof stored.reducedMotion === 'boolean' ? stored.reducedMotion : media.matches);
    setSound(stored.sound === true);
    setSceneVisible(stored.sceneVisible !== false);
    setPinned(Array.isArray(stored.pinned) ? stored.pinned.filter((id): id is string => typeof id === 'string').slice(0, 4) : []);
    const initialTarget = resolveStudioHash(window.location.hash);
    if(initialTarget?.marketRegion)setSectionRequest(previous=>({...previous,region:initialTarget.marketRegion}));
    if (initialTarget) { setPanel(initialTarget.panel); setScreen(initialTarget.screen); initialCapacityRoute.current = initialTarget.panel === 'capacity'; initialNavigationIntent.current = initialTarget.intent ?? null; }
    setPrefsReady(true);
    const onPreferenceChange = (event: MediaQueryListEvent) => { if (event.matches) setReducedMotion(true); };
    media.addEventListener('change', onPreferenceChange);
    return () => media.removeEventListener('change', onPreferenceChange);
  }, []);

  useEffect(() => {
    setEntryTask(null); setSubmitting(false); inFlight.current = null;
    setModelSelection(null); setDataSelection(null); setTrainingSelection(null); setDevelopmentSelection(null); setLaunchSelection(null);
    setFleetSelection(null); setIncidentSelection(null); setTechnologyTrialSelection(null); setPatentSelection(null); setIndustrySelection(null); setWorldSelection(null);
    setStaffingSelection(null); setResultsOpen(false); setMenusOpen(false); setMenuQuery(''); setMenuWorkspace('all');
    setResearchApplicationSelection(null); setAccreditationSelection(undefined);
    setResultActionError(''); setCommandError(''); setCompletion(''); previousAnnouncement.current = null;
    setJourneyFocus({}); setInspectedProjectId(null); setNavigationMessage('');
  }, [plannerEpoch]);

  // Sidebar navigation returns to the last ordinary section in each workspace.
  // This presentation history belongs to one company only.
  function rememberWorkspaceSection() {
    if (workspaceVisits.current.epoch !== plannerEpoch) {
      workspaceVisits.current = { epoch: plannerEpoch, targets: {} };
      return;
    }
    if (forceSaveOpen || menusOpen || resultsOpen) return;
    const canonical = getStudioScreenTarget(screen).screen;
    if (canonical === 'studio' || canonical === 'save') return;
    workspaceVisits.current.targets[canonical] = { screen: canonical, panel, projectTab };
  }

  useEffect(rememberWorkspaceSection, [screen, panel, projectTab, plannerEpoch, forceSaveOpen, menusOpen, resultsOpen]);

  useEffect(() => {
    if (mode !== 'studio' || forceSaveOpen || menusOpen || surfaceModal || currentDestinationLocked) return;
    if (lastMenuVisit.current === currentMenuId) return;
    lastMenuVisit.current = currentMenuId;
    // The shell can return Home during startup, save recovery or panel dismissal.
    // Explicit Home navigation records its visit in selectScreen.
    if (currentMenuId && currentMenuId !== 'screen:studio') recordVisit(currentMenuId);
  }, [mode, forceSaveOpen, menusOpen, surfaceModal, currentDestinationLocked, currentMenuId, recordVisit]);

  useEffect(() => {
    if (!prefsReady) return;
    try { localStorage.setItem(PREFERENCE_KEY, JSON.stringify({ mode, reducedMotion, sound, sceneVisible, pinned })); } catch { /* Playing still works without preference storage. */ }
  }, [mode, reducedMotion, sound, sceneVisible, pinned, prefsReady]);

  /** Capacity is the one place compute is rented and allocated (the old weekly planner). */
  const openPlannerWithContext = useCallback(() => {
    if (forceSaveOpen || busy || inFlight.current) return;
    setMenusOpen(false); setResultsOpen(false); setResultActionError('');
    setInspectedProjectId(null); setNavigationMessage(''); setCommandError(''); setEntryTask(null);
    onPause(); setScreen('operations'); setPanel('capacity'); requestSection();
    requestAnimationFrame(() => { inspectorRef.current?.focus({ preventScroll: true }); shellRef.current?.querySelector<HTMLElement>('.studio-play-area')?.scrollTo({ top: 0, behavior: 'auto' }); window.scrollTo({ top: 0, behavior: 'auto' }); });
  }, [forceSaveOpen, busy, onPause, requestSection]);

  useEffect(() => {
    if (!prefsReady || !initialCapacityRoute.current) return;
    initialCapacityRoute.current = false;
    if (forceSaveOpen) return;
    onPause();
  }, [prefsReady, forceSaveOpen, onPause]);

  /** The Discoveries screen receives the discovery to open as its intent. */
  function selectResearch(researchId: string) {
    pendingSectionIntent.current = { kind: 'research-method', researchId };
  }

  function openResearchTree(focusId?: 'research-tree-details') {
    if (forceSaveOpen || submitting) return;
    setEntryTask(null);
    setMenusOpen(false); setResultsOpen(false); setResultActionError(''); setNavigationMessage(''); setScreen('research'); setPanel(null); requestSection();
    requestAnimationFrame(() => {
      const target = document.getElementById(focusId ?? 'studio-research-tree');
      target?.focus({ preventScroll: true });
      if (focusId) target?.scrollIntoView({ block: 'start', behavior: 'auto' });
      else { shellRef.current?.querySelector<HTMLElement>('.studio-play-area')?.scrollTo({ top: 0, behavior: 'auto' }); window.scrollTo({ top: 0, behavior: 'auto' }); }
    });
  }

  /** `exact` opens the named panel itself, even where its menu route lands
   * elsewhere (Development plans' menu route opens the work queue's plans). */
  const openPanel = useCallback((id: string, _legacyScreen?: Screen, exact = false) => {
    if (!isStudioPanelId(id) || submitting) return;
    if (forceSaveOpen && id !== 'save') return;
    if (id === 'research') { openResearchTree(); return; }
    if (id === 'capacity') { openPlannerWithContext(); return; }
    const destination: StudioReturnTarget = id === 'development-plans' && !exact
      ? { screen: 'projects', panel: null, projectTab: 'work' }
      : { screen: getStudioDestinationForPanel(id), panel: id, projectTab };
    setInspectedProjectId(null); setNavigationMessage(''); setEntryTask(null);
    setMenusOpen(false); setResultsOpen(false); setResultActionError(''); setCommandError('');
    if (!panel || !inspectorRef.current?.contains(document.activeElement)) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    focusRequested.current = true;
    setScreen(destination.screen);
    setPanel(destination.panel);
    requestSection();
    if (id === 'development-plans' && !exact) {
      setProjectTab('work');
      setQueueView('plans');
      const plans = developmentPlanCounts(game);
      setProjectFilter(plans.active > 0 || plans.complete === 0 ? 'active' : 'complete');
    }
  }, [panel, forceSaveOpen, submitting, projectTab, openPlannerWithContext, game, requestSection]);

  function openResearchApplication(researchId: 'R1B' | 'R8B', modelId?: string, productId?: string) {
    const target = getResearchApplicationNavigation(game, researchId, nextIntentId.current++, modelId, productId);
    setResearchApplicationSelection(target.selection);
    openPanel(target.panelId, 'research');
  }

  const closePanel = useCallback(() => {
    if (forceSaveOpen) return;
    setPanel(null);
    setInspectedProjectId(null); setNavigationMessage('');
    if (screen !== 'studio' && screen !== 'projects' && screen !== 'research') setScreen('studio');
    requestAnimationFrame(() => {
      const target = returnFocusRef.current;
      if (target?.isConnected && target.getClientRects().length) target.focus();
      else if (screen === 'research') document.getElementById('studio-research-tree')?.focus();
      else document.querySelector<HTMLButtonElement>('.studio-brand')?.focus();
    });
  }, [screen, forceSaveOpen]);

  useEffect(() => {
    if ((panel || inspectedProjectId) && mode === 'studio' && focusRequested.current) {
      focusRequested.current = false;
      const exact = focusIntentId > lastFocusedIntent.current;
      lastFocusedIntent.current = focusIntentId;
      const id = requestAnimationFrame(() => {
        const inspector = inspectorRef.current;
        const details = exact && inspector?.querySelectorAll<HTMLElement>('[data-workspace-part="detail"], #inspect-model');
        const target = details ? Array.from(details).find(isStudioFocusTarget) : undefined;
        focusStudioTarget(target ?? inspector, 'start');
      });
      return () => cancelAnimationFrame(id);
    }
  }, [panel, mode, screen, inspectedProjectId, focusIntentId]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && mode === 'studio' && !surfaceModal && !menusOpen && (panel || inspectedProjectId)) { event.preventDefault(); closePanel(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [mode, panel, closePanel, surfaceModal, menusOpen, inspectedProjectId]);

  useEffect(() => { if (forceSaveOpen) { setResultsOpen(false); setPanel('save'); setScreen('save'); } }, [forceSaveOpen]);

  useEffect(() => {
    const announcement = results?.announcement;
    if (results?.ready && announcement && previousAnnouncement.current !== announcement.id) {
      previousAnnouncement.current = announcement.id;
      const completed = resultEntries.filter(result => announcement.keys.includes(result.key));
      if (completed.length) {
        setCompletion(completed.length === 1 ? completed[0].title : completed.length + ' new outcomes');
        if (sound && soundRef.current?.state === 'running') {
          const context = soundRef.current, gain = context.createGain(), oscillator = context.createOscillator();
          oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(660, context.currentTime);
          oscillator.frequency.setValueAtTime(880, context.currentTime + 0.08);
          gain.gain.setValueAtTime(0.025, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.24);
          oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.25);
        }
      }
    }
  }, [results?.announcement, results?.ready, resultEntries, sound]);

  useEffect(() => { if (completion) { const timer = window.setTimeout(() => setCompletion(''), 4000); return () => window.clearTimeout(timer); } }, [completion]);
  useEffect(() => () => { void soundRef.current?.close(); }, []);

  function toggleSound() {
    if (!sound) {
      try { soundRef.current ??= new AudioContext(); void soundRef.current.resume(); } catch { return; }
    }
    setSound(!sound);
  }

  function activateSound() {
    if (!sound) return;
    try { soundRef.current ??= new AudioContext(); void soundRef.current.resume(); } catch { /* Sound never gates simulation. */ }
  }

  function openResults() {
    if (forceSaveOpen || busy || inFlight.current) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    resultsReturnFocusRef.current = menusOpen ? menuReturnFocusRef.current ?? shellRef.current?.querySelector<HTMLButtonElement>('.studio-all-menus-toggle') ?? null : active;
    if (mode === 'studio') recordVisit('utility:results');
    setMenusOpen(false); setResultActionError(''); setResultsOpen(true);
  }

  function closeResults() { setResultsOpen(false); setResultActionError(''); }

  function openMenus() {
    if (forceSaveOpen || busy || inFlight.current) return;
    const active = document.activeElement;
    menuReturnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    menuReturnScrollRef.current = { top: window.scrollY, left: window.scrollX };
    setResultsOpen(false); setResultActionError(''); setMenusOpen(true);
  }

  function closeMenus() {
    setMenusOpen(false);
    requestAnimationFrame(() => {
      // Hiding the workspace can clamp document scroll on a compact viewport.
      // The retained desktop content panes restore their own scroll positions.
      const savedScroll = menuReturnScrollRef.current;
      if (savedScroll.top !== window.scrollY || savedScroll.left !== window.scrollX) window.scrollTo({ ...savedScroll, behavior: 'instant' });
      const target = menuReturnFocusRef.current;
      if (isStudioFocusTarget(target)) target.focus({ preventScroll: true });
      else focusStudioTarget(shellRef.current?.querySelector<HTMLButtonElement>('.studio-all-menus-toggle'));
    });
  }

  useEffect(() => {
    if (forceSaveOpen) setMenusOpen(false);
    const navigate = (event: KeyboardEvent) => {
      if (mode !== 'studio' || event.defaultPrevented || event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (menusOpen) closeMenus(); else openMenus();
      } else if (menusOpen && event.key === 'Escape') {
        event.preventDefault(); closeMenus();
      }
    };
    window.addEventListener('keydown', navigate);
    return () => window.removeEventListener('keydown', navigate);
  }, [mode, menusOpen, forceSaveOpen, busy]);

  function resultUnavailable() {
    setResultActionError('This result is no longer available. Choose another result from the list.');
  }

  function revealClassicPanel(id: string) {
    if (mode !== 'classic') return;
    requestAnimationFrame(() => {
      const element = document.getElementById(id);
      element?.scrollIntoView({ block: 'start', behavior: 'auto' });
      element?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)')?.focus({ preventScroll: true });
    });
  }

  function openResultTask(taskId: StudioTaskId, intent: StudioIntent) {
    openTask(taskId, intent);
    revealClassicPanel(STUDIO_TASKS[taskId].owner);
  }

  function openNavigationIntent(intent: StudioIntent) {
    if (busy || forceSaveOpen || inFlight.current) return;
    const resolved = resolveStudioIntent(game, intent);
    if (!resolved.ok) { showUnavailableTarget(resolved.reason, intent); return; }
    // The navigation below hands this intent to a registered section screen;
    // an intent that opens no section is dropped once this handler finishes.
    pendingSectionIntent.current = intent;
    queueMicrotask(() => { pendingSectionIntent.current = null; });
    if (intent.kind === 'world-design') {
      const jurisdictionId = JURISDICTION_IDS.find(id => id === intent.jurisdictionId);
      if (!jurisdictionId || game.slices.world.unlockedWeek === null) {
        openPanel('world-governments'); return;
      }
      const jurisdiction = game.slices.world.governance.jurisdictions[jurisdictionId];
      const tier = Math.max(1, jurisdiction.level, jurisdiction.proposal?.level ?? 0) as 1 | 2;
      setTrainingSelection({ intentId: nextIntentId.current++, designer: 'custom', governanceTarget: {
        jurisdiction: JURISDICTIONS[jurisdictionId].name, tier, alignmentBps: AI_LAWS[tier].minAlignmentBps, robustnessBps: AI_LAWS[tier].minRobustnessBps,
      } });
      openPanel('lab-projects'); revealClassicPanel('lab-projects');
    } else if (intent.kind === 'world-audit') {
      setModelSelection({ intentId: nextIntentId.current++, modelId: intent.modelId, suiteId: 'character-audit-1' });
      openPanel('models'); revealClassicPanel('models');
    } else if (isWorldIntent(intent)) {
      setWorldSelection({ ...intent, intentId: nextIntentId.current++ });
      openPanel(resolved.panel); revealClassicPanel(resolved.panel);
    } else if (isIndustryIntent(intent)) {
      setIndustrySelection({ ...intent, intentId: nextIntentId.current++ });
      // The factory sandbox is the qualification test on the fab automation slot.
      if (intent.kind === 'industry-sandbox') setFleetSelection({ kind: 'slot', slotId: 'fabs.automation', intentId: nextIntentId.current++ });
      openPanel(resolved.panel); revealClassicPanel(resolved.panel);
    } else if (intent.kind === 'panel') {
      if (intent.panel === 'research') openResearchTree();
      else if (intent.panel === 'rival-intelligence') openNavigationIntent({ kind: 'world-intelligence' });
      else { openPanel(intent.panel); revealClassicPanel(intent.panel); }
    } else if (intent.kind === 'data') {
      setDataSelection({ intentId: nextIntentId.current++, packetId: intent.packetId });
      openPanel('data'); revealClassicPanel('data');
    } else if (intent.kind === 'research-era') {
      if (mode === 'classic') setMode('studio');
      openResearchTree();
    } else if (intent.kind === 'research-method') {
      if (mode === 'classic') setMode('studio');
      openResearchMethod(intent.researchId);
    } else if (intent.kind === 'technology-trial') {
      setTechnologyTrialSelection({ ...intent, intentId: nextIntentId.current++ });
      if (mode === 'classic') setMode('studio');
      openPanel('sandboxes-trials');
    } else if (intent.kind === 'patent') {
      setPatentSelection({ ...intent, intentId: nextIntentId.current++ });
      openPanel('patents-licensing'); revealClassicPanel('patents-licensing');
    } else if (intent.kind === 'frontier-evaluation') {
      const models = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && !model.scenarioStart);
      models.sort((a, b) => eraSizingForModel(b) - eraSizingForModel(a) || (b.createdWeek ?? 0) - (a.createdWeek ?? 0));
      setModelSelection({ intentId: nextIntentId.current++, modelId: models[0]?.id ?? null, suiteId: 'frontier-capability-1' });
      openPanel('models'); revealClassicPanel('models');
    } else if (intent.kind === 'era-sized-training') {
      setTrainingSelection({ intentId: nextIntentId.current++, eraSized: intent.era });
      openPanel('lab-projects'); revealClassicPanel('lab-projects');
    } else if (intent.kind === 'slot' || intent.kind === 'fleet-model') {
      setFleetSelection({ ...intent, intentId: nextIntentId.current++ });
      openPanel('fleet'); revealClassicPanel('fleet');
    } else if (intent.kind === 'incident') {
      setIncidentSelection({ incidentId: intent.incidentId, intentId: nextIntentId.current++ });
      openPanel('public-trust'); revealClassicPanel('public-trust');
    } else if (intent.kind === 'slot-comparison' || intent.kind === 'slot-application') {
      setFleetSelection({ ...intent, intentId: nextIntentId.current++ });
      openPanel(resolved.panel); revealClassicPanel(resolved.panel);
    } else if (intent.kind === 'slot-training') {
      if (canAct) modelWorkspace?.setDevelopmentGoal({ kind: 'slot-fit', id: intent.slotId });
      openPanel('lab-projects'); revealClassicPanel('lab-projects');
    } else if (intent.kind === 'calibration-training') {
      setTrainingSelection({ intentId: nextIntentId.current++, guidedRecipeId: 'calibration-curriculum' });
      openPanel('lab-projects'); revealClassicPanel('lab-projects');
    } else if (intent.kind === 'product-replacement') {
      setLaunchSelection({ intentId: nextIntentId.current++, modelId: null, productKind: intent.productKind, productId: intent.productId });
      openPanel(resolved.panel); revealClassicPanel(resolved.panel);
    } else if (intent.kind === 'report') {
      openEntity(intent); revealClassicPanel('models');
    } else if (resolved.task) openResultTask(resolved.task, intent);
  }

  useEffect(() => {
    if (!prefsReady || !initialNavigationIntent.current || forceSaveOpen || busy) return;
    const intent = initialNavigationIntent.current;
    initialNavigationIntent.current = null;
    openNavigationIntent(intent);
  }, [prefsReady, forceSaveOpen, busy]);

  /** A discovery's "use it" link: deep links keep their exact target, and a
   * design discovery preselects itself in the model designer. */
  function openResearchPanel(panelId: string, researchId?: string) {
    const target = resolveStudioHash(panelId);
    if (target?.intent) { openNavigationIntent(target.intent); return; }
    if (researchId === 'R1B' || researchId === 'R8B') { openResearchApplication(researchId); return; }
    const selection = createResearchTrainingSelection(panelId, researchId, nextIntentId.current);
    if (selection) { nextIntentId.current++; setTrainingSelection(selection); }
    openPanel(panelId, 'research');
  }

  useEffect(() => {
    const followHash = () => {
      const target = resolveStudioHash(window.location.hash);
      if(target?.marketRegion&&!forceSaveOpen&&!submitting){openMarkets(target.marketRegion);return;}
      if (!target || forceSaveOpen || submitting) return;
      if (target.intent) openNavigationIntent(target.intent);
      else if (target.screen === 'research' && target.panel === null) openResearchTree();
      else if (window.location.hash === '#development-plans') openPanel('development-plans');
      else if (target.panel) openPanel(target.panel);
      else { setEntryTask(null); setScreen(target.screen); setPanel(null); if (target.screen === 'projects') setProjectTab('work'); }
    };
    window.addEventListener('hashchange', followHash);
    return () => window.removeEventListener('hashchange', followHash);
  }, [openPanel, forceSaveOpen, submitting]);

  function navigateMenuTarget(target: StudioMenuTarget) {
    if (forceSaveOpen || busy || inFlight.current) return;
    const destination = target.kind === 'panel' ? target.panel : target.kind === 'task' ? STUDIO_TASKS[target.task].owner : null;
    if (menusOpen && (!destination || destination === 'planner' || !getStudioPanelLock(destination, sections))) {
      setMenuQuery(''); setMenuWorkspace('all');
    }
    setMenusOpen(false);
    if (target.kind === 'utility') {
      if (target.utility === 'results') openResults();
      else viewQueuedDecision();
    } else if (target.kind === 'screen') selectScreen(target.screen);
    else if (target.kind === 'data-catalog') openTrainingDataLibrary();
    else if (target.kind === 'operational-logs') openTrainingDataLibrary('slot');
    else if (target.kind === 'panel' && target.market) openMarkets(target.market,target.marketView);
    else if (target.kind === 'panel' && target.panel === 'compute') openPlanner();
    else if (target.kind === 'panel' && target.panel === 'rival-intelligence') openNavigationIntent({ kind: 'world-intelligence' });
    else if (target.kind === 'panel') openPanel(target.panel);
    else openNamedTask(target.task);
  }

  function followResult(target: StudioResultTarget) {
    if (busy || forceSaveOpen || inFlight.current) return;
    if(target.kind==='attention'){closeResults();resolveAttention(target.item);return;}
    if (target.kind === 'intent') {
      const resolved = resolveStudioIntent(game, target.intent);
      if (!resolved.ok) { setResultActionError(resolved.reason); return; }
      closeResults();
      if (target.intent.kind === 'training-result' || target.intent.kind === 'model') openResultTask('evaluate-model', target.intent);
      else if (target.intent.kind === 'report') { openEntity(target.intent); revealClassicPanel('models'); }
      else if (isIndustryIntent(target.intent) || isWorldIntent(target.intent)) openNavigationIntent(target.intent);
      else if (target.intent.kind === 'research-era' || target.intent.kind === 'research-method' || target.intent.kind === 'technology-trial'
        || target.intent.kind === 'patent' || target.intent.kind === 'frontier-evaluation' || target.intent.kind === 'era-sized-training') openNavigationIntent(target.intent);
      else if (target.intent.kind === 'slot' || target.intent.kind === 'fleet-model' || target.intent.kind === 'incident') openNavigationIntent(target.intent);
      else if (resolved.task) openResultTask(resolved.task, target.intent);
      else if (resolved.panel !== 'planner') { openPanel(resolved.panel); revealClassicPanel(resolved.panel); }
      return;
    }
    if (target.kind === 'research') {
      const project = game.slices.research.projects[target.projectId];
      if (project?.companyId !== game.playerCompanyId || project.researchId !== target.researchId || !CONTENT.research.some(item => item.id === target.researchId)) { resultUnavailable(); return; }
      selectResearch(target.researchId);
      closeResults();
      // Research's exact detail lives in the Studio tree, which is also the
      // named destination for a Classic inbox follow-up.
      if (mode === 'classic') setMode('studio');
      openResearchTree();
      return;
    }
    if (target.kind === 'staff') {
      if (target.staffId && game.slices.company.staff[target.staffId]?.companyId !== game.playerCompanyId) { resultUnavailable(); return; }
      if (mode === 'classic') setMode('studio');
      closeResults(); assignStaff(target.staffId); return;
    }
    if (target.kind === 'save') { closeResults(); openPanel('save', 'save'); revealClassicPanel('save'); return; }
    const projectId = target.kind === 'product' ? target.deploymentId : target.projectId;
    const project = projectId ? studio.projects.find(item => item.id === projectId) : undefined;
    if (projectId && !project) { resultUnavailable(); return; }
    if (target.kind === 'product') {
      const deployment = game.slices.products.deployments[target.deploymentId], product = game.slices.products.offers[target.productId];
      if (deployment?.companyId !== game.playerCompanyId || deployment.productId !== target.productId || deployment.modelId !== target.modelId
        || product?.companyId !== game.playerCompanyId || product.deploymentId !== deployment.id) { resultUnavailable(); return; }
    }
    closeResults();
    if (target.kind === 'resources') {
      openPlannerWithContext();
      if (mode === 'classic') setMode('studio');
    } else if (project) {
      inspectProject(project); setScreen('projects'); setProjectTab('work');
      if (mode === 'classic') setMode('studio');
    }
  }

  function selectWorkspace(next: Screen) {
    const canonical = getStudioScreenTarget(next).screen;
    const remembered = workspaceVisits.current.epoch === plannerEpoch ? workspaceVisits.current.targets[canonical] : undefined;
    selectScreen(next, remembered);
  }

  function selectScreen(next: Screen, remembered?: StudioReturnTarget) {
    if (forceSaveOpen && next !== 'save' || submitting) return;
    const target = remembered ?? getStudioScreenTarget(next);
    if (mode === 'studio' && target.screen === 'studio') recordVisit('screen:studio');
    setEntryTask(null);
    if (target.panel === 'capacity') onPause();
    setMenusOpen(false); setResultsOpen(false); setResultActionError(''); setCommandError(''); setInspectedProjectId(null); setNavigationMessage(''); setScreen(target.screen); setPanel(target.panel); requestSection();
    if (target.screen === 'projects') setProjectTab(remembered?.projectTab ?? 'work');
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(target.panel ? '#studio-inspector' : target.screen === 'research' ? '#studio-research-tree' : target.screen === 'projects' ? '#studio-project-board' : '.studio-brand')?.focus({ preventScroll: true });
      shellRef.current?.querySelector<HTMLElement>('.studio-play-area')?.scrollTo({ top: 0, behavior: 'auto' });
      window.scrollTo({ top: 0, behavior: 'auto' });
    });
  }

  function openResearchMethod(researchId: string) {
    if (forceSaveOpen || busy || inFlight.current) return;
    const target = getResearchMethodNavigation(game, sections, researchId);
    if (target.kind === 'unavailable') { setNavigationMessage(target.reason); return; }
    selectResearch(researchId);
    if (mode === 'classic') setMode('studio');
    onPause();
    openResearchTree(target.focusId);
  }

  function openModelDesigner() {
    if (forceSaveOpen || busy || inFlight.current) return;
    setTrainingSelection({ intentId: nextIntentId.current++, designer: 'custom' });
    openResultTask('train-model', { kind: 'task', task: 'train-model' });
  }

  function delegateTraining(training: DevelopmentTrainingOrder, project?: DevelopmentProjectDraft) {
    if (forceSaveOpen || busy || inFlight.current) return;
    setDevelopmentSelection({ intentId: nextIntentId.current++, blueprint: {
      id: 'current-design', name: project?.name ?? training.modelDesign?.name ?? 'Delegated training',
      training: structuredClone(training), suiteId: project?.suiteId ?? recommendedDesignEvaluation(training).suiteId,
    }, ...(project ? { project: structuredClone(project) } : {}) });
    openResultTask('development-plan', { kind: 'task', task: 'development-plan' });
  }

  function editTraining(blueprint: ModelBlueprint, project?: DevelopmentProjectDraft) {
    if (forceSaveOpen || busy || inFlight.current) return;
    setTrainingSelection({ intentId: nextIntentId.current++, blueprint: structuredClone(blueprint), ...(project ? { project: structuredClone(project) } : {}) });
    openResultTask('train-model', { kind: 'task', task: 'train-model' });
  }

  function resetModelDesign() {
    modelWorkspace?.setDraft('manual', null); modelWorkspace?.setDraft('delegated', null);
    modelWorkspace?.setDevelopmentGoal(null); setTrainingSelection(null); setDevelopmentSelection(null);
    setModelDraftEpoch(value => value + 1);
  }

  function openPlanner() { openPlannerWithContext(); }

  function openLaunchCapacity(offerDraft: StudioBasicChatDraft, modelId: string | null, reportId?: string) {
    if (forceSaveOpen || busy || inFlight.current) return;
    setLaunchSelection({ intentId: nextIntentId.current++, productKind: 'basic-chat', modelId, reportId, offerDraft });
    openPlanner();
  }

  function applyReturnTarget(target: StudioReturnTarget) {
    setScreen(target.panel ? getStudioDestinationForPanel(target.panel) : getStudioScreenTarget(target.screen).screen); setPanel(target.panel);
    if (target.projectTab) setProjectTab(target.projectTab);
  }

  function taskForPanel(id: string): StudioTaskId | null {
    if (id === 'product' && Object.values(game.slices.products.offers).some(product => product.companyId === game.playerCompanyId && product.kind === 'basic-chat')) return 'manage-basic-chat';
    return getStudioTaskForPanel(id);
  }

  /** A named task opens its owner panel, ready for that job. The panel is the
   * one place to read and act; nothing is layered over it. */
  function openTask(taskId: StudioTaskId, intent?: StudioIntent) {
    if (forceSaveOpen || busy || inFlight.current) return;
    setMenusOpen(false); setCommandError('');
    if (taskId === 'plan-week') { openPlanner(); return; }
    if (taskId === 'research-method') {
      if (intent?.kind === 'research-method') openResearchMethod(intent.researchId);
      else { onPause(); openResearchTree(); }
      return;
    }
    const owner = STUDIO_TASKS[taskId].owner as StudioPanelId;
    if (getStudioPanelLock(owner, sections)) { openPanel(owner); return; }
    if (taskId === 'launch-basic-chat' && taskForPanel('product') === 'manage-basic-chat') { openPanel('product'); return; }
    const resolved = resolveStudioIntent(game, intent ?? { kind: 'task', task: taskId });
    if (!resolved.ok) { showUnavailableTarget(resolved.reason, intent); return; }
    if (taskId === 'sandbox-run' && !intent) {
      setIndustrySelection({ kind: 'industry-sandbox', intentId: nextIntentId.current++ });
      setFleetSelection({ kind: 'slot', slotId: 'fabs.automation', intentId: nextIntentId.current++ });
    }
    if (taskId === 'research-program' && resolved.target?.kind === 'research-experiment') {
      setAccreditationSelection({ intentId: nextIntentId.current++, experimentId: resolved.target.experimentId });
    }
    if (resolved.target?.kind === 'research-method') {
      selectResearch(resolved.target.researchId);
    } else if (resolved.target?.kind === 'slot' || resolved.target?.kind === 'fleet-model') {
      setFleetSelection({ ...resolved.target, intentId: nextIntentId.current++ });
    } else if (resolved.target?.kind === 'incident') {
      setIncidentSelection({ incidentId: resolved.target.incidentId, intentId: nextIntentId.current++ });
    } else if (resolved.target?.kind === 'staffing') {
      setStaffingSelection({ ...resolved.target, intentId: nextIntentId.current++ });
    } else if (resolved.target?.kind === 'data' || resolved.target?.kind === 'training-data') {
      const selection = { intentId: nextIntentId.current++, packetId: resolved.target.packetId };
      if (resolved.target.kind === 'data') setDataSelection(selection);
      else setTrainingSelection(selection);
      setJourneyFocus({ packetId: resolved.target.packetId });
    } else if (resolved.target?.kind === 'training-base') {
      setTrainingSelection({ intentId: nextIntentId.current++, baseModelId: resolved.target.baseModelId });
    } else if (resolved.target?.kind === 'first-launch') {
      setLaunchSelection({ intentId: nextIntentId.current++, modelId: resolved.target.modelId, reportId: resolved.target.reportId });
      setJourneyFocus({ candidateId: resolved.target.modelId, reportId: resolved.target.reportId });
    } else if (resolved.target && 'modelId' in resolved.target) {
      setModelSelection({ intentId: nextIntentId.current++, modelId: resolved.target.modelId,
        ...(resolved.target.kind === 'report' ? { reportId: resolved.target.reportId } : {}) });
      setJourneyFocus({ candidateId: resolved.target.modelId,
        ...(resolved.target.kind === 'training-result' ? { trainingRunId: resolved.target.runId } : {}),
        ...(resolved.target.kind === 'report' ? { reportId: resolved.target.reportId } : {}) });
    }
    openPanel(owner, undefined, true);
    setEntryTask({ panel: owner, task: taskId });
    onPause();
  }

  function showUnavailableTarget(reason: string, intent?: StudioIntent) {
    const intentId = nextIntentId.current++;
    if (intent && isIndustryIntent(intent)) {
      const owner = industryIntentPanel(intent);
      setIndustrySelection({ ...intent, intentId, unavailableReason: reason });
      openPanel(owner); revealClassicPanel(owner);
    } else if (intent?.kind === 'research-method') {
      selectResearch(intent.researchId);
      openTask('research-method');
    } else if (intent?.kind === 'technology-trial') {
      setTechnologyTrialSelection({ ...intent, intentId, unavailableReason: reason }); if (mode === 'classic') setMode('studio'); openPanel('sandboxes-trials');
    } else if (intent?.kind === 'patent') {
      setPatentSelection({ ...intent, intentId, unavailableReason: reason }); openPanel('patents-licensing'); revealClassicPanel('patents-licensing');
    } else if (intent?.kind === 'research-experiment') {
      setAccreditationSelection({ intentId, experimentId: intent.experimentId });
      openPanel('accreditation');
    } else if (intent?.kind === 'slot' || intent?.kind === 'fleet-model') {
      setFleetSelection({ ...intent, intentId, unavailableReason: reason }); openPanel('fleet'); revealClassicPanel('fleet');
    } else if (intent?.kind === 'incident') {
      setIncidentSelection({ incidentId: intent.incidentId, intentId, unavailableReason: reason }); openPanel('public-trust'); revealClassicPanel('public-trust');
    } else if (intent?.kind === 'product-replacement') {
      setLaunchSelection({ intentId, modelId: null, productKind: intent.productKind, productId: intent.productId, unavailableReason: reason });
      openPanel(intent.productKind === 'basic-chat' ? 'product' : 'developer-api');
    } else if (intent?.kind === 'staffing') {
      setStaffingSelection({ intentId, mode: intent.mode, staffId: null, unavailableReason: reason });
      openPanel('people', 'studio');
    } else if (intent?.kind === 'data' || intent?.kind === 'training-data') {
      const selection = { intentId, packetId: null, unavailableReason: reason };
      if (intent.kind === 'data') setDataSelection(selection); else setTrainingSelection(selection);
      openPanel(intent.kind === 'data' ? 'data' : 'lab-projects', 'projects');
    } else if (intent?.kind === 'training-base') {
      setTrainingSelection({ intentId, baseModelId: null, unavailableReason: reason }); openPanel('lab-projects', 'projects');
    } else if (intent?.kind === 'first-launch') {
      setLaunchSelection({ intentId, modelId: null, unavailableReason: reason }); openPanel('product', 'market');
    } else {
      setModelSelection({ intentId, modelId: null, unavailableReason: reason }); openPanel('models', 'projects');
    }
    setNavigationMessage(reason);
  }

  function openEntity(intent: StudioIntent, asTask = false) {
    const resolved = resolveStudioIntent(game, intent);
    if (!resolved.ok) { showUnavailableTarget(resolved.reason, intent); return; }
    if (resolved.target && 'modelId' in resolved.target) {
      if (asTask) { openTask('evaluate-model', intent); return; }
      setModelSelection({ intentId: nextIntentId.current++, modelId: resolved.target.modelId,
        ...(resolved.target.kind === 'report' ? { reportId: resolved.target.reportId } : {}) });
      setJourneyFocus({ candidateId: resolved.target.modelId,
        ...(resolved.target.kind === 'training-result' ? { trainingRunId: resolved.target.runId } : {}),
        ...(resolved.target.kind === 'report' ? { reportId: resolved.target.reportId } : {}) });
      openPanel('models', 'projects');
    }
  }

  function prepareSelectedData(packetId: string) {
    openTask('prepare-data', { kind: 'data', packetId });
  }

  function openStaffing(mode: 'hire' | 'assign', role?: StaffRole, staffId?: string, reason?: string) {
    if (forceSaveOpen || busy || inFlight.current) return;
    openTask(mode === 'hire' ? 'hire-staff' : 'assign-staff', { kind: 'staffing', mode, ...(role ? { role } : {}), ...(staffId ? { staffId } : {}), ...(reason ? { reason } : {}) });
  }

  function hireStaff(role?: StaffRole, reason?: string) { openStaffing('hire', role, undefined, reason); }
  function assignStaff(staffId?: string, reason?: string) { openStaffing('assign', undefined, staffId, reason); }

  function continueTraining(baseModelId: string) {
    if (forceSaveOpen || busy || inFlight.current) return;
    openResultTask('train-model', { kind: 'training-base', baseModelId });
  }

  function openTrainingDataLibrary(view: 'catalog' | 'slot' = 'catalog') {
    if (forceSaveOpen || busy || inFlight.current) return;
    setDataSelection({ intentId: nextIntentId.current++, view });
    onPause(); openPanel('data'); revealClassicPanel('data');
  }

  function openNamedTask(taskId: StudioTaskId) {
    if (taskId === 'hire-staff') { hireStaff(); return; }
    if (taskId === 'assign-staff') { assignStaff(); return; }
    openResultTask(taskId, { kind: 'task', task: taskId });
  }

  function launchBasicChat(modelId: string, reportId?: string) {
    if (forceSaveOpen || busy || inFlight.current) return;
    if (taskForPanel('product') === 'manage-basic-chat') {
      setLaunchSelection({ intentId: nextIntentId.current++, modelId, reportId });
      setJourneyFocus({ candidateId: modelId, reportId });
      openPanel('product', 'market');
      setNavigationMessage('Basic Chat is already open. Manage it or choose a new model below.');
      return;
    }
    openTask('launch-basic-chat', { kind: 'first-launch', candidateId: modelId, ...(reportId ? { reportId } : {}) });
  }

  function openProductForModel(kind: 'developer-api' | 'business-docs', modelId: string, reportId?: string) {
    if (forceSaveOpen || busy || inFlight.current) return;
    const ownModel = game.slices.models.versions[modelId]?.companyId === game.playerCompanyId;
    setLaunchSelection({ intentId: nextIntentId.current++, productKind: kind, modelId: ownModel ? modelId : null,
      ...(reportId ? { reportId } : {}), ...(!ownModel ? { unavailableReason: 'This project model is unavailable. Choose another model explicitly.' } : {}) });
    onPause();
    const destination = kind === 'developer-api' ? 'developer-api' : 'business-commitments';
    openPanel(destination); revealClassicPanel(destination);
  }

  function followJourney(action: StudioJourneyAction) {
    switch (action.kind) {
      case 'prepare': prepareSelectedData(action.packetId); break;
      case 'train': openTask('train-model', action.packetId ? { kind: 'training-data', packetId: action.packetId } : undefined); break;
      case 'continue-training': continueTraining(action.baseModelId); break;
      case 'evaluate': openTask('evaluate-model', { kind: 'model', modelId: action.modelId }); break;
      case 'report': openEntity({ kind: 'report', reportId: action.reportId }); break;
      case 'launch': if(action.reportId)setReleaseId(action.reportId);else launchBasicChat(action.modelId); break;
      case 'project': {
        const project = studio.projects.find(item => item.id === action.projectId);
        if (project) inspectProject(project);
        else setNavigationMessage('This project is no longer available. Choose another project.');
        break;
      }
      case 'resources': openPlanner(); break;
      case 'product': openPanel('product', 'market'); break;
      case 'choose': document.getElementById('studio-journey-candidate')?.focus(); break;
    }
  }

  function viewQueuedDecision() {
    if (forceSaveOpen || busy || inFlight.current) return;
    setEntryTask(null); setScreen('projects'); setProjectTab('work'); setQueueView('queued'); setPanel(null); setInspectedProjectId(null);
    setMenusOpen(false); setResultsOpen(false); setResultActionError('');
    requestAnimationFrame(() => {
      const queue = document.getElementById('studio-work-queue');
      focusStudioTarget(queue ?? document.getElementById('studio-work-queue-views-tab-queued'), 'start');
    });
  }

  /** The in-place command path behind every panel's primary button. It checks
   * the quote against the state the player saw, pauses, and queues. */
  async function submitInPlace(payload: CommandPayload, quotedState: GameState, review?: import('../contracts/offer-results').OfferExpectation): Promise<StudioCommandAcknowledgement> {
    if (!onSubmitTask) { onQueue(payload, review); return { status: 'cancelled', reason: '' }; }
    if (!canAct || busy || forceSaveOpen || inFlight.current) {
      return { status: 'rejected', reason: 'Wait for the current action to finish, then try again. This action was not scheduled.' };
    }
    if (quotedState !== game) return { status: 'rejected', reason: 'Your lab changed. Check the updated costs and choose again.' };
    if (isQueued(game, payload)) return { status: 'rejected', reason: 'This action is already scheduled for Week ' + (game.week + 1) + '.' };
    const preview = getUiCommandPreview(game, payload, CONTENT);
    if (!preview.accepted) return { status: 'rejected', reason: preview.reason?.message ?? 'Check the requirements before scheduling this action.' };
    onPause(); setCommandError('');
    const request = {}; inFlight.current = request; setSubmitting(true);
    try {
      const acknowledgement = await onSubmitTask(payload, quotedState, review);
      if (acknowledgement.status === 'accepted') {
        const command = { id: acknowledgement.commandId, effectiveWeek: acknowledgement.effectiveWeek, payload };
        if (payload.kind === 'prepare_data') setJourneyFocus({ packetId: payload.packetId, command });
        if (payload.kind === 'start_training') setJourneyFocus({ packetId: payload.packetId, trainingRunId: 'training-' + acknowledgement.commandId, command });
        if (payload.kind === 'evaluate_model') setJourneyFocus({ candidateId: payload.modelId, command });
        if (payload.kind === 'deploy_product' && (!payload.productKind || payload.productKind === 'basic-chat')) {
          setJourneyFocus({ candidateId: payload.modelId, command });
          setLaunchSelection(current => current?.offerDraft ? null : current);
        }
      }
      return acknowledgement;
    } catch {
      return { status: 'rejected', reason: 'Couldn’t schedule this action. Check the requirements and try again.' };
    } finally {
      if (inFlight.current === request) inFlight.current = null;
      setSubmitting(false);
    }
  }

  // A stable flow keeps context updates from waking hidden retained forms.
  const flowHandlers = useRef({ submit: submitInPlace, pause: onPause, viewQueue: viewQueuedDecision, withdraw: onWithdraw, launchSelection });
  flowHandlers.current = { submit: submitInPlace, pause: onPause, viewQueue: viewQueuedDecision, withdraw: onWithdraw, launchSelection };
  const canWithdraw = !!onWithdraw;
  const commandFlow = useMemo<StudioCommandFlow>(() => ({
    submit: (payload, quotedState, review) => flowHandlers.current.submit(payload, quotedState, review),
    pause: () => flowHandlers.current.pause(),
    viewQueue: () => flowHandlers.current.viewQueue(),
    ...(canWithdraw ? { withdraw: (commandId: string) => flowHandlers.current.withdraw?.(commandId) } : {}),
    renderReview: ({ game: reviewed, payload, stale, onRefresh, busy: reviewBusy }) => {
      const launch = flowHandlers.current.launchSelection;
      const reportId = payload.kind === 'deploy_product' && launch?.modelId === payload.modelId ? launch.reportId : undefined;
      return <StudioCommandReview concise showTitle={false} game={reviewed} payload={payload} label={commandLabel(payload)} stale={stale}
        onRefresh={onRefresh} canRefresh={!reviewBusy} busy={reviewBusy} reportId={reportId} />;
    },
  }), [canWithdraw]);

  const developmentHandlers = useRef({ continueTraining, openDataLibrary: openTrainingDataLibrary });
  developmentHandlers.current = { continueTraining, openDataLibrary: openTrainingDataLibrary };
  const developmentNavigation = useMemo(() => ({
    continueTraining: (baseModelId: string) => developmentHandlers.current.continueTraining(baseModelId),
    openDataLibrary: () => developmentHandlers.current.openDataLibrary(),
  }), []);

  const actionHandlers = useRef<StudioTaskActions>({ prepareData: prepareSelectedData, evaluateModel: modelId => openTask('evaluate-model', { kind: 'model', modelId }), launchBasicChat, openProductForModel, reviewReport: reportId => openEntity({ kind: 'report', reportId }), reviewResources: openPlanner, openLaunchCapacity, hireStaff, assignStaff, openTask: openNamedTask, openResearch: openResearchMethod, openResearchApplication, applyResearch: openResearchPanel, openModelDesigner, delegateTraining, editTraining, resetModelDesign });
  actionHandlers.current = { prepareData: prepareSelectedData, evaluateModel: modelId => openTask('evaluate-model', { kind: 'model', modelId }), launchBasicChat, openProductForModel, reviewReport: reportId => openEntity({ kind: 'report', reportId }), reviewResources: openPlanner, openLaunchCapacity, hireStaff, assignStaff, openTask: openNamedTask, openResearch: openResearchMethod, openResearchApplication, applyResearch: openResearchPanel, openModelDesigner, delegateTraining, editTraining, resetModelDesign };
  const taskActions = useMemo<StudioTaskActions>(() => ({
    prepareData: packetId => actionHandlers.current.prepareData(packetId),
    evaluateModel: modelId => actionHandlers.current.evaluateModel(modelId),
    launchBasicChat: (modelId, reportId) => actionHandlers.current.launchBasicChat(modelId, reportId),
    openProductForModel: (kind, modelId, reportId) => actionHandlers.current.openProductForModel?.(kind, modelId, reportId),
    reviewReport: reportId => actionHandlers.current.reviewReport?.(reportId),
    reviewResources: () => actionHandlers.current.reviewResources(),
    openLaunchCapacity: (draft, modelId, reportId) => actionHandlers.current.openLaunchCapacity?.(draft, modelId, reportId),
    hireStaff: (role, reason) => actionHandlers.current.hireStaff(role, reason),
    assignStaff: (staffId, reason) => actionHandlers.current.assignStaff(staffId, reason),
    openTask: taskId => actionHandlers.current.openTask?.(taskId),
    openResearch: researchId => actionHandlers.current.openResearch?.(researchId),
    openResearchApplication: (researchId, modelId, productId) => actionHandlers.current.openResearchApplication?.(researchId, modelId, productId),
    applyResearch: (panelId, researchId) => actionHandlers.current.applyResearch?.(panelId, researchId),
    openModelDesigner: () => actionHandlers.current.openModelDesigner?.(),
    delegateTraining: (training, project) => actionHandlers.current.delegateTraining?.(training, project),
    editTraining: (blueprint, project) => actionHandlers.current.editTraining?.(blueprint, project),
    resetModelDesign: () => actionHandlers.current.resetModelDesign?.(),
  }), []);

  function openMarkets(region:import('../contracts/expansion').Region='north-america',marketView?:import('./global-markets').MarketView){
    openPanel('customer-briefs'); setSectionRequest(r=>({...r,region,marketView}));
  }

  function resolveAttention(item:Attention){
    const issue=supplemental.find(a=>a.title===item.title&&a.detail===item.detail);
    if(issue?.action){followResult(issue.action.target);return;}
    if(item.command){openPanel('capacity');return;}
    if(item.report){setReleaseId(item.report);return;}
    if(item.site){openNavigationIntent({kind:'industry-site',siteId:item.site});return;}
    if(item.incident){openNavigationIntent({kind:'incident',incidentId:item.incident});return;}
    const job=item.job&&studio.projects.find(p=>p.id===item.job);
    if(job){inspectProject(job);setScreen('projects');setProjectTab('work');setQueueView('queued');return;}
    if(item.region){openMarkets(item.region,item.marketView);return;}
    openPanel(item.panel);
    if(item.offer){
      if(item.title.includes(' pricing'))routeCompany({key:'pricing/'+item.offer,week:game.week});
      setSectionRequest(r=>({...r,focusOffer:item.offer}));
    }
  }

  function inspectProject(project: StudioProject) {
    if (forceSaveOpen || submitting) return;
    setEntryTask(null);
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusRequested.current = true;
    setPanel(null); setInspectedProjectId(project.id); setNavigationMessage('');
  }

  function openProjectMenu(project: StudioProject) {
    if (project.targetIntent) openNavigationIntent(project.targetIntent);
    else if (project.targetTask) openNamedTask(project.targetTask);
    else openPanel(project.targetPanel);
  }

  function followLink(event: MouseEvent<HTMLElement>) {
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLAnchorElement>('a[href^="#"]');
    if (!anchor) return;
    const id = anchor.getAttribute('href')?.slice(1) ?? '';
    if(id==='business/strategy'||id.startsWith('opportunity/')){
      event.preventDefault();
      routeCompany({key:id,week:game.week});
      if(id==='business/strategy')openPanel('business');
      else openTask('development-plan');
      return;
    }
    const target = resolveStudioHash(id);
    if(target?.marketRegion){event.preventDefault();openMarkets(target.marketRegion);return;}
    if (target?.intent) { event.preventDefault(); openNavigationIntent(target.intent); return; }
    if (mode !== 'studio') return;
    if (id === 'lab') { event.preventDefault(); closePanel(); return; }
    if (id === 'planner' || id === 'studio-plan-workbench') { event.preventDefault(); openPlanner(); return; }
    if (id === 'development-plans') { event.preventDefault(); openPanel(id); return; }
    if (target) { event.preventDefault(); if (target.screen === 'research' && target.panel === null) openResearchTree(); else if (target.panel) openPanel(target.panel); else selectScreen(target.screen); }
  }

  function togglePin(id: string) {
    setPinned(current => current.includes(id) ? current.filter(item => item !== id) : [...current.slice(-3), id]);
  }

  const s = studio.summary;
  const ownDevelopmentPlans = Object.values(game.slices.models.developmentPlans ?? {}).filter(plan => plan.companyId === game.playerCompanyId);
  const { individualProjects, planStageJobs, blockedPlanIds } = useMemo(() => getStudioWorkQueue(game, studio.projects), [game, studio.projects]);
  const groups = useMemo(() => getStudioQueueGroups(game, individualProjects), [game, individualProjects]);
  const planCounts = developmentPlanCounts(game, blockedPlanIds);
  const individualCounts = { active: groups.blocked.length + groups.ready.length + groups.waiting.length, blocked: groups.blocked.length, complete: groups.completed.length };
  const pinnedProjects = pinned.map(id => studio.projects.find(project => project.id === id)).filter((item): item is StudioProject => !!item).slice(0, 4);
  const currentFavorite = !!currentMenuEntry && favoriteIds.includes(currentMenuEntry.id);
  const favoritesFull = !currentFavorite && favoriteIds.length >= STUDIO_DESTINATION_LIMIT;
  const favoriteControl = currentMenuEntry && !currentDestinationLocked && !surfaceModal && !forceSaveOpen && <button type="button"
    className="studio-destination-pin" aria-label={'Pin ' + currentMenuEntry.label + ' to Favorites'} aria-pressed={currentFavorite}
    aria-disabled={favoritesFull || undefined} disabled={busy}
    title={favoritesFull ? 'Unpin a favorite to make room.' : currentFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
    onClick={() => { if (!favoritesFull) toggleFavorite(currentMenuEntry.id); }}>
    <Pin size={15} aria-hidden="true" />{currentFavorite ? 'Pinned' : favoritesFull ? 'Favorites full' : 'Pin'}
  </button>;
  const skipTarget = menusOpen ? 'studio-menu-directory' : surfaceModal ? 'studio-decision-title' : !panel && screen === 'studio' ? 'studio-workstations' : !panel && screen === 'projects' ? projectTab === 'plan' ? 'studio-inspector' : 'studio-project-board' : !panel && screen === 'research' ? 'studio-research-tree' : 'studio-inspector';
  const boundedWorkbench = mode === 'studio' && screen !== 'studio' && !surfaceModal && !menusOpen
    ? sectionScreenId ? 'inspector' : panel === 'capacity' || (!panel && screen === 'projects' && projectTab === 'plan') ? 'planner'
      : panel ? 'inspector' : screen === 'research' ? 'research' : screen === 'projects' && !inspectedProjectId ? 'queue' : undefined
    : undefined;
  const scrollScope = menusOpen ? 'menus' : resultsOpen ? 'results' : `${screen}:${panel ?? projectTab}`;
  const expandedStudio = studio.roomTier !== 'garage';
  const campusStudio = studio.roomTier === 'campus';
  const consultancyPaid = game.slices.campaign.customerBriefs?.['consultancy-pilot']?.status === 'completed';
  const regionStudio = studio.roomTier === 'region-map';
  const pendingCommands = game.queuedCommands.filter(command => command.companyId === game.playerCompanyId);
  const queuedChanges = pendingCommands;
  const filteredProjects = projectFilter === 'blocked' ? groups.blocked : groups.completed;
  const projectPage = Math.min(projectPages[projectFilter] ?? 0, Math.max(0, Math.ceil(filteredProjects.length / 4) - 1));
  const inspectedProject = inspectedProjectId ? studio.projects.find(project => project.id === inspectedProjectId) : null;
  const resultIntent: StudioIntent | null = inspectedProject?.status === 'complete' && inspectedProject.kind === 'training'
    ? { kind: 'training-result', runId: inspectedProject.id }
    : inspectedProject?.status === 'complete' && inspectedProject.kind === 'evaluation' && game.slices.models.evaluationRuns[inspectedProject.id]?.reportId
      ? { kind: 'report', reportId: game.slices.models.evaluationRuns[inspectedProject.id].reportId! } : null;
  const finishedModelId = resultIntent?.kind === 'training-result' ? game.slices.models.trainingRuns[resultIntent.runId]?.outputModelId : undefined;
  const taskBusy = busy || submitting;
  const station = studio.stations.find(item => item.targetPanel === panel);
  // The engineering bench reflects shared team activity. Individual grants are not tracked.
  const hasEngineer = Object.values(game.slices.company.staff).some(member => member.companyId === game.playerCompanyId && member.role === 'ml' && member.readyWeek <= game.week);
  const engineerWorking = !paused && game.slices.company.lastStaff[game.playerCompanyId]?.granted.ml > 0
    && studio.stations.some(item => item.id === 'lab' && item.status === 'working');
  const panelLock = panel ? getStudioPanelLock(panel, sections) : null;
  const preferenceItems = [
    { id: 'results', label: 'Results', description: `${results?.unreadCount ?? 0} unreviewed outcomes`, disabled: forceSaveOpen || busy, onSelect: openResults },
    { id: 'save', label: 'Save & load', description: saveMessage, onSelect: () => openPanel('save') },
    { id: 'view', label: mode === 'studio' ? 'Switch to Classic' : 'Switch to Studio', description: 'Choose the layout you prefer.', disabled: forceSaveOpen || taskBusy, onSelect: () => { setEntryTask(null); setMode(mode === 'studio' ? 'classic' : 'studio'); } },
    { id: 'scene', label: sceneVisible ? 'Use workstation list' : 'Show studio room', description: sceneVisible ? 'The studio room is visible.' : 'Workstations are shown as a list.', onSelect: () => setSceneVisible(!sceneVisible) },
    { id: 'motion', label: reducedMotion ? 'Allow motion' : 'Reduce motion', description: reducedMotion ? 'Reduced motion is on.' : 'Reduced motion is off.', onSelect: () => setReducedMotion(!reducedMotion) },
    { id: 'sound', label: sound ? 'Mute completion sounds' : 'Enable completion sounds', description: sound ? 'Completion sounds are on.' : 'Completion sounds are off.', onSelect: toggleSound },
  ];

  const projectCard = (project: StudioProject, compact = false, row?: StudioQueueRow) => <article className={'studio-project-card ' + (compact ? 'compact' : '')} key={project.id} data-queue-phase={row?.phase}>
    <button className="studio-project-open" type="button" onClick={() => inspectProject(project)}>
      <span className="studio-project-kicker">{project.kind}{row?.phase === 'cancelled' ? <span className="studio-status status-waiting">Cancelled</span>
        : row?.phase === 'paused' ? <span className="studio-status status-waiting">Paused</span>
        : row?.phase === 'ready' ? <span className="studio-status status-waiting">Ready for next step</span>
          : <Status status={row?.phase === 'waiting' ? 'waiting' : project.status} />}</span>
      <strong>{project.title}</strong>
      <progress value={project.progressBps} max={10000} aria-label={project.title + ' progress'} />
      <span className="studio-project-detail">{row?.reason ?? (project.bottleneck || project.detail)}</span>
      {row && <span className="studio-project-history">{['rack', 'fabrication', 'private appliance'].includes(project.kind) ? 'Ordered' : 'Started'} Week {project.startedWeek}
        {row.phase === 'complete' && project.completedWeek !== undefined && ` · Completed Week ${project.completedWeek}`}
        {row.phase === 'cancelled' && project.cancelledWeek !== undefined && ` · Cancelled Week ${project.cancelledWeek}`}
        {row.fee && ` · ${formatMoney(row.fee.cents)} ${row.fee.paid ? 'paid fee' : 'recorded fee'}`}</span>}
      <span className="studio-project-percent">{Math.floor(project.progressBps / 100)}% <ChevronRight size={14} aria-hidden="true" /></span>
    </button>
    <button type="button" className="studio-pin" aria-label={(pinned.includes(project.id) ? 'Unpin ' : 'Pin ') + project.title} aria-pressed={pinned.includes(project.id)} onClick={() => togglePin(project.id)}><Pin size={13} /></button>
    {(row?.action || row?.cancellation) && <footer className="studio-queue-card-actions">
      {row.action && (row.action.href && row.action.href !== '#planner'
        ? <a className="studio-queue-job-action" href={row.action.href}>{row.action.label}</a>
        : <button type="button" className="studio-queue-job-action" onClick={() => row.action?.href === '#planner'
          ? openPlannerWithContext() : openProjectMenu(project)}>{row.action.label}</button>)}
      {row.cancellation && <StudioQueueCancel game={game} payload={row.cancellation} title={project.title}
        paidCents={row.fee?.paid ? row.fee.cents : undefined} canAct={canAct && !forceSaveOpen && !taskBusy} onPause={onPause} onQueue={onQueue} />}
    </footer>}
  </article>;
  const queueCard = (row: StudioQueueRow) => projectCard(row.project, false, row);

  return <CompanyRequest.Provider value={companyRequest}><StudioWorkbenchProvider value={workbenchVisibility}><StudioCommandFlowProvider value={mode === 'studio' ? commandFlow : null}><main id="lab" onClickCapture={event=>{
    if(event.target instanceof Element && event.target.closest('a.decision-clock-result[href="#development-plans"]') && developmentPlan?.status==='review' && developmentPlan.reportId){
      event.preventDefault();event.stopPropagation();setReleaseId(developmentPlan.reportId);
    }
    else followLink(event);
  }} ref={shellRef} className={'lab-shell ' + (mode === 'studio' ? 'studio-mode' : 'classic-mode') + (reducedMotion ? ' reduced-motion' : '')} data-studio-panel={panel ?? ''} data-studio-section-screen={sectionScreenId} data-screen={screen} data-project-tab={projectTab} data-task-modal={surfaceModal || undefined} data-studio-workspace-frame={boundedWorkbench} data-studio-scroll-scope={scrollScope}>
    <div className="studio-classic-entry"><button type="button" onClick={() => setMode('studio')}><LayoutGrid size={15} /> Open Studio</button><span>The same company, in a new light.</span><button type="button" className="studio-results-toggle" onClick={openResults} disabled={forceSaveOpen || busy} aria-label={'Open Results, ' + (results?.unreadCount ?? 0) + ' unreviewed'}><Inbox size={16} />Results<strong>{results?.unreadCount ?? 0}</strong></button></div>
    {mode === 'classic' && oldSaveNotice}
    <div className="studio-only studio-chrome" ref={chromeRef}>
      <a className="skip-link" href={'#' + skipTarget} onClick={event => {
        if (focusStudioTarget(document.getElementById(skipTarget), 'start')) event.preventDefault();
      }}>{skipTarget === 'studio-workstations' ? 'Skip to workstations' : skipTarget === 'studio-project-board' ? 'Skip to projects' : 'Skip to workbench'}</a>
      <header className="studio-header" ref={headerRef}>
        <button className="studio-brand" type="button" onClick={() => selectScreen('studio')} aria-label="Frontier Lab studio home"><span className="studio-brand-symbol"><FlaskConical size={24} strokeWidth={1.7} /></span><span><strong>Frontier Lab<span className="studio-brand-dot">.</span></strong><small>THE STUDIO ERA</small></span></button>
        <StudioCompanySummary summary={s} regional={!!game.slices.products.expansion} disabled={forceSaveOpen || busy} onOpenPanel={openPanel} />
        <div className="studio-clock" aria-busy={busy}><span className="studio-week">Week <strong>{String(game.week).padStart(2, '0')}</strong></span><span className={'studio-clock-label ' + (!busy && !paused ? 'is-running' : '')}><span />{busy ? 'Working' : paused ? 'Paused' : decisionRunActive ? 'Decision run' : 'Continuous play'}</span><button className="studio-play" type="button" onClick={() => { activateSound(); onToggleRunning(); }} disabled={!canAct || busy} aria-label={paused ? 'Resume simulation' : 'Pause simulation'}>{paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}</button><div className="studio-speeds" role="group" aria-label="Simulation speed">{([1, 2, 5] as const).map(value => <button type="button" key={value} aria-pressed={speed === value} onClick={() => onSpeed(value)} disabled={!isController || busy}>{value}×</button>)}</div><button className="studio-step" type="button" onClick={() => { activateSound(); onStep(); }} disabled={!canAct || busy}>Next week <ChevronRight size={15} /></button></div>
      </header>
      <div className="studio-sidebar" ref={sidebarRef}>
        <StudioNavigation screen={screen} disabled={forceSaveOpen || submitting} projectCount={individualCounts.active + planCounts.active} onSelect={selectWorkspace} />
        <StudioMoreNavigation screen={screen} panel={panel} sections={sections} onSection={navigateMenuTarget} navigationDisabled={forceSaveOpen || submitting} utilitiesDisabled={forceSaveOpen || busy} unreadCount={results?.unreadCount ?? 0} menusOpen={menusOpen}
          settingsItems={preferenceItems.filter(item => item.id !== 'results' && item.id !== 'save')} onSelect={selectWorkspace} onAllMenus={menusOpen ? closeMenus : openMenus} onResults={openResults} onSave={() => openPanel('save')} />
        <button type="button" className="shortcut-markets" onClick={()=>openMarkets('north-america',game.slices.products.expansion?'Results':'Map')} disabled={forceSaveOpen||busy||submitting}><Globe2 size={16}/>Regions</button>
        <AttentionPanel items={combined} game={game} disabled={forceSaveOpen || busy || submitting} onOpen={(_,item)=>resolveAttention(item)} />
        <div className="studio-utilities" aria-label="Lab utilities"><button type="button" className="studio-all-menus-toggle" aria-expanded={menusOpen} aria-controls="studio-menu-directory" aria-keyshortcuts="Control+K Meta+K" onClick={menusOpen ? closeMenus : openMenus} disabled={forceSaveOpen || busy}><LayoutGrid size={17} />All menus</button><button type="button" className="studio-results-toggle" onClick={openResults} disabled={forceSaveOpen || busy} aria-label={'Open Results, ' + (results?.unreadCount ?? 0) + ' unreviewed'}><Inbox size={17} />Results<strong>{results?.unreadCount ?? 0}</strong></button>
          <button type="button" onClick={() => openPanel('save')}><Save size={15} />Save</button>
          <StudioContextMenu label="Settings and utilities" trigger={<button type="button" aria-label="Settings and utilities"><Settings size={15} />Settings</button>} items={preferenceItems} />
        </div>
        <StudioFavorites favoriteIds={favoriteIds} currentEntryId={surfaceModal || menusOpen ? null : currentMenuId} sections={sections}
          disabled={forceSaveOpen || busy || submitting} onNavigate={navigateMenuTarget} onUnpin={unpinFavorite} />
      </div>
      <div className="studio-status-line" role="status" aria-live="polite" aria-atomic="true"><span><span className="studio-status-dot" />{busyMessage || notice}</span>{s.queuedCount > 0 && <button type="button" onClick={viewQueuedDecision} disabled={forceSaveOpen || busy}>{s.queuedCount} queued for W{game.week + 1}<ChevronRight size={13} /></button>}</div>
      {releaseReport&&<LaunchReview game={game} reportId={releaseId} canAct={canAct}
        close={()=>setReleaseId('')} launch={p=>{onQueue(p);setReleaseId('');}}
        improve={()=>{setReleaseId('');continueTraining(releaseReport.modelId);}}
        advanced={()=>{setReleaseId('');launchBasicChat(releaseReport.modelId,releaseId);}}/>}
      {decisionControls}
      {mode === 'studio' && oldSaveNotice}
      <CashCrisisBanner game={game} onOpen={() => openNavigationIntent({ kind: 'task', task: 'raise-capital' })} />
      <WorldCrisisNotice game={game} />
      {(errorMessage || commandError) && <p className="error-message studio-operation-error" role="alert">{commandError || errorMessage}</p>}
      {navigationMessage && <p className="studio-task-navigation-note" role="status">{navigationMessage}</p>}
      {!forceSaveOpen&&<MilestoneNews game={game} go={openPanel}/>}
      {!game.slices.products.strategy?.milestones?.some(m=>!m.imported&&m.week===game.week)&&completion && <div className="studio-result-announcement"  role="status" aria-live="polite"><CheckCircle2 size={17} aria-hidden="true" /><span>{completion}</span><button type="button" onClick={openResults} disabled={forceSaveOpen || busy}>View results<ChevronRight size={14} /></button></div>}
    </div>

    {menusOpen && <div className="studio-menu-host studio-only" id="studio-menu-directory" role="region" aria-label="All menus workspace" tabIndex={-1}>
      <StudioMenuDirectory sections={sections} currentWorkspace={getStudioScreenTarget(screen).screen} disabled={forceSaveOpen || busy}
        query={menuQuery} workspace={menuWorkspace} onQueryChange={setMenuQuery} onWorkspaceChange={setMenuWorkspace}
        recentIds={recentIds} onNavigate={navigateMenuTarget} onClose={closeMenus} />
    </div>}
    <div className="studio-play-area" hidden={menusOpen}>
      <StudioWorkspaceHeader screen={screen} panel={panel} projectTab={projectTab} queueView={queueView} activeTask={activeEntryTask} sections={sections}
        disabled={forceSaveOpen || submitting} onNavigate={navigateMenuTarget} favoriteControl={favoriteControl} sectionScreens={sectionScreens} />
      <div className="studio-world studio-only" data-studio-scroll-region={screen === 'studio' ? 'studio-home' : undefined}>
        {screen === 'studio' && <>
          <div className="studio-scene-heading"><div><span className="studio-eyebrow">{regionStudio ? 'CHAPTER 04 / GOVERNANCE' : campusStudio ? 'CHAPTER 03 / THE CAMPUS' : expandedStudio ? 'CHAPTER 02 / THE STUDIO' : 'CHAPTER 01 / THE GARAGE'}</span><h1>{regionStudio ? 'Your regions' : campusStudio ? 'Your campus' : expandedStudio ? 'Your studio' : 'Your garage'}</h1></div><div className="studio-room-controls"><span className="studio-room-label"><span />{studio.companyName}</span><div className="studio-room-view" role="group" aria-label="Workstation view"><button type="button" aria-pressed={sceneVisible} onClick={() => setSceneVisible(true)}><LayoutGrid size={15} />{regionStudio ? 'Map' : 'Room'}</button><button type="button" aria-pressed={!sceneVisible} onClick={() => setSceneVisible(false)}><ListTodo size={15} />List</button></div></div></div>
          <div className="studio-room-progress"><span><Sparkles size={13} />{regionStudio ? 'Act IV · Govern regional access and safety' : campusStudio ? isActComplete(game, 'II') ? 'Act III · Build and operate your campus' : 'Your own data center unlocked the Campus' : expandedStudio ? consultancyPaid ? 'The paid client pilot unlocked the Studio' : 'Your first sale unlocked the Studio' : 'Earn your first customer payment to unlock the larger Studio'}</span><button type="button" onClick={openPlanner}>Review capacity<ArrowUpRight size={13} /></button></div>
          {regionStudio && <div className="world-home-viewport" id="studio-workstations" tabIndex={-1} aria-label="Workstations">
            <StudioWorldHomeScene game={game} showMap={sceneVisible} onOpenRegion={regionId => openNavigationIntent({ kind: 'world-region', regionId })} />
          </div>}
        </>}
        <details className="studio-chapter-guide" hidden={screen!=='studio'||panel!==null}><summary>Chapter objectives</summary>
        <CompanyGuide key={plannerEpoch} game={game} visible={screen === 'studio' && panel === null}
          fleetOpen={panel === 'fleet'} disabled={forceSaveOpen || busy} onOpen={openNavigationIntent} /></details>
        {screen === 'studio' && <>
          {studio.nextAction.stage==='grow'?<Performance game={game}><StudioWeeklyWork game={game} projects={studio.projects} onInspect={inspectProject}/></Performance>:
            <StudioWeeklyWork game={game} projects={studio.projects} onInspect={inspectProject} />}
          {!regionStudio && <div className="studio-room-viewport" id="studio-workstations" tabIndex={-1} aria-label="Workstations">
          {sceneVisible && !sceneFailed && <div className={'studio-scene' + (campusStudio ? ' room-campus' : expandedStudio ? ' room-studio' : '')} aria-label="Interactive isometric studio">
            <img key={studio.roomTier} className="studio-room-art" src={campusStudio ? '/studio/campus-room-night.webp' : expandedStudio ? '/studio/studio-room-night.webp' : '/studio/garage-room-night.webp'} width={1536} height={1024} alt={campusStudio ? 'A night-lit campus with computing benches, a tree-lined courtyard, cooling equipment and a glass server hall. Decorative machinery is not a count of installed racks.' : expandedStudio ? 'A cool blue studio with four workstations, cyan monitors, two server racks and a softly lit meeting corner.' : 'A night-lit isometric garage with two workstations, cyan monitors, slate floors, a test board, a server rack and a team corner.'} loading={expandedStudio ? 'lazy' : 'eager'} fetchPriority={expandedStudio ? 'auto' : 'high'} onError={() => setSceneFailed(true)} />
            <div className={'studio-founder at-data' + (!paused ? ' is-idle' : '')} title="Founder · automatic project support" aria-hidden="true"><img src="/studio/founder.webp" width={1208} height={1302} alt="" /></div>
            {hasEngineer && <div className={'studio-founder at-lab' + (engineerWorking ? ' is-working' : !paused ? ' is-idle' : '')} title="ML engineering desk" aria-hidden="true"><img src="/studio/engineer.webp" width={1208} height={1302} alt="" /></div>}
            <OfficeActivity game={game} go={openPanel} markets={openMarkets} discoveries={()=>openResearchTree()}/>
            {!reducedMotion && <StudioDeskContribution game={game} />}
            {studio.stations.map(item => { const art = { ...STATION_ART[item.id], ...(campusStudio ? CAMPUS_STATION_POSITIONS[item.id] : expandedStudio ? STUDIO_STATION_POSITIONS[item.id] : {}) }; return <button key={item.id} type="button" data-next={studio.nextAction.stage!=='grow'&&studio.nextAction.targetPanel===item.targetPanel||undefined} className={'studio-hotspot status-' + item.status + (panel === item.targetPanel ? ' is-selected' : '') + (paused ? ' is-paused' : '')} style={{ '--station-x': art.x + '%', '--station-y': art.y + '%' } as CSSProperties} aria-label={'Open ' + item.title.toLowerCase() + ', ' + STATUS_LABELS[item.status]} disabled={forceSaveOpen || submitting} onClick={() => openPanel(item.targetPanel)}><art.icon size={16} /><span>{art.label}</span><small>{item.id==='lab'&&journey.stage==='prepare'?'Needs data':STATUS_LABELS[item.status]}</small></button>; })}
          </div>}
          {(!sceneVisible || sceneFailed) && <div className="studio-station-list">
            <p className="studio-list-note">Open a workstation to manage its projects and resources.</p>
            {studio.stations.map(item => { const Icon = STATION_ART[item.id].icon; return <button key={item.id} type="button" aria-label={'Open ' + item.title.toLowerCase()} disabled={forceSaveOpen || submitting} onClick={() => openPanel(item.targetPanel)}><Icon size={20} /><span><strong>{STATION_ART[item.id].label}</strong><small>{item.bottleneck || item.detail}</small></span><Status status={item.status} /></button>; })}
          </div>}
          </div>}
          {pinnedProjects.length > 0 && <section className="studio-pinned" aria-label="Pinned projects"><div className="studio-block-title"><h2><Pin size={14} />Pinned projects <small>{pinnedProjects.length}/4</small></h2><button type="button" onClick={() => { setProjectTab('work'); selectScreen('projects'); }}>All projects <ArrowUpRight size={14} /></button></div><div className="studio-pinned-grid">{pinnedProjects.map(project => projectCard(project, true))}</div></section>}
        </>}

        {screen === 'projects' && !sectionScreenId && <section className="studio-project-board" id="studio-project-board" tabIndex={-1} data-studio-scroll-region="queue">
          <span className="studio-eyebrow">THE WORKBENCH</span>
          <div className="studio-project-heading"><div><h1>{projectTab === 'plan' ? 'Plan week' : 'Work queue'}</h1><p>{projectTab === 'plan' ? 'Put your people and machines behind the work that matters.' : 'See what’s running and what needs your help.'}</p></div><span className="studio-planning-week">W{game.week + 1}<small>next week</small></span></div>
          <div className="studio-project-tabs" role="group" aria-label="Project workbench">
            <button type="button" aria-pressed={projectTab === 'work'} onClick={() => setProjectTab('work')}><ListTodo size={15} />Work queue</button>
            <button type="button" onClick={openPlanner}><SlidersHorizontal size={15} />Capacity</button>
          </div>
          <div hidden={projectTab !== 'work'}>
            <WorkspaceTabs id="studio-work-queue-views" label="Work queue views" value={queueView} onChange={setQueueView} items={[{ id: 'jobs', label: 'Individual jobs' }, { id: 'plans', label: 'Development plans · ' + (planCounts.active + planCounts.complete) }, { id: 'queued', label: 'Queued changes · ' + queuedChanges.length }]} />
            <div id="studio-work-queue-views-panel-queued" role="tabpanel" aria-labelledby="studio-work-queue-views-tab-queued" hidden={queueView !== 'queued'}>
              <StudioQueuedChanges game={game} canAct={canAct} onWithdraw={onWithdraw} page={queuedPage} onPage={setQueuedPage} onViewPlan={() => { setQueueView('plans'); setProjectFilter('active'); }} />
            </div>
            <div hidden={queueView === 'queued'}>
            <div className="studio-project-toolbar"><div className="studio-filter-row" role="group" aria-label="Filter projects">{(['active', 'blocked', 'complete'] as const).map(filter => <button type="button" key={filter} aria-pressed={projectFilter === filter} onClick={() => setProjectFilter(filter)}>{filter === 'active' ? 'Active' : filter === 'blocked' ? 'Blocked' : queueView === 'plans' ? 'Complete' : 'History'} <small>{queueView === 'plans' ? planCounts[filter] : individualCounts[filter]}</small></button>)}</div><button type="button" onClick={openPlanner}>Review capacity</button></div>
            {ownDevelopmentPlans.some(plan => plan.status === 'review') && (queueView !== 'plans' || projectFilter !== 'complete') && <button type="button" className="studio-project-ready" onClick={() => { setQueueView('plans'); setProjectFilter('complete'); }}>Review completed development plans ({ownDevelopmentPlans.filter(plan => plan.status === 'review').length})</button>}
            <div id="studio-work-queue-views-panel-plans" role="tabpanel" aria-labelledby="studio-work-queue-views-tab-plans" hidden={queueView !== 'plans'}>
            {planCounts[projectFilter] > 0 ? <DevelopmentNavigationProvider value={developmentNavigation}><StudioTaskActionsProvider value={taskActions}>
              <DevelopmentPlanList game={game} canAct={canAct} onQueue={onQueue} paused={paused} decisionRunActive={decisionRunActive} onRun={onRunToDecision} filter={projectFilter} blockedPlanIds={blockedPlanIds} renderStages={plan => {
                const jobs = planStageJobs[plan.id] ?? [];
                return jobs.length > 0 ? <StudioStageJobs jobs={jobs} render={project => projectCard(project, true)} /> : null;
              }} />
            </StudioTaskActionsProvider></DevelopmentNavigationProvider> : <p className="small-note">No {projectFilter === 'complete' ? 'completed' : projectFilter} development plans.</p>}
            </div>
            <div id="studio-work-queue-views-panel-jobs" role="tabpanel" aria-labelledby="studio-work-queue-views-tab-jobs" hidden={queueView !== 'jobs'}>
            {projectFilter === 'active' ? <StudioWorkQueueGroups blocked={groups.blocked} ready={groups.ready} waiting={groups.waiting} renderRow={queueCard} /> : <>
              <WorkspacePager label="Individual projects" page={projectPage} count={filteredProjects.length} size={4} onChange={next => setProjectPages(previous => ({ ...previous, [projectFilter]: next }))} />
              <div className="studio-project-grid">{filteredProjects.slice(projectPage * 4, projectPage * 4 + 4).map(queueCard)}</div>
            </>}
            {individualCounts[projectFilter] === 0 && planCounts[projectFilter] > 0 && <p className="small-note">Check Development plans for delegated work.</p>}
            {individualCounts[projectFilter] === 0 && planCounts[projectFilter] === 0 && <div className="studio-empty-board"><ListTodo size={30} /><h2>{projectFilter === 'blocked' ? 'No blocked projects' : projectFilter === 'complete' ? 'No finished projects yet' : 'No projects running'}</h2><p>{projectFilter === 'blocked' ? 'Projects with a missing resource will appear here.' : 'Prepare data, develop a model, or begin a discovery. Track individual jobs and delegated plans in their own views.'}</p><button className="studio-primary" type="button" onClick={() => { const nextTask = taskForPanel(studio.nextAction.targetPanel); if (nextTask) openTask(nextTask); else openPanel(studio.nextAction.targetPanel); }}>{studio.nextAction.actionLabel}</button></div>}
            </div></div>
          </div>
        </section>}
      </div>

      <aside id="studio-inspector" className={'studio-inspector ' + (panel || inspectedProject || sectionScreenId ? 'has-selection' : '')} ref={inspectorRef} tabIndex={-1} aria-label={mode === 'studio' ? panel ? PANEL_TITLES[panel] + ' inspector' : 'Company workbench' : undefined}>
        <div className="studio-only" hidden={surfaceModal}>
          {screen === 'studio' && !panel && !inspectedProject && developmentPlan && <section className="studio-brief-reminder" aria-label="Current development plan"><div className="studio-brief-heading"><FlaskConical size={16} /><strong>{developmentPlan.status === 'review' ? 'Ready for your decision' : 'Delegated development'}</strong><span>Due week {developmentPlan.deadlineWeek}</span></div><h2>{developmentPlan.name}</h2><p>{developmentPlan.message}</p>{developmentPlan.status==='review'&&developmentPlan.reportId&&<button className="ceo-primary" onClick={()=>setReleaseId(developmentPlan.reportId!)}>Review launch</button>}<button type="button" onClick={() => openPanel('development-plans', 'projects')}>Open development plan</button></section>}
          {screen === 'studio' && !panel && !inspectedProject && (brief?.status==='active'||((brief || expandedStudio)&&studio.nextAction.stage!=='grow')) && (
            <section className="studio-brief-reminder" aria-label="Customer briefs">
              <div className="studio-brief-heading"><ClipboardCheck size={16} aria-hidden="true" /><strong>{brief?.status === 'active' ? 'Client delivery' : brief ? 'Latest client delivery' : 'Customer briefs'}</strong>
                {brief?.status === 'active' && <span>Due week {brief.deadlineWeek}</span>}
              </div>
              {brief ? <><h2>{brief.title}</h2><p>{brief.progressText}</p></> : <p>Take on a short client project between company milestones.</p>}
              <button type="button" className="studio-brief-link" onClick={() => openTask('customer-brief')} disabled={forceSaveOpen || busy}>{brief?.status === 'active' ? 'Review delivery' : 'Open brief board'}</button>
            </section>
          )}
          {sectionScreenId ? null : panel ? <>
            <div className="studio-inspector-top"><span className="studio-eyebrow">{screen === 'studio' || screen === 'projects' ? 'WORKSTATION' : screen.toUpperCase()}</span><button type="button" className="studio-close" disabled={forceSaveOpen} aria-label="Close inspector" onClick={closePanel}><X size={18} /></button></div>
            {forceSaveOpen && <p className="studio-review-note">Finish or cancel loading this save to return to your lab.</p>}
            <div className="studio-inspector-title"><h2>{PANEL_TITLES[panel]}</h2>{station && <Status status={station.status} />}</div>
            {station && <p className={'studio-inspector-subtitle ' + (station.bottleneck ? 'has-blocker' : '')}>{station.bottleneck || station.detail}</p>}
            {panelLock && <StudioLockedWorkbench title={PANEL_TITLES[panel]} reason={panelLock} onResearch={() => openResearchTree()} onStudio={() => selectScreen('studio')}
              progress={panelLock === WORLD_UNLOCK_RULE ? <WorldUnlockProgress game={game} /> : undefined} />}

          </> : inspectedProject ? <StudioInspector title={inspectedProject.title} status={<Status status={inspectedProject.status} />} description={inspectedProject.bottleneck || inspectedProject.detail} onClose={closePanel} actions={<><button type="button" className="studio-surface-button" onClick={() => inspectedProject.targetIntent ? openNavigationIntent(inspectedProject.targetIntent) : inspectedProject.targetTask ? openNamedTask(inspectedProject.targetTask) : openPanel(inspectedProject.targetPanel)}>Open project menu<ArrowUpRight size={15} /></button><button type="button" className="studio-surface-button" onClick={openPlanner}>Review people and compute</button>{inspectedProject.status !== 'complete' && <><button type="button" className="studio-surface-button" onClick={() => hireStaff(undefined, inspectedProject.bottleneck || inspectedProject.detail)}>Review hiring</button><button type="button" className="studio-surface-button" onClick={() => assignStaff(undefined, inspectedProject.bottleneck || inspectedProject.detail)}>View team output</button></>}</>}>
            <progress value={inspectedProject.progressBps} max={10000} aria-label={inspectedProject.title + ' progress'} />
            {inspectedProject.kind === 'training' && game.slices.models.trainingRuns[inspectedProject.id] && <TrainingRunProgressView game={game} runId={inspectedProject.id} showBar={false} />}
            {resultIntent && <StudioResultCard title={inspectedProject.kind === 'training' ? 'Model ready' : 'Test complete'} identity={inspectedProject.title} summary={inspectedProject.kind === 'training' ? 'Your trained model is ready to inspect. Test it before choosing where to launch.' : 'See this model and its test results.'} action={{ label: inspectedProject.kind === 'training' ? 'View this model' : 'View this report', onClick: () => openEntity(resultIntent) }} />}
            {resultIntent?.kind === 'training-result' && <button type="button" className="studio-surface-button studio-surface-primary" onClick={() => openEntity(resultIntent, true)} disabled={busy}>Test this model<ArrowUpRight size={15} /></button>}
            {finishedModelId && !trainingBaseUnavailableReason(game, finishedModelId) && <button type="button" className="studio-surface-button" onClick={() => continueTraining(finishedModelId)} disabled={busy}>Continue training this version</button>}
          </StudioInspector> : studio.nextAction.stage !== 'grow' ? <StudioOpeningJourney journey={journey} milestones={studio.milestones} paused={paused} disabled={forceSaveOpen || busy} weeklyBaseCostCents={s.weeklyBaseCostCents} onAction={followJourney} onChooseCandidate={candidateId => setJourneyFocus({ candidateId })} /> : <section className="studio-next-move studio-home-next-move"><WorkProgress projects={studio.projects} inspect={inspectProject}/>
            {priorities.find(p=>p.command)&&onWithdraw&&<button className="ceo-primary" disabled={!canAct} onClick={()=>onWithdraw(priorities.find(p=>p.command)!.command!)}>Keep existing rentals</button>}
            {priorities.length > 0 && <div className="studio-priorities"><h3>Needs attention</h3>{priorities.map(issue =>
              <button type="button" key={issue.title+issue.detail} onClick={() => resolveAttention(issue)}>
                <strong>{issue.title}</strong><span>{issue.detail}</span><span>Review <ArrowUpRight size={13} aria-hidden="true" /></span>
              </button>)}</div>}
            <div className="hq-links"><a href="#business/strategy">Quarterly report <ArrowUpRight size={13} aria-hidden="true"/></a><a href="#opportunity/leader">Plan a model <ArrowUpRight size={13} aria-hidden="true"/></a></div>
            <StudioDirection key={plannerEpoch} game={game} onOpen={openPanel} onMarkets={openMarkets} />
            {!studio.milestones.every(item => item.complete) && <div className="studio-journey"><h3>{studio.nextAction.stage === 'grow' ? 'Your first launch' : 'The road to your first sale'}</h3><ol>{studio.milestones.map((item, index) => <li key={item.id} className={item.complete ? 'is-done' : ''}><button type="button" onClick={() => openPanel(item.targetPanel)}><span className="studio-journey-step">{item.complete ? <Check size={12} /> : String(index + 1).padStart(2, '0')}</span><span>{item.label}</span>{item.complete ? <CheckCircle2 size={14} /> : <ChevronRight size={14} />}</button></li>)}</ol></div>}<div className="studio-weekly-cost"><Wallet size={17} /><span>Keep the lights on<strong>{formatMoney(s.weeklyBaseCostCents)}<small> / week base costs</small></strong></span></div></section>}
        </div>
        <StudioEntryTaskProvider value={activeEntryTask}><StudioResearchApplicationProvider value={researchApplicationSelection}><StudioModelSelectionProvider value={modelSelection}><StudioFleetSelectionProvider value={fleetSelection}><StudioIncidentSelectionProvider value={incidentSelection}><StudioTechnologyTrialSelectionProvider value={technologyTrialSelection}><StudioPatentSelectionProvider value={patentSelection}><StudioIndustrySelectionProvider value={industrySelection}><StudioWorldSelectionProvider value={worldSelection}>
        <DevelopmentNavigationProvider value={developmentNavigation}><StudioDataSelectionProvider value={dataSelection}><StudioTrainingSelectionProvider value={trainingSelection}><StudioDevelopmentSelectionProvider value={developmentSelection}><StudioLaunchSelectionProvider value={launchSelection}><StudioStaffingSelectionProvider value={staffingSelection}><StudioTaskActionsProvider value={mode === 'studio' ? taskActions : null}>
          <StudioSurface docked={mode === 'studio'} id="studio-decision" className="studio-desktop-task" mode={resultsOpen ? 'dialog' : 'inline'} title={resultsOpen ? 'Results' : 'Company workbench'} eyebrow={resultsOpen ? 'Your lab notebook' : undefined} description={resultsOpen ? 'Catch up on finished work and choose what to do next.' : undefined}
            returnFocusRef={resultsReturnFocusRef} fallbackFocusRef={inspectorRef} onClose={closeResults} closeLabel="Close Results">
            <div className="studio-workbench-content" hidden={resultsOpen}>
              <div className="studio-content">{sectionScreenId && SectionScreen && location.section && <StudioSectionScreenHost screen={SectionScreen} game={game} view={gameView}
                canAct={canAct} onQueue={onQueue} paused={paused} section={location.section} requestedPanel={panel}
                intent={sectionRequest.intent} requestId={sectionRequest.id} automation={sectionRequest.automation}
                key={plannerEpoch} accreditationSelection={accreditationSelection} focusOffer={sectionRequest.focusOffer}
                region={sectionRequest.region} marketView={sectionRequest.marketView} onMarkets={openMarkets}
                onOpenAutomation={()=>{openPanel('compute');setSectionRequest(r=>({...r,automation:true}));}} onOpenPanel={openPanel} onApplyPlan={onApplyPlan} onWithdraw={onWithdraw} />}{children}<StudioWorkbenchPanel panelId="accreditation"><AccreditationPanel game={game} canAct={canAct} onQueue={onQueue} selection={accreditationSelection} /></StudioWorkbenchPanel></div>
            </div>
            <div hidden={!resultsOpen}>{resultsOpen && <>{resultActionError && <p className="error-message" role="alert">{resultActionError}</p>}<StudioResultsPanel results={resultEntries} flags={results?.flags ?? {}} attention={resultAttention} ready={results?.ready ?? false} persistenceNotice={results?.notice} disabled={busy || forceSaveOpen} onReview={keys => results?.markReviewed(keys)} onDismiss={key => results?.dismiss(key)} onRestore={key => results?.restore(key)} onAction={followResult} /></>}</div>
          </StudioSurface>
        </StudioTaskActionsProvider></StudioStaffingSelectionProvider></StudioLaunchSelectionProvider></StudioDevelopmentSelectionProvider></StudioTrainingSelectionProvider></StudioDataSelectionProvider></DevelopmentNavigationProvider>
        </StudioWorldSelectionProvider></StudioIndustrySelectionProvider></StudioPatentSelectionProvider></StudioTechnologyTrialSelectionProvider></StudioIncidentSelectionProvider></StudioFleetSelectionProvider></StudioModelSelectionProvider></StudioResearchApplicationProvider></StudioEntryTaskProvider>
        {mode === 'studio' && panel && screen === 'studio' && <nav className="studio-inspector-related" aria-label="Related workspaces"><span>Related workspaces</span>{['data', 'models', 'lab-projects'].includes(panel) && <><button type="button" onClick={() => openPanel('synthetic-data', 'research')}><Sparkles size={14} />Synthetic data<ChevronRight size={13} /></button><button type="button" onClick={() => openPanel('model-corpus-compare', 'research')}><ClipboardCheck size={14} />Compare models & data<ChevronRight size={13} /></button></>}{panel !== 'capacity' && <button type="button" onClick={openPlanner}><SlidersHorizontal size={14} />Capacity<ChevronRight size={13} /></button>}{panel !== 'people' && <button type="button" onClick={() => openPanel('people')}><Users size={14} />Staff & team output<ChevronRight size={13} /></button>}{sections.infrastructure && <button type="button" onClick={() => openPanel('infrastructure')}><Server size={14} />Racks & facilities<ChevronRight size={13} /></button>}{sections.chips && <button type="button" onClick={() => openPanel('chips')}><FlaskConical size={14} />Chips &amp; fabs<ChevronRight size={13} /></button>}{sections.capacityForecast && <button type="button" onClick={() => openPanel('capacity-forecast')}><Activity size={14} />Capacity forecast<ChevronRight size={13} /></button>}</nav>}
      </aside>
    </div>
    <footer className="studio-footer studio-only"><button type="button" data-save-kind={saveKind} aria-label={'Open save controls. ' + saveMessage} onClick={() => openPanel('save', 'save')}>{saveKind === 'waiting' || saveKind === 'dirty' || saveKind === 'saving' ? <Activity size={12} aria-hidden="true" /> : saveKind === 'failed' ? <LockKeyhole size={12} aria-hidden="true" /> : <Save size={12} aria-hidden="true" />}<span role="status" aria-live="polite" aria-atomic="true">{saveMessage}</span></button><span>The computers are expensive. The ambition is yours.</span><span>Studio {CONTENT.buildVersion} · {CONTENT.clock.secondsPerWeek}s / week</span></footer>
  </main></StudioCommandFlowProvider></StudioWorkbenchProvider></CompanyRequest.Provider>;
}

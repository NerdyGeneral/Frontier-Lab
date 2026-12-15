'use client';

import {runPolicy} from '../core/decision-clock';
import type { OfferExpectation } from '../contracts/offer-results';
import { withOfferReview } from '../modules/offer-results';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GovernmentsPanel, WorldConsortiumsPanel, WorldContainmentPanel, WorldCrisisPanel, WorldTendersPanel } from './lazy-panels';
import { getStudioSection, type StudioSectionId } from '../core/studio-navigation';
import type { StudioPanelId } from '../core/studio-tasks';
import { DEFAULT_DECISION_CLOCK_POLICY, decisionCashGuard, decisionStartGuard, nextDecisionStop } from '../core/decision-clock';
import type { DecisionClockPolicy, DecisionStop } from '../core/decision-clock';
import { DecisionClockControls } from './decision-clock-controls';
import { withPassiveWorkforce } from '../modules/workforce';
import type { ChangeEvent } from 'react';
import { CAMPAIGN_ORIGINS } from '../content/campaign-origins';
import type { CampaignOrigin } from '../contracts/wave4-campaign';
import { CampaignOriginPicker } from './campaign-origin-picker';
import { CONTENT } from '../content/catalog';
import type { CommandPayload, DiagnosticResult, GameState } from '../contracts/types';
import { freezeDeep } from '../core/canonical';
import { advanceWeek, BrowserClock, canonicalStateHash, createInitialState, formatMoney, getGameView, runDiagnostics, submitCommand, SnapshotTooLargeError, assertSnapshotCapacity, withdrawQueuedCommand } from '../core/index';
import {
  browserOldSaveNotice, browserRecoveryOptions, dismissBrowserOldSaveNotice, openBrowserSession, readBrowserRecovery,
  readBrowserSnapshotWithBytes, storePreparedBrowserSnapshot, writeBrowserSnapshotWithBytes, RecoveryArchiveError,
} from '../persistence/wave0-browser';
import type { RecoveryKind, RecoveryOption, SessionMode } from '../persistence/wave0-browser';
import { rememberValid } from '../core/engine-mode';
import type { SimulationReply } from '../persistence/simulation.worker';
import { SimulationClient } from '../persistence/simulation-client';
import { afterBrowserPaint, BrowserTaskGate } from '../persistence/browser-task';
import { commandLabel, Metric, Metrics, Section } from './components';
// Workspace panels load on first use; see lazy-panels.tsx.
import {
  AgentsPanel, BusinessCommitmentsPanel, BusinessPanel, CampaignPanel, CapacityScreen, CustomerBriefsPanel, DevelopmentPlansPanel,
  DataPanel, LabPanel, MarketPanel, ModelsScreen, OffersScreen, PatentsPanel, PeoplePanel, PublicTrustPanel, ResearchPanel, SiliconScreen, SitesPowerScreen, SyntheticDataPanel,
} from './lazy-panels';
import { JournalPanel } from './journal-panel';
import { CashCrisisBanner } from './cash-crisis';
import { WorldCrisisNotice } from './world-crisis-notice';
import { isBankrupt } from '../core/cash-crisis';
import { ENDING_IDS, ENDING_RULES } from '../content/wave4-campaign';
import { getGameSectionVisibility, milestoneLink } from './guide-links';
import { CompanyNavigation, PlayerGuide } from './player-guide';
import { StudioShell } from './studio-shell';
import { submitStudioPlan } from '../core/studio-planning';

const CAPACITY_SECTION = getStudioSection('capacity');
/** Classic shows every panel at once: another panel is a scroll away. */
const openClassicPanel = (panel: StudioPanelId) => { if (typeof window !== 'undefined') window.location.hash = '#' + panel; };
import type { StudioPlanDraft } from '../contracts/wave25-studio';
import type { SnapshotResult } from '../core/snapshot';
import { StudioWorkbenchPanel } from './studio-workbench-context';
import { useStudioResults } from './use-studio-results';
import { ModelWorkspaceProvider, useModelWorkspaceController } from './model-workspace-context';
import { deserializePortableSave, serializePortableSave, MAX_PORTABLE_SAVE_BYTES } from '../persistence/portable-save';
import type { ModelWorkspaceData } from '../persistence/model-workspace';


type SaveStatus = { kind: 'waiting' | 'saved' | 'failed' | 'memory'; message: string };
type PendingImport = { state: GameState; workspace?: ModelWorkspaceData; recovery?: true };
type OperationKind = 'week' | 'command' | 'diagnostics';
const MILESTONES = [['dataReady', 'Prepare'], ['trained', 'Train'], ['evaluated', 'Evaluate'], ['deployed', 'Deploy'], ['firstSale', 'First sale']] as const;

function downloadText(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function FrontierLab() {
  const [game, setGame] = useState<GameState>(() => createInitialState(CONTENT));
  const gameRef = useRef(game);
  const { inbox: resultsInbox, openSession: openResultsSession, observe: observeResults,
    saved: saveResultsBinding, replace: replaceResultsTimeline, suspend: suspendResults } = useStudioResults();
  const { workspace: modelWorkspace, open: openModelWorkspace, saved: saveModelWorkspace,
    replace: replaceModelWorkspace, suspend: suspendModelWorkspace, restoreData: restoreModelWorkspace } = useModelWorkspaceController();
  const [panelEpoch, setPanelEpoch] = useState(0);
  const [paused, setPaused] = useState(true);
  const runningRef = useRef(false);
  const [decisionPolicy, setDecisionPolicy] = useState<DecisionClockPolicy>({ ...DEFAULT_DECISION_CLOCK_POLICY });
  const [decisionRunActive, setDecisionRunActive] = useState(false);
  const [decisionStop, setDecisionStop] = useState<DecisionStop | null>(null);
  const [instantDecision, setInstantDecision] = useState(false);
  const [decisionSummary, setDecisionSummary] = useState('');
  const regionalAccounts=(s:GameState)=>Object.values(s.slices.products.expansion?.markets??{}).reduce((n,m)=>n+(m?.desks[s.playerCompanyId]?.active?m.desks[s.playerCompanyId].accounts:0),0);
  const decisionRunRef = useRef<{ regional:number; policy: DecisionClockPolicy; startedWeek: number; instant: boolean; cash: number; revenue: number; accounts: number } | null>(null);
  const instantTimer = useRef<number | undefined>(undefined);
  const simulation = useRef(new SimulationClient());
  const [speed, setSpeed] = useState<1 | 2 | 5>(1);
  const clockRef = useRef<BrowserClock | null>(null);
  const [sessionMode, setSessionMode] = useState<SessionMode>('acquiring');
  const sessionRef = useRef<SessionMode>('acquiring');
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const readyRef = useRef(false);
  const [writeBlocked, setWriteBlocked] = useState(false);
  const writeBlockedRef = useRef(false);
  const saveFailedRef = useRef(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: 'waiting', message: 'Opening this lab…' });
  const [recoveries, setRecoveries] = useState<RecoveryOption[]>([]);
  const [oldSave, setOldSave] = useState<RecoveryOption | null>(null);
  const [notice, setNotice] = useState('The lab is paused. Prepare your data and plan the first training run.');
  const [error, setError] = useState('');
  const [diagnostics, setDiagnostics] = useState<DiagnosticResult | null>(null);
  const [choosingOrigin, setChoosingOrigin] = useState(false);
  const choosingOriginRef = useRef(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const transferRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stepRef = useRef<(manual?: boolean) => void>(() => undefined);
  const taskGateRef = useRef(new BrowserTaskGate());
  const operationKindRef = useRef<OperationKind | null>(null);
  const [busyMessage, setBusyMessage] = useState('');

  const company = game.slices.company.companies[game.playerCompanyId];
  const view = useMemo(() => getGameView(game, CONTENT), [game]);
  const [buildOpen, setBuildOpen] = useState(false);
  const fingerprint = useMemo(() => buildOpen ? canonicalStateHash(game) : null, [game, buildOpen]);
  const isController = hydrated && (sessionMode === 'owner' || sessionMode === 'memory');
  const canAct = isController && modelWorkspace.ready && !choosingOrigin && !writeBlocked && !isBankrupt(company) && !pendingImport && !resetOpen && !transferBusy && !busyMessage;

  const commit = useCallback((next: GameState) => {
    const sameWeek = next.week === gameRef.current.week;
    if(next!==gameRef.current)setDecisionStop(null);
    if (!sameWeek && !decisionRunRef.current) setDecisionSummary('');
    // The worker boundary returns a mutable graph. Publish one immutable revision
    // so product, market and capacity selectors can share results across views.
    freezeDeep(next);
    gameRef.current = next;
    observeResults(next);
    setGame(next);
    setDiagnostics(null);
    if (sessionRef.current === 'owner' && !writeBlockedRef.current && !saveFailedRef.current) {
      setSaveStatus({ kind: 'waiting', message: sameWeek ? 'Saving your plan · Week ' + next.week + '…' : 'Saving Week ' + next.week + '…' });
    }
  }, [observeResults]);

  const pause = useCallback((message?: string) => {
    const run = decisionRunRef.current, current = gameRef.current;
    decisionRunRef.current = null;
    window.clearTimeout(instantTimer.current);
    if (run && current.week > run.startedWeek) {
      const settled = current.slices.company.companies[current.playerCompanyId];
      const accounts = current.slices.markets.cohorts.filter(cohort => cohort.companyId === current.playerCompanyId).reduce((sum, cohort) => sum + cohort.count, 0);
      const delta = (amount: number) => (amount > 0 ? '+' : '') + amount.toLocaleString('en-US');
      const cash = settled.cashCents - run.cash;
      setDecisionSummary(`Weeks ${run.startedWeek + 1}–${current.week} · ${formatMoney(settled.earnedRevenueCents - run.revenue)} received · cash ${cash >= 0 ? '+' : '−'}${formatMoney(Math.abs(cash))} · ${delta(accounts - run.accounts)} public subscribers`+(current.slices.products.expansion?' · '+delta(regionalAccounts(current)-run.regional)+' regional accounts':''));
    }
    setDecisionRunActive(false);
    if (operationKindRef.current === 'week' && taskGateRef.current.cancel()) {
      operationKindRef.current = null;
      setBusyMessage('');
    }
    runningRef.current = false;
    clockRef.current?.setPaused(true);
    setPaused(true);
    if (message) setNotice(message);
  }, []);

  const persistCurrentGame = useCallback((expected?: GameState, prepared?: string) => {
    if (!readyRef.current || sessionRef.current !== 'owner' || writeBlockedRef.current
      || choosingOriginRef.current || transferRef.current
      || (taskGateRef.current.busy && !(document.hidden && operationKindRef.current === 'week'))
      || expected && expected !== gameRef.current) return;
    const current = gameRef.current;
    const result = prepared === undefined ? writeBrowserSnapshotWithBytes(current) : storePreparedBrowserSnapshot(current, prepared);
    saveFailedRef.current = !result.ok;
    if (result.ok) {
      void saveResultsBinding(result.savedBytes);
      void saveModelWorkspace(result.savedBytes);
    } else {
      pause('Autosave could not finish, so the lab is paused. Download your save or retry saving before resuming.');
    }
    setSaveStatus(result.ok ? { kind: 'saved', message: 'Saved in this browser · Week ' + current.week } : { kind: 'failed', message: result.error });
    setRecoveries(browserRecoveryOptions(!result.ok));
    return result;
  }, [pause, saveResultsBinding, saveModelWorkspace]);

  const runPaintTask = useCallback((kind: OperationKind, message: string, operation: (state: GameState) => void | Promise<void>, controllerRequired = true, onAborted?: (reason: string) => void) => {
    if (!readyRef.current || taskGateRef.current.busy || transferRef.current
      || (controllerRequired && (!['owner', 'memory'].includes(sessionRef.current) || writeBlockedRef.current))) return false;
    const expected = gameRef.current;
    operationKindRef.current = kind;
    setBusyMessage(message);
    clockRef.current?.setPaused(true);
    const finish = (resume = true) => {
      operationKindRef.current = null;
      setBusyMessage('');
      if (resume && readyRef.current && runningRef.current && !document.hidden) {
        if (decisionRunRef.current?.instant) {
          instantTimer.current = window.setTimeout(() => stepRef.current(false), 0);
          return;
        }
        if (kind === 'week') clockRef.current?.reset(performance.now());
        clockRef.current?.setPaused(false);
      }
    };
    try {
      return taskGateRef.current.start(afterBrowserPaint, () => {
        const fail = () => {
          pause();
          const reason = 'This action could not finish. Check your lab and try again.';
          setError(reason); onAborted?.(reason);
        };
        try {
          if (!readyRef.current || document.hidden || transferRef.current || gameRef.current !== expected
            || (controllerRequired && (!['owner', 'memory'].includes(sessionRef.current) || writeBlockedRef.current))) {
            const reason = 'This action was cancelled. Check your lab and try again.';
            setNotice(reason); onAborted?.(reason);
          } else {
            const work = operation(expected);
            if (work) return work.catch(fail).finally(() => finish());
          }
        } catch { fail(); }
        finish();
      }, () => {
        onAborted?.('This action was cancelled. Your choices are still here.');
        finish(false);
      });
    } catch {
      finish();
      const reason = 'This action could not start. You can keep playing your current lab.';
      setError(reason); onAborted?.(reason);
      return false;
    }
  }, [pause]);

  useEffect(() => {
    suspendResults();
    suspendModelWorkspace();
    sessionRef.current = 'acquiring';
    readyRef.current = false;
    const close = openBrowserSession((mode) => {
      pause();
      const saved = readBrowserSnapshotWithBytes();
      saveFailedRef.current = false;
      const effectiveMode = mode === 'owner' && saved.kind === 'unavailable' ? 'memory' : mode;
      const opened = saved.kind === 'loaded' ? withPassiveWorkforce(saved.state) : gameRef.current;
      openResultsSession({ game: opened, mode: effectiveMode,
        ...(saved.kind === 'loaded' ? { savedBytes: saved.savedBytes } : {}) });
      openModelWorkspace({ game: opened, mode: effectiveMode,
        ...(saved.kind === 'loaded' ? { savedBytes: saved.savedBytes } : {}) });
      if (saved.kind === 'loaded') {
        commit(opened);
        setPanelEpoch(epoch => epoch + 1);
        setNotice('Your saved lab is open and paused. No time passed while you were away.');
      }
      choosingOriginRef.current = (saved.kind === 'empty' || saved.kind === 'unavailable') && effectiveMode !== 'observer';
      setChoosingOrigin(choosingOriginRef.current);
      const blocked = saved.kind === 'invalid';
      writeBlockedRef.current = blocked;
      setWriteBlocked(blocked);
      sessionRef.current = effectiveMode;
      setSessionMode(effectiveMode);
      if (effectiveMode === 'observer') {
        setSaveStatus({ kind: 'memory', message: 'Another tab is running this lab.' });
      } else if (blocked) {
        setSaveStatus({ kind: 'failed', message: saved.message + ' Your original save is safe.' });
      } else if (effectiveMode === 'memory') {
        setSaveStatus({ kind: 'memory', message: 'Autosave is unavailable. Download your save before leaving.' });
        setNotice(saved.kind === 'unavailable' ? 'This browser cannot autosave right now. You can still play and download a save.' : 'This browser cannot check for other open tabs, so autosave is off. Download your save before leaving.');
      } else {
        setSaveStatus({ kind: 'saved', message: saved.kind === 'loaded' ? 'Save loaded · Week ' + saved.state.week : 'Autosave is ready.' });
      }
      setRecoveries(browserRecoveryOptions(blocked));
      const old = browserOldSaveNotice();
      setOldSave(old?.pending ? old.option : null);
      readyRef.current = true;
      setHydrated(true);
    });
    return () => {
      suspendResults();
      suspendModelWorkspace();
      readyRef.current = false;
      taskGateRef.current.cancel();
      simulation.current.close();
      window.clearTimeout(instantTimer.current);
      operationKindRef.current = null;
      runningRef.current = false;
      clockRef.current?.setPaused(true);
      close();
    };
  }, [commit, pause, sessionAttempt, openResultsSession, suspendResults, openModelWorkspace, suspendModelWorkspace]);

  useEffect(() => {
    if (!hydrated || sessionMode !== 'owner' || writeBlocked || choosingOrigin || busyMessage) return;
    const timer = window.setTimeout(() => {
      const work = simulation.current.request(game, 'snapshot');
      if (work) void work.then(reply => persistCurrentGame(game, reply?.snapshot));
      else persistCurrentGame(game);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [game, hydrated, sessionMode, writeBlocked, choosingOrigin, busyMessage, persistCurrentGame]);

  const step = useCallback((manual = false) => {
    if (!readyRef.current || !['owner', 'memory'].includes(sessionRef.current) || writeBlockedRef.current || transferRef.current || taskGateRef.current.busy) return;
    if (sessionRef.current === 'owner' && saveFailedRef.current && !persistCurrentGame()?.ok) return;
    const previous = gameRef.current;
    if (isBankrupt(previous.slices.company.companies[previous.playerCompanyId])) {
      pause('This run has ended. Review the company, download its save, or start a new lab.');
      return;
    }
    if (manual) { pause(); clockRef.current?.reset(performance.now()); }
    const decisionGuard = decisionRunRef.current && decisionCashGuard(previous, decisionRunRef.current.policy, CONTENT);
    if (decisionGuard) { setDecisionStop(decisionGuard); pause(decisionGuard.reason); return; }
    const run = decisionRunRef.current;
    runPaintTask('week', 'Playing Week ' + (previous.week + 1) + '…', current => {
      const settle = (reply?: SimulationReply) => {
        if (!readyRef.current || document.hidden || transferRef.current || writeBlockedRef.current || gameRef.current !== current
          || (run?.instant && decisionRunRef.current !== run)) return;
        if (reply?.error) {
          pause();
          setError(reply.capacityExceeded ? 'The lab remains at Week ' + current.week + '. Download this save before changing the plan. ' + reply.error : reply.error);
          return;
        }
        const result = reply?.result ?? advanceWeek(current, CONTENT);
        if (reply?.result?.accepted) rememberValid(result.state, CONTENT);
        if (!result.accepted) {
          pause();
          const where = result.failedIn ? ' (' + result.failedIn.module + ', ' + result.failedIn.phase + ' step)' : '';
          setError('Week ' + (current.week + 1) + ' could not finish, so your lab is still at the start of the week. ' + (result.reason?.message ?? 'The cause could not be identified.') + where + ' Download your save from the Save menu before trying again.');
          return;
        }
        try { if (!reply) assertSnapshotCapacity(result.state, CONTENT); }
        catch (error) {
          pause();
          setError(error instanceof SnapshotTooLargeError
            ? 'The next week would exceed the supported save capacity. Your lab remains at Week ' + current.week + '; download this save before changing the plan.'
            : 'The next week could not be checked for saving. Your current lab is unchanged.');
          return;
        }
        const settled = result.state.slices.company.companies[result.state.playerCompanyId], previously = current.slices.company.companies[current.playerCompanyId];
        const firstSale = previously.earnedRevenueCents === 0 && settled.earnedRevenueCents > 0;
        const consultancy = result.state.slices.campaign.customerBriefs?.['consultancy-pilot'];
        const pilotDelivered = consultancy?.status === 'completed' && consultancy.finishedWeek === result.state.week;
        const newEndings = ENDING_IDS.filter(id => result.state.slices.campaign.endings[id] && !current.slices.campaign.endings[id]);
        commit(result.state);
        setError('');
        const cancelled = result.recovered?.cancelledCommandIds.filter(id => current.queuedCommands.some(command => command.id === id && command.companyId === current.playerCompanyId)).length ?? 0;
        if (result.recovered) setNotice('Week ' + result.state.week + ' finished, but ' + (cancelled === 1 ? 'one queued change' : cancelled + ' queued changes') + ' had to be cancelled for it to finish. Nothing was charged for ' + (cancelled === 1 ? 'it' : 'them') + '; the company log lists what was cancelled.');
        else if (newEndings.length) setNotice(newEndings.map(id => ENDING_RULES[id].name).join(' and ') + ' achieved in Week ' + result.state.week + '. Your company keeps running; the ending is saved with this run.');
        else if (pilotDelivered) setNotice('Alder & Finch paid ' + formatMoney(consultancy.feeCents) + ' for the delivered pilot.');
        else if (firstSale) setNotice('Your first sale! A customer has paid to use your product.');
        else if (manual) setNotice('Week ' + result.state.week + ' finished. The game is paused.');
        const planDecision = Object.values(result.state.slices.models.developmentPlans ?? {}).find(plan => ['review', 'blocked'].includes(plan.status) && current.slices.models.developmentPlans?.[plan.id]?.status !== plan.status);
        const decisionRun = decisionRunRef.current;
        const stop = decisionRun && nextDecisionStop(current, result.state, decisionRun.policy, decisionRun.startedWeek);
        if (result.recovered) pause();
        else if (stop) { setDecisionStop(stop); pause(stop.reason); }
        else if (planDecision) pause(planDecision.name + ': ' + planDecision.message);
        if (isBankrupt(settled)) pause('The recovery window closed with bills still unpaid, so this run has ended. You can review it, download its save, or start a new lab.');
        else if (settled.crisis && !previously.crisis) pause('Cash crisis: your company could not pay all of this week’s bills. Open Company finances to cut costs or borrow before the window closes.');
        else if (!settled.crisis && previously.crisis) setNotice('The unpaid bills are cleared. The cash crisis is over.');
      };
      const work = simulation.current.request(current, 'week');
      if (work) return work.then(settle);
      settle();
    });
  }, [commit, pause, runPaintTask, persistCurrentGame]);

  useEffect(() => { stepRef.current = step; }, [step]);

  useEffect(() => { if (hydrated && !choosingOrigin && isController) simulation.current.prewarm(); }, [hydrated, choosingOrigin, isController]);

  useEffect(() => {
    const clock = new BrowserClock({ onWeek: () => stepRef.current(false), onVisibilityPause: () => pause('The lab paused when this page was hidden. Resume when you are ready.') });
    clockRef.current = clock;
    clock.setPaused(true);
    clock.reset(performance.now());
    const timer = window.setInterval(() => clock.pulse(performance.now(), !document.hidden), 125);
    const onVisibility = () => {
      if (document.hidden) {
        const cancelled = taskGateRef.current.cancel();
        if (cancelled) { operationKindRef.current = null; setBusyMessage(''); }
        pause(cancelled ? 'The pending action was cancelled when this page was hidden. Review the lab before resuming.' : runningRef.current ? 'The lab paused when this page was hidden. Resume when you are ready.' : undefined);
        persistCurrentGame();
      }
      clock.reset(performance.now());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      clock.dispose();
      clockRef.current = null;
    };
  }, [pause, persistCurrentGame]);

  function toggleRunning() {
    if (!canAct || taskGateRef.current.busy) return;
    if (runningRef.current) { pause('The lab is paused.'); return; }
    if (sessionRef.current === 'owner' && saveFailedRef.current && !persistCurrentGame()?.ok) return;
    setError('');
    runningRef.current = true;
    clockRef.current?.reset(performance.now());
    clockRef.current?.setPaused(false);
    setPaused(false);
    setNotice('The game is running. Cloud rent and staff wages are charged each week.');
  }

  function runToDecision() {
    if (decisionRunRef.current) { pause('The lab is paused.'); return; }
    if (!canAct || taskGateRef.current.busy) return;
    setDecisionSummary('');
    const effective=runPolicy(gameRef.current,decisionPolicy);
    const guard = decisionStartGuard(gameRef.current, effective, CONTENT);
    if (guard) { setDecisionStop(guard); pause(guard.reason); return; }
    // Choosing Next decision during continuous play adopts the stop rules for
    // this run; toggling an already running clock would only pause it.
    if (!runningRef.current) toggleRunning();
    if (runningRef.current) {
      const state = gameRef.current, owner = state.playerCompanyId, finance = state.slices.company.companies[owner];
      decisionRunRef.current = { regional:regionalAccounts(state),policy: { ...effective }, startedWeek: state.week, instant: instantDecision, cash: finance.cashCents,
        revenue: finance.earnedRevenueCents, accounts: state.slices.markets.cohorts.filter(cohort => cohort.companyId === owner).reduce((sum, cohort) => sum + cohort.count, 0) };
      if (instantDecision) {
        clockRef.current?.setPaused(true);
        instantTimer.current = window.setTimeout(() => stepRef.current(false), 0);
      }
      setDecisionRunActive(true); setDecisionStop(null);
      setNotice('Advancing until a selected decision, with weekly spending and the cash guard active.');
    }
  }
  function updateDecisionPolicy(policy: DecisionClockPolicy) {
    if (decisionRunRef.current) pause('Stop rules changed. Review them, then start the next decision run.');
    setDecisionPolicy(policy);
  }

  function changeSpeed(next: 1 | 2 | 5) { if (taskGateRef.current.busy) return; setSpeed(next); clockRef.current?.setSpeed(next); }

  function retrySession() {
    if (taskGateRef.current.busy || transferRef.current) return;
    pause(); suspendResults(); readyRef.current = false; sessionRef.current = 'acquiring';
    setSessionMode('acquiring'); setHydrated(false); setSessionAttempt(attempt => attempt + 1);
  }

  function submitTaskCommand(payload: CommandPayload, expectedState?: GameState, review?: OfferExpectation): Promise<import('../core/studio-tasks').StudioCommandAcknowledgement> {
    if (!canAct || transferRef.current || taskGateRef.current.busy) {
      return Promise.resolve({ status: 'rejected', reason: 'You cannot make changes yet. Check for an action in progress, a save problem, or another tab running this lab.' });
    }
    if (expectedState && gameRef.current !== expectedState) {
      return Promise.resolve({ status: 'rejected', reason: 'Your lab changed while you were planning. Check the updated costs and requirements.' });
    }
    const submittedPayload = structuredClone(payload);
    return new Promise(resolve => {
      const started = runPaintTask('command', 'Checking: ' + commandLabel(submittedPayload) + '…', (current) => {
        const result = submitCommand(current, submittedPayload, CONTENT);
        if (!result.accepted || !result.commandId) {
          const reason = result.reason?.message ?? 'This action could not be scheduled.';
          setError(reason); resolve({ status: 'rejected', reason }); return;
        }
        commit(review ? withOfferReview(result.state, result.commandId, review) : result.state); setError('');
        const effectiveWeek = result.state.week + 1;
        setNotice('Queued for Week ' + effectiveWeek + ': ' + commandLabel(submittedPayload) + '.');
        resolve({ status: 'accepted', commandId: result.commandId, effectiveWeek });
      }, true, reason => resolve({ status: 'cancelled', reason }));
      if (!started) resolve({ status: 'rejected', reason: 'Wait for the current action to finish, then try again. This action was not scheduled.' });
    });
  }

  function queue(payload: CommandPayload, review?: OfferExpectation) { void submitTaskCommand(payload, review ? game : undefined, review); }

  function withdraw(commandId: string) {
    if (!canAct || transferRef.current || runningRef.current || taskGateRef.current.busy) {
      setError('Pause the game in the tab running your lab before withdrawing a queued change.');
      return;
    }
    const result = withdrawQueuedCommand(gameRef.current, commandId, CONTENT);
    if (!result.accepted) { setError(result.reason?.message ?? 'This change could not be withdrawn.'); return; }
    commit(result.state); setError('');
    setNotice('Change withdrawn. Nothing was charged for it.');
  }

  function applyStudioPlan(draft: StudioPlanDraft, sourceHash: string) {
    if (!canAct || transferRef.current || runningRef.current || taskGateRef.current.busy) {
      return { accepted: false, message: 'Pause the game in the tab running your lab before confirming this plan.' };
    }
    const result = submitStudioPlan(gameRef.current, draft, sourceHash, CONTENT);
    if (!result.accepted) {
      const message = result.reason?.message ?? 'This plan could not be scheduled. Fix the highlighted problem and preview it again.';
      setError(message);
      return { accepted: false, message };
    }
    commit(result.state); setError('');
    const message = 'Your staff and compute plan is scheduled for Week ' + (result.state.week + 1) + '.';
    setNotice(message);
    return { accepted: true, message };
  }

  function exportSnapshot() {
    if (taskGateRef.current.busy || transferRef.current || !modelWorkspace.ready) return;
    try {
      downloadText(serializePortableSave(gameRef.current, modelWorkspace, CONTENT), 'frontier-lab-week-' + String(gameRef.current.week).padStart(4, '0') + '.json');
      setNotice('Save downloaded, including planned actions, model drafts, goals, and named blueprints.');
    } catch (error) { setError(error instanceof Error ? error.message : 'The save could not be downloaded. Your current lab is still open.'); }
  }

  function exportRecovery(kind: RecoveryKind) {
    if (taskGateRef.current.busy || transferRef.current) return;
    try {
      const result = readBrowserRecovery(kind);
      if (!result) { setError('That recovery copy is unavailable. Existing saves were not changed.'); return; }
      downloadText(result.text, result.filename);
      setNotice('Backup downloaded. Your current lab is still open.');
    } catch (error) { setError(error instanceof RecoveryArchiveError ? error.message : 'Recovery export failed. Existing saves were not changed.'); }
  }

  function reviewRecovery(kind: RecoveryKind) {
    if (!isController || transferRef.current || taskGateRef.current.busy) return;
    pause('The lab is paused while you review a recovery copy.');
    try {
      const copy = readBrowserRecovery(kind);
      if (!copy) { setError('That recovery copy is unavailable.'); return; }
      const result = deserializePortableSave(copy.text, CONTENT);
      if (!result.ok) { setError('Recovery could not open: ' + result.error); return; }
      setError(''); setResetOpen(false);
      setPendingImport({ state: withPassiveWorkforce(result.state), recovery: true,
        ...(result.workspace ? { workspace: result.workspace } : {}) });
    } catch (error) { setError(error instanceof RecoveryArchiveError ? error.message : 'Recovery could not be read. Existing saves were not changed.'); }
  }

  function openImport() {
    if (!isController || transferRef.current || taskGateRef.current.busy) return;
    pause('The game is paused while you choose a save file.');
    clockRef.current?.reset(performance.now());
    fileInputRef.current?.click();
  }

  async function chooseImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !isController || transferRef.current || taskGateRef.current.busy) return;
    pause('The game is paused while you review this save.');
    clockRef.current?.reset(performance.now());
    transferRef.current = true; setTransferBusy(true);
    try {
      if (file.size > MAX_PORTABLE_SAVE_BYTES) { setError('That save file is larger than the 3 MB import limit. Large campaigns use compressed save files. Your current lab is safe.'); return; }
      const result = deserializePortableSave(await file.text(), CONTENT);
      if (!result.ok) { setError('Import rejected: ' + result.error + ' Your current lab is unchanged.'); return; }
      setError(''); setResetOpen(false);
      setPendingImport({ state: withPassiveWorkforce(result.state), ...(result.workspace ? { workspace: result.workspace } : {}) });
    } catch { setError('That save file could not be read. Your current lab is safe.'); }
    finally { transferRef.current = false; setTransferBusy(false); }
  }

  async function replaceRun(next: GameState, message: string, workspace?: ModelWorkspaceData) {
    if (!isController || !['owner', 'memory'].includes(sessionRef.current) || transferRef.current || taskGateRef.current.busy) return;
    const replacementMode = sessionRef.current, replacedGame = gameRef.current;
    pause(); clockRef.current?.reset(performance.now());
    let savedBytes: string | undefined;
    if (sessionRef.current === 'owner') {
      let previousWorkspace: { savedBytes: string; data: ModelWorkspaceData } | undefined;
      if (modelWorkspace.ready && !writeBlockedRef.current && !choosingOriginRef.current) {
        const current = persistCurrentGame();
        if (!current?.ok) {
          setError('Your current lab could not be saved for recovery, so it is still open. Download a save or retry saving before replacing it.');
          return;
        }
        previousWorkspace = { savedBytes: current.savedBytes, data: modelWorkspace };
      }
      const result = writeBrowserSnapshotWithBytes(next, { replace: true, ...(previousWorkspace ? { previousWorkspace } : {}) });
      if (!result.ok) {
        saveFailedRef.current = true;
        setSaveStatus({ kind: 'failed', message: result.error });
        setError('The new save could not be stored, so your current lab is still open. Download a backup and try again when browser storage works.');
        setRecoveries(browserRecoveryOptions(true));
        return;
      }
      savedBytes = result.savedBytes;
    }
    transferRef.current = true; setTransferBusy(true);
    replaceResultsTimeline({ game: next, mode: sessionRef.current, savedBytes });
    replaceModelWorkspace({ game: next, mode: sessionRef.current, savedBytes });
    let restoredWorkspace = true;
    try { if (workspace) restoredWorkspace = await restoreModelWorkspace(workspace); }
    catch { restoredWorkspace = false; }
    finally { transferRef.current = false; setTransferBusy(false); }
    if (!readyRef.current || sessionRef.current !== replacementMode || gameRef.current !== replacedGame) return;
    saveFailedRef.current = false;
    commit(next); setPanelEpoch(epoch => epoch + 1);
    if (sessionRef.current === 'owner') setSaveStatus({ kind: 'saved', message: 'Saved in this browser · Week ' + next.week });
    writeBlockedRef.current = false; setWriteBlocked(false);
    choosingOriginRef.current = false;
    setChoosingOrigin(false); setPendingImport(null); setResetOpen(false); setDecisionStop(null); setDecisionSummary('');
    setError(restoredWorkspace ? '' : 'The company loaded, but its planning workspace could not be restored. Keep the downloaded file and retry loading it.'); setNotice(message);
    setRecoveries(browserRecoveryOptions());
  }

  function startOrigin(origin: CampaignOrigin) {
    const seed = 'campaign-' + Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
    // A lab the player starts here keeps its models tidy on its own: automatic evaluation and archive start on.
    replaceRun(createInitialState({ ...CONTENT, opening: { ...CONTENT.opening, seed } }, origin, { housekeepingOn: true }), CAMPAIGN_ORIGINS[origin].openingNotice);
  }

  function retrySave() {
    persistCurrentGame();
  }

  function checkSimulation() {
    runPaintTask('diagnostics', 'Checking the simulation…', (current) => {
      try {
      const result = runDiagnostics(current, CONTENT);
      setDiagnostics(result);
      setNotice(result.ok ? 'All simulation checks passed. Your company was not changed.' : 'Some simulation checks need attention. Your company was not changed.');
      } catch { setError('Simulation checks could not finish. Your company was not changed.'); }
    }, false);
  }

  const panelProps = { game, view, canAct, onQueue: queue };
  // Classic stacks the unified section screens; their links move the page by hash.
  const screenProps = (section: StudioSectionId) => ({ ...panelProps, section: getStudioSection(section), requestedPanel: null, intent: null, requestId: 0, paused,
    onOpenPanel: (panel: StudioPanelId) => { window.location.hash = '#' + panel; } });
  const decisionControls = <DecisionClockControls game={game} policy={decisionPolicy} active={decisionRunActive} canAct={canAct} stop={decisionStop} summary={decisionSummary} instant={instantDecision} onInstant={setInstantDecision} onStart={runToDecision} onChange={updateDecisionPolicy} />;
  const sections = getGameSectionVisibility(game, view);
  const nextLink = milestoneLink(view, Object.keys(game.slices.campaign.endings).length > 0);
  const currentWave = CONTENT.roadmap.find(wave => wave.status === 'current');
  const playerCommands = game.queuedCommands.filter(command => command.companyId === game.playerCompanyId);
  const latestWeek = game.slices.campaign.history.at(-1);
  // Shown on the opening screen as well: that is where a returning player first lands.
  const oldSaveNotice = oldSave && <div className="migration-note" role="status"><p>This browser holds a lab saved by a version before 1.0. Version 1.0 cannot open it, and it has not been changed or removed. Download it if you want to keep a copy.</p><button type="button" onClick={() => exportRecovery(oldSave.kind)}>Download old save</button><button type="button" onClick={() => { dismissBrowserOldSaveNotice(); setOldSave(null); }} aria-label="Dismiss old save notice">Dismiss</button></div>;
  if (choosingOrigin && !pendingImport) return <main className="campaign-opening">
    {oldSaveNotice}
    <CampaignOriginPicker onStart={startOrigin} onLoad={openImport} status={sessionMode === 'memory' ? saveStatus.message : undefined}>
      {error && <p className="error-message" role="alert">{error}</p>}
      <input className="visually-hidden" ref={fileInputRef} type="file" accept=".json,application/json" aria-label="Choose a lab save file" tabIndex={-1} onChange={chooseImport} />
    </CampaignOriginPicker>
  </main>;
  return <ModelWorkspaceProvider value={modelWorkspace}><StudioShell onWithdraw={withdraw} decisionControls={decisionControls} decisionRunActive={decisionRunActive} onRunToDecision={runToDecision} oldSaveNotice={oldSaveNotice} key={panelEpoch} results={resultsInbox} game={game} paused={paused} speed={speed} canAct={canAct} isController={isController} notice={notice} busyMessage={busyMessage} errorMessage={error} saveKind={saveStatus.kind} saveMessage={saveStatus.message} forceSaveOpen={!!pendingImport || resetOpen || writeBlocked} onToggleRunning={toggleRunning} onStep={() => step(true)} onSpeed={changeSpeed} plannerEpoch={panelEpoch} onPause={() => pause('The lab is paused while you plan next week.')} onApplyPlan={applyStudioPlan} onQueue={queue} onSubmitTask={submitTaskCommand}>
    <a className="skip-link" href="#business">Skip to company</a>
    <header className="lab-header">
      <div className="identity"><h1>Frontier Lab</h1><span className="build-tag">{currentWave ? 'Wave ' + currentWave.wave + ' · ' + currentWave.title : 'Company simulation'}</span></div>
      <div className="clock" aria-label="Simulation clock" aria-busy={!!busyMessage}><span className="week-number">Week {game.week}</span><span className="clock-status">{busyMessage || (paused ? 'Paused' : 'Running')}</span><button type="button" onClick={toggleRunning} disabled={!canAct}>{paused ? 'Resume' : 'Pause'}</button><span className="speed-controls" role="group" aria-label="Simulation speed">{([1, 2, 5] as const).map(value => <button type="button" key={value} aria-pressed={speed === value} onClick={() => changeSpeed(value)} disabled={!isController || !!busyMessage}>{value}×</button>)}</span><button type="button" onClick={() => step(true)} disabled={!canAct}>Next week</button></div>
    </header>
    {decisionControls}
    <section className="milestone-bar" aria-label="Next milestone"><div><strong>{view.nextMilestone.title}</strong><p>{view.nextMilestone.detail} <a href={nextLink.href}>{nextLink.label}</a>.</p></div><ol className="milestone-steps">{MILESTONES.map(([key, label]) => <li key={key} className={view.progress[key] ? 'done' : ''}><span aria-hidden="true">{view.progress[key] ? '✓' : '·'}</span> {label}<span className="visually-hidden">{view.progress[key] ? ', complete' : ', incomplete'}</span></li>)}</ol></section>
    <div className="notice" role="status" aria-live="polite">{busyMessage || notice}</div>
    {error && <p className="error-message classic-operation-error" role="alert">{error}</p>}
    {writeBlocked && <div className="error-message"><strong>The stored lab could not be opened.</strong> Your original save is safe. Download a backup under Your lab, then load a working save or start a new lab. The game and autosave are paused until you choose.</div>}
    {sessionMode === 'observer' && <div className="session-message"><strong>This is a read-only copy.</strong> Close the other Frontier Lab tab, then <button type="button" onClick={retrySession}>Use this tab</button>. Only one tab can run and save the game at a time.</div>}
    <CashCrisisBanner game={game} onOpen={() => { window.location.hash = '#business/loans'; }} />
    <WorldCrisisNotice game={game} />
    <CompanyNavigation sections={sections} />
    <PlayerGuide sections={sections} />
    {view.progress.firstSale && latestWeek && <section className="operating-brief" aria-label="Weekly operating summary">
      <h2>Week {latestWeek.week} at a glance</h2>
      <Metrics>
        <Metric label="Operating surplus">{formatMoney(latestWeek.revenueCents - latestWeek.operatingExpenseCents)}</Metric>
        <Metric label="Cash runway">{view.runwayWeeks === null ? 'Cash flow covers base costs' : `About ${view.runwayWeeks} weeks`}</Metric>
        <Metric label="Weakest paid service">{latestWeek.paidProductKinds ? (latestWeek.serviceBps / 100).toFixed(1) + '%' : 'No paid service yet'}</Metric>
        <Metric label="Planned actions">{playerCommands.length || 'None'}</Metric>
      </Metrics>
    </section>}
    <div className="main-columns" key={panelEpoch}>
      <div className="lab-column"><StudioWorkbenchPanel panelId="business"><BusinessPanel {...panelProps} /></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="public-trust"><PublicTrustPanel {...panelProps} /></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="people"><PeoplePanel {...panelProps} /></StudioWorkbenchPanel>{sections.market && <StudioWorkbenchPanel panelId="market"><MarketPanel {...panelProps} /></StudioWorkbenchPanel>}{sections.campaign && <StudioWorkbenchPanel panelId="campaign"><CampaignPanel {...panelProps} /></StudioWorkbenchPanel>}{sections.agents && <StudioWorkbenchPanel panelId="agents"><AgentsPanel {...panelProps} /></StudioWorkbenchPanel>}</div>
      <div className="lab-column"><StudioWorkbenchPanel panelId="data"><DataPanel {...panelProps} /></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="development-plans"><DevelopmentPlansPanel game={game} canAct={canAct} onQueue={queue} paused={paused} decisionRunActive={decisionRunActive} onRun={runToDecision} /></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="lab-projects"><LabPanel {...panelProps} /></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="models"><div id="models" className="lab-section classic-section-screen"><span id="fleet" /><span id="model-challenges" /><span id="model-corpus-compare" /><span id="deployment-variants" /><ModelsScreen {...screenProps('models')} /></div></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="patents-licensing"><PatentsPanel {...panelProps} /></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="synthetic-data"><SyntheticDataPanel game={game} canAct={canAct} onQueue={queue} /></StudioWorkbenchPanel>{sections.research && <StudioWorkbenchPanel panelId="research"><ResearchPanel {...panelProps} /></StudioWorkbenchPanel>}</div>
      <div className="lab-column compute-column"><StudioWorkbenchPanel panelId="compute"><section className="lab-section capacity-classic" aria-label="Capacity"><CapacityScreen {...panelProps} paused={paused} section={CAPACITY_SECTION} requestedPanel={null} intent={null} requestId={0} onOpenPanel={openClassicPanel} onApplyPlan={applyStudioPlan} onWithdraw={withdraw} /></section></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="product"><div id="product" className="lab-section classic-section-screen"><span id="developer-api" /><span id="release-desk" /><OffersScreen {...screenProps('offers')} /></div></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="customer-briefs"><CustomerBriefsPanel {...panelProps} /></StudioWorkbenchPanel>{sections.businessCommitments && <StudioWorkbenchPanel panelId="business-commitments"><BusinessCommitmentsPanel {...panelProps} /></StudioWorkbenchPanel>}<StudioWorkbenchPanel panelId="infrastructure"><div id="infrastructure" className="lab-section classic-section-screen"><span id="sites" /><span id="energy" /><span id="reliability" /><span id="campus" /><span id="world-map" /><SitesPowerScreen {...screenProps('sites-power')} /></div></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="chips"><div id="chips" className="lab-section classic-section-screen"><span id="fabs" /><span id="supply-chain" /><SiliconScreen {...screenProps('silicon')} /></div></StudioWorkbenchPanel></div>
    </div>
    {sections.worldGovernance && <div className="main-columns world-workbench-panels">
      <div className="lab-column"><StudioWorkbenchPanel panelId="world-governments"><GovernmentsPanel {...panelProps} /></StudioWorkbenchPanel></div>
      <div className="lab-column"><StudioWorkbenchPanel panelId="world-containment"><WorldContainmentPanel {...panelProps} /></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="contracts-tenders"><WorldTendersPanel {...panelProps} /></StudioWorkbenchPanel></div>
      <div className="lab-column"><StudioWorkbenchPanel panelId="world-crisis"><WorldCrisisPanel {...panelProps} /></StudioWorkbenchPanel><StudioWorkbenchPanel panelId="consortiums"><WorldConsortiumsPanel {...panelProps} /></StudioWorkbenchPanel></div>
    </div>}
    <JournalPanel game={game} canAct={canAct} onWithdraw={withdraw} />
    <Section title="Your lab" id="save" className="save-section">
      <div className="save-toolbar"><span className={saveStatus.kind === 'failed' ? 'save-failed' : 'save-status'} role={saveStatus.kind === 'failed' ? 'alert' : undefined}>{transferBusy ? 'Reading save…' : busyMessage || saveStatus.message}</span><div className="save-buttons"><button type="button" onClick={exportSnapshot} disabled={!hydrated || transferBusy || !!busyMessage}>Download save</button><button type="button" onClick={openImport} disabled={!isController || transferBusy || !!busyMessage}>Load save</button>{saveStatus.kind === 'failed' && !writeBlocked && sessionMode === 'owner' && <button type="button" onClick={retrySave} disabled={!!busyMessage || transferBusy}>Retry save</button>}<button type="button" disabled={!isController || transferBusy || !!busyMessage} onClick={() => { if (taskGateRef.current.busy) return; pause('The lab is paused while you review a reset.'); setPendingImport(null); setResetOpen(true); }}>New lab</button></div></div>
      <input className="visually-hidden" ref={fileInputRef} type="file" accept=".json,application/json" aria-label="Choose a lab save file" tabIndex={-1} disabled={!isController || transferBusy || !!busyMessage} onClick={() => { pause('The game is paused while you choose a save file.'); clockRef.current?.reset(performance.now()); }} onChange={chooseImport} />
      <p className="small-note"><a href="#sites">Open Sites &amp; power</a> or <a href="#chips">Silicon</a> for data centers and next-generation chips.</p>
      <p className="small-note">Your game saves in this browser. Download a save to back it up or move it to another device. The game pauses when you leave this tab, so no time passes while you’re away.</p>
      {recoveries.length > 0 && <details className="inline-details" open={writeBlocked || undefined}><summary>Recovery copies</summary><div className="recovery-options">{recoveries.some(option => option.kind === 'previous') && <button type="button" disabled={!isController || transferBusy || !!busyMessage} onClick={() => reviewRecovery('previous')}>Review previous save</button>}{recoveries.filter(option => option.week !== undefined).map(option => <button type="button" key={'restore-' + option.kind} disabled={!isController || transferBusy || !!busyMessage} onClick={() => reviewRecovery(option.kind)}>Review Week {option.week} backup</button>)}{recoveries.map(option => <button type="button" key={option.kind} onClick={() => exportRecovery(option.kind)} disabled={!!busyMessage || transferBusy}>{option.label}</button>)}</div><p className="small-note">The game keeps a backup of this lab about every three months of game time, and the three most recent are listed here. Loading another save or starting a new lab also keeps one copy of the game you left. You can download or restore any of them.</p></details>}
      {pendingImport && <div className="confirmation" role="group" aria-label={pendingImport.recovery ? 'Confirm previous save restoration' : 'Confirm loading this save'}><p>Replace this run with <strong>{pendingImport.state.slices.company.companies[pendingImport.state.playerCompanyId].name}</strong> at Week {pendingImport.state.week}? Download your current save first if you want a backup.</p><button type="button" disabled={transferBusy} onClick={() => replaceRun(pendingImport.state, pendingImport.recovery ? 'Previous save restored. The lab is paused.' : 'Save loaded. The game is paused.', pendingImport.workspace)}>{pendingImport.recovery ? 'Restore previous save' : 'Load this lab'}</button><button type="button" disabled={transferBusy} onClick={() => { if (transferRef.current) return; setPendingImport(null); setNotice(pendingImport.recovery ? 'Restoration cancelled. Your current lab is unchanged.' : 'Import cancelled. Your current lab is unchanged.'); }}>{pendingImport.recovery ? 'Keep current lab' : 'Cancel import'}</button></div>}
      {resetOpen && <CampaignOriginPicker replacing retainsBackup={sessionMode === 'owner'} onStart={startOrigin} onCancel={() => { setResetOpen(false); setNotice('Your current lab is open and paused.'); }} />}
    </Section>
    <details className="build-details" onToggle={event => setBuildOpen(event.currentTarget.open)}><summary>About this version</summary>{buildOpen && <>
      <div className="build-columns"><div><h3>What you can do</h3><p className="small-note">Start with a small lab and build an AI company. Prepare data, train models, test their skills and launch products. Hire a team, share your compute between projects and keep enough cash to pay the bills. Compete with rival labs and work toward different company ambitions.</p><p className="small-note">Grow from Basic Chat into an API, business services, support agents and coding jobs. Choose what agents may do and check their results before delivery. Collect customer feedback with permission, review it and use it in later training. Compare models, practice older skills during new training, and test behavior and safety before release. Try a new model on a small share of live traffic before switching your whole product.</p><p className="small-note">Explore research methods and repeat Architecture research to develop new custom designs. Generate and check synthetic training data, improve model efficiency and plan future capacity. Build data centers, move racks, improve their networks and specialize sites for training or serving. Design chips, test prototypes and choose a foundry; install the finished hardware or sell it to customers. Every project needs time, money and resources. The menus show its requirements before you confirm.</p><p className="small-note">Design your own models with parameter count, sparsity, a seven-skill data mix and a compute budget. The forecast calculates their potential, and prepared data determines what training can earn. Develop reasoning, long-context and multimodal skills, then measure them in a paid test. Architecture research unlocks Edge models at level 1 and Frontier models at level 3; later iterations raise future design potential with diminishing returns. Existing campaigns can continue with their earned models and progress.</p><p className="version-line">Build {CONTENT.buildVersion} · Content {game.contentVersion} · Schema {game.schemaVersion}<br />State <code>{fingerprint}</code></p><button type="button" onClick={checkSimulation} disabled={!hydrated || !!busyMessage || transferBusy}>Run simulation checks</button>{diagnostics && <div className="diagnostic-results"><p><strong>{diagnostics.ok ? 'All checks passed.' : 'Checks need attention.'}</strong> Tested on isolated copies.</p><ul>{diagnostics.checks.map(check => <li key={check.name}><span className="check-result">{check.passed ? 'PASS' : 'FAIL'}</span> <strong>{check.name}</strong><span className="small-note">{check.detail}</span></li>)}</ul></div>}</div><div><h3>Build sequence</h3><ol className="roadmap">{CONTENT.roadmap.map(wave => <li key={wave.wave}><span>Wave {wave.wave}</span><div><strong>{wave.title}</strong> <span className="muted">/ {wave.status === 'current' ? 'this build' : wave.status}</span><p className="small-note">{wave.description}</p></div></li>)}</ol></div></div>
    </>}
    </details>
    <footer className="lab-footer"><span>The computers are expensive. The ambition is yours.</span><span>1 game week = {CONTENT.clock.secondsPerWeek} seconds at 1×</span></footer>
  </StudioShell></ModelWorkspaceProvider>;
}

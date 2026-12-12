import { AUTO_EVALUATION_RULES, STANDARD_EVALUATION, type StandardEvaluationPurpose } from '../content/model-housekeeping';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import type { AutoEvaluationRecord } from '../contracts/model-housekeeping';
import { AUTO_EVALUATION_QUEUE_LIMIT } from '../contracts/model-housekeeping';
import { MODEL_EVALUATION_BATCH_LIMIT } from '../contracts/model-library';
import type { CommandPayload, CommandQuote, GameCommand, GameContent, GameState, Rejection } from '../contracts/types';
import type { EvaluationSuiteId } from '../contracts/wave2-lab';
import { isActiveLabJob } from '../contracts/wave1';
import { BASIC_SUITE, evaluationSuite } from '../modules/lab-evaluation';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { hasResearch } from '../modules/research';
import { housekeepingSettings } from '../modules/model-housekeeping';
import { inCashCrisis } from './cash-crisis';
import { checkedAdd, formatUnits } from './math';

export type StandardEvaluationStatus = 'done' | 'running' | 'queued' | 'ready' | 'waiting';
export interface StandardEvaluationSuiteView {
  suiteId: EvaluationSuiteId; name: string; purpose: StandardEvaluationPurpose; status: StandardEvaluationStatus;
  /** The report that already measured this, when `done`. */
  reportId: string | null;
  /** Why a `waiting` suite cannot be queued yet. */
  reason: string | null;
  workCUw: number; researchStaff: number;
  /** Cash fee. Evaluations charge none in this build; their cost is compute and Research points. */
  feeCents: number;
}
export interface StandardEvaluationView {
  modelId: string; companyId: string;
  suites: StandardEvaluationSuiteView[];
  /** Totals for suites not yet done, running or queued. */
  remaining: { feeCents: number; workCUw: number; researchStaff: number };
  /** The one command that queues every suite that can start now, or null. Submit it as is. */
  command: Extract<CommandPayload, { kind: 'queue_model_evaluations' }> | null;
  /** Unlocked suites outside the standard set that this model has never taken ("More tests"). */
  moreTests: { suiteId: EvaluationSuiteId; name: string }[];
  autoEvaluation: AutoEvaluationRecord | null;
}

function suiteUnlocked(state: Readonly<GameState>, companyId: string, suiteId: EvaluationSuiteId): boolean {
  const suite = evaluationSuite(suiteId);
  return !!suite && (!suite.requiredResearch || hasResearch(state, companyId, suite.requiredResearch));
}

function suiteQueued(state: Readonly<GameState>, companyId: string, modelId: string, suiteId: EvaluationSuiteId): boolean {
  return state.queuedCommands.some(command => command.companyId === companyId && (
    (command.payload.kind === 'evaluate_model' && command.payload.modelId === modelId && (command.payload.suiteId ?? BASIC_SUITE) === suiteId)
    || (command.payload.kind === 'queue_model_evaluations' && command.payload.evaluations.some(pair => pair.modelId === modelId && pair.suiteId === suiteId))));
}

/** The suites that matter for this version given what its company has unlocked and what the
 * model is: capability, behaviour and policy, plus advanced skills when it has them. Locked or
 * ineligible suites are left out. Never repeats a suite this exact version already took. */
export function getStandardEvaluation(state: Readonly<GameState>, modelId: string): StandardEvaluationView | null {
  const model = state.slices.models.versions[modelId];
  if (!model) return null;
  const companyId = model.companyId, reports = Object.values(state.slices.models.reports).filter(report => report.modelId === modelId && report.companyId === companyId);
  const hasCapabilityReport = reports.some(report => isCapabilitySuite(report.suiteId));
  const launchTest = companyId === state.playerCompanyId && state.slices.campaign.origin === 'university'
    && !state.slices.company.companies[companyId].earnedRevenueCents
    && !hasCapabilityReport;
  const advanced = Object.values(model.advancedCapabilities ?? {}).some(score => score > 0);
  const suites: StandardEvaluationSuiteView[] = [];
  for (const entry of STANDARD_EVALUATION) {
    if (!suiteUnlocked(state, companyId, entry.suiteId)) continue;
    if (launchTest && entry.suiteId === 'expanded-capabilities-1') continue;
    if (!launchTest && entry.replacedBy && suiteUnlocked(state, companyId, entry.replacedBy)
      && !reports.some(report => (report.suiteId ?? BASIC_SUITE) === entry.suiteId)) continue;
    if (entry.onlyFor === 'advanced-skills' && !advanced) continue;
    const suite = evaluationSuite(entry.suiteId)!;
    const report = reports.filter(item => (item.suiteId ?? BASIC_SUITE) === entry.suiteId).sort((a, b) => a.week - b.week || a.id.localeCompare(b.id))[0];
    const running = Object.values(state.slices.models.evaluationRuns).some(run => run.modelId === modelId && (run.suiteId ?? BASIC_SUITE) === entry.suiteId && isActiveLabJob(run.status));
    const waiting = entry.afterCapabilityReport && (!hasCapabilityReport || model.status === 'checkpoint');
    const status: StandardEvaluationStatus = report ? 'done' : running ? 'running' : suiteQueued(state, companyId, modelId, entry.suiteId) ? 'queued' : waiting ? 'waiting' : 'ready';
    suites.push({ suiteId: entry.suiteId, name: suite.name, purpose: entry.purpose, status, reportId: report?.id ?? null,
      reason: status === 'waiting' ? 'Runs once this version has a paid capability report.' : null,
      workCUw: suite.workCUw, researchStaff: suite.researchStaff, feeCents: 0 });
  }
  const open = suites.filter(suite => suite.status === 'ready' || suite.status === 'waiting');
  const remaining = open.reduce((sum, suite) => ({ feeCents: checkedAdd(sum.feeCents, suite.feeCents), workCUw: checkedAdd(sum.workCUw, suite.workCUw),
    researchStaff: checkedAdd(sum.researchStaff, suite.researchStaff) }), { feeCents: 0, workCUw: 0, researchStaff: 0 });
  const ready = suites.filter(suite => suite.status === 'ready').slice(0, MODEL_EVALUATION_BATCH_LIMIT);
  const standardIds = new Set(STANDARD_EVALUATION.map(entry => entry.suiteId));
  const taken = new Set(reports.map(report => report.suiteId ?? BASIC_SUITE));
  const moreTests = EVALUATION_SUITES.filter(suite => !standardIds.has(suite.id) && !taken.has(suite.id) && suiteUnlocked(state, companyId, suite.id))
    .map(suite => ({ suiteId: suite.id, name: suite.name }));
  return { modelId, companyId, suites, remaining,
    command: ready.length ? { kind: 'queue_model_evaluations', evaluations: ready.map(suite => ({ modelId, suiteId: suite.suiteId })) } : null,
    moreTests, autoEvaluation: state.slices.models.autoEvaluations?.[modelId] ?? null };
}

/** Whether the company queued or ran any test of this model other than automatic evaluation's. */
function labChoseTests(state: Readonly<GameState>, record: AutoEvaluationRecord): boolean {
  const ours = (runId: string) => record.queued.some(entry => runId.startsWith('evaluation-' + entry.commandId + ':'));
  return Object.values(state.slices.models.evaluationRuns).some(run => run.modelId === record.modelId && !ours(run.id))
    || state.queuedCommands.some(command => command.companyId === record.companyId && !record.queued.some(entry => entry.commandId === command.id)
      && ((command.payload.kind === 'evaluate_model' && command.payload.modelId === record.modelId)
        || (command.payload.kind === 'queue_model_evaluations' && command.payload.evaluations.some(pair => pair.modelId === record.modelId))));
}

/** Automatic tests only use development time the lab has left idle: they wait while the lab trains
 * or runs tests of its own, and for the grace period after such work finishes. */
function labDevelopmentBusy(state: Readonly<GameState>, companyId: string): string | null {
  const recent = (run: { status: string; completedWeek?: number }) => run.status === 'running' || run.status === 'paused'
    || (run.status === 'complete' && (run.completedWeek ?? -1) >= state.week - AUTO_EVALUATION_RULES.graceWeeks);
  const automatic = (runId: string) => runId.startsWith('evaluation-auto-evaluation-');
  if (Object.values(state.slices.models.trainingRuns).some(run => run.companyId === companyId && recent(run))
    || state.queuedCommands.some(command => command.companyId === companyId && command.payload.kind === 'start_training'))
    return 'Waiting while the lab trains a model.';
  if (Object.values(state.slices.models.evaluationRuns).some(run => run.companyId === companyId && !automatic(run.id) && recent(run))
    || state.queuedCommands.some(command => command.companyId === companyId && !command.id.startsWith('auto-evaluation-')
      && (command.payload.kind === 'evaluate_model' || command.payload.kind === 'queue_model_evaluations')))
    return 'Waiting while the lab runs tests of its own.';
  return null;
}

type Admit = (command: GameCommand) => { quote?: CommandQuote; rejection?: Rejection };

function developmentPlanRun(state: Readonly<GameState>, runId: string): boolean {
  return Object.values(state.slices.models.developmentPlans ?? {}).some(plan => plan.steps.some(step => step.key === 'train' && 'training-' + step.commandId === runId));
}

/** Automatic standard evaluation, for every company under the same rule. Called by the engine
 * after the weekly phases, like development plans: a training run that completed this week
 * gets a record, and each active record queues the suites that can start now as one ordinary
 * evaluation batch, within the company's weekly compute cap, never in a cash crisis and never
 * for automatic checkpoints. A week that queues nothing saves the reason. */
export function advanceAutoEvaluations(state: GameState, content: GameContent, admit: Admit): void {
  void content;
  const models = state.slices.models, week = state.week;
  for (const run of Object.values(models.trainingRuns).sort((a, b) => a.id.localeCompare(b.id))) {
    if (run.status !== 'complete' || run.completedWeek !== week || !Object.hasOwn(models.versions, run.outputModelId)
      || Object.hasOwn(models.autoEvaluations, run.outputModelId) || developmentPlanRun(state, run.id)) continue;
    const enabled = housekeepingSettings(state, run.companyId).autoEvaluate;
    models.autoEvaluations[run.outputModelId] = { modelId: run.outputModelId, companyId: run.companyId, startedWeek: week, status: enabled ? 'active' : 'stopped',
      queued: [], lastSkipReason: enabled ? null : 'Automatic evaluation is turned off for this lab.', lastCheckedWeek: week };
  }
  for (const record of Object.values(models.autoEvaluations).sort((a, b) => a.modelId.localeCompare(b.modelId))) {
    if (record.status !== 'active') continue;
    record.lastCheckedWeek = week;
    const stop = (reason: string) => { record.status = 'stopped'; record.lastSkipReason = reason; };
    const skip = (reason: string) => { record.lastSkipReason = reason; if (week - record.startedWeek >= AUTO_EVALUATION_RULES.giveUpAfterWeeks) stop(reason + ' Automatic evaluation stopped trying; run the standard evaluation yourself.'); };
    const model = models.versions[record.modelId], settings = housekeepingSettings(state, record.companyId);
    if (model.archived) { stop('The model was archived.'); continue; }
    if (!settings.autoEvaluate) { stop('Automatic evaluation was turned off.'); continue; }
    if (week < record.startedWeek + AUTO_EVALUATION_RULES.graceWeeks) continue;
    const view = getStandardEvaluation(state, record.modelId)!;
    const already = new Set(record.queued.map(entry => entry.suiteId));
    // Tests the lab chose itself take precedence: automatic evaluation stands down for this model.
    if (!record.queued.length && labChoseTests(state, record)) { record.status = 'stopped'; record.lastSkipReason = 'You chose this model’s tests yourself.'; continue; }
    const ready = view.suites.filter(suite => suite.status === 'ready' && !already.has(suite.suiteId));
    const pending = view.suites.some(suite => suite.status === 'running' || suite.status === 'queued' || (suite.status === 'waiting' && !already.has(suite.suiteId)));
    if (!ready.length) {
      if (!pending) { record.status = 'complete'; record.lastSkipReason = null; }
      continue;
    }
    if (inCashCrisis(state, record.companyId)) { skip('Not run during a cash crisis.'); continue; }
    const busy = labDevelopmentBusy(state, record.companyId);
    if (busy) { record.lastSkipReason = busy; continue; }
    const fleet = state.slices.compute.fleets[record.companyId];
    if (!fleet || fleet.cloudCU + fleet.ownedCU <= 0) { skip('No compute capacity is available for testing.'); continue; }
    if (fleet.memoryMU < model.residentMU) { skip(`Testing needs ${formatUnits(model.residentMU)} MU of memory; this lab has ${formatUnits(fleet.memoryMU)} MU.`); continue; }
    const spent = Object.values(models.autoEvaluations).filter(item => item.companyId === record.companyId)
      .reduce((sum, item) => sum + item.queued.filter(entry => entry.week === week).reduce((total, entry) => total + entry.workCUw, 0), 0);
    const chosen: typeof ready = [];
    let total = spent;
    for (const suite of ready) {
      if (total + suite.workCUw > settings.autoEvaluationWeeklyCapCUw || record.queued.length + chosen.length >= AUTO_EVALUATION_QUEUE_LIMIT) continue;
      chosen.push(suite); total += suite.workCUw;
    }
    if (!chosen.length) { skip(`The weekly limit of ${formatUnits(settings.autoEvaluationWeeklyCapCUw)} development CUw for automatic tests is used up.`); continue; }
    if (state.queuedCommands.length >= 128) { skip('The command queue is full.'); continue; }
    const command: GameCommand = { id: 'auto-evaluation-' + state.nextId, companyId: record.companyId, issuedForWeek: week + 1,
      payload: { kind: 'queue_model_evaluations', evaluations: chosen.map(suite => ({ modelId: record.modelId, suiteId: suite.suiteId })) } };
    const result = admit(command);
    if (result.rejection || !result.quote) { skip(result.rejection?.message ?? 'The tests could not be admitted.'); continue; }
    command.reservedCents = result.quote.payoffAfterBills ? 0 : result.quote.upfrontCostCents;
    state.nextId = checkedAdd(state.nextId, 1);
    state.queuedCommands.push(command);
    record.queued.push(...chosen.map(suite => ({ suiteId: suite.suiteId, commandId: command.id, week, workCUw: suite.workCUw })));
    record.lastSkipReason = null;
  }
}

/** One line for the Results entry of a completed training run. */
export function autoEvaluationSummary(state: Readonly<GameState>, modelId: string): string | null {
  const record = state.slices.models.autoEvaluations?.[modelId];
  if (!record) return null;
  const names = record.queued.map(entry => evaluationSuite(entry.suiteId)?.name ?? entry.suiteId);
  if (record.lastSkipReason) return (names.length ? `Queued ${names.join(', ')}. ` : 'Not run. ') + record.lastSkipReason;
  if (!names.length) return record.status === 'complete' ? 'Nothing left to test.' : 'Waiting to queue the standard evaluation.';
  return `${record.status === 'complete' ? 'Done' : 'Queued'}: ${names.join(', ')}.`;
}

import { assertResearchJobCancellation } from './research-job-cancellation-validation';
import { CONTENT } from '../content/catalog';
import { technologyOf } from '../content/research-eras';
import type { DesignDomain } from '../contracts/model-design';
import type { TechnologyTrial } from '../contracts/technology-trials';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameContent, GameState } from '../contracts/types';
import { isStudioTrialMethod, studioTrialFingerprint, studioTrialMetricBps } from '../modules/experiments';
import { modelExecutionHints } from '../modules/model-runtime';
import { systemApplied } from '../modules/applied-research';
import { technologyTrialDrawKey } from '../modules/technology-trials';
import { canonicalEqual } from './canonical';
import { storedTrialResultMatches } from './trial-result-validation';
import { STAFF_ROLES } from './command-shape';
import { mulDiv } from './math';
import { drawOnce } from './random';

const TRIAL_METRICS: readonly DesignDomain[] = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];
const TRIAL_FIELDS = ['id', 'commandId', 'companyId', 'researchId', 'modelId', 'modelFingerprint', 'baselineReportId', 'metric', 'method',
  'thresholdBps', 'expectedBps', 'uncertaintyBps', 'feeCents', 'role', 'requiredWork', 'requiredStaff', 'memoryMU', 'executionHints',
  'completedWork', 'physicalWork', 'completedStaff', 'assistanceStaff', 'startedWeek', 'status', 'completedWeek', 'availableWeek',
  'drawKey', 'result', 'lastProgress', 'lastBottleneck'] as const;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function record(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function count(value: unknown, max = Number.MAX_SAFE_INTEGER, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

// A trial keeps the baseline, memory and terms it was admitted with. The baseline choice and the
// archive size are admission and pruning rules, so a saved trial is checked against generous bounds.
const MAX_TRIALS_PER_COMPANY = 10_000;

function assertTrialAdmission(state: GameState, key: string, trial: TechnologyTrial, content: GameContent): void {
  const { models, research, company } = state.slices;
  check(record(trial) && Object.keys(trial).length === TRIAL_FIELDS.length + Number(Object.hasOwn(trial, 'cancellation')) && TRIAL_FIELDS.every(field => Object.hasOwn(trial, field)),
    'Technology trial record has missing or unknown fields.');
  const command = state.commandReceipts[trial.commandId];
  check(key === trial.id && key === 'trial:' + trial.commandId && !Object.hasOwn(research.trials, key)
    && Object.hasOwn(company.companies, trial.companyId) && command?.status === 'accepted' && command.week === trial.startedWeek
    && count(trial.startedWeek, state.week, 1) && technologyOf(trial.researchId, content)?.trial,
  'Technology trial has no matching admission or discovery.');
  const model = models.versions[trial.modelId], report = models.reports[trial.baselineReportId];
  check(model && model.companyId === trial.companyId && !model.scenarioStart && (model.createdWeek ?? 0) < trial.startedWeek
    && TRIAL_METRICS.includes(trial.metric) && report?.companyId === trial.companyId && report.modelId === model.id && report.week < trial.startedWeek
    && trial.expectedBps === studioTrialMetricBps(report, trial.metric), 'Technology trial lost its exact paid baseline.');
  check(isStudioTrialMethod(trial.method) && trial.modelFingerprint === studioTrialFingerprint(model)
    && trial.drawKey === technologyTrialDrawKey(trial.companyId, trial.researchId, trial.modelFingerprint, trial.method),
  'Technology trial changed its tested model, method or deterministic draw.');
  const { modelArchitecture, modelFamily, requiresFastFabric } = modelExecutionHints(model);
  check(Number.isSafeInteger(trial.memoryMU) && trial.memoryMU >= 0
    && canonicalEqual(trial.executionHints, { modelArchitecture, modelFamily, ...(requiresFastFabric ? { requiresFastFabric } : {}) }),
  'Technology trial changed the tested model’s hardware or memory requirement.');
  const feeId = key + ':fee', fee = company.ledger.find(row => row.id === feeId);
  check(count(trial.feeCents, Number.MAX_SAFE_INTEGER, 100) && company.postedFacts[feeId] === true
    && (!fee || fee.companyId === trial.companyId && fee.sourceId === trial.id && fee.week === trial.startedWeek
      && fee.category === 'operating' && fee.kind === 'expense' && fee.amountCents === trial.feeCents),
  'Technology trial changed its paid fee.');
}

function assertTrialProgress(state: GameState, trial: TechnologyTrial): void {
  check(count(trial.requiredWork, Number.MAX_SAFE_INTEGER, U) && trial.requiredWork % U === 0
    && count(trial.requiredStaff, Number.MAX_SAFE_INTEGER, 1) && STAFF_ROLES.includes(trial.role)
    && count(trial.completedWork, trial.requiredWork) && count(trial.completedStaff, trial.requiredStaff)
    && count(trial.physicalWork) && (trial.completedWork === 0) === (trial.physicalWork === 0)
    && count(trial.expectedBps, 10000) && count(trial.thresholdBps, 10000)
    && count(trial.uncertaintyBps, 10000)
    && count(trial.lastProgress, Math.max(trial.completedWork, trial.completedStaff))
    && typeof trial.lastBottleneck === 'string' && trial.lastBottleneck.length <= 2000,
  'Technology trial progress or frozen terms exceed their bounds.');
  check(count(trial.assistanceStaff, trial.completedStaff)
    && (trial.assistanceStaff === 0 || trial.role === 'research' && systemApplied(state, trial.companyId, 'research-assistant')
      // Structural bound: AI research staff never exceed ten times the human effort on the trial.
      && trial.assistanceStaff <= mulDiv(trial.completedStaff - trial.assistanceStaff, 100_000, 10000)),
  'Technology trial assistant work exceeds its funded staff contribution.');
  assertResearchJobCancellation(state, trial);
  const fullyWorked = trial.completedWork === trial.requiredWork && trial.completedStaff === trial.requiredStaff;
  if (trial.status !== 'complete') {
    check((trial.status === 'running' || trial.status === 'paused' || trial.status === 'cancelled') && !fullyWorked && trial.completedWeek === null
      && trial.availableWeek === null && trial.result === null, 'An unfinished technology trial has a result or skipped completion.');
    return;
  }
  check(fullyWorked && count(trial.completedWeek, state.week, trial.startedWeek) && trial.availableWeek === trial.completedWeek + 1
    && storedTrialResultMatches(trial.result, trial.expectedBps, trial.thresholdBps, trial.uncertaintyBps,
      trial.method, drawOnce(state.seed, 'research:' + trial.drawKey)),
  'Technology trial result does not match its paid work and deterministic draw.');
}

/** Read only frozen terms after admission. Later changes to research balance cannot requote a trial. */
export function assertTechnologyTrials(state: GameState, content: GameContent = CONTENT): void {
  const trials = state.slices.research.technologyTrials;
  check(record(trials), 'Technology trials collection is missing.');
  const counts = new Map<string, number>(), attempts = new Set<string>(), earlier = new Map<string, TechnologyTrial>();
  for (const [key, trial] of Object.entries(trials).sort((a, b) => a[1].startedWeek - b[1].startedWeek || a[0].localeCompare(b[0]))) {
    assertTrialAdmission(state, key, trial, content);
    assertTrialProgress(state, trial);
    const count = (counts.get(trial.companyId) ?? 0) + 1;
    check(count <= MAX_TRIALS_PER_COMPANY, 'Technology trial archive exceeds its company limit.');
    counts.set(trial.companyId, count);
    const scope = JSON.stringify([trial.companyId, trial.researchId]);
    const previous = earlier.get(scope);
    check(!previous || (previous.status === 'cancelled' ? previous.cancellation!.week <= trial.startedWeek
      : previous.completedWeek !== null && previous.completedWeek < trial.startedWeek && !previous.result?.accepted),
      'Technology trial overlaps another trial or repeats accepted proof.');
    earlier.set(scope, trial);
    const identity = JSON.stringify([scope, trial.modelFingerprint, trial.method]);
    check(!attempts.has(identity), 'Technology trial repeated the same exact model fingerprint and method.');
    attempts.add(identity);
  }
}

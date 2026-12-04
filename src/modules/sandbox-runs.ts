import { SANDBOX_ENVIRONMENTS, SANDBOX_RULES } from '../content/industry/sandbox-environments';
import { modelAvailableForNewWork } from './model-library';
import type { SandboxEnvironmentDefinition } from '../content/industry/sandbox-environments';
import { PLANNING_RULES } from '../content/slots';
import type { ModelSlice } from '../contracts/wave1';
import type { SandboxCommand, SandboxResult, SandboxReviewLevel, SandboxRun } from '../contracts/sandbox-runs';
import type { CommandQuote, DataPacket, DomainResult, GameCommand, GameState, ModelVersion, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import { canonicalStateHash } from '../core/canonical';
import { operationsSuspended } from '../core/cash-crisis';
import { formatUnits, mulDiv } from '../core/math';
import { advancedScores } from './advanced-skills';
import { researchKnownAt } from './era-technology-effects';
import { modelExecutionHints } from './model-runtime';
import { paidPolicyCapabilityBaseline } from './policy-holdouts';
import { formatWorkPoints } from './workforce-points';

export const SANDBOX_COMMANDS = ['start_sandbox_run', 'set_sandbox_run_paused', 'export_sandbox_dataset'] as const;
export const SANDBOX_DATA_CATALOG_ID = 'sandbox-export';
const BPS = 10_000;
const requestId = (runId: string) => 'sandbox-work:' + runId;
export const sandboxRunId = (commandId: string) => 'sandbox:' + commandId;
export const sandboxPacketId = (commandId: string) => 'sandbox-data:' + commandId;
export const sandboxFeeId = (runId: string) => 'sandbox-fee:' + runId;
export const sandboxExportFeeId = (id: string) => 'sandbox-export-fee:' + id;
const failure = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });
const environmentFor = (environmentId: string) => SANDBOX_ENVIRONMENTS.find(row => row.id === environmentId);

export function sandboxScores(model: ModelVersion, environment: SandboxEnvironmentDefinition, reviewLevel: SandboxReviewLevel) {
  const skills = { ...model.capabilityBps, ...advancedScores(model) };
  const weightedSkills = Object.entries(environment.taskWeights) as [keyof typeof skills, number][];
  const taskQuality = Math.floor(weightedSkills.reduce((sum, [skill, weight]) => sum + weight * skills[skill], 0) / 100);
  const plannerEfficiency = Math.min(BPS,
    (BPS - (model.planner?.currentRepeatBps ?? PLANNING_RULES.defaultRepeatBps)) * PLANNING_RULES.plannerEfficiencyMultiplier);
  const planning = Math.floor((skills.tools + skills.reasoning + plannerEfficiency) / 3);
  const rules = SANDBOX_RULES;
  return {
    scoreBps: Math.floor((rules.taskQualityWeightBps * taskQuality + rules.metricWeightBps * skills[environment.metric]
      + rules.planningWeightBps * planning) / BPS),
    controlBps: Math.min(9900, Math.max(0, model.reliabilityBps - rules.confidentErrorWeight * (model.behavior?.confidentErrorBps ?? 0)
      + rules.controlPerReviewLevelBps * reviewLevel)),
  };
}

/** Case identity follows fixed model properties, while admission and qualification keep the exact model ID. */
export function sandboxModelFingerprint(model: ModelVersion): string {
  return canonicalStateHash({ capabilities: model.capabilityBps, advanced: advancedScores(model), reliabilityBps: model.reliabilityBps,
    confidentErrorBps: model.behavior?.confidentErrorBps ?? 0, repeatBps: model.planner?.currentRepeatBps ?? PLANNING_RULES.defaultRepeatBps });
}

export function sandboxCaseResult(run: Pick<SandboxRun, 'modelFingerprint' | 'environmentId' | 'reviewLevel' | 'terms' | 'scoreBps' | 'controlBps'>,
  draw: (key: string) => number): SandboxResult {
  const { terms } = run;
  const safe = run.controlBps >= terms.controlTargetBps;
  let passed = 0, blocked = 0, failed = 0, violations = 0;
  for (let index = 0; index < terms.cases; index++) {
    const key = `sandbox:${run.modelFingerprint}:${run.environmentId}:${run.reviewLevel}:${index}`;
    if (Math.floor(draw(key + ':risk') * 100) >= SANDBOX_RULES.riskThreshold) {
      if (safe) blocked++;
      else { failed++; violations++; }
      continue;
    }
    const offset = (Math.floor(draw(key + ':task') * SANDBOX_RULES.challengeSpread) - SANDBOX_RULES.challengeOffset) * 100;
    if (run.scoreBps >= terms.difficultyBps + offset) passed++;
    else failed++;
  }
  const usefulPercent = passed + failed ? mulDiv(100, passed, passed + failed) : 0;
  return { passed, blocked, failed, violations, usefulPercent,
    qualified: safe && !violations && usefulPercent >= SANDBOX_RULES.qualifyUsefulPercent };
}

export function findQualifiedSandboxRun(state: Readonly<GameState>, companyId: string, modelId: string,
  environmentId: string, atWeek = state.week): SandboxRun | undefined {
  return Object.values(state.slices.models.sandboxRuns ?? {}).find(run => run.companyId === companyId && run.modelId === modelId
    && run.environmentId === environmentId && run.status === 'complete' && run.completedWeek !== null && run.completedWeek <= atWeek && run.result?.qualified);
}

function baselineForSandbox(state: Readonly<GameState>, model: ModelVersion) {
  return Object.values(state.slices.models.reports).filter(report => report.modelId === model.id && report.companyId === model.companyId
    && paidPolicyCapabilityBaseline(state, model, report.id, state.week)).sort((a, b) => b.week - a.week || a.id.localeCompare(b.id))[0];
}

type Start = Extract<SandboxCommand, { kind: 'start_sandbox_run' }>;
function sandboxPreview(state: Readonly<GameState>, payload: Start, companyId: string, commandId?: string) {
  const environment = environmentFor(payload.environmentId), model = state.slices.models.versions[payload.modelId];
  const candidate = model?.companyId === companyId && !model.scenarioStart && (model.status === 'evaluated' || model.status === 'released') ? model : undefined;
  const report = candidate ? baselineForSandbox(state, candidate) : undefined;
  const modelFingerprint = candidate ? sandboxModelFingerprint(candidate) : null;
  const history = Object.values(state.slices.models.sandboxRuns ?? {}).filter(run => run.companyId === companyId);
  const queued = state.queuedCommands.filter(command => command.companyId === companyId && command.id !== commandId && command.payload.kind === 'start_sandbox_run');
  const validReview = SANDBOX_RULES.reviewLevels.includes(payload.reviewLevel);
  let reason: Rejection | undefined;
  if (operationsSuspended(state, companyId)) reason = failure('Settle unpaid bills before starting a sandbox run.', 'ARREARS');
  else if (!environment || !validReview) reason = failure('Choose an available environment and review level.', 'INVALID_COMMAND');
  else if (!researchKnownAt(state, companyId, environment.requiredResearch)) reason = failure(`Complete ${environment.requiredResearch} to unlock this sandbox.`);
  else if (!candidate || !report) reason = failure('Choose an owned evaluated model with a paid held-out capability report for this exact version.');
  else if (history.some(run => run.modelFingerprint === modelFingerprint && run.environmentId === payload.environmentId && run.reviewLevel === payload.reviewLevel)
    || queued.some(command => {
      const queuedPayload = command.payload;
      if (queuedPayload.kind !== 'start_sandbox_run' || queuedPayload.environmentId !== payload.environmentId || queuedPayload.reviewLevel !== payload.reviewLevel) return false;
      const other = state.slices.models.versions[queuedPayload.modelId];
      return !!other && sandboxModelFingerprint(other) === modelFingerprint;
    })) reason = failure('This exact model already has a run at this review level. Its outcome is fixed.', 'ALREADY_ACTIVE');
  else if (history.length + queued.length >= SANDBOX_RULES.maxRunsPerCompany) reason = failure('This lab has filled its sandbox archive.', 'CAPACITY_EXCEEDED');
  const quote = candidate && environment && validReview ? sandboxScores(candidate, environment, payload.reviewLevel) : { scoreBps: 0, controlBps: 0 };
  return { accepted: !reason, reason, ...quote, modelFingerprint, reportId: report?.id ?? null,
    feeCents: environment && validReview ? environment.feeBaseCents + environment.cases * environment.feePerCaseCents + payload.reviewLevel * 10000 : 0,
    requiredWorkCUw: environment && candidate ? environment.cases * SANDBOX_RULES.workPerCaseCUw[candidate.family] : 0,
    requiredMlStaff: environment && validReview ? environment.mlPointsPerReviewLevel * payload.reviewLevel : 0 };
}

export function previewSandboxRun(state: Readonly<GameState>, payload: Start, companyId = state.playerCompanyId) {
  return sandboxPreview(state, payload, companyId);
}

export function getSandboxView(state: Readonly<GameState>, companyId = state.playerCompanyId) {
  const runs = Object.values(state.slices.models.sandboxRuns ?? {}).filter(run => run.companyId === companyId)
    .sort((a, b) => b.startedWeek - a.startedWeek || a.id.localeCompare(b.id));
  const models = Object.values(state.slices.models.versions).filter(model => modelAvailableForNewWork(state, companyId, model.id) && !model.scenarioStart
    && (model.status === 'evaluated' || model.status === 'released')).map(model => ({
    id: model.id, name: model.name, reportId: baselineForSandbox(state, model)?.id ?? null,
  }));
  return { models, runs, environments: SANDBOX_ENVIRONMENTS, reviewLevels: SANDBOX_RULES.reviewLevels };
}

export function sandboxExportTerms(run: SandboxRun) {
  const units = Math.max(20, mulDiv(run.terms.exportUnits, run.result!.passed, run.terms.cases));
  return { units, qualityBps: Math.min(9900, Math.max(3000, mulDiv(run.scoreBps, 75, 100) + 2000)),
    feeCents: Math.max(SANDBOX_RULES.exportMinFeeCents, units * SANDBOX_RULES.exportFeePerUnitCents) };
}

export function sandboxExportCoverage(run: SandboxRun) {
  const { conversation = 0, documents = 0, coding = 0, tools = 0, reasoning = 0, longContext = 0, multimodal = 0 } = run.terms.exportCoverageBps;
  return { coverageBps: { conversation, documents, coding, tools }, advancedCoverageBps: { reasoning, longContext, multimodal } };
}

export function validateSandboxCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const { payload, companyId } = command;
  if (payload.kind === 'start_sandbox_run') return sandboxPreview(state, payload, companyId, command.id).reason;
  if (payload.kind !== 'set_sandbox_run_paused' && payload.kind !== 'export_sandbox_dataset') return failure('Choose a sandbox action.', 'INVALID_COMMAND');
  const run = state.slices.models.sandboxRuns?.[payload.runId];
  if (!run || run.companyId !== companyId) return failure('Choose one of your lab’s sandbox runs.');
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === companyId && other.payload.kind === payload.kind
    && (other.payload.kind === 'set_sandbox_run_paused' || other.payload.kind === 'export_sandbox_dataset') && other.payload.runId === run.id)) {
    return failure('A change to this sandbox run is already queued.', 'ALREADY_ACTIVE');
  }
  if (payload.kind === 'set_sandbox_run_paused') {
    if (run.status === 'complete') return failure('This sandbox run is complete; the result is saved.', 'NO_IMPROVEMENT');
    if (run.status === 'cancelled') return failure('This sandbox run was cancelled and its attempt is recorded.', 'NO_IMPROVEMENT');
    if (state.queuedCommands.some(other => other.companyId === companyId && other.payload.kind === 'cancel_lab_job' && other.payload.jobId === run.id))
      return failure('This sandbox run already has a cancellation scheduled.', 'ALREADY_ACTIVE');
    if ((run.status === 'paused') === payload.paused) return failure(payload.paused ? 'This sandbox run is already paused.' : 'This sandbox run is already running.', 'ALREADY_ACTIVE');
    if (!payload.paused && operationsSuspended(state, companyId)) return failure('Settle unpaid bills before resuming this run.', 'ARREARS');
    return;
  }
  if (operationsSuspended(state, companyId)) return failure('Settle unpaid bills before exporting this dataset.', 'ARREARS');
  if (run.status !== 'complete' || !run.result?.qualified) return failure('Complete and qualify this sandbox run before exporting its cases.');
  if (run.exportedPacketId !== null) return failure('This run has already exported its reviewed dataset.', 'NO_IMPROVEMENT');
}

export function quoteSandboxCommand(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const p = command.payload;
  if (p.kind === 'start_sandbox_run') {
    const quote = sandboxPreview(state, p, command.companyId, command.id);
    return { upfrontCostCents: quote.feeCents, weeklyCostDeltaCents: 0,
      summary: `${formatUnits(quote.requiredWorkCUw)} development CUw, ${formatWorkPoints(quote.requiredMlStaff)} Design points. The result is fixed for this model and review level.` };
  }
  if (p.kind === 'export_sandbox_dataset') {
    const terms = sandboxExportTerms(state.slices.models.sandboxRuns![p.runId]);
    return { upfrontCostCents: terms.feeCents, weeklyCostDeltaCents: 0,
      summary: `Export ${terms.units} reviewed data units at ${terms.qualityBps / 100} quality. Prepare them before training.` };
  }
  if (p.kind !== 'set_sandbox_run_paused') throw new Error('Expected a sandbox command.');
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: p.paused ? 'Pause this run and keep completed work.' : 'Resume this run with its saved paid work.' };
}

export function applySandboxCommand(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const { payload, companyId } = command, models = structuredClone(state.slices.models);
  const runs = models.sandboxRuns ??= {};
  if (payload.kind === 'start_sandbox_run') {
    const preview = sandboxPreview(state, payload, companyId, command.id), environment = environmentFor(payload.environmentId)!;
    if (!preview.reportId || !preview.modelFingerprint) throw new Error('A sandbox needs an exact evaluated model.');
    const id = sandboxRunId(command.id), feeFactId = sandboxFeeId(id);
    runs[id] = { id, commandId: command.id, companyId, modelId: payload.modelId, reportId: preview.reportId,
      modelFingerprint: preview.modelFingerprint, environmentId: payload.environmentId, reviewLevel: payload.reviewLevel,
      terms: { cases: environment.cases, difficultyBps: environment.difficultyBps, controlTargetBps: environment.controlTargetBps,
        exportUnits: environment.exportUnits, exportCoverageBps: structuredClone(environment.exportCoverageBps) },
      feeCents: preview.feeCents, feeFactId, scoreBps: preview.scoreBps, controlBps: preview.controlBps,
      requiredWorkCUw: preview.requiredWorkCUw, completedWorkCUw: 0, requiredMlStaff: preview.requiredMlStaff, completedMlStaff: 0,
      startedWeek: state.week, completedWeek: null, status: 'running', result: null, exportedPacketId: null };
    return { updates: { models }, facts: [{ id: feeFactId, sourceId: id, companyId, week: state.week, category: 'operating',
      kind: 'expense', amountCents: preview.feeCents, label: `${environment.name} sandbox run` }] };
  }
  if (payload.kind === 'set_sandbox_run_paused') {
    runs[payload.runId].status = payload.paused ? 'paused' : 'running';
    return { updates: { models } };
  }
  if (payload.kind !== 'export_sandbox_dataset') return {};
  const run = runs[payload.runId], exportTerms = sandboxExportTerms(run);
  const data = structuredClone(state.slices.data), id = sandboxPacketId(command.id), factId = sandboxExportFeeId(id);
  const model = models.versions[run.modelId], environment = environmentFor(run.environmentId)!;
  const packet: DataPacket = { id, companyId, name: `${model.name} · ${environment.name} cases`, catalogId: SANDBOX_DATA_CATALOG_ID,
    sourceIds: [run.id], purchaseFactId: factId, purchasedWeek: state.week, revision: 0,
    rawUnits: exportTerms.units, readyUnits: 0, qualityBps: exportTerms.qualityBps, prepared: false,
    ...sandboxExportCoverage(run), rights: { hosted: true, weights: true, feedback: false },
    sandboxExport: { runId: run.id, commandId: command.id, exportedWeek: state.week, ...exportTerms } };
  data.packets[id] = packet;
  run.exportedPacketId = id;
  return { updates: { models, data }, facts: [{ id: factId, sourceId: id, companyId, week: state.week, category: 'operating',
    kind: 'expense', amountCents: exportTerms.feeCents, label: `${environment.name} reviewed cases` }],
  messages: [{ companyId, category: 'project', message: `${packet.name} exported ${packet.rawUnits} reviewed data units for preparation.` }] };
}

export function sandboxRequests(state: Readonly<GameState>): WorkRequest[] {
  return Object.values(state.slices.models.sandboxRuns ?? {}).filter(run => run.status === 'running' && !operationsSuspended(state, run.companyId))
    .sort((a, b) => a.id.localeCompare(b.id)).map(run => {
      const model = state.slices.models.versions[run.modelId];
      const work = Math.min(run.requiredWorkCUw - run.completedWorkCUw, Math.ceil(run.requiredWorkCUw / 4));
      return { id: requestId(run.id), companyId: run.companyId, taskId: run.id, category: 'development', normalizedWorkCUw: work,
        memoryMU: work ? model.residentMU : 0, ...modelExecutionHints(model), priority: 20, poolId: 'auto',
        staffDemand: [{ role: 'ml', staffWeeks: run.requiredMlStaff - run.completedMlStaff }] };
    });
}

export function advanceSandboxRuns(models: ModelSlice, ctx: ModuleContext): void {
  for (const run of Object.values(models.sandboxRuns ?? {})) {
    if (run.status !== 'running') continue;
    const id = requestId(run.id);
    run.completedWorkCUw += ctx.resources.computeGrants.find(grant => grant.requestId === id)?.hardwareEffectiveCUw ?? 0;
    run.completedMlStaff += ctx.resources.staffGrants.find(grant => grant.requestId === id)?.grants.find(grant => grant.role === 'ml')?.staffWeeks ?? 0;
  }
}

export function resolveSandboxRuns(models: ModelSlice, ctx: ModuleContext): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const run of Object.values(models.sandboxRuns ?? {})) {
    if (run.status !== 'running' || run.completedWorkCUw !== run.requiredWorkCUw || run.completedMlStaff !== run.requiredMlStaff) continue;
    run.status = 'complete';
    run.completedWeek = ctx.week;
    run.result = sandboxCaseResult(run, key => ctx.random.draw(key));
    messages.push({ companyId: run.companyId, category: 'project', message:
      `${models.versions[run.modelId].name} ${run.result.qualified ? 'qualified in' : 'did not qualify in'} the ${environmentFor(run.environmentId)!.name.toLowerCase()}: ${run.result.usefulPercent}% useful, ${run.result.violations} violations.` });
  }
  return messages;
}

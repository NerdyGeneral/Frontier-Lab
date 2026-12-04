import { isOpenResearchJob } from './research-jobs';
import { modelAvailableForNewWork } from './model-library';
import { CONTENT } from '../content/catalog';
import { technologyOf } from '../content/research-eras';
import { TECHNOLOGY_TRIAL_METHODS, TECHNOLOGY_TRIAL_RULES } from '../content/technology-trials';
import type { TechnologyDefinition, TechnologyTrialSpec } from '../contracts/research-eras';
import type { StartTechnologyTrial, TechnologyTrial, TrialMethodId } from '../contracts/technology-trials';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CommandQuote, DomainResult, EvaluationReport, GameCommand, GameContent, GameState, ModelVersion, ModuleContext,
  Rejection, ResearchSlice, WorkRequest } from '../contracts/types';
import { operationsSuspended } from '../core/cash-crisis';
import { checkedAdd, formatMoney, formatUnits, mulDiv } from '../core/math';
import { getAISystemMetrics } from './ai-systems';
import { isStudioTrialMethod, isStudioTrialReport, resolveStudioTrialResult, studioTrialChanceBps, studioTrialFingerprint, studioTrialMetricBps } from './experiments';
import { researchKnownAt, researchThroughput } from './era-technology-effects';
import { modelExecutionHints } from './model-runtime';
import { eraLockedReason } from './research-gates';
import { formatWorkPoints, WORK_POINT_LABELS } from './workforce-points';

const BPS = 10_000;
const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);
const reject = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });
const trialWorkId = (trialId: string): string => trialId + ':work';

export const technologyTrialDrawKey = (companyId: string, researchId: string, modelFingerprint: string, method: TrialMethodId): string =>
  `trial:${companyId}:${researchId}:${modelFingerprint}:${method}`;

export function technologyTrialTerms(spec: TechnologyTrialSpec, method: TrialMethodId,
  factors = { researchStaffBps: BPS, trialWorkBps: BPS, trialNoiseBps: BPS }) {
  const terms = TECHNOLOGY_TRIAL_METHODS[method];
  const points = Math.max(1, mulDiv(spec.baseWork, terms.workBps * factors.trialWorkBps, BPS * BPS, 'nearest'));
  return {
    points,
    feeCents: Math.max(100, mulDiv(spec.baseFeeCents, terms.feeBps, BPS)),
    requiredStaff: mulDiv(Math.max(1, mulDiv(points, 1, TECHNOLOGY_TRIAL_RULES.pointsPerStaffWeek, 'nearest')) * U,
      factors.researchStaffBps, BPS, 'ceil'),
    requiredWork: mulDiv(points, 1, TECHNOLOGY_TRIAL_RULES.pointsPerComputeWeek, 'ceil') * U,
    uncertaintyBps: Math.max(TECHNOLOGY_TRIAL_RULES.minUncertaintyBps, mulDiv(terms.uncertaintyBps, factors.trialNoiseBps, BPS)),
  };
}

function availableModel(model: ModelVersion | undefined, companyId: string, week: number): model is ModelVersion {
  return !!model && model.companyId === companyId && !model.scenarioStart && (model.createdWeek ?? 0) <= week;
}

export function technologyTrialBaseline(state: Readonly<GameState>, model: ModelVersion, metric: TechnologyTrial['metric'], atWeek = state.week) {
  return Object.values(state.slices.models.reports).filter(report => report.companyId === model.companyId && report.modelId === model.id
    && isStudioTrialReport(state, report, metric, atWeek)).sort((a, b) => b.week - a.week || byId(a, b))[0];
}

function companyTrials(state: Readonly<GameState>, companyId: string): TechnologyTrial[] {
  return Object.values(state.slices.research.technologyTrials).filter(trial => trial.companyId === companyId);
}

export function findTechnologyTrialProof(state: Readonly<GameState>, companyId: string, researchId: string, atWeek = state.week): TechnologyTrial | undefined {
  return companyTrials(state, companyId).find(trial => trial.researchId === researchId && trial.status === 'complete'
    && trial.result?.accepted && trial.availableWeek !== null && trial.availableWeek <= atWeek);
}

function startTrialRejection(state: Readonly<GameState>, command: GameCommand, payload: StartTechnologyTrial,
  technology: TechnologyDefinition | undefined, candidate: ReturnType<typeof technologyTrialCandidate>, content: GameContent): Rejection | undefined {
  const companyId = command.companyId;
  if (operationsSuspended(state, companyId)) return reject('This lab has unpaid bills and cannot continue. Inspect or export this run, or start a new lab.', 'ARREARS');
  if (!isStudioTrialMethod(payload.method)) return reject('Choose an available trial method.', 'INVALID_COMMAND');
  if (!technology) return reject('Choose an experimental technology.');
  if (!technology.implemented || technology.arrives !== '1.2') return reject(`Arrives in release ${technology.arrives}.`);
  if (!technology.trial) return reject('Choose an experimental technology.');
  const locked = eraLockedReason(state, companyId, technology.era, content);
  if (locked) return reject(locked);
  if (researchKnownAt(state, companyId, technology.id)) return reject('Your company already knows this technology.', 'NO_IMPROVEMENT');
  const missing = technology.requires.find(researchId => !researchKnownAt(state, companyId, researchId));
  if (missing) return reject(`Complete ${missing} before running this trial.`);
  if (!candidate) return reject('Choose an available model your company owns.');
  if (!candidate.baselineReportId) return reject('Finish a paid held-out test of this skill on the exact model version.');
  const trials = companyTrials(state, companyId);
  const related = trials.filter(trial => trial.researchId === technology.id);
  if (related.some(trial => trial.result?.accepted)) return reject('This technology already has accepted trial evidence.', 'NO_IMPROVEMENT');
  const queued = state.queuedCommands.filter(other => other.id !== command.id && other.companyId === companyId && other.payload.kind === 'start_technology_trial');
  if (related.some(trial => isOpenResearchJob(trial.status))
    || queued.some(other => other.payload.kind === 'start_technology_trial' && other.payload.researchId === technology.id)) {
    return reject('A trial for this technology is already running, paused or queued.', 'ALREADY_ACTIVE');
  }
  if (related.some(trial => trial.modelFingerprint === candidate.modelFingerprint && trial.method === payload.method)) {
    return reject('This exact version has already been tested with this method. Change the method or develop a new version. Trials cannot be rerolled.', 'ALREADY_ACTIVE');
  }
  const pendingEraTrials = queued.filter(other => other.payload.kind === 'start_technology_trial'
    && !!technologyOf(other.payload.researchId, content)?.trial).length;
  if (trials.length + pendingEraTrials >= TECHNOLOGY_TRIAL_RULES.archiveLimit) {
    return reject('This lab has filled its technology trial archive.', 'CAPACITY_EXCEEDED');
  }
}

function technologyTrialCandidate(state: Readonly<GameState>, companyId: string, modelId: string, metric: TechnologyTrial['metric'], atWeek: number) {
  const model = state.slices.models.versions[modelId];
  if (!availableModel(model, companyId, state.week)) return null;
  return trialCandidate(model, metric, technologyTrialBaseline(state, model, metric, atWeek));
}

function trialCandidate(model: ModelVersion, metric: TechnologyTrial['metric'], report: EvaluationReport | undefined) {
  return { modelId: model.id, name: model.name, modelFingerprint: studioTrialFingerprint(model), baselineReportId: report?.id ?? null,
    expectedBps: report ? studioTrialMetricBps(report, metric) ?? null : null };
}

export function getTechnologyTrialCandidates(state: Readonly<GameState>, researchId: string, companyId = state.playerCompanyId, content = CONTENT) {
  const trial = technologyOf(researchId, content)?.trial;
  if (!trial) return [];
  const history = companyTrials(state, companyId).filter(row => row.researchId === researchId);
  const reports = new Map<string, EvaluationReport>();
  for (const report of Object.values(state.slices.models.reports)) {
    if (report.companyId !== companyId) continue;
    const existing = reports.get(report.modelId);
    if (existing && (existing.week > report.week || (existing.week === report.week && byId(existing, report) < 0))) continue;
    if (isStudioTrialReport(state, report, trial.metric, state.week)) reports.set(report.modelId, report);
  }
  return Object.values(state.slices.models.versions).filter(model => availableModel(model, companyId, state.week) && modelAvailableForNewWork(state, companyId, model.id))
    .sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || byId(a, b)).map(model => {
      const candidate = trialCandidate(model, trial.metric, reports.get(model.id));
      const usedMethods: Partial<Record<TrialMethodId, TechnologyTrial>> = {};
      for (const attempt of history) if (attempt.modelFingerprint === candidate.modelFingerprint) usedMethods[attempt.method] = attempt;
      return { ...candidate, usedMethods };
    });
}

function trialPreview(state: Readonly<GameState>, command: GameCommand, payload: StartTechnologyTrial, content: GameContent) {
  const technology = technologyOf(payload.researchId, content), spec = technology?.trial;
  const candidate = spec ? technologyTrialCandidate(state, command.companyId, payload.modelId, spec.metric, state.week) : null;
  const reason = startTrialRejection(state, command, payload, technology, candidate, content);
  const terms = spec && isStudioTrialMethod(payload.method) ? technologyTrialTerms(spec, payload.method,
    researchThroughput(state, command.companyId, state.week, content))
    : { points: 0, feeCents: 0, requiredStaff: 0, requiredWork: 0, uncertaintyBps: 0 };
  const expectedBps = candidate?.expectedBps ?? null, thresholdBps = spec?.thresholdBps ?? null;
  return {
    ...terms, accepted: !reason, reason, role: technology?.role ?? null, metric: spec?.metric ?? null,
    expectedBps, thresholdBps, baselineReportId: candidate?.baselineReportId ?? null, modelFingerprint: candidate?.modelFingerprint ?? null,
    memoryMU: candidate ? getAISystemMetrics(state.slices.models.versions[payload.modelId]).residentMU : 0,
    probabilityBps: expectedBps !== null && thresholdBps !== null && isStudioTrialMethod(payload.method)
      ? studioTrialChanceBps(expectedBps, thresholdBps, terms.uncertaintyBps, payload.method) : null,
  };
}

export function previewTechnologyTrial(state: Readonly<GameState>, payload: StartTechnologyTrial, companyId = state.playerCompanyId, content = CONTENT) {
  return trialPreview(state, { id: 'preview-technology-trial', companyId, issuedForWeek: state.week + 1, payload }, payload, content);
}

export function validateTechnologyTrialCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const { payload, companyId } = command;
  if (payload.kind === 'start_technology_trial') {
    const technology = technologyOf(payload.researchId, content);
    const candidate = technology?.trial ? technologyTrialCandidate(state, companyId, payload.modelId, technology.trial.metric, state.week) : null;
    return startTrialRejection(state, command, payload, technology, candidate, content);
  }
  if (payload.kind !== 'set_technology_trial_paused') return reject('Choose a technology trial action.', 'INVALID_COMMAND');
  const trial = state.slices.research.technologyTrials[payload.trialId];
  if (!trial || trial.companyId !== companyId || !isOpenResearchJob(trial.status)) return reject('Choose one of your unfinished trials.');
  if ((trial.status === 'paused') === payload.paused) return reject(payload.paused ? 'This trial is already paused.' : 'This trial is already running.', 'ALREADY_ACTIVE');
  if (!payload.paused && operationsSuspended(state, companyId)) return reject('Clear unpaid bills before resuming the trial.', 'ARREARS');
}

export function quoteTechnologyTrialCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): CommandQuote {
  const { payload } = command;
  if (payload.kind === 'set_technology_trial_paused') {
    return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
      summary: payload.paused ? 'Pause this trial and keep paid progress.' : 'Resume the same paid trial.' };
  }
  if (payload.kind !== 'start_technology_trial') throw new Error('Expected a technology trial command.');
  const trial = trialPreview(state, command, payload, content), method = TECHNOLOGY_TRIAL_METHODS[payload.method];
  if (!trial.role) throw new Error('Technology trial has no staff role.');
  const odds = method.acceptable ? `${Math.round((trial.probabilityBps ?? 0) / 100)}% chance of accepted proof.` : 'A Pilot trial scouts the model. Proof requires Controlled or Replication.';
  return { upfrontCostCents: trial.feeCents, weeklyCostDeltaCents: 0,
    summary: `${method.name} costs ${formatMoney(trial.feeCents)}, ${formatWorkPoints(trial.requiredStaff)} ${WORK_POINT_LABELS[trial.role]} points and ${formatUnits(trial.requiredWork)} research CUw with ${formatUnits(trial.memoryMU)} MU. ${odds} Uncertainty is ±${trial.uncertaintyBps / 100} points.` };
}

export function applyTechnologyTrialCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): DomainResult {
  const { payload, companyId } = command, research = structuredClone(state.slices.research);
  if (payload.kind === 'set_technology_trial_paused') {
    const trial = research.technologyTrials[payload.trialId];
    trial.status = payload.paused ? 'paused' : 'running';
    trial.lastProgress = 0;
    trial.lastBottleneck = payload.paused ? 'Paused by you. Paid work is preserved.' : '';
    return { updates: { research } };
  }
  if (payload.kind !== 'start_technology_trial') return {};
  const technology = technologyOf(payload.researchId, content)!, spec = technology.trial!;
  const model = state.slices.models.versions[payload.modelId];
  const candidate = technologyTrialCandidate(state, companyId, model.id, spec.metric, state.week);
  if (!candidate?.baselineReportId || candidate.expectedBps === null) throw new Error('Technology trial lost its exact paid baseline.');
  const { feeCents, requiredWork, requiredStaff, uncertaintyBps } = technologyTrialTerms(spec, payload.method,
    researchThroughput(state, companyId, state.week, content));
  const { modelArchitecture, modelFamily, requiresFastFabric } = modelExecutionHints(model);
  const id = 'trial:' + command.id;
  const trial: TechnologyTrial = {
    id, commandId: command.id, companyId, researchId: technology.id, modelId: model.id, modelFingerprint: candidate.modelFingerprint,
    baselineReportId: candidate.baselineReportId, metric: spec.metric, method: payload.method, thresholdBps: spec.thresholdBps,
    expectedBps: candidate.expectedBps, uncertaintyBps, feeCents, role: technology.role, requiredWork, requiredStaff,
    memoryMU: getAISystemMetrics(model).residentMU, executionHints: { modelArchitecture, modelFamily, ...(requiresFastFabric ? { requiresFastFabric } : {}) },
    completedWork: 0, physicalWork: 0, completedStaff: 0, assistanceStaff: 0,
    startedWeek: state.week, status: 'running', completedWeek: null, availableWeek: null,
    drawKey: technologyTrialDrawKey(companyId, technology.id, candidate.modelFingerprint, payload.method),
    result: null, lastProgress: 0, lastBottleneck: 'Waiting for trial staff and connected research compute.',
  };
  research.technologyTrials[id] = trial;
  const method = TECHNOLOGY_TRIAL_METHODS[trial.method].name;
  return { updates: { research }, facts: [{ id: id + ':fee', companyId, week: state.week, sourceId: id,
    category: 'operating', kind: 'expense', amountCents: feeCents, label: method + ' for ' + technology.name }],
  messages: [{ companyId, category: 'project', message: `${method} for ${technology.name} funded. The trial tests ${model.name} using its own paid staff and compute.` }] };
}

export function technologyTrialRequests(state: Readonly<GameState>): WorkRequest[] {
  return Object.values(state.slices.research.technologyTrials).filter(trial =>
    trial.status === 'running' && !operationsSuspended(state, trial.companyId)).sort(byId).map(trial => {
    const modelFit = modelExecutionHints(state.slices.models.versions[trial.modelId]).modelFit;
    return {
      id: trialWorkId(trial.id), companyId: trial.companyId, taskId: trial.id, category: 'research', workloadKind: 'inference',
      normalizedWorkCUw: trial.requiredWork - trial.completedWork, memoryMU: trial.completedWork < trial.requiredWork ? trial.memoryMU : 0,
      ...trial.executionHints, ...(modelFit ? { modelFit } : {}), priority: TECHNOLOGY_TRIAL_RULES.requestPriority, poolId: 'auto',
      staffDemand: [{ role: trial.role, staffWeeks: trial.requiredStaff - trial.completedStaff }],
    };
  });
}

export function advanceTechnologyTrials(research: ResearchSlice, ctx: ModuleContext): void {
  const staffGrants = new Map(ctx.resources.staffGrants.map(grant => [grant.requestId, grant.grants]));
  const computeGrants = new Map(ctx.resources.computeGrants.map(grant => [grant.requestId, grant]));
  for (const trial of Object.values(research.technologyTrials).sort(byId)) {
    if (trial.status !== 'running') continue;
    const requestId = trialWorkId(trial.id), compute = computeGrants.get(requestId);
    const work = compute?.hardwareEffectiveCUw ?? 0, staff = staffGrants.get(requestId)?.find(grant => grant.role === trial.role)?.staffWeeks ?? 0;
    if (work > trial.requiredWork - trial.completedWork || staff > trial.requiredStaff - trial.completedStaff
      || (work > 0 && (compute?.memoryMU ?? 0) < trial.memoryMU)) {
      throw new Error('Technology trial grant exceeds its remaining work or lacks the full model workspace.');
    }
    trial.completedWork = checkedAdd(trial.completedWork, work);
    trial.physicalWork = checkedAdd(trial.physicalWork, work ? compute!.physicalCUw : 0);
    trial.completedStaff = checkedAdd(trial.completedStaff, staff);
    trial.lastProgress = work || staff;
    trial.lastBottleneck = [
      trial.completedWork < trial.requiredWork && !work ? 'Allocate compatible research compute and memory.' : '',
      trial.completedStaff < trial.requiredStaff && !staff ? `Allocate ${WORK_POINT_LABELS[trial.role]} points.` : '',
    ].filter(Boolean).join(' ');
  }
}

export function independentTrialAssistant(trial: TechnologyTrial, assistant: ModelVersion): boolean {
  return trial.modelId !== assistant.id && trial.modelFingerprint !== studioTrialFingerprint(assistant);
}

function applyTrialAssistance(research: ResearchSlice, state: Readonly<GameState>, week: number): void {
  for (const receipt of Object.values(state.slices.fleet.receipts)) {
    if (receipt.week !== week) continue;
    const assignment = state.slices.fleet.assignments[receipt.assignmentId];
    if (assignment?.slotId !== 'research-assistant') continue;
    const assistant = state.slices.models.versions[assignment.modelId];
    for (const effect of receipt.effects) {
      if (effect.kind !== 'trial-staff') continue;
      const trial = research.technologyTrials[effect.trialId];
      if (!trial || trial.status !== 'running' || trial.role !== 'research' || trial.companyId !== assignment.companyId
        || !assistant || !independentTrialAssistant(trial, assistant) || effect.staffWeeks > trial.requiredStaff - trial.completedStaff) {
        throw new Error('Research assistant exceeded this technology trial’s eligible staff work.');
      }
      trial.completedStaff = checkedAdd(trial.completedStaff, effect.staffWeeks);
      trial.assistanceStaff = checkedAdd(trial.assistanceStaff, effect.staffWeeks);
    }
  }
}

export function resolveTechnologyTrials(research: ResearchSlice, state: Readonly<GameState>, ctx: ModuleContext): NonNullable<DomainResult['messages']> {
  applyTrialAssistance(research, state, ctx.week);
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const trial of Object.values(research.technologyTrials).sort(byId)) {
    if (trial.status !== 'running' || trial.completedWork !== trial.requiredWork || trial.completedStaff !== trial.requiredStaff) continue;
    trial.status = 'complete';
    trial.completedWeek = ctx.week;
    trial.availableWeek = ctx.week + 1;
    trial.lastBottleneck = '';
    trial.result = resolveStudioTrialResult(trial.expectedBps, trial.thresholdBps, trial.uncertaintyBps, trial.method, ctx.random.draw(trial.drawKey));
    const name = technologyOf(trial.researchId, ctx.content)?.name ?? trial.researchId;
    const progress = trial.result.accepted ? 'Proof is available next week.' : 'The result remains in the trial archive.';
    messages.push({ companyId: trial.companyId, category: 'project', message: `${name} trial ${trial.result.outcome}. ${progress}` });
  }
  return messages;
}

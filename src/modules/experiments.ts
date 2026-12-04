import { isOpenResearchJob } from './research-jobs';
import { modelAvailableForNewWork } from './model-library';
import { STUDIO_EXPERIMENT_IDS, STUDIO_EXPERIMENT_LINES, STUDIO_EXPERIMENT_RULES as RULES, STUDIO_EXPERIMENTS, STUDIO_TRIAL_METHODS } from '../content/training-studio-experiments';
import type { DesignDomain } from '../contracts/model-design';
import type { StudioExperiment, StudioExperimentCommand, StudioExperimentId, StudioExperimentOutcome, StudioTrial, StudioTrialMethod, StudioTrialResult } from '../contracts/studio-experiments';
import type { CommandQuote, DataPacket, DataSlice, DomainResult, EvaluationReport, GameCommand, GameContent, GameState, ModelVersion, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import type { ResearchProject, ResearchSlice } from '../contracts/wave2-lab';
import { operationsSuspended } from '../core/cash-crisis';
import { canonicalStateHash } from '../core/canonical';
import { checkedAdd, formatMoney, formatUnits, mulDiv } from '../core/math';
import { advancedScores } from './advanced-skills';
import { getAISystemMetrics } from './ai-systems';
import { isStudioExperimentId, studioExperimentKey, studioExperimentStatus } from './experimental-models';
import { isPaidChallengeReport } from './model-challenges';
import { modelExecutionHints } from './model-runtime';
import { studioModelExperimentForOutput } from './studio-model-lineage';
import { WORK_POINT_LABELS, formatWorkPoints } from './workforce-points';

export { isStudioExperimentId, studioExperimentStatus, studioExperimentUse, unprovenModelExperiments, prototypeReleaseRejection } from './experimental-models';
export const STUDIO_EXPERIMENT_COMMANDS = ['start_technology_trial', 'set_technology_trial_paused', 'abandon_studio_experiment'] as const;
const reject = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });
const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);
export const studioTrialWorkId = (id: string) => id + ':work';
export const studioTrialDrawKey = (companyId: string, researchId: StudioExperimentId, fingerprint: string, method: StudioTrialMethod) =>
  `trial:${companyId}:${researchId}:${fingerprint}:${method}`;
export const studioExperimentDrawKey = (companyId: string, researchId: StudioExperimentId) => 'experiment:' + studioExperimentKey(companyId, researchId);
export const experimentAbandonmentFactId = (researchId: StudioExperimentId, commandId: string) => `abandon:${researchId}:${commandId}`;

export function studioExperimentOutcome(draw: number, weights: StudioExperiment['outcomeWeightsBps']): StudioExperimentOutcome {
  const roll = draw * 10000;
  return roll < weights.strong ? 'strong' : roll < weights.strong + weights.asForecast ? 'as-forecast' : 'weak';
}

export const isStudioTrialMethod = (id: unknown): id is StudioTrialMethod => typeof id === 'string' && Object.hasOwn(STUDIO_TRIAL_METHODS, id);
const isCoreMetric = (metric: DesignDomain): metric is keyof EvaluationReport['capabilityBps'] =>
  metric === 'conversation' || metric === 'documents' || metric === 'coding' || metric === 'tools';
export const studioTrialMetricBps = (report: EvaluationReport, metric: DesignDomain): number | undefined =>
  isCoreMetric(metric) ? report.capabilityBps[metric] : report.advancedCapabilities?.[metric];
export function isStudioTrialReport(state: Readonly<GameState>, report: EvaluationReport, metric: DesignDomain, atWeek: number): boolean {
  return report.suiteId === (isCoreMetric(metric) ? 'expanded-capabilities-1' : 'advanced-capabilities-1')
    && studioTrialMetricBps(report, metric) !== undefined && isPaidChallengeReport(state, report, atWeek);
}
export function studioTrialFingerprint(model: ModelVersion): string {
  const design = model.modelDesign ? { ...model.modelDesign.spec } : null;
  if (design) Reflect.deleteProperty(design, 'name');
  return canonicalStateHash({ capabilityBps: model.capabilityBps, advancedCapabilities: advancedScores(model), reliabilityBps: model.reliabilityBps,
    behavior: model.behavior ?? null, metrics: getAISystemMetrics(model), design });
}
export function usesTestedExperiment(state: Readonly<GameState>, model: ModelVersion, researchId: StudioExperimentId): boolean {
  const design = model.modelDesign;
  if (!design?.studio.experimental?.some(use => use.researchId === researchId)) return false;
  if (researchId === 'T5') return design.spec.architecture.backbone === 'neuro-symbolic';
  if (researchId === 'T16') return design.spec.architecture.retrievalNative === true;
  const operation = studioModelExperimentForOutput(state, model.id);
  return operation?.status === 'complete' && operation.terms.kind === 'merge';
}

function candidateFor(state: Readonly<GameState>, model: ModelVersion, researchId: StudioExperimentId) {
  const use = model.modelDesign?.studio.experimental?.find(item => item.researchId === researchId);
  if (!use || model.scenarioStart || (model.createdWeek ?? 0) > state.week || !usesTestedExperiment(state, model, researchId)) return null;
  const baseline = Object.values(state.slices.models.reports).filter(report => report.companyId === model.companyId && report.modelId === model.id
    && isStudioTrialReport(state, report, use.metric, state.week)).sort((a, b) => b.week - a.week || byId(a, b))[0];
  return { use, baseline, fingerprint: studioTrialFingerprint(model), expectedBps: baseline ? studioTrialMetricBps(baseline, use.metric)! : null };
}

export function resolveStudioTrialResult(expectedBps: number, thresholdBps: number, uncertaintyBps: number, method: StudioTrialMethod, draw: number): StudioTrialResult {
  const offset = Math.floor(draw * (2 * uncertaintyBps + 1)) - uncertaintyBps;
  const observedBps = Math.max(0, Math.min(RULES.maximumObservedBps, expectedBps + offset));
  const lowerBps = Math.max(0, observedBps - uncertaintyBps);
  const accepted = method !== 'pilot' && lowerBps >= thresholdBps;
  return { observedBps, lowerBps, accepted, outcome: accepted ? 'accepted' : observedBps + uncertaintyBps < thresholdBps ? 'negative' : 'inconclusive' };
}
export function studioTrialChanceBps(expectedBps: number, thresholdBps: number, uncertaintyBps: number, method: StudioTrialMethod): number {
  if (method === 'pilot' || thresholdBps + uncertaintyBps > RULES.maximumObservedBps) return 0;
  const possibilities = 2 * uncertaintyBps + 1;
  return mulDiv(Math.min(possibilities, Math.max(0, expectedBps - thresholdBps + 1)), 10000, possibilities, 'nearest');
}
export function studioTrialTerms(method: StudioTrialMethod) {
  const recipe = STUDIO_TRIAL_METHODS[method];
  return { feeCents: mulDiv(RULES.baseTrialFeeCents, recipe.feeBps, 10000), requiredWork: recipe.work,
    requiredStaff: recipe.staff, uncertaintyBps: Math.max(RULES.minimumUncertaintyBps, recipe.uncertaintyBps) };
}

type StartTrial = Extract<StudioExperimentCommand, { kind: 'start_technology_trial' }>;
function trialRejection(state: Readonly<GameState>, command: GameCommand, p: StartTrial & { researchId: StudioExperimentId }, candidate: ReturnType<typeof candidateFor>): Rejection | undefined {
  const { companyId } = command, status = studioExperimentStatus(state, companyId, p.researchId);
  if (status === 'locked') return reject('Complete the experiment research before testing a prototype.');
  const trials = Object.values(state.slices.research.trials).filter(trial => trial.companyId === companyId);
  if (status === 'proven' || trials.some(trial => trial.researchId === p.researchId && trial.result?.accepted))
    return reject('This experimental design already has accepted proof.', 'NO_IMPROVEMENT');
  const model = state.slices.models.versions[p.modelId];
  if (!model || model.companyId !== companyId || !candidate) return reject('Choose an available model built using this experiment.');
  if (!candidate.baseline) return reject('Run a paid capability evaluation measuring this exact model’s trial skill first.');
  if (candidate.use.thresholdBps < RULES.minimumTrialThresholdBps)
    return reject(`The design’s trial threshold must reach ${RULES.minimumTrialThresholdBps / 100}. Build a stronger prototype in the trial skill.`);
  if (trials.some(trial => trial.researchId === p.researchId && trial.modelFingerprint === candidate.fingerprint && trial.method === p.method))
    return reject('This exact design has already used this trial method. Choose another method or train a different version.', 'ALREADY_ACTIVE');
  if (trials.some(trial => trial.researchId === p.researchId && isOpenResearchJob(trial.status))
    || state.queuedCommands.some(other => other.id !== command.id && other.companyId === companyId && other.payload.kind === 'start_technology_trial'
      && other.payload.researchId === p.researchId)) return reject('A trial for this experiment is already running, paused or queued.', 'ALREADY_ACTIVE');
  if (trials.length >= RULES.maximumTrialsPerCompany) return reject('This lab has filled its trial history.', 'CAPACITY_EXCEEDED');
}

export function validateStudioExperimentCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const p = command.payload;
  if (p.kind === 'start_technology_trial') {
    if (!isStudioExperimentId(p.researchId)) return reject('Choose a Studio prototype.', 'INVALID_COMMAND');
    if (operationsSuspended(state, command.companyId)) return reject('Clear your unpaid bills before funding a new trial.', 'ARREARS');
    const model = state.slices.models.versions[p.modelId];
    return trialRejection(state, command, { ...p, researchId: p.researchId },
      model?.companyId === command.companyId ? candidateFor(state, model, p.researchId) : null);
  }
  if (p.kind === 'set_technology_trial_paused') {
    const trial = state.slices.research.trials[p.trialId];
    if (!trial || trial.companyId !== command.companyId || !isOpenResearchJob(trial.status)) return reject('Choose one of your unfinished trials.');
    if ((trial.status === 'paused') === p.paused) return reject(p.paused ? 'This trial is already paused.' : 'This trial is already running.', 'ALREADY_ACTIVE');
    if (!p.paused && operationsSuspended(state, command.companyId)) return reject('Clear unpaid bills before resuming a trial.', 'ARREARS');
    return;
  }
  if (p.kind !== 'abandon_studio_experiment') return reject('Choose an experimental research action.', 'INVALID_COMMAND');
  if (studioExperimentStatus(state, command.companyId, p.researchId) !== 'prototype') return reject('Only a newly researched prototype can be abandoned.');
  const experiment = state.slices.research.experiments[studioExperimentKey(command.companyId, p.researchId)];
  if (experiment.trialIds.some(id => state.slices.research.trials[id].result?.accepted))
    return reject('This prototype already has an accepted trial.', 'NO_IMPROVEMENT');
}

export function previewStudioTrial(state: Readonly<GameState>, payload: StartTrial, companyId = state.playerCompanyId) {
  const terms = studioTrialTerms(payload.method);
  const model = state.slices.models.versions[payload.modelId];
  const candidate = model?.companyId === companyId && isStudioExperimentId(payload.researchId) ? candidateFor(state, model, payload.researchId) : null;
  const command: GameCommand = { id: 'preview-studio-trial', companyId, issuedForWeek: state.week + 1, payload };
  const reason = validateStudioExperimentCommand(state, command);
  const expectedBps = candidate?.expectedBps ?? null, thresholdBps = candidate?.use.thresholdBps ?? null;
  return { ...terms, accepted: !reason, reason, expectedBps, thresholdBps, memoryMU: model?.residentMU ?? 0,
    probabilityBps: expectedBps !== null && thresholdBps !== null ? studioTrialChanceBps(expectedBps, thresholdBps, terms.uncertaintyBps, payload.method) : null };
}

export function quoteStudioExperimentCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): CommandQuote {
  const p = command.payload;
  if (p.kind === 'set_technology_trial_paused') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: p.paused ? 'Pause next week. Paid work and the selected test are preserved.' : 'Resume the same paid trial next week.' };
  if (p.kind !== 'start_technology_trial') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: 'Keep this option at weak prototype strength. Recover reviewed Trial logs and save staff time on the next experiment in this line.' };
  const preview = previewStudioTrial(state, p, command.companyId), role = content.research.find(row => row.id === p.researchId)!.role;
  const odds = p.method === 'pilot' ? 'A Pilot trial can scout the design and cannot prove it.'
    : `${Math.round((preview.probabilityBps ?? 0) / 100)}% chance of accepted proof with this model.`;
  return { upfrontCostCents: preview.feeCents, weeklyCostDeltaCents: 0,
    summary: `${STUDIO_TRIAL_METHODS[p.method].name} costs ${formatMoney(preview.feeCents)}, ${formatWorkPoints(preview.requiredStaff)} ${WORK_POINT_LABELS[role]} points and ${formatUnits(preview.requiredWork)} research CUw with ${formatUnits(preview.memoryMU)} MU. ${odds} The uncertainty is ±${preview.uncertaintyBps / 100} points.` };
}

function failExperiment(experiment: StudioExperiment, source: string, week: number): void {
  if (experiment.failedWeek !== null || experiment.provenWeek !== null) return;
  experiment.status = 'failed'; experiment.failedWeek = week; experiment.failureSource = source;
}

export function applyStudioExperimentCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): DomainResult {
  const p = command.payload, research = structuredClone(state.slices.research), { companyId } = command;
  if (p.kind === 'set_technology_trial_paused') {
    const trial = research.trials[p.trialId]; trial.status = p.paused ? 'paused' : 'running';
    trial.lastProgress = 0; trial.lastBottleneck = p.paused ? 'Paused by you. Paid trial progress is preserved.' : '';
    return { updates: { research } };
  }
  if (p.kind !== 'start_technology_trial' && p.kind !== 'abandon_studio_experiment') return {};
  if (!isStudioExperimentId(p.researchId)) throw new Error('Expected a Studio prototype.');
  const experiment = research.experiments[studioExperimentKey(companyId, p.researchId)], name = STUDIO_EXPERIMENTS[p.researchId].name;
  if (p.kind === 'abandon_studio_experiment') {
    failExperiment(experiment, command.id, state.week);
    return { updates: { research }, facts: [{ id: experimentAbandonmentFactId(p.researchId, command.id), companyId, week: state.week,
      sourceId: studioExperimentKey(companyId, p.researchId), category: 'operating', kind: 'expense', amountCents: 0, label: name + ' abandonment receipt' }],
    messages: [{ companyId, category: 'project', message: `${name} stays a weak internal prototype. Its Trial logs become available next week.` }] };
  }
  const model = state.slices.models.versions[p.modelId], candidate = candidateFor(state, model, p.researchId)!;
  const id = 'trial:' + command.id, terms = studioTrialTerms(p.method);
  const { modelArchitecture, modelFamily, requiresFastFabric } = modelExecutionHints(model);
  const executionHints = { modelArchitecture, modelFamily, ...(requiresFastFabric ? { requiresFastFabric } : {}) };
  const trial: StudioTrial = { id, commandId: command.id, companyId, researchId: p.researchId, modelId: model.id, modelFingerprint: candidate.fingerprint,
    baselineReportId: candidate.baseline!.id, metric: candidate.use.metric, method: p.method, thresholdBps: candidate.use.thresholdBps, expectedBps: candidate.expectedBps!,
    ...terms, role: content.research.find(row => row.id === p.researchId)!.role, memoryMU: model.residentMU, executionHints,
    startedWeek: state.week, status: 'running', completedWeek: null, availableWeek: null, result: null,
    drawKey: studioTrialDrawKey(companyId, p.researchId, candidate.fingerprint, p.method),
    completedWork: 0, physicalWork: 0, completedStaff: 0, assistanceStaff: 0, lastProgress: 0, lastBottleneck: 'Waiting for trial staff and connected research compute.' };
  research.trials[id] = trial; experiment.trialIds.push(id);
  return { updates: { research }, facts: [{ id: id + ':fee', companyId, week: state.week, sourceId: id,
    category: 'operating', kind: 'expense', amountCents: trial.feeCents, label: STUDIO_TRIAL_METHODS[p.method].name + ' for ' + name }],
  messages: [{ companyId, category: 'project', message: `${STUDIO_TRIAL_METHODS[p.method].name} paid. Real staff and research compute run the exact tested model.` }] };
}

export function studioTrialRequests(state: Readonly<GameState>): WorkRequest[] {
  return Object.values(state.slices.research.trials).filter(trial => trial.status === 'running' && !operationsSuspended(state, trial.companyId)).sort(byId).map(trial => {
    const modelFit = modelExecutionHints(state.slices.models.versions[trial.modelId]).modelFit;
    return {
      id: studioTrialWorkId(trial.id), companyId: trial.companyId, taskId: trial.id, category: 'research', workloadKind: 'inference',
      normalizedWorkCUw: trial.requiredWork - trial.completedWork, memoryMU: trial.completedWork < trial.requiredWork ? trial.memoryMU : 0,
      ...trial.executionHints, ...(modelFit ? { modelFit } : {}), priority: RULES.requestPriority, poolId: 'auto', staffDemand: [{ role: trial.role, staffWeeks: trial.requiredStaff - trial.completedStaff }],
    };
  });
}

export function advanceStudioTrials(research: ResearchSlice, ctx: ModuleContext, staffGrants: Record<string, number>): void {
  for (const trial of Object.values(research.trials).sort(byId)) {
    if (trial.status !== 'running') continue;
    const requestId = studioTrialWorkId(trial.id);
    const compute = ctx.resources.computeGrants.find(grant => grant.requestId === requestId);
    const work = compute?.hardwareEffectiveCUw ?? 0;
    const staff = ctx.resources.staffGrants.find(grant => grant.requestId === requestId)?.grants.find(grant => grant.role === trial.role)?.staffWeeks ?? 0;
    if (work > trial.requiredWork - trial.completedWork || staff > trial.requiredStaff - trial.completedStaff || work && (compute?.memoryMU ?? 0) < trial.memoryMU)
      throw new Error('Trial grant exceeds its remaining work or lacks the full model workspace.');
    trial.completedWork = checkedAdd(trial.completedWork, work); trial.physicalWork = checkedAdd(trial.physicalWork, work ? compute!.physicalCUw : 0);
    trial.completedStaff = checkedAdd(trial.completedStaff, staff); staffGrants[trial.id] = staff;
    trial.lastProgress = work || staff;
    trial.lastBottleneck = [
      trial.completedWork < trial.requiredWork && !work ? 'Allocate compatible research compute and memory.' : '',
      trial.completedStaff < trial.requiredStaff && !staff ? `Allocate ${WORK_POINT_LABELS[trial.role]} points.` : '',
    ].filter(Boolean).join(' ');
  }
}

export function discoverStudioExperiment(research: ResearchSlice, project: ResearchProject, ctx: ModuleContext): void {
  if (!isStudioExperimentId(project.researchId)) return;
  const key = studioExperimentKey(project.companyId, project.researchId);
  if (research.experiments[key]) return;
  const outcomeWeightsBps = { strong: RULES.outcomes.strong.weightBps, asForecast: RULES.outcomes['as-forecast'].weightBps };
  const outcome = studioExperimentOutcome(ctx.random.draw(studioExperimentDrawKey(project.companyId, project.researchId)), outcomeWeightsBps);
  research.experiments[key] = { researchId: project.researchId, companyId: project.companyId, outcome, outcomeWeightsBps, status: 'prototype',
    outcomeScaleBps: RULES.outcomes[outcome].scaleBps, failureScaleBps: RULES.outcomes.weak.scaleBps,
    drawnWeek: ctx.week, failedWeek: null, failureSource: null, failureTerms: { ...RULES.failure }, discount: null, provenWeek: null, trialIds: [] };
}

export function resolveStudioTrials(research: ResearchSlice, ctx: ModuleContext): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const trial of Object.values(research.trials).sort(byId)) {
    if (trial.status !== 'running' || trial.completedWork !== trial.requiredWork || trial.completedStaff !== trial.requiredStaff) continue;
    trial.status = 'complete'; trial.completedWeek = ctx.week; trial.availableWeek = ctx.week + 1;
    trial.result = resolveStudioTrialResult(trial.expectedBps, trial.thresholdBps, trial.uncertaintyBps, trial.method, ctx.random.draw(trial.drawKey));
    trial.lastBottleneck = '';
    if (trial.result.outcome === 'negative') failExperiment(research.experiments[studioExperimentKey(trial.companyId, trial.researchId)], trial.id, ctx.week);
    messages.push({ companyId: trial.companyId, category: 'project', message: `Trial ${trial.result.outcome}. Review the evidence for ${STUDIO_EXPERIMENTS[trial.researchId].name}.` });
  }
  return messages;
}

export function commitStudioTrials(research: ResearchSlice, state: Readonly<GameState>, week: number): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const trial of Object.values(research.trials).sort(byId)) {
    if (!trial.result?.accepted || trial.availableWeek === null || trial.availableWeek > week) continue;
    const experiment = research.experiments[studioExperimentKey(trial.companyId, trial.researchId)];
    if (experiment.provenWeek !== null) continue;
    experiment.status = 'proven'; experiment.provenWeek = trial.availableWeek;
    const company = state.slices.company.companies[trial.companyId];
    messages.push({ companyId: trial.companyId, category: 'project', public: true,
      message: `${company.name} proved ${STUDIO_EXPERIMENTS[trial.researchId].name.toLowerCase()}. Models using this design can now qualify for customers.` });
  }
  return messages;
}

export const TRIAL_LOGS_CATALOG_ID = 'studio-trial-logs';
export const experimentLogPacketId = (experiment: StudioExperiment) => `trial-logs:${experiment.companyId}:${experiment.researchId}`;
export function experimentLogPacket(experiment: StudioExperiment): DataPacket {
  const id = experimentLogPacketId(experiment), { behaviorUnits, qualityBps } = experiment.failureTerms;
  return { id, companyId: experiment.companyId, catalogId: TRIAL_LOGS_CATALOG_ID, name: `Trial logs · ${STUDIO_EXPERIMENTS[experiment.researchId].name}`,
    rawUnits: behaviorUnits, readyUnits: behaviorUnits, qualityBps, behaviorUnits, broadUnits: 0, coverageBps: { conversation: 0, documents: 0, coding: 0, tools: 0 },
    rights: { hosted: true, weights: true, feedback: false }, prepared: true, sourceIds: [id], revision: 0 };
}
const logDue = (experiment: StudioExperiment, data: Readonly<DataSlice>, week: number): boolean =>
  experiment.failedWeek !== null && experiment.failedWeek < week && !data.packets[experimentLogPacketId(experiment)];
export function experimentLogsPending(state: Readonly<GameState>, week: number): boolean {
  return Object.values(state.slices.research.experiments).some(experiment => logDue(experiment, state.slices.data, week));
}
export function commitExperimentLogs(data: DataSlice, state: Readonly<GameState>, week: number): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const experiment of Object.values(state.slices.research.experiments)) {
    if (!logDue(experiment, data, week)) continue;
    const packet = experimentLogPacket(experiment); data.packets[packet.id] = packet;
    messages.push({ companyId: experiment.companyId, category: 'delivery', message: `${packet.name} are ready for alignment training.` });
  }
  return messages;
}

export function availableExperimentDiscount(research: Readonly<ResearchSlice>, companyId: string, researchId: string, week: number): StudioExperiment | undefined {
  const line = STUDIO_EXPERIMENT_LINES[researchId];
  return line ? Object.values(research.experiments).filter(item => item.companyId === companyId && item.researchId !== researchId
    && item.failedWeek !== null && item.failedWeek < week && item.discount === null && STUDIO_EXPERIMENT_LINES[item.researchId] === line)
    .sort((a, b) => a.failedWeek! - b.failedWeek! || a.researchId.localeCompare(b.researchId))[0] : undefined;
}

export function getStudioExperimentView(state: Readonly<GameState>, companyId = state.playerCompanyId) {
  const trials = Object.values(state.slices.research.trials).filter(trial => trial.companyId === companyId)
    .sort((a, b) => b.startedWeek - a.startedWeek || byId(a, b));
  const models = Object.values(state.slices.models.versions).filter(model => modelAvailableForNewWork(state, companyId, model.id));
  const options = STUDIO_EXPERIMENT_IDS.map(researchId => {
    const status = studioExperimentStatus(state, companyId, researchId), experiment = state.slices.research.experiments[studioExperimentKey(companyId, researchId)];
    return { researchId, ...STUDIO_EXPERIMENTS[researchId], status,
      outcome: status === 'failed' ? 'weak' as const : status === 'proven' ? experiment.failedWeek !== null ? 'weak' as const : experiment.outcome : null,
      rangeBps: status === 'prototype' ? RULES.prototypeRangeBps : 0, trialIds: [...(experiment?.trialIds ?? [])],
      models: models.flatMap(model => {
        const candidate = candidateFor(state, model, researchId);
        return candidate ? [{ modelId: model.id, name: model.name, metric: candidate.use.metric, fingerprint: candidate.fingerprint,
          baselineReportId: candidate.baseline?.id ?? null, expectedBps: candidate.expectedBps, thresholdBps: candidate.use.thresholdBps,
          usedMethods: trials.filter(trial => trial.researchId === researchId && trial.modelFingerprint === candidate.fingerprint).map(trial => trial.method) }] : [];
      }) };
  });
  return { options, trials };
}

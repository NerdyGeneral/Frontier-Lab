import { findResearchProject } from '../modules/research-jobs';
import { assertResearchJobCancellation } from './research-job-cancellation-validation';
import { STUDIO_EXPERIMENT_LINES } from '../content/training-studio-experiments';
import type { StudioExperiment, StudioTrial } from '../contracts/studio-experiments';
import type { GameState, ModelVersion } from '../contracts/types';
import { isStudioExperimentId, studioExperimentKey } from '../modules/experimental-models';
import { experimentAbandonmentFactId, experimentLogPacket, experimentLogPacketId, isStudioTrialMethod, isStudioTrialReport, studioExperimentDrawKey,
  studioExperimentOutcome, studioTrialDrawKey, studioTrialFingerprint, studioTrialMetricBps, TRIAL_LOGS_CATALOG_ID, usesTestedExperiment } from '../modules/experiments';
import { modelExecutionHints } from '../modules/model-runtime';
import { canonicalEqual } from './canonical';
import { storedTrialResultMatches } from './trial-result-validation';
import { mulDiv } from './math';
import { drawOnce } from './random';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const record = (value: unknown): boolean => !!value && typeof value === 'object' && !Array.isArray(value);
const keys = (value: unknown, fields: readonly string[]): boolean => record(value) && Object.keys(value as object).length === fields.length
  && fields.every(field => Object.hasOwn(value as object, field));
const count = (value: unknown, high = Number.MAX_SAFE_INTEGER, low = 0): boolean => Number.isSafeInteger(value) && (value as number) >= low && (value as number) <= high;
const experimentKeys = ['researchId', 'companyId', 'outcome', 'outcomeWeightsBps', 'outcomeScaleBps', 'failureScaleBps', 'status', 'drawnWeek', 'failedWeek', 'failureSource',
  'failureTerms', 'discount', 'provenWeek', 'trialIds'];
const trialKeys = ['id', 'commandId', 'companyId', 'researchId', 'modelId', 'modelFingerprint', 'baselineReportId', 'metric', 'method',
  'thresholdBps', 'expectedBps', 'uncertaintyBps', 'feeCents', 'role', 'requiredWork', 'requiredStaff', 'memoryMU', 'executionHints',
  'completedWork', 'physicalWork', 'completedStaff', 'assistanceStaff', 'startedWeek', 'status', 'completedWeek', 'availableWeek', 'drawKey',
  'result', 'lastProgress', 'lastBottleneck'];

function checkTrialAdmission(state: GameState, key: string, trial: StudioTrial, experiment: StudioExperiment): void {
  const { models, company, research } = state.slices;
  const model = models.versions[trial.modelId] as ModelVersion | undefined;
  const command = state.commandReceipts[trial.commandId], report = models.reports[trial.baselineReportId];
  const project = findResearchProject(research, trial.companyId, trial.researchId);
  const use = model?.modelDesign?.studio.experimental?.find(row => row.researchId === trial.researchId);
  check(trial.id === key && key === 'trial:' + trial.commandId && command?.status === 'accepted' && command.week === trial.startedWeek
    && experiment && project?.role === trial.role && count(trial.startedWeek, state.week, experiment.drawnWeek + 1)
    && model && !model.scenarioStart && model.companyId === trial.companyId && (model.createdWeek ?? 0) < trial.startedWeek
    && usesTestedExperiment(state, model, trial.researchId), 'Trial lacks its paid admission, discovered research or exact prototype model.');
  check(use && report && report.companyId === trial.companyId && report.modelId === trial.modelId && trial.metric === use.metric
    && trial.thresholdBps === use.thresholdBps && trial.expectedBps === studioTrialMetricBps(report, trial.metric)
    && isStudioTrialReport(state, report, trial.metric, trial.startedWeek - 1), 'Trial changed its frozen threshold or paid capability baseline.');
  check(trial.modelFingerprint === studioTrialFingerprint(model!) && isStudioTrialMethod(trial.method)
    && trial.drawKey === studioTrialDrawKey(trial.companyId, trial.researchId, trial.modelFingerprint, trial.method), 'Trial changed its immutable model fingerprint, method or draw.');
  const { modelArchitecture, modelFamily, requiresFastFabric } = modelExecutionHints(model!);
  const hints = { modelArchitecture, modelFamily, ...(requiresFastFabric ? { requiresFastFabric } : {}) };
  check(trial.memoryMU === model!.residentMU && canonicalEqual(trial.executionHints, hints), 'Trial changed the tested model’s memory or hardware requirements.');
  const feeId = trial.id + ':fee', fee = company.ledger.find(row => row.id === feeId);
  check(company.postedFacts[feeId] === true && count(trial.feeCents, Number.MAX_SAFE_INTEGER, 100)
    && (!fee || fee.sourceId === trial.id && fee.companyId === trial.companyId && fee.week === trial.startedWeek && fee.category === 'operating'
      && fee.kind === 'expense' && fee.amountCents === trial.feeCents), 'Trial has no matching posted fee.');
}

function checkTrialProgress(state: GameState, trial: StudioTrial): void {
  check(count(trial.requiredWork, Number.MAX_SAFE_INTEGER, 1) && count(trial.requiredStaff, Number.MAX_SAFE_INTEGER, 1)
    && count(trial.completedWork, trial.requiredWork) && count(trial.completedStaff, trial.requiredStaff) && count(trial.physicalWork)
    && (trial.completedWork === 0) === (trial.physicalWork === 0) && count(trial.assistanceStaff,
      trial.role === 'research' ? Math.floor((trial.completedStaff - trial.assistanceStaff) / 5) : 0)
    && count(trial.lastProgress, Math.max(trial.completedStaff, trial.completedWork)) && typeof trial.lastBottleneck === 'string'
    && trial.lastBottleneck.length <= 2000 && count(trial.expectedBps, 10000) && count(trial.thresholdBps, 10000)
    && count(trial.uncertaintyBps, 10000), 'Trial progress or frozen terms exceed their bounds.');
  assertResearchJobCancellation(state, trial);
  const fullyWorked = trial.completedWork === trial.requiredWork && trial.completedStaff === trial.requiredStaff;
  if (trial.status !== 'complete') {
    check((trial.status === 'running' || trial.status === 'paused' || trial.status === 'cancelled') && !fullyWorked && trial.completedWeek === null
      && trial.availableWeek === null && trial.result === null, 'An unfinished trial has a result or skipped completion.');
    return;
  }
  check(fullyWorked && count(trial.completedWeek, state.week, trial.startedWeek) && trial.availableWeek === trial.completedWeek! + 1
    && storedTrialResultMatches(trial.result, trial.expectedBps, trial.thresholdBps, trial.uncertaintyBps,
      trial.method, drawOnce(state.seed, 'research:' + trial.drawKey)), 'Trial result does not match its saved work and deterministic draw.');
}

function checkFailure(state: GameState, experiment: StudioExperiment, negative: StudioTrial | undefined, discounted: Set<string>): void {
  const { data, research } = state.slices, { failedWeek, failureSource, provenWeek, failureTerms, discount } = experiment;
  const id = experimentLogPacketId(experiment), packet = data.packets[id];
  check(keys(failureTerms, ['behaviorUnits', 'qualityBps', 'staffDiscountBps']) && count(failureTerms.behaviorUnits, Number.MAX_SAFE_INTEGER, 1)
    && count(failureTerms.qualityBps, 10000, 1) && count(failureTerms.staffDiscountBps, 9999, 1), 'Experiment recovery terms are malformed.');
  if (failedWeek === null) {
    check(failureSource === null && !negative && !packet && discount === null, 'Unfailed experiment carries failed-trial benefits.');
    return;
  }
  const abandonment = failureSource ? state.commandReceipts[failureSource] : undefined;
  const abandonmentFactId = failureSource ? experimentAbandonmentFactId(experiment.researchId, failureSource) : '';
  const abandonmentFact = state.slices.company.ledger.find(fact => fact.id === abandonmentFactId);
  const abandoned = abandonment?.status === 'accepted' && abandonment.week === failedWeek && state.slices.company.postedFacts[abandonmentFactId]
    && (!abandonmentFact || abandonmentFact.amountCents === 0 && abandonmentFact.week === failedWeek && abandonmentFact.companyId === experiment.companyId
      && abandonmentFact.category === 'operating' && abandonmentFact.kind === 'expense'
      && abandonmentFact.sourceId === studioExperimentKey(experiment.companyId, experiment.researchId));
  check(count(failedWeek, state.week, experiment.drawnWeek + 1) && (provenWeek === null || failedWeek < provenWeek)
    && (!negative || failedWeek <= negative.completedWeek!)
    && (negative?.id === failureSource && negative.completedWeek === failedWeek || abandoned),
  'Experiment failure lacks a negative trial or abandonment at that week.');
  if (failedWeek < state.week && packet) {
    const expected = experimentLogPacket(experiment);
    check(canonicalEqual(packet, { ...expected, name: packet.name, ...(packet.archived ? { archived: true } : {}) }), 'Trial logs differ from their frozen failure packet.');
  } else check(failedWeek === state.week && !packet, 'Trial logs were duplicated, missing or available too early.');
  if (discount === null) return;
  check(keys(discount, ['projectId', 'requiredStaffBeforeDiscount']) && !discounted.has(discount.projectId), 'One research project claimed duplicate failure discounts.');
  const project = research.projects[discount.projectId];
  check(project?.companyId === experiment.companyId && project.researchId !== experiment.researchId && project.startedWeek > failedWeek
    && STUDIO_EXPERIMENT_LINES[project.researchId] === STUDIO_EXPERIMENT_LINES[experiment.researchId]
    && count(discount.requiredStaffBeforeDiscount, Number.MAX_SAFE_INTEGER, 1)
    && project.requiredStaff === mulDiv(discount.requiredStaffBeforeDiscount, 10000 - failureTerms.staffDiscountBps, 10000, 'ceil'),
  'Trial-log staff discount lacks a later project on the same line with matching requirements.');
  discounted.add(discount.projectId);
}

/** Current records retain their original requirements; validating one never re-quotes its costs. */
export function validateStudioExperiments(state: GameState): void {
  const { research, company, data } = state.slices;
  check(record(research.experiments) && record(research.trials), 'Studio discoveries and trials must be records.');
  const discoveryProjects = Object.values(research.projects).filter(project => isStudioExperimentId(project.researchId));
  for (const project of discoveryProjects) {
    const command = state.commandReceipts[project.id.slice('research-'.length)];
    check(project.id.startsWith('research-') && command?.status === 'accepted' && command.week === project.startedWeek,
      'Prototype discovery lacks its accepted research command.');
  }
  const discoveryKeys = new Map(discoveryProjects.filter(project => project.status === 'complete').map(project => [`${project.companyId}:${project.researchId}`, project]));
  const logRoots = new Set<string>(), ownedTrials = new Set<string>(), discounted = new Set<string>();
  const counts = new Map<string, number>();
  for (const [key, experiment] of Object.entries(research.experiments)) {
    const project = discoveryKeys.get(key);
    check(keys(experiment, experimentKeys) && isStudioExperimentId(experiment.researchId) && Object.hasOwn(company.companies, experiment.companyId)
      && key === studioExperimentKey(experiment.companyId, experiment.researchId) && project?.completedWeek === experiment.drawnWeek
      && project.availableWeek === experiment.drawnWeek + 1 && count(experiment.drawnWeek, state.week)
      && ['strong', 'as-forecast', 'weak'].includes(experiment.outcome) && count(experiment.failureScaleBps, 10000, 1)
      && (experiment.outcome === 'weak' ? experiment.outcomeScaleBps === experiment.failureScaleBps
        : experiment.outcome === 'as-forecast' ? experiment.outcomeScaleBps === 10000 : count(experiment.outcomeScaleBps, 100000, 10001)),
    'Studio experiment has no matching discovery or immutable outcome.');
    const weights = experiment.outcomeWeightsBps;
    check(keys(weights, ['strong', 'asForecast']) && count(weights.strong, 9998, 1) && count(weights.asForecast, 9999 - weights.strong, 1)
      && experiment.outcome === studioExperimentOutcome(drawOnce(state.seed, 'research:' + studioExperimentDrawKey(experiment.companyId, experiment.researchId)), weights),
    'Studio experiment outcome differs from its saved seeded discovery.');
    discoveryKeys.delete(key);
    check(Array.isArray(experiment.trialIds) && experiment.trialIds.length <= 240, 'Experiment trial index exceeds its saved archive.');
    const drawKeys = new Set<string>();
    let previous: StudioTrial | undefined, accepted: StudioTrial | undefined, negative: StudioTrial | undefined;
    for (const id of experiment.trialIds) {
      const trial = research.trials[id];
      check(!ownedTrials.has(id) && keys(trial, trial?.status === 'cancelled' ? [...trialKeys, 'cancellation'] : trialKeys) && trial.companyId === experiment.companyId && trial.researchId === experiment.researchId,
        'Trial is missing, duplicated or indexed under another discovery.');
      checkTrialAdmission(state, id, trial, experiment);
      checkTrialProgress(state, trial);
      check(!accepted && !drawKeys.has(trial.drawKey) && (!previous || (previous.status === 'cancelled'
        ? previous.cancellation!.week <= trial.startedWeek : previous.completedWeek !== null && previous.completedWeek < trial.startedWeek)),
        'Trial reused a model method, overlapped another trial or started after proof.');
      drawKeys.add(trial.drawKey); ownedTrials.add(id); previous = trial;
      if (trial.result?.accepted) accepted = trial;
      if (trial.result?.outcome === 'negative') negative ??= trial;
    }
    counts.set(experiment.companyId, (counts.get(experiment.companyId) ?? 0) + experiment.trialIds.length);
    const proof = accepted && accepted.availableWeek! <= state.week ? accepted.availableWeek : null;
    check(experiment.provenWeek === proof && experiment.status === (proof !== null ? 'proven' : experiment.failedWeek !== null ? 'failed' : 'prototype'),
      'Experimental availability must follow an accepted trial at its next boundary.');
    checkFailure(state, experiment, negative, discounted);
    if (experiment.failedWeek !== null && experiment.failedWeek < state.week) logRoots.add(experimentLogPacketId(experiment));
  }
  check(discoveryKeys.size === 0 && Object.keys(research.trials).length === ownedTrials.size && [...counts.values()].every(total => total <= 240),
    'A completed discovery or trial is absent from its history, or its archive exceeds capacity.');
  for (const packet of Object.values(data.packets)) if (packet.catalogId === TRIAL_LOGS_CATALOG_ID) {
    const sources = packet.sourceIds ?? [];
    check(sources.length === 1 && logRoots.has(sources[0]) && data.packets[sources[0]].companyId === packet.companyId
      && (packet.id === sources[0] || packet.parentPacketId), 'Trial log packet lacks its owned failure source.');
  }
}

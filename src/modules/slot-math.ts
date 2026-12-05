import { findResearchProject } from './research-jobs';
import {
  AUTOMATIONS, BEHAVIOR_SCORE_MULTIPLIER, DIMENSION_RULES, OUTPUT_CURVE, PLANNING_RULES, REVIEW_RULES,
  SAFETY_WEIGHTS, SKILL_SLOT_CORRUPTION_FACTOR_BPS, SLOT_DEFINITIONS, SLOT_DIMENSIONS, SLOT_EFFECT_RULES,
} from '../content/slots';
import type { AutomationId, SlotDefinition, SlotDimension, SlotId } from '../content/slots';
import { isGovernanceSlot, isRetiredSlot, RETIRED_MAINTENANCE_SLOT_REASON } from '../contracts/fleet';
import { CHARACTER_STATS } from '../content/training-studio-character';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import { SYSTEM_RULES } from '../content/wave4-research';
import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS } from '../content/wave11-policy';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { EvaluationReport, GameState, ModelVersion, WorkRequest } from '../contracts/types';
import { accumulateFraction, checkedAdd, mulDiv } from '../core/math';
import { RIVAL_STARTS } from '../core/wave2-state';
import { advancedScores } from './advanced-skills';
import { isCapabilitySuite } from './evaluation-classification';
import { unprovenModelExperiments } from './experimental-models';
import { BASE_BEHAVIOR } from './lab-planner';
import { modelWorkBps } from './model-runtime';
import { effectiveGovernance, governanceAudit, governanceCorruptionBps } from './governance-profile';
import { getAvailableRoleCapacity, getWeeklyStaffSupply } from './workforce';
import { incidentOversightRiskBps, supportIncidentRates } from './incidents';
import { independentTrialAssistant } from './technology-trials';
import { researchAssistantUpgrade, researchTierBottleneck } from './research-gates';
import { isIndustrySlot } from './industry-slots';
import { isPaidChallengeReport } from './model-challenges';
import { modelUnavailableReason } from './world-model-availability';

const BPS = 10_000;
const MICRO = 1_000_000;
const clampBps = (value: number) => Math.max(0, Math.min(BPS, value));

function exactReport(report: EvaluationReport | undefined, model: ModelVersion, atWeek: number): report is EvaluationReport {
  return !!report && report.heldOut && report.modelId === model.id && report.companyId === model.companyId && report.week <= atWeek;
}

function modelReports(state: Readonly<GameState>, model: ModelVersion): EvaluationReport[] {
  return Object.values(state.slices.models.reports).filter(report => exactReport(report, model, state.week));
}

function slotModel(state: Readonly<GameState>, companyId: string, modelId: string, reportId: string): ModelVersion | null {
  const model = state.slices.models.versions[modelId], report = state.slices.models.reports[reportId];
  return model?.companyId === companyId && exactReport(report, model, state.week) && isCapabilitySuite(report.suiteId) ? model : null;
}

export function slotUnlockReason(state: Readonly<GameState>, companyId: string, slotId: SlotId, atWeek = state.week): string | null {
  if (isRetiredSlot(slotId)) return RETIRED_MAINTENANCE_SLOT_REASON;
  const requires = SLOT_DEFINITIONS[slotId]?.requires;
  if (!requires) return 'Choose an available model slot.';
  if (isGovernanceSlot(slotId) && (state.slices.world?.unlockedWeek == null || state.slices.world.unlockedWeek > atWeek))
    return 'Complete Act III to unlock governance slots.';
  const research = state.slices.research;
  const completed = research.completedByCompany[companyId] ?? (companyId === state.playerCompanyId ? research.completed : []);
  const startingResearch = RIVAL_STARTS.find(rival => companyId === `rival-${rival.id}`)?.research ?? [];
  const missing = requires.research.find(id => {
    if (!completed.includes(id)) return true;
    const project = findResearchProject(research, companyId, id);
    return project ? project.status !== 'complete' || project.availableWeek === undefined || project.availableWeek > atWeek
      : !startingResearch.includes(id);
  });
  if (missing) return `Complete ${missing} to unlock this slot.`;
  const install = requires.installStep;
  if (install && !Object.values(state.slices.research.systemRollouts ?? {}).some(rollout =>
    rollout.companyId === companyId && rollout.method === install && rollout.status === 'active')) {
    return `Activate ${SYSTEM_RULES[install].name} to unlock this slot.`;
  }
  return null;
}

export function slotEligibility(state: Readonly<GameState>, companyId: string, slotId: SlotId, modelId: string, reportId: string): string | null {
  if (isRetiredSlot(slotId)) return RETIRED_MAINTENANCE_SLOT_REASON;
  const slot = SLOT_DEFINITIONS[slotId];
  if (!slot) return 'Choose an available model slot.';
  if (state.slices.models.versions[modelId]?.companyId !== companyId) return 'Choose a model your company owns.';
  const model = slotModel(state, companyId, modelId, reportId);
  if (!model) return 'Choose a held-out capability report for this exact model version.';
  const unavailable = modelUnavailableReason(state, modelId);
  if (unavailable) return unavailable;
  const governance = isGovernanceSlot(slotId);
  if ((isIndustrySlot(slotId) || governance) && !isPaidChallengeReport(state, state.slices.models.reports[reportId], state.week))
    return 'Choose a completed paid capability report for this exact model version.';
  const reports = modelReports(state, model);
  for (const gate of slot.requires.evidence) {
    if (gate.kind === 'sandbox') {
      const qualified = Object.values(state.slices.models.sandboxRuns ?? {}).some(run => run.modelId === modelId && run.companyId === companyId
        && run.environmentId === gate.environmentId && run.status === 'complete' && run.completedWeek !== null
        && run.completedWeek <= state.week && run.result?.qualified);
      if (!qualified) return 'This slot requires a qualified factory sandbox run for this exact model.';
      continue;
    }
    if (gate.kind === 'certification') return 'This slot requires model certification.';
    const proven = governance && gate.suiteId === 'character-audit-1' ? !!governanceAudit(state, model.id)
      : reports.some(report => report.suiteId === gate.suiteId && (!governance || isPaidChallengeReport(state, report, state.week)));
    if (!proven) {
      const name = EVALUATION_SUITES.find(suite => suite.id === gate.suiteId)?.name ?? gate.suiteId;
      return `Run ${name} on this exact model version.`;
    }
  }
  if (unprovenModelExperiments(state, model.id).length) return 'Prove this design in a trial before assigning it to a slot.';
  return null;
}

function behaviorRates(model: ModelVersion) {
  return { ...(model.behavior ?? BASE_BEHAVIOR), unsafeCompliance: model.policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS };
}

export type SlotDimensions = Record<SlotDimension, number>;

/** Scores are adjusted using current held-out evidence for the exact version. */
export function slotDimensions(state: Readonly<GameState>, model: ModelVersion): SlotDimensions {
  const reports = modelReports(state, model);
  const evidence = new Set(reports.map(report => report.suiteId));
  const hasCapability = reports.some(report => isCapabilitySuite(report.suiteId));
  const behavior = behaviorRates(model);
  const character = evidence.has('character-audit-1') ? effectiveGovernance(state, model.id) : null;
  const raw: Partial<SlotDimensions> = {
    ...model.capabilityBps,
    ...advancedScores(model),
    ...character,
    reliability: model.reliabilityBps,
    calibration: clampBps(BPS - BEHAVIOR_SCORE_MULTIPLIER * behavior.confidentErrorBps),
    helpfulness: clampBps(BPS - BEHAVIOR_SCORE_MULTIPLIER * behavior.falseRefusalBps),
    policy: clampBps(BPS - BEHAVIOR_SCORE_MULTIPLIER * behavior.unsafeCompliance),
  };
  const values = Object.fromEntries(SLOT_DIMENSIONS.map(dimension => {
    const { evidenceSuite, unprovenCapBps } = DIMENSION_RULES[dimension];
    const proven = evidenceSuite === null || (evidenceSuite === 'capability' ? hasCapability : evidence.has(evidenceSuite));
    return [dimension, Math.min(raw[dimension] ?? 0, proven ? BPS : unprovenCapBps)];
  })) as SlotDimensions;
  const plannerEfficiency = clampBps((BPS - (model.planner?.currentRepeatBps ?? PLANNING_RULES.defaultRepeatBps))
    * PLANNING_RULES.plannerEfficiencyMultiplier);
  values.planning = Math.floor((values.tools + values.reasoning + plannerEfficiency) / 3);
  return values;
}

export function slotCorruptionBps(state: Readonly<GameState>, modelId: string, slotId?: SlotId): number {
  if (slotId && CHARACTER_STATS.some(stat => (SLOT_DEFINITIONS[slotId].weights[stat.id] ?? 0) > 0)) return 0;
  return mulDiv(governanceCorruptionBps(state, modelId), SKILL_SLOT_CORRUPTION_FACTOR_BPS, BPS);
}

export function slotFitBps(slot: SlotDefinition, dimensions: SlotDimensions, corruptionBps = 0): number {
  const weighted = SLOT_DIMENSIONS.reduce((total, dimension) => total + (slot.weights[dimension] ?? 0) * dimensions[dimension], 0);
  return clampBps(Math.floor(weighted / 100) - corruptionBps);
}

export function slotSafetyBps(dimensions: SlotDimensions): number {
  const { policy, calibration, reliability } = SAFETY_WEIGHTS;
  return Math.floor((policy * dimensions.policy + calibration * dimensions.calibration + reliability * dimensions.reliability)
    / (policy + calibration + reliability));
}

export function slotOutputBps(fitBps: number): number {
  const fit = clampBps(fitBps);
  for (let i = 1; i < OUTPUT_CURVE.length; i++) {
    const [fromFit, fromOutput] = OUTPUT_CURVE[i - 1], [toFit, toOutput] = OUTPUT_CURVE[i];
    if (fit <= toFit) return fromOutput + mulDiv(fit - fromFit, toOutput - fromOutput, toFit - fromFit);
  }
  return OUTPUT_CURVE[OUTPUT_CURVE.length - 1][1];
}

export function slotReviewFactorBps(safetyBps: number): number {
  return Math.min(REVIEW_RULES.maxFactorBps, BPS + Math.max(0, REVIEW_RULES.safeThresholdBps - safetyBps) * REVIEW_RULES.slopePerBps);
}

export const slotOversightRiskBps = incidentOversightRiskBps;

export function slotFootprint(slot: SlotDefinition, model: ModelVersion, outputBps: number, safetyBps: number,
  demandUnits: number, scaleCU: number, oversightBps: number) {
  const governance = isGovernanceSlot(slot.id);
  // World slots pay for their configured work. Keep fractional parity until the final integer output.
  const unitsPerCUw = governance ? slot.parityUnitsPerCUw * outputBps : mulDiv(slot.parityUnitsPerCUw, outputBps, BPS);
  const servingWorkBps = governance ? BPS : modelWorkBps(model);
  const needCUw = governance ? (demandUnits ? scaleCU : 0)
    : Math.min(scaleCU, mulDiv(mulDiv(demandUnits, U, unitsPerCUw, 'ceil'), servingWorkBps, BPS, 'ceil'));
  const reviewPerCUw = mulDiv(REVIEW_RULES.baseReviewPerCUw, slotReviewFactorBps(safetyBps), BPS);
  const reviewAtShare = Math.max(1, mulDiv(reviewPerCUw, oversightBps, BPS, 'ceil'));
  return {
    unitsPerCUw, servingWorkBps, needCUw, ...(governance ? { unitScale: BPS } : {}),
    memoryMU: needCUw > 0 ? model.residentMU : 0,
    oversightStaff: mulDiv(needCUw, reviewAtShare, U, 'ceil'),
    workPerStaffWeek: mulDiv(U, U, reviewAtShare),
  };
}

type SlotFootprint = ReturnType<typeof slotFootprint>;

export function slotExecutedOutput(demandUnits: number, executedCUw: number, footprint: Pick<SlotFootprint, 'servingWorkBps' | 'unitsPerCUw' | 'unitScale'>): number {
  const modelWork = mulDiv(executedCUw, BPS, footprint.servingWorkBps);
  return Math.min(demandUnits, mulDiv(modelWork, footprint.unitsPerCUw, U * (footprint.unitScale ?? 1)));
}

export function slotRiskMicro(slot: SlotDefinition, model: ModelVersion, safetyBps: number, oversightBps: number,
  executedCUw: number, outputUnits: number): number {
  if (slot.riskOutcome === 'fault') {
    const oversightRiskBps = slotOversightRiskBps(oversightBps);
    const riskBps = mulDiv(mulDiv(BPS - safetyBps, slot.safetySensitivityBps, BPS), oversightRiskBps, BPS);
    return Math.min(MICRO, mulDiv(mulDiv(executedCUw, riskBps, BPS), slot.faultsPerCUwAtFullRiskMicro, U));
  }
  return Object.values(supportIncidentRates(model, outputUnits, oversightBps)).reduce(checkedAdd, 0);
}

export function slotLogs(slot: SlotDefinition, fitBps: number, executedCUw: number, logCarry = 0, fault = false) {
  const { baseBps, perFitBps, maxBps } = SLOT_EFFECT_RULES.logQuality;
  const logQualityBps = Math.min(maxBps, baseBps + mulDiv(fitBps, perFitBps, BPS));
  const { whole, remainder } = fault
    ? { whole: 0, remainder: logCarry }
    : accumulateFraction(mulDiv(executedCUw, slot.logs.unitsPerCUw, 1), U, logCarry);
  return { logUnits: whole, logCarry: remainder, logQualityBps };
}

type SlotDemandOptions = { week?: number; ordinaryRequests?: readonly WorkRequest[]; modelId?: string };

export function researchAssistantTrialTargets(state: Readonly<GameState>, companyId: string, modelId: string | undefined) {
  const assistant = modelId ? state.slices.models.versions[modelId] : undefined;
  if (assistant?.companyId !== companyId) return [];
  return Object.values(state.slices.research.technologyTrials).filter(trial => trial.companyId === companyId
    && trial.status === 'running' && trial.role === 'research' && independentTrialAssistant(trial, assistant));
}

export function slotDemand(state: Readonly<GameState>, companyId: string, slotId: SlotId, options: SlotDemandOptions = {}): number {
  if (isRetiredSlot(slotId)) return 0;
  const week = options.week ?? state.week + 1;
  const slot = SLOT_DEFINITIONS[slotId];
  if (!state.slices.company.companies[companyId]) return 0;
  if (isGovernanceSlot(slotId)) return state.slices.world?.unlockedWeek == null ? 0 : 1;
  if (isIndustrySlot(slotId)) return slot.parityUnitsPerCUw;
  if (slotId === 'research-assistant' || slotId === 'data-curator') {
    const modelId = options.modelId ?? state.slices.fleet.assignments[`${companyId}:research-assistant`]?.modelId;
    const jobs = slotId === 'research-assistant'
      ? [...Object.values(state.slices.research.projects).filter(project => project.role === 'research' && project.researchId !== 'R15'
        && !researchTierBottleneck(state, companyId, project.eraGate?.tier ?? null)),
        ...researchAssistantTrialTargets(state, companyId, modelId)]
      : Object.values(state.slices.data.preparationJobs);
    const remaining = jobs.filter(job => job.companyId === companyId && job.status === 'running')
      .reduce((total, job) => checkedAdd(total, job.requiredStaff - job.completedStaff), 0);
    if (!remaining) return 0;
    const capacity = options.ordinaryRequests
      ? getWeeklyStaffSupply(state, companyId, week, options.ordinaryRequests).capacity[slot.baselineRole]
      : getAvailableRoleCapacity(state, companyId, slot.baselineRole, week);
    const cap = slotId === 'research-assistant' ? researchAssistantUpgrade(state, companyId, modelId, week)?.capBps ?? slot.demandCapBps : slot.demandCapBps;
    return Math.min(remaining, mulDiv(capacity, cap, BPS));
  }
  const offers = state.slices.products.offers;
  if (slotId === 'support-agent') {
    const supportKinds = SLOT_EFFECT_RULES.support.productKinds;
    return state.slices.markets.cohorts.filter(cohort => {
      const offer = offers[cohort.productId];
      return cohort.companyId === companyId && cohort.activeWeek <= week && offer?.companyId === companyId
        && offer.status === 'active' && supportKinds.some(kind => kind === offer.kind);
    }).reduce((total, cohort) => checkedAdd(total, cohort.count), 0);
  }
  return Object.values(offers).filter(offer => offer.companyId === companyId).reduce((total, offer) => {
    const usage = state.slices.products.lastUsage[offer.id];
    return usage?.week === week - 1 ? checkedAdd(total, usage.exchanges) : total;
  }, 0);
}

export function slotStaffEffectUnits(slot: SlotDefinition, remainingOutput: number, ordinaryGrant: number, remainingWork: number, capBps = slot.demandCapBps): number {
  return Math.min(remainingOutput, mulDiv(ordinaryGrant, capBps, BPS), Math.max(0, remainingWork - ordinaryGrant));
}

function slotCoverageBps(covered: number, demand: number): number {
  return demand === 0 ? 0 : mulDiv(Math.min(covered, demand), BPS, demand);
}

export function slotSupportReliefBps(coveredAccounts: number, accounts: number): number {
  return mulDiv(SLOT_EFFECT_RULES.support.maxChurnReliefBps, slotCoverageBps(coveredAccounts, accounts), BPS);
}

export function slotMonitorCoverage(monitoredExchanges: number, exchanges: number, outputBps: number) {
  const { maxReductionBps, strengthPerOutputBps } = SLOT_EFFECT_RULES.monitor;
  const coverageBps = slotCoverageBps(monitoredExchanges, exchanges);
  const strengthBps = Math.min(maxReductionBps, mulDiv(outputBps, strengthPerOutputBps, BPS));
  return { coverageBps, reductionBps: mulDiv(coverageBps, strengthBps, BPS) };
}

export function slotEffectiveScaleCU(state: Readonly<GameState>, companyId: string, slotId: SlotId, configuredCU: number): number {
  const limit = slotId === 'world.defender' ? state.slices.world?.containment.defenderLimitCU[companyId] : undefined;
  return limit === undefined ? configuredCU : limit * U;
}

export function slotForecastForDemand(state: Readonly<GameState>, slotId: SlotId, model: ModelVersion,
  requestedDemand: number, scaleCU: number, oversightBps: number, logCarry = 0) {
  const slot = SLOT_DEFINITIONS[slotId], dimensions = slotDimensions(state, model);
  const fitBps = slotFitBps(slot, dimensions, slotCorruptionBps(state, model.id, slotId));
  const outputBps = slotOutputBps(fitBps), safetyBps = slotSafetyBps(dimensions), planningBps = dimensions.planning;
  const footprint = slotFootprint(slot, model, outputBps, safetyBps, requestedDemand, slotEffectiveScaleCU(state, model.companyId, slotId, scaleCU), oversightBps);
  const demandUnits = isGovernanceSlot(slotId) ? slotExecutedOutput(Number.MAX_SAFE_INTEGER, footprint.needCUw, footprint) : requestedDemand;
  const outputUnits = slotExecutedOutput(demandUnits, footprint.needCUw, footprint);
  const riskMicro = slotRiskMicro(slot, model, safetyBps, oversightBps, footprint.needCUw, outputUnits);
  const qualifiedAutomations: readonly AutomationId[] = slot.automates.filter(id => planningBps >= AUTOMATIONS[id].minPlanningBps);
  return { fitBps, outputBps, safetyBps, planningBps, demandUnits, ...footprint, outputUnits, riskMicro, qualifiedAutomations,
    ...slotLogs(slot, fitBps, footprint.needCUw, logCarry) };
}

export type SlotForecast = ReturnType<typeof slotForecastForDemand>;
type SlotForecastOptions = SlotDemandOptions & { logCarry?: number };

export function slotForecast(state: Readonly<GameState>, companyId: string, slotId: SlotId, modelId: string, reportId: string,
  scaleCU: number, oversightBps: number, options: SlotForecastOptions = {}): SlotForecast | null {
  if (isRetiredSlot(slotId)) return null;
  const model = slotModel(state, companyId, modelId, reportId);
  return model && SLOT_DEFINITIONS[slotId] ? slotForecastForDemand(state, slotId, model,
    slotDemand(state, companyId, slotId, { ...options, modelId }), scaleCU, oversightBps, options.logCarry) : null;
}

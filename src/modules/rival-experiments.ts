import { datasetAvailableForNewWork } from './dataset-availability';
import { ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { RIVAL_EXPERIMENT_RULES as RULES } from '../content/rival-studio';
import { STUDIO_RESEARCH_EVIDENCE } from '../content/training-studio-research';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { StudioExperimentId } from '../contracts/studio-experiments';
import type { CommandPayload, GameContent, GameState, ModelVersion, ProductOffer, StaffRole } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { RivalState } from '../contracts/wave2-market';
import { advancedScores } from './advanced-skills';
import { getAISystemResearchIds } from './ai-systems';
import { isStudioExperimentId, isStudioTrialReport, usesTestedExperiment } from './experiments';
import { studioExperimentKey, studioExperimentStatus } from './experimental-models';
import { getTrainingPreview } from './lab-planner';
import { isPaidChallengeReport } from './model-challenges';
import { getCustomizationResearchIds } from './model-customization';
import { studioResearchIds } from './model-design';
import { productDemand } from './products';
import { getResearchView } from './research';
import { rivalSystemsDesign, swiftRetrievalDesign } from './rival-systems';
import { withBackbone } from './studio-architecture';
import { getWorkforce } from './workforce';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;

export interface RivalExperimentPolicy {
  researchId: Extract<StudioExperimentId, 'T5' | 'T16'>;
  prototypeDesign: ModelDesignSpec;
  dataCatalogIds?: readonly string[];
  baseline?: { design: ModelDesignSpec; minimumReasoningBps: number };
}

export function atlasExperimentPolicy(): RivalExperimentPolicy {
  const verified = rivalSystemsDesign('verified');
  if (verified.system?.kind !== 'adaptive') throw new Error('The checked reasoning design needs adaptive reasoning.');
  const baseline: ModelDesignSpec = { ...verified, name: 'Checked reasoning testbed', computeBudgetCUw: RULES.reasoningTestbedWorkCUw,
    system: { ...verified.system, stopping: 'fixed' } };
  return { researchId: 'T5', dataCatalogIds: RULES.reasoningCatalogIds,
    baseline: { design: baseline, minimumReasoningBps: STUDIO_RESEARCH_EVIDENCE.T5.minimumBps },
    prototypeDesign: withBackbone({ ...baseline, name: 'Neuro-symbolic prototype' }, 'neuro-symbolic') };
}

export function swiftExperimentPolicy(state: Readonly<GameState>, owner: string): RivalExperimentPolicy {
  const known = state.slices.research.completedByCompany[owner] ?? [];
  const template = swiftRetrievalDesign();
  const design = known.includes('T2') ? template : withBackbone(template, 'transformer');
  if (!known.includes('T14')) design.curriculum.schedule = 'even';
  return { researchId: 'T16', prototypeDesign: design, dataCatalogIds: RULES.retrievalCatalogIds };
}

function designResearch(design: ModelDesignSpec): string[] {
  return [...studioResearchIds(design), ...(design.customization ? getCustomizationResearchIds(design.customization) : []),
    ...(design.system ? getAISystemResearchIds(design.system) : [])];
}

function hiringStep(state: Readonly<GameState>, owner: string, role: StaffRole, propose: Propose): boolean {
  return getWorkforce(state, owner).capacity[role] === 0 && !Object.values(state.slices.company.staff).some(member => member.companyId === owner
    && member.role === role && member.readyWeek > state.week && member.assignedFte > 0)
    && propose({ kind: 'hire_staff', role }, 'Recruited paid staff for its experimental research.');
}

function prepareCorpus(state: Readonly<GameState>, owner: string, catalogIds: readonly string[], propose: Propose): boolean | undefined {
  const packets = Object.values(state.slices.data.packets).filter(packet => packet.companyId === owner);
  for (const catalogId of catalogIds) {
    const editions = packets.filter(item => item.catalogId === catalogId);
    const packet = editions.filter(item => datasetAvailableForNewWork(state, owner, item.id)).sort((a, b) => Number(b.prepared) - Number(a.prepared)
      || b.qualityBps - a.qualityBps || a.id.localeCompare(b.id))[0];
    if (!packet) return !editions.length && propose({ kind: 'buy_data', catalogId }, 'Licensed examples for its experimental research.');
    if (!packet.prepared || packet.qualityBps < RULES.corpusQualityBps) {
      if (getWorkforce(state, owner).capacity.data === 0) return hiringStep(state, owner, 'data', propose);
      return packet.prepared ? propose({ kind: 'curate_data', packetId: packet.id }, 'Reviewed examples for its experimental research.')
        : propose({ kind: 'prepare_data', packetId: packet.id }, 'Prepared licensed examples for its experimental research.');
    }
  }
}

/** An independent program using the same paid research, training, evidence and trial commands as other labs. */
export function proposeRivalExperimentStep(state: Readonly<GameState>, rival: RivalState, product: ProductOffer, content: GameContent,
  financial: { base: number; budget: number }, propose: Propose, policy: RivalExperimentPolicy): boolean {
  const owner = rival.companyId, { researchId } = policy;
  const method = content.research.find(row => row.id === researchId);
  if (!method || financial.budget < financial.base * RULES.minimumSurplusWeeks) return false;
  const status = studioExperimentStatus(state, owner, researchId);
  if (status === 'proven') return false;
  const experiment = state.slices.research.experiments[studioExperimentKey(owner, researchId)];
  if (experiment?.trialIds.some(id => state.slices.research.trials[id].method === 'controlled')) return false;

  const versions = Object.values(state.slices.models.versions).filter(model => model.companyId === owner);
  const models = versions.filter(model => {
    const run = model.trainingRunId ? state.slices.models.trainingRuns[model.trainingRunId] : undefined;
    return run?.status === 'complete' && run.outputModelId === model.id;
  });
  const trialModel = models.find(model => usesTestedExperiment(state, model, researchId));
  if (trialModel) {
    const metric = researchId === 'T5' ? 'reasoning' : 'documents';
    const paid = Object.values(state.slices.models.reports).some(report => report.companyId === owner && report.modelId === trialModel.id
      && isStudioTrialReport(state, report, metric, state.week));
    if (!paid) return propose({ kind: 'evaluate_model', modelId: trialModel.id,
      suiteId: researchId === 'T5' ? ADVANCED_EVALUATION_SUITE.id : 'expanded-capabilities-1' }, 'Paid to measure its prototype on the exact trial skill.');
    return propose({ kind: 'start_technology_trial', researchId, modelId: trialModel.id, method: 'controlled' }, 'Funded a Controlled trial for its internal prototype.');
  }

  const projects = Object.values(state.slices.research.projects).filter(project => project.companyId === owner && project.status !== 'cancelled');
  if (status === 'locked') {
    const betBudget = method.feeCents * RULES.entryFeeMultiple;
    const fundedBaselineCorpus = policy.baseline && Object.values(state.slices.data.packets).some(packet => packet.companyId === owner && datasetAvailableForNewWork(state, owner, packet.id)
      && policy.dataCatalogIds?.some(catalogId => catalogId === packet.catalogId));
    if (projects.some(project => project.researchId === researchId)
      || !fundedBaselineCorpus && financial.budget < betBudget
      || projects.some(project => isStudioExperimentId(project.researchId) && state.week + 1 < project.startedWeek + RULES.intervalWeeks)) return false;
    const known = new Set(state.slices.research.completedByCompany[owner] ?? []);
    const needed = new Set<string>();
    const collect = (id: string) => {
      if (id === researchId || known.has(id) || needed.has(id)) return;
      needed.add(id);
      content.research.find(row => row.id === id)?.requires.forEach(collect);
    };
    [...method.requires, ...designResearch(policy.prototypeDesign)].forEach(collect);
    if (needed.size) {
      const next = getResearchView(state, owner, content).find(row => needed.has(row.id) && row.status === 'available');
      if (!next) return false;
      if (getWorkforce(state, owner).capacity[next.role] === 0) return hiringStep(state, owner, next.role, propose);
      return propose({ kind: 'start_research', researchId: next.id }, 'Funded a prerequisite for an experimental design.');
    }
    const baseline = policy.baseline;
    if (!baseline || models.some(model => hasReasoningEvidence(state, model, baseline.minimumReasoningBps)))
      return financial.budget >= betBudget
        && propose({ kind: 'start_research', researchId }, 'Funded experimental design research while keeping its operating reserve.');
    const candidate = models.find(model => advancedScores(model).reasoning >= baseline.minimumReasoningBps);
    if (candidate) return propose({ kind: 'evaluate_model', modelId: candidate.id, suiteId: ADVANCED_EVALUATION_SUITE.id }, 'Paid to verify the reasoning needed for an experimental design.');
  }

  const preparing = prepareCorpus(state, owner, policy.dataCatalogIds ?? [], propose);
  if (preparing !== undefined) return preparing;
  const modelDesign = status === 'locked' ? policy.baseline?.design : policy.prototypeDesign;
  if (!modelDesign || getWorkforce(state, owner).capacity.ml === 0) return modelDesign ? hiringStep(state, owner, 'ml', propose) : false;
  const base = versions.find(model => model.scenarioStart) ?? versions.find(model => model.id === rival.campaign?.startingModelId);
  const packets = Object.values(state.slices.data.packets).filter(item => item.companyId === owner && item.prepared && item.readyUnits > 0
    && datasetAvailableForNewWork(state, owner, item.id))
    .sort((a, b) => b.qualityBps - a.qualityBps || a.id.localeCompare(b.id)).slice(0, 32);
  if (!base || !packets.length) return false;
  const payload = { kind: 'start_training' as const, modelDesign, baseModelId: base.id, packetId: packets[0].id,
    packetIds: packets.map(packet => packet.id), recipeId: 'custom-model-foundation' };
  const forecast = getTrainingPreview(state, owner, payload, content);
  if (forecast.reason || status === 'locked' && (forecast.advancedCapabilityRange?.minimum.reasoning ?? 0) < policy.baseline!.minimumReasoningBps) return false;
  const fleet = state.slices.compute.fleets[owner];
  if (forecast.memoryMU + productDemand(state, product, content, state.week + 1).memory > fleet.memoryMU) {
    return fleet.cloudCU < content.firstSale.maxCloudCU && propose({ kind: 'set_cloud_capacity', cu: Math.min(content.firstSale.maxCloudCU, fleet.cloudCU + 8 * U) },
      'Funded connected memory for experimental training alongside customer service.');
  }
  const { serving, research } = fleet.allocation, development = fleet.ownedCU + fleet.cloudCU - serving - research;
  if (development > fleet.allocation.development)
    return propose({ kind: 'allocate_compute', serving, development, research }, 'Allocated idle capacity to paid experimental model training.');
  return propose(payload, status === 'locked' ? 'Started paid training to earn its reasoning baseline.' : 'Started paid training on one internal prototype.');
}

function hasReasoningEvidence(state: Readonly<GameState>, model: ModelVersion, minimum: number): boolean {
  return Object.values(state.slices.models.reports).some(report => report.companyId === model.companyId && report.modelId === model.id
    && report.suiteId === ADVANCED_EVALUATION_SUITE.id && (report.advancedCapabilities?.reasoning ?? 0) >= minimum
    && isPaidChallengeReport(state, report, state.week));
}

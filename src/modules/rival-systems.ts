import { datasetAvailableForNewWork } from './dataset-availability';
import type { CommandPayload, GameContent, GameState, ModelVersion, ProductOffer } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { RivalCampaign } from '../contracts/market-dynamics';
import type { RivalState } from '../contracts/wave2-market';
import type { ModelDesignSpec } from '../contracts/model-design';
import { DEFAULT_MODEL_CUSTOMIZATION } from '../content/model-customization';
import { ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { RIVAL_FRONTIER_GENERALIST } from '../content/rival-studio';
import { STUDIO_TEMPLATES } from '../content/training-studio-templates';
import { getCompanyWorld } from './progression-state';
import { getProductWorkloadMeasure } from './product-workloads';
import { productDemand } from './products';
import { getResearchView, hasResearch } from './research';
import { getTrainingPreview } from './lab-planner';
import { studioResearchIds, withStudioDefaults } from './model-design';
import { isPaidChallengeReport } from './model-challenges';
import { isCapabilitySuite } from './evaluation-classification';
import { prototypeReleaseRejection } from './experimental-models';
import { paidPolicyCapabilityBaseline, policyHoldoutReport, policyReleaseRejection } from './policy-holdouts';
import { proposeRivalCharacterStep, rivalCharacterReady } from './rival-character';
import { POLICY_DATA_ID, POLICY_HOLDOUT_RULES } from '../content/wave11-policy';
import { STUDIO_RESEARCH_EVIDENCE } from '../content/training-studio-research';
import { advancedScores } from './advanced-skills';
import { getCustomizationResearchIds } from './model-customization';
import { getModelFamilyGate } from './model-research';
import { getWorkforce } from './workforce';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;
const BACKBONE_TESTBED_NAME = 'Long-context testbed';
const LONG_CONTEXT_DATA = 'advanced-longContext-1';

const template = (id: 'volume-chat' | 'edge' | 'enterprise'): ModelDesignSpec => {
  const source = STUDIO_TEMPLATES.find(item => item.id === id)!;
  return { ...structuredClone(source.design), name: source.name, mode: 'foundation' };
};

export function swiftRetrievalDesign(): ModelDesignSpec {
  const design = template('volume-chat');
  return { ...design, name: 'Retrieval-native High-volume chat', architecture: { ...design.architecture, retrievalNative: true } };
}

/** Reuse the Continuity build's evidence focus without the operating system or its larger budget. */
export function rivalBackboneTestbedDesign(): ModelDesignSpec {
  const design = rivalSystemsDesign('continuity'), lean = template('volume-chat');
  delete design.system;
  return { ...design, name: BACKBONE_TESTBED_NAME, parameterMillions: lean.parameterMillions, computeBudgetCUw: lean.computeBudgetCUw };
}

export function isRivalBackboneTestbed(model: ModelVersion): boolean {
  return model.modelDesign?.spec.name === BACKBONE_TESTBED_NAME;
}

function proposeBackboneEvidence(state: Readonly<GameState>, live: ModelVersion, content: GameContent, propose: Propose): boolean {
  const owner = live.companyId, suite = ADVANCED_EVALUATION_SUITE.id, evidence = STUDIO_RESEARCH_EVIDENCE.T2;
  const models = Object.values(state.slices.models.versions).filter(model => model.companyId === owner);
  const candidate = models.find(model => advancedScores(model)[evidence.domain] >= evidence.minimumBps && !prototypeReleaseRejection(state, model.id)
    && !Object.values(state.slices.models.reports).some(report => report.modelId === model.id && report.suiteId === suite
      && isPaidChallengeReport(state, report, state.week)));
  if (candidate) return propose({ kind: 'evaluate_model', modelId: candidate.id, suiteId: suite }, 'Funded the long-context evidence required for a new backbone.', true);
  if (Object.values(state.slices.models.trainingRuns).some(run => run.companyId === owner && run.plan?.modelDesign?.spec.name === BACKBONE_TESTBED_NAME)) return false;

  const editions = Object.values(state.slices.data.packets).filter(item => item.companyId === owner && item.catalogId === LONG_CONTEXT_DATA);
  const packet = editions.filter(item => datasetAvailableForNewWork(state, owner, item.id))
    .sort((a, b) => Number(b.prepared) - Number(a.prepared) || b.qualityBps - a.qualityBps || a.id.localeCompare(b.id))[0];
  if (!packet) return !editions.length && propose({ kind: 'buy_data', catalogId: LONG_CONTEXT_DATA }, 'Licensed examples to earn its backbone research evidence.', true);
  if (!packet.prepared) return propose({ kind: 'prepare_data', packetId: packet.id }, 'Prepared its paid long-context examples.', true);

  const base = models.find(model => model.scenarioStart && !model.runtimeVariant) ?? models.find(model => !model.runtimeVariant);
  if (!base) return false;
  const payload = { kind: 'start_training' as const, baseModelId: base.id, packetId: packet.id,
    recipeId: 'custom-model-foundation', modelDesign: rivalBackboneTestbedDesign() };
  const preview = getTrainingPreview(state, owner, payload, content);
  if (preview.reason || (preview.advancedCapabilityRange?.minimum[evidence.domain] ?? 0) < evidence.minimumBps) return false;
  const fleet = state.slices.compute.fleets[owner];
  const servingMemory = Object.values(state.slices.products.offers).filter(offer => offer.companyId === owner && offer.status === 'active')
    .reduce((sum, offer) => sum + productDemand(state, offer, content, state.week + 1).memory, 0);
  if (preview.memoryMU + servingMemory > fleet.memoryMU) {
    return fleet.cloudCU < content.firstSale.maxCloudCU && propose({ kind: 'set_cloud_capacity', cu: Math.min(content.firstSale.maxCloudCU, fleet.cloudCU + 8 * U) },
      'Funded memory to train its long-context testbed alongside the live model.', true);
  }
  return propose(payload, 'Funded a small Transformer testbed to earn long-context evidence.', true);
}

/** Keep the chosen operating system while adopting the company's preferred Studio build. */
export function rivalStyleDesigns(style: RivalState['style'], focus: NonNullable<RivalCampaign['systems']>['focus']): ModelDesignSpec[] {
  const system = rivalSystemsBaseDesign(focus).system;
  if (style === 'efficient') return [template('volume-chat'), template('edge')].map(design => ({ ...design, system }));
  if (style === 'enterprise') return [{ ...template('enterprise'), system }];
  return [{ ...structuredClone(RIVAL_FRONTIER_GENERALIST), system }];
}

function proposeTemplatePreparation(state: Readonly<GameState>, live: ModelVersion, spec: ModelDesignSpec, content: GameContent, propose: Propose): boolean {
  const owner = live.companyId;
  const required = [...studioResearchIds(spec), ...(spec.customization ? getCustomizationResearchIds(spec.customization) : [])];
  const missing = new Set<string>();
  const collect = (id: string) => {
    if (missing.has(id) || hasResearch(state, owner, id)) return;
    missing.add(id);
    content.research.find(method => method.id === id)?.requires.forEach(collect);
  };
  required.forEach(collect);
  if (missing.has('T2')) {
    collect(ADVANCED_EVALUATION_SUITE.requiredResearch);
    getCustomizationResearchIds(rivalBackboneTestbedDesign().customization!).forEach(collect);
  }
  if (missing.size) {
    const next = getResearchView(state, owner, content).find(method => missing.has(method.id) && method.status === 'available');
    if (next) {
      if (!getWorkforce(state, owner).capacity[next.role]) return propose({ kind: 'hire_staff', role: next.role }, `Recruited staff for the ${spec.name} research program.`, true);
      return propose({ kind: 'start_research', researchId: next.id }, `Funded ${next.name} for its ${spec.name} design.`, true);
    }
    return missing.has('T2') && hasResearch(state, owner, ADVANCED_EVALUATION_SUITE.requiredResearch)
      && proposeBackboneEvidence(state, live, content, propose);
  }
  if (getModelFamilyGate(state, owner, spec.family)) return propose({ kind: 'start_model_research' }, `Funded architecture research toward ${spec.name}.`, true);
  if (!spec.curriculum.stages.some(stage => stage.kind === 'red-team')) return false;
  if (!Object.values(state.slices.models.versions).some(model => model.companyId === owner && policyHoldoutReport(state, model.id))) {
    const baseline = Object.keys(state.slices.models.reports).some(id => paidPolicyCapabilityBaseline(state, live, id, state.week));
    return propose({ kind: 'evaluate_model', modelId: live.id, suiteId: baseline ? POLICY_HOLDOUT_RULES.suiteId : 'expanded-capabilities-1' }, 'Funded the evidence required before training with a Red-team stage.', true);
  }
  const editions = Object.values(state.slices.data.packets).filter(packet => packet.companyId === owner && packet.catalogId === POLICY_DATA_ID);
  const policyData = editions.find(packet => datasetAvailableForNewWork(state, owner, packet.id));
  if (!policyData) return !editions.length && propose({ kind: 'buy_data', catalogId: POLICY_DATA_ID }, 'Licensed policy contrast pairs for Red-team training.', true);
  return !policyData.prepared && propose({ kind: 'prepare_data', packetId: policyData.id }, 'Prepared its licensed policy contrast pairs.', true);
}

export const RIVAL_SYSTEMS_RULES = {
  local: { name: 'Compact local service', description: 'Fund working-state research, train a smaller operating system, independently test it and compete for local workloads.' },
  continuity: { name: 'Continuing customer work', description: 'Fund state compression, selective memory, data and repair; train and test persistent systems before offering continuing casework.' },
  verified: { name: 'Checked reasoning service', description: 'Fund reasoning search and a checker, license reasoning examples, then train and independently evaluate a system for verified analysis.' },
} as const;
export function rivalSystemsFocus(state: Readonly<GameState>, style: RivalState['style']): NonNullable<RivalCampaign['systems']>['focus'] | null {
  const world = getCompanyWorld(state);
  if (!world) return null;
  return style === 'efficient' ? 'local' : style === 'enterprise' ? world.favoredWorkload === 'local' ? 'local' : 'continuity'
    : world.favoredWorkload === 'continuity' ? 'continuity' : 'verified';
}
/** Rivals design through the same rules, with the studio's neutral values (their saved tiers' windows). */
export function rivalSystemsDesign(focus: NonNullable<RivalCampaign['systems']>['focus']): ModelDesignSpec {
  return withStudioDefaults(rivalSystemsBaseDesign(focus));
}
function rivalSystemsBaseDesign(focus: NonNullable<RivalCampaign['systems']>['focus']): Omit<ModelDesignSpec, 'architecture' | 'curriculum' | 'character' | 'run'> {
  if (focus === 'local') return { name: 'Local operating model', mode: 'foundation', family: 'compact', parameterMillions: 4000,
    sparsityBps: 0, computeBudgetCUw: 240 * U, dataMix: { conversation: 15, documents: 20, coding: 50, tools: 15, reasoning: 0, longContext: 0, multimodal: 0 },
    system: { version: 1, kind: 'stateful', stateSlots: 16, memory: 'fixed', repair: false } };
  if (focus === 'continuity') return { name: 'Continuity operating model', mode: 'foundation', family: 'compact', parameterMillions: 8000,
    sparsityBps: 0, computeBudgetCUw: 640 * U, dataMix: { conversation: 10, documents: 35, coding: 5, tools: 5, reasoning: 0, longContext: 45, multimodal: 0 },
    customization: { ...DEFAULT_MODEL_CUSTOMIZATION, contextWindow: 'extended' },
    system: { version: 1, kind: 'stateful', stateSlots: 256, memory: 'selective', repair: true } };
  return { name: 'Checked reasoning model', mode: 'foundation', family: 'compact', parameterMillions: 8000,
    sparsityBps: 0, computeBudgetCUw: 900 * U, dataMix: { conversation: 15, documents: 5, coding: 20, tools: 20, reasoning: 40, longContext: 0, multimodal: 0 },
    customization: { ...DEFAULT_MODEL_CUSTOMIZATION, objective: 'reasoning' },
    system: { version: 1, kind: 'adaptive', maxPasses: 4, search: 'branching', verifier: 'independent', stopping: 'confidence' } };
}
export function rivalSystemModelFits(state: Readonly<GameState>, campaign: RivalCampaign, model: ModelVersion): boolean {
  if (!campaign.systems || !model.modelDesign?.system) return false;
  if (prototypeReleaseRejection(state, model.id)) return false;
  const expected = campaign.systems.focus === 'verified' ? 'adaptive' : 'stateful';
  if (model.modelDesign.system.spec.kind !== expected) return false;
  const evidence = Object.values(state.slices.models.reports).some(report => report.modelId === model.id && isCapabilitySuite(report.suiteId) && isPaidChallengeReport(state, report, state.week));
  const measure = getProductWorkloadMeasure(model, { version: 1, id: campaign.systems.focus, selectedWeek: state.week });
  return evidence && !!measure && measure.fitBps === 10000;
}
/** No rival gets free knowledge, model scores, datasets, staff, capacity or customers. */
export function proposeRivalSystemsStep(state: Readonly<GameState>, rival: RivalState, product: ProductOffer, content: GameContent,
  propose: Propose): boolean {
  const campaign = rival.campaign, focus = campaign?.systems?.focus;
  if (!focus) return false;
  const owner = rival.companyId, fleet = state.slices.compute.fleets[owner];
  const models = Object.values(state.slices.models.versions).filter(model => model.companyId === owner), live = state.slices.models.versions[state.slices.products.deployments[product.deploymentId].modelId];
  const fitted = models.filter(model => rivalSystemModelFits(state, campaign, model) && policyHoldoutReport(state, model.id)?.policy?.qualified !== false)
    .sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0))[0];
  if (fitted && fitted.id !== live.id) {
    if (proposeRivalCharacterStep(state, rival, fitted, content, propose)) return true;
    if (fitted.policy && !policyHoldoutReport(state, fitted.id)
      && propose({ kind: 'evaluate_model', modelId: fitted.id, suiteId: POLICY_HOLDOUT_RULES.suiteId }, 'Funded the operating model’s required policy test.')) return true;
    if (rivalCharacterReady(state, rival, fitted) && !policyReleaseRejection(state, fitted.id)
      && propose({ kind: 'upgrade_product', productId: product.id, modelId: fitted.id }, 'Released its independently evaluated operating-system candidate.')) return true;
  }
  if (fitted?.id === live.id && product.workload?.id !== focus && propose({ kind: 'configure_product_offer', productId: product.id, name: product.name, workload: focus }, `Committed its tested ${RIVAL_SYSTEMS_RULES[focus].name.toLowerCase()} to matching customers.`)) return true;
  const candidate = models.find(model => {
    const run = model.trainingRunId ? state.slices.models.trainingRuns[model.trainingRunId] : undefined;
    return model.modelDesign?.system && run?.status === 'complete' && run.outputModelId === model.id
      && !Object.values(state.slices.models.reports).some(report => report.modelId === model.id && isCapabilitySuite(report.suiteId)
        && isPaidChallengeReport(state, report, state.week));
  });
  if (candidate && propose({ kind: 'evaluate_model', modelId: candidate.id, suiteId: 'expanded-capabilities-1' }, 'Funded an independent capability test for its finished AI system.')) return true;
  const currentWorkload = fitted?.id === live.id && product.workload?.id === focus;
  const fallback = rivalSystemsDesign(focus);
  const trained = new Set(models.map(model => model.modelDesign?.spec.name));
  const templates = rivalStyleDesigns(rival.style, focus).filter(spec => !trained.has(spec.name));
  if (currentWorkload && !templates.length) return false;
  const goals = focus === 'local' ? ['A5'] : focus === 'continuity' ? ['A8', 'M4'] : ['A12', 'M8'];
  const needed = new Set<string>();
  const collect = (id: string) => { if (needed.has(id) || (state.slices.research.completedByCompany[owner] ?? []).includes(id)) return; for (const dependency of content.research.find(method => method.id === id)?.requires ?? []) collect(dependency); needed.add(id); };
  goals.forEach(collect);
  const available = getResearchView(state, owner, content);
  const next = [...needed].find(id => available.some(method => method.id === id && method.status === 'available'));
  if (next) {
    const role = content.research.find(method => method.id === next)!.role;
    if (role === 'data' && !Object.values(state.slices.company.staff).some(member => member.companyId === owner && member.role === 'data'))
      if (propose({ kind: 'hire_staff', role: 'data' }, 'Recruited a paid data engineer for its announced systems program.', true)) return true;
    if (propose({ kind: 'start_research', researchId: next }, `Funded ${next} toward ${RIVAL_SYSTEMS_RULES[focus].name.toLowerCase()}.`, true)) return true;
  }
  if (needed.size) return false;
  if (focus === 'continuity') {
    const starter = Object.values(state.slices.data.packets).filter(item => item.companyId === owner && item.catalogId === 'scenario-corpus' && item.prepared
      && datasetAvailableForNewWork(state, owner, item.id))
      .sort((a, b) => b.qualityBps - a.qualityBps || a.id.localeCompare(b.id))[0];
    if (starter && starter.qualityBps < 9000) return propose({ kind: 'curate_data', packetId: starter.id }, 'Funded better document evidence before building a system that promises continuing casework.', true);
  }
  const datasets = focus === 'verified' ? ['advanced-reasoning-1', 'advanced-broad-1', 'advanced-broad-2']
    : focus === 'continuity' ? [LONG_CONTEXT_DATA] : [];
  for (const catalogId of datasets) {
    const editions = Object.values(state.slices.data.packets).filter(item => item.companyId === owner && item.catalogId === catalogId);
    const packet = editions.filter(item => datasetAvailableForNewWork(state, owner, item.id))
      .sort((a, b) => Number(b.prepared) - Number(a.prepared) || b.qualityBps - a.qualityBps || a.id.localeCompare(b.id))[0];
    if (!packet) return !editions.length && propose({ kind: 'buy_data', catalogId }, 'Licensed the specialist and cross-domain evidence required by its announced AI system.', true);
    if (!packet.prepared) return propose({ kind: 'prepare_data', packetId: packet.id }, 'Preparing its paid specialist corpus before training.', true);
    if (packet.qualityBps < 9500) return propose({ kind: 'curate_data', packetId: packet.id }, 'Funded data curation so the earned model can meet its advertised workload, not just its design target.', true);
  }
  const base = models.find(model => !model.runtimeVariant && model.id === campaign.startingModelId) ?? models.find(model => !model.runtimeVariant);
  const packets = Object.values(state.slices.data.packets).filter(item => item.companyId === owner && item.prepared && item.readyUnits > 0
    && datasetAvailableForNewWork(state, owner, item.id));
  if (!base || !packets.length) return false;
  const servingMemory = Object.values(state.slices.products.offers).filter(offer => offer.companyId === owner && offer.status === 'active')
    .reduce((sum, offer) => sum + state.slices.models.versions[state.slices.products.deployments[offer.deploymentId].modelId].residentMU, 0);
  for (const spec of currentWorkload ? templates : [...templates, fallback]) {
    const payload: Extract<CommandPayload, { kind: 'start_training' }> = { kind: 'start_training', baseModelId: base.id,
      packetId: packets[0].id, packetIds: packets.map(item => item.id).slice(0, 32), recipeId: 'custom-model-foundation', modelDesign: spec };
    const preview = getTrainingPreview(state, owner, payload, content);
    if (preview.reason) continue;
    if (preview.memoryMU + servingMemory > fleet.memoryMU) {
      if (fleet.cloudCU < content.firstSale.maxCloudCU && propose({ kind: 'set_cloud_capacity', cu: Math.min(content.firstSale.maxCloudCU, fleet.cloudCU + 8 * U) }, 'Funded connected memory before starting its operating-system candidate.', true)) return true;
      continue;
    }
    if (propose(payload, `Funded ${spec.name} with a frozen compute budget and licensed evidence.`, true)) return true;
  }
  return !!currentWorkload && !!templates[0] && proposeTemplatePreparation(state, live, templates[0], content, propose);
}

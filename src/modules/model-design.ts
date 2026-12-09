import { CHARTER_RULES } from '../content/training-studio-character';
import { OVER_TRAINING, RETRIEVAL_NATIVE } from '../content/training-studio-experimental-design';
import { studioExperimentStatus } from './experimental-models';
import { buildStudioCharter, characterProfileForModel, inheritStudioCharter, studioCharterEffects } from './studio-character';
import { buildStudioCharterTerms, charterServingWorkBps } from './studio-charter-training';
import { getCorpusEvidence } from './lab-planner';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CommandPayload, GameState, ModelVersion, Rejection } from '../contracts/types';
import type { CapabilityScores } from '../contracts/wave2-lab';
import type { AdvancedScores } from '../contracts/advanced-skills';
import type { DesignDomain, ModelDesignSpec, ModelFamily } from '../contracts/model-design';
import type { ModelCustomization, ModelCustomizationReceipt } from '../contracts/model-customization';
import type { StudioCurriculumSpec, StudioReceipt } from '../contracts/training-studio';
import type { AISystemMetrics, AISystemReceipt } from '../contracts/ai-systems';
import type { EraDesignReceipt } from '../contracts/research-eras';
import { mulDiv } from '../core/math';
import { customizationHardwareMatches, customizationShapeRejection, customizationUnavailableReason, getCustomizationResearchIds } from './model-customization';
import { backboneDefinition, getStudioCustomizationEffects, getStudioEffects, isNeutralStudioArchitecture, legacyStudioFields, studioArchitectureProblem, studioArchitectureReceipt, studioArchitectureResearchIds, withBackbone, withCurrentStudioTrainingDesign } from './studio-architecture';
import { applyStageFinishing, buildStageReceipts, distilledCeilingBps, distilledServingBps, effectiveBudget, parentLossBps, stageKind, stageName, stagedFee, studioCompressionReceipt, studioCurriculumProblem, studioModelResidentMU, studioServingWorkBps, studioStageCeiling } from './studio-curriculum';
import { branchFee, branchReceipt, branchRejection, studioRunMemory, studioRunReceipt, studioRunWork } from './studio-run';
import { RED_TEAM_RULES, REPLAY_STAGE_RULES } from '../content/training-studio-curriculum';
import { runProfile, runWorkspace } from '../content/training-studio-run';
import { LEARNING_SCHEDULES } from '../content/training-studio-schedule';
import { studioCompressionTeacher, distillationTargetBps, teacherSkillScore } from './studio-teacher';
import { CONTENT } from '../content/catalog';
import { DEFAULT_STUDIO_ARCHITECTURE, STATE_SPACE_CODING_FIT } from '../content/training-studio-architecture';
import { CHECKPOINT_SCHEDULE_RESEARCH, DEFAULT_STUDIO_CHARACTER, DEFAULT_STUDIO_CURRICULUM, DEFAULT_STUDIO_RUN, SPECIALISE_RULES } from '../content/training-studio-curriculum';
import { getModelFamilyGate, getModelResearchFocus, getModelResearchLevel, modelResearchBonusBps } from './model-research';
import { aiSystemShapeRejection, aiSystemUnavailableReason, createAISystemReceipt, getAISystemMetrics } from './ai-systems';
import { canonicalEqual } from '../core/canonical';
import { RIVAL_STARTS } from '../core/wave2-state';
import { stampModelIdentity } from '../core/model-identity';
import { BASE_FRONTIER_MAX_MILLIONS, ERA_FRONTIER_MAX_MILLIONS } from '../content/era-design';
import { createEraDesignReceipt, eraCostedMillions, researchedFamilyMaxMillions } from './era-design';
import { scaleStudioEffect, studioDesignExperiments, studioFoundationAnchor, studioOverTrainingReceipt, studioRetrievalNativeTerms, studioTransferReceipt, studioTransferRejection,
  type StudioPrototypeOutlook } from './studio-experimental-design';

export const DESIGN_DOMAINS: readonly DesignDomain[] = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];
export const MODEL_DESIGN_FAMILIES: Record<ModelFamily, { name: string; minMillions: number; maxMillions: number; defaultMillions: number; defaultComputeCUw: number; description: string }> = {
  edge: { name: 'Edge', minMillions: 250, maxMillions: 2000, defaultMillions: 1000, defaultComputeCUw: 12 * U, description: 'Small footprint and inexpensive serving. Unlocked by architecture research level 1.' },
  compact: { name: 'Compact', minMillions: 1000, maxMillions: 8000, defaultMillions: 4000, defaultComputeCUw: 24 * U, description: 'An affordable starting point for focused skills and small deployments.' },
  medium: { name: 'Medium', minMillions: 8000, maxMillions: 32000, defaultMillions: 16000, defaultComputeCUw: 240 * U, description: 'More room for broad skills, with larger memory and data needs.' },
  large: { name: 'Large', minMillions: 32000, maxMillions: 100000, defaultMillions: 48000, defaultComputeCUw: 900 * U, description: 'High capacity for a well-funded lab with enough data and compute.' },
  frontier: { name: 'Frontier', minMillions: 100000, maxMillions: BASE_FRONTIER_MAX_MILLIONS, defaultMillions: 160000, defaultComputeCUw: 3200 * U, description: 'Research level 3 unlocks a new engineering tier beyond large models.' },
};
export function familyMaxMillions(state: Readonly<GameState>, companyId: string, family: ModelFamily, atWeek = state.week): number {
  return researchedFamilyMaxMillions(state, companyId, family, MODEL_DESIGN_FAMILIES[family].maxMillions, atWeek);
}
export const DEFAULT_MODEL_DESIGN: ModelDesignSpec = {
  name: 'My first model', mode: 'adaptation', family: 'compact', parameterMillions: 4000,
  sparsityBps: 0, computeBudgetCUw: 24 * U,
  dataMix: { conversation: 50, documents: 20, coding: 15, tools: 15, reasoning: 0, longContext: 0, multimodal: 0 },
  architecture: DEFAULT_STUDIO_ARCHITECTURE, curriculum: DEFAULT_STUDIO_CURRICULUM, character: DEFAULT_STUDIO_CHARACTER, run: DEFAULT_STUDIO_RUN,
};
/** A design saved before the training studio, with the studio's neutral values filled in from its
 * customization tiers. A design that already has them is returned unchanged. Used by the save
 * backfill and by drafts a browser kept from an earlier version. */
export function withStudioDefaults<T extends Omit<ModelDesignSpec, 'architecture' | 'curriculum' | 'character' | 'run'> & Partial<Pick<ModelDesignSpec, 'architecture' | 'curriculum' | 'character' | 'run'>>>(spec: T): T & ModelDesignSpec {
  const legacy = legacyStudioFields(spec.customization as ModelCustomization | undefined);
  // A draft kept from before stage 3 has no attention share: it is a transformer, which keeps all of it.
  const architecture = spec.architecture ? { ...DEFAULT_STUDIO_ARCHITECTURE, ...spec.architecture } : legacy.architecture;
  const curriculum: StudioCurriculumSpec = spec.curriculum ? { ...spec.curriculum,
    schedule: Object.hasOwn(spec.curriculum, 'schedule') ? spec.curriculum.schedule : 'even',
    stages: spec.curriculum.stages.map(stage => Object.hasOwn(stage, 'teacherModelId') ? stage : { ...stage, teacherModelId: null }),
  } : structuredClone(DEFAULT_STUDIO_CURRICULUM);
  return { ...spec, architecture, curriculum,
    character: spec.character ? { ...spec.character, charter: Object.hasOwn(spec.character, 'charter') ? spec.character.charter : null } : legacy.character, run: { ...DEFAULT_STUDIO_RUN, ...(spec.run ?? {}) } };
}
const familyCeiling: Record<ModelFamily, number> = { edge: 6600, compact: 7600, medium: 8800, large: 9600, frontier: 9950 };
export { FAMILY_SERVING_MULTIPLIER } from '../content/model-designs';

/** Promote only newly submitted orders, before quoting and saving them in the queue. */
export function withCurrentStudioTrainingPayload(payload: CommandPayload): CommandPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  if (payload.kind === 'start_training') return withCurrentStudioTrainingOrder(payload);
  if (payload.kind === 'start_development_plan' && payload.training) {
    const training = withCurrentStudioTrainingOrder(payload.training);
    return training === payload.training ? payload : { ...payload, training };
  }
  return payload;
}

export function withCurrentStudioTrainingOrder<T extends { modelDesign?: ModelDesignSpec }>(order: T): T {
  if (!order.modelDesign) return order;
  const modelDesign = withCurrentStudioTrainingDesign(order.modelDesign);
  return modelDesign === order.modelDesign ? order : { ...order, modelDesign };
}

export function getModelDesignForBase(base: ModelVersion): ModelDesignSpec {
  const existing = base.modelDesign?.spec;
  const family = MODEL_DESIGN_FAMILIES[base.family];
  const design = withStudioDefaults(structuredClone(existing ?? DEFAULT_MODEL_DESIGN));
  return withCurrentStudioTrainingDesign({ ...design, architecture: { ...design.architecture, transferFromModelId: null }, character: { ...design.character, version: 2, charter: null }, curriculum: structuredClone(DEFAULT_STUDIO_CURRICULUM), run: { ...DEFAULT_STUDIO_RUN },
    name: base.name.slice(0, 30) + ' improved', mode: 'adaptation',
    family: base.family, parameterMillions: existing?.parameterMillions ?? family.defaultMillions,
    sparsityBps: existing?.sparsityBps ?? (base.architecture === 'sparse' ? 5000 : 0),
    computeBudgetCUw: existing?.computeBudgetCUw ?? family.defaultComputeCUw });
}
export function modelDesignShapeRejection(spec: unknown): Rejection | undefined {
  const invalid = (message: string): Rejection => ({ code: 'INVALID_COMMAND', message });
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return invalid('Choose a model design.');
  const s = spec as ModelDesignSpec;
  const keys = ['architecture', 'character', 'computeBudgetCUw', 'curriculum', 'dataMix', 'family', 'mode', 'name', 'parameterMillions', 'run', 'sparsityBps', ...(Object.hasOwn(s, 'customization') ? ['customization'] : []), ...(Object.hasOwn(s, 'system') ? ['system'] : [])];
  if (Object.keys(s).sort().join() !== keys.sort().join()) return invalid('The model design contains missing or unknown choices.');
  if (Object.hasOwn(s, 'customization')) { const problem = customizationShapeRejection(s.customization); if (problem) return problem; }
  if (Object.hasOwn(s, 'system')) { const problem = aiSystemShapeRejection(s.system); if (problem) return problem; }
  if (typeof s.name !== 'string' || !s.name.trim() || s.name.trim().length > 48 || /[\u0000-\u001f\u007f]/.test(s.name)) return invalid('Name the model using 1–48 characters.');
  if (!['foundation', 'adaptation'].includes(s.mode) || !Object.hasOwn(MODEL_DESIGN_FAMILIES, s.family)) return invalid('Choose a supported model family and training mode.');
  const family = MODEL_DESIGN_FAMILIES[s.family];
  const maximum = s.family === 'frontier' ? ERA_FRONTIER_MAX_MILLIONS : family.maxMillions;
  if (!Number.isSafeInteger(s.parameterMillions) || s.parameterMillions < family.minMillions || s.parameterMillions > maximum) return invalid(`Choose ${family.minMillions / 1000}–${maximum / 1000} billion parameters for ${family.name}.`);
  if (!Number.isSafeInteger(s.sparsityBps) || s.sparsityBps < 0 || s.sparsityBps > 8000) return invalid('Sparsity must be between 0% and 80%.');
  if (!Number.isSafeInteger(s.computeBudgetCUw) || s.computeBudgetCUw < U || s.computeBudgetCUw > 50000 * U) return invalid('Choose a training budget from 1 to 50,000 CUw.');
  if (!s.dataMix || typeof s.dataMix !== 'object' || Array.isArray(s.dataMix) || Object.keys(s.dataMix).sort().join() !== [...DESIGN_DOMAINS].sort().join()
    || Object.values(s.dataMix).some(value => !Number.isSafeInteger(value) || value < 0 || value > 100) || !Object.values(s.dataMix).some(value => value > 0)) return invalid('Allocate a 0–100 training weight to each skill, with at least one positive weight.');
  const studio = studioArchitectureProblem(s) ?? studioCurriculumProblem(s.curriculum, s.run, s.dataMix, s.mode); if (studio) return invalid(studio);
  if (s.character.version === 1 && s.architecture.transferFromModelId) return invalid('Choose current behavior settings for cross-architecture transfer.');
}
function knownAt(state: Readonly<GameState>, companyId: string, id: string, atWeek: number): boolean {
  return (state.slices.research.completedByCompany[companyId] ?? []).includes(id)
    && (Object.values(state.slices.research.projects).some(p => p.companyId === companyId && p.researchId === id && p.status === 'complete' && p.availableWeek! <= atWeek)
      || RIVAL_STARTS.some(rival => 'rival-' + rival.id === companyId && rival.research.includes(id)));
}
/** Research a design's studio choices need: deep or wide networks (T6), staged training (T1) for
 * more than one stage or stage-end checkpoints, each stage kind's own research (T9 replay, T10
 * red-team), the risk profile (R4), the workspace (D5, D6) and 10% checkpoints (R3). Context and
 * caution research come from their tiers; a branch's research depends on its checkpoint. */
export function studioResearchIds(spec: ModelDesignSpec): string[] {
  const staged = spec.curriculum.stages.length > 1 ? ['T1'] : [];
  const kinds = spec.curriculum.stages.map(stage => stageKind(stage.kind)?.researchId).filter((id): id is string => !!id);
  const run = [CHECKPOINT_SCHEDULE_RESEARCH[spec.run.checkpoints], runProfile(spec.run.profile)?.researchId, runWorkspace(spec.run.workspace)?.researchId].filter((id): id is string => !!id);
  const schedule = LEARNING_SCHEDULES[spec.curriculum.schedule].researchId;
  const teacher = spec.curriculum.stages.some(stage => stage.teacherModelId !== null);
  return [...new Set([...studioArchitectureResearchIds(spec.architecture), ...staged, ...kinds, ...run, ...(schedule ? [schedule] : []), ...(teacher ? ['R13'] : []),
    ...(spec.character.charter ? [CHARTER_RULES.researchId] : []), ...(spec.run.overTraining ? [OVER_TRAINING.researchId] : [])])].sort();
}
/** A paid capability report on one of the company's own models showing the skill at `minimumBps` or more. */
export function hasCapabilityReport(state: Readonly<GameState>, companyId: string, domain: DesignDomain, minimumBps: number, atWeek = state.week): boolean {
  const core = (['conversation', 'documents', 'coding', 'tools'] as string[]).includes(domain);
  return Object.values(state.slices.models.reports).some(report => report.companyId === companyId && !report.scenarioStart && report.week <= atWeek
    && (core ? report.suiteId === 'expanded-capabilities-1' && report.capabilityBps[domain as keyof CapabilityScores] >= minimumBps
      : report.suiteId === 'advanced-capabilities-1' && (report.advancedCapabilities?.[domain as keyof AdvancedScores] ?? 0) >= minimumBps));
}
/** A paid report of `suiteId` on one of the company's own models (or on `modelId` alone). */
function hasReport(state: Readonly<GameState>, companyId: string, suiteId: string, atWeek: number, modelId?: string): boolean {
  return Object.values(state.slices.models.reports).some(report => report.companyId === companyId && !report.scenarioStart && report.week <= atWeek
    && report.suiteId === suiteId && (!modelId || report.modelId === modelId));
}
/** Research and evidence the studio's choices need. Never cash alone. */
export function studioUnavailableReason(state: Readonly<GameState>, companyId: string, spec: ModelDesignSpec, atWeek = state.week, baseModelId?: string): string | undefined {
  const missing = studioResearchIds(spec).filter(id => !knownAt(state, companyId, id, atWeek));
  if (missing.length) return 'Complete ' + missing.join(', ') + ' before using these model choices.';
  if (spec.architecture.backbone === 'neuro-symbolic' && studioExperimentStatus(state, companyId, 'T5', atWeek) === 'locked')
    return 'Neuro-symbolic training starts once its prototype evidence is available.';
  if (spec.architecture.retrievalNative && studioExperimentStatus(state, companyId, 'T16', atWeek) === 'locked')
    return 'Retrieval-native training starts once its prototype evidence is available.';
  if (spec.character.charter && !spec.curriculum.stages.some(stage => stage.kind === 'align')) return 'Add an Align stage to train this charter.';
  if (spec.curriculum.stages.some(stage => stage.kind === 'red-team') && !hasReport(state, companyId, RED_TEAM_RULES.reportSuiteId, atWeek))
    return 'Red-team needs a paid policy boundary report on one of your models.';
  if (spec.curriculum.stages.some(stage => stage.kind === 'replay') && baseModelId && !hasReport(state, companyId, REPLAY_STAGE_RULES.reportSuiteId, atWeek, baseModelId))
    return 'Replay needs a paid Expanded capabilities report on the starting model, so you know what it should keep.';
  const specialise = spec.curriculum.stages.find(stage => stage.kind === 'specialise');
  if (specialise?.focus && !hasCapabilityReport(state, companyId, specialise.focus, SPECIALISE_RULES.reportScoreBps, atWeek))
    return `Specialize needs a paid ${['conversation', 'documents', 'coding', 'tools'].includes(specialise.focus) ? 'Expanded' : 'Advanced'} capabilities report on one of your models scoring at least ${SPECIALISE_RULES.reportScoreBps / 100} in that skill.`;
}
export function modelDesignRejection(state: Readonly<GameState>, companyId: string, baseModelId: string, spec: ModelDesignSpec, atWeek = state.week, content = CONTENT): Rejection | undefined {
  const shape = modelDesignShapeRejection(spec); if (shape) return shape;
  const base = state.slices.models.versions[baseModelId];
  if (!base || base.companyId !== companyId || base.runtimeVariant) return { code: 'NOT_READY', message: 'Choose an owned trainable model as the starting point.' };
  const transfer = studioTransferRejection(state, companyId, spec, content); if (transfer) return transfer;
  if (spec.mode === 'adaptation') {
    const original = getModelDesignForBase(base);
    if (spec.family !== original.family || spec.parameterMillions !== original.parameterMillions || spec.sparsityBps !== original.sparsityBps) return { code: 'NOT_READY', message: 'Continued training keeps the starting model’s family, size and sparsity. Choose a new foundation to change its architecture.' };
    if ((original.customization && !spec.customization) || !customizationHardwareMatches(original.customization, spec.customization)) return { code: 'NOT_READY', message: 'Continued training keeps attention, context and precision from the starting model. Choose a new foundation to change its hardware design.' };
    if (!canonicalEqual(original.system ?? null, spec.system ?? null)) return { code: 'NOT_READY', message: 'Continued training preserves the complete AI system, including experts, state and reasoning controls. Choose a new foundation to change its operating design.' };
    if (!canonicalEqual(original.architecture, spec.architecture)) return { code: 'NOT_READY', message: 'Continued training keeps the starting model’s layers, attention heads and context window. Choose a new foundation to change its network.' };
  } else {
    const gate = getModelFamilyGate(state, companyId, spec.family, atWeek);
    if (gate) return { code: 'NOT_READY', message: gate };
    const maximum = familyMaxMillions(state, companyId, spec.family, atWeek);
    if (spec.parameterMillions > maximum) return { code: 'NOT_READY', message: `Research the next Architecture technology to design a Frontier foundation above ${(maximum / 1000).toLocaleString('en-US')} billion parameters.` };
    if (['medium', 'large', 'frontier'].includes(spec.family) && !knownAt(state, companyId, 'R3', atWeek)) return { code: 'NOT_READY', message: 'Complete Checkpoint automation (R3) before designing a medium, large or frontier foundation.' };
  }
  if (spec.sparsityBps > 0 && !knownAt(state, companyId, 'R14', atWeek)) return { code: 'NOT_READY', message: 'Complete Sparse architecture research before using sparse custom models.' };
  if (spec.customization) { const reason = customizationUnavailableReason(state, companyId, spec.customization, atWeek); if (reason) return { code: 'NOT_READY', message: reason }; }
  const studio = studioUnavailableReason(state, companyId, spec, atWeek, baseModelId); if (studio) return { code: 'NOT_READY', message: studio };
  const teacher = studioCompressionTeacher(state, companyId, spec, content, atWeek).reason; if (teacher) return teacher;
  if (spec.run.branch) { const branch = branchRejection(state, companyId, baseModelId, undefined, id => knownAt(state, companyId, id, atWeek)); if (branch) return { code: 'NOT_READY', message: branch }; }
  if (spec.system) {
    const reason = aiSystemUnavailableReason(state, companyId, spec.system, atWeek); if (reason) return { code: 'NOT_READY', message: reason };
    if (spec.system.kind === 'experts' && spec.sparsityBps !== 0) return { code: 'INVALID_COMMAND', message: 'Expert networks set active work with their expert controls. Set ordinary sparsity to 0% to avoid counting the same saving twice.' };
  }
}
export interface ModelDesignForecast {
  targets: CapabilityScores; advancedTargets: AdvancedScores; ceilings: CapabilityScores; advancedCeilings: AdvancedScores;
  residentMU: number; requiredMemory: number; workCUw: number; feeCents: number; preparationStaff: number;
  servingWorkBps: number; researchLevel: number; frontierRating: number; requiredEvidence: number;
  researchFocus?: import('../contracts/model-research').ModelResearchFocusReceipt;
  customization?: ModelCustomizationReceipt;
  system?: AISystemReceipt;
  era?: EraDesignReceipt;
  systemMetrics?: AISystemMetrics;
  reliabilityTargetBps: number;
  /** The studio record this design would freeze at admission. */
  studio: StudioReceipt;
  notes: string[]; reason?: Rejection;
}
/** Fictional, deterministic design economy. No recipe selects these targets. */
/** "83% → 68.89%" when a round changes a distilled share, "50%" when it is already at its floor. */
const distilledChange = (start: number, end: number) => (start < 10000 && start !== end ? `${start / 100}% → ` : '') + `${end / 100}%`;

export function getModelDesignForecast(state: Readonly<GameState>, companyId: string, baseModelId: string, packetIds: readonly string[], input: ModelDesignSpec,
  atWeek = state.week, content = CONTENT, outlook: StudioPrototypeOutlook = 'forecast'): ModelDesignForecast {
  const shape = modelDesignShapeRejection(input);
  const spec = shape ? DEFAULT_MODEL_DESIGN : input;
  const base = state.slices.models.versions[baseModelId];
  const parentStudio = spec.mode === 'adaptation' && spec.character.version === 2 ? base?.modelDesign?.studio : undefined;
  const sourceId = spec.architecture.transferFromModelId;
  const source = sourceId && !studioTransferRejection(state, companyId, spec, content) ? state.slices.models.versions[sourceId] : undefined;
  const transfer = studioTransferReceipt(source), overTraining = studioOverTrainingReceipt(spec);
  const foundationAnchor = studioFoundationAnchor(transfer, source);
  const { uses: experimental, scales } = studioDesignExperiments(state, companyId, spec, outlook, atWeek, spec.mode === 'adaptation' ? base : source);
  const retrievalNative = studioRetrievalNativeTerms(spec.architecture.retrievalNative, scales.T16);
  const transferredCharter = transfer && source?.modelDesign?.studio.charter
    ? inheritStudioCharter(source.modelDesign.studio.charter, transfer.charterShareBps) : null;
  const align = spec.curriculum.stages.find(stage => stage.kind === 'align');
  const charter = spec.character.charter && align ? buildStudioCharter(spec.character.charter, align.shareBps, getCorpusEvidence(state, companyId, packetIds))
    : !align && parentStudio?.charter && base ? inheritStudioCharter(parentStudio.charter, characterProfileForModel(base).goalStability)
      : transferredCharter;
  const charterEffects = studioCharterEffects(charter);
  const charterSkillBps: Partial<Record<DesignDomain, number>> = charterEffects.skillBps;
  const family = MODEL_DESIGN_FAMILIES[spec.family], sizeB = spec.parameterMillions / 1000;
  const researchLevel = getModelResearchLevel(state, companyId, atWeek);
  const researchFocus = getModelResearchFocus(state, companyId, atWeek);
  const era = createEraDesignReceipt(state, companyId, spec, atWeek, base?.modelDesign?.era);
  // Scale technologies lower the cost of parameters above the base Frontier maximum; capability still uses the full size.
  const costB = eraCostedMillions(spec.parameterMillions, era) / 1000;
  // The studio's architecture effects; a design without customization that keeps every neutral
  // network value applies none, exactly as before the studio.
  const studioEffects = getStudioEffects(spec, scales);
  const effects = spec.customization || !isNeutralStudioArchitecture(spec.architecture, spec.customization) ? studioEffects : undefined;
  const schedule = LEARNING_SCHEDULES[spec.curriculum.schedule];
  const effectiveBudgetCUw = mulDiv(effectiveBudget(spec.computeBudgetCUw, spec.curriculum.stages), schedule.computeRatioBps, 10000);
  const system = spec.system ? createAISystemReceipt(spec.system) : undefined;
  // A backbone that keeps a compact state needs less memory per account for a stateful system.
  const architectureReceipt = studioArchitectureReceipt(spec, studioEffects, scales);
  if (system?.spec.kind === 'stateful' && architectureReceipt.sessionMemoryBps !== 10000)
    system.effects.sessionMemoryMU = mulDiv(system.effects.sessionMemoryMU, architectureReceipt.sessionMemoryBps, 10000, 'ceil');
  if (system?.spec.kind === 'stateful' && era && era.sessionMemoryBps !== 10000)
    system.effects.sessionMemoryMU = mulDiv(system.effects.sessionMemoryMU, era.sessionMemoryBps, 10000, 'ceil');
  const systemEffects = system?.effects;
  const sparse = spec.sparsityBps / 10000;
  const researchBonus = researchFocus?.capacityBonusBps ?? modelResearchBonusBps(researchLevel);
  const capacity = Math.min(9950, familyCeiling[spec.family] + researchBonus + (era?.capacityBonusBps ?? 0));
  const totalWeight = Object.values(spec.dataMix).reduce((a, b) => a + b, 0);
  const researchEfficiency = researchFocus ? 1 - researchFocus.efficiencyBonusBps / 10000 : 1 - researchBonus / 20000;
  const originalReliability = 9200 + (researchFocus?.reliabilityBonusBps ?? 0) + (effects?.reliabilityDeltaBps ?? 0);
  const beforeEraReliability = systemEffects ? Math.min(9950, originalReliability + systemEffects.reliabilityDeltaBps) : originalReliability;
  const learnedReliabilityBps = era && era.reliabilityFailureBps !== 10000
    ? Math.min(9950, 10000 - mulDiv(Math.max(0, 10000 - beforeEraReliability), era.reliabilityFailureBps, 10000)) : beforeEraReliability;
  const computeRatio = effectiveBudgetCUw / U / ((spec.mode === 'foundation' ? 10 : 3) * costB + 2) / (1 - sparse * 0.55) / researchEfficiency / ((effects?.computeIntensityBps ?? 10000) / 10000) / ((systemEffects?.computeIntensityBps ?? 10000) / 10000) / (charterEffects.computeIntensityBps / 10000) * ((era?.computeEfficiencyBps ?? 10000) / 10000);
  const computeFit = Math.min(1, Math.log2(1 + computeRatio) / 2.5);
  let codingFit = computeFit;
  if (spec.dataMix.coding > 0 && spec.architecture.backbone === STATE_SPACE_CODING_FIT.backbone && spec.run.version === STATE_SPACE_CODING_FIT.runVersion) {
    // Price coding against the matching attention design so discounted training cannot raise its fit.
    const referenceIntensity = getStudioEffects(withBackbone(spec, STATE_SPACE_CODING_FIT.reference), scales).computeIntensityBps;
    const codingRatio = computeRatio * Math.min(1, studioEffects.computeIntensityBps / referenceIntensity);
    codingFit = Math.min(1, Math.log2(1 + codingRatio) / 2.5);
  }
  const sizeFit = Math.min(1, 0.70 + 0.30 * Math.log2(1 + spec.parameterMillions / family.minMillions) / Math.log2(1 + family.maxMillions / family.minMillions));
  const ceiling = Math.round(capacity * sizeFit);
  const inheritedCompression = spec.mode === 'adaptation' ? base?.modelDesign?.studio.compression : null;
  // A distilled line keeps lower skill limits for as long as it stays distilled (each round saves again).
  const distilledCeiling = distilledCeilingBps(distilledServingBps(spec.curriculum.stages, inheritedCompression));
  const learnedCeilings = Object.fromEntries(DESIGN_DOMAINS.map(domain => {
    const customized = effects ? Math.min(9950, mulDiv(ceiling, effects.skillBps[domain], 10000, 'nearest')) : ceiling;
    const withSystem = systemEffects ? Math.min(9950, mulDiv(customized, systemEffects.skillBps[domain], 10000, 'nearest')) : customized;
    const withCharter = charter ? Math.min(9950, mulDiv(withSystem, charterSkillBps[domain] ?? 10000, 10000, 'nearest')) : withSystem;
    const stageCeiling = studioStageCeiling(spec.curriculum.stages, domain, mulDiv(withCharter, distilledCeiling, 10000, 'nearest'));
    return [domain, domain === 'reasoning' && era?.reasoningCeilingDeltaBps
      ? Math.min(9950, stageCeiling + era.reasoningCeilingDeltaBps) : stageCeiling];
  })) as Record<DesignDomain, number>;
  const runReceipt = studioRunReceipt(spec);
  const learnedTargets = Object.fromEntries(DESIGN_DOMAINS.map(domain => {
    const share = spec.dataMix[domain] / totalWeight;
    const focus = 0.58 + 0.42 * Math.min(1.2, Math.sqrt(share * 7));
    const domainCeiling = learnedCeilings[domain];
    // The ambitious profile adds its bonus to every trained skill, capped at the ceiling.
    const fit = domain === 'coding' ? codingFit : computeFit;
    const targetBeforeRetrieval = Math.min(domainCeiling, Math.round(domainCeiling * (0.28 + 0.72 * fit) * focus * (1 - sparse * 0.08)) + runReceipt.targetBonusBps);
    const target = retrievalNative && (domain === 'reasoning' || domain === 'coding')
      ? mulDiv(targetBeforeRetrieval, scaleStudioEffect(RETRIEVAL_NATIVE.targetBps[domain], scales.T16), 10000, 'nearest') : targetBeforeRetrieval;
    const prior = domain in (base?.capabilityBps ?? {}) ? base!.capabilityBps[domain as keyof CapabilityScores] : base?.advancedCapabilities?.[domain as keyof AdvancedScores] ?? 0;
    return [domain, share ? target : spec.mode === 'adaptation' ? prior : foundationAnchor[domain as keyof CapabilityScores] ?? 0];
  })) as Record<DesignDomain, number>;
  // Specialize and align stages change targets after the ordinary formula; one broad stage changes nothing.
  const finishing = applyStageFinishing(spec.curriculum.stages, spec.dataMix, learnedTargets, learnedCeilings, learnedReliabilityBps);
  if (schedule.finalTargetDeltaBps) for (const domain of DESIGN_DOMAINS) {
    if (spec.dataMix[domain] > 0) finishing.targets[domain] = Math.max(0, Math.min(finishing.ceilings[domain], finishing.targets[domain] + schedule.finalTargetDeltaBps));
  }
  const { teacher } = studioCompressionTeacher(state, companyId, spec, content, atWeek);
  if (teacher) {
    const { domain, model } = teacher;
    const target = Math.max(finishing.targets[domain], distillationTargetBps(teacherSkillScore(model, domain), finishing.ceilings[domain]));
    finishing.stages.at(-1)!.targetDeltaBps[domain] += target - finishing.targets[domain];
    finishing.targets[domain] = target;
  }
  const skillCeilings = finishing.ceilings, skillTargets = finishing.targets, reliabilityTargetBps = finishing.reliabilityTargetBps;
  const targets: CapabilityScores = { conversation: skillTargets.conversation, documents: skillTargets.documents, coding: skillTargets.coding, tools: skillTargets.tools };
  const advancedTargets: AdvancedScores = { reasoning: skillTargets.reasoning, longContext: skillTargets.longContext, multimodal: skillTargets.multimodal };
  const ceilings: CapabilityScores = { conversation: Math.max(skillCeilings.conversation, targets.conversation), documents: Math.max(skillCeilings.documents, targets.documents), coding: Math.max(skillCeilings.coding, targets.coding), tools: Math.max(skillCeilings.tools, targets.tools) };
  const advancedCeilings: AdvancedScores = { reasoning: Math.max(skillCeilings.reasoning, advancedTargets.reasoning), longContext: Math.max(skillCeilings.longContext, advancedTargets.longContext), multimodal: Math.max(skillCeilings.multimodal, advancedTargets.multimodal) };
  const foundationMemory = Math.ceil(costB / 2 * U * (1 + sparse * 0.25));
  const customizedMemory = effects ? mulDiv(foundationMemory, effects.residentMemoryBps, 10000, 'ceil') : foundationMemory;
  const systemResidentMU = systemEffects ? mulDiv(customizedMemory, systemEffects.residentMemoryBps, 10000, 'ceil') : customizedMemory;
  const foundationResidentMU = era && spec.mode === 'foundation' ? mulDiv(systemResidentMU, era.residentMemoryBps, 10000, 'ceil') : systemResidentMU;
  const startingResidentMU = spec.mode === 'adaptation' && base ? base.residentMU : foundationResidentMU;
  // An ordinary adapter can keep the inherited design while adding its own resident memory.
  const uncompressedResidentMU = inheritedCompression
    ? mulDiv(inheritedCompression.uncompressedResidentMU, inheritedCompression.endMemoryBps, 10000, 'ceil') === startingResidentMU
      ? inheritedCompression.uncompressedResidentMU
      : mulDiv(startingResidentMU, 10000, inheritedCompression.endMemoryBps)
    : startingResidentMU;
  const customizedWorkspace = mulDiv(startingResidentMU * (spec.mode === 'foundation' ? 3 : 2), effects?.workspaceMemoryBps ?? 10000, 10000, 'ceil');
  const requiredMemory = studioRunMemory(systemEffects ? mulDiv(customizedWorkspace, systemEffects.workspaceMemoryBps, 10000, 'ceil') : customizedWorkspace, runReceipt);
  const normalWork = studioRunWork(spec.computeBudgetCUw, runReceipt);
  const convertedWork = transfer ? mulDiv(normalWork, transfer.workBps, 10000, 'ceil') : normalWork;
  const workCUw = overTraining ? mulDiv(convertedWork, 10000 + overTraining.extraWorkBps, 10000, 'ceil') : convertedWork;
  const originalServingWorkBps = spec.mode === 'adaptation' && base?.modelDesign ? inheritedCompression?.uncompressedServingWorkBps ?? parentStudio?.charterTerms?.baseServingWorkBps ?? base.modelDesign.servingWorkBps
    : spec.mode === 'adaptation' && base ? (base.architecture === 'sparse' ? 6500 : 10000)
      : Math.max(500, Math.round(costB * 1000 / family.defaultMillions * 10000 * (1 - sparse * 0.75) * researchEfficiency));
  const beforeEraServing = systemEffects && spec.mode === 'foundation' ? Math.max(500, mulDiv(originalServingWorkBps, systemEffects.servingWorkBps, 10000, 'nearest')) : originalServingWorkBps;
  const systemServingWorkBps = era && spec.mode === 'foundation' ? Math.max(500, mulDiv(beforeEraServing, era.servingWorkBps, 10000, 'nearest')) : beforeEraServing;
  const hardwareServingWorkBps = effects ? spec.mode === 'adaptation' && base
    ? base.modelDesign?.customization?.hardwareServingWorkBps ?? systemServingWorkBps
    : Math.max(500, mulDiv(systemServingWorkBps, effects.hardwareServingBps, 10000, 'nearest')) : systemServingWorkBps;
  const uncompressedServingWorkBps = effects ? Math.max(500, mulDiv(hardwareServingWorkBps, effects.runtimeServingBps, 10000, 'nearest')) : systemServingWorkBps;
  const compression = studioCompressionReceipt(spec.curriculum.stages, uncompressedResidentMU, uncompressedServingWorkBps, inheritedCompression);
  const baseServingWorkBps = compression ? studioServingWorkBps(compression) : uncompressedServingWorkBps;
  const charterTerms = buildStudioCharterTerms(parentStudio, charter, baseServingWorkBps, transferredCharter);
  const servingWorkBps = charterTerms ? charterServingWorkBps(baseServingWorkBps, charterTerms.afterServingBps) : baseServingWorkBps;
  const customizedEvidence = Math.ceil(Math.ceil(65 + Math.sqrt(costB) * (spec.mode === 'foundation' ? 35 : 15)) * (effects?.evidenceBps ?? 10000) / 10000) * U;
  const systemEvidence = systemEffects ? Math.ceil(customizedEvidence / U * systemEffects.evidenceBps / 10000) * U : customizedEvidence;
  const requiredEvidence = era ? mulDiv(systemEvidence / U, era.evidenceBps, 10000, 'ceil') * U : systemEvidence;
  const frontierRating = Math.round(100 * Math.log2(1 + sizeB) + 100 * Math.log2(1 + computeRatio) + 20 * researchLevel);
  const customizedFee = mulDiv(Math.round((spec.mode === 'foundation' ? 50000 + costB * 15000 : 15000 + costB * 2000) * (1 + sparse * 0.2)), effects?.setupFeeBps ?? 10000, 10000, 'nearest');
  const stageFee = stagedFee(systemEffects ? mulDiv(customizedFee, systemEffects.setupFeeBps, 10000, 'nearest') : customizedFee, spec.curriculum.stages.length);
  const fullFeeCents = transfer ? mulDiv(stageFee, transfer.feeBps, 10000, 'nearest') : stageFee;
  // A branch from a saved checkpoint pays the share of the source run that is left, at least 20%.
  runReceipt.branch = spec.run.branch && spec.mode === 'adaptation' ? branchReceipt(state, baseModelId, fullFeeCents) : null;
  const feeCents = runReceipt.branch ? branchFee(fullFeeCents, runReceipt.branch.feeShareBps) : fullFeeCents;
  const preparationStaff = spec.mode === 'foundation' ? Math.ceil(0.5 + costB / 8) * U : 0;
  const studio: StudioReceipt = { version: 1, effects: studioEffects, effectiveBudgetCUw, compression, charter, charterTerms, characterForecast: null, characterRangeBps: null,
    experimental, transfer, overTraining, retrievalNative,
    stages: buildStageReceipts(spec.curriculum.stages, workCUw, finishing.stages, spec.system?.kind === 'adaptive' && spec.system.verifier === 'independent'),
    run: runReceipt, parentLossBps: parentLossBps(spec.curriculum.stages), architecture: architectureReceipt };
  const residentMU = studioModelResidentMU(uncompressedResidentMU, studio, workCUw);
  const notes = [
    'Size, active parameters, compute and the relative data weights calculate the targets. Prepared evidence and data quality determine how much of that potential is earned.',
    'Training uses the entire chosen compute budget. Larger budgets have diminishing returns; a higher score is never awarded before the work finishes.',
    `Architecture research level ${researchLevel} contributes ${researchBonus / 100} points of capacity and ${(100 * (1 - researchEfficiency)).toFixed(1)}% engineering efficiency. This level is frozen for the run.`,
    'The capacity index can exceed 100. Skill scores are percentages on a fixed benchmark; the index describes engineering scale, not a test result.',
  ];
  if (researchFocus) notes.push(`Your paid research focus history sets these gains and a ${reliabilityTargetBps / 100}% training reliability target. It is frozen at admission; later discoveries do not change this design.`);
  if (effects) notes.push(`Your saved model profile changes skill ceilings, evidence and resource costs. The entire ${spec.computeBudgetCUw / U} CUw budget is still paid; training intensity changes what that work can achieve. Attention, context and precision are fixed when the foundation is built.`);
  if (spec.customization && spec.customization.behavior !== 'balanced') notes.push('Behavior changes need at least 100 reviewed cases. Checkpoints earn a fraction of the change; repeating or renaming a plan does not compound it. Existing policy refusal limits are preserved.');
  if (spec.curriculum.stages.length > 1) notes.push(`${spec.curriculum.stages.map(stage => `${stageName(stage.kind, spec.mode)} ${stage.shareBps / 100}%`).join(', ')}. ${Math.round(effectiveBudgetCUw / U * 10) / 10} CUw counts toward skill growth out of ${spec.computeBudgetCUw / U} CUw budgeted; finishing stages earn their changes as they complete. Each extra stage adds 5% to the setup fee.`);
  if (spec.character.cautionBps !== 0) notes.push(`Caution ${spec.character.cautionBps > 0 ? '+' : '−'}${Math.abs(spec.character.cautionBps) / 100}%: ${spec.character.cautionBps > 0 ? 'fewer confident errors, more unnecessary refusals' : 'fewer unnecessary refusals, more confident errors'}. Needs 100 reviewed cases${spec.curriculum.stages.some(stage => stage.kind === 'align') ? '; it is earned in the Align stage' : ''}.`);
  const redTeam = spec.curriculum.stages.find(stage => stage.kind === 'red-team'), replay = spec.curriculum.stages.find(stage => stage.kind === 'replay');
  if (redTeam) notes.push(`Red-team ${redTeam.shareBps / 100}%: unsafe answers ×${(studio.stages.find(stage => stage.kind === 'red-team')!.behaviorBps.unsafeComplianceBps / 10000).toFixed(2)}, unnecessary refusals ×${(studio.stages.find(stage => stage.kind === 'red-team')!.behaviorBps.falseRefusalBps / 10000).toFixed(2)}, earned as the stage runs. Needs ${RED_TEAM_RULES.requiredPolicyPairs} policy contrast pairs; the model then needs its own passing policy report before customers use it.`);
  if (replay) notes.push(`Replay ${replay.shareBps / 100}% at ${replay.strengthBps / 100}% strength: a skill the new focus would lower loses ${(studio.parentLossBps / 100).toFixed(1)}% of the gap instead of 25%, and the stage's compute counts ${(studio.stages.find(stage => stage.kind === 'replay')!.learnWeightBps / 100).toFixed(0)}% toward learning.`);
  if (spec.curriculum.schedule !== 'even') notes.push(schedule.description);
  if (experimental.some(use => !use.proven)) notes.push('Prototype effects are uncertain. Prove this technology in a trial before customers use the model.');
  if (overTraining) notes.push(`Extra training gives a ${overTraining.jumpChanceBps / 100}% chance of adding ${overTraining.jumpBps / 100} points to the ${overTraining.skill} target and ceiling at completion.`);
  if (transfer && source) notes.push(`${source.name} supplies part of the starting skills. Conversion takes ${(transfer.workBps - 10000) / 100}% more training work and raises the setup fee by ${(transfer.feeBps - 10000) / 100}%.`);
  if (charter) notes.push(`Charter strength ${(charter.strengthBps / 100).toFixed(1)}%. ${align ? 'Align earns the charter from your reviewed behavior cases.' : 'Continued training carries over part of the starting model’s charter.'}`);
  const compress = studio.stages.find(stage => stage.kind === 'compress');
  if (compress && compression) notes.push(compression.endServingBps < compression.startServingBps || compression.endMemoryBps < compression.startMemoryBps
    ? `Distil and compress ${compress.shareBps / 100}%: serving work ${distilledChange(compression.startServingBps, compression.endServingBps)} and resident memory ${distilledChange(compression.startMemoryBps, compression.endMemoryBps)} of the undistilled design; skill limits ${((10000 - distilledCeiling) / 100).toFixed(1)}% lower while the line stays distilled. Training needs the starting model's workspace.`
    : `Distil and compress ${compress.shareBps / 100}%: this line is already distilled as far as it goes (serving work ${compression.endServingBps / 100}%, memory ${compression.endMemoryBps / 100}% of the undistilled design), so this stage saves nothing more.`);
  else if (compression && compression.endServingBps < 10000) notes.push(`Distilled line: serving work ${compression.endServingBps / 100}% and memory ${compression.endMemoryBps / 100}% of the undistilled design; skill limits ${((10000 - distilledCeiling) / 100).toFixed(1)}% lower. Another Distil and compress stage saves more.`);
  const reinforce = studio.stages.find(stage => stage.kind === 'reinforce');
  if (reinforce) notes.push(reinforce.behaviorBps.confidentErrorBps === 10000 ? 'Red-team or the independent checker prevents the Reinforce increase in confident errors.'
    : `Reinforce ${reinforce.shareBps / 100}%: confident errors rise by ${(reinforce.behaviorBps.confidentErrorBps - 10000) / 100}% as the stage completes.`);
  if (spec.run.profile !== 'balanced') notes.push(`${runProfile(spec.run.profile).name} profile: ${(runReceipt.profileWorkBps - 10000) / 100}% more work${runReceipt.targetBonusBps ? `, +${runReceipt.targetBonusBps / 100} target points on each trained skill up to its ceiling` : ''}; each skill lands within ±${runProfile(spec.run.profile).varianceBps / 100} points, fixed for this plan. The extra work does not count toward compute fit.`);
  if (spec.run.workspace !== 'standard') notes.push(`${runWorkspace(spec.run.workspace).name}: training memory ×${(runReceipt.workspaceMemoryBps / 10000).toFixed(2)}, work ×${(runReceipt.workspaceWorkBps / 10000).toFixed(2)}. Scores do not change.`);
  if (spec.run.priority === 'rush') notes.push('Rush: this run goes ahead of evaluations, data preparation and other runs. Customers and deployments are still served first. One rushed run at a time.');
  if (runReceipt.branch) notes.push(`Branch from a ${100 - runReceipt.branch.remainingShareBps / 100}% checkpoint: the setup fee is ${runReceipt.branch.feeShareBps / 100}% of the full fee for this design.`);
  const backbone = backboneDefinition(spec.architecture.backbone);
  if (backbone && spec.architecture.backbone !== 'transformer') notes.push(`${backbone.name}${spec.architecture.backbone === 'hybrid' ? ` with ${spec.architecture.attentionShareBps / 100}% attention` : ''}: ${backbone.summary} Response time ×${(architectureReceipt.responseTimeBps / 10000).toFixed(2)}, confident errors ×${(architectureReceipt.confidentErrorBps / 10000).toFixed(2)}.${architectureReceipt.weeklyTrainingCapCUw ? ` A run trains at most ${architectureReceipt.weeklyTrainingCapCUw / U} CUw a week.` : ''} The backbone is fixed for every later version.`);
  if (sparse) notes.push('Sparsity lowers active compute at a small capability cost and extra memory overhead. Compatible fast fabric is still required.');
  if (system?.spec.kind === 'experts') notes.push(`${system.spec.activeExperts} of ${system.spec.experts} experts run per request, alongside the shared core. All expert weights stay resident; routing quality and load balancing affect useful specialist handoffs. Sparse-compatible fast fabric and at least 16 CU are required for training.`);
  if (system?.spec.kind === 'stateful') notes.push(`${system.spec.stateSlots} state slots cost ${(system.effects.sessionMemoryMU / U).toFixed(3)} extra MU per account. Retention tests follow 128 facts across a long interaction; trained document and long-context skills determine which facts survive.`);
  if (system?.spec.kind === 'adaptive') notes.push(`Up to ${system.spec.maxPasses} answer passes use ${system.spec.verifier === 'independent' ? 'a separately trained checker' : 'self-checking'}. ${system.spec.stopping === 'confidence' ? 'Confidence stopping lowers average work and latency with a completion tradeoff.' : 'The full reasoning budget is spent on every standard request.'} Verified completion depends on earned reasoning, tool and coding skills.`);
  if (!packetIds.length) notes.push('Select prepared datasets. A data-mix weight cannot create examples that are missing from your corpus.');
  const customizationEffects: Partial<ReturnType<typeof getStudioCustomizationEffects>> = getStudioCustomizationEffects(spec);
  delete customizationEffects.latencyBps;
  const reason = shape ?? modelDesignRejection(state, companyId, baseModelId, spec, atWeek, content);
  const forecast: ModelDesignForecast = { targets, advancedTargets, ceilings, advancedCeilings, residentMU, requiredMemory, workCUw, studio, ...(era ? { era } : {}),
    feeCents, preparationStaff, servingWorkBps, researchLevel, frontierRating, requiredEvidence, reliabilityTargetBps, ...(researchFocus ? { researchFocus } : {}),
    ...(effects && spec.customization ? { customization: { version: 1 as const, choices: structuredClone(spec.customization), researchIds: getCustomizationResearchIds(spec.customization), effects: customizationEffects as ModelCustomizationReceipt['effects'], hardwareServingWorkBps } } : {}), ...(system ? { system } : {}), notes,
    ...(reason ? { reason } : {}) };
  if (system) forecast.systemMetrics = getAISystemMetrics(getAISystemForecastModel(spec, forecast));
  return forecast;
}

/** Read-only projection for comparisons. Pass earned preview scores to include evidence limits. */
export function getAISystemForecastModel(spec: ModelDesignSpec, forecast: ModelDesignForecast,
  earned?: { capabilityBps: CapabilityScores; advancedCapabilities?: AdvancedScores; reliabilityBps: number }): ModelVersion {
  return stampModelIdentity({ id: 'model-design-forecast', companyId: 'forecast', name: spec.name, family: spec.family,
    architecture: spec.sparsityBps > 0 || spec.system?.kind === 'experts' ? 'sparse' : 'dense', status: 'checkpoint', source: 'Read-only design forecast',
    capabilityBps: structuredClone(earned?.capabilityBps ?? forecast.targets), advancedCapabilities: structuredClone(earned?.advancedCapabilities ?? forecast.advancedTargets),
    reliabilityBps: earned?.reliabilityBps ?? forecast.reliabilityTargetBps, residentMU: forecast.residentMU,
    modelDesign: { spec: structuredClone(spec), researchLevel: forecast.researchLevel, frontierRating: forecast.frontierRating, studio: structuredClone(forecast.studio),
      servingWorkBps: forecast.servingWorkBps, requiredEvidence: forecast.requiredEvidence, ceilings: structuredClone(forecast.ceilings), advancedCeilings: structuredClone(forecast.advancedCeilings),
      ...(forecast.era ? { era: structuredClone(forecast.era) } : {}),
      ...(forecast.researchFocus ? { researchFocus: structuredClone(forecast.researchFocus) } : {}),
      ...(forecast.customization ? { customization: structuredClone(forecast.customization) } : {}),
      ...(forecast.system ? { system: structuredClone(forecast.system) } : {}) } });
}

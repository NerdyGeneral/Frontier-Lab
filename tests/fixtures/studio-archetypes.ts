import { CONTENT } from '../../src/content/catalog';
import { RESOURCE_SCALE as U, type GameState, type TrainingRun } from '../../src/contracts/types';
import type { ModelDesignSpec } from '../../src/contracts/model-design';
import type { StudioStageSpec } from '../../src/contracts/training-studio';
import { STUDIO_TEMPLATES } from '../../src/content/training-studio-templates';
import { DEFAULT_STUDIO_ARCHITECTURE } from '../../src/content/training-studio-architecture';
import { DEFAULT_STUDIO_RUN } from '../../src/content/training-studio-curriculum';
import { createInitialState } from '../../src/core/engine';
import { getAISystemForecastModel, getModelDesignForecast } from '../../src/modules/model-design';
import { buildTrainingPlan, expectedTrainingOutcome } from '../../src/modules/lab-planner';
import { getAISystemMetrics } from '../../src/modules/ai-systems';

/* The archetype builds of docs/MODEL_AND_AI_DESIGN.md section 15 as far as stages 1 to 3 build them,
 * and the real engine's numbers for them under the table's assumptions (section 15.3): architecture
 * research level 2, full evidence for every weighted skill at 90% quality, 200 reviewed behaviour
 * cases at 90%. Builds that need a later stage (charter, reinforce, compress, schedules,
 * neuro-symbolic) are built without it; section 17.3 lists what that changes. */

const run = (checkpoints: ModelDesignSpec['run']['checkpoints']): ModelDesignSpec['run'] => ({ ...DEFAULT_STUDIO_RUN, checkpoints });
const stage = (kind: StudioStageSpec['kind'], shareBps: number, focus: StudioStageSpec['focus'] = null, strengthBps = 0): StudioStageSpec => ({ kind, shareBps, focus, strengthBps, teacherModelId: null });
const template = (id: string): ModelDesignSpec => {
  const design = structuredClone(STUDIO_TEMPLATES.find(item => item.id === id)!.design);
  return { ...design, name: id, mode: 'foundation', character: { ...design.character, version: 1, charter: null } };
};

export type ArchetypeId = 'starter' | 'support' | 'enterprise' | 'coder' | 'analyst' | 'edge' | 'frontier' | 'volume-chat' | 'hybrid-experts' | 'guardian';
export const ARCHETYPES: Readonly<Record<ArchetypeId, ModelDesignSpec>> = {
  starter: template('starter'), support: template('support'), enterprise: template('enterprise'), coder: template('coder'), analyst: template('analyst'),
  edge: template('edge'), 'volume-chat': template('volume-chat'), guardian: template('guardian'),
  frontier: { name: 'frontier', mode: 'foundation', family: 'frontier', parameterMillions: 100000, sparsityBps: 0, computeBudgetCUw: 8000 * U,
    dataMix: { conversation: 20, documents: 20, coding: 15, tools: 15, reasoning: 15, longContext: 10, multimodal: 5 },
    customization: { version: 1, attention: 'grouped-query', contextWindow: 'ultra', precision: 'full', objective: 'generalist', behavior: 'balanced' },
    architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, layers: 48, heads: 64, contextK: 256 },
    curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 8000), stage('align', 2000)] }, character: { version: 1, cautionBps: 0, charter: null }, run: run('stage-ends') },
  'hybrid-experts': { name: 'hybrid-experts', mode: 'foundation', family: 'large', parameterMillions: 48000, sparsityBps: 0, computeBudgetCUw: 2000 * U,
    dataMix: { conversation: 15, documents: 15, coding: 30, tools: 25, reasoning: 15, longContext: 0, multimodal: 0 },
    customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'int8', objective: 'agentic', behavior: 'balanced' },
    system: { version: 1, kind: 'experts', experts: 8, activeExperts: 2, routing: 'learned', specialization: 'coding' },
    architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'hybrid', attentionShareBps: 2500, layers: 48, heads: 32, contextK: 128 },
    curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 8000), stage('specialise', 2000, 'coding', 5000)] }, character: { version: 1, cautionBps: 0, charter: null }, run: run('stage-ends') },
};

/** Section 15.3, columns that stages 1 to 3 decide: skills C D K T R L M (points), reliability (%),
 * confident errors and refusals (%), fee ($), serving CUw per 1,000 requests, resident MU, session MU,
 * response time (x). `null` marks a column a later stage changes for that build. */
export interface ArchetypeRow { charter: boolean; skills: (number | null)[]; reliability: number | null; confidentErrors: number | null; refusals: number | null; fee: number | null; serve: number | null; resident: number; session: number; latency: number }
export const DESIGN_TABLE: Readonly<Partial<Record<ArchetypeId, ArchetypeRow>>> = {
  starter: { charter: false, skills: [37, 37, 34, 34, 0, 0, 0], reliability: 89.8, confidentErrors: 10.0, refusals: 7.0, fee: 1100, serve: 0.194, resident: 2.00, session: 0.020, latency: 1.00 },
  'hybrid-experts': { charter: false, skills: [57, 63, 81, 67, 63, 0, 0], reliability: 88.2, confidentErrors: 10.0, refusals: 7.0, fee: 20318.57, serve: 0.326, resident: 15.89, session: 0.024, latency: 1.05 },
  // A charter (stage 5) changes skills, fee and behaviour, and reinforce (stage 4) the coder's; the backbone columns are stage 3's.
  support: { charter: true, skills: [null, null, null, null, null, null, null], reliability: null, confidentErrors: null, refusals: null, fee: null, serve: 0.052, resident: 0.47, session: 0.020, latency: 0.72 },
  enterprise: { charter: true, skills: [null, null, null, null, null, null, null], reliability: null, confidentErrors: null, refusals: null, fee: null, serve: 0.360, resident: 7.96, session: 0.020, latency: 0.95 },
  analyst: { charter: true, skills: [null, null, null, null, null, null, null], reliability: null, confidentErrors: null, refusals: null, fee: null, serve: 0.379, resident: 3.47, session: 0.154, latency: 0.75 },
  coder: { charter: false, skills: [null, null, null, null, null, null, null], reliability: null, confidentErrors: null, refusals: null, fee: null, serve: 0.641, resident: 12.60, session: 0.020, latency: 1.06 },
  frontier: { charter: true, skills: [null, null, null, null, null, null, null], reliability: null, confidentErrors: null, refusals: null, fee: null, serve: 1.166, resident: 58.75, session: 0.020, latency: 1.06 },
  guardian: { charter: true, skills: [null, null, null, null, null, null, null], reliability: null, confidentErrors: null, refusals: null, fee: null, serve: 0.408, resident: 4.00, session: 0.020, latency: 1.02 },
};

export interface ArchetypeNumbers { skills: number[]; reliabilityBps: number; confidentErrorBps: number; falseRefusalBps: number; feeCents: number; serveCUwPer1000: number; residentMU: number; sessionMU: number; latencyBps: number }
const DOMAINS = ['conversation', 'documents', 'coding', 'tools'] as const, ADVANCED = ['reasoning', 'longContext', 'multimodal'] as const;

/** A lab with architecture research level 2 (balanced): capacity +625 and 3.1% efficiency. */
export function researchLevelTwoState(): GameState {
  const state = createInitialState(), companyId = state.playerCompanyId;
  state.slices.research.modelResearch = Object.fromEntries([1, 2].map(level => ['model-research-' + level,
    { id: 'model-research-' + level, companyId, level, focus: 'balanced', status: 'complete', availableWeek: 0, requiredWork: U, completedWork: U, requiredStaff: U, completedStaff: U, startedWeek: 0 }])) as unknown as GameState['slices']['research']['modelResearch'];
  return state;
}
/** The engine's planner and outcome for a design, with full evidence at 90% quality. */
export function archetypeNumbers(state: GameState, spec: ModelDesignSpec): ArchetypeNumbers {
  const companyId = state.playerCompanyId, options = { baseModelId: CONTENT.seedModel.id, packetId: 'archetype-evidence', packetIds: ['archetype-evidence'], recipeId: 'custom-model-foundation', modelDesign: spec };
  const planned = buildTrainingPlan(state, companyId, options, CONTENT, true), plan = planned.plan;
  for (const domain of DOMAINS) { plan.corpus.relevantUnits[domain] = 2 * plan.requiredEvidence; plan.corpus.qualityBps[domain] = 9000; }
  for (const domain of ADVANCED) { plan.advanced!.corpus.relevantUnits[domain] = 2 * plan.advanced!.requiredEvidence; plan.advanced!.corpus.qualityBps[domain] = 9000; }
  plan.corpus.behaviorUnits = 200; plan.corpus.behaviorQualityBps = 9000;
  const trainingRun: TrainingRun = { id: 'archetype', companyId, baseModelId: CONTENT.seedModel.id, packetId: 'archetype-evidence', outputModelId: 'archetype-model', recipeId: planned.recipe.id, startedWeek: state.week,
    requiredWork: planned.requiredWork, completedWork: 0, physicalWork: 0, requiredMemory: planned.requiredMemory, status: 'running', checkpointWork: 0, checkpointModelId: null,
    anchorScores: planned.anchorScores, anchorReliabilityBps: planned.anchorReliabilityBps, evidence: planned.evidence, lastProgress: 0, lastBottleneck: '', plan };
  const outcome = expectedTrainingOutcome(trainingRun, planned.requiredWork, CONTENT);
  const forecast = getModelDesignForecast(state, companyId, CONTENT.seedModel.id, [], spec), metrics = getAISystemMetrics(getAISystemForecastModel(spec, forecast));
  return { skills: [...DOMAINS.map(domain => outcome.capabilityBps[domain]), ...ADVANCED.map(domain => outcome.advancedCapabilities?.[domain] ?? 0)],
    reliabilityBps: outcome.reliabilityBps, confidentErrorBps: outcome.behavior!.confidentErrorBps, falseRefusalBps: outcome.behavior!.falseRefusalBps,
    feeCents: forecast.feeCents, serveCUwPer1000: metrics.servingCUwPer1000, residentMU: forecast.residentMU / U, sessionMU: metrics.sessionMemoryMU / U, latencyBps: metrics.latencyBps };
}

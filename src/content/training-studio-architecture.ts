import type { ModelCustomization, ModelCustomizationEffects } from '../contracts/model-customization';
import type { StudioArchitectureReceipt, StudioArchitectureSpec, StudioBackbone } from '../contracts/training-studio';
import { MODEL_CUSTOMIZATION_OPTIONS } from './model-customization';

/* Layer 1 of the training studio, Architecture: network shape (layers and heads) and the
 * stepped context window (docs/MODEL_AND_AI_DESIGN.md sections 4.3 and 4.4). Every row is a
 * partial effects entry composed like the customization rows: multiplicative bps per key,
 * rounded to nearest, reliability deltas added. The neutral rows (24 layers, 16 heads, 32K)
 * are empty, so a design that keeps them has exactly the numbers it had before the studio.
 * Authored simulation tradeoffs, not claims about real model engineering. */

export type StudioEffectRow = Partial<Omit<ModelCustomizationEffects, 'skillBps'>> & { skillBps?: Partial<ModelCustomizationEffects['skillBps']>; latencyBps?: number };

export interface ShapeStep { value: number; researchId: string | null; effects: StudioEffectRow }
/** Layers: with d = log2(layers / 24), compute 10000 + 900d, serving 10000 + 300d, response time
 * 10000 + 600d, reasoning 10000 + 500d, coding 10000 + 300d, conversation 10000 - 100d. Rounded once, here. */
export const LAYER_STEPS: readonly ShapeStep[] = [
  { value: 12, researchId: null, effects: { computeIntensityBps: 9100, hardwareServingBps: 9700, latencyBps: 9400, skillBps: { reasoning: 9500, coding: 9700, conversation: 10100 } } },
  { value: 16, researchId: null, effects: { computeIntensityBps: 9474, hardwareServingBps: 9825, latencyBps: 9649, skillBps: { reasoning: 9708, coding: 9825, conversation: 10058 } } },
  { value: 24, researchId: null, effects: {} },
  { value: 32, researchId: null, effects: { computeIntensityBps: 10374, hardwareServingBps: 10125, latencyBps: 10249, skillBps: { reasoning: 10208, coding: 10125, conversation: 9958 } } },
  { value: 48, researchId: null, effects: { computeIntensityBps: 10900, hardwareServingBps: 10300, latencyBps: 10600, skillBps: { reasoning: 10500, coding: 10300, conversation: 9900 } } },
  { value: 64, researchId: 'T6', effects: { computeIntensityBps: 11274, hardwareServingBps: 10425, latencyBps: 10849, skillBps: { reasoning: 10708, coding: 10425, conversation: 9858 } } },
  { value: 96, researchId: 'T6', effects: { computeIntensityBps: 11800, hardwareServingBps: 10600, latencyBps: 11200, skillBps: { reasoning: 11000, coding: 10600, conversation: 9800 } } },
  { value: 128, researchId: 'T6', effects: { computeIntensityBps: 12174, hardwareServingBps: 10725, latencyBps: 11449, skillBps: { reasoning: 11208, coding: 10725, conversation: 9758 } } },
  { value: 192, researchId: 'T6', effects: { computeIntensityBps: 12700, hardwareServingBps: 10900, latencyBps: 11800, skillBps: { reasoning: 11500, coding: 10900, conversation: 9700 } } },
];
/** Heads: with h = log2(heads / 16), compute 10000 + 400h, training workspace 10000 + 500h, serving
 * 10000 + 200h, long context 10000 + 500h, documents 10000 + 300h, conversation 10000 + 100h. */
export const HEAD_STEPS: readonly ShapeStep[] = [
  { value: 8, researchId: null, effects: { computeIntensityBps: 9600, workspaceMemoryBps: 9500, hardwareServingBps: 9800, skillBps: { longContext: 9500, documents: 9700, conversation: 9900 } } },
  { value: 12, researchId: null, effects: { computeIntensityBps: 9834, workspaceMemoryBps: 9792, hardwareServingBps: 9917, skillBps: { longContext: 9792, documents: 9875, conversation: 9958 } } },
  { value: 16, researchId: null, effects: {} },
  { value: 24, researchId: null, effects: { computeIntensityBps: 10234, workspaceMemoryBps: 10292, hardwareServingBps: 10117, skillBps: { longContext: 10292, documents: 10175, conversation: 10058 } } },
  { value: 32, researchId: null, effects: { computeIntensityBps: 10400, workspaceMemoryBps: 10500, hardwareServingBps: 10200, skillBps: { longContext: 10500, documents: 10300, conversation: 10100 } } },
  { value: 64, researchId: 'T6', effects: { computeIntensityBps: 10800, workspaceMemoryBps: 11000, hardwareServingBps: 10400, skillBps: { longContext: 11000, documents: 10600, conversation: 10200 } } },
  { value: 128, researchId: 'T6', effects: { computeIntensityBps: 11200, workspaceMemoryBps: 11500, hardwareServingBps: 10600, skillBps: { longContext: 11500, documents: 10900, conversation: 10300 } } },
];

export type ContextTier = ModelCustomization['contextWindow'];
export interface ContextStep { tokensK: number; name: string; tier: ContextTier; effects: StudioEffectRow; researchId?: string }
const tierRow = (tier: ContextTier): StudioEffectRow => MODEL_CUSTOMIZATION_OPTIONS.contextWindow.find(option => option.value === tier)!.effects;
/** The stepped context window. 32K, 128K and 512K are the standard, extended and ultra rows of
 * src/content/model-customization.ts, read from there so they can never drift; 64K and 256K are
 * midpoints and 8K and 16K extrapolate down. A step's tier names the research it needs (extended:
 * M4, ultra: M5) and is saved as `customization.contextWindow`. 1M (stage 3) is release 1.2's
 * episodic row pulled forward. Era 3 adds the 2M world-state row. Each has its own research. */
export const CONTEXT_STEPS: readonly ContextStep[] = [
  { tokensK: 8, name: '8K', tier: 'standard', effects: { skillBps: { longContext: 7800, documents: 9700 }, evidenceBps: 9200, computeIntensityBps: 9100, workspaceMemoryBps: 8600, hardwareServingBps: 8700 } },
  { tokensK: 16, name: '16K', tier: 'standard', effects: { skillBps: { longContext: 9000, documents: 9900 }, evidenceBps: 9500, computeIntensityBps: 9500, workspaceMemoryBps: 9200, hardwareServingBps: 9300 } },
  { tokensK: 32, name: '32K', tier: 'standard', effects: tierRow('standard') },
  { tokensK: 64, name: '64K', tier: 'extended', effects: { skillBps: { longContext: 10500, documents: 10150, coding: 9950 }, evidenceBps: 10750, computeIntensityBps: 10750, residentMemoryBps: 10500, workspaceMemoryBps: 10750, hardwareServingBps: 10500, setupFeeBps: 10500 } },
  { tokensK: 128, name: '128K', tier: 'extended', effects: tierRow('extended') },
  { tokensK: 256, name: '256K', tier: 'ultra', effects: { skillBps: { longContext: 11400, documents: 10400, conversation: 9850, coding: 9800, tools: 9900 }, evidenceBps: 12500, computeIntensityBps: 12750, residentMemoryBps: 11750, workspaceMemoryBps: 12750, hardwareServingBps: 12000, setupFeeBps: 11750 } },
  { tokensK: 512, name: '512K', tier: 'ultra', effects: tierRow('ultra') },
  { tokensK: 1024, name: '1M', tier: 'ultra', researchId: 'T15', effects: { skillBps: { longContext: 12500, documents: 10700, conversation: 9600, coding: 9600, tools: 9700 }, evidenceBps: 15000, computeIntensityBps: 16500, residentMemoryBps: 14000, workspaceMemoryBps: 16500, hardwareServingBps: 15000, setupFeeBps: 14000 } },
  { tokensK: 2048, name: '2M', tier: 'ultra', researchId: 'memory3', effects: { skillBps: { longContext: 13200, documents: 10900, reasoning: 10300, conversation: 9500, coding: 9500, tools: 9600 }, evidenceBps: 17000, computeIntensityBps: 19000, residentMemoryBps: 15500, workspaceMemoryBps: 19000, hardwareServingBps: 17000, setupFeeBps: 15500 } },
];
/** Context-step keys that grow with attention. A backbone without attention pays half of their
 * change; a hybrid pays (10000 + attention share) / 20000 of it. */
export const CONTEXT_COST_KEYS = ['computeIntensityBps', 'workspaceMemoryBps', 'residentMemoryBps', 'hardwareServingBps'] as const;
/** The window each tier had before the studio: the value older saves are filled with. */
export const LEGACY_CONTEXT_K: Readonly<Record<ContextTier, number>> = { standard: 32, extended: 128, ultra: 512 };

/** Coding pays the full attention compute cost. State-space's savings still apply to other skills. */
export const STATE_SPACE_CODING_FIT = { backbone: 'state-space', reference: 'transformer', runVersion: 2 } as const;

/** The neutral architecture: every older design is this, with the context of its saved tier. */
export const DEFAULT_STUDIO_ARCHITECTURE: StudioArchitectureSpec = { version: 1, backbone: 'transformer', attentionShareBps: 10000, layers: 24, heads: 16, contextK: 32,
  retrievalNative: false, transferFromModelId: null };

/* Backbones (docs/MODEL_AND_AI_DESIGN.md section 4.1). Each is cheap at something, bad at
 * something, and has one thing only it can do. The rows are the Standalone's families converted
 * one to one (state space: train .78, serve .72, memory .85; recurrent: .88, .64, .72). An entry
 * marked experimental is a prototype bet (stage 6): it is listed and explained but cannot be built
 * until its trial machinery exists. */
export interface BackboneDefinition {
  id: StudioBackbone;
  name: string;
  /** What it does for the player, in one plain sentence. */
  summary: string;
  researchId: string | null;
  experimental: boolean;
  /** Applied after the customization rows and before layers and heads. */
  effects: StudioEffectRow;
  /** Multiplier on the lineage's confident errors. */
  confidentErrorBps: number;
  /** Share of a context step's cost change it pays: 20000 = all of it, 10000 = half. */
  contextCostScaleBps: number;
  /** Attention options (grouped-query, sliding-window, hybrid attention) and heads apply. */
  usesAttention: boolean;
  /** The expert network system (A1-A4) can sit on it. */
  allowsExperts: boolean;
  /** Most training work one run of this backbone can take in a week; null for no limit. */
  weeklyTrainingCapCUw: number | null;
  /** Multiplier on a stateful system's memory per account. */
  stateSessionMemoryBps: number;
  identity: { goodFor: string; costs: string; cannot: string; onlyIt: string; suits: string };
}
export const BACKBONES: readonly BackboneDefinition[] = [
  { id: 'transformer', name: 'Transformer', researchId: null, experimental: false,
    summary: 'Looks back at every word it has read: strong exact recall and every attention option, at the full price for long windows.',
    effects: {}, confidentErrorBps: 10000, contextCostScaleBps: 20000, usesAttention: true, allowsExperts: true, weeklyTrainingCapCUw: null, stateSessionMemoryBps: 10000,
    identity: { goodFor: 'Any product. Exact recall, coding and every attention option.', costs: 'Full price for training, serving and long context windows.',
      cannot: 'Nothing is closed to it, but it is the most expensive to serve.', onlyIt: 'Needs no research and keeps every attention option and head count.', suits: 'Any product; coding and tool products.' } },
  { id: 'state-space', name: 'State-space', researchId: 'T2', experimental: false,
    summary: 'Keeps a running summary of what it has read instead of looking back at every word: cheaper to train and serve, long windows cost half, but it misremembers exact text.',
    effects: { computeIntensityBps: 7800, residentMemoryBps: 8500, workspaceMemoryBps: 9000, hardwareServingBps: 7200, latencyBps: 8500, setupFeeBps: 11000,
      skillBps: { longContext: 10500, documents: 8800, coding: 9200, tools: 9500, multimodal: 6000 } },
    confidentErrorBps: 11500, contextCostScaleBps: 10000, usesAttention: false, allowsExperts: false, weeklyTrainingCapCUw: null, stateSessionMemoryBps: 7500,
    identity: { goodFor: 'Long context (+5%) and cheap work: 22% less training compute, 28% less serving, 15% faster answers.',
      costs: 'Documents −12%, coding −8%, tools −5%, images −40%; 15% more confident errors; setup fee +10%. Coding uses the full training compute rate.',
      cannot: 'Use attention options, change attention heads or carry an expert network.', onlyIt: 'A 1M-token window at half the usual cost.',
      suits: 'Long-context analysis, continuity casework, high-volume chat.' } },
  { id: 'recurrent', name: 'Recurrent', researchId: 'T3', experimental: false,
    summary: 'Reads one step at a time and carries a small memory forward: the smallest and cheapest model to run, weaker at code, documents and reasoning, and its training cannot spread across many GPUs.',
    effects: { computeIntensityBps: 8800, residentMemoryBps: 7200, workspaceMemoryBps: 7500, hardwareServingBps: 6400, latencyBps: 7500, setupFeeBps: 10500,
      skillBps: { conversation: 9600, documents: 9000, coding: 9000, tools: 9300, reasoning: 9000, longContext: 10300, multimodal: 6000 } },
    confidentErrorBps: 11000, contextCostScaleBps: 10000, usesAttention: false, allowsExperts: false, weeklyTrainingCapCUw: 16_000_000_000, stateSessionMemoryBps: 5000,
    identity: { goodFor: 'The cheapest serving (−36%), the least memory (−28%) and the fastest answers (25% faster); memory per account is halved.',
      costs: 'Reasoning, coding and documents −10%, conversation −4%, images −40%; 10% more confident errors.',
      cannot: 'Train faster than 16 CUw a week per run, use attention options or carry an expert network.', onlyIt: 'The smallest footprint for its size: fits small local machines and customer-hosted licences.',
      suits: 'Support chat, edge and on-device models, customer-hosted licences.' } },
  { id: 'hybrid', name: 'Hybrid', researchId: 'T4', experimental: false,
    summary: 'Mixes transformer layers with state-space layers. You choose how much attention to keep: more keeps exact recall, less is cheaper.',
    effects: {}, confidentErrorBps: 10000, contextCostScaleBps: 20000, usesAttention: true, allowsExperts: true, weeklyTrainingCapCUw: null, stateSessionMemoryBps: 8500,
    identity: { goodFor: 'Most of the state-space savings while keeping exact recall: with 25% attention or more, documents and confident errors are as good as a transformer.',
      costs: 'Setup fee +15% for building two kinds of layer; the savings shrink as attention rises.',
      cannot: 'Match a transformer at coding, or state-space at long context and price.', onlyIt: 'A dial between recall and cost, and it can carry an expert network.',
      suits: 'Business documents, professional readers, cheap expert networks.' } },
  { id: 'neuro-symbolic', name: 'Neuro-symbolic', researchId: 'T5', experimental: true,
    summary: 'Pairs the network with rules that check its answers. Strong reasoning, fewer confident errors and more demanding training.',
    effects: { computeIntensityBps: 11000, residentMemoryBps: 9500, workspaceMemoryBps: 10500, hardwareServingBps: 9000, latencyBps: 11500,
      evidenceBps: 12500, setupFeeBps: 12000, skillBps: { reasoning: 10800, coding: 10400, multimodal: 10300, conversation: 9500 } },
    confidentErrorBps: 7000, contextCostScaleBps: 20000, usesAttention: true, allowsExperts: true, weeklyTrainingCapCUw: null, stateSessionMemoryBps: 10000,
    identity: { goodFor: 'Reasoning, code and checking answers.', costs: 'Training takes more evidence and compute, and the rule engine adds response time.',
      cannot: 'Needs tool-use examples. Prove the prototype before customers use it.', onlyIt: 'Its rule engine makes it easier to see why it answered.',
      suits: 'Verified analysis, coding agents and assurance buyers.' } },
];
/** Hybrid: every key is transformer + (state-space − transformer) × (10000 − attention share) / 10000.
 * The documents and confident-error penalties are gone at 25% attention and above, and scale down
 * to it from 0%. Heads count in proportion to the attention share. The setup fee carries a 15%
 * build premium on top. At 100% attention the row is a transformer's, at 0% a state-space's. */
export const HYBRID_RULES = { minAttentionShareBps: 1000, maxAttentionShareBps: 9000, stepBps: 500, defaultAttentionShareBps: 5000,
  recallRecoveredAtBps: 2500, setupFeePremiumBps: 11500, interpolatesTo: 'state-space' as StudioBackbone } as const;
/** Product features read from the model's stored window: Extended context needs 128K on a model
 * trained since the check, and a 1M window raises its long-context task bonus. */
export const CONTEXT_FEATURE_RULES = { extendedContextMinimumK: 128, bonusBps: 1000, millionK: 1024, millionBonusBps: 1500 } as const;
/** The backbone record of a model trained before stage 3: every value its numbers already used. */
export const LEGACY_ARCHITECTURE_RECEIPT: StudioArchitectureReceipt = { weeklyTrainingCapCUw: null, sessionMemoryBps: 10000, responseTimeBps: 10000, confidentErrorBps: 10000, contextK: null, contextFeatureBonusBps: 1000 };

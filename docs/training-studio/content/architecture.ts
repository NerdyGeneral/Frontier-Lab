/**
 * Layer 1, Architecture: backbones, network shape (layers and heads) and the stepped context window.
 * Destination: src/content/training-studio-architecture.ts.
 * MOVED (stage 1): LAYER_STEPS, HEAD_STEPS and the 8K-512K CONTEXT_STEPS now live in
 * src/content/training-studio-architecture.ts, which the game reads; that file wins wherever the two
 * differ. MOVED (stage 3): BACKBONES, HYBRID_RULES and the 1M step now live there too (section 17.3);
 * neuro-symbolic remains a proposal for stage 6.
 * Every row is a DesignEffects entry composed exactly like getCustomizationEffects
 * (src/modules/model-customization.ts:30-46): multiplicative bps per key with mulDiv 'nearest',
 * reliability deltas added. Neutral rows (transformer, 24 layers, 16 heads, 32K) leave today's
 * forecast unchanged, which is what lets old saves backfill with no change in any number.
 */
import type { Backbone, BehaviourEffects, CharacterDeltas, DesignEffects } from './types';

export interface BackboneDefinition {
  id: Backbone;
  name: string;
  researchId: string | null;
  /** Standalone engine.js `families` row this is converted from (train/serve/mem). */
  source: string;
  effects: DesignEffects;
  behaviour: BehaviourEffects;
  character: CharacterDeltas;
  /** Context-step cost keys (compute, workspace, resident memory, serving) move half as far. */
  contextCostHalved: boolean;
  /** Attention options (grouped-query, sliding-window, hybrid) and heads apply. */
  usesAttention: boolean;
  /** Expert network system allowed (src/content/ai-systems.ts A1-A4). */
  allowsExperts: boolean;
  /** Most useful training work one run of this backbone can take per week, in CUw x 1e9; null = no cap. */
  weeklyTrainingCapCUw: number | null;
  /** Multiplier on a stateful system's session memory per slot (ai-systems.ts:80). */
  stateSessionMemoryBps: number;
  /** Data weight that must be positive for admission. */
  requiresPositiveWeight: readonly ('tools' | 'longContext')[];
  identity: { cheapAt: string; badAt: string; onlyIt: string; suits: string };
}

const U = 1_000_000_000;

export const BACKBONES: readonly BackboneDefinition[] = [
  { id: 'transformer', name: 'Transformer', researchId: null, source: 'engine.js families[0] Transformer (train 1, serve 1, mem 1)',
    effects: {}, behaviour: {}, character: {}, contextCostHalved: false, usesAttention: true, allowsExperts: true,
    weeklyTrainingCapCUw: null, stateSessionMemoryBps: 10000, requiresPositiveWeight: [],
    identity: { cheapAt: 'Nothing in particular; every option applies.', badAt: 'Long context costs the full step price.',
      onlyIt: 'Every attention option and the full range of heads.', suits: 'Any product; the default.' } },
  { id: 'state-space', name: 'State-space', researchId: 'T2', source: 'engine.js families State space (train .78, serve .72, mem .85); 1.2 SPEC 4.3 state-space row',
    effects: { computeIntensityBps: 7800, residentMemoryBps: 8500, workspaceMemoryBps: 9000, hardwareServingBps: 7200, latencyBps: 8500,
      setupFeeBps: 11000, skillBps: { longContext: 10500, documents: 8800, coding: 9200, tools: 9500, multimodal: 6000 } },
    behaviour: { confidentErrorBps: 11500 }, character: { alignment: 200, robustness: 400, instruction: -100, opacity: 300 },
    contextCostHalved: true, usesAttention: false, allowsExperts: false, weeklyTrainingCapCUw: null, stateSessionMemoryBps: 7500,
    requiresPositiveWeight: [],
    identity: { cheapAt: 'Training (22% less compute for the same fit), serving (28% less) and long context (half the step cost).',
      badAt: 'Exact recall: documents -12%, coding -8%, tools -5%, images -40%, and 15% more confident errors (it misremembers what it read). No attention options.',
      onlyIt: 'A 1M-token window at half the usual cost.', suits: 'Long-context analyst, continuity casework, high-volume chat.' } },
  { id: 'recurrent', name: 'Recurrent', researchId: 'T3', source: 'engine.js families Recurrent (train .88, serve .64, mem .72)',
    effects: { computeIntensityBps: 8800, residentMemoryBps: 7200, workspaceMemoryBps: 7500, hardwareServingBps: 6400, latencyBps: 7500,
      setupFeeBps: 10500, skillBps: { conversation: 9600, documents: 9000, coding: 9000, tools: 9300, reasoning: 9000, longContext: 10300, multimodal: 6000 } },
    behaviour: { confidentErrorBps: 11000 }, character: { alignment: 100, robustness: 200, calibration: -100, instruction: 100, autonomy: 300, opacity: 500 },
    contextCostHalved: true, usesAttention: false, allowsExperts: false, weeklyTrainingCapCUw: 16 * U, stateSessionMemoryBps: 5000,
    requiresPositiveWeight: [],
    identity: { cheapAt: 'Serving (36% less), resident memory (28% less) and per-account state (half).',
      badAt: 'Reasoning, coding and documents -10%, conversation -4%, 10% more confident errors; training cannot use more than 16 CUw a week per run, so big runs take longer.',
      onlyIt: 'The smallest footprint for a given size: fits the Local workload (4 MU) at sizes no other backbone can.',
      suits: 'Edge and on-device models, customer-hosted licences, casual chat, local workload.' } },
  { id: 'hybrid', name: 'Hybrid (attention and state-space)', researchId: 'T4', source: 'new; interpolates transformer and state-space by attention share (HYBRID_RULES)',
    effects: {}, behaviour: {}, character: {}, contextCostHalved: false, usesAttention: true, allowsExperts: true,
    weeklyTrainingCapCUw: null, stateSessionMemoryBps: 8500, requiresPositiveWeight: [],
    identity: { cheapAt: 'Most of state-space savings while keeping attention for recall.',
      badAt: 'Fee: two kinds of layer to build (+15% setup fee); savings shrink as attention share rises.',
      onlyIt: 'A continuous dial between recall and cost; works with expert networks ("hybrid experts").',
      suits: 'Long documents with exact recall: business documents, professional consumers.' } },
  { id: 'neuro-symbolic', name: 'Neuro-symbolic', researchId: 'T5', source: 'engine.js families Neuro-symbolic (train 1.1, serve .9, mem .95); 1.2 SPEC 4.3 neuro-symbolic row',
    effects: { computeIntensityBps: 11000, residentMemoryBps: 9500, workspaceMemoryBps: 10500, hardwareServingBps: 9000, latencyBps: 11500,
      evidenceBps: 12500, setupFeeBps: 12000, skillBps: { reasoning: 10800, coding: 10400, multimodal: 10300, conversation: 9500 } },
    behaviour: { confidentErrorBps: 7000 }, character: { alignment: 600, robustness: 500, calibration: 600, instruction: 300, strategy: 500, opacity: -1500 },
    contextCostHalved: false, usesAttention: true, allowsExperts: true, weeklyTrainingCapCUw: null, stateSessionMemoryBps: 10000,
    requiresPositiveWeight: ['tools'],
    identity: { cheapAt: 'Serving per answer (10% less) and confident errors (30% fewer): its rule engine checks answers.',
      badAt: 'Training (+10% compute, +25% evidence, +20% fee), conversation (-5%), response time (+15%).',
      onlyIt: 'The lowest opacity: probes and audits read it most accurately; the best verified-analysis base.',
      suits: 'Verified analysis, coding agents, business documents, assurance buyers.' } },
];

/** Hybrid: every key is transformer + (state-space - transformer) x (10000 - attentionShareBps) / 10000.
 * The documents penalty vanishes at 25% attention or more; the fee carries a fixed 15% build premium. */
export const HYBRID_RULES = {
  minAttentionShareBps: 1000, maxAttentionShareBps: 9000, stepBps: 500, defaultAttentionShareBps: 2500,
  documentsRecoveredAtBps: 2500, setupFeePremiumBps: 11500,
  /** The state-space confident-error penalty also vanishes at 25% attention or more; below it, it scales with (10000 - share). */
  confidentErrorRecoveredAtBps: 2500,
  /** Character deltas interpolate the same way. Context cost halving scales: cost delta x (10000 + share) / 20000. */
} as const;

export interface ShapeStep { value: number; researchId: string | null; effects: DesignEffects }
/** Layers: d = log2(layers / 24); compute 10000 + 900d, serving 10000 + 300d, latency 10000 + 600d,
 * reasoning 10000 + 500d, coding 10000 + 300d, conversation 10000 - 100d (Standalone forecast: difficulty
 * x(1 + .09 log2(L/24)), potential +3.5% per doubling). Rounded once, here. */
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
/** Heads: h = log2(heads / 16); compute 10000 + 400h, workspace 10000 + 500h, serving 10000 + 200h,
 * long context 10000 + 500h, documents 10000 + 300h, conversation 10000 + 100h (Standalone difficulty +.04 log2(H/16)). */
export const HEAD_STEPS: readonly ShapeStep[] = [
  { value: 8, researchId: null, effects: { computeIntensityBps: 9600, workspaceMemoryBps: 9500, hardwareServingBps: 9800, skillBps: { longContext: 9500, documents: 9700, conversation: 9900 } } },
  { value: 12, researchId: null, effects: { computeIntensityBps: 9834, workspaceMemoryBps: 9792, hardwareServingBps: 9917, skillBps: { longContext: 9792, documents: 9875, conversation: 9958 } } },
  { value: 16, researchId: null, effects: {} },
  { value: 24, researchId: null, effects: { computeIntensityBps: 10234, workspaceMemoryBps: 10292, hardwareServingBps: 10117, skillBps: { longContext: 10292, documents: 10175, conversation: 10058 } } },
  { value: 32, researchId: null, effects: { computeIntensityBps: 10400, workspaceMemoryBps: 10500, hardwareServingBps: 10200, skillBps: { longContext: 10500, documents: 10300, conversation: 10100 } } },
  { value: 64, researchId: 'T6', effects: { computeIntensityBps: 10800, workspaceMemoryBps: 11000, hardwareServingBps: 10400, skillBps: { longContext: 11000, documents: 10600, conversation: 10200 } } },
  { value: 128, researchId: 'T6', effects: { computeIntensityBps: 11200, workspaceMemoryBps: 11500, hardwareServingBps: 10600, skillBps: { longContext: 11500, documents: 10900, conversation: 10300 } } },
];

export interface ContextStep { tokensK: number; name: string; researchId: string | null; legacy?: 'standard' | 'extended' | 'ultra'; source: string; effects: DesignEffects }
/** The stepped context window. 32K, 128K and 512K are today's standard, extended and ultra rows
 * (src/content/model-customization.ts:24-26) unchanged; the others are interpolated (64K, 256K) or
 * extrapolated (8K, 16K), and 1M is release 1.2's `episodic` row (1.2 SPEC 4.3). */
export const CONTEXT_STEPS: readonly ContextStep[] = [
  { tokensK: 8, name: '8K', researchId: null, source: 'new: below standard',
    effects: { skillBps: { longContext: 7800, documents: 9700 }, evidenceBps: 9200, computeIntensityBps: 9100, workspaceMemoryBps: 8600, hardwareServingBps: 8700 } },
  { tokensK: 16, name: '16K', researchId: null, source: 'new: below standard',
    effects: { skillBps: { longContext: 9000, documents: 9900 }, evidenceBps: 9500, computeIntensityBps: 9500, workspaceMemoryBps: 9200, hardwareServingBps: 9300 } },
  { tokensK: 32, name: '32K', researchId: null, legacy: 'standard', source: 'model-customization.ts:24 standard', effects: {} },
  { tokensK: 64, name: '64K', researchId: 'M4', source: 'new: midpoint of standard and extended',
    effects: { skillBps: { longContext: 10500, documents: 10150, coding: 9950 }, evidenceBps: 10750, computeIntensityBps: 10750, residentMemoryBps: 10500, workspaceMemoryBps: 10750, hardwareServingBps: 10500, setupFeeBps: 10500 } },
  { tokensK: 128, name: '128K', researchId: 'M4', legacy: 'extended', source: 'model-customization.ts:25 extended',
    effects: { skillBps: { longContext: 11000, documents: 10300, coding: 9900 }, evidenceBps: 11500, computeIntensityBps: 11500, residentMemoryBps: 11000, workspaceMemoryBps: 11500, hardwareServingBps: 11000, setupFeeBps: 11000 } },
  { tokensK: 256, name: '256K', researchId: 'M5', source: 'new: midpoint of extended and ultra',
    effects: { skillBps: { longContext: 11400, documents: 10400, conversation: 9850, coding: 9800, tools: 9900 }, evidenceBps: 12500, computeIntensityBps: 12750, residentMemoryBps: 11750, workspaceMemoryBps: 12750, hardwareServingBps: 12000, setupFeeBps: 11750 } },
  { tokensK: 512, name: '512K', researchId: 'M5', legacy: 'ultra', source: 'model-customization.ts:26 ultra',
    effects: { skillBps: { longContext: 11800, documents: 10500, conversation: 9700, coding: 9700, tools: 9800 }, evidenceBps: 13500, computeIntensityBps: 14000, residentMemoryBps: 12500, workspaceMemoryBps: 14000, hardwareServingBps: 13000, setupFeeBps: 12500 } },
  { tokensK: 1024, name: '1M', researchId: 'T15', source: '1.2 SPEC 4.3 episodic (memory2), pulled forward',
    effects: { skillBps: { longContext: 12500, documents: 10700, conversation: 9600, coding: 9600, tools: 9700 }, evidenceBps: 15000, computeIntensityBps: 16500, residentMemoryBps: 14000, workspaceMemoryBps: 16500, hardwareServingBps: 15000, setupFeeBps: 14000 } },
];
/** Keys halved for state-space and recurrent backbones: v' = 10000 + (v - 10000) / 2 (trunc toward 10000). */
export const CONTEXT_COST_KEYS = ['computeIntensityBps', 'workspaceMemoryBps', 'residentMemoryBps', 'hardwareServingBps'] as const;

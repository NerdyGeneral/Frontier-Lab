import type { ModelCustomization, ModelCustomizationEffects } from '../contracts/model-customization';
import type { StudioArchitectureSpec } from '../contracts/training-studio';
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
export interface ContextStep { tokensK: number; name: string; tier: ContextTier; effects: StudioEffectRow }
const tierRow = (tier: ContextTier): StudioEffectRow => MODEL_CUSTOMIZATION_OPTIONS.contextWindow.find(option => option.value === tier)!.effects;
/** The stepped context window. 32K, 128K and 512K are the standard, extended and ultra rows of
 * src/content/model-customization.ts, read from there so they can never drift; 64K and 256K are
 * midpoints and 8K and 16K extrapolate down. A step's tier names the research it needs (extended:
 * M4, ultra: M5) and is saved as `customization.contextWindow`. The 1M step waits for stage 3. */
export const CONTEXT_STEPS: readonly ContextStep[] = [
  { tokensK: 8, name: '8K', tier: 'standard', effects: { skillBps: { longContext: 7800, documents: 9700 }, evidenceBps: 9200, computeIntensityBps: 9100, workspaceMemoryBps: 8600, hardwareServingBps: 8700 } },
  { tokensK: 16, name: '16K', tier: 'standard', effects: { skillBps: { longContext: 9000, documents: 9900 }, evidenceBps: 9500, computeIntensityBps: 9500, workspaceMemoryBps: 9200, hardwareServingBps: 9300 } },
  { tokensK: 32, name: '32K', tier: 'standard', effects: tierRow('standard') },
  { tokensK: 64, name: '64K', tier: 'extended', effects: { skillBps: { longContext: 10500, documents: 10150, coding: 9950 }, evidenceBps: 10750, computeIntensityBps: 10750, residentMemoryBps: 10500, workspaceMemoryBps: 10750, hardwareServingBps: 10500, setupFeeBps: 10500 } },
  { tokensK: 128, name: '128K', tier: 'extended', effects: tierRow('extended') },
  { tokensK: 256, name: '256K', tier: 'ultra', effects: { skillBps: { longContext: 11400, documents: 10400, conversation: 9850, coding: 9800, tools: 9900 }, evidenceBps: 12500, computeIntensityBps: 12750, residentMemoryBps: 11750, workspaceMemoryBps: 12750, hardwareServingBps: 12000, setupFeeBps: 11750 } },
  { tokensK: 512, name: '512K', tier: 'ultra', effects: tierRow('ultra') },
];
/** The window each tier had before the studio: the value older saves are filled with. */
export const LEGACY_CONTEXT_K: Readonly<Record<ContextTier, number>> = { standard: 32, extended: 128, ultra: 512 };

/** The neutral architecture: every older design is this, with the context of its saved tier. */
export const DEFAULT_STUDIO_ARCHITECTURE: StudioArchitectureSpec = { version: 1, backbone: 'transformer', layers: 24, heads: 16, contextK: 32 };

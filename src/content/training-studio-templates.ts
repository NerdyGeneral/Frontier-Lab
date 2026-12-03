import { RESOURCE_SCALE as U } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { StudioRunSpec } from '../contracts/training-studio';

/* Complete builds for the designer's simple view (docs/MODEL_AND_AI_DESIGN.md section 15.1).
 * A template fills every setting; a new player can pick one and start. Stage 1 shipped three:
 * Balanced starter (the neutral point of every dial), Coding partner without its reinforce stage
 * (that stage arrives in stage 4; its share goes to broad training) and Assured guardian. Stage 2
 * gives Assured guardian its red-team stage and adds Enterprise documents. Stage 3 builds the other
 * backbones: Enterprise documents becomes a hybrid with half its layers using attention, and four
 * builds join it. Without the stages and charters that later stages bring, Support desk has no
 * charter, Long-context analyst has none, and Edge model and High-volume chat train in one broad
 * stage (their compress stage and efficient schedule arrive in stage 4). */

/** Every template uses the balanced profile, the standard workspace and normal priority. */
const run = (checkpoints: StudioRunSpec['checkpoints']): StudioRunSpec => ({ version: 1, checkpoints, profile: 'balanced', workspace: 'standard', priority: 'normal', branch: false });

export interface StudioTemplate {
  id: 'starter' | 'coder' | 'guardian' | 'enterprise' | 'support' | 'analyst' | 'edge' | 'volume-chat';
  name: string;
  note: string;
  /** Every design setting except the name and mode, which stay the player's. */
  design: Omit<ModelDesignSpec, 'name' | 'mode'>;
}

export const STUDIO_TEMPLATES: readonly StudioTemplate[] = [
  { id: 'starter', name: 'Balanced starter', note: 'Cheapest to make and needs no research: one stage of broad training on an all-round mix.',
    design: { family: 'compact', parameterMillions: 4000, sparsityBps: 0, computeBudgetCUw: 24 * U,
      dataMix: { conversation: 50, documents: 20, coding: 15, tools: 15, reasoning: 0, longContext: 0, multimodal: 0 },
      architecture: { version: 1, backbone: 'transformer', attentionShareBps: 10000, layers: 24, heads: 16, contextK: 32 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 0 }, run: run('midpoint') } },
  { id: 'coder', name: 'Coding partner', note: 'A deep network pushed hard on code: strongest coding and tools, weak at chat.',
    design: { family: 'medium', parameterMillions: 24000, sparsityBps: 0, computeBudgetCUw: 900 * U,
      dataMix: { conversation: 10, documents: 10, coding: 45, tools: 25, reasoning: 10, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'full', objective: 'agentic', behavior: 'balanced' },
      architecture: { version: 1, backbone: 'transformer', attentionShareBps: 10000, layers: 48, heads: 24, contextK: 64 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 7500, focus: null, strengthBps: 0 }, { kind: 'specialise', shareBps: 2500, focus: 'coding', strengthBps: 7000 }] },
      character: { version: 1, cautionBps: 0 }, run: run('stage-ends') } },
  { id: 'support', name: 'Support desk', note: 'A small recurrent chat model, finished for care: the cheapest serving and memory, polite and rarely wrong with confidence; weak at code and documents.',
    design: { family: 'compact', parameterMillions: 2000, sparsityBps: 0, computeBudgetCUw: 48 * U,
      dataMix: { conversation: 60, documents: 30, coding: 0, tools: 10, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'int8', objective: 'generalist', behavior: 'careful' },
      architecture: { version: 1, backbone: 'recurrent', attentionShareBps: 0, layers: 16, heads: 16, contextK: 16 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 8000, focus: null, strengthBps: 0 }, { kind: 'align', shareBps: 2000, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 3000 }, run: run('stage-ends') } },
  { id: 'enterprise', name: 'Enterprise documents', note: 'A careful long-document assistant on a half-attention hybrid, red-teamed for fewer unsafe answers: strong documents and long context, weak coding.',
    design: { family: 'medium', parameterMillions: 16000, sparsityBps: 0, computeBudgetCUw: 600 * U,
      dataMix: { conversation: 25, documents: 45, coding: 0, tools: 10, reasoning: 0, longContext: 20, multimodal: 0 },
      customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'full', objective: 'grounded', behavior: 'careful' },
      architecture: { version: 1, backbone: 'hybrid', attentionShareBps: 5000, layers: 32, heads: 32, contextK: 128 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 6500, focus: null, strengthBps: 0 }, { kind: 'align', shareBps: 2500, focus: null, strengthBps: 0 },
        { kind: 'red-team', shareBps: 1000, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 6000 }, run: run('stage-ends') } },
  { id: 'analyst', name: 'Long-context analyst', note: 'A state-space model reading a million tokens at half the usual price, with memory across a session: the strongest long context, weak at code and tools.',
    design: { family: 'compact', parameterMillions: 8000, sparsityBps: 0, computeBudgetCUw: 500 * U,
      dataMix: { conversation: 10, documents: 30, coding: 0, tools: 5, reasoning: 10, longContext: 45, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'ultra', precision: 'full', objective: 'grounded', behavior: 'careful' },
      system: { version: 1, kind: 'stateful', stateSlots: 256, memory: 'selective', repair: false },
      architecture: { version: 1, backbone: 'state-space', attentionShareBps: 0, layers: 24, heads: 16, contextK: 1024 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 7500, focus: null, strengthBps: 0 }, { kind: 'align', shareBps: 2500, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 2000 }, run: run('stage-ends') } },
  { id: 'edge', name: 'Edge model', note: 'A tiny 4-bit recurrent model for small machines: the least memory and the fastest answers, at the cost of every skill.',
    design: { family: 'edge', parameterMillions: 2000, sparsityBps: 0, computeBudgetCUw: 30 * U,
      dataMix: { conversation: 55, documents: 25, coding: 10, tools: 10, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'int4', objective: 'generalist', behavior: 'balanced' },
      architecture: { version: 1, backbone: 'recurrent', attentionShareBps: 0, layers: 12, heads: 16, contextK: 8 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 0 }, run: run('midpoint') } },
  { id: 'volume-chat', name: 'High-volume chat', note: 'An 8-bit state-space chat model tuned to answer freely: cheap consumer chat per request, with more confident errors.',
    design: { family: 'compact', parameterMillions: 4000, sparsityBps: 0, computeBudgetCUw: 60 * U,
      dataMix: { conversation: 70, documents: 30, coding: 0, tools: 0, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'int8', objective: 'generalist', behavior: 'expressive' },
      architecture: { version: 1, backbone: 'state-space', attentionShareBps: 0, layers: 24, heads: 16, contextK: 32 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: -3000 }, run: run('midpoint') } },
  { id: 'guardian', name: 'Assured guardian', note: 'Small, carefully finished and red-teamed: the most reliable answers, fewest confident errors and unsafe answers, at the cost of skill and more refusals.',
    design: { family: 'compact', parameterMillions: 8000, sparsityBps: 0, computeBudgetCUw: 300 * U,
      dataMix: { conversation: 40, documents: 40, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'full', objective: 'generalist', behavior: 'careful' },
      architecture: { version: 1, backbone: 'transformer', attentionShareBps: 10000, layers: 32, heads: 16, contextK: 32 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 5500, focus: null, strengthBps: 0 }, { kind: 'align', shareBps: 3000, focus: null, strengthBps: 0 },
        { kind: 'red-team', shareBps: 1500, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 8000 }, run: run('stage-ends') } },
];

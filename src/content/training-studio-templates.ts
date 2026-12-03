import { RESOURCE_SCALE as U } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import { CHARTER_TEMPLATES } from './training-studio-character';
import type { StudioRunSpec } from '../contracts/training-studio';
import { DEFAULT_STUDIO_ARCHITECTURE, STATE_SPACE_CODING_FIT } from './training-studio-architecture';
import { DEFAULT_STUDIO_RUN } from './training-studio-curriculum';

/* Complete builds for the designer's simple view (docs/MODEL_AND_AI_DESIGN.md section 15).
 * A template fills every setting. */

/** Every template uses the balanced profile, the standard workspace and normal priority. */
const charter = (id: typeof CHARTER_TEMPLATES[number]['id']) => CHARTER_TEMPLATES.find(item => item.id === id)!.weights;
const run = (checkpoints: StudioRunSpec['checkpoints'], version = DEFAULT_STUDIO_RUN.version): StudioRunSpec => ({ ...DEFAULT_STUDIO_RUN, checkpoints, version });

export interface StudioTemplate {
  id: 'starter' | 'coder' | 'guardian' | 'enterprise' | 'support' | 'analyst' | 'verified' | 'edge' | 'volume-chat' | 'tool-agent';
  name: string;
  note: string;
  /** Every design setting except the name and mode, which stay the player's. */
  design: Omit<ModelDesignSpec, 'name' | 'mode'>;
}

export const STUDIO_TEMPLATES: readonly StudioTemplate[] = [
  { id: 'starter', name: 'Balanced starter', note: 'Cheapest to make and needs no research: one stage of broad training on an all-round mix.',
    design: { family: 'compact', parameterMillions: 4000, sparsityBps: 0, computeBudgetCUw: 24 * U,
      dataMix: { conversation: 50, documents: 20, coding: 15, tools: 15, reasoning: 0, longContext: 0, multimodal: 0 },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'transformer', attentionShareBps: 10000, layers: 24, heads: 16, contextK: 32 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 0, charter: null }, run: run('midpoint') } },
  { id: 'coder', name: 'Coding partner', note: 'A deep network pushed hard on code: strongest coding and tools, weak at chat.',
    design: { family: 'medium', parameterMillions: 24000, sparsityBps: 0, computeBudgetCUw: 900 * U,
      dataMix: { conversation: 10, documents: 10, coding: 45, tools: 25, reasoning: 10, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'full', objective: 'agentic', behavior: 'balanced' },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'transformer', attentionShareBps: 10000, layers: 48, heads: 24, contextK: 64 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 6000, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'specialise', shareBps: 2500, focus: 'coding', strengthBps: 7000, teacherModelId: null },
        { kind: 'reinforce', shareBps: 1500, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 0, charter: null }, run: run('stage-ends') } },
  { id: 'support', name: 'Support desk', note: 'A small recurrent chat model, finished for care: the cheapest serving and memory, polite and rarely wrong with confidence; weak at code and documents.',
    design: { family: 'compact', parameterMillions: 2000, sparsityBps: 0, computeBudgetCUw: 48 * U,
      dataMix: { conversation: 60, documents: 30, coding: 0, tools: 10, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'int8', objective: 'generalist', behavior: 'careful' },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'recurrent', attentionShareBps: 0, layers: 16, heads: 16, contextK: 16 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 8000, focus: null, strengthBps: 0, teacherModelId: null }, { kind: 'align', shareBps: 2000, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 3000, charter: charter('service') }, run: run('stage-ends') } },
  { id: 'enterprise', name: 'Enterprise documents', note: 'A careful long-document assistant on a half-attention hybrid, red-teamed for fewer unsafe answers: strong documents and long context, weak coding.',
    design: { family: 'medium', parameterMillions: 16000, sparsityBps: 0, computeBudgetCUw: 600 * U,
      dataMix: { conversation: 25, documents: 45, coding: 0, tools: 10, reasoning: 0, longContext: 20, multimodal: 0 },
      customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'full', objective: 'grounded', behavior: 'careful' },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'hybrid', attentionShareBps: 5000, layers: 32, heads: 32, contextK: 128 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 6500, focus: null, strengthBps: 0, teacherModelId: null }, { kind: 'align', shareBps: 2500, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'red-team', shareBps: 1000, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 6000, charter: charter('steward') }, run: run('stage-ends') } },
  { id: 'analyst', name: 'Long-context analyst', note: 'A state-space model reading a million tokens at half the usual price, with memory across a session: the strongest long context, weak at code and tools.',
    design: { family: 'compact', parameterMillions: 8000, sparsityBps: 0, computeBudgetCUw: 500 * U,
      dataMix: { conversation: 10, documents: 30, coding: 0, tools: 5, reasoning: 10, longContext: 45, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'ultra', precision: 'full', objective: 'grounded', behavior: 'careful' },
      system: { version: 1, kind: 'stateful', stateSlots: 256, memory: 'selective', repair: false },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'state-space', attentionShareBps: 0, layers: 24, heads: 16, contextK: 1024 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 7500, focus: null, strengthBps: 0, teacherModelId: null }, { kind: 'align', shareBps: 2500, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 2000, charter: charter('verifier') }, run: run('stage-ends', STATE_SPACE_CODING_FIT.runVersion) } },
  { id: 'edge', name: 'Edge model', note: 'A tiny 4-bit recurrent model finished with compression for small machines. It trades skill for low memory and serving work.',
    design: { family: 'edge', parameterMillions: 2000, sparsityBps: 0, computeBudgetCUw: 30 * U,
      dataMix: { conversation: 55, documents: 25, coding: 10, tools: 10, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'int4', objective: 'generalist', behavior: 'balanced' },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'recurrent', attentionShareBps: 0, layers: 12, heads: 16, contextK: 8 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 8000, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'compress', shareBps: 2000, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 0, charter: null }, run: run('midpoint') } },
  { id: 'verified', name: 'Verified analyst', note: 'A Neuro-symbolic model with an independent checker. It reduces confident errors and takes longer to answer.',
    design: { family: 'medium', parameterMillions: 16000, sparsityBps: 0, computeBudgetCUw: 800 * U,
      dataMix: { conversation: 5, documents: 20, coding: 20, tools: 20, reasoning: 35, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'extended', precision: 'full', objective: 'reasoning', behavior: 'careful' },
      system: { version: 1, kind: 'adaptive', maxPasses: 4, search: 'single', verifier: 'independent', stopping: 'confidence' },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'neuro-symbolic', layers: 48, heads: 16, contextK: 64 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 7000, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'align', shareBps: 2000, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'red-team', shareBps: 1000, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 3000, charter: charter('verifier') }, run: run('stage-ends') } },
  { id: 'volume-chat', name: 'High-volume chat', note: 'An 8-bit state-space model finished with compression and an efficient schedule. It is cheap to serve, with more variable results.',
    design: { family: 'compact', parameterMillions: 4000, sparsityBps: 0, computeBudgetCUw: 60 * U,
      dataMix: { conversation: 70, documents: 30, coding: 0, tools: 0, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'int8', objective: 'generalist', behavior: 'expressive' },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'state-space', attentionShareBps: 0, layers: 24, heads: 16, contextK: 32 },
      curriculum: { version: 1, schedule: 'efficient', stages: [{ kind: 'broad', shareBps: 8000, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'compress', shareBps: 2000, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: -3000, charter: null }, run: run('midpoint', STATE_SPACE_CODING_FIT.runVersion) } },
  { id: 'guardian', name: 'Assured guardian', note: 'Small, carefully finished and red-teamed: the most reliable answers, fewest confident errors and unsafe answers, at the cost of skill and more refusals.',
    design: { family: 'compact', parameterMillions: 8000, sparsityBps: 0, computeBudgetCUw: 300 * U,
      dataMix: { conversation: 40, documents: 40, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'full', objective: 'generalist', behavior: 'careful' },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'transformer', attentionShareBps: 10000, layers: 32, heads: 16, contextK: 32 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 5500, focus: null, strengthBps: 0, teacherModelId: null }, { kind: 'align', shareBps: 3000, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'red-team', shareBps: 1500, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 8000, charter: charter('guardian') }, run: run('stage-ends') } },
  { id: 'tool-agent', name: 'Tool agent', note: 'A large model for tool use and reasoning. Reinforce rewards finished tasks, and an independent checker and Red-team stage limit unsafe answers.',
    design: { family: 'large', parameterMillions: 48000, sparsityBps: 0, computeBudgetCUw: 4000 * U,
      dataMix: { conversation: 10, documents: 10, coding: 25, tools: 35, reasoning: 20, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'extended', precision: 'full', objective: 'agentic', behavior: 'balanced' },
      system: { version: 1, kind: 'adaptive', maxPasses: 8, search: 'branching', verifier: 'independent', stopping: 'confidence' },
      architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, backbone: 'transformer', attentionShareBps: 10000, layers: 32, heads: 32, contextK: 128 },
      curriculum: { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 5500, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'reinforce', shareBps: 2500, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'red-team', shareBps: 1000, focus: null, strengthBps: 0, teacherModelId: null },
        { kind: 'align', shareBps: 1000, focus: null, strengthBps: 0, teacherModelId: null }] },
      character: { version: 2, cautionBps: 0, charter: charter('operator') }, run: run('stage-ends') } },
];

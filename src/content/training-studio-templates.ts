import { RESOURCE_SCALE as U } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { StudioRunSpec } from '../contracts/training-studio';

/* Complete builds for the designer's simple view (docs/MODEL_AND_AI_DESIGN.md section 15.1).
 * A template fills every setting; a new player can pick one and start. Stage 1 shipped three:
 * Balanced starter (the neutral point of every dial), Coding partner without its reinforce stage
 * (that stage arrives in stage 4; its share goes to broad training) and Assured guardian. Stage 2
 * gives Assured guardian its red-team stage and adds Enterprise documents, on the transformer
 * backbone until stage 3 builds hybrids. Neither has a charter until stage 5. */

/** Every template uses the balanced profile, the standard workspace and normal priority. */
const run = (checkpoints: StudioRunSpec['checkpoints']): StudioRunSpec => ({ version: 1, checkpoints, profile: 'balanced', workspace: 'standard', priority: 'normal', branch: false });

export interface StudioTemplate {
  id: 'starter' | 'coder' | 'guardian' | 'enterprise';
  name: string;
  note: string;
  /** Every design setting except the name and mode, which stay the player's. */
  design: Omit<ModelDesignSpec, 'name' | 'mode'>;
}

export const STUDIO_TEMPLATES: readonly StudioTemplate[] = [
  { id: 'starter', name: 'Balanced starter', note: 'Cheapest to make and needs no research: one stage of broad training on an all-round mix.',
    design: { family: 'compact', parameterMillions: 4000, sparsityBps: 0, computeBudgetCUw: 24 * U,
      dataMix: { conversation: 50, documents: 20, coding: 15, tools: 15, reasoning: 0, longContext: 0, multimodal: 0 },
      architecture: { version: 1, backbone: 'transformer', layers: 24, heads: 16, contextK: 32 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 0 }, run: run('midpoint') } },
  { id: 'coder', name: 'Coding partner', note: 'A deep network pushed hard on code: strongest coding and tools, weak at chat.',
    design: { family: 'medium', parameterMillions: 24000, sparsityBps: 0, computeBudgetCUw: 900 * U,
      dataMix: { conversation: 10, documents: 10, coding: 45, tools: 25, reasoning: 10, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'full', objective: 'agentic', behavior: 'balanced' },
      architecture: { version: 1, backbone: 'transformer', layers: 48, heads: 24, contextK: 64 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 7500, focus: null, strengthBps: 0 }, { kind: 'specialise', shareBps: 2500, focus: 'coding', strengthBps: 7000 }] },
      character: { version: 1, cautionBps: 0 }, run: run('stage-ends') } },
  { id: 'enterprise', name: 'Enterprise documents', note: 'A careful long-document assistant, red-teamed for fewer unsafe answers: strong documents and long context, weak coding.',
    design: { family: 'medium', parameterMillions: 16000, sparsityBps: 0, computeBudgetCUw: 600 * U,
      dataMix: { conversation: 25, documents: 45, coding: 0, tools: 10, reasoning: 0, longContext: 20, multimodal: 0 },
      customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'full', objective: 'grounded', behavior: 'careful' },
      architecture: { version: 1, backbone: 'transformer', layers: 32, heads: 32, contextK: 128 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 6500, focus: null, strengthBps: 0 }, { kind: 'align', shareBps: 2500, focus: null, strengthBps: 0 },
        { kind: 'red-team', shareBps: 1000, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 6000 }, run: run('stage-ends') } },
  { id: 'guardian', name: 'Assured guardian', note: 'Small, carefully finished and red-teamed: the most reliable answers, fewest confident errors and unsafe answers, at the cost of skill and more refusals.',
    design: { family: 'compact', parameterMillions: 8000, sparsityBps: 0, computeBudgetCUw: 300 * U,
      dataMix: { conversation: 40, documents: 40, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'full', objective: 'generalist', behavior: 'careful' },
      architecture: { version: 1, backbone: 'transformer', layers: 32, heads: 16, contextK: 32 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 5500, focus: null, strengthBps: 0 }, { kind: 'align', shareBps: 3000, focus: null, strengthBps: 0 },
        { kind: 'red-team', shareBps: 1500, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 8000 }, run: run('stage-ends') } },
];

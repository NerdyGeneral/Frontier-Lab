import { RESOURCE_SCALE as U } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';

/* Complete builds for the designer's simple view (docs/MODEL_AND_AI_DESIGN.md section 15.1).
 * A template fills every setting; a new player can pick one and start. Stage 1 ships three:
 * Balanced starter (the neutral point of every dial), Coding partner without its reinforce stage
 * (that stage arrives in stage 4; its share goes to broad training) and Assured guardian without
 * its red-team stage and charter (stages 2 and 5; the red-team share goes to broad training). */

export interface StudioTemplate {
  id: 'starter' | 'coder' | 'guardian';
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
      character: { version: 1, cautionBps: 0 }, run: { version: 1, checkpoints: 'midpoint' } } },
  { id: 'coder', name: 'Coding partner', note: 'A deep network pushed hard on code: strongest coding and tools, weak at chat.',
    design: { family: 'medium', parameterMillions: 24000, sparsityBps: 0, computeBudgetCUw: 900 * U,
      dataMix: { conversation: 10, documents: 10, coding: 45, tools: 25, reasoning: 10, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'full', objective: 'agentic', behavior: 'balanced' },
      architecture: { version: 1, backbone: 'transformer', layers: 48, heads: 24, contextK: 64 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 7500, focus: null, strengthBps: 0 }, { kind: 'specialise', shareBps: 2500, focus: 'coding', strengthBps: 7000 }] },
      character: { version: 1, cautionBps: 0 }, run: { version: 1, checkpoints: 'stage-ends' } } },
  { id: 'guardian', name: 'Assured guardian', note: 'Small and carefully finished: the most reliable answers and fewest confident errors, at the cost of skill and more refusals.',
    design: { family: 'compact', parameterMillions: 8000, sparsityBps: 0, computeBudgetCUw: 300 * U,
      dataMix: { conversation: 40, documents: 40, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 },
      customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'full', objective: 'generalist', behavior: 'careful' },
      architecture: { version: 1, backbone: 'transformer', layers: 32, heads: 16, contextK: 32 },
      curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 7000, focus: null, strengthBps: 0 }, { kind: 'align', shareBps: 3000, focus: null, strengthBps: 0 }] },
      character: { version: 1, cautionBps: 8000 }, run: { version: 1, checkpoints: 'stage-ends' } } },
];

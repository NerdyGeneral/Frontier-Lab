import type { ResearchDefinition } from '../contracts/types';

const U = 1_000_000_000;

/* Training studio research of stages 1 and 2 (docs/MODEL_AND_AI_DESIGN.md section 7, research table).
 * Research unlocks a choice in future paid designs; it never changes an existing model. */
export const STUDIO_RESEARCH_IDS = ['T1', 'T6', 'T9', 'T10'] as const;
export const STUDIO_RESEARCH: ResearchDefinition[] = [
  { id: 'T1', name: 'Staged training', requires: ['R3', 'R5'], feeCents: 400_000, role: 'ml', staffWeeks: 3, workCUw: 8 * U, implemented: true,
    description: 'Split a custom run into stages: broad training, then Specialise to push one skill or Align to finish reliability and response style. Each stage can end in a saved checkpoint.' },
  { id: 'T6', name: 'Deep and wide networks', requires: ['M3'], feeCents: 450_000, role: 'research', staffWeeks: 3, workCUw: 8 * U, implemented: true,
    description: 'Unlock 64 to 192 layers and 64 to 128 attention heads in custom foundations. Depth adds reasoning and coding once compute is plentiful; width adds documents and long context.' },
  { id: 'T9', name: 'Replay stages', requires: ['R4C'], feeCents: 300_000, role: 'data', staffWeeks: 2, workCUw: 6 * U, implemented: true,
    description: 'Add a Replay stage when improving a model: it rehearses old skills so a new focus wears them down less, and learns more slowly. Needs a paid Expanded capabilities report on the starting model.' },
  { id: 'T10', name: 'Red-team stages', requires: ['R1A', 'R5'], feeCents: 800_000, role: 'research', staffWeeks: 4, workCUw: 12 * U, implemented: true,
    description: 'Add a Red-team stage to a custom run: attack the model during training and teach it from what breaks. Fewer unsafe answers, a few more unnecessary refusals. Needs a paid policy boundary report on one of your models and 100 policy contrast pairs.' },
];

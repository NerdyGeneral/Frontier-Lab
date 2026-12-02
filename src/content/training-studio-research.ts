import type { ResearchDefinition } from '../contracts/types';

const U = 1_000_000_000;

/* Training studio research of stage 1 (docs/MODEL_AND_AI_DESIGN.md section 7, research table).
 * Research unlocks a choice in future paid designs; it never changes an existing model. */
export const STUDIO_RESEARCH_IDS = ['T1', 'T6'] as const;
export const STUDIO_RESEARCH: ResearchDefinition[] = [
  { id: 'T1', name: 'Staged training', requires: ['R3', 'R5'], feeCents: 400_000, role: 'ml', staffWeeks: 3, workCUw: 8 * U, implemented: true,
    description: 'Split a custom run into stages: broad training, then Specialise to push one skill or Align to finish reliability and response style. Each stage can end in a saved checkpoint.' },
  { id: 'T6', name: 'Deep and wide networks', requires: ['M3'], feeCents: 450_000, role: 'research', staffWeeks: 3, workCUw: 8 * U, implemented: true,
    description: 'Unlock 64 to 192 layers and 64 to 128 attention heads in custom foundations. Depth adds reasoning and coding once compute is plentiful; width adds documents and long context.' },
];

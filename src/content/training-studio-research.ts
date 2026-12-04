import type { ResearchDefinition } from '../contracts/types';

const U = 1_000_000_000;

/* Training studio research of stages 1 to 6 (docs/MODEL_AND_AI_DESIGN.md section 7, research table).
 * Research unlocks a choice in future paid designs; it never changes an existing model. */
export const STUDIO_RESEARCH_IDS = ['T1', 'T6', 'T9', 'T10', 'T2', 'T3', 'T4', 'T15', 'T7', 'T8', 'T14', 'G1', 'G2', 'T11', 'T5', 'T12', 'T13', 'T16', 'T17'] as const;
/** Research that also needs a measured result on one of the company's own models (never cash alone). */
export const STUDIO_RESEARCH_EVIDENCE: Readonly<Record<string, { suiteId: string; domain: 'longContext' | 'reasoning'; minimumBps: number; message: string; paid?: true }>> = {
  T2: { suiteId: 'advanced-capabilities-1', domain: 'longContext', minimumBps: 4000,
    message: 'Test one of your models with a paid Advanced capabilities report showing long context 40 or more before researching State-space backbones.' },
  T5: { suiteId: 'advanced-capabilities-1', domain: 'reasoning', minimumBps: 6000, paid: true,
    message: 'Test one of your models with a paid Advanced capabilities report showing reasoning 60 or more before researching Neuro-symbolic backbones.' },
};
export const STUDIO_RESEARCH: ResearchDefinition[] = [
  { id: 'T1', name: 'Staged training', requires: ['R3', 'R5'], feeCents: 400_000, role: 'ml', staffWeeks: 3, workCUw: 8 * U, implemented: true,
    description: 'Split a custom run into stages: broad training, then Specialise to push one skill or Align to finish reliability and response style. Each stage can end in a saved checkpoint.' },
  { id: 'T6', name: 'Deep and wide networks', requires: ['M3'], feeCents: 450_000, role: 'research', staffWeeks: 3, workCUw: 8 * U, implemented: true,
    description: 'Unlock 64 to 192 layers and 64 to 128 attention heads in custom foundations. Depth adds reasoning and coding once compute is plentiful; width adds documents and long context.' },
  { id: 'T9', name: 'Replay stages', requires: ['R4C'], feeCents: 300_000, role: 'data', staffWeeks: 2, workCUw: 6 * U, implemented: true,
    description: 'Add a Replay stage when improving a model: it rehearses old skills so a new focus wears them down less, and learns more slowly. Needs a paid Expanded capabilities report on the starting model.' },
  { id: 'T10', name: 'Red-team stages', requires: ['R1A', 'R5'], feeCents: 800_000, role: 'research', staffWeeks: 4, workCUw: 12 * U, implemented: true,
    description: 'Add a Red-team stage to a custom run: attack the model during training and teach it from what breaks. Fewer unsafe answers, a few more unnecessary refusals. Needs a paid policy boundary report on one of your models and 100 policy contrast pairs.' },
  { id: 'T2', name: 'State-space backbones', requires: ['M2', 'A5'], feeCents: 700_000, role: 'research', staffWeeks: 5, workCUw: 14 * U, implemented: true,
    description: 'Build foundations that keep a running summary of what they read instead of looking back at every word: 22% cheaper to train, 28% cheaper to serve, long windows at half cost, weaker at exact recall. Needs a paid Advanced capabilities report with long context 40 or more.' },
  { id: 'T3', name: 'Recurrent backbones', requires: ['T2', 'A6'], feeCents: 500_000, role: 'ml', staffWeeks: 4, workCUw: 10 * U, implemented: true,
    description: 'Build the smallest and cheapest models to serve: they read one step at a time with a small memory. Weaker at code, documents and reasoning, and a run cannot train faster than 16 CUw a week.' },
  { id: 'T4', name: 'Hybrid backbones', requires: ['T2', 'M3'], feeCents: 900_000, role: 'research', staffWeeks: 5, workCUw: 16 * U, implemented: true,
    description: 'Mix transformer and state-space layers and choose how much attention to keep. 25% attention is enough to keep exact recall; less is cheaper. The setup fee is 15% higher.' },
  { id: 'T15', name: 'Million-token context', requires: ['M5', 'A6'], feeCents: 700_000, role: 'ml', staffWeeks: 5, workCUw: 14 * U, implemented: true,
    description: 'A 1M-token context window for new foundations. State-space and recurrent backbones pay half its cost; Extended context products earn a larger long-context bonus from it.' },
  { id: 'T7', name: 'Reinforced stages', requires: ['M9', 'A9', 'R10A'], feeCents: 1_200_000, role: 'ml', staffWeeks: 6, workCUw: 18 * U, implemented: true,
    description: 'Reward finished tasks after broad training. Raise reasoning and tool-use capacity at the cost of conversation. Confident errors can increase unless you add a Red-team stage or an independent checker.' },
  { id: 'T8', name: 'Distil and compress stages', requires: ['R13', 'R7'], feeCents: 600_000, role: 'ml', staffWeeks: 4, workCUw: 10 * U, implemented: true,
    description: 'Finish a run with a smaller model that needs less memory and costs less to serve. An evaluated teacher can help protect one skill.' },
  { id: 'T14', name: 'Efficient schedule', requires: ['D6', 'R12A'], feeCents: 1_000_000, role: 'ml', staffWeeks: 5, workCUw: 16 * U, implemented: true,
    description: 'Get 18% more training benefit from the same compute, with results that can vary 2 points more. Unlock the over-training gamble for custom runs.' },
  { id: 'G1', name: 'Constitutional training', requires: ['R5', 'R1A'], feeCents: 900_000, role: 'research', staffWeeks: 4, workCUw: 12 * U, implemented: true,
    description: 'Give a model a charter of six weighted principles. An Align stage trains it, and reviewed behavior cases determine how strongly it takes hold.' },
  { id: 'G2', name: 'Character audits', requires: ['R1A', 'R10A'], feeCents: 700_000, role: 'research', staffWeeks: 3, workCUw: 8 * U, implemented: true,
    description: 'Run Character audits on models you have tested. Measured alignment and robustness can qualify a model for contract terms.' },
  { id: 'T11', name: 'Interpretability probes', requires: ['G2', 'R10A'], feeCents: 700_000, role: 'research', staffWeeks: 4, workCUw: 12 * U, implemented: true,
    description: 'Probe a tested model for hidden traits and narrow its character forecast range.' },
  { id: 'T5', name: 'Neuro-symbolic backbones', requires: ['A11', 'M8', 'R10'], feeCents: 1_600_000, role: 'research', staffWeeks: 9, workCUw: 25 * U, implemented: true,
    description: 'Combine a neural network with a rule engine to check answers. Build an internal prototype and prove its reasoning in a paid trial before release.' },
  { id: 'T12', name: 'Model merging', requires: ['R4B', 'T9'], feeCents: 900_000, role: 'ml', staffWeeks: 5, workCUw: 14 * U, implemented: true,
    description: 'Combine two related evaluated versions of the same architecture. Test the resulting prototype and prove it in a trial before release.' },
  { id: 'T13', name: 'Cross-architecture transfer', requires: ['T2', 'R13'], feeCents: 800_000, role: 'ml', staffWeeks: 4, workCUw: 12 * U, implemented: true,
    description: 'Start a new foundation with some of an existing model’s skills. Pay for conversion and carry forward some of its charter and quirks.' },
  { id: 'T16', name: 'Retrieval-native designs', requires: ['R6', 'R6A', 'T1'], feeCents: 900_000, role: 'data', staffWeeks: 5, workCUw: 14 * U, implemented: true,
    description: 'Build a model around a maintained reference store. Test its document skill and prove the design in a trial before serving customers.' },
  { id: 'T17', name: 'Model editing', requires: ['T11', 'R4B'], feeCents: 600_000, role: 'ml', staffWeeks: 4, workCUw: 10 * U, implemented: true,
    description: 'Pay to remove a revealed quirk from a new version. Skills may slip, and the edit can introduce another quirk.' },
];

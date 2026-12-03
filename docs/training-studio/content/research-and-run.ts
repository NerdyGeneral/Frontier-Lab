/**
 * New research for the training studio, and the Run layer's tables.
 * Destination: src/content/training-studio-research.ts and src/content/training-studio-run.ts.
 * MOVED (stage 1): T1 and T6 now live in src/content/training-studio-research.ts, and the
 * stage-end checkpoint schedule in src/content/training-studio-curriculum.ts. Those files win wherever
 * they differ; everything else below remains a proposal for later stages.
 * MOVED (stage 2): T9, T10 and the Run layer tables now live in src/content/training-studio-research.ts
 * and src/content/training-studio-run.ts (see docs/MODEL_AND_AI_DESIGN.md section 17.2).
 * Research costs follow Frontier Lab's scale (src/content/model-customization-research.ts M1-M13,
 * src/content/ai-systems.ts A1-A12). Ids T1-T15 are new and collide with nothing in src/content or in
 * the expansion specs; G1 and G2 keep the ids release 1.4 gave them, because they move here.
 */
import type { CheckpointSchedule, ResearchStub, RunPriority, RunProfile, RunWorkspace } from './types';

const U = 1_000_000_000;

export const STUDIO_RESEARCH: readonly ResearchStub[] = [
  { id: 'T1', name: 'Staged training', requires: ['R3', 'R5'], feeCents: 400_000, role: 'ml', staffWeeks: 3, workCUw: 8 * U,
    description: 'Split a run into stages: broad training, then specialise or align. Each stage ends in a saved checkpoint.' },
  { id: 'T2', name: 'State-space backbones', requires: ['M2', 'A5'], feeCents: 700_000, role: 'research', staffWeeks: 5, workCUw: 14 * U,
    evidence: 'An Advanced capabilities report on one of your models with long context 40 or more.',
    description: 'Build foundations without attention: cheaper to train and serve, very long context at half cost, weaker exact recall.' },
  { id: 'T3', name: 'Recurrent backbones', requires: ['T2', 'A6'], feeCents: 500_000, role: 'ml', staffWeeks: 4, workCUw: 10 * U,
    description: 'The smallest and cheapest models to serve. Training cannot spread across a large pool.' },
  { id: 'T4', name: 'Hybrid backbones', requires: ['T2', 'M3'], feeCents: 900_000, role: 'research', staffWeeks: 5, workCUw: 16 * U,
    description: 'Mix attention and state-space layers. Choose the attention share; 25% is enough to keep exact recall.' },
  { id: 'T5', name: 'Neuro-symbolic backbones', requires: ['A11', 'M8', 'R10'], feeCents: 1_600_000, role: 'research', staffWeeks: 9, workCUw: 25 * U, experimental: true,
    evidence: 'An Advanced capabilities report on one of your models with reasoning 60 or more.',
    description: 'Pair the network with a rule engine that checks its answers. Prove it with a trial before it can serve customers.' },
  { id: 'T6', name: 'Deep and wide networks', requires: ['M3'], feeCents: 450_000, role: 'research', staffWeeks: 3, workCUw: 8 * U,
    description: 'Unlock 64 to 192 layers and 64 to 128 heads.' },
  { id: 'T7', name: 'Reinforced stages', requires: ['M9', 'A9', 'R10A'], feeCents: 1_200_000, role: 'ml', staffWeeks: 6, workCUw: 18 * U,
    description: 'Reward finished tasks after broad training. Raises reasoning, tools and autonomy; can teach overconfidence.' },
  { id: 'T8', name: 'Distil and compress stages', requires: ['R13', 'R7'], feeCents: 600_000, role: 'ml', staffWeeks: 4, workCUw: 10 * U,
    description: 'End a run by compressing the model: 17% cheaper serving and 10% less memory at full strength, 6% less capacity.' },
  { id: 'T9', name: 'Replay stages', requires: ['R4C'], feeCents: 300_000, role: 'data', staffWeeks: 2, workCUw: 6 * U,
    description: 'Rehearse old skills while improving a model, in custom designs.' },
  { id: 'T10', name: 'Red-team stages', requires: ['R1A', 'R5'], feeCents: 800_000, role: 'research', staffWeeks: 4, workCUw: 12 * U,
    evidence: 'A Policy boundary holdouts report on one of your models.',
    description: 'Attack the model during training and teach it from what breaks.' },
  { id: 'T11', name: 'Interpretability probes', requires: ['G2', 'R10A'], feeCents: 700_000, role: 'research', staffWeeks: 4, workCUw: 12 * U,
    description: 'A paid test that looks inside one model for hidden traits and narrows its character forecast.' },
  { id: 'T12', name: 'Model merging', requires: ['R4B', 'T9'], feeCents: 900_000, role: 'ml', staffWeeks: 5, workCUw: 14 * U, experimental: true,
    description: 'Combine two of your versions of the same design without training. The result is uncertain until tested.' },
  { id: 'T13', name: 'Cross-architecture transfer', requires: ['T2', 'R13'], feeCents: 800_000, role: 'ml', staffWeeks: 4, workCUw: 12 * U,
    description: 'Start a new foundation of another architecture from one of your models instead of from scratch.' },
  { id: 'T14', name: 'Efficient schedule', requires: ['D6', 'R12A'], feeCents: 1_000_000, role: 'ml', staffWeeks: 5, workCUw: 16 * U,
    description: '18% more fit from each CUw; results vary 2 points more.' },
  { id: 'T15', name: 'Million-token context', requires: ['M5', 'A6'], feeCents: 700_000, role: 'ml', staffWeeks: 5, workCUw: 14 * U,
    description: 'A 1M-token context window. State-space and recurrent backbones pay half its cost.' },
  { id: 'T16', name: 'Retrieval-native designs', requires: ['R6', 'R6A', 'T1'], feeCents: 900_000, role: 'data', staffWeeks: 5, workCUw: 14 * U, experimental: true,
    description: 'A smaller model that answers from a knowledge store it keeps up to date. Prove it with a trial first.' },
  { id: 'T17', name: 'Model editing', requires: ['T11', 'R4B'], feeCents: 600_000, role: 'ml', staffWeeks: 4, workCUw: 10 * U, experimental: true,
    description: 'Remove one known hidden trait from a finished model without retraining. Nearby skills may slip.' },
  { id: 'G1', name: 'Constitutional training', requires: ['R5', 'R1A'], feeCents: 900_000, role: 'research', staffWeeks: 4, workCUw: 12 * U,
    description: 'Give a design a charter of six weighted principles. It takes hold in an Align stage; behaviour examples decide how strongly. Moved from release 1.4.' },
  { id: 'G2', name: 'Character audits', requires: ['R1A', 'R10A'], feeCents: 700_000, role: 'research', staffWeeks: 3, workCUw: 8 * U,
    description: 'Unlock the Character audit suite. Contracts and, later, governments read its measured scores. Moved from release 1.4.' },
];

/** Run layer. Profiles and workspaces are the existing guided tables (src/content/wave2-lab.ts TRAINING_PROFILES,
 * src/content/model-designs.ts TRAINING_WORKSPACES), now open to custom designs. */
export const RUN_PROFILES: Readonly<Record<RunProfile, { workMultiplierBps: number; targetBonusBps: number; varianceBps: number; researchId: string | null }>> = {
  stable: { workMultiplierBps: 11000, targetBonusBps: 0, varianceBps: 100, researchId: 'R4' },
  balanced: { workMultiplierBps: 10000, targetBonusBps: 0, varianceBps: 0, researchId: null },
  ambitious: { workMultiplierBps: 14000, targetBonusBps: 400, varianceBps: 500, researchId: 'R4' },
};
/** balanced keeps variance 0 for custom designs: today's custom runs are fixed, and the default must not change them. */
export const RUN_WORKSPACES: Readonly<Record<RunWorkspace, { memoryBps: number; workBps: number; researchId: string | null }>> = {
  standard: { memoryBps: 10000, workBps: 10000, researchId: null },
  recompute: { memoryBps: 7500, workBps: 12500, researchId: 'D5' },
  'large-batch': { memoryBps: 15000, workBps: 8500, researchId: 'D6' },
};
export const CHECKPOINT_SCHEDULES: Readonly<Record<CheckpointSchedule, { points: string; overheadPerExtraCUw: number; researchId: string | null }>> = {
  midpoint: { points: '50% and 100% (today)', overheadPerExtraCUw: 0, researchId: null },
  'stage-ends': { points: 'every stage end, plus 50% if no stage ends there', overheadPerExtraCUw: U / 4, researchId: 'T1' },
  'every-10': { points: '10%, 20% ... 100% (lab-planner.ts:198-200)', overheadPerExtraCUw: U / 4, researchId: 'R3' },
};
/** WorkRequest priority in lab.ts:112 (lower is granted first). One rushed run per company. */
export const RUN_PRIORITIES: Readonly<Record<RunPriority, { requestPriority: number; maxPerCompany: number | null }>> = {
  normal: { requestPriority: 40, maxPerCompany: null },
  rush: { requestPriority: 15, maxPerCompany: 1 },
};
/** Branching from a stage-end checkpoint (Standalone forkQuote SO25): fee = design fee x remaining share, minimum 20%. */
export const BRANCH_RULES = { minimumFeeShareBps: 2000, maxBranchesPerCheckpoint: 2 } as const;
/** Weeks shown for every run use the real scheduler (getTrainingTime, src/modules/training-insights.ts:283). */

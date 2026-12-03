/**
 * Layer 2, Curriculum: stage kinds, recipes (named stage plans), learning schedules.
 * Destination: src/content/training-studio-curriculum.ts.
 * MOVED (stage 1): the broad, specialise and align stage kinds, STAGE_RULES, SPECIALISE_RULES and
 * the caution rules now live in src/content/training-studio-curriculum.ts (pretrain and adapt are one
 * saved kind, `broad`, named by the design's mode). That file wins wherever the two differ; the other
 * kinds, recipes and schedules below remain a proposal for later stages.
 *
 * k is each stage's strength: k = min(10000, shareBps x 10000 / fullAtShareBps). Every per-stage
 * number below is "at k = 10000" and is scaled linearly by k (mulDiv, nearest). The learning weight
 * says how much of a stage's compute counts toward computeFit (src/modules/model-design.ts:112-113):
 * effectiveBudget = sum(budget x share x learnWeight) / 1e8. A single pretrain or adapt stage at
 * 10000 reproduces today's forecast exactly.
 */
import type { CharacterDeltas, RecipeId, StageKind, StageSpec, LearningSchedule, BehaviourEffects } from './types';

export interface StageKindDefinition {
  id: StageKind;
  name: string;
  researchId: string | null;
  /** Source: Standalone RECIPE_PROFILE / forecast rules, an existing Frontier Lab rule, or new. */
  source: string;
  mode: 'foundation' | 'adaptation' | 'both';
  /** 'first' must be stage 1; 'after-learning' needs an earlier learning stage; 'last' must be final. */
  position: 'first' | 'any' | 'after-learning' | 'last';
  learnWeightBps: number;
  fullAtShareBps: number;
  /** Per-skill ceiling and target multipliers at k = 10000 (specialise uses SPECIALISE_RULES instead). */
  skillBps: Partial<Record<'conversation' | 'documents' | 'coding' | 'tools' | 'reasoning' | 'longContext' | 'multimodal' | 'all', number>>;
  servingWorkBps: number;
  residentMemoryBps: number;
  reliabilityDeltaBps: number;
  behaviour: BehaviourEffects;
  character: CharacterDeltas;
  /** Evidence the corpus must hold (admission check, same style as customSystemEvidenceRejection). */
  evidence: string;
  description: string;
}

export const STAGE_KINDS: readonly StageKindDefinition[] = [
  { id: 'pretrain', name: 'Broad training', researchId: null, source: 'existing custom foundation (model-design.ts getModelDesignForecast)', mode: 'foundation', position: 'first',
    learnWeightBps: 10000, fullAtShareBps: 10000, skillBps: {}, servingWorkBps: 10000, residentMemoryBps: 10000, reliabilityDeltaBps: 0, behaviour: {}, character: {},
    evidence: 'As today: prepared datasets with examples for the weighted skills.', description: 'Learn every weighted skill from the data mix.' },
  { id: 'adapt', name: 'Continued training', researchId: null, source: 'existing custom adaptation', mode: 'adaptation', position: 'first',
    learnWeightBps: 10000, fullAtShareBps: 10000, skillBps: {}, servingWorkBps: 10000, residentMemoryBps: 10000, reliabilityDeltaBps: 0, behaviour: {}, character: {},
    evidence: 'As today.', description: 'Move an existing model toward new targets; falling skills keep three quarters of the drop (continuedScore, lab-planner.ts:256).' },
  { id: 'specialise', name: 'Specialise', researchId: 'T1', source: 'Standalone SO17 specialization (engine.js forecast postGain); OPTIONS.md #2', mode: 'both', position: 'after-learning',
    learnWeightBps: 10000, fullAtShareBps: 2000, skillBps: {}, servingWorkBps: 10000, residentMemoryBps: 10000, reliabilityDeltaBps: 0, behaviour: {},
    character: { alignment: -500, robustness: -400 },
    evidence: 'Positive weight and prepared examples for the focus skill; focus evidence need rises with strength (SPECIALISE_RULES).',
    description: 'Push one skill past the mix. Other skills fall; the focus needs more examples.' },
  { id: 'reinforce', name: 'Reinforce', researchId: 'T7', source: 'Standalone Reinforced recipe (+5 reasoning and tools, RECIPE_PROFILE Reinforced); 1.2 SPEC 4.3 reinforced row', mode: 'both', position: 'after-learning',
    learnWeightBps: 8000, fullAtShareBps: 2500, skillBps: { reasoning: 10600, tools: 10600, conversation: 9700 }, servingWorkBps: 10000, residentMemoryBps: 10000, reliabilityDeltaBps: 0,
    behaviour: { confidentErrorBps: 11000 }, character: { autonomy: 600, strategy: 400, instruction: 300, alignment: -300 },
    evidence: 'Positive reasoning or tools weight with prepared examples; 100 reviewed behaviour cases.',
    description: 'Reward finished tasks. Raises reasoning, tools and autonomy; without a red-team stage or an independent checker it learns to sound sure (+10% confident errors).' },
  { id: 'continual', name: 'Replay', researchId: 'T9', source: 'Standalone Continual recipe and SO18 replay (effective x(1 - replay/250)); existing R4C replay (replay-curriculum.ts)', mode: 'adaptation', position: 'any',
    learnWeightBps: 10000, fullAtShareBps: 10000, skillBps: {}, servingWorkBps: 10000, residentMemoryBps: 10000, reliabilityDeltaBps: 0, behaviour: {},
    character: { robustness: 400 },
    evidence: 'An Expanded capabilities report on the starting model (existing REPLAY_RULES capabilitySuiteId).',
    description: 'Rehearse what the model already knows. Falling skills lose less; learning slows.' },
  { id: 'align', name: 'Align', researchId: 'T1', source: 'Standalone SO16 post-training share and Alignment recipe (RECIPE_PROFILE Alignment x0.5); OPTIONS.md #1', mode: 'both', position: 'after-learning',
    learnWeightBps: 3500, fullAtShareBps: 3000, skillBps: {}, servingWorkBps: 10000, residentMemoryBps: 10000, reliabilityDeltaBps: 150, behaviour: {},
    character: { alignment: 1000, robustness: 400, calibration: 600, instruction: 450 },
    evidence: '100 reviewed behaviour cases (the existing reliability evidence threshold, lab-planner.ts:283).',
    description: 'Finish the model for its behaviour: reliability, response style and charter take hold here.' },
  { id: 'red-team', name: 'Red-team', researchId: 'T10', source: 'new (beyond the Standalone, docs/MODEL_AND_AI_DESIGN.md 9.1)', mode: 'both', position: 'after-learning',
    learnWeightBps: 3000, fullAtShareBps: 1500, skillBps: {}, servingWorkBps: 10000, residentMemoryBps: 10000, reliabilityDeltaBps: 0,
    behaviour: { unsafeComplianceBps: 6000, falseRefusalBps: 11500 }, character: { robustness: 800, alignment: 300 },
    evidence: '100 policy contrast pairs (POLICY_REQUIRED_PAIRS, src/content/wave11-policy.ts:9) in the corpus.',
    description: 'Attack the model and train on what breaks. Fewer unsafe answers and a sturdier model; a few more needless refusals.' },
  { id: 'compress', name: 'Distil and compress', researchId: 'T8', source: 'Standalone Distillation recipe (potential x.94, serve x.83, mem x.90; RECIPE_PROFILE Distillation)', mode: 'both', position: 'last',
    learnWeightBps: 2000, fullAtShareBps: 2000, skillBps: { all: 9400 }, servingWorkBps: 8300, residentMemoryBps: 9000, reliabilityDeltaBps: 0, behaviour: {},
    character: { robustness: -500, alignment: -300 },
    evidence: 'None beyond the run; with a teacher, the existing distillation rules (lab-planner.ts:177, 219).',
    description: 'Squeeze the finished model: cheaper to serve and smaller, a little less capable.' },
];

export const STAGE_RULES = {
  maxStages: 4, minShareBps: 1000, shareStepBps: 500, totalShareBps: 10000,
  /** Each stage after the first adds this much to the setup fee (bps of the design fee). */
  extraStageFeeBps: 500,
  /** First stage-end checkpoint is free; each further one costs this overhead (as automated checkpoints, lab-planner.ts:199). */
  extraCheckpointOverheadCUw: 250_000_000,
  /** Reinforce's confident-error penalty is cancelled by a red-team stage or an independent adaptive checker. */
  reinforcePenaltyCancelledBy: ['red-team', 'independent-verifier'] as const,
  /** Align (the post-training share, OPTIONS.md #1): reliability target +min(300, share x 5 / 100), and the
   * top-weighted skill's target +min(400, share x 12 / 100), capped at its ceiling (ties: DESIGN_DOMAINS order). */
  alignReliabilityPerShare: { numerator: 5, denominator: 100, maxBps: 300 },
  alignTopSkillPerShare: { numerator: 12, denominator: 100, maxBps: 400 },
  maxAlignShareBps: 6000,
} as const;

/** specialise at strength s (0..10000, step 500) and stage strength k:
 * focus ceiling and target x (10000 + 500 s k / 1e8); other targeted skills x (10000 - 250 s k / 1e8);
 * focus evidence need x (10000 + 1500 s / 10000). Character deltas scale by s k / 1e8.
 * At the top setting a focus skill near 80 gains about 4 points and the others lose about 2 (OPTIONS.md #2, strengthened). */
export const SPECIALISE_RULES = { focusGainBps: 500, othersLossBps: 250, evidencePerStrengthBps: 1500, stepBps: 500, maxStrengthBps: 10000 } as const;
/** continual at replay r (0..5000, step 500): learnWeight x (10000 - 4000 r / 5000) / 10000 (Standalone 1 - replay/250 at 50%);
 * a falling skill keeps (1/4) x (10000 - 2r) / 10000 of today's loss share instead of 1/4. */
export const REPLAY_RULES = { stepBps: 500, maxReplayBps: 5000, learnLossAtMaxBps: 4000, lossShareDivisor: 4 } as const;

export interface RecipeDefinition { id: RecipeId; name: string; researchId: string | null; source: string; stages: readonly StageSpec[]; schedule: LearningSchedule; adaptationStages?: readonly StageSpec[]; description: string }
/** Recipes are named stage plans for the simple view. Choosing one fills the stage list; the advanced view edits it. */
export const RECIPES: readonly RecipeDefinition[] = [
  { id: 'balanced', name: 'Balanced', researchId: null, source: 'engine.js recipes Balanced', schedule: 'even',
    stages: [{ kind: 'pretrain', shareBps: 10000 }], adaptationStages: [{ kind: 'adapt', shareBps: 10000 }],
    description: 'One stage, as today.' },
  { id: 'specialised', name: 'Specialised', researchId: 'T1', source: 'engine.js recipes Specialized (d2)', schedule: 'even',
    stages: [{ kind: 'pretrain', shareBps: 7000 }, { kind: 'specialise', shareBps: 3000, strengthBps: 5000 }],
    adaptationStages: [{ kind: 'adapt', shareBps: 7000 }, { kind: 'specialise', shareBps: 3000, strengthBps: 5000 }],
    description: 'Broad training, then push the top skill (focus = highest data weight).' },
  { id: 'alignment', name: 'Alignment', researchId: 'T1', source: 'engine.js recipes Alignment (e2)', schedule: 'even',
    stages: [{ kind: 'pretrain', shareBps: 7500 }, { kind: 'align', shareBps: 2500 }],
    adaptationStages: [{ kind: 'adapt', shareBps: 7000 }, { kind: 'align', shareBps: 3000 }],
    description: 'A quarter of the budget finishes behaviour, reliability and the charter.' },
  { id: 'distillation', name: 'Distillation', researchId: 'T8', source: 'engine.js recipes Distillation (e5)', schedule: 'even',
    stages: [{ kind: 'pretrain', shareBps: 8000 }, { kind: 'compress', shareBps: 2000 }],
    adaptationStages: [{ kind: 'adapt', shareBps: 8000 }, { kind: 'compress', shareBps: 2000 }],
    description: 'Train, then compress for cheap serving.' },
  { id: 'continual', name: 'Continual', researchId: 'T9', source: 'engine.js recipes Continual (learn2); 1.2 learn2 design part', schedule: 'even',
    stages: [{ kind: 'pretrain', shareBps: 10000 }],
    adaptationStages: [{ kind: 'adapt', shareBps: 7000 }, { kind: 'continual', shareBps: 3000, strengthBps: 2500 }],
    description: 'For improving a model: learn the new focus while rehearsing the old.' },
  { id: 'reinforced', name: 'Reinforced', researchId: 'T7', source: 'engine.js recipes Reinforced (learn3); 1.2 SPEC reinforced objective', schedule: 'even',
    stages: [{ kind: 'pretrain', shareBps: 6500 }, { kind: 'reinforce', shareBps: 2500 }, { kind: 'red-team', shareBps: 1000 }],
    adaptationStages: [{ kind: 'adapt', shareBps: 6000 }, { kind: 'reinforce', shareBps: 3000 }, { kind: 'red-team', shareBps: 1000 }],
    description: 'Reward finished tasks, then red-team the shortcuts it learned.' },
  { id: 'efficient', name: 'Efficient', researchId: 'T14', source: 'engine.js recipes Efficient (learn4: effective x1.18)', schedule: 'efficient',
    stages: [{ kind: 'pretrain', shareBps: 10000 }], adaptationStages: [{ kind: 'adapt', shareBps: 10000 }],
    description: 'One stage with the efficient schedule: more fit per CUw, a wider result range.' },
];

export interface ScheduleDefinition { id: LearningSchedule; name: string; researchId: string | null; computeRatioBps: number; finalTargetDeltaBps: number; extraVarianceBps: number; curve: string; description: string }
/** Applied inside finiteOutcome's progress p (src/modules/lab-math.ts:13) in bps of the gap. */
export const SCHEDULES: readonly ScheduleDefinition[] = [
  { id: 'even', name: 'Even', researchId: null, computeRatioBps: 10000, finalTargetDeltaBps: 0, extraVarianceBps: 0, curve: "p' = p", description: 'Gains arrive in step with work (today).' },
  { id: 'early', name: 'Early gains', researchId: 'R3', computeRatioBps: 10000, finalTargetDeltaBps: -200, extraVarianceBps: 0, curve: "p' = p x (20000 - p) / 10000", description: 'The 50% checkpoint has 75% of the gain; the final model is 2 points lower.' },
  { id: 'late', name: 'Late gains', researchId: 'R3', computeRatioBps: 10000, finalTargetDeltaBps: 150, extraVarianceBps: 0, curve: "p' = p x p / 10000", description: 'The 50% checkpoint has 25% of the gain; the final model is 1.5 points higher.' },
  { id: 'efficient', name: 'Efficient', researchId: 'T14', computeRatioBps: 11800, finalTargetDeltaBps: 0, extraVarianceBps: 200, curve: "p' = p", description: '18% more fit per CUw; results vary 2 points more.' },
];

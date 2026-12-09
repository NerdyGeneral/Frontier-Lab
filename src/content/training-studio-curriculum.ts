import type { ModelBehavior } from '../contracts/wave2-lab';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { StudioCharacterSpec, StudioCurriculumSpec, StudioRunSpec, StudioStageKind } from '../contracts/training-studio';

/* Layer 2 of the training studio, Curriculum, and the response-style dial of layer 3
 * (docs/MODEL_AND_AI_DESIGN.md sections 5.3, 5.6, 5.7 and 6.3). Stage strength
 * k = min(10000, share x 10000 / fullAtShareBps); every per-stage number is "at k = 10000".
 * A single broad stage at 10000 reproduces the design's numbers from before the studio. */

export interface StageKindDefinition {
  id: StudioStageKind;
  /** Player name in a new foundation, and in an adaptation where it differs. */
  name: string; adaptationName: string;
  researchId: string | null;
  /** The position a stage may take in the curriculum. */
  position: 'first' | 'after-learning' | 'last';
  /** Which runs may use the stage. */
  modes: readonly ModelDesignSpec['mode'][];
  /** Share of this stage's compute that counts toward compute fit. */
  learnWeightBps: number;
  fullAtShareBps: number;
  minShareBps: number; maxShareBps: number;
  description: string;
}

export const STAGE_KINDS: readonly StageKindDefinition[] = [
  { id: 'broad', name: 'Broad training', adaptationName: 'Continued training', researchId: null, position: 'first', modes: ['foundation', 'adaptation'],
    learnWeightBps: 10000, fullAtShareBps: 10000, minShareBps: 1000, maxShareBps: 10000,
    description: 'Learn every weighted skill from the data mix.' },
  { id: 'specialise', name: 'Specialize', adaptationName: 'Specialize', researchId: 'T1', position: 'after-learning', modes: ['foundation', 'adaptation'],
    learnWeightBps: 10000, fullAtShareBps: 2000, minShareBps: 1000, maxShareBps: 6000,
    description: 'Push one skill past the mix. The other weighted skills fall a little, and the focus needs more examples.' },
  { id: 'align', name: 'Align', adaptationName: 'Align', researchId: 'T1', position: 'after-learning', modes: ['foundation', 'adaptation'],
    learnWeightBps: 3500, fullAtShareBps: 3000, minShareBps: 1000, maxShareBps: 6000,
    description: 'Finish the model: raise reliability and the top skill, and earn the response style here. Less of its compute builds skills.' },
  { id: 'red-team', name: 'Red-team', adaptationName: 'Red-team', researchId: 'T10', position: 'after-learning', modes: ['foundation', 'adaptation'],
    learnWeightBps: 3000, fullAtShareBps: 1500, minShareBps: 1000, maxShareBps: 3000,
    description: 'Attack the model during training and teach it from what breaks: fewer unsafe answers, a few more unnecessary refusals. Little of its compute builds skills.' },
  { id: 'replay', name: 'Replay', adaptationName: 'Replay', researchId: 'T9', position: 'after-learning', modes: ['adaptation'],
    learnWeightBps: 10000, fullAtShareBps: 10000, minShareBps: 1000, maxShareBps: 5000,
    description: 'Rehearse what the model already knows, so a new focus does not wear down an old skill. Learning is slower.' },
  { id: 'reinforce', name: 'Reinforce', adaptationName: 'Reinforce', researchId: 'T7', position: 'after-learning', modes: ['foundation', 'adaptation'],
    learnWeightBps: 8000, fullAtShareBps: 2500, minShareBps: 1000, maxShareBps: 4000,
    description: 'Reward completed tasks. Raises reasoning and tool-use capacity, lowers conversation capacity and can increase confident errors.' },
  { id: 'compress', name: 'Distil and compress', adaptationName: 'Distil and compress', researchId: 'T8', position: 'last', modes: ['foundation', 'adaptation'],
    learnWeightBps: 2000, fullAtShareBps: 2000, minShareBps: 1000, maxShareBps: 3000,
    description: 'Finish with a model that needs less memory and is cheaper to serve. You can use a teacher to improve one skill.' },
];

/** Red-team at stage strength k (full at a 15% share): unsafe answers x (10000 - 4000k/10000), unnecessary
 * refusals x (10000 + 1500k/10000). Needs a paid policy boundary report on one of your models and
 * 100 distinct policy contrast pairs in the corpus. */
export const RED_TEAM_RULES = { unsafeReductionBps: 4000, falseRefusalIncreaseBps: 1500, requiredPolicyPairs: 100, reportSuiteId: 'policy-boundaries-1' } as const;
/** Replay at strength r (0..5000, step 500): learn weight 10000 - 4000r/5000; an adaptation loses
 * parentLossBps x (10000 - 2r)/10000 of a falling skill's drop instead of parentLossBps (a quarter).
 * Needs a paid Expanded capabilities report on the starting model. */
export const REPLAY_STAGE_RULES = { maxStrengthBps: 5000, stepBps: 500, learnWeightLossBps: 4000, parentLossBps: 2500, lossReductionPerStrength: 2, reportSuiteId: 'expanded-capabilities-1' } as const;

export const REINFORCE_RULES = {
  ceilingBps: { reasoning: 10600, tools: 10600, conversation: 9700 },
  confidentErrorBps: 11000,
  requiredBehaviorUnits: 100,
} as const;

/** Distil and compress: each round multiplies the starting model's serving work and memory again, down to
 * the floors. Skill limits stay lower for as long as the line is distilled: 3% for a full round's 17%
 * serving saving, in proportion to the saving (about 9% at the 50% floor). */
export const COMPRESS_RULES = { servingWorkBps: 8300, residentMemoryBps: 9000, minServingBps: 5000, minMemoryBps: 5000,
  ceilingLossBps: 300, ceilingLossPerSavingBps: 1700 } as const;

export const STAGE_RULES = {
  maxStages: 4, minShareBps: 1000, shareStepBps: 500, totalShareBps: 10000,
  /** Each stage after the first adds this much to the setup fee (bps of the design fee). */
  extraStageFeeBps: 500,
  /** The first stage-end checkpoint before the end is free; each further one costs this overhead. */
  extraCheckpointOverheadCUw: 250_000_000,
  /** Align: reliability target +min(300, share x 5 / 100); the top-weighted skill's target
   * +min(400, share x 12 / 100), capped at its ceiling (ties in design-domain order). */
  alignReliabilityPerShare: { numerator: 5, denominator: 100, maxBps: 300 },
  alignTopSkillPerShare: { numerator: 12, denominator: 100, maxBps: 400 },
  /** Behaviour cases an align stage needs in the corpus. */
  alignBehaviorUnits: 100,
} as const;

/** Specialise at strength s and stage strength k (sk = s x k / 10000): focus ceiling and target
 * x (10000 + 500 sk / 10000); every other weighted skill's target x (10000 - 250 sk / 10000);
 * focus evidence need x (10000 + 1500 s / 10000). Unlock: an Expanded or Advanced capabilities
 * report on one of your models scoring at least `reportScoreBps` in the focus skill. */
export const SPECIALISE_RULES = { focusGainBps: 500, othersLossBps: 250, evidencePerStrengthBps: 1500, stepBps: 500, maxStrengthBps: 10000, reportScoreBps: 5000 } as const;

/** Caution c from -10000 to 10000 in steps of 1000. c > 0: confident errors x (10000 - 6000c/10000),
 * false refusals x (10000 + 6000c/10000); c < 0: confident errors x (10000 + 5000|c|/10000), false
 * refusals x (10000 - 5500|c|/10000). The ends are the Careful and Expressive styles exactly.
 * Careful (c > 0) needs M12; expressive (c < 0) needs M13; that tier is saved as `customization.behavior`. */
export const CAUTION_RULES = {
  stepBps: 1000, maxBps: 10000,
  careful: { confidentErrorBps: -6000, falseRefusalBps: 6000 },
  expressive: { confidentErrorBps: 5000, falseRefusalBps: -5500 },
} as const satisfies { stepBps: number; maxBps: number; careful: Record<keyof ModelBehavior, number>; expressive: Record<keyof ModelBehavior, number> };

export const DEFAULT_STUDIO_CURRICULUM: StudioCurriculumSpec = { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0, teacherModelId: null }] };
export const DEFAULT_STUDIO_CHARACTER: StudioCharacterSpec = { version: 2, cautionBps: 0, charter: null };
export const DEFAULT_STUDIO_RUN: StudioRunSpec = { version: 1, checkpoints: 'midpoint', profile: 'balanced', workspace: 'standard', priority: 'normal', branch: false, overTraining: false };
/** Stage-end checkpoints need staged training; every 10% needs checkpoint automation. */
export const CHECKPOINT_SCHEDULE_RESEARCH: Readonly<Record<StudioRunSpec['checkpoints'], string | null>> = { midpoint: null, 'stage-ends': 'T1', 'every-10': 'R3' };
/** The caution each response style had before the studio: the value older saves are filled with. */
export const LEGACY_CAUTION_BPS = { balanced: 0, careful: 10000, expressive: -10000 } as const;

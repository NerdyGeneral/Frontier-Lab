import type { DesignDomain } from './model-design';
import type { ModelCustomizationEffects } from './model-customization';

/* The training studio's part of a custom design (docs/MODEL_AND_AI_DESIGN.md section 3).
 * Stage 1 ("Stages and finishing") saves the fields below; later stages add to them. Every
 * group is required on a saved design. Older saves are filled with the neutral values, which
 * reproduce the design's numbers from before the studio exactly. */

/** The architecture family, separate from the size class (decision 1). Stage 1 builds transformers only. */
export type StudioBackbone = 'transformer';
/** `broad` is "Broad training" in a new foundation and "Continued training" in an adaptation:
 * the same learning stage named by the design's mode. */
export type StudioStageKind = 'broad' | 'specialise' | 'align';
export type StudioCheckpointSchedule = 'midpoint' | 'stage-ends';

export interface StudioArchitectureSpec {
  version: 1;
  backbone: StudioBackbone;
  layers: number;
  heads: number;
  /** Context window in thousands of tokens. Its research tier is `customization.contextWindow`. */
  contextK: number;
}
export interface StudioStageSpec {
  kind: StudioStageKind;
  /** Share of the run's budget, step 500, at least 1000; all stages total 10000. */
  shareBps: number;
  /** Specialise: the skill it pushes. Null for every other kind. */
  focus: DesignDomain | null;
  /** Specialise: 0..10000 step 500. 0 for every other kind. */
  strengthBps: number;
}
export interface StudioCurriculumSpec { version: 1; stages: StudioStageSpec[] }
export interface StudioCharacterSpec {
  version: 1;
  /** Response style from -10000 (expressive) to 10000 (careful), step 1000. Its research tier is `customization.behavior`. */
  cautionBps: number;
}
/** Run choices are saved in the design (decision 8). */
export interface StudioRunSpec { version: 1; checkpoints: StudioCheckpointSchedule }

/** The architecture effects actually applied: the customization rows with the exact context
 * step, then layers and heads, composed key by key. */
export interface StudioEffects extends ModelCustomizationEffects { latencyBps: number }

/** One stage as admitted. Work boundaries are in the run's own work units; the stage at any
 * moment is a function of the run's completed work and these boundaries. */
export interface StudioStageReceipt extends StudioStageSpec {
  startWork: number;
  endWork: number;
  /** Share of this stage's compute that counts toward compute fit. */
  learnWeightBps: number;
  /** Stage strength: share relative to the share at which the stage is fully effective. */
  kBps: number;
  /** Multiplier on the evidence the focus skill needs (specialise), 10000 otherwise. */
  evidenceBps: number;
  /** Change this stage makes to each final target; it is earned as the stage completes. */
  targetDeltaBps: Record<DesignDomain, number>;
  /** Change this stage makes to the reliability target, earned as the stage completes. */
  reliabilityDeltaBps: number;
}
export interface StudioReceipt {
  version: 1;
  effects: StudioEffects;
  stages: StudioStageReceipt[];
  /** Compute that counts toward compute fit: the budget weighted by each stage's learn weight. */
  effectiveBudgetCUw: number;
}

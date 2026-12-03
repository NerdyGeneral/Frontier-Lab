import type { DesignDomain } from './model-design';
import type { ModelCustomizationEffects } from './model-customization';
import type { CharacterProfile, CharterReceipt, CharterWeights } from './studio-character';
import type { StudioExperimentUse } from './studio-experiments';

/* The training studio's part of a custom design (docs/MODEL_AND_AI_DESIGN.md section 3).
 * Stage 1 ("Stages and finishing") saves the fields below; later stages add to them. Every
 * group is required on a saved design. Older saves are filled with the neutral values, which
 * reproduce the design's numbers from before the studio exactly. */

/** The architecture family, separate from the size class (decision 1). Stage 3 adds the
 * state-space, recurrent and hybrid backbones; every design saved before it is a transformer. */
export type StudioBackbone = 'transformer' | 'state-space' | 'recurrent' | 'hybrid' | 'neuro-symbolic';
/** `broad` is "Broad training" in a new foundation and "Continued training" in an adaptation:
 * the same learning stage named by the design's mode. */
export type StudioStageKind = 'broad' | 'specialise' | 'align' | 'red-team' | 'replay' | 'reinforce' | 'compress';
export type StudioCheckpointSchedule = 'midpoint' | 'stage-ends' | 'every-10';
export type StudioLearningSchedule = 'even' | 'early' | 'late' | 'efficient';
/** Run layer (stage 2): how the lab pays for and schedules the run. */
export type StudioRunProfile = 'stable' | 'balanced' | 'ambitious';
export type StudioRunWorkspace = 'standard' | 'recompute' | 'large-batch';
export type StudioRunPriority = 'normal' | 'rush';

export interface StudioArchitectureSpec {
  version: 1;
  backbone: StudioBackbone;
  /** Share of layers that use attention: 10000 for a transformer, 0 for state-space and
   * recurrent, 1000..9000 in steps of 500 for a hybrid. */
  attentionShareBps: number;
  layers: number;
  heads: number;
  /** Context window in thousands of tokens. Its research tier is `customization.contextWindow`. */
  contextK: number;
  retrievalNative: boolean;
  transferFromModelId: string | null;
}
export interface StudioStageSpec {
  kind: StudioStageKind;
  /** Share of the run's budget, step 500, at least 1000; all stages total 10000. */
  shareBps: number;
  /** The skill to specialize in or learn from a teacher. Null otherwise. */
  focus: DesignDomain | null;
  /** Specialise: 0..10000 step 500. Replay: 0..5000 step 500. 0 for every other kind. */
  strengthBps: number;
  /** Owned teacher for a Compress stage, or null. */
  teacherModelId: string | null;
}
export interface StudioCurriculumSpec { version: 1; schedule: StudioLearningSchedule; stages: StudioStageSpec[] }
export interface StudioCharacterSpec {
  /** Version 1 preserves the admission of custom designs authorized before Stage 5. */
  version: 1 | 2;
  charter: CharterWeights | null;
  /** Response style from -10000 (expressive) to 10000 (careful), step 1000. Its research tier is `customization.behavior`. */
  cautionBps: number;
}
/** Run choices are saved in the design (decision 8). */
export interface StudioRunSpec {
  /** Version 1 keeps the original State-space coding fit for already authorized work. */
  version: 1 | 2;
  checkpoints: StudioCheckpointSchedule;
  /** Risk profile: extra work for a higher or steadier result. */
  profile: StudioRunProfile;
  /** Training workspace: memory against time. Scores do not change. */
  workspace: StudioRunWorkspace;
  /** Work request priority in the lab. One rushed run per company. */
  priority: StudioRunPriority;
  /** Continue a saved checkpoint of your own run at a discounted setup fee (an adaptation only). */
  branch: boolean;
  overTraining: boolean;
}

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
  /** Behavior multipliers earned as the stage completes. 10000 is neutral. */
  behaviorBps: { confidentErrorBps: number; falseRefusalBps: number; unsafeComplianceBps: number };
}
/** The run choices as admitted: every multiplier the run paid or earns, frozen with the plan. */
export interface StudioRunReceipt {
  /** Work multiplier of the risk profile (the extra work does not count toward compute fit). */
  profileWorkBps: number;
  /** Target bonus of the risk profile, added to every trained skill and capped at its ceiling. */
  targetBonusBps: number;
  /** Work and training-memory multipliers of the workspace. */
  workspaceWorkBps: number; workspaceMemoryBps: number;
  /** The run's work request priority in the lab (lower is granted first). */
  requestPriority: number;
  /** A branch from a saved checkpoint: the checkpoint, the share of the run left after it, and the
   * share of the full setup fee charged. Null for every other run. */
  branch: { checkpointModelId: string; remainingShareBps: number; feeShareBps: number; fullFeeCents: number } | null;
}
/** What the backbone fixed on the model when it was trained (stage 3). A later table change
 * affects only new models. Older receipts hold the values that reproduce what they did. */
export interface StudioArchitectureReceipt {
  /** Most training work one run may take in a week, or null for no limit (recurrent backbones). */
  weeklyTrainingCapCUw: number | null;
  /** Multiplier on a stateful system's memory per account. */
  sessionMemoryBps: number;
  /** Response time in bps of a standard model, read by the workload fits. */
  responseTimeBps: number;
  /** Multiplier on the lineage's confident errors. */
  confidentErrorBps: number;
  /** The context window in thousands of tokens, checked when a product turns on Extended
   * context; null only when a saved receipt had no window to copy. */
  contextK: number | null;
  /** Task bonus per long-context point that the Extended context feature gives, in bps. */
  contextFeatureBonusBps: number;
}
/** Serving and resident memory terms for a compressed lineage, frozen with each version. */
export interface StudioCompressionReceipt {
  uncompressedResidentMU: number;
  uncompressedServingWorkBps: number;
  startMemoryBps: number;
  startServingBps: number;
  endMemoryBps: number;
  endServingBps: number;
}
export type StudioBehaviorMultipliers = StudioStageReceipt['behaviorBps'];
export interface StudioCharterTerms {
  /** The earned charter on the version that entered training, if any. */
  before: CharterReceipt | null;
  beforeBehaviorBps: StudioBehaviorMultipliers;
  afterBehaviorBps: StudioBehaviorMultipliers;
  beforeServingBps: number;
  afterServingBps: number;
  /** Serving work after other design choices, before multiplying by the charter. */
  baseServingWorkBps: number;
}

/** The charter and its behavior terms carried into a paid ordinary adaptation. */
export interface StudioCharterInheritance {
  charter: CharterReceipt;
  terms: StudioCharterTerms;
}

export interface StudioTransferReceipt {
  sourceModelId: string;
  sourceFingerprint: string;
  anchorShareBps: number;
  charterShareBps: number;
  workBps: number;
  feeBps: number;
}

export interface StudioOverTrainingReceipt {
  skill: DesignDomain;
  extraWorkBps: number;
  jumpChanceBps: number;
  jumpBps: number;
  /** The completion result, or null while the extra work is still in progress. */
  resultBps: number | null;
}

export interface StudioRetrievalNativeReceipt {
  documentCapacityBps: number;
  confidentErrorBps: number;
  storeMemoryMU: number;
  upkeepStaff: number;
}

export interface StudioReceipt {
  version: 1;
  effects: StudioEffects;
  stages: StudioStageReceipt[];
  /** Compute that counts toward compute fit: the budget weighted by each stage's learn weight. */
  effectiveBudgetCUw: number;
  /** Run layer choices as admitted (stage 2). */
  run: StudioRunReceipt;
  /** Share of a falling skill's drop an adaptation keeps losing, in bps: 2500 (one quarter), less with a replay stage. */
  parentLossBps: number;
  /** The backbone's stored serving, memory, response time and training limits (stage 3). */
  architecture: StudioArchitectureReceipt;
  compression: StudioCompressionReceipt | null;
  /** The charter this model earned, and the frozen change a new run is learning. */
  charter: CharterReceipt | null;
  charterTerms: StudioCharterTerms | null;
  /** Design-only profile from the skill and behavior forecast. Older runs keep null. */
  characterForecast: CharacterProfile | null;
  characterRangeBps: number | null;
  experimental: StudioExperimentUse[];
  transfer: StudioTransferReceipt | null;
  overTraining: StudioOverTrainingReceipt | null;
  retrievalNative: StudioRetrievalNativeReceipt | null;
}

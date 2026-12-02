/**
 * Training studio: stub types for the content tables in this folder.
 * Destination: src/contracts/training-studio.ts (types) and src/content/training-studio-*.ts (tables).
 *
 * Conventions (START_HERE.md section 4): money is integer cents, rates and scores are basis points
 * (10000 = 100%), compute, work, memory and staff use RESOURCE_SCALE (1e9). Every table is a pure
 * constant. No saved record is ever compared with these tables (house rule 3, docs/ADDING_A_SYSTEM.md).
 */

/** Existing (src/contracts/model-design.ts:6, advanced-skills.ts). */
export type CoreDomain = 'conversation' | 'documents' | 'coding' | 'tools';
export type AdvancedDomain = 'reasoning' | 'longContext' | 'multimodal';
export type DesignDomain = CoreDomain | AdvancedDomain;
export type SkillBps = Record<DesignDomain, number>;
/** Existing size classes (src/contracts/model-design.ts:5). Player label: "Size class". */
export type SizeClass = 'edge' | 'compact' | 'medium' | 'large' | 'frontier';
export type StaffRole = 'research' | 'ml' | 'data' | 'infrastructure' | 'commercial' | 'hardware';

/** New. Player label: "Architecture". Separate from the size class. */
export type Backbone = 'transformer' | 'state-space' | 'recurrent' | 'hybrid' | 'neuro-symbolic';

/** The same keys as ModelCustomizationEffects (src/contracts/model-customization.ts:14-24),
 * plus latency, which AISystemEffects already carries (src/contracts/ai-systems.ts). All partial:
 * a missing key is neutral (10000, or 0 for reliabilityDeltaBps). */
export interface DesignEffects {
  skillBps?: Partial<SkillBps>;
  computeIntensityBps?: number;
  residentMemoryBps?: number;
  workspaceMemoryBps?: number;
  hardwareServingBps?: number;
  runtimeServingBps?: number;
  evidenceBps?: number;
  setupFeeBps?: number;
  reliabilityDeltaBps?: number;
  latencyBps?: number;
}

/** Multipliers on behaviour targets (bps of the lineage anchor). */
export interface BehaviourEffects {
  confidentErrorBps?: number;
  falseRefusalBps?: number;
  unsafeComplianceBps?: number;
}

/** The one set of character statistics (ids identical to release 1.4 GovernanceStat). */
export type CharacterStat =
  | 'alignment' | 'robustness' | 'corrigibility' | 'autonomy' | 'strategy'
  | 'integrity' | 'containment' | 'goalStability' | 'opacity';
export type MeasuredCharacterStat = 'alignment' | 'robustness' | 'corrigibility' | 'autonomy' | 'strategy';
/** Flat bps added to a statistic's pre-clamp value (or to an intermediate term). */
export type CharacterDeltas = Partial<Record<CharacterStat | 'instruction' | 'calibration', number>>;

/** Six principles: the Standalone's four (engine.js CHARTER_PRIORITIES) plus two new. */
export type Principle = 'oversight' | 'truth' | 'harmAvoidance' | 'helpfulness' | 'cooperation' | 'initiative';
export type CharterWeights = Record<Principle, number>; // whole numbers, step 5, sum 100

export type StageKind = 'pretrain' | 'adapt' | 'specialise' | 'reinforce' | 'continual' | 'align' | 'red-team' | 'compress';
export type RecipeId = 'balanced' | 'specialised' | 'alignment' | 'distillation' | 'continual' | 'reinforced' | 'efficient';
export type LearningSchedule = 'even' | 'early' | 'late' | 'efficient';
export type RunProfile = 'stable' | 'balanced' | 'ambitious';
export type RunWorkspace = 'standard' | 'recompute' | 'large-batch';
export type CheckpointSchedule = 'midpoint' | 'stage-ends' | 'every-10';
export type RunPriority = 'normal' | 'rush';
export type AttentionKind = 'standard' | 'grouped-query' | 'sliding-window' | 'hybrid';
export type Precision = 'full' | 'int8' | 'int4';
export type Objective = 'generalist' | 'reasoning' | 'agentic' | 'grounded' | 'multimodal';

export interface ResearchStub {
  id: string; name: string; requires: readonly string[]; feeCents: number; role: StaffRole;
  staffWeeks: number; workCUw: number; description: string;
  /** Evidence gate checked at research start (never cash alone). */
  evidence?: string;
  /** Experimental: unlocked as a prototype; trials prove it (docs/MODEL_AND_AI_DESIGN.md section 12). */
  experimental?: boolean;
}

/** AI system choices (existing, src/contracts/ai-systems.ts). */
export type SystemStub =
  | { kind: 'none' }
  | { kind: 'experts'; experts: 4 | 8 | 16; activeExperts: 1 | 2 | 4; routing: 'uniform' | 'learned' | 'balanced'; specialization: DesignDomain }
  | { kind: 'stateful'; stateSlots: 16 | 64 | 256; memory: 'fixed' | 'compressed' | 'selective'; repair: boolean }
  | { kind: 'adaptive'; maxPasses: 2 | 4 | 8; search: 'single' | 'branching'; verifier: 'self' | 'independent'; stopping: 'fixed' | 'confidence' };

export interface StageSpec {
  kind: StageKind;
  /** Share of the run's budget in bps, step 500, at least 1000; all stages sum to 10000. */
  shareBps: number;
  /** specialise: the focus skill; others ignore it. */
  focus?: DesignDomain;
  /** specialise: 0..10000 step 500. continual: replay 0..5000 step 500. */
  strengthBps?: number;
}

/** A complete studio build: every setting of the four layers. */
export interface StudioBuild {
  id: string; name: string; note: string;
  // Layer 1: architecture
  backbone: Backbone; attentionShareBps: number; sizeClass: SizeClass; parameterMillions: number;
  layers: number; heads: number; contextK: number; precision: Precision; sparsityBps: number;
  attention: AttentionKind; objective: Objective; system: SystemStub;
  // Layer 2: curriculum
  dataMix: SkillBps; stages: readonly StageSpec[]; schedule: LearningSchedule;
  // Layer 3: character
  charter: CharterWeights | null; cautionBps: number;
  // Layer 4: run
  budgetCUw: number; profile: RunProfile; workspace: RunWorkspace; checkpoints: CheckpointSchedule; priority: RunPriority;
}

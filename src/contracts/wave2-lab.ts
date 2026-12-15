import type { ResearchJobCancellation, ResearchJobStatus } from './research-job-cancellation';
import type { AdvancedScores, AdvancedTrainingReceipt } from './advanced-skills';
import type { DataPacket, GameState, ModelVersion, StaffRole } from './types';
import type { DistillationTeacher, Wave4ResearchFields, Wave4TrainingFields } from './wave4-research';
import type { DataDeduplicationReceipt, TrainingDeduplicationReceipt } from './wave6-data';
import type { AdapterTrainingReceipt } from './wave7-adapters';
import type { PlannerTrait } from './wave7-agents';
import type { FeedbackDataProvenance } from './wave10-feedback-review';
import type { ModelPolicy, PolicyDataProvenance, PolicyTrainingReceipt } from './wave11-policy';
import type { TrainingReplayReceipt } from './wave15-replay';
import type { TrainingCurriculumReceipt } from './wave17-curriculum';
import type { SyntheticDataProvenance, SyntheticTrainingReceipt } from './wave26-synthetic';

export type CapabilityDomain = keyof ModelVersion['capabilityBps'];
export type CapabilityScores = ModelVersion['capabilityBps'];
export type TrainingWorkspace = 'recompute' | 'large-batch';
export type TrainingProfile = 'stable' | 'balanced' | 'ambitious';
export type EvaluationSuiteId = import('./model-challenges').ModelChallengeSuiteId | import('./studio-character-test').StudioCharacterSuiteId | 'workload-slices-1' | 'advanced-capabilities-1' | 'basic-conversation-1' | 'expanded-capabilities-1' | 'behavior-cases-1' | 'independent-holdouts-1' | 'policy-boundaries-1' | 'frontier-capability-1';
export interface ModelBehavior { confidentErrorBps: number; falseRefusalBps: number }
export interface DataProvenanceFields {
  integrityCase?: import('./world').IntegrityDataProvenance;
  sandboxExport?: import('./sandbox-runs').SandboxExportProvenance;
  operationalLog?: import('./operational-logs').OperationalLogProvenance;
  synthetic?: SyntheticDataProvenance;
  policy?: PolicyDataProvenance;
  feedback?: FeedbackDataProvenance;
  deduplication?: DataDeduplicationReceipt;
  companyId?: string;
  catalogId?: string;
  sourceIds?: string[];
  parentPacketId?: string;
  revision?: number;
  behaviorUnits?: number;
  broadUnits?: number;
  purchaseFactId?: string;
  purchasedWeek?: number;
  /** On a revision (a packet with `parentPacketId`): quality added over the parent when it was
   * made. 0 for a cleanup revision. */
  qualityGainBps?: number;
}
export interface DataCatalogItem {
  advancedCoverageBps?: AdvancedScores;
  id: string; name: string; feeCents: number; preparationStaff: number;
  rawUnits: number; qualityBps: number; coverageBps: CapabilityScores;
  behaviorUnits: number; broadUnits: number;
  rights: DataPacket['rights'];
}
export interface TrainingRecipe {
  id: string; name: string; kind: 'adaptation' | 'foundation' | 'behavior' | 'calibration' | 'distillation' | 'planning' | 'policy' | 'synthetic';
  requiredResearch?: string; family?: ModelVersion['family']; workCUw: number;
  feeCents: number; preparationStaff: number; targets: CapabilityScores;
  relevantUnits: number; minimumBroadUnits: number; reliabilityTargetBps: number;
  description: string;
}
export interface CorpusEvidence {
  sourceIds: string[]; packetIds: string[]; distinctUnits: number; broadUnits: number;
  relevantUnits: CapabilityScores; qualityBps: CapabilityScores;
  behaviorUnits: number; behaviorQualityBps: number; rights: DataPacket['rights'];
  fingerprint: string;
}
/** Immutable admission-time recipe, targets, evidence and method choices. */
export interface TrainingPlan {
  modelDesign?: import('./model-design').ModelDesignReceipt;
  /** Ordinary adaptation can retain part of a paid charter without a new custom design. */
  inheritedCharter: import('./training-studio').StudioCharterInheritance | null;
  advanced?: AdvancedTrainingReceipt;
  /** New foundations use only their own evidence rights. Absent on historical paid runs. */
  foundationRights?: 'independent';
  /** Frozen parent scores for a continued adaptation. Omitted on historical runs. */
  parentScores?: { capabilityBps: CapabilityScores; reliabilityBps: number };
  /** A skill this run raises learns from the parent's score rather than the original starting score.
   * Set on every continued run started since the rule changed; runs already underway finish as paid. */
  learnsFromParent?: true;
  workspace?: TrainingWorkspace;
  synthetic?: SyntheticTrainingReceipt;
  curriculum?: TrainingCurriculumReceipt;
  replay?: TrainingReplayReceipt;
  policy?: PolicyTrainingReceipt;
  inheritedPolicy?: ModelPolicy;
  deduplication?: TrainingDeduplicationReceipt;
  adapter?: AdapterTrainingReceipt;
  planner?: PlannerTrait;
  recipeName: string; kind: TrainingRecipe['kind']; profile: TrainingProfile; profileApplied: boolean;
  family: ModelVersion['family']; architecture: 'dense' | 'sparse'; residentMU: number; teacher?: DistillationTeacher<import('./model-design').DesignDomain>;
  lineageId: string; identity: string; corpus: CorpusEvidence;
  targets: CapabilityScores; ceilings: CapabilityScores; savedAdjustments: CapabilityScores;
  requiredEvidence: number; reliabilityTargetBps: number;
  behaviorAnchor: ModelBehavior; behaviorTarget: ModelBehavior;
  preparationRequired: number; checkpointOverheadRequired: number;
  checkpoints: { atBps: number; overheadWork: number }[];
  methods: string[]; foundationAnchor: CapabilityScores;
  /** Update work before any cleanup saving: recipe work scaled by the profile, method,
   * architecture and workspace multipliers in force at admission. */
  nominalFocusWorkCUw: number;
  /** `nominalFocusWorkCUw` less the cleanup saving. `requiredWork` is this plus any replay
   * or curriculum work. */
  focusWorkCUw: number;
  /** Largest profile adjustment, either way, that a domain target could draw at admission. 0
   * when no profile applied. */
  varianceBps: number;
  /** Setup fee charged at admission (the `:setup` ledger fact). 0 when there was none. */
  feeCents: number;
}
export interface Wave2TrainingFields extends Wave4TrainingFields {
  plan?: TrainingPlan;
  preparationCompleted?: number;
  checkpointOverheadCompleted?: number;
  checkpointModelIds?: string[];
}
export interface EvaluationOutcome {
  usefulAnswers: number; confidentErrors: number; falseRefusals: number;
  clarifications: number; correctPolicyRefusals: number; eligibleCases: number;
}
export type BehaviorCaseOutcome = 'useful' | 'confident-error' | 'false-refusal' | 'clarification' | 'correct-policy-refusal';
export interface ResearchProject {
  temporaryCompute?: boolean;
  id: string; companyId: string; researchId: string; startedWeek: number;
  requiredWork: number; completedWork: number; requiredStaff: number; completedStaff: number;
  role: StaffRole; status: ResearchJobStatus; lastProgress: number; lastBottleneck: string;
  cancellation?: ResearchJobCancellation;
  completedWeek?: number; availableWeek?: number; assistanceStaff?: number;
  /** Entry fee charged when the project started (the `:fee` ledger fact). */
  feeCents: number;
  eraGate?: import('./research-eras').EraGateProof;
  technologyTrialId?: string;
  staffFactorBps?: number;
  staffBeforeFactor?: number;
  assistantUpgrade?: { reportId: string; week: number; capBps: number; minScienceBps: number; minControlBps: number };
}
export interface ResearchSlice extends Wave4ResearchFields {
  experiments: Record<string, import('./studio-experiments').StudioExperiment>;
  trials: Record<string, import('./studio-experiments').StudioTrial>;
  technologyTrials: Record<string, import('./technology-trials').TechnologyTrial>;
  patents: Record<string, import('./patents').Patent>;
  patentLicences: Record<string, import('./patents').PatentLicence>;
  rivalLicenses?: Record<string, import('./rival-deals').RivalResearchLicense>;
  modelResearch?: Record<string, import('./model-research').ModelResearchProject>;
  completed: string[]; active: string[];
  completedByCompany: Record<string, string[]>;
  projects: Record<string, ResearchProject>;
}
export interface ResearchViewItem {
  id: string; name: string; description: string; parentId?: string;
  era: import('./research-eras').EraId;
  lane: import('./research-eras').ResearchLaneId;
  track: import('./research-eras').TechnologyTrackId | null;
  evidence?: import('./research-eras').TechnologyEvidenceGate;
  trial?: import('./research-eras').TechnologyTrialSpec;
  implemented: boolean; status: 'locked' | 'available' | 'running' | 'paused' | 'pending' | 'complete';
  prerequisiteNames: string[]; missingPrerequisites: string[];
  feeCents: number; requiredWork: number; requiredStaff: number; role: StaffRole;
  progressBps: number; project: ResearchProject | null;
}
export type Wave2LabCommand =
  | { kind: 'buy_data'; catalogId: string }
  | { kind: 'curate_data'; packetId: string }
  | { kind: 'deduplicate_data'; packetId: string }
  | { kind: 'start_research'; idleCU?:number; researchId: string }
  | { kind: 'set_research_paused'; projectId: string; paused: boolean };

/** This type-only import keeps selector signatures easy to discover for UI clients. */
export type ResearchState = Readonly<GameState>;

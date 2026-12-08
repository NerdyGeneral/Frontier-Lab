import type { CapabilityDomain, CapabilityScores, ModelBehavior } from './wave2-lab';
import type { DesignDomain } from './model-design';
import type { JobStatus } from './wave1';
import type { CalibratedRoutingBinding, ProductRoutingMode, ProductRoutingResolution, RoutingCalibrationConfig } from './calibrated-routing';

export type ModelVariantKind = 'compression' | 'memory-format';
export type ProductEfficiencyKind = 'routing' | 'prefix-cache' | 'evidence-links';
export type SystemRolloutKind = 'run-supervisor' | 'research-assistant' | 'deduplication' | 'capacity-forecast' | 'adapter-bank' | 'action-receipts' | 'cost-accounting';

/** Immutable deployment derivative. It never inherits the source's evaluation. */
export interface ModelRuntimeVariant {
  kind: ModelVariantKind;
  applicationId: string;
  sourceModelId: string;
  servingWorkBps: number;
}
export interface ModelApplicationRun {
  id: string; companyId: string; sourceModelId: string; outputModelId: string;
  variant: ModelVariantKind; startedWeek: number;
  requiredWork: number; completedWork: number; physicalWork: number;
  requiredStaff: number; completedStaff: number;
  status: JobStatus; lastProgress: number; lastBottleneck: string; completedWeek?: number;
  /** The variant's effects fixed when the application was admitted. */
  terms: ModelVariantTerms;
}
export interface ModelVariantTerms { servingWorkBps: number; memoryBps: number; scorePenaltyBps: number }
export interface Wave4ModelFields { applicationRuns: Record<string, ModelApplicationRun> }

export interface DistillationTeacher<Domain extends DesignDomain = CapabilityDomain> {
  modelId: string; domain: Domain; scoreBps: number; studentAnchorBps: number;
  requiredWork: number; residentMU: number;
  rights: { hosted: boolean; weights: boolean };
}
export interface Wave4TrainingFields { teacherWorkCompleted?: number; teacherPhysicalWork?: number }

export interface ProductEfficiencyInstall {
  id: string; companyId: string; productId: string; kind: ProductEfficiencyKind;
  modelId: string; secondaryModelId?: string;
  /** New routes mix all seven skills. Omitted historical routes retain their saved rules. */
  routingProtocol?: 2;
  /** Required on a routing installation: the share of requests the preset routing policy sends to
   * the secondary model, taken from the policy table when the route was installed or the policy
   * was last changed. A later change to the table does not move an installed route. */
  presetShareBps?: number;
  /** Opt-in measured routing never changes the historical preset protocol. */
  calibration?: CalibratedRoutingBinding;
  calibrationFingerprint?: string;
  routingMode?: ProductRoutingMode;
  /** Evidence checks capture their installed retrieval index and immutable packet. */
  retrievalId?: string; evidencePacketId?: string;
  startedWeek: number; requiredWork: number; completedWork: number;
  requiredStaff: number; completedStaff: number;
  status: 'building' | 'ready' | 'active'; readyWeek: number | null;
  enabled: boolean; lastBottleneck: string;
  /** Cache identity is company/product/model/features/evidence scoped, with finite lifetime. */
  cacheKey?: string; warmedWeek?: number; lastServedWeek?: number;
}
export interface Wave4ProductFields { efficiencyInstalls: Record<string, ProductEfficiencyInstall> }

export interface SystemRollout {
  id: string; companyId: string; method: SystemRolloutKind;
  startedWeek: number; requiredWork: number; completedWork: number;
  requiredStaff: number; completedStaff: number;
  status: 'building' | 'ready' | 'active'; readyWeek: number | null; lastBottleneck: string;
}
export interface ResearchAssistant {
  companyId: string; modelId: string; enabled: boolean; maxAssistedFte: number;
  lastWeek: number; requestedWork: number; executedWork: number; physicalWork: number;
  reviewStaff: number; assistedStaff: number; bonusStaff: number; lastBottleneck: string;
}
export type LegacyResearchAssistantCommand = { kind: 'configure_research_assistant'; modelId: string; maxAssistedFte: number; enabled: boolean };
export interface LegacyResearchAssistantHistory {
  assistant: ResearchAssistant;
  reportId: string;
  migratedWeek: number;
}
export interface LegacyResearchAssistantQueueProof {
  companyId: string;
  issuedForWeek: number;
  payload: LegacyResearchAssistantCommand;
}
export interface Wave4ResearchFields {
  systemRollouts: Record<string, SystemRollout>;
  legacyAssistants: Record<string, LegacyResearchAssistantHistory>;
  legacyAssistantCommands: Record<string, LegacyResearchAssistantQueueProof>;
}
export type Wave4ResearchCommand =
  | { kind: 'create_model_variant'; modelId: string; variant: ModelVariantKind }
  | { kind: 'install_product_efficiency'; productId: string; method: ProductEfficiencyKind; secondaryModelId?: string; calibration?: RoutingCalibrationConfig }
  | { kind: 'set_product_efficiency_enabled'; productId: string; method: ProductEfficiencyKind; enabled: boolean }
  | { kind: 'start_system_rollout'; method: SystemRolloutKind }
  | LegacyResearchAssistantCommand;

export interface AppliedResearchView {
  applications: ModelApplicationRun[];
  variants: { id: string; name: string; kind: ModelVariantKind; sourceName: string; servingWorkBps: number; residentMU: number; evaluated: boolean }[];
  rollouts: SystemRollout[];
  researchAssistantSlot: { assignment: import('./fleet').SlotAssignment | null; receipt: import('./fleet').SlotReceipt | null };
  available: { compression: boolean; memoryFormat: boolean; routing: boolean; prefixCache: boolean; supervisor: boolean; assistant: boolean; distillation: boolean; sparse: boolean; deduplication: boolean; evidenceLinks: boolean; capacityForecast: boolean; adapterBank: boolean; actionReceipts: boolean; independentHoldouts: boolean; budgetedPlanner: boolean };
  teachers: { id: string; name: string; capabilityBps: CapabilityScores; reliabilityBps: number; transferRights: boolean }[];
}
export interface ProductEfficiencyView {
  routing: ProductEfficiencyInstall | null; prefixCache: ProductEfficiencyInstall | null;
  routingActive: boolean; cacheActive: boolean; cacheWarm: boolean;
  additionalMemoryMU: number; easyShareBps: number; cachedInputShareBps: number;
  effectiveScores: CapabilityScores; effectiveReliabilityBps: number; effectiveBehavior: ModelBehavior;
  routingResolution: ProductRoutingResolution;
  summary: string;
}

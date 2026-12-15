import type { AdvancedDomain, AdvancedScores } from './advanced-skills';
import type { ConsumerSessionProfile, ConsumerSessionHistory, ConsumerSessionUsage } from './wave18-sessions';
import type { BehaviorCaseOutcome, EvaluationOutcome, EvaluationSuiteId, ModelBehavior, Wave2TrainingFields } from './wave2-lab';
import type { MarketSegmentId, ProductFeatures, ProductKind, SegmentUsage, TokenMeter, UsageMeter, Wave2MarketFields } from './wave2-market';
import type { DataPacket, ModelVersion, ResourceUnits, StaffRole } from './types';
import type { Wave3CommerceFields } from './wave3-commerce';
import type { Wave4ModelFields, Wave4ProductFields } from './wave4-research';
import type { Wave9RehearsalFields } from './wave9-rehearsals';
import type { Wave9ReleaseFields } from './wave9-releases';
import type { Wave10FeedbackFields } from './wave10-feedback';
import type { Wave10FeedbackReviewFields } from './wave10-feedback-review';
import type { EvidenceCheckUsage } from './wave6-evidence';
import type { IndependentHoldoutAdmission, IndependentHoldoutCase, IndependentHoldoutReport } from './wave7-holdouts';
import type { PolicyHoldoutAdmission, PolicyHoldoutCase, PolicyHoldoutReport } from './wave11-policy';
import type { RuntimeGuardrailUsage, Wave12GuardrailFields } from './wave12-guardrails';
import type { Wave13AssuranceFields } from './wave13-assurance';
import type { Wave14BatchFields } from './wave14-batch';
import type { SyntheticDataFields } from './wave26-synthetic';
import type { OperationalLogFields } from './operational-logs';
import type { CanaryUsageReceipt, Wave27CanaryFields } from './wave27-canary';
import type { Wave27ApplianceFields } from './wave27-appliance';
import type { FrontierEvaluationAdmission, FrontierReportReceipt } from './research-eras';
import type { ModelHousekeepingFields } from './model-housekeeping';

export type RoleAllocation = Record<StaffRole, ResourceUnits>;
export type StaffSpecialty = 'depth' | 'breadth';
export type TeamSpecialty = 'specialist' | 'efficient';
export interface TeamCareer {
  productiveWeeks: number;
  lastProductiveWeek: number;
  /** `thresholdWeeks`: the productive weeks the specialization required when it was chosen. */
  specialty?: { path: TeamSpecialty; week: number; thresholdWeeks: number };
}
export interface StaffCareer { experience: ResourceUnits; lastEarned: ResourceUnits; earnedWeek: number; specialty?: StaffSpecialty }
export interface StaffMember { id: string; companyId: string; role: StaffRole; hiredWeek: number; readyWeek: number; assignedFte: ResourceUnits; career?: StaffCareer; scenarioStart?: boolean }
export interface WorkforceFields { passiveWorkforce?: true; teamCareers?: Partial<Record<StaffRole, TeamCareer>>; staff: Record<string, StaffMember>; founderAssignments: Record<string, RoleAllocation>; lastStaff: Record<string, { capacity: RoleAllocation; granted: RoleAllocation; founderOutput?: RoleAllocation }> }
export interface ComputeWave1Fields { lastBottleneck: string; lastReservedMemoryMU: ResourceUnits; lastGrants: { requestId: string; requestedWork: number; grantedWork: number; reason: string }[] }
export interface ModelWave1Fields {
  parentModelId?: string; trainingRunId?: string; trainingEvidenceId?: string; evaluationReportId?: string; createdWeek?: number; archived?: true;
  /** Manual shutdown of this exact version, independent of the shared snapshot's integrity. */
  offline?: true;
}
export type JobStatus = 'running' | 'paused' | 'complete';
export type LabJobStatus = JobStatus | 'cancelled';
export interface LabCancellation { commandId: string; week: number }
export const isActiveLabJob = (status: LabJobStatus): boolean => status === 'running' || status === 'paused';
export interface PreparationJob { kind?: 'prepare' | 'curate' | 'deduplicate'; sourcePacketId?: string; id: string; companyId: string; packetId: string; startedWeek: number; requiredStaff: number; completedStaff: number; status: LabJobStatus; lastProgress: number; lastBottleneck: string; completedWeek?: number; cancellation?: LabCancellation }
export interface TrainingRun extends Wave2TrainingFields { id: string; companyId: string; baseModelId: string; packetId: string; outputModelId: string; recipeId: string; startedWeek: number; requiredWork: number; completedWork: number; physicalWork: number; requiredMemory: number; status: LabJobStatus; checkpointWork: number; checkpointModelId: string | null; anchorScores: ModelVersion['capabilityBps']; anchorReliabilityBps: number; evidence: DataPacket; lastProgress: number; lastBottleneck: string; completedWeek?: number; cancellation?: LabCancellation }
export interface EvaluationRun { frontier?: FrontierEvaluationAdmission; workload?: import('./workload-evaluation').WorkloadEvaluationAdmission; challenge?: import('./model-challenges').ModelChallengeAdmission; holdout?: IndependentHoldoutAdmission; policy?: PolicyHoldoutAdmission; suiteId?: EvaluationSuiteId; id: string; companyId: string; modelId: string; startedWeek: number; requiredWork: number; completedWork: number; requiredStaff: number; completedStaff: number; status: LabJobStatus; reportId: string | null; lastProgress: number; lastBottleneck: string; completedWeek?: number; cancellation?: LabCancellation }
export interface EvaluationCase { workload?: import('./workload-evaluation').WorkloadCaseEvidence; holdout?: IndependentHoldoutCase; policy?: PolicyHoldoutCase; outcome?: BehaviorCaseOutcome; id: string; domain: keyof ModelVersion['capabilityBps'] | AdvancedDomain; difficultyBps: number; passed: boolean }
export interface EvaluationReport { frontier?: FrontierReportReceipt; workload?: import('./workload-evaluation').WorkloadEvaluationReceipt; challenge?: import('./model-challenges').ModelChallengeReceipt; advancedCapabilities?: AdvancedScores; holdout?: IndependentHoldoutReport; policy?: PolicyHoldoutReport; suiteId?: EvaluationSuiteId; outcomes?: EvaluationOutcome; scenarioStart?: boolean; id: string; companyId: string; modelId: string; week: number; heldOut: true; capabilityBps: ModelVersion['capabilityBps']; reliabilityBps: number; cases: EvaluationCase[]; passedCases: number; basicChatEligible: boolean }
export interface ModelSlice extends Wave4ModelFields, ModelHousekeepingFields { developmentPlanArchive: Record<string, import('./development-plans').DevelopmentPlanArchive>; developmentPlans: Record<string, import('./development-plans').DevelopmentPlan>; versions: Record<string, ModelVersion>; trainingRuns: Record<string, TrainingRun>; evaluationRuns: Record<string, EvaluationRun>; reports: Record<string, EvaluationReport>; characterTests: Record<string, import('./studio-character-test').CharacterTestRecord>; studioModelExperiments: Record<string, import('./studio-model-experiments').StudioModelExperimentRun>; sandboxRuns: Record<string, import('./sandbox-runs').SandboxRun> }
export interface DataSlice extends Wave10FeedbackFields, Wave10FeedbackReviewFields, SyntheticDataFields, OperationalLogFields { packets: Record<string, DataPacket>; preparationJobs: Record<string, PreparationJob> }
export interface StarterTerms { weeklyPriceCents: number; allowance: number; overageCents?: number }
export interface TierPolicy {
  compactModelId: string | null;
  starterOnCompact: boolean;
  fallback: boolean;
  throttlePercent: 0 | 25 | 50;
  protectPro: boolean;
}
export interface TierResult {
  modelId: string; accounts: number; requests: number; served: number; fulfillmentBps: number;
  billedCents: number; creditsCents: number;
}
export interface PlanUsage {
  service?: { wanted: number; included: number; optional: number; qualityBps: number; primaryQualityBps: number; workSaved: number };
  starter: TierResult; pro: TierResult; fallback: boolean;
  throttled: number; overageRequests: number; overageCents: number; satisfactionBps: number;
}
export interface StarterBill { accounts: number; grossCents: number; rateLimitedRequests: number }
export interface ProductOffer { directive?:import('./strategy').Directive; cutPercent?:number; position?: import('./strategy').Position; lastPriceCutWeek?: number; transition?: import('./strategy').Transition; winBackWeek?: number; tierPolicy?: TierPolicy; trialLimit?: number; starter?: StarterTerms; proInviteStart?: number; planInvitation?: { target: 'starter' | 'pro'; week: number }; workload?: import('./product-workloads').ProductWorkloadReceipt; retiredWeek?: number; strategy?: import('./strategic-variety').ProductStrategy; sessionProfile?: ConsumerSessionProfile; publicModelId?: string; id: string; companyId: string; name: string; kind: ProductKind; features?: ProductFeatures; deploymentId: string; contractId: string; status: 'deploying' | 'active' | 'paused'; createdWeek: number }
export interface Deployment { scenarioStart?: boolean; id: string; companyId: string; productId: string; modelId: string; status: 'building' | 'ready' | 'active'; startedWeek: number; requiredStaff: number; completedStaff: number; readyWeek: number | null; lastBottleneck: string }
export interface ConsumerContract { tokenBillRemainder?: number; id: string; companyId: string; productId: string; weeklyPriceCents: number; allowance: number; creditBps: number; effectiveWeek: number }
/** `meter` is present on every usage except a canary week, whose receipt (`canary`) keeps the meters of both arms. */
export interface WeeklyUsage { plans?: PlanUsage; starterBill?: StarterBill; meter?: UsageMeter; workload?: import('./product-workloads').ProductWorkloadUsage; canary?: CanaryUsageReceipt; consumerSessions?: ConsumerSessionUsage; guardrail?: RuntimeGuardrailUsage; evidence?: EvidenceCheckUsage; behavior?: ModelBehavior; segments?: SegmentUsage[]; tokens?: TokenMeter; week: number; productId: string; paidAccounts: number; trialAccounts: number; requestedWork: number; executedWork: number; paidRequestedWork: number; paidExecutedWork: number; trialRequestedWork: number; trialExecutedWork: number; exchanges: number; fulfillmentBps: number; errorBps: number; trialCompletedIds: string[]; grossBillCents: number; creditsCents: number; billedCents: number }
export interface Invoice { billing?: 'subscription' | 'tokens'; inputTokens?: number; outputTokens?: number; id: string; companyId: string; productId: string; contractId: string; week: number; accounts: number; grossCents: number; creditsCents: number; amountCents: number }
export interface StudioNativeStoreWeek { productId: string; modelId: string; companyId: string; week: number; requiredStaff: number; grantedStaff: number }
export interface ProductsSlice extends Wave27CanaryFields, Wave27ApplianceFields, Wave14BatchFields, Wave13AssuranceFields, Wave12GuardrailFields, Wave3CommerceFields, Wave4ProductFields, Wave9RehearsalFields, Wave9ReleaseFields { expansion?: import('./expansion').Expansion; strategy?: import('./strategy').CompanyStrategy; operatingRules?: import('./operations').CapacityPolicy; activeIds: string[]; offers: Record<string, ProductOffer>; deployments: Record<string, Deployment>; contracts: Record<string, ConsumerContract>; lastUsage: Record<string, WeeklyUsage>; invoices: Invoice[]; studioNativeStores: Record<string, StudioNativeStoreWeek> }
export interface TrialBatch { winBack?: true; segmentId?: MarketSegmentId; workPerAccount: number; id: string; companyId: string; productId: string; count: number; createdWeek: number; activeWeek: number; expiresWeek: number; workCompleted: number; requiredWork: number }
export interface CustomerCohort { /** Survivor-weighted tenure in hundredths of a week, capped at one year. */ tenure?: number; starter?: StarterTerms; sessionHistory?: ConsumerSessionHistory; segmentId?: MarketSegmentId; renewalWeek?: number; breachWeeks?: number; id: string; companyId: string; productId: string; contractId: string; count: number; activeWeek: number }
export interface MarketsSlice extends Wave2MarketFields {
  audience?: Record<string, import('./operations').AudienceWeek>;
  movements?: Record<string, import('./offer-results').OfferMovement>;
  reviews?: import('./offer-results').OfferReview[];
  priceReviews?: Record<string, import('./offer-results').PriceReview>;
  opportunityCalendar?: import('./market-dynamics').MarketOpportunityCalendar; payingConsumers: number; waitlistRemaining: number; activeRivalIds: string[]; trials: TrialBatch[]; cohorts: CustomerCohort[]; trustBps: number; acquisitionCarry: number; conversionCarry: number; churnCarry: number; reachCarry: number; nextTrialId: number; lastGained: number; lastLost: number; lastTrialCount: number; lastExplanation: string }
export interface FirstSaleContent { minConversationBps: number; minReliabilityBps: number; defaultPriceCents: number; defaultAllowance: number; population: number; weeklyReach: number; reachPerCommercialFte: number; shoppingBps: number; conversionBps: number; churnBps: number; trialWork: number; exchangeWork: number; sessionMemory: number; servingHeadroomBps: number; deploymentStaff: number; trainingMemory: number; trainingWorkPerMl: number; trainingTargetsBps: ModelVersion['capabilityBps']; minPriceCents: number; maxPriceCents: number; minAllowance: number; maxAllowance: number; maxCloudCU: number }
export interface CommandQuote { upfrontCostCents: number; weeklyCostDeltaCents: number; summary: string; payoffAfterBills?: true }
export interface GameView { weeklyBaseCostCents: number; operatingSurplusCents: number; reservedCashCents: number; availableCashCents: number; runwayWeeks: number | null; payrollCents: number; cloudRentCents: number; nextMilestone: { title: string; detail: string }; progress: { dataReady: boolean; trained: boolean; evaluated: boolean; deployed: boolean; firstSale: boolean }; workforce: { capacity: RoleAllocation; granted: RoleAllocation; ready: number; onboarding: number }; labJobs: { id: string; title: string; status: LabJobStatus; progressBps: number; detail: string; bottleneck: string }[]; trainedModels: ModelVersion[]; evaluatedModels: ModelVersion[]; activeProduct: ProductOffer | null; activeContract: ConsumerContract | null; usage: WeeklyUsage | null; trainingForecastWeeks: number | null; memoryInUse: number }

import type { FacilityTariffFields } from './wave28-tariffs';
import type { MarketSegmentId, ProductFeatures, ProductKind } from './wave2-market';
import type { ReleaseConfiguration } from './wave9-rehearsals';

/** Exact paid evidence for one immutable model/runtime, shared by public and private releases. */
export interface EvaluatedReleaseIdentity {
  modelId: string; modelFingerprint: string; capabilityReportId: string; policyReportId: string | null;
  runtimeSourceModelId: string | null; runtimeFingerprint: string | null;
  rights: { hosted: boolean; weights: boolean };
}
export interface CanaryOptions { releaseId: string; shareBps: 100 | 500 | 1000; sampleFloor: number; budgetCUw: number }
export type CanaryCommand =
  | ({ kind: 'start_release_canary' } & CanaryOptions)
  | { kind: 'stop_release_canary'; canaryId: string };
export type CanaryStatus = 'scheduled' | 'collecting' | 'qualified' | 'stopped' | 'promoted';
export type CanaryStopCode = 'manual' | 'regression' | 'severe-incident' | 'headroom' | 'budget' | 'insufficient-sample' | 'configuration' | 'arrears';
export interface CanaryOutcomes { useful: number; confidentError: number; falseRefusal: number; clarification: number }
export interface CanarySegmentReceipt {
  segmentId: MarketSegmentId; accounts: number; requestedRequests: number; executedRequests: number;
  technicalErrorBps: number; outcomes: CanaryOutcomes;
}
export interface CanaryCohortReceipt extends FacilityTariffFields {
  modelId: string; requestId: string; requestedRequests: number; executedRequests: number;
  requestedWorkCUw: number; effectiveWorkCUw: number; physicalWorkCUw: number; requiredMemoryMU: number; grantedMemoryMU: number;
  poolId: string | null; hardwareId: string | null; ownership: 'cloud' | 'owned' | null; multiplierBps: number; rateCentsPerCUw: number;
  /** Existing compute tariff attribution; never a second expense or customer invoice. */
  attributedComputeCents: number; ownedVariableCostCents: number;
  inputTokens: number; outputTokens: number; internalTokens: number;
  fulfillmentBps: number; errorBps: number; confidentErrorBps: number; falseRefusalBps: number;
  outcomes: CanaryOutcomes; segments: CanarySegmentReceipt[];
}
/** One observation of disjoint paid requests. Trial work stays with the incumbent. */
export interface CanaryUsageReceipt {
  starterBill?: import('./wave1').StarterBill;
  protocol: 'release-canary-1'; canaryId: string; week: number; evidenceKey: string;
  shareBps: 100 | 500 | 1000; eligibleRequests: number; candidateBudgetBeforeCUw: number;
  incumbent: CanaryCohortReceipt; candidate: CanaryCohortReceipt;
  trialRequestedWorkCUw: number; trialExecutedWorkCUw: number; trialPhysicalWorkCUw: number;
  /** Full source request proof includes its paid cohort and unchanged trials. */
  sourceRequestedWorkCUw: number; sourceEffectiveWorkCUw: number; sourcePhysicalWorkCUw: number;
  trialCompletedIds: string[];
  paidAccounts: number; trialAccounts: number;
  grossBillCents: number; creditsCents: number; billedCents: number; billCarryIn: number; billCarryOut: number;
}
/** Per-request work, session memory and tokens of one model under the canary's features, as
 * metered when the canary started. */
export interface CanaryRequestMeter { work: number; sessionMemory: number; inputTokens: number; outputTokens: number; internalTokens: number }
/** The stop and qualification thresholds a canary started with. A running canary finishes under
 * them, and a finished one is judged by them, whatever the rules say later. */
export interface CanaryThresholds {
  regressionBps: number; maximumCostRatioBps: number; minimumFulfillmentBps: number;
  severeConfidentErrorBps: number; severeMinimumSamples: number; maximumObservations: number;
}
/** What the automatic rule decided after one observation, and the numbers it read. The display
 * message is derived from these and is never stored here or compared. */
export interface CanaryRecordedDecision {
  status: 'collecting' | 'qualified' | 'stopped';
  /** An automatic stop reason; null unless stopped. */
  code: 'regression' | 'severe-incident' | 'headroom' | 'budget' | 'insufficient-sample' | null;
  severity: 'notice' | 'major' | 'severe';
  /** Cumulative cohort comparison after this observation. */
  assessment: CanaryAssessment;
  /** Request fulfillment of the candidate cohort and service of the incumbent this week. */
  candidateFulfillmentBps: number; incumbentServiceBps: number;
  /** Candidate allowance left after this observation. */
  remainingBudgetCUw: number;
}
export interface CanaryObservation extends CanaryUsageReceipt { decision: CanaryRecordedDecision }
export interface CanaryIncident {
  id: string; week: number; code: CanaryStopCode; severity: 'notice' | 'major' | 'severe';
  productId: string; modelId: string; deploymentId: string;
  candidateSamples: number; incumbentSamples: number; sampleFloor: number;
  message: string; restoredRoutingWeek: number;
}
export interface CanaryRelease {
  id: string; startCommandId: string; companyId: string; productId: string; releaseId: string;
  sourceDeploymentId: string; sourceModelId: string; candidateModelId: string;
  source: EvaluatedReleaseIdentity; candidate: EvaluatedReleaseIdentity;
  configuration: ReleaseConfiguration; configurationFingerprint: string;
  productKind: ProductKind; features: ProductFeatures; priceCents: number; allowance: number;
  evidenceKey: string; shareBps: 100 | 500 | 1000; sampleFloor: number; budgetCUw: number;
  /** Request meters of the incumbent and candidate, and the API token prices, as of the start. */
  meter: { source: CanaryRequestMeter; candidate: CanaryRequestMeter };
  prices: { inputCentsPerMillion: number; outputCentsPerMillion: number };
  qualificationThresholds: CanaryThresholds;
  startedWeek: number; availableWeek: number; status: CanaryStatus;
  qualifiedWeek: number | null; stoppedWeek: number | null; stopCommandId: string | null; stopCode: CanaryStopCode | null;
  promotedWeek: number | null; consumedWorkCUw: number;
  observations: CanaryObservation[]; incident: CanaryIncident | null;
  lastMessage: string;
}
export interface Wave27CanaryFields { canaryReleases?: Record<string, CanaryRelease> }
export interface CanaryReleaseChoice {
  releaseId: string; productId: string; productName: string; sourceModelId: string; sourceName: string;
  candidateModelId: string; candidateName: string; eligible: boolean; reason: string | null;
}
export interface CanaryViewRecord extends CanaryRelease {
  productName: string; sourceName: string; candidateName: string;
  activeShareBps: number; remainingBudgetCUw: number; candidateSamples: number; incumbentSamples: number;
  latest: CanaryObservation | null; canStop: boolean; canPromote: boolean; promotionReason: string | null;
  assessment: CanaryAssessment;
}
export interface CanaryAssessment {
  candidateSamples: number; incumbentSamples: number; sufficient: boolean;
  candidateUsefulBps: number; incumbentUsefulBps: number;
  candidateConfidentErrorBps: number; incumbentConfidentErrorBps: number;
  candidateFalseRefusalBps: number; incumbentFalseRefusalBps: number;
  costRatioBps: number | null;
}
export interface CanaryView {
  researched: boolean; researchReason: string | null;
  releases: CanaryReleaseChoice[]; canaries: CanaryViewRecord[]; incidents: CanaryIncident[];
  rules: { setupFeeCents: number; shares: readonly (100 | 500 | 1000)[]; minimumSample: number; maximumSample: number; maximumBudgetCUw: number; maximumObservations: number; regressionBps: number; maximumCostRatioBps: number; minimumFulfillmentBps: number };
}

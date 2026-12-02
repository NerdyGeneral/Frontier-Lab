import type { ProductFeatures, ProductKind } from './wave2-market';
import type { ProductWorkloadId } from './product-workloads';
import type { WorkloadSliceId } from './workload-evaluation';

export type ProductRoutingMode = 'preset' | 'calibrated';

export interface RoutingCalibrationConfig {
  primaryReportId: string;
  secondaryReportId: string;
  qualityFloorBps: number;
}

/** Protocol 1 measures ordinary single-request text, not persistent sessions or
 * feature-enabled work. The complete context is frozen even when unsupported. */
export interface RoutingWorkloadContext {
  productKind: ProductKind;
  features: ProductFeatures;
  workloadId: ProductWorkloadId | null;
  sessionProfile: string | null;
  retrievalId: string | null;
}

export interface CalibratedSliceDecision {
  sliceId: WorkloadSliceId;
  weightBps: number;
  route: 'primary' | 'secondary';
}

/** Paid installation inputs. A new floor or evidence pair needs a new rollout. */
export interface CalibratedRoutingBinding extends RoutingCalibrationConfig {
  protocol: 1;
  primaryModelId: string;
  secondaryModelId: string;
  primaryModelFingerprint: string;
  secondaryModelFingerprint: string;
  evidenceFingerprint: string;
  context: RoutingWorkloadContext;
  slices: CalibratedSliceDecision[];
}

export interface RoutingMeasurements {
  usefulAnswerBps: number;
  technicalErrorBps: number;
  confidentErrorBps: number;
  falseRefusalBps: number;
  clarificationBps: number;
  /** Paired slice work ratios applied to the unchanged ordinary request meter. */
  modelWorkPerRequest: number;
  /** Absolute inference work of this fixed test's selected slice. */
  measuredModelWorkPerRequest: number;
  inputWorkPerRequest: number;
  inputTokens: number;
  outputTokens: number;
  internalTokens: number;
}

export interface CalibratedRoutingSlice extends CalibratedSliceDecision {
  primaryQualityBps: number;
  primaryLowerBoundBps: number;
  secondaryQualityBps: number;
  secondaryLowerBoundBps: number;
  chosenLowerBoundBps: number;
  meetsFloor: boolean;
  usefulAnswerBps: number;
  technicalErrorBps: number;
  confidentErrorBps: number;
  falseRefusalBps: number;
  clarificationBps: number;
  modelWorkPerRequest: number;
  measuredModelWorkPerRequest: number;
  inputWorkPerRequest: number;
  reason: string;
}

export interface ProductRoutingResolution {
  mode: 'none' | ProductRoutingMode;
  status: 'none' | 'preset' | 'calibrated' | 'fallback';
  secondaryModelId: string | null;
  secondaryShareBps: number;
  /** Includes fallback primary slices that also miss the requested floor. */
  unmetFloorShareBps: number;
  /** Includes exact evidence and slice mapping, not merely the aggregate share. */
  fingerprint: string | null;
  fallbackReason: string | null;
  calibration: CalibratedRoutingBinding | null;
  slices: CalibratedRoutingSlice[];
  measurements: RoutingMeasurements | null;
  primaryMeasurements: RoutingMeasurements | null;
}

export interface CalibratedRoutingPreview extends ProductRoutingResolution {
  valid: boolean;
  reason: string | null;
  workPerRequest: number | null;
  primaryWorkPerRequest: number | null;
  residentMemoryMU: number;
  primaryService: RoutingServiceProjection | null;
  projectedService: RoutingServiceProjection | null;
}

export interface RoutingServiceProjection {
  technicalErrorBps: number;
  usefulAnswerBps: number;
  confidentErrorBps: number;
  falseRefusalBps: number;
}

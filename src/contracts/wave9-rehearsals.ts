import type { FacilityTariffFields } from './wave28-tariffs';
import type { ProductFeatures, ProductKind } from './wave2-market';
import type { RuntimeGuardrailConfiguration } from './wave12-guardrails';
import type { RoutingPolicy } from './strategic-variety';

export type Wave9RehearsalCommand =
  /** `autoAdvance: true` is a safe rollout: once the rehearsal passes, the lab prepares the
   * switch, runs a live test when it can and switches, each step as its ordinary command. */
  | { kind: 'start_release_rehearsal'; productId: string; candidateModelId: string; autoAdvance?: boolean }
  | { kind: 'set_release_rehearsal_paused'; rehearsalId: string; paused: boolean };

/** Settings are captured once; changes can make old evidence stale without rewriting it. */
export interface ReleaseConfiguration {
  workload?: import('./product-workloads').ProductWorkloadReceipt;
  /** Balanced remains omitted so historical configuration fingerprints are stable. */
  routingPolicy?: RoutingPolicy;
  guardrail?: RuntimeGuardrailConfiguration;
  productKind: ProductKind;
  features: ProductFeatures;
  contractId: string;
  allowance: number;
  retrieval: { id: string; packetId: string; readyWeek: number | null } | null;
  efficiency: { id: string; kind: string; modelId: string; secondaryModelId: string | null; routingProtocol?: 2;
    calibration?: import('./calibrated-routing').CalibratedRoutingBinding;
    routingMode?: import('./calibrated-routing').ProductRoutingMode;
    calibrationContext?: import('./calibrated-routing').RoutingWorkloadContext;
    retrievalId: string | null; evidencePacketId: string | null; enabled: boolean; readyWeek: number | null }[];
}

/** Every review case represents the same fixed number of standard exchanges. */
export interface ReleaseRehearsalOutcomes {
  cases: number;
  useful: number;
  confidentError: number;
  falseRefusal: number;
  clarification: number;
  technicalErrorBps: number;
}

/** Compact actual-grant totals, grouped by hardware conversion and authored tariff. */
export interface RehearsalWorkReceipt extends FacilityTariffFields {
  hardwareId: string;
  ownership: 'cloud' | 'owned';
  multiplierBps: number;
  rateCentsPerCUw: number;
  physicalCUw: number;
  effectiveCUw: number;
  /** Sum(physical * multiplier - executed * 10000), including integer rounding. */
  conversionRemainder: number;
  grants: number;
  firstWeek: number;
  lastWeek: number;
}

export interface RehearsalLatestGrant {
  week: number;
  poolId: string;
  receiptKey: string;
  remainingBefore: number;
  physicalCUw: number;
  effectiveCUw: number;
  memoryMU: number;
}

export interface ReleaseRehearsalArm {
  modelId: string;
  modelFingerprint: string;
  capabilityReportId: string;
  requiredWork: number;
  completedWork: number;
  memoryMU: number;
  physicalWork: number;
  workReceipts: Record<string, RehearsalWorkReceipt>;
  latestGrant: RehearsalLatestGrant | null;
  outcomes: ReleaseRehearsalOutcomes | null;
}

export interface ReleaseRehearsal {
  id: string;
  companyId: string;
  productId: string;
  protocol: 'release-rehearsal-1';
  sourceDeploymentId: string;
  sourceModelId: string;
  candidateModelId: string;
  configuration: ReleaseConfiguration;
  configurationFingerprint: string;
  evidenceKey: string;
  status: 'running' | 'ready' | 'complete';
  paused: boolean;
  startedWeek: number;
  completedWeek: number | null;
  availableWeek: number | null;
  requiredStaff: number;
  completedStaff: number;
  lastStaffWeek: number | null;
  latestReview: { week: number; remainingBefore: number; grantedStaff: number } | null;
  arms: { source: ReleaseRehearsalArm; candidate: ReleaseRehearsalArm };
  lastBottleneck: string;
  /** Chosen when the comparison started: a safe rollout carries itself from rehearsal to live
   * test to switch (see src/core/safe-rollout.ts). False for a comparison started on its own
   * and for every comparison saved before alpha.16. */
  autoAdvance: boolean;
}

export interface Wave9RehearsalFields {
  /** Omitted until used, preserving the representation of earlier companies. */
  releaseRehearsals?: Record<string, ReleaseRehearsal>;
}

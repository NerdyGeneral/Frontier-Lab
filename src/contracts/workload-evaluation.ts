import type { CapabilityDomain } from './wave2-lab';

export type WorkloadDifficulty = 'routine' | 'demanding';
export type WorkloadSliceId = `${CapabilityDomain}-${WorkloadDifficulty}`;

/** Fixed authored workload evidence; this is not a population confidence interval. */
export interface WorkloadSliceMeasurement {
  id: WorkloadSliceId;
  domain: CapabilityDomain;
  difficulty: WorkloadDifficulty;
  sampleCount: number;
  actualSuccesses: number;
  technicalErrors: number;
  usefulAnswers: number;
  confidentErrors: number;
  falseRefusals: number;
  clarifications: number;
  qualityBps: number;
  /** Useful-answer score after the authored two-case safety reserve. */
  qualityLowerBoundBps: number;
  inputWorkPerRequest: number;
  servingWorkPerRequest: number;
}

export interface WorkloadEvaluationAdmission {
  protocol: 1;
  suiteId: 'workload-slices-1';
  evidenceFingerprint: string;
  modelFingerprint: string;
  /** The candidate's stored identity (`ModelVersion.identityFingerprint`) at admission. */
  identityFingerprint: string;
  baselineReportId: string;
  admittedWeek: number;
}

export interface WorkloadEvaluationReceipt extends WorkloadEvaluationAdmission {
  totalCases: number;
  minimumCasesPerSlice: number;
  safetyReserveCases: number;
  slices: WorkloadSliceMeasurement[];
}

export interface WorkloadCaseEvidence {
  sliceId: WorkloadSliceId;
  /** Correct underlying task result before the model's refusal behavior. */
  actualSuccess: boolean;
}

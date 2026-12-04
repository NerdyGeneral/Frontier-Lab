import type { ResearchJobCancellation, ResearchJobStatus } from './research-job-cancellation';
import type { DesignDomain } from './model-design';
import type { StaffRole, WorkRequest } from './types';

export type StudioExperimentId = 'T5' | 'T12' | 'T16';
export type StudioExperimentOutcome = 'strong' | 'as-forecast' | 'weak';
export type StudioExperimentStatus = 'prototype' | 'failed' | 'proven';
export type StudioTrialMethod = 'pilot' | 'controlled' | 'replication';

/** What this model actually received when its experimental design was admitted. */
export interface StudioExperimentUse {
  researchId: StudioExperimentId;
  metric: DesignDomain;
  scaleBps: number;
  proven: boolean;
  thresholdBps: number;
}

export interface StudioExperiment {
  researchId: StudioExperimentId;
  companyId: string;
  outcome: StudioExperimentOutcome;
  outcomeWeightsBps: { strong: number; asForecast: number };
  outcomeScaleBps: number;
  failureScaleBps: number;
  status: StudioExperimentStatus;
  drawnWeek: number;
  failedWeek: number | null;
  failureSource: string | null;
  failureTerms: { behaviorUnits: number; qualityBps: number; staffDiscountBps: number };
  discount: { projectId: string; requiredStaffBeforeDiscount: number } | null;
  provenWeek: number | null;
  trialIds: string[];
}

export type StudioExperimentCommand =
  | { kind: 'start_technology_trial'; researchId: string; modelId: string; method: StudioTrialMethod }
  | { kind: 'set_technology_trial_paused'; trialId: string; paused: boolean }
  | { kind: 'abandon_studio_experiment'; researchId: StudioExperimentId };

export interface StudioTrialResult {
  observedBps: number;
  lowerBps: number;
  outcome: 'accepted' | 'inconclusive' | 'negative';
  accepted: boolean;
}

export interface StudioTrial {
  id: string;
  commandId: string;
  companyId: string;
  researchId: StudioExperimentId;
  modelId: string;
  modelFingerprint: string;
  baselineReportId: string;
  metric: DesignDomain;
  method: StudioTrialMethod;
  thresholdBps: number;
  expectedBps: number;
  uncertaintyBps: number;
  feeCents: number;
  role: StaffRole;
  requiredWork: number;
  requiredStaff: number;
  memoryMU: number;
  executionHints: Pick<WorkRequest, 'modelArchitecture' | 'modelFamily' | 'requiresFastFabric'>;
  completedWork: number;
  physicalWork: number;
  completedStaff: number;
  assistanceStaff: number;
  startedWeek: number;
  status: ResearchJobStatus;
  cancellation?: ResearchJobCancellation;
  completedWeek: number | null;
  availableWeek: number | null;
  drawKey: string;
  result: StudioTrialResult | null;
  lastProgress: number;
  lastBottleneck: string;
}

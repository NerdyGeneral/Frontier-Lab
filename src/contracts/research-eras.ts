import type { DesignDomain } from './model-design';
import type { ResearchDefinition } from './types';

export type EraId = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type TechnologyTrackId = 'arch' | 'learn' | 'reason' | 'memory' | 'vision' | 'verify' | 'hardware' | 'energy' | 'auto' | 'frontier' | 'planet';
export type ResearchLaneId = 'data' | 'evaluation' | 'models' | 'agents' | 'operations';
export type ReleaseId = '1.2' | '1.3' | '1.4' | '1.5' | '1.6' | '1.7';
export type HardwareTierId = 'H2' | 'H3' | 'H4' | 'H5' | 'H6' | 'H7';

export type TechnologyEffect =
  | { kind: 'design-option'; field: 'contextK' | 'stateSlots' | 'maxPasses'; value: number }
  | { kind: 'design-option'; field: 'familyMaxMillions'; family: 'frontier'; value: number }
  | { kind: 'design-modifier'; servingWorkBps?: number; residentMemoryBps?: number; computeEfficiencyBps?: number; capacityBonusBps?: number;
      reliabilityFailureBps?: number; evidenceBps?: number; checkpointOverheadBps?: number; reasoningCeilingDeltaBps?: number }
  | { kind: 'system-metric'; when: 'adaptive' | 'stateful'; verifiedDeltaBps?: number; retentionDeltaBps?: number; sessionMemoryBps?: number }
  | { kind: 'report-bonus'; controlDeltaBps?: number; methodBonus?: { bps: number; when: 'adaptation-mode' | 'reinforce-stage' } }
  | { kind: 'data'; catalogIds?: readonly string[]; purchaseQualityDeltaBps?: number; purchaseQualityWhen?: 'multimodal-coverage-5000'; preparationStaffBps?: number }
  | { kind: 'research-throughput'; researchStaffBps?: number; trialWorkBps?: number; trialNoiseBps?: number }
  | { kind: 'evaluation-suite'; suiteId: 'frontier-capability-1' }
  | { kind: 'hardware-tier'; tier: HardwareTierId; fabricCrossRackBps?: number }
  | { kind: 'assistant-upgrade'; maxBonusBps: number; minScienceBps: number; minControlBps: number }
  | { kind: 'era-gate'; opensEra: EraId }
  | { kind: 'inert'; until: ReleaseId; standaloneKey: string; text: string };

export interface TechnologyEvidenceGate {
  report?: { suiteId: 'frontier-capability-1'; minAverageBps: number; qualified: boolean; eraSized: EraId | null };
  hardwareTier?: HardwareTierId;
}

export interface TechnologyTrialSpec {
  metric: DesignDomain;
  thresholdBps: number;
  baseFeeCents: number;
  /** Unscaled authored trial points, distinct from a discovery's workCUw. */
  baseWork: number;
}

export interface TechnologyDefinition extends ResearchDefinition {
  era: EraId;
  track: TechnologyTrackId;
  lane: ResearchLaneId;
  standaloneId: string;
  effects: readonly TechnologyEffect[];
  evidence?: TechnologyEvidenceGate;
  trial?: TechnologyTrialSpec;
  arrives: ReleaseId;
  consortiumEligible: boolean;
}

export interface EraGateProof {
  reportId: string;
  averageBps: number;
  thresholdBps: number;
  eraSized: 0 | EraId;
  tier: HardwareTierId | null;
  tierLocation: string | null;
  tierCU: number;
}

export type FrontierSkills = Record<DesignDomain, number>;

export interface FrontierReportReceipt {
  protocol: 1;
  modelFingerprint: string;
  dimensions: [number, number, number, number, number, number, number, number];
  averageBps: number;
  qualified: boolean;
  eraSized: 0 | EraId;
  design: { parameterMillions: number | null; contextWindow: string | null; architectureIds: string[] };
}

export interface FrontierEvaluationAdmission {
  protocol: 1;
  baselineReportId: string;
  modelFingerprint: string;
  design: FrontierReportReceipt['design'];
  eraSized: 0 | EraId;
  skills: FrontierSkills;
  verifiedBps: number;
  retentionBps: number;
  confidentErrorBps: number;
  methodBonusBps: number;
  controlDeltaBps: number;
}

export interface EraDesignReceipt {
  version: 1;
  researchIds: string[];
  servingWorkBps: number;
  residentMemoryBps: number;
  computeEfficiencyBps: number;
  capacityBonusBps: number;
  reliabilityFailureBps: number;
  evidenceBps: number;
  checkpointOverheadBps: number;
  sessionMemoryBps: number;
  verifiedDeltaBps: number;
  retentionDeltaBps: number;
  controlDeltaBps: number;
  reasoningCeilingDeltaBps: number;
  methodBonusBps: number;
}

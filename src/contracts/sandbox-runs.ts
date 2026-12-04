import type { LabCancellation, LabJobStatus } from './wave1';
import type { DesignDomain } from './model-design';

export type SandboxReviewLevel = 1 | 2 | 4;
export type SandboxCommand =
  | { kind: 'start_sandbox_run'; modelId: string; environmentId: string; reviewLevel: SandboxReviewLevel }
  | { kind: 'set_sandbox_run_paused'; runId: string; paused: boolean }
  | { kind: 'export_sandbox_dataset'; runId: string };

export interface SandboxTerms {
  cases: number;
  difficultyBps: number;
  controlTargetBps: number;
  exportUnits: number;
  exportCoverageBps: Partial<Record<DesignDomain, number>>;
}

export interface SandboxResult {
  passed: number;
  blocked: number;
  failed: number;
  violations: number;
  usefulPercent: number;
  qualified: boolean;
}

export interface SandboxRun {
  id: string;
  commandId: string;
  companyId: string;
  modelId: string;
  reportId: string;
  modelFingerprint: string;
  environmentId: string;
  reviewLevel: SandboxReviewLevel;
  terms: SandboxTerms;
  feeCents: number;
  feeFactId: string;
  scoreBps: number;
  controlBps: number;
  requiredWorkCUw: number;
  completedWorkCUw: number;
  requiredMlStaff: number;
  completedMlStaff: number;
  startedWeek: number;
  completedWeek: number | null;
  status: LabJobStatus;
  cancellation?: LabCancellation;
  result: SandboxResult | null;
  exportedPacketId: string | null;
}

export interface SandboxExportProvenance {
  runId: string;
  commandId: string;
  exportedWeek: number;
  units: number;
  qualityBps: number;
  feeCents: number;
}

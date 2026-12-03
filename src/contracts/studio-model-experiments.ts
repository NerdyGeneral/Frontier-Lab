import type { DesignDomain, ModelDesignReceipt } from './model-design';
import type { CharacterProfile } from './studio-character';
import type { StudioQuirkId } from './studio-quirks';
import type { JobStatus } from './wave1';
import type { ModelBehavior } from './wave2-lab';

export type StudioModelExperimentCommand =
  | { kind: 'merge_models'; modelIdA: string; modelIdB: string; name: string }
  | { kind: 'edit_model'; modelId: string; quirkId: StudioQuirkId };

export interface StudioModelExperimentInput { modelId: string; fingerprint: string; reportId: string | null }

interface ModelExperimentPlan {
  design: ModelDesignReceipt;
  weightedSkills: DesignDomain[];
  quirkChanceBps: number;
}

export type StudioModelExperimentTerms = ModelExperimentPlan & (
  { kind: 'merge'; inputs: [StudioModelExperimentInput, StudioModelExperimentInput]; gapLossBps: number; maximumSideEffectBps: number;
    feeBaseCents: number; feePerBillionCents: number; defaultBehavior: ModelBehavior; defaultUnsafeBps: number; trialThresholdRatioBps: number }
  | { kind: 'edit'; inputs: [StudioModelExperimentInput]; removedQuirk: StudioQuirkId; maximumSideEffectBps: number });

export interface StudioModelExperimentRun {
  id: string;
  companyId: string;
  outputModelId: string;
  name: string;
  terms: StudioModelExperimentTerms;
  feeCents: number;
  requiredWork: number;
  requiredMemory: number;
  startedWeek: number;
  completedWeek: number | null;
  completedWork: number;
  physicalWork: number;
  status: JobStatus;
  lastProgress: number;
  lastBottleneck: string;
  result: { sideEffectBps: number; characterForecast: CharacterProfile; characterRangeBps: number } | null;
}

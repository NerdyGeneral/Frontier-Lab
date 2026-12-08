import type { EvaluationSuiteId } from './wave2-lab';

/** A company's standing choices for model housekeeping. Saved per company in
 * `ModelSlice.housekeeping`; a company without an entry uses the content defaults. */
export interface ModelHousekeepingSettings {
  /** Queue the standard evaluation when one of this company's training runs completes. */
  autoEvaluate: boolean;
  /** Most development compute (CUw, 1e9-scaled) automatic evaluation may commit in one week.
   * Evaluations carry no cash fee; they spend development compute and Research points. */
  autoEvaluationWeeklyCapCUw: number;
  /** Archive superseded checkpoints and old untested versions each week. */
  autoArchive: boolean;
  /** Versions the player keeps out of automatic archiving. */
  pinnedModelIds: string[];
  /** The last week automatic archiving archived anything, and what it archived. */
  lastAutoArchive: { week: number; modelIds: string[] } | null;
}

export type AutoEvaluationStatus = 'active' | 'complete' | 'stopped';

/** Automatic standard evaluation of one model version. One record per model. */
export interface AutoEvaluationRecord {
  modelId: string;
  companyId: string;
  /** Week the completed training run made this record. */
  startedWeek: number;
  status: AutoEvaluationStatus;
  /** Suites this record queued, in queue order, with the evaluation-batch command that carried them. */
  queued: { suiteId: EvaluationSuiteId; commandId: string; week: number; workCUw: number }[];
  /** Why the latest week queued nothing, for the Results entry. Null after a week that queued work. */
  lastSkipReason: string | null;
  lastCheckedWeek: number;
}

export interface ModelHousekeepingFields {
  housekeeping: Record<string, ModelHousekeepingSettings>;
  autoEvaluations: Record<string, AutoEvaluationRecord>;
}

export type ModelHousekeepingCommand =
  | { kind: 'set_model_pinned'; modelId: string; pinned: boolean }
  | { kind: 'set_model_housekeeping'; autoEvaluate: boolean; autoEvaluationWeeklyCapCUw: number; autoArchive: boolean };

export const MODEL_PIN_LIMIT = 200;
export const AUTO_EVALUATION_QUEUE_LIMIT = 32;

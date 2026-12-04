import type { EvaluationSuiteId } from './wave2-lab';

export const MAX_MODEL_DISPLAY_NAME_LENGTH = 80;
export const MODEL_ARCHIVE_SELECTION_LIMIT = 50;
export const MODEL_EVALUATION_BATCH_LIMIT = 16;

export type ModelLibraryCommand = { kind: 'rename_model'; modelId: string; name: string }
  | { kind: 'set_model_archived'; modelId: string; archived: boolean }
  | { kind: 'set_models_archived'; modelIds: string[]; archived: boolean }
  | { kind: 'set_model_offline'; modelId: string; offline: boolean };

export interface ModelEvaluationSelection {
  modelId: string;
  suiteId: EvaluationSuiteId;
}

export function validModelDisplayName(name: unknown): name is string {
  return typeof name === 'string' && !!name.trim() && name.trim().length <= MAX_MODEL_DISPLAY_NAME_LENGTH
    && !/[\u0000-\u001f\u007f-\u009f]/.test(name);
}

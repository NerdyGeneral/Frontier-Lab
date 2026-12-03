import type { GameState } from '../contracts/types';

type StoredRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is StoredRecord => !!value && typeof value === 'object' && !Array.isArray(value);

function fillStages(stages: unknown): void {
  if (!Array.isArray(stages)) return;
  for (const stage of stages) {
    if (!isRecord(stage)) continue;
    if (!Object.hasOwn(stage, 'teacherModelId')) stage.teacherModelId = null;
    if (isRecord(stage.behaviorBps) && !Object.hasOwn(stage.behaviorBps, 'confidentErrorBps')) stage.behaviorBps.confidentErrorBps = 10000;
  }
}

function visit(value: unknown, seen: Set<object>): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) visit(item, seen);
  } else if (isRecord(value)) {
    if (Object.hasOwn(value, 'computeBudgetCUw') && Object.hasOwn(value, 'dataMix') && isRecord(value.curriculum)) fillStages(value.curriculum.stages);
    if (Object.hasOwn(value, 'advancedCeilings') && isRecord(value.spec) && isRecord(value.studio)) {
      if (!Object.hasOwn(value.studio, 'compression')) value.studio.compression = null;
      fillStages(value.studio.stages);
    }
    for (const child of Object.values(value)) visit(child, seen);
  }
}

/** Alpha.6 stages had no teacher, confident-error change or training compression. */
export function backfillAlpha7StageTerms(state: GameState): void {
  const seen = new Set<object>();
  for (const history of [state.slices, state.queuedCommands, state.commandReceipts, state.scheduled]) visit(history, seen);
}

import type { GameState } from '../contracts/types';

const DESIGN_KEYS = ['name', 'mode', 'family', 'parameterMillions', 'sparsityBps', 'computeBudgetCUw', 'dataMix', 'curriculum'];

function fillDesign(value: unknown, seen: Set<object>): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) fillDesign(item, seen);
    return;
  }
  const record = value as Record<string, unknown>;
  if (DESIGN_KEYS.every(key => Object.hasOwn(record, key))) {
    const curriculum = record.curriculum;
    if (curriculum && typeof curriculum === 'object' && !Array.isArray(curriculum) && !Object.hasOwn(curriculum, 'schedule')) {
      (curriculum as Record<string, unknown>).schedule = 'even';
    }
  }
  for (const child of Object.values(record)) fillDesign(child, seen);
}

/** Every alpha.6 design learned evenly. Keep its identity, costs, targets and progress curve. */
export function backfillAlpha7LearningSchedule(state: GameState): void {
  const seen = new Set<object>();
  for (const history of [state.slices, state.queuedCommands, state.commandReceipts, state.scheduled]) fillDesign(history, seen);
}

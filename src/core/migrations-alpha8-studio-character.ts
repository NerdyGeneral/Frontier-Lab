import type { GameState } from '../contracts/types';

type SavedRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is SavedRecord => !!value && typeof value === 'object' && !Array.isArray(value);

function visit(value: unknown, seen: Set<object>): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) visit(item, seen);
  } else if (isRecord(value)) {
    if (Object.hasOwn(value, 'computeBudgetCUw') && Object.hasOwn(value, 'dataMix') && isRecord(value.character) && !Object.hasOwn(value.character, 'charter')) {
      // Keep version 1 on paid and authorized plans so their outcomes remain the same.
      value.character.charter = null;
    }
    if (Object.hasOwn(value, 'advancedCeilings') && isRecord(value.spec) && isRecord(value.studio)) {
      for (const key of ['charter', 'charterTerms', 'characterForecast', 'characterRangeBps']) {
        if (!Object.hasOwn(value.studio, key)) value.studio[key] = null;
      }
    }
    for (const child of Object.values(value)) visit(child, seen);
  }
}

/** Earlier custom designs have no charter. Their paid profiles, work and results are unchanged. */
export function backfillAlpha8StudioCharacter(state: GameState): void {
  const seen = new Set<object>();
  for (const history of [state.slices, state.queuedCommands, state.commandReceipts, state.scheduled]) visit(history, seen);
}

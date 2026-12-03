import type { GameState } from '../contracts/types';

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue => !!value && typeof value === 'object' && !Array.isArray(value);
const fillMissing = (value: RecordValue, fields: RecordValue) => {
  for (const [name, defaultValue] of Object.entries(fields)) if (!Object.hasOwn(value, name)) value[name] = defaultValue;
};

/** Alpha.8 designs have no experimental options. Keep paid work, evidence, identity and outcomes. */
export function backfillAlpha9StudioDesign(state: GameState): void {
  const visited = new Set<object>();
  function visit(value: unknown): void {
    if (!value || typeof value !== 'object' || visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) for (const item of value) visit(item);
    else if (record(value)) {
      if (Object.hasOwn(value, 'computeBudgetCUw') && Object.hasOwn(value, 'dataMix') && record(value.architecture) && record(value.run)) {
        fillMissing(value.architecture, { retrievalNative: false, transferFromModelId: null });
        fillMissing(value.run, { overTraining: false });
      }
      if (record(value.spec) && record(value.studio) && Object.hasOwn(value, 'advancedCeilings')) {
        fillMissing(value.studio, { experimental: [], transfer: null, overTraining: null, retrievalNative: null });
      }
      for (const child of Object.values(value)) visit(child);
    }
  }
  for (const history of [state.slices, state.queuedCommands, state.commandReceipts, state.scheduled]) visit(history);
}

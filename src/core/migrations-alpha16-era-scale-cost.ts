import type { GameState } from '../contracts/types';

/** Era design receipts gained `scaleCostBps` (the cost share of parameters above the base
 * Frontier maximum). Receipts saved before it charged every parameter in full, so they get
 * 10000. Receipts are copied into models, training plans and other records, so every saved
 * receipt is found by its shape. Safe on a state without receipts and idempotent. */
export function backfillEraScaleCost(state: GameState): void {
  const seen = new Set<object>();
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { for (const item of value) visit(item); return; }
    const record = value as Record<string, unknown>;
    if (record.version === 1 && Array.isArray(record.researchIds) && typeof record.computeEfficiencyBps === 'number'
      && typeof record.checkpointOverheadBps === 'number' && record.scaleCostBps === undefined) record.scaleCostBps = 10_000;
    for (const child of Object.values(record)) visit(child);
  };
  visit(state.slices);
}

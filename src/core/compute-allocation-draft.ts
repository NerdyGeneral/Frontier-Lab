import type { Allocation } from '../contracts/types';
import { RESOURCE_SCALE } from '../contracts/types';

export const COMPUTE_ALLOCATION_STEP = RESOURCE_SCALE / 4;
export const COMPUTE_ALLOCATION_CATEGORIES: readonly (keyof Allocation)[] = ['serving', 'development', 'research'];

/** Draft limits use the same nominal fleet capacity as command admission.
 * Usable hardware capacity can be lower and is reported separately by the UI. */
export function computeAllocationBounds(capacityCU: number, allocation: Allocation) {
  const totalCU = COMPUTE_ALLOCATION_CATEGORIES.reduce((sum, key) => sum + allocation[key], 0);
  const maximumCU: Allocation = { serving: 0, development: 0, research: 0 };
  for (const key of COMPUTE_ALLOCATION_CATEGORIES) {
    // A rental reduction can leave an existing draft above capacity. Keep its
    // current values reachable so every nonzero slider can move down to zero.
    // While over capacity, a workload may decrease but cannot grow further;
    // admission still rejects the plan until the complete allocation fits.
    maximumCU[key] = Math.max(allocation[key], 0, capacityCU - (totalCU - allocation[key]));
  }
  return { totalCU, freeCU: Math.max(0, capacityCU - totalCU), excessCU: Math.max(0, totalCU - capacityCU), maximumCU };
}

/** Only the selected workload changes; the control never takes capacity from
 * a live product or silently rents additional hardware. All values stay in
 * the engine's integer resource units. */
export function clampComputeAllocation(capacityCU: number, allocation: Allocation, category: keyof Allocation, requestedCU: number): number {
  if (!Number.isFinite(requestedCU)) return allocation[category];
  const maximum = computeAllocationBounds(capacityCU, allocation).maximumCU[category];
  return Math.max(0, Math.min(maximum, Math.round(requestedCU)));
}

export function snapComputeAllocationSlider(capacityCU: number, allocation: Allocation, category: keyof Allocation, requestedCU: number): number {
  const maximum = computeAllocationBounds(capacityCU, allocation).maximumCU[category];
  // Both endpoints remain reachable when an exact-entry amount leaves a
  // fractional remainder smaller than the ordinary quarter-CU slider step.
  const snapped = requestedCU >= maximum ? maximum : Math.round(requestedCU / COMPUTE_ALLOCATION_STEP) * COMPUTE_ALLOCATION_STEP;
  return clampComputeAllocation(capacityCU, allocation, category, snapped);
}

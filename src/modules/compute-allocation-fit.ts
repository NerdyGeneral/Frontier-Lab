import {RESOURCE_SCALE} from '../contracts/types';
import { CAPACITY_CHANGE_KINDS, CAPACITY_FIT_RULES } from '../content/compute-capacity';
import type { Allocation, GameCommand, GameState } from '../contracts/types';
import { checkedAdd, formatUnits, mulDiv } from '../core/math';
import { commercialCapacityRequests } from './business';

type Category = keyof Allocation;
const CATEGORY_LABELS: Record<Category, string> = { serving: 'serving', development: 'development', research: 'research' };
const zero = (): Allocation => ({ serving: 0, development: 0, research: 0 });

export interface AllocationFit {
  /** The allocation after the cut. Unchanged when it already fits. */
  allocation: Allocation;
  /** How much each category lost. */
  reduced: Allocation;
  /** Total units removed. */
  reducedCU: number;
}

export const allocationTotal = (allocation: Allocation): number =>
  checkedAdd(checkedAdd(allocation.serving, allocation.development), allocation.research);

/** Share `excess` across `categories` in proportion to their current values, in whole steps,
 * with the leftover going by largest unrounded share (ties in the listed order). Integer only. */
function shareCut(values: Allocation, categories: readonly Category[], excess: number): Allocation {
  const cut = zero();
  const total = categories.reduce((sum, category) => checkedAdd(sum, values[category]), 0);
  if (excess <= 0 || total <= 0) return cut;
  if (excess >= total) { for (const category of categories) cut[category] = values[category]; return cut; }
  const step = BigInt(CAPACITY_FIT_RULES.stepUnits), E = BigInt(excess), S = BigInt(total);
  const fractions = new Map<Category, bigint>();
  let left = excess;
  for (const category of categories) {
    const exact = E * BigInt(values[category]);
    const whole = exact / (S * step) * step;
    cut[category] = Number(whole);
    fractions.set(category, exact - whole * S);
    left -= cut[category];
  }
  const order = [...categories].sort((a, b) => {
    const difference = fractions.get(b)! - fractions.get(a)!;
    return difference > BigInt(0) ? 1 : difference < BigInt(0) ? -1 : categories.indexOf(a) - categories.indexOf(b);
  });
  while (left > 0) {
    let moved = false;
    for (const category of order) {
      const take = Math.min(left, CAPACITY_FIT_RULES.stepUnits, values[category] - cut[category]);
      if (take <= 0) continue;
      cut[category] += take; left -= take; moved = true;
      if (!left) break;
    }
    if (!moved) throw new Error('Allocation reduction could not place its remainder.');
  }
  return cut;
}

/** Shrink an allocation to `capacityCU` by the content order: development and research
 * proportionally first, serving last and only as far as needed. */
export function fitAllocationToCapacity(allocation: Allocation, capacityCU: number): AllocationFit {
  const result = { ...allocation };
  let excess = allocationTotal(allocation) - Math.max(0, capacityCU);
  const reduced = zero();
  for (const group of CAPACITY_FIT_RULES.reductionGroups) {
    if (excess <= 0) break;
    const cut = shareCut(result, group, excess);
    for (const category of group) { result[category] -= cut[category]; reduced[category] += cut[category]; excess -= cut[category]; }
  }
  if (excess > 0) throw new Error('Allocation reduction exceeded the allocation.');
  return { allocation: result, reduced, reducedCU: allocationTotal(reduced) };
}

/** "development 8 → 7 CU (−1), research 12 → 10 CU (−2)", in content order. */
export function describeAllocationReductions(before: Allocation, fit: AllocationFit): string {
  const parts: string[] = [];
  for (const group of CAPACITY_FIT_RULES.reductionGroups) for (const category of group) {
    if (!fit.reduced[category]) continue;
    parts.push(`${CATEGORY_LABELS[category]} ${formatUnits(before[category])} → ${formatUnits(fit.allocation[category])} CU (−${formatUnits(fit.reduced[category])})`);
  }
  return parts.join(', ');
}

/** The sentence the receipt, journal and preview use. Empty when nothing shrinks. */
export function allocationFitSentence(before: Allocation, fit: AllocationFit, capacityCU: number): string {
  if (!fit.reducedCU) return '';
  return `Allocations are reduced automatically to fit ${formatUnits(capacityCU)} CU: ${describeAllocationReductions(before, fit)}.`;
}

/** Physical serving capacity that signed private-hosted and assured contracts reserve each
 * week, headroom included. An estimate in nominal CU, used to warn about a shortfall. */
export function contractedServingCU(state: Readonly<GameState>, companyId: string): number {
  return commercialCapacityRequests(state, companyId).reduce((sum, request) =>
    checkedAdd(sum, mulDiv(request.normalizedWorkCUw, 10_000 + (request.headroomBps ?? 0), 10_000, 'ceil')), 0);
}

export const isCapacityChange = (command: Pick<GameCommand, 'payload'>): boolean =>
  (CAPACITY_CHANGE_KINDS as readonly string[]).includes(command.payload.kind);

export interface QueuedComputeProjection {
  cloudCU: number; ownedCU: number; allocation: Allocation;
  /** Every automatic cut the queued capacity changes make, in order. */
  reduced: Allocation;
  /** True when a queued command for this company changes rent or allocation. */
  changed: boolean;
}

/** The company's rent and allocation after its queued compute changes apply, in the
 * engine's order: allocation changes (and Studio plans) in queue order, then capacity
 * changes in queue order, each fitting the allocation to the new total. */
export function projectQueuedCompute(state: Readonly<GameState>, companyId: string, excludeCommandId?: string,
  extra: readonly GameCommand[] = []): QueuedComputeProjection {
  const fleet = state.slices.compute.fleets[companyId];
  const projection: QueuedComputeProjection = { cloudCU: fleet.cloudCU, ownedCU: fleet.ownedCU, allocation: { ...fleet.allocation }, reduced: zero(), changed: false };
  const commands = [...state.queuedCommands, ...extra].filter(command => command.companyId === companyId && command.id !== excludeCommandId);
  const resize = (cloudCU: number, servingCU?: number) => {
    projection.cloudCU = cloudCU;
    if (servingCU !== undefined) projection.allocation.serving = servingCU;
    const fit = fitAllocationToCapacity(projection.allocation, checkedAdd(cloudCU, projection.ownedCU));
    projection.allocation = fit.allocation;
    for (const category of Object.keys(fit.reduced) as Category[]) projection.reduced[category] += fit.reduced[category];
  };
  for (const command of commands) {
    const payload = command.payload;
    if((payload.kind==='start_research'||payload.kind==='deploy_product') && payload.idleCU) {
      projection.allocation[payload.kind==='start_research'?'research':'serving']+=payload.idleCU*RESOURCE_SCALE;
      projection.changed=true;
    } else if (payload.kind === 'allocate_compute') {
      projection.allocation = { serving: payload.serving, development: payload.development, research: payload.research }; projection.changed = true;
    } else if (payload.kind === 'apply_studio_plan') {
      for (const member of payload.commands) {
        if (member.kind === 'allocate_compute') { projection.allocation = { serving: member.serving, development: member.development, research: member.research }; projection.changed = true; }
        else if (member.kind === 'set_cloud_capacity') { resize(member.cu); projection.changed = true; }
      }
    }
  }
  for (const command of commands) {
    const payload = command.payload;
    if (payload.kind === 'set_cloud_capacity') { resize(payload.cu); projection.changed = true; }
    else if (payload.kind === 'set_batch_capacity') { resize(payload.cloudCU, payload.servingCU); projection.changed = true; }
  }
  return projection;
}

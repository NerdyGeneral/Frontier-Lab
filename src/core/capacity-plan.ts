import { CONTENT } from '../content/catalog';
import type { Allocation, CommandPayload, GameContent, GameState } from '../contracts/types';
import { RESOURCE_SCALE } from '../contracts/types';
import { allocationFitSentence, allocationTotal, contractedServingCU, fitAllocationToCapacity, projectQueuedCompute } from '../modules/compute-allocation-fit';
import { submitCommand } from './engine';
import { checkedAdd, mulDiv } from './math';
import { getWeeklyBaseCost } from './selectors';

/** A proposed edit on the Capacity screen. Leave a field out to keep the queued value. */
export interface CapacityEdit { cloudCU?: number; allocation?: Allocation }

export interface CapacityLevel { cloudCU: number; totalCU: number; allocation: Allocation }

export interface CapacityPlanView {
  ownedCU: number;
  /** The fleet as it is this week. */
  current: CapacityLevel;
  /** The fleet once the changes already queued for next week apply. The edit starts here. */
  queued: CapacityLevel & { changed: boolean };
  /** The allocation the edit asks for (the queued one when the edit leaves it out). */
  requested: Allocation;
  /** The fleet after the edit, with the allocation fitted to the new total. */
  proposed: CapacityLevel;
  /** What the engine cuts automatically to fit, per category, and the sentence it shows. */
  autoReduced: Allocation; autoReducedCU: number; autoReduction: string;
  weeklyRentBeforeCents: number; weeklyRentAfterCents: number;
  /** Known weekly bills (rent, overhead, payroll, upkeep, debt) before and after the edit. */
  weeklyCostBeforeCents: number; weeklyCostAfterCents: number;
  /** Serving that signed contracts reserve, and how much of it the proposed allocation misses. */
  contractedServingCU: number; contractShortfallCU: number;
  /** Commands to queue, in this order. Empty when the edit changes nothing. */
  commands: CommandPayload[];
  valid: boolean; reason: string | null;
}

const validUnits = (value: number) => Number.isSafeInteger(value) && value >= 0;

/** One read-only answer for the Capacity screen: what an edit to the total rental and/or
 * the allocation leads to, using the same arithmetic the engine applies at the boundary.
 * It changes nothing; validity comes from queuing the commands on a private copy. */
export function selectCapacityPlan(state: GameState, edit: CapacityEdit = {}, content: GameContent = CONTENT): CapacityPlanView {
  const owner = state.playerCompanyId, fleet = state.slices.compute.fleets[owner];
  const projected = projectQueuedCompute(state, owner);
  const rent = (cu: number) => mulDiv(cu, content.opening.rentCentsPerCUWeek, RESOURCE_SCALE);
  const cloudCU = edit.cloudCU ?? projected.cloudCU, requested = edit.allocation ? { ...edit.allocation } : { ...projected.allocation };
  const proposedTotal = validUnits(cloudCU) ? checkedAdd(cloudCU, fleet.ownedCU) : projected.cloudCU + fleet.ownedCU;
  let reason: string | null = null;
  if (!validUnits(cloudCU) || cloudCU % RESOURCE_SCALE || cloudCU > content.firstSale.maxCloudCU) reason = 'Rent a whole number of CU within the rental limit.';
  else if (!Object.values(requested).every(validUnits) || !Number.isSafeInteger(allocationTotal(requested))) reason = 'Enter zero or a positive amount for each workload.';
  const fit = reason ? { allocation: requested, reduced: { serving: 0, development: 0, research: 0 }, reducedCU: 0 } : fitAllocationToCapacity(requested, proposedTotal);
  const commands: CommandPayload[] = [];
  if (!reason) {
    if (cloudCU !== projected.cloudCU) commands.push({ kind: 'set_cloud_capacity', cu: cloudCU });
    const changedAllocation = (Object.keys(fit.allocation) as (keyof Allocation)[]).some(key => fit.allocation[key] !== projected.allocation[key]);
    // An allocation the player edited is queued already fitted. A rental change alone is
    // left to the engine, which fits the queued allocation when the change applies.
    if (edit.allocation && changedAllocation) commands.push({ kind: 'allocate_compute', ...fit.allocation });
    let staged = state;
    for (const payload of commands) {
      const result = submitCommand(staged, payload, content);
      if (!result.accepted) { reason = result.reason?.message ?? 'This change cannot be queued.'; break; }
      staged = result.state;
    }
  }
  const baseCost = getWeeklyBaseCost(state, content) - rent(fleet.cloudCU), contracted = contractedServingCU(state, owner);
  return {
    ownedCU: fleet.ownedCU,
    current: { cloudCU: fleet.cloudCU, totalCU: checkedAdd(fleet.cloudCU, fleet.ownedCU), allocation: { ...fleet.allocation } },
    queued: { cloudCU: projected.cloudCU, totalCU: checkedAdd(projected.cloudCU, fleet.ownedCU), allocation: projected.allocation, changed: projected.changed },
    requested,
    proposed: { cloudCU: validUnits(cloudCU) ? cloudCU : projected.cloudCU, totalCU: proposedTotal, allocation: fit.allocation },
    autoReduced: fit.reduced, autoReducedCU: fit.reducedCU, autoReduction: allocationFitSentence(requested, fit, proposedTotal),
    weeklyRentBeforeCents: rent(projected.cloudCU), weeklyRentAfterCents: rent(validUnits(cloudCU) ? cloudCU : projected.cloudCU),
    weeklyCostBeforeCents: baseCost + rent(projected.cloudCU), weeklyCostAfterCents: baseCost + rent(validUnits(cloudCU) ? cloudCU : projected.cloudCU),
    contractedServingCU: contracted, contractShortfallCU: Math.max(0, contracted - fit.allocation.serving),
    commands: reason ? [] : commands, valid: reason === null, reason,
  };
}

import { CONTENT } from '../content/catalog';
import type { Allocation, CommandPayload, GameContent, GameState } from '../contracts/types';
import { RESOURCE_SCALE } from '../contracts/types';
import type { StudioPlanDraft } from '../contracts/wave25-studio';
import { allocationFitSentence, allocationTotal, contractedServingCU, fitAllocationToCapacity, projectQueuedCompute } from '../modules/compute-allocation-fit';
import { getComputePools, getInfrastructureBaseCost, getInfrastructureOperatingStaff } from '../modules/compute-pools';
import { getWorkforce } from '../modules/workforce';
import { getStaffPotentialOutput } from '../modules/workforce-points';
import { checkedAdd, formatMoney, formatUnits, mulDiv } from './math';
import { getWeeklyBaseCost } from './selectors';
import { checkStudioPlanDraft, createStudioPlanDraft, describeQueuedPlanChanges, queuedPlanCommands } from './studio-planning';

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
  /** The compute commands the edit amounts to, in order. Empty when the edit changes nothing. */
  commands: CommandPayload[];
  /** True when the edit differs from what is already queued for next week. */
  changed: boolean;
  /** The one plan to confirm: it replaces the queued staff and compute changes and keeps
   * every queued staff change. Null when the edit is invalid or changes nothing. */
  plan: StudioPlanDraft | null;
  /** The queued staff and compute changes the confirmation replaces, in words. */
  queuedChanges: string[];
  valid: boolean; reason: string | null;
}

const validUnits = (value: number) => Number.isSafeInteger(value) && value >= 0;
const sameAllocation = (a: Allocation, b: Allocation) => a.serving === b.serving && a.development === b.development && a.research === b.research;

/** One read-only answer for the Capacity screen: what an edit to the total rental and/or
 * the allocation leads to, using the same arithmetic the engine applies at the boundary.
 * It changes nothing; validity comes from queuing the plan on a private copy. */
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
  let plan: StudioPlanDraft | null = null;
  if (!reason) {
    if (cloudCU !== projected.cloudCU) commands.push({ kind: 'set_cloud_capacity', cu: cloudCU });
    // An allocation the player edited is queued already fitted. A rental change alone is
    // left to the engine, which fits the queued allocation when the change applies.
    const allocation = edit.allocation && !sameAllocation(fit.allocation, projected.allocation) ? fit.allocation : projected.allocation;
    if (allocation !== projected.allocation) commands.push({ kind: 'allocate_compute', ...allocation });
    if (commands.length) {
      plan = { ...createStudioPlanDraft(state), cloudCU, allocation: { ...allocation } };
      reason = checkStudioPlanDraft(state, plan, content);
      if (reason) plan = null;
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
    commands: reason ? [] : commands, changed: commands.length > 0, plan,
    queuedChanges: describeQueuedPlanChanges(state, content),
    valid: reason === null, reason,
  };
}

/** How to take back the compute changes queued for next week. Compute changes queued on
 * their own are withdrawn; when they share a plan with staff changes, the plan is queued
 * again with the compute part set back to this week's fleet. Null when nothing is queued. */
export type CapacityWithdrawal = { kind: 'withdraw'; commandIds: string[] } | { kind: 'replan'; plan: StudioPlanDraft } | null;

export function selectCapacityWithdrawal(state: GameState, content: GameContent = CONTENT): CapacityWithdrawal {
  const queued = queuedPlanCommands(state), fleet = state.slices.compute.fleets[state.playerCompanyId];
  if (!queued.ids.length || !projectQueuedCompute(state, state.playerCompanyId).changed) return null;
  if (queued.computeOnly) return { kind: 'withdraw', commandIds: queued.ids };
  const plan: StudioPlanDraft = { ...createStudioPlanDraft(state), cloudCU: fleet.cloudCU, allocation: { ...fleet.allocation } };
  return checkStudioPlanDraft(state, plan, content) ? null : { kind: 'replan', plan };
}

/** Operations-staff coverage of owned hardware: the rule in `getComputePools`, as numbers. */
export interface OperationsCoverage {
  /** Operations points the owned hardware needs each week, and what the team supplies. */
  requiredPoints: number; availablePoints: number;
  /** Installed owned CU, and how much of it the operations staff can run. */
  ownedCU: number; coveredCU: number;
  /** How much more owned CU one more operations hire would run. */
  perHireCU: number;
}

export type CapacityLimitKind = 'operations' | 'site' | 'serving' | 'unallocated' | 'none';

export interface CapacityStatus {
  /** Rented cloud, owned standard racks and racks built on your own chips: installed and usable. */
  sources: { id: 'cloud' | 'racks' | 'chips'; label: string; installedCU: number; usableCU: number }[];
  /** What the engine allocates over: rented plus installed owned CU. */
  totalCU: number;
  /** What can actually run after staff, power and cooling limits. */
  usableCU: number;
  allocation: Allocation; idleCU: number;
  /** Serving capacity committed to cloud customers (contracts and last week's spot sales). */
  soldAsCloudCU: number;
  lastWork: Allocation;
  weeklyRentCents: number; weeklyOwnedUpkeepCents: number;
  /** The fleet once next week's queued changes apply. */
  next: { cloudCU: number; totalCU: number; allocation: Allocation; idleCU: number; weeklyRentCents: number; changed: boolean };
  operations: OperationsCoverage | null;
  /** The one limit that binds now, in a sentence. */
  limit: { kind: CapacityLimitKind; sentence: string };
}

const LIVE_SERVICE = /^(serve|canary-serve|business-serve|assurance-serve):/;

export function selectOperationsCoverage(state: GameState, content: GameContent = CONTENT): OperationsCoverage | null {
  const owner = state.playerCompanyId;
  const required = getInfrastructureOperatingStaff(state, owner, content);
  const ownedCU = getComputePools(state, owner, content).filter(pool => pool.ownership === 'owned').reduce((sum, pool) => checkedAdd(sum, pool.nominalCU), 0);
  if (!required || !ownedCU) return null;
  const available = getWorkforce(state, owner).capacity.infrastructure;
  const coveredCU = available >= required ? ownedCU : mulDiv(ownedCU, available, required);
  const perHire = getStaffPotentialOutput('infrastructure').infrastructure;
  return { requiredPoints: required, availablePoints: available, ownedCU, coveredCU, perHireCU: Math.min(ownedCU - coveredCU, mulDiv(ownedCU, perHire, required)) };
}

/** Read-only status for the top of the Capacity screen: how much compute there is, where it
 * goes, what it costs, what changes next week, and the one limit that binds. */
export function selectCapacityStatus(state: GameState, content: GameContent = CONTENT): CapacityStatus {
  const owner = state.playerCompanyId, fleet = state.slices.compute.fleets[owner];
  const rent = (cu: number) => mulDiv(cu, content.opening.rentCentsPerCUWeek, RESOURCE_SCALE);
  const pools = getComputePools(state, owner, content), owned = pools.filter(pool => pool.ownership === 'owned');
  const chips = owned.filter(pool => pool.architectures?.length), racks = owned.filter(pool => !pool.architectures?.length);
  const sum = (list: typeof pools, key: 'nominalCU' | 'capacityCU') => list.reduce((total, pool) => checkedAdd(total, pool[key]), 0);
  const sources: CapacityStatus['sources'] = [{ id: 'cloud', label: 'Rented cloud', installedCU: fleet.cloudCU, usableCU: fleet.cloudCU }];
  if (racks.length) sources.push({ id: 'racks', label: 'Owned racks', installedCU: sum(racks, 'nominalCU'), usableCU: sum(racks, 'capacityCU') });
  if (chips.length) sources.push({ id: 'chips', label: 'Your own chips', installedCU: sum(chips, 'nominalCU'), usableCU: sum(chips, 'capacityCU') });
  const totalCU = checkedAdd(fleet.cloudCU, fleet.ownedCU), usableCU = sources.reduce((total, source) => checkedAdd(total, source.usableCU), 0);
  const allocated = allocationTotal(fleet.allocation);
  const industry = state.slices.industry;
  const soldAsCloudCU = checkedAdd(Object.values(industry.cloudContracts).filter(contract => contract.companyId === owner && contract.status === 'active')
    .reduce((total, contract) => checkedAdd(total, contract.cu), 0), industry.cloud.lastSpot?.sold[owner]?.cu ?? 0);
  const projected = projectQueuedCompute(state, owner), nextTotal = checkedAdd(projected.cloudCU, fleet.ownedCU);
  const operations = selectOperationsCoverage(state, content);
  const idleCU = Math.max(0, totalCU - allocated);
  const liveGrants = fleet.lastGrants.filter(grant => LIVE_SERVICE.test(grant.requestId));
  const servingAsked = liveGrants.reduce((total, grant) => checkedAdd(total, grant.requestedWork), 0);
  const servingGot = liveGrants.reduce((total, grant) => checkedAdd(total, grant.grantedWork), 0);
  const siteLimit = owned.find(pool => /power|cooling|commissioning|parked|overhaul/i.test(pool.bottleneck));
  let limit: CapacityStatus['limit'];
  if (operations && operations.coveredCU < operations.ownedCU) {
    limit = { kind: 'operations', sentence: `Operations staff cover ${formatUnits(operations.coveredCU)} of ${formatUnits(operations.ownedCU)} owned CU: one more operations hire covers ${formatUnits(operations.perHireCU)} CU more. The other ${formatUnits(operations.ownedCU - operations.coveredCU)} CU cannot run until someone operates it.` };
  } else if (siteLimit) {
    limit = { kind: 'site', sentence: `${siteLimit.name}: ${siteLimit.bottleneck}` };
  } else if (servingGot < servingAsked) {
    limit = { kind: 'serving', sentence: `Live services needed ${formatUnits(servingAsked)} CUw last week and got ${formatUnits(servingGot)}. Raise serving or rent more capacity.` };
  } else if (idleCU > 0) {
    limit = { kind: 'unallocated', sentence: `Nothing is short. ${formatUnits(idleCU)} CU is not allocated to any work${fleet.cloudCU ? `; releasing it saves up to ${formatMoney(rent(Math.min(idleCU, fleet.cloudCU)))} a week` : ''}.` };
  } else {
    limit = { kind: 'none', sentence: 'Nothing is short: every CU is allocated and live services got all the compute they asked for.' };
  }
  return {
    sources, totalCU, usableCU, allocation: { ...fleet.allocation }, idleCU, soldAsCloudCU, lastWork: { ...fleet.lastWork },
    weeklyRentCents: rent(fleet.cloudCU), weeklyOwnedUpkeepCents: getInfrastructureBaseCost(state, owner, content),
    next: { cloudCU: projected.cloudCU, totalCU: nextTotal, allocation: projected.allocation, idleCU: Math.max(0, nextTotal - allocationTotal(projected.allocation)),
      weeklyRentCents: rent(projected.cloudCU), changed: projected.changed },
    operations, limit,
  };
}

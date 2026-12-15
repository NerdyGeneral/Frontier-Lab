import { isBankrupt, operationsSuspended } from '../core/cash-crisis';
import { WORK_POINT_LABELS } from './workforce-points';
import { usesPassiveWorkforce } from './workforce';
import { RESOURCE_SCALE } from '../contracts/types';
import type { Allocation, ComputePool, DomainModule, DomainResult, GameContent, GameState, LedgerFact, Rejection, ResourceGrant, WorkRequest } from '../contracts/types';
import { checkedAdd, checkedInteger, formatMoney, formatUnits, mulDiv } from '../core/math';
import { CHIP_FIT_RULES } from '../content/industry/chip-fit';
import { GENERAL_CLOUD_POOL, chipFitBps, chipFitDetails, facilityWorkClass, getComputePools, getInfrastructureBaseCost, getPoolWorkCapacityCU, getPoolWorkCostRate,
  poolSupportsWorkload, poolSupportsWorkloadKind, workloadPoolMultiplierBps } from './compute-pools';
import { modelExecutionHints } from './model-runtime';
import {
  INFRASTRUCTURE_COMMANDS, advanceInfrastructure, applyInfrastructureCommand, facilityMaterialRequests, infrastructureCommit, infrastructureRequests,
  quoteInfrastructureCommand, resolveInfrastructure, syncInfrastructureFleets, validateInfrastructureCommand,
} from './infrastructure';
import { CHIP_COMMANDS, advanceChips, applyChipCommand, chipCommit, chipRequests, quoteChipCommand, recordCustomerServing, resolveChips, validateChipCommand } from './chips';
import { adapterSharingSpec, assertAdapterSharingRequest, sharedAdapterKeys, sharedAdapterReuse } from './adapter-bank';
import { FACILITY_RETROFIT_COMMANDS, validateFacilityRetrofitCommand, quoteFacilityRetrofitCommand, applyFacilityRetrofitCommand, facilityRetrofitCommit, facilityRetrofitRequests, advanceFacilityRetrofits, resolveFacilityRetrofits } from './facility-retrofits';
import { RACK_RELOCATION_COMMANDS, validateRackRelocationCommand, quoteRackRelocationCommand, applyRackRelocationCommand, rackRelocationCommit, rackRelocationRequests, advanceRackRelocations, resolveRackRelocations } from './rack-relocation';
import { applyHardwareSale, commitHardwareSales, quoteHardwareSale, validateHardwareSale } from './hardware-sales';
import { applyRivalRackSale, quoteRivalRackSale, settleRivalRackSales, validateRivalRackSale } from './rival-deals';
import { recordComputeCosts } from './compute-costs';
import { allocationFitSentence, allocationTotal, contractedServingCU, describeAllocationReductions, fitAllocationToCapacity, projectQueuedCompute } from './compute-allocation-fit';
import { recordModelServingCosts } from './model-serving-costs';
import { mirrorFabDeliveries } from './industry-fab-deliveries';
import { ownedWorkNonEnergyShareBps, ownedWorkNumerator, ownedWorkTariffNumerator } from './industry-energy';
import { FACILITY_SPECIALIZATION_COMMANDS, validateFacilitySpecializationCommand, quoteFacilitySpecializationCommand, applyFacilitySpecializationCommand,
  facilitySpecializationCommit, facilitySpecializationRequests, advanceFacilitySpecializations, resolveFacilitySpecializations } from './facility-specialization';

const emptyWork = (): Allocation => ({ serving: 0, development: 0, research: 0 });
const rejection = (code: Rejection['code'], message: string): Rejection => ({ code, message });
type PoolBudget = { pool: ComputePool; capacity: number; memory: number; servingCapacity: number; trainingCapacity: number; adapterResidents: Set<string>;
  /** The other budgets of the company's linked fast-fabric pools, in pool order. */
  linked: PoolBudget[] };
/** Free memory the linked pools can lend to this request. Serving stays inside its own pool. */
const lendableMemory = (budget: PoolBudget, request: WorkRequest) => request.category === 'serving' ? 0
  : budget.linked.reduce((sum, lender) => checkedAdd(sum, lender.memory), 0);
type Placement = { budget: PoolBudget; physical: number; effective: number; memory: number; chargedMemory: number };
const workCapacity = (budget: PoolBudget, request: WorkRequest) => facilityWorkClass(request) === 'serving' ? budget.servingCapacity
  : facilityWorkClass(request) === 'training' ? budget.trainingCapacity : budget.capacity;

function activeProductMemory(state: Readonly<GameState>, companyId: string, content: GameContent) {
  const residentModels = new Set<string>();
  const adapterResidents = new Set<string>();
  const requirements: { name: string; primary: ReturnType<typeof modelExecutionHints>; secondary?: ReturnType<typeof modelExecutionHints>; memoryMU: number }[] = [];
  let primaryMemoryMU = 0;
  for (const offer of Object.values(state.slices.products.offers)) {
    if (offer.companyId !== companyId || offer.status !== 'active') continue;
    const deployment = state.slices.products.deployments[offer.deploymentId];
    if (!deployment || deployment.status !== 'active') continue;
    const model = state.slices.models.versions[deployment.modelId];
    if (!model) throw new Error('An active deployment has no resident model.');
    const shared = adapterSharingSpec(state, offer.id, content);
    if (shared) {
      const [baseKey, adapterKey] = sharedAdapterKeys(shared);
      if (!adapterResidents.has(baseKey)) primaryMemoryMU = checkedAdd(primaryMemoryMU, shared.baseMemoryMU);
      if (!adapterResidents.has(adapterKey)) primaryMemoryMU = checkedAdd(primaryMemoryMU, shared.adapterMemoryMU);
      adapterResidents.add(baseKey); adapterResidents.add(adapterKey);
    } else if (!residentModels.has(model.id)) {
      primaryMemoryMU = checkedAdd(primaryMemoryMU, model.residentMU); residentModels.add(model.id);
    }
    const route = state.slices.products.efficiencyInstalls?.[offer.id + ':routing'];
    const secondary = route?.status === 'active' && route.enabled && route.modelId === model.id && route.secondaryModelId
      ? state.slices.models.versions[route.secondaryModelId] : undefined;
    requirements.push({ name: offer.name, primary: modelExecutionHints(model), secondary: secondary ? modelExecutionHints(secondary) : undefined,
      memoryMU: checkedAdd(model.residentMU, secondary?.residentMU ?? 0) });
  }
  return { primaryMemoryMU, requirements };
}

/** Evaluate both a one-rack placement and an ordinary connected-rack placement. */
function placementFor(request: WorkRequest, budget: PoolBudget, categoryCapacity: number, effectiveLimit: number, content: GameContent): Placement | null {
  const pool = budget.pool;
  const chargedMemory = request.memoryMU - sharedAdapterReuse(request, budget.adapterResidents);
  if (!poolSupportsWorkload(pool, request) || chargedMemory < 0 || chargedMemory > checkedAdd(budget.memory, lendableMemory(budget, request))) return null;
  if (!request.normalizedWorkCUw) return request.category === 'serving' && request.memoryMU > 0
    ? { budget, physical: 0, effective: 0, memory: request.memoryMU, chargedMemory } : null;
  const physicalLimit = mulDiv(Math.min(categoryCapacity, budget.capacity, workCapacity(budget, request)), 10_000, 10_000 + (request.headroomBps ?? 0));
  if (!physicalLimit || !effectiveLimit) return null;
  const candidates: Placement[] = [];
  const attempt = (crossRack: boolean) => {
    if (!crossRack && pool.ownership === 'owned' && request.category !== 'serving' && request.memoryMU > pool.singleRackMemoryMU) return;
    const multiplier = workloadPoolMultiplierBps(pool, request, crossRack, content);
    const ceiling = !crossRack && pool.ownership === 'owned' && request.category !== 'serving'
      ? Math.min(physicalLimit, pool.singleRackCU) : physicalLimit;
    const physical = Math.min(ceiling, mulDiv(effectiveLimit, 10_000, multiplier, 'ceil'));
    if (crossRack && physical <= pool.singleRackCU && request.memoryMU <= pool.singleRackMemoryMU) return;
    const effective = Math.min(effectiveLimit, mulDiv(physical, multiplier, 10_000));
    if (effective > 0) candidates.push({ budget, physical, effective, memory: request.memoryMU, chargedMemory });
  };
  attempt(false);
  if (pool.ownership === 'owned' && (pool.rackCount > 1 || (pool.linkedMemoryMU !== undefined && request.memoryMU > pool.memoryMU)) && request.category !== 'serving') attempt(true);
  candidates.sort((a, b) => b.effective - a.effective || a.physical - b.physical);
  return candidates[0] ?? null;
}

/** What a capacity change would do to the allocation after the company's other queued
 * compute changes, for quotes and previews. */
function capacityFitNote(state: Readonly<GameState>, companyId: string, commandId: string, cloudCU: number, servingCU?: number) {
  const projected = projectQueuedCompute(state, companyId, commandId), before = { ...projected.allocation, ...(servingCU === undefined ? {} : { serving: servingCU }) };
  const total = checkedAdd(cloudCU, projected.ownedCU), fit = fitAllocationToCapacity(before, total);
  const contracted = contractedServingCU(state, companyId);
  const shortfall = contracted > fit.allocation.serving ? ` Signed contracts reserve about ${formatUnits(contracted)} CU of serving; ${formatUnits(fit.allocation.serving)} CU would remain.` : '';
  return { cloudBeforeCU: projected.cloudCU, allocation: fit.allocation, fit, text: allocationFitSentence(before, fit, total) + shortfall };
}

/** A fleet whose rented and installed total fell below its allocation (for example when a
 * queued capacity increase could not apply) is fitted before any work is granted. */
function fitOverAllocatedFleets(state: Readonly<GameState>): Pick<DomainResult, 'updates' | 'messages'> {
  const over = Object.values(state.slices.compute.fleets).filter(fleet => allocationTotal(fleet.allocation) > checkedAdd(fleet.cloudCU, fleet.ownedCU));
  if (!over.length) return {};
  const compute = structuredClone(state.slices.compute), messages: NonNullable<DomainResult['messages']> = [];
  for (const { companyId } of over) {
    const fleet = compute.fleets[companyId], before = { ...fleet.allocation }, total = checkedAdd(fleet.cloudCU, fleet.ownedCU);
    const fit = fitAllocationToCapacity(before, total); fleet.allocation = fit.allocation;
    messages.push({ category: 'command', companyId, message: allocationFitSentence(before, fit, total) });
  }
  return { updates: { compute }, messages };
}

export function createComputeModule(content: GameContent): DomainModule {
  const grantedPoolsByCompany = new Map<string, ComputePool[]>();
  const memoryPerCU = content.hardware.find(hardware => hardware.id === 'general')!.memoryMUPerCU;
  const cloudMemory = (cu: number) => mulDiv(cu, memoryPerCU, RESOURCE_SCALE);
  const cloudCost = (cu: number) => mulDiv(cu, content.opening.rentCentsPerCUWeek, RESOURCE_SCALE);
  return {
    id: 'compute', owns: ['compute'], commandKinds: ['allocate_compute', 'set_cloud_capacity', 'set_batch_capacity', ...INFRASTRUCTURE_COMMANDS, ...CHIP_COMMANDS, 'accept_hardware_order', 'sell_rack_to_rival', ...FACILITY_RETROFIT_COMMANDS, ...RACK_RELOCATION_COMMANDS, ...FACILITY_SPECIALIZATION_COMMANDS],
    validateCommand(state, command) {
      const company = state.slices.company.companies[command.companyId], fleet = state.slices.compute.fleets[command.companyId];
      if (!company || !fleet) return rejection('UNKNOWN_COMPANY', 'This company has no compute fleet.');
      if (operationsSuspended(state, company.id)) return rejection('ARREARS', 'Compute changes are paused while bills are unpaid.');
      const payload = command.payload;
      if ((FACILITY_SPECIALIZATION_COMMANDS as readonly string[]).includes(payload.kind)) return validateFacilitySpecializationCommand(state, command);
      if (payload.kind === 'set_batch_capacity') {
        const scheduler = state.slices.products.batchSchedulers?.[command.companyId];
        if (!scheduler || scheduler.status !== 'active' || scheduler.availableWeek === null || scheduler.availableWeek > state.week) return rejection('NOT_READY', 'Activate the paid batch scheduler before applying a combined batch capacity plan.');
        if (![payload.cloudCU, payload.servingCU].every(value => Number.isSafeInteger(value) && value >= 0) || payload.cloudCU > content.firstSale.maxCloudCU || payload.cloudCU % RESOURCE_SCALE !== 0) return rejection('INVALID_ALLOCATION', 'Use whole cloud CU within the rental limit and a nonnegative serving allocation.');
        if (state.queuedCommands.some(item => item.id !== command.id && item.companyId === command.companyId && ['allocate_compute', 'set_cloud_capacity', 'set_batch_capacity'].includes(item.payload.kind))) return rejection('ALREADY_ACTIVE', 'Finish the queued compute change before applying another capacity plan.');
        // Development and research shrink automatically to make room; only serving itself must fit.
        if (payload.servingCU > payload.cloudCU + fleet.ownedCU) return rejection('CAPACITY_EXCEEDED', `Serving can use at most the ${formatUnits(payload.cloudCU + fleet.ownedCU)} CU this plan rents and owns. Rent more or choose a smaller serving amount.`);
        if (payload.cloudCU === fleet.cloudCU && payload.servingCU === fleet.allocation.serving) return rejection('ALREADY_ACTIVE', 'These cloud and serving amounts already apply.');
        const planned = { ...state, slices: { ...state.slices, compute: { ...state.slices.compute, fleets: { ...state.slices.compute.fleets,
          [command.companyId]: { ...fleet, allocation: { ...fleet.allocation, serving: payload.servingCU } } } } } };
        return createComputeModule(content).validateCommand!(planned, { ...command, payload: { kind: 'set_cloud_capacity', cu: payload.cloudCU } }, content);
      }
      if ((payload.kind === 'allocate_compute' || payload.kind === 'set_cloud_capacity') && state.queuedCommands.some(item => item.id !== command.id && item.companyId === command.companyId && item.payload.kind === 'set_batch_capacity')) return rejection('ALREADY_ACTIVE', 'A combined batch capacity plan is already queued.');
      if ((FACILITY_RETROFIT_COMMANDS as readonly string[]).includes(payload.kind)) return validateFacilityRetrofitCommand(state, command, content);
      if ((RACK_RELOCATION_COMMANDS as readonly string[]).includes(payload.kind)) return validateRackRelocationCommand(state, command, content);
      if (payload.kind === 'allocate_compute') {
        if (![payload.serving, payload.development, payload.research].every(value => Number.isSafeInteger(value) && value >= 0)) return rejection('INVALID_ALLOCATION', 'Use nonnegative compute amounts.');
        const total = payload.serving + payload.development + payload.research;
        // Allocation changes apply before capacity changes queued for the same week, so the
        // larger of today's capacity and the queued one is available to this allocation.
        const capacity = Math.max(fleet.cloudCU, projectQueuedCompute(state, command.companyId, command.id).cloudCU) + fleet.ownedCU;
        if (!Number.isSafeInteger(total) || total > capacity) return rejection('CAPACITY_EXCEEDED', `The allocation is larger than the ${formatUnits(capacity)} CU of rented and installed compute. Rent or install more, or choose smaller amounts.`);
        return;
      }
      if (payload.kind === 'set_cloud_capacity') {
        if (!Number.isSafeInteger(payload.cu) || payload.cu < 0 || payload.cu > content.firstSale.maxCloudCU || payload.cu % RESOURCE_SCALE !== 0) {
          return rejection('INVALID_ALLOCATION', `Rent a whole number of general CU between 0 and ${formatUnits(content.firstSale.maxCloudCU)}.`);
        }
        // Allocations above the new total shrink automatically when the change applies.
        const resident = activeProductMemory(state, command.companyId, content), pools = getComputePools(state, command.companyId, content);
        const largestOwnedMemory = Math.max(0, ...pools.filter(pool => pool.ownership === 'owned').map(pool => pool.memoryMU));
        if (Math.max(cloudMemory(payload.cu), largestOwnedMemory) < resident.primaryMemoryMU) return rejection('MISSING_MEMORY', `Active products need ${formatUnits(resident.primaryMemoryMU)} MU for model weights in a compatible pool. Keep enough usable memory or pause the product first.`);
        // Keep the original aggregate guard, then require each deployed model or
        // routed pair to fit an inference-compatible pool after the cloud change.
        for (const requirement of resident.requirements) {
          const supported = pools.some(pool => poolSupportsWorkload(pool, requirement.primary)
            && (!pool.chipPrecision || !requirement.secondary || poolSupportsWorkload(pool, requirement.secondary))
            && (pool.ownership === 'cloud' ? cloudMemory(payload.cu) : pool.memoryMU) >= requirement.memoryMU);
          if (!supported) return rejection('MISSING_MEMORY', `${requirement.name} needs ${formatUnits(requirement.memoryMU)} MU in a compatible inference pool. Keep sufficient cloud capacity or pause the product first.`);
        }
        return;
      }
      if (payload.kind === 'sell_rack_to_rival') return validateRivalRackSale(state, command, content);
      if (payload.kind === 'accept_hardware_order') return validateHardwareSale(state, command, content);
      return (CHIP_COMMANDS as readonly string[]).includes(payload.kind) ? validateChipCommand(state, command, content) : validateInfrastructureCommand(state, command, content);
    },
    quoteCommand(state, command) {
      const fleet = state.slices.compute.fleets[command.companyId], payload = command.payload;
      if ((FACILITY_SPECIALIZATION_COMMANDS as readonly string[]).includes(payload.kind)) return quoteFacilitySpecializationCommand(state, command);
      if (payload.kind === 'set_batch_capacity') {
        const fit = capacityFitNote(state, command.companyId, command.id, payload.cloudCU, payload.servingCU);
        return { upfrontCostCents: 0, weeklyCostDeltaCents: checkedAdd(cloudCost(payload.cloudCU), -cloudCost(fit.cloudBeforeCU)),
          summary: `From next week, rent ${formatUnits(payload.cloudCU)} cloud CU for ${formatMoney(cloudCost(payload.cloudCU))}/week and allocate ${formatUnits(payload.servingCU)} physical CU to serving. ${fit.text || `Development (${formatUnits(fit.allocation.development)}) and research (${formatUnits(fit.allocation.research)}) remain allocated.`} Rent continues after a batch finishes until you change the reservation. Pool placement, memory and staff still limit actual work.` };
      }
      if ((FACILITY_RETROFIT_COMMANDS as readonly string[]).includes(payload.kind)) return quoteFacilityRetrofitCommand(state, command, content);
      if ((RACK_RELOCATION_COMMANDS as readonly string[]).includes(payload.kind)) return quoteRackRelocationCommand(state, command, content);
      if (payload.kind === 'set_cloud_capacity') {
        const fit = capacityFitNote(state, command.companyId, command.id, payload.cu);
        return { upfrontCostCents: 0, weeklyCostDeltaCents: checkedAdd(cloudCost(payload.cu), -cloudCost(fit.cloudBeforeCU)),
          summary: `${formatUnits(payload.cu)} general cloud CU provide ${formatUnits(cloudMemory(payload.cu))} MU and cost ${formatMoney(cloudCost(payload.cu))} per week, including energy. The change begins next week.${fit.text ? ' ' + fit.text : ''}` };
      }
      if (payload.kind === 'allocate_compute') {
        const projected = projectQueuedCompute(state, command.companyId, command.id, [command]), requested = { serving: payload.serving, development: payload.development, research: payload.research };
        const reducedCU = allocationTotal(projected.reduced);
        return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
          summary: 'Physical allocation ceilings change next week. Serving headroom fits inside its ceiling; owned pools remain subject to memory, staff, power, and cooling.'
            + (reducedCU ? ` Your queued rental change to ${formatUnits(projected.cloudCU)} CU applies after this and then sets ${describeAllocationReductions(requested, { allocation: projected.allocation, reduced: projected.reduced, reducedCU })}.` : '') };
      }
      if (payload.kind === 'sell_rack_to_rival') return quoteRivalRackSale(state, command, content);
      if (payload.kind === 'accept_hardware_order') return quoteHardwareSale(state, command, content);
      return (CHIP_COMMANDS as readonly string[]).includes(payload.kind) ? quoteChipCommand(state, command, content) : quoteInfrastructureCommand(state, command, content);
    },
    applyCommand(state, command) {
      const payload = command.payload;
      if ((FACILITY_SPECIALIZATION_COMMANDS as readonly string[]).includes(payload.kind)) return applyFacilitySpecializationCommand(state, command);
      if ((FACILITY_RETROFIT_COMMANDS as readonly string[]).includes(payload.kind)) return applyFacilityRetrofitCommand(state, command, content);
      if ((RACK_RELOCATION_COMMANDS as readonly string[]).includes(payload.kind)) return applyRackRelocationCommand(state, command, content);
      if (payload.kind === 'sell_rack_to_rival') return applyRivalRackSale(state, command);
      if (payload.kind === 'accept_hardware_order') return applyHardwareSale(state, command, content);
      if (payload.kind !== 'allocate_compute' && payload.kind !== 'set_cloud_capacity' && payload.kind !== 'set_batch_capacity') return (CHIP_COMMANDS as readonly string[]).includes(payload.kind) ? applyChipCommand(state, command, content) : applyInfrastructureCommand(state, command, content);
      const next = structuredClone(state.slices.compute), fleet = next.fleets[command.companyId];
      if (payload.kind === 'allocate_compute') {
        fleet.allocation = { serving: payload.serving, development: payload.development, research: payload.research };
        return { updates: { compute: next }, messages: [{ category: 'command', companyId: command.companyId, message: 'Compute allocations updated. Serving, development, and research share the same physical fleet.' }] };
      }
      fleet.cloudCU = payload.kind === 'set_batch_capacity' ? payload.cloudCU : payload.cu;
      if (payload.kind === 'set_batch_capacity') fleet.allocation.serving = payload.servingCU;
      syncInfrastructureFleets(state, next, content);
      const before = { ...fleet.allocation }, total = checkedAdd(fleet.cloudCU, fleet.ownedCU), fit = fitAllocationToCapacity(before, total);
      fleet.allocation = fit.allocation;
      fleet.occupiedMemoryMU = 0; fleet.lastReservedMemoryMU = 0; fleet.reservedCU = 0; fleet.lastGrants = []; fleet.lastBottleneck = '';
      const reduction = allocationFitSentence(before, fit, total);
      return { updates: { compute: next }, messages: [{ category: 'command', companyId: command.companyId,
        message: (payload.kind === 'set_batch_capacity'
          ? `Batch capacity plan applied: ${formatUnits(fleet.cloudCU)} cloud CU at ${formatMoney(cloudCost(fleet.cloudCU))}/week, with ${formatUnits(fleet.allocation.serving)} physical CU allocated to serving. Rent continues until changed.`
          : `Cloud reservation changed to ${formatUnits(payload.cu)} CU / ${formatUnits(cloudMemory(payload.cu))} MU. Rent is ${formatMoney(cloudCost(payload.cu))} per week.`) + (reduction ? ' ' + reduction : '') }] };
    },
    grantResources(state, context) {
      grantedPoolsByCompany.clear();
      // Granting only rewrites the fleets. Forecasts call this many times a week (the
      // market searches for how many trials fit), so the cost reports and other large
      // records are shared rather than copied; the engine copies an update it adopts.
      const next = { ...state.slices.compute, fleets: Object.fromEntries(Object.entries(state.slices.compute.fleets).map(([id,fleet]) => [id, { ...fleet }])) };
      const categories = new Map<string, Allocation>(), pools = new Map<string, PoolBudget[]>();
      for (const fleet of Object.values(next.fleets)) {
        fleet.reservedCU = 0; fleet.occupiedMemoryMU = 0; fleet.lastReservedMemoryMU = 0; fleet.lastGrants = []; fleet.lastBottleneck = '';
        const available = getComputePools(state, fleet.companyId, content, context.resources.staffGrants);
        grantedPoolsByCompany.set(fleet.companyId, available);
        if (operationsSuspended(state, fleet.companyId)) for (const pool of available) {
          pool.capacityCU = 0; pool.memoryMU = 0; delete pool.linkedMemoryMU; pool.bottleneck = 'Unpaid bills; operations suspended.';
        }
        categories.set(fleet.companyId, { ...fleet.allocation });
        const budgets: PoolBudget[] = available.map(pool => ({ pool, capacity: pool.capacityCU, memory: pool.memoryMU,
          servingCapacity: getPoolWorkCapacityCU(pool, { category: 'serving', workloadKind: 'inference' }),
          trainingCapacity: getPoolWorkCapacityCU(pool, { category: 'development', workloadKind: 'training' }), adapterResidents: new Set<string>(), linked: [] }));
        const group = budgets.filter(budget => budget.pool.linkedMemoryMU !== undefined).sort((a, b) => a.pool.id.localeCompare(b.pool.id));
        for (const budget of group) budget.linked = group.filter(other => other !== budget);
        pools.set(fleet.companyId, budgets);
        fleet.memoryMU = available.reduce((sum, pool) => checkedAdd(sum, pool.memoryMU), 0);
      }
      const staffGrants = new Map(context.resources.staffGrants.map(grant => [grant.requestId, grant]));
      const computeGrants: ResourceGrant[] = [];
      const requests = [...context.resources.requests].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
      for (const request of requests) {
        assertAdapterSharingRequest(state, request, content);
        const fleet = next.fleets[request.companyId], category = categories.get(request.companyId)!;
        const requestedPools = pools.get(request.companyId)!.filter(budget => request.poolId === 'auto' || request.poolId === budget.pool.id);
        const compatible = requestedPools.filter(budget => poolSupportsWorkload(budget.pool, request));
        let reason = '', supervisedLimit = request.normalizedWorkCUw;
        const headroomBps = request.headroomBps ?? 0;
        checkedInteger(headroomBps, 'Serving headroom');
        if (headroomBps > 10_000) throw new Error('Serving headroom exceeds the supported reservation limit.');
        if (request.supervision) {
          const grantedStaff = staffGrants.get(request.id)?.grants.find(grant => grant.role === request.supervision!.role)?.staffWeeks ?? 0;
          supervisedLimit = Math.min(supervisedLimit, mulDiv(grantedStaff, request.supervision.workPerStaffWeek, RESOURCE_SCALE));
        }
        const suspended = operationsSuspended(state, request.companyId);
        const choices = suspended ? [] : compatible.map(budget => placementFor(request, budget, category[request.category], supervisedLimit, content)).filter((value): value is Placement => !!value);
        choices.sort((a, b) => b.effective - a.effective || a.physical - b.physical
          || getPoolWorkCostRate(a.budget.pool, request) - getPoolWorkCostRate(b.budget.pool, request) || a.budget.pool.id.localeCompare(b.budget.pool.id));
        const selected = choices[0];
        const fitFailure = compatible.length === 0 ? requestedPools.find(({ pool }) => pool.chipPrecision !== undefined
          && poolSupportsWorkloadKind(pool, request) && chipFitBps(pool, request) < CHIP_FIT_RULES.minimumFitBps)?.pool : undefined;
        if (suspended) reason = 'Unpaid bills; operations suspended.';
        else if (fitFailure) {
          const { weakest } = chipFitDetails(fitFailure, request);
          reason = `This model does not fit ${fitFailure.name}: ${weakest === 'experts' ? 'expert routing' : weakest}.`;
        }
        else if (!compatible.length && request.id.startsWith('batch-serve:') && request.poolId !== 'auto') reason = 'The selected batch pool is no longer available or compatible. Choose another pool or restore automatic placement; the deadline continues.';
        else if (!compatible.length && (request.requiresFastFabric || request.modelArchitecture === 'sparse')) reason = 'This sparse workload needs compatible owned hardware with active fast fabric at its location.';
        else if (!compatible.length) reason = 'This workload needs a pool supporting its model architecture and inference or training target.';
        else if (!selected && request.normalizedWorkCUw > 0) {
          const maxMemory = Math.max(0, ...compatible.map(budget => checkedAdd(checkedAdd(budget.memory, lendableMemory(budget, request)), sharedAdapterReuse(request, budget.adapterResidents))));
          const lending = compatible.some(budget => lendableMemory(budget, request) > 0);
          if (request.supervision && !supervisedLimit) reason = usesPassiveWorkforce(state, request.companyId)
            ? `Waiting for ${WORK_POINT_LABELS[request.supervision.role]} points to supervise this work.` : 'Waiting for assigned ML supervision.';
          else if (!compatible.some(budget => budget.capacity > 0)) reason = compatible.find(budget => budget.pool.ownership === 'owned' && budget.pool.bottleneck)?.pool.bottleneck
            ?? `No ${request.category} capacity is available after existing reservations.`;
          else if (request.memoryMU > maxMemory) reason = lending ? `Memory full: this request needs ${formatUnits(request.memoryMU)} MU; your linked pools have ${formatUnits(maxMemory)} MU free.`
            : `Memory full: this request needs ${formatUnits(request.memoryMU)} MU in one compatible pool; the largest has ${formatUnits(maxMemory)} MU ${request.sharedAdapterMemory ? 'available including reusable weights' : 'free'}.`;
          else if (compatible.some(budget => budget.pool.specialization && workCapacity(budget, request) < budget.capacity)) reason = 'The active facility profile’s shared workload ceiling is exhausted; other pool capacity does not remove that tradeoff.';
          else reason = `No ${request.category} capacity is available after existing reservations.`;
        } else if (!selected && request.memoryMU > 0) {
          reason = request.category === 'serving' ? `Memory full: this request needs ${formatUnits(request.memoryMU)} MU in one compatible pool.` : `Allocate ${request.category} compute to continue this job.`;
        } else if (selected && selected.effective < request.normalizedWorkCUw) {
          reason = supervisedLimit < request.normalizedWorkCUw && selected.effective === supervisedLimit ? (`${WORK_POINT_LABELS[request.supervision!.role]} points limit supervised progress.`)
            : selected.budget.pool.specialization && workCapacity(selected.budget, request) < Math.min(category[request.category], selected.budget.capacity)
              ? 'The active facility profile limits this workload’s shared physical allocation, including headroom.'
            : request.category === 'serving' ? 'Serving capacity and its headroom limit fulfillment.'
              : `${request.category === 'development' ? 'Development' : 'Research'} capacity, hardware, and fabric limit progress.`;
        }
        const physicalCUw = selected?.physical ?? 0, effective = selected?.effective ?? 0, memoryMU = selected?.memory ?? 0;
        const chargedMemory = selected?.chargedMemory ?? 0;
        const reserved = mulDiv(physicalCUw, checkedAdd(10_000, headroomBps), 10_000, 'ceil');
        if (selected) {
          // The host pool pays first; linked pools lend the rest, in pool order.
          let borrowed = Math.max(0, chargedMemory - selected.budget.memory);
          selected.budget.memory -= chargedMemory - borrowed;
          for (const lender of selected.budget.linked) {
            const lent = Math.min(lender.memory, borrowed);
            lender.memory -= lent; borrowed -= lent;
          }
          selected.budget.capacity -= reserved; category[request.category] -= reserved;
          if (facilityWorkClass(request) === 'serving') selected.budget.servingCapacity -= reserved;
          else if (facilityWorkClass(request) === 'training') selected.budget.trainingCapacity -= reserved;
          if (request.sharedAdapterMemory) for (const key of sharedAdapterKeys(request.sharedAdapterMemory)) selected.budget.adapterResidents.add(key);
        }
        fleet.reservedCU = checkedAdd(fleet.reservedCU, reserved); fleet.occupiedMemoryMU = checkedAdd(fleet.occupiedMemoryMU, chargedMemory);
        fleet.lastReservedMemoryMU = fleet.occupiedMemoryMU;
        fleet.lastGrants.push({ requestId: request.id, requestedWork: request.normalizedWorkCUw, grantedWork: effective, reason });
        if (reason && !fleet.lastBottleneck) fleet.lastBottleneck = reason;
        computeGrants.push({ requestId: request.id, physicalCUw, hardwareEffectiveCUw: effective, memoryMU,
          ...(request.sharedAdapterMemory ? { sharedMemoryMU: memoryMU - chargedMemory } : {}),
          ...(selected?.budget.pool.chipPrecision !== undefined ? { fitBps: chipFitBps(selected.budget.pool, request) } : {}),
          poolId: selected?.budget.pool.id ?? (request.poolId === 'auto' ? GENERAL_CLOUD_POOL : request.poolId) });
      }
      return { updates: { compute: next }, computeGrants };
    },
    handlers: {
      commit(state, context) {
        const result = infrastructureCommit(state, context), compute = result.updates!.compute!;
        const fabDeliveries = mirrorFabDeliveries(state, compute, context.week, content);
        const messages = [...chipCommit(state, context, compute), ...facilityRetrofitCommit(state, context, compute), ...rackRelocationCommit(state, context, compute),
          ...facilitySpecializationCommit(state, context, compute)];
        const hardwareSales = commitHardwareSales(compute, context.week);
        syncInfrastructureFleets(state, compute, content);
        return { ...result, updates: { compute }, facts: [...(result.facts ?? []), ...hardwareSales.facts],
          messages: [...(result.messages ?? []), ...fabDeliveries, ...messages, ...hardwareSales.messages] };
      },
      reserve: state => ({ ...fitOverAllocatedFleets(state), workRequests: [...infrastructureRequests(state, content), ...chipRequests(state), ...facilityRetrofitRequests(state, content), ...rackRelocationRequests(state), ...facilitySpecializationRequests(state)],
        materialRequests: facilityMaterialRequests(state) }),
      execute(state, context) {
        const next = advanceInfrastructure(state, context);
        advanceChips(state, context, next);
        advanceFacilityRetrofits(state, context, next);
        advanceRackRelocations(state, context, next);
        advanceFacilitySpecializations(state, context, next);
        for (const fleet of Object.values(next.fleets)) {
          fleet.lastWork = emptyWork();
          fleet.lastOperationsWork = 0;
        }
        const requests = new Map(context.resources.requests.map(request => [request.id, request]));
        const pools = new Map<string, ComputePool>();
        for (const companyId of Object.keys(next.fleets)) {
          const available = grantedPoolsByCompany.get(companyId) ?? getComputePools(state, companyId, content, context.resources.staffGrants);
          for (const pool of available) pools.set(`${companyId}:${pool.id}`, pool);
        }
        const variableNumerators = new Map<string, bigint>();
        for (const grant of context.resources.computeGrants) {
          const request = requests.get(grant.requestId);
          if (!request) throw new Error('A compute grant lost its workload request.');
          const fleet = next.fleets[request.companyId]; fleet.lastWork[request.category] = checkedAdd(fleet.lastWork[request.category], grant.physicalCUw);
          if (request.workClass === 'operations') fleet.lastOperationsWork = checkedAdd(fleet.lastOperationsWork, grant.physicalCUw);
          const pool = pools.get(`${request.companyId}:${grant.poolId}`);
          if (pool?.ownership === 'owned' && grant.physicalCUw) variableNumerators.set(request.companyId,
            (variableNumerators.get(request.companyId) ?? BigInt(0)) + ownedWorkNumerator(grant.physicalCUw, getPoolWorkCostRate(pool, request)));
        }
        const facts: LedgerFact[] = [];
        for (const fleet of Object.values(next.fleets)) {
          // A bankrupt company has stopped operating; it no longer rents or upkeeps anything.
          if (isBankrupt(state.slices.company.companies[fleet.companyId])) continue;
          const fact = (suffix: string, sourceId: string, amountCents: number, label: string, category: LedgerFact['category']) => {
            if (amountCents) facts.push({ id: `${fleet.companyId}:${suffix}:${context.week}`, companyId: fleet.companyId, week: context.week,
              sourceId, category, amountCents, label, kind: 'expense' });
          };
          fact('cloud-rent', 'general-cloud-reservation', cloudCost(fleet.cloudCU), 'Reserved general GPU capacity (energy included)', 'rent');
          fact('owned-fixed', 'owned-infrastructure', getInfrastructureBaseCost(state, fleet.companyId, content), 'Installed rack and commissioned site upkeep', 'operating');
          const shareBps = ownedWorkNonEnergyShareBps(state, fleet.companyId, context.week);
          const numerator = ownedWorkTariffNumerator(variableNumerators.get(fleet.companyId) ?? BigInt(0), shareBps) + BigInt(fleet.variableCostCarry);
          const cents = checkedInteger(Number(numerator / BigInt(RESOURCE_SCALE)), 'Owned work cost');
          fleet.variableCostCarry = Number(numerator % BigInt(RESOURCE_SCALE));
          fact('owned-variable', 'owned-gpu-work', cents, shareBps === 10000 ? 'Actual owned GPU work (physical CUw)' : 'Actual owned GPU work (excluding electricity)', 'operating');
        }
        return { updates: { compute: next }, facts };
      },
      resolve(state, context) {
        const result = resolveInfrastructure(state, context), compute = result.updates!.compute!;
        const messages = [...resolveChips(state, context, compute), ...resolveFacilityRetrofits(state, context, compute), ...resolveRackRelocations(state, context, compute),
          ...resolveFacilitySpecializations(state, context, compute)];
        return { ...result, updates: { compute }, messages: [...(result.messages ?? []), ...messages] };
      },
      settle: settleRivalRackSales,
      plan(state, context) {
        const serving = recordCustomerServing(state, context);
        const metering = recordComputeCosts(state, context, serving.updates?.compute ?? state.slices.compute, grantedPoolsByCompany);
        const compute = metering.updates?.compute ?? serving.updates?.compute ?? state.slices.compute;
        const modelServingCosts = recordModelServingCosts(state, context, grantedPoolsByCompany.get(state.playerCompanyId) ?? []);
        return { ...serving, updates: { compute: { ...compute, modelServingCosts } }, messages: [...(serving.messages ?? []), ...(metering.messages ?? [])] };
      },
    },
  };
}

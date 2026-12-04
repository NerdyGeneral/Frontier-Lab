import { CONTENT } from '../content/catalog';
import type { DomainModule, GameContent, GameState, LedgerFact, ModuleContext, ResourceFrame, WorkRequest } from '../contracts/types';
import { operationsSuspended } from '../core/cash-crisis';
import { createDefaultModules } from '../core/foundation-modules';
import { checkedAdd, mulDiv } from '../core/math';
import { drawOnce } from '../core/random';
import { getComputePools, getPoolWorkCapacityCU, poolSupportsWorkload, poolSupportsWorkloadKind } from './compute-pools';
import type { modelExecutionHints } from './model-runtime';

export interface TrainingPlacement {
  requiredMemoryMU: number;
  requiredMemoryRangeMU?: { minimum: number; maximum: number };
  trainingWorkCUw: number;
  requestPriority: number;
  hints: ReturnType<typeof modelExecutionHints>;
}

export interface TrainingReadiness {
  status: 'ready' | 'contended' | 'memory-shortfall' | 'no-compatible-pool' | 'no-development-compute' | 'unmeasured';
  requiredMemoryMU: number;
  requiredMemoryRangeMU?: TrainingPlacement['requiredMemoryRangeMU'];
  largestCompatiblePoolMU: number;
  largestCompatibleFreeMU: number | null;
  memoryShortfallMU: number;
  capacityShortfallMU: number;
  developmentCU: number;
  remainingDevelopmentCU: number | null;
  snapshotWeek: number | null;
  pools: { id: string; name: string; capacityMU: number; freeMU: number | null; servingMU: number | null; otherWorkMU: number | null }[];
  requiresFastFabric: boolean;
  incompatibility: 'fast-fabric' | 'hardware-fit' | 'no-capacity' | null;
  computeConstraint: 'unassigned' | 'offline' | 'suspended' | 'reserved' | null;
  computeReason: string | null;
}

/** Reuse the live reserve handlers and grants at the current boundary. Domain updates
 * emitted by reservation feed the next handler locally. No due orders or week phases advance. */
function reserveForTraining(state: Readonly<GameState>, candidate: WorkRequest, content: GameContent) {
  const modules = createDefaultModules(content);
  const resources: ResourceFrame = { requests: [], staffGrants: [], computeGrants: [] };
  const facts: LedgerFact[] = [];
  let snapshot = state;
  const context = (owner: DomainModule): ModuleContext => ({ week: state.week, phase: 'reserve', content, facts, resources,
    random: { draw: key => drawOnce(state.seed, owner.id + ':' + key) } });
  const reserveOrder = [...modules].sort((a, b) => Number(a.owns.includes('fleet')) - Number(b.owns.includes('fleet')));
  for (const owner of reserveOrder) {
    const result = owner.handlers.reserve?.(snapshot, context(owner));
    if (!result) continue;
    if (result.updates) snapshot = { ...snapshot, slices: { ...snapshot.slices, ...result.updates } };
    resources.requests.push(...(result.workRequests ?? []).filter(request => request.companyId === candidate.companyId));
    facts.push(...(result.facts ?? []));
  }
  const company = modules.find(module => module.owns.includes('company'))!;
  const compute = modules.find(module => module.owns.includes('compute'))!;
  const staffing = company.grantResources!(snapshot, context(company));
  resources.staffGrants = staffing.staffGrants ?? [];
  if (staffing.updates) snapshot = { ...snapshot, slices: { ...snapshot.slices, ...staffing.updates } };
  const pools = getComputePools(snapshot, candidate.companyId, content, resources.staffGrants);
  const requests = new Map(resources.requests.map(request => [request.id, request]));
  if (requests.has(candidate.id)) return undefined;
  resources.requests.push(candidate);
  // Allocations, pool selection, chip fit, fabric, workload ceilings and the exact
  // request order are all resolved by the scheduler. The added request does not ask for staff.
  const result = compute.grantResources!(snapshot, context(compute));
  const grants = result.computeGrants ?? [];
  const position = grants.findIndex(grant => grant.requestId === candidate.id);
  if (position < 0) return undefined;
  const occupancy = new Map<string, { serving: number; other: number }>();
  let usedDevelopmentCU = 0;
  for (const grant of grants.slice(0, position)) {
    const request = requests.get(grant.requestId)!;
    const occupied = occupancy.get(grant.poolId) ?? { serving: 0, other: 0 };
    const memory = grant.memoryMU - (grant.sharedMemoryMU ?? 0);
    if (request.category === 'serving') occupied.serving += memory;
    else occupied.other += memory;
    occupancy.set(grant.poolId, occupied);
    if (request.category === 'development') usedDevelopmentCU = checkedAdd(usedDevelopmentCU,
      mulDiv(grant.physicalCUw, 10_000 + (request.headroomBps ?? 0), 10_000, 'ceil'));
  }
  const placed = grants[position].hardwareEffectiveCUw > 0;
  const reason = result.updates?.compute?.fleets[candidate.companyId]?.lastGrants.find(grant => grant.requestId === candidate.id)?.reason;
  return { pools, occupancy, usedDevelopmentCU, placed, reason };
}

export function getTrainingReadiness(state: Readonly<GameState>, companyId: string, input: TrainingPlacement,
  content: GameContent = CONTENT): TrainingReadiness {
  const { requiredMemoryMU, requiredMemoryRangeMU, hints } = input;
  const developmentCU = state.slices.compute.fleets[companyId]?.allocation.development ?? 0;
  const requiresFastFabric = hints.requiresFastFabric === true || hints.modelArchitecture === 'sparse';
  const taskId = 'training-command-' + state.nextId;
  const request: WorkRequest = { id: taskId + ':work', companyId, taskId, category: 'development', poolId: 'auto',
    memoryMU: requiredMemoryMU, normalizedWorkCUw: input.trainingWorkCUw, priority: input.requestPriority, ...hints };
  const suspended = operationsSuspended(state, companyId);
  let observation: ReturnType<typeof reserveForTraining>;
  if (!suspended && state.slices.compute.fleets[companyId]) {
    try { observation = reserveForTraining(state, request, content); }
    catch { /* Only advertise measured availability when the dry-run completed. */ }
  }
  const provisioned = (observation?.pools ?? getComputePools(state, companyId, content)).filter(pool => pool.nominalCU > 0);
  const compatible = provisioned.filter(pool => poolSupportsWorkload(pool, request));
  const usable = suspended ? [] : compatible.filter(pool => pool.capacityCU > 0 && getPoolWorkCapacityCU(pool, request) > 0);
  const pools = usable.map(pool => {
    const occupied = observation?.occupancy.get(pool.id);
    const servingMU = observation ? occupied?.serving ?? 0 : null, otherWorkMU = observation ? occupied?.other ?? 0 : null;
    return { id: pool.id, name: pool.name, capacityMU: pool.memoryMU,
      freeMU: servingMU === null || otherWorkMU === null ? null : pool.memoryMU - servingMU - otherWorkMU, servingMU, otherWorkMU };
  });
  const largestCompatiblePoolMU = Math.max(0, ...pools.map(pool => pool.capacityMU));
  const largestCompatibleFreeMU = observation && pools.length ? Math.max(...pools.map(pool => pool.freeMU!)) : null;
  const remainingDevelopmentCU = observation ? developmentCU - observation.usedDevelopmentCU : null;
  const capacityShortfallMU = Math.max(0, requiredMemoryMU - largestCompatiblePoolMU);
  const memoryShortfallMU = Math.max(0, requiredMemoryMU - (largestCompatibleFreeMU ?? largestCompatiblePoolMU));
  const incompatibility = compatible.length ? null : requiresFastFabric && !provisioned.some(pool => pool.fastFabric) ? 'fast-fabric'
    : provisioned.some(pool => poolSupportsWorkloadKind(pool, request)) ? 'hardware-fit' : 'no-capacity';
  const status = !compatible.length ? 'no-compatible-pool' : !developmentCU || !usable.length ? 'no-development-compute'
    : capacityShortfallMU ? 'memory-shortfall' : !observation ? 'unmeasured' : observation.placed ? 'ready' : 'contended';
  const computeConstraint = suspended ? 'suspended' : !developmentCU ? 'unassigned' : compatible.length && !usable.length ? 'offline'
    : status === 'contended' && memoryShortfallMU === 0 ? 'reserved' : null;
  return { status, requiredMemoryMU, ...(requiredMemoryRangeMU ? { requiredMemoryRangeMU } : {}), largestCompatiblePoolMU, largestCompatibleFreeMU,
    memoryShortfallMU, capacityShortfallMU, developmentCU, remainingDevelopmentCU, snapshotWeek: observation ? state.week : null, pools,
    requiresFastFabric, incompatibility, computeConstraint, computeReason: observation?.reason || null };
}

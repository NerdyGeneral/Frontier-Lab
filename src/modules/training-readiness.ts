import { CONTENT } from '../content/catalog';
import type { GameContent, GameState, WorkRequest } from '../contracts/types';
import { operationsSuspended } from '../core/cash-crisis';
import { checkedAdd, mulDiv } from '../core/math';
import { getComputePools, getPoolWorkCapacityCU, poolSupportsWorkload, poolSupportsWorkloadKind, poolWorkMemoryMU } from './compute-pools';
import { observeComputeReservation } from './compute-reservation-view';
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
  selectedPoolId?: string;
  /** capacityMU and freeMU count the memory linked pools lend; `linked` marks the pools that share it. */
  pools: { id: string; name: string; capacityMU: number; freeMU: number | null; servingMU: number | null; otherWorkMU: number | null; linked?: true }[];
  requiresFastFabric: boolean;
  incompatibility: 'fast-fabric' | 'hardware-fit' | 'no-capacity' | null;
  computeConstraint: 'unassigned' | 'offline' | 'suspended' | 'reserved' | null;
  computeReason: string | null;
}

export function trainingPlacementRequest(state: Pick<GameState, 'nextId'>, companyId: string, input: TrainingPlacement): WorkRequest {
  const taskId = 'training-command-' + state.nextId;
  return { id: taskId + ':work', companyId, taskId, category: 'development', poolId: 'auto',
    memoryMU: input.requiredMemoryMU, normalizedWorkCUw: input.trainingWorkCUw, priority: input.requestPriority, ...input.hints };
}

export function readTrainingReservation(observed: NonNullable<ReturnType<typeof observeComputeReservation>>, candidate: WorkRequest) {
  const { pools, grants, fleet } = observed;
  const requests = new Map(observed.requests.map(request => [request.id, request]));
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
  const grant = grants[position];
  const placed = grant.hardwareEffectiveCUw > 0;
  const reason = fleet?.lastGrants.find(grant => grant.requestId === candidate.id)?.reason;
  return { pools, occupancy, usedDevelopmentCU, placed, grant, reason };
}

function reserveForTraining(state: Readonly<GameState>, candidate: WorkRequest, content: GameContent) {
  // The scheduler uses its normal fit, allocations and priorities. This preview adds only GPU work.
  const observed = observeComputeReservation(state, candidate.companyId, content, candidate);
  return observed && readTrainingReservation(observed, candidate);
}

export function getTrainingReadiness(state: Readonly<GameState>, companyId: string, input: TrainingPlacement,
  content: GameContent = CONTENT): TrainingReadiness {
  const { requiredMemoryMU, requiredMemoryRangeMU, hints } = input;
  const developmentCU = state.slices.compute.fleets[companyId]?.allocation.development ?? 0;
  const requiresFastFabric = hints.requiresFastFabric === true || hints.modelArchitecture === 'sparse';
  const request = trainingPlacementRequest(state, companyId, input);
  const suspended = operationsSuspended(state, companyId);
  let observation: ReturnType<typeof reserveForTraining>;
  if (!suspended && state.slices.compute.fleets[companyId]) {
    try { observation = reserveForTraining(state, request, content); }
    catch { /* Only advertise measured availability when the dry-run completed. */ }
  }
  const provisioned = (observation?.pools ?? getComputePools(state, companyId, content)).filter(pool => pool.nominalCU > 0);
  const compatible = provisioned.filter(pool => poolSupportsWorkload(pool, request));
  const usable = suspended ? [] : compatible.filter(pool => pool.capacityCU > 0 && getPoolWorkCapacityCU(pool, request) > 0);
  // Linked pools share one memory budget for training: what any of them hosts or serves comes out of it.
  const linkedOccupiedMU = provisioned.filter(pool => pool.linkedMemoryMU !== undefined).reduce((sum, pool) => {
    const occupied = observation?.occupancy.get(pool.id);
    return sum + (occupied?.serving ?? 0) + (occupied?.other ?? 0);
  }, 0);
  const pools = usable.map(pool => {
    const occupied = observation?.occupancy.get(pool.id);
    const servingMU = observation ? occupied?.serving ?? 0 : null, otherWorkMU = observation ? occupied?.other ?? 0 : null;
    const linked = pool.linkedMemoryMU !== undefined, capacityMU = poolWorkMemoryMU(pool);
    return { id: pool.id, name: pool.name, capacityMU,
      freeMU: servingMU === null || otherWorkMU === null ? null : linked ? capacityMU - linkedOccupiedMU : pool.memoryMU - servingMU - otherWorkMU,
      servingMU, otherWorkMU, ...(linked ? { linked: true as const } : {}) };
  });
  const largestCompatiblePoolMU = Math.max(0, ...pools.map(pool => pool.capacityMU));
  const largestCompatibleFreeMU = observation && pools.length ? Math.max(...pools.map(pool => pool.freeMU!)) : null;
  const selectedPoolId = observation?.placed && pools.some(pool => pool.id === observation.grant.poolId) ? observation.grant.poolId : undefined;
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
    ...(selectedPoolId ? { selectedPoolId } : {}),
    requiresFastFabric, incompatibility, computeConstraint, computeReason: observation?.reason || null };
}

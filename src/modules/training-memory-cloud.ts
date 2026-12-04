import { CONTENT } from '../content/catalog';
import { RESOURCE_SCALE, type CommandPayload, type GameContent, type GameState } from '../contracts/types';
import { checkedAdd, mulDiv } from '../core/math';
import { createComputeModule } from './compute';
import { GENERAL_CLOUD_POOL, getComputePools, poolSupportsWorkload } from './compute-pools';
import { getTrainingReadiness, type TrainingPlacement, type TrainingReadiness } from './training-readiness';

type CloudRentCommand = Extract<CommandPayload, { kind: 'set_cloud_capacity' }>;

export type TrainingCloudUpgrade = { kind: 'pending' | 'limit' | 'unmeasured' }
  | { kind: 'offer'; payload: CloudRentCommand; additionalMemoryMU: number; projectedFreeMU: number };

function changesCloud(payload: CommandPayload): boolean {
  return payload.kind === 'set_cloud_capacity' || payload.kind === 'set_batch_capacity'
    || payload.kind === 'apply_studio_plan' && payload.commands.some(command => command.kind === 'set_cloud_capacity');
}

/** Forecast the ordinary cloud reservation against the same workload and week's resource grants. */
export function getTrainingCloudUpgrade(state: Readonly<GameState>, placement: TrainingPlacement, readiness: TrainingReadiness,
  content: GameContent = CONTENT): TrainingCloudUpgrade | null {
  if (!readiness.memoryShortfallMU || readiness.computeConstraint === 'suspended') return null;
  const companyId = state.playerCompanyId;
  const cloud = getComputePools(state, companyId, content).find(pool => pool.id === GENERAL_CLOUD_POOL);
  if (!cloud || !poolSupportsWorkload(cloud, { category: 'development', ...placement.hints })) return null;
  if (state.queuedCommands.some(command => command.companyId === companyId && changesCloud(command.payload))) return { kind: 'pending' };

  const poolId = cloud.id;
  const memoryPerCU = content.hardware.find(hardware => hardware.id === cloud.hardwareId)!.memoryMUPerCU;
  const current = readiness.pools.find(pool => pool.id === cloud.id);
  const occupiedMU = current?.freeMU == null ? 0 : current.capacityMU - current.freeMU;
  const target = checkedAdd(readiness.requiredMemoryMU, occupiedMU);
  const maxCU = content.firstSale.maxCloudCU;
  if (!memoryPerCU || cloud.nominalCU >= maxCU) return { kind: 'limit' };
  const firstCU = Math.min(maxCU, Math.max(cloud.nominalCU + RESOURCE_SCALE, mulDiv(target, 1, memoryPerCU, 'ceil') * RESOURCE_SCALE));
  const compute = createComputeModule(content);
  function project(cu: number) {
    const payload: CloudRentCommand = { kind: 'set_cloud_capacity', cu };
    const command = { id: 'training-memory-cloud-preview', companyId, issuedForWeek: state.week + 1, payload };
    if (compute.validateCommand!(state, command, content)) return null;
    const { updates } = compute.applyCommand!(state, command, content);
    const projected = { ...state, slices: { ...state.slices, ...updates } };
    const pool = getTrainingReadiness(projected, companyId, placement, content).pools.find(row => row.id === poolId);
    return pool?.freeMU == null ? null : { payload, freeMU: pool.freeMU, capacityMU: pool.capacityMU };
  }

  let estimate = project(firstCU);
  if (estimate && estimate.freeMU < placement.requiredMemoryMU && firstCU < maxCU) {
    const shortage = placement.requiredMemoryMU - estimate.freeMU;
    estimate = project(Math.min(maxCU, firstCU + mulDiv(shortage, 1, memoryPerCU, 'ceil') * RESOURCE_SCALE));
  }
  if (!estimate) return { kind: 'unmeasured' };
  if (estimate.freeMU < placement.requiredMemoryMU) return estimate.payload.cu === maxCU ? { kind: 'limit' } : { kind: 'unmeasured' };
  return { kind: 'offer', payload: estimate.payload, additionalMemoryMU: estimate.capacityMU - cloud.memoryMU, projectedFreeMU: estimate.freeMU };
}

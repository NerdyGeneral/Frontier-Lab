'use client';

import { RESOURCE_SCALE } from '../contracts/types';
import { formatUnits } from '../core/math';
import type { TrainingReadiness } from '../modules/training-readiness';
import { Metric, Metrics } from './components';

const memory = (units: number) => `${units > 0 && units < RESOURCE_SCALE / 10_000 ? '<0.0001' : formatUnits(units)} MU`;

function readinessAdvice(readiness: TrainingReadiness): string {
  if (readiness.incompatibility === 'fast-fabric') return 'Use compatible owned GPUs connected by fast fabric.';
  if (readiness.incompatibility === 'hardware-fit') return 'Check which hardware groups support this model’s architecture and training workload.';
  if (readiness.computeConstraint === 'suspended') return 'Clear unpaid bills to resume training.';
  if (readiness.computeConstraint === 'offline' || readiness.pools.length === 0) return readiness.computeReason ?? 'Bring a compatible GPU pool online in Compute.';
  if (readiness.capacityShortfallMU > 0) return 'Expand a compatible pool or reduce the training workspace.';
  if (readiness.memoryShortfallMU > 0) return 'Earlier work uses the memory this run needs. Review competing jobs or add capacity.';
  if (readiness.computeConstraint === 'unassigned') return 'Assign Development compute for training.';
  if (readiness.remainingDevelopmentCU === 0) return 'Earlier jobs use the assigned Development compute.';
  if (readiness.status === 'contended') return readiness.computeReason ?? 'The workspace fits. This setup has no GPU grant available for the run.';
  if (readiness.largestCompatibleFreeMU === null) return 'Free memory could not be estimated from the current setup.';
  return 'The training workspace fits in one compatible pool.';
}

export function TrainingReadinessSummary({ readiness, canRecompute, onReviewResources }: {
  readiness: TrainingReadiness; canRecompute: boolean; onReviewResources?: () => void;
}) {
  const { requiredMemoryMU, requiredMemoryRangeMU, largestCompatibleFreeMU, largestCompatiblePoolMU, memoryShortfallMU,
    remainingDevelopmentCU, developmentCU, capacityShortfallMU, incompatibility, snapshotWeek, pools } = readiness;
  const bestPool = largestCompatibleFreeMU === null
    ? pools.find(pool => pool.capacityMU === largestCompatiblePoolMU)
    : pools.find(pool => pool.freeMU === largestCompatibleFreeMU);
  const hasRange = requiredMemoryRangeMU && requiredMemoryRangeMU.minimum !== requiredMemoryRangeMU.maximum;
  const requirement = hasRange
    ? `${memory(requiredMemoryRangeMU.minimum)}–${memory(requiredMemoryRangeMU.maximum)}` : memory(requiredMemoryMU);
  const freeUnknown = largestCompatibleFreeMU === null;
  const shortage = memoryShortfallMU > 0 || pools.length === 0;
  const totals = bestPool ? `${bestPool.name} · ${memory(bestPool.capacityMU)} total` : null;
  const use = bestPool?.servingMU != null && bestPool.otherWorkMU != null
    ? [bestPool.servingMU > 0 && `${memory(bestPool.servingMU)} serving`, bestPool.otherWorkMU > 0 && `${memory(bestPool.otherWorkMU)} other work`].filter(Boolean).join(' · ')
    : '';
  const shortfall = freeUnknown || pools.length === 0 ? capacityShortfallMU : memoryShortfallMU;
  const shortfallLabel = freeUnknown || pools.length === 0 ? 'Capacity shortfall' : 'Memory shortfall';

  return <section className="training-readiness" aria-label="Training readiness" data-memory-shortage={shortage || undefined}>
    <header><h3>Training memory</h3>{snapshotWeek !== null && <p className="small-note">Current setup · Week {snapshotWeek}</p>}</header>
    <Metrics>
      <Metric label="Needed in one pool">{requirement}</Metric>
      <Metric label="Most free in one pool">{pools.length === 0 ? 'No compatible pool' : freeUnknown ? 'Unavailable' : memory(largestCompatibleFreeMU)}</Metric>
      <Metric label={shortfallLabel}>{memory(shortfall)}{hasRange && <small> at {memory(requiredMemoryMU)} forecast</small>}</Metric>
    </Metrics>
    {totals && <p className="small-note">{totals}{use && ` · ${use}`}</p>}
    <p className="small-note" role="status">{readinessAdvice(readiness)}{canRecompute && capacityShortfallMU > 0 && incompatibility !== 'fast-fabric' && ' Recompute activations uses 25% less standard memory and 25% more work.'}</p>
    <p className="small-note">Development allocation {formatUnits(developmentCU)} CU{remainingDevelopmentCU !== null && <> · {formatUnits(remainingDevelopmentCU)} CU left after earlier work</>}. Training work in CUw can span weeks.</p>
    {onReviewResources ? <button type="button" className="training-text-action" onClick={onReviewResources}>Review staff and compute</button>
      : <a href="#compute">Review staff and compute</a>}
  </section>;
}

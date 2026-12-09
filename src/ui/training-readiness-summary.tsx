'use client';

import type { ReactNode } from 'react';
import { RESOURCE_SCALE } from '../contracts/types';
import { formatUnits } from '../core/math';
import type { TrainingReadiness } from '../modules/training-readiness';
import { Metric, Metrics } from './components';

export const trainingMemory = (units: number) => `${units > 0 && units < RESOURCE_SCALE / 10_000 ? '<0.0001' : formatUnits(units)} MU`;

function readinessAdvice(readiness: TrainingReadiness, linked: boolean): string {
  if (readiness.incompatibility === 'fast-fabric') return 'Use compatible owned GPUs connected by fast fabric.';
  if (readiness.incompatibility === 'hardware-fit') return 'Check which hardware groups support this model’s architecture and training workload.';
  if (readiness.computeConstraint === 'suspended') return 'Clear unpaid bills to resume training.';
  if (readiness.computeConstraint === 'offline' || readiness.pools.length === 0) return readiness.computeReason ?? 'Bring a compatible GPU pool online in Compute.';
  if (readiness.capacityShortfallMU > 0) return linked ? 'The full workspace is larger than your linked pools together.' : 'The full workspace must fit in one compatible pool.';
  if (readiness.memoryShortfallMU > 0) return 'Earlier work is using memory that this draft needs.';
  if (readiness.computeConstraint === 'unassigned') return 'Assign Development compute for training.';
  if (readiness.remainingDevelopmentCU === 0) return 'Earlier jobs use the assigned Development compute.';
  if (readiness.status === 'contended') return readiness.computeReason ?? 'The workspace fits. This setup has no GPU grant available for the run.';
  if (readiness.largestCompatibleFreeMU === null) return 'Free memory could not be estimated from the current setup.';
  return linked ? 'The training workspace fits across your linked pools.' : 'The training workspace fits in one compatible pool.';
}

export interface TrainingMemoryDraftOption {
  label: string;
  memoryMU: number;
  extraWorkCUw?: number;
  onUse: () => void;
}

export function TrainingReadinessSummary({ readiness, draftOptions, customFoundation, rackUpgrade, cloudUpgrade,
  competingWorkHref = '#compute', fastFabricHref = '#technology/R14', onReviewResources }: {
  readiness: TrainingReadiness;
  draftOptions?: TrainingMemoryDraftOption[];
  customFoundation?: boolean;
  rackUpgrade?: ReactNode;
  cloudUpgrade?: ReactNode;
  competingWorkHref?: string;
  fastFabricHref?: string;
  onReviewResources?: () => void;
}) {
  const { requiredMemoryMU, requiredMemoryRangeMU, largestCompatibleFreeMU, largestCompatiblePoolMU, memoryShortfallMU,
    remainingDevelopmentCU, developmentCU, capacityShortfallMU, incompatibility, snapshotWeek, pools } = readiness;
  const selectedPool = pools.find(pool => pool.id === readiness.selectedPoolId);
  const bestPool = selectedPool ?? (largestCompatibleFreeMU === null
    ? pools.find(pool => pool.capacityMU === largestCompatiblePoolMU)
    : pools.find(pool => pool.freeMU === largestCompatibleFreeMU));
  // Pools behind fast fabric share memory for training once Linked memory pools is researched.
  const linked = bestPool?.linked === true;
  const hasRange = requiredMemoryRangeMU && requiredMemoryRangeMU.minimum !== requiredMemoryRangeMU.maximum;
  const requirement = hasRange
    ? `${trainingMemory(requiredMemoryRangeMU.minimum)}–${trainingMemory(requiredMemoryRangeMU.maximum)}` : trainingMemory(requiredMemoryMU);
  const freeUnknown = largestCompatibleFreeMU === null;
  const shortage = memoryShortfallMU > 0 || pools.length === 0;
  const use = bestPool?.servingMU != null && bestPool.otherWorkMU != null
    ? [bestPool.servingMU > 0 && `${trainingMemory(bestPool.servingMU)} serving`, bestPool.otherWorkMU > 0 && `${trainingMemory(bestPool.otherWorkMU)} other work`].filter(Boolean).join(' · ')
    : '';
  const shortfall = freeUnknown || pools.length === 0 ? capacityShortfallMU : memoryShortfallMU;
  const shortfallLabel = freeUnknown || pools.length === 0 ? 'Capacity shortfall' : 'Memory shortfall';
  const showUpgrades = shortage && readiness.computeConstraint !== 'suspended';

  return <section className="training-readiness" aria-label="Training readiness" data-memory-shortage={shortage || undefined}>
    <header><h3>Training memory</h3>{snapshotWeek !== null && <p className="small-note">Current setup · Week {snapshotWeek}</p>}</header>
    <p className="small-note" role="status">{readinessAdvice(readiness, linked)}</p>
    <Metrics>
      <Metric label={linked ? 'Needed across linked pools' : 'Needed in one pool'}>{requirement}</Metric>
      <Metric label={linked ? 'Free across linked pools' : selectedPool ? 'Free on selected pool' : 'Most free in one pool'}>{pools.length === 0 ? 'No compatible pool' : freeUnknown ? 'Unavailable'
        : trainingMemory(selectedPool?.freeMU ?? largestCompatibleFreeMU)}</Metric>
      {!selectedPool && <Metric label={shortfallLabel}>{trainingMemory(shortfall)}{hasRange && <small> at {trainingMemory(requiredMemoryMU)} forecast</small>}</Metric>}
    </Metrics>
    {bestPool && <p className="small-note" data-training-pool={bestPool.id}>
      {selectedPool && 'Selected pool · '}{bestPool.name} · {trainingMemory(bestPool.capacityMU)} total{linked && ' with linked pools'}{use && ` · ${use}`}
    </p>}
    {showUpgrades && <div className="training-memory-upgrades">
      <h4>Fix memory</h4>
      {!freeUnknown && memoryShortfallMU > 0 && use && <p className="small-note"><a href={competingWorkHref}>Review competing work</a>{capacityShortfallMU === 0 && ' and free memory in the compatible pool.'}</p>}
      {cloudUpgrade}
      {rackUpgrade}
      {incompatibility === 'fast-fabric' && <p className="small-note"><a href={fastFabricHref}>Review fast fabric</a> for your owned site.</p>}
      {draftOptions?.map(({ label, memoryMU, extraWorkCUw, onUse }) => <div key={label} className="training-memory-draft-option">
        <button type="button" className="training-text-action" onClick={onUse}>{label}</button>
        <span className="small-note">{trainingMemory(memoryMU)} needed{extraWorkCUw ? ' · +' + formatUnits(extraWorkCUw) + ' CUw update work' : ''}</span>
      </div>)}
      {customFoundation && <p className="small-note">Use <strong>Size &amp; shape</strong> in the architecture editor to lower the workspace requirement.</p>}
    </div>}
    <p className="small-note">Development allocation {formatUnits(developmentCU)} CU{remainingDevelopmentCU !== null && <> · {formatUnits(remainingDevelopmentCU)} CU left after earlier work</>}. Training work in CUw can span weeks.</p>
    {onReviewResources ? <button type="button" className="training-text-action" onClick={onReviewResources}>Review staff and compute</button>
      : <a href="#compute">Review staff and compute</a>}
  </section>;
}

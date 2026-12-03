import { RESOURCE_SCALE } from '../contracts/types';
import type { StudioLearningSchedule } from '../contracts/training-studio';
import { checkedInteger, mulDiv } from '../core/math';
export interface FiniteOutcomeInput {
  anchorBps: number; targetBps: number; completedWork: number; requiredWork: number;
  relevantEvidence: number; requiredEvidence: number; qualityBps: number; ceilingBps?: number;
  schedule?: StudioLearningSchedule;
}

/** The early and late curves bend only work progress. Evidence still caps attainment. */
export function scheduledLearningProgress(progress: number, schedule?: StudioLearningSchedule): number {
  if (schedule === 'early') return mulDiv(progress, 2 * RESOURCE_SCALE - progress, RESOURCE_SCALE);
  if (schedule === 'late') return mulDiv(progress, progress, RESOURCE_SCALE);
  return progress;
}

/** Fixed lineage anchor, finite evidence and absolute targets prevent repeated-run compounding. */
export function finiteOutcome(input: FiniteOutcomeInput): number {
  const { anchorBps, targetBps, completedWork, requiredWork, relevantEvidence, requiredEvidence, qualityBps } = input;
  const ceiling = input.ceilingBps ?? 10000;
  for (const n of [anchorBps, targetBps, completedWork, requiredWork, relevantEvidence, requiredEvidence, qualityBps, ceiling]) checkedInteger(n);
  if (!requiredWork || !requiredEvidence || [anchorBps, targetBps, qualityBps, ceiling].some(n => n > 10000)) throw new Error('Invalid finite training target.');
  const workProgress = mulDiv(Math.min(completedWork, requiredWork), RESOURCE_SCALE, requiredWork);
  const progress = Math.min(scheduledLearningProgress(workProgress, input.schedule), mulDiv(Math.min(relevantEvidence, requiredEvidence), RESOURCE_SCALE, requiredEvidence));
  const attainment = mulDiv(progress, qualityBps, 10000);
  const gap = mulDiv(Math.abs(targetBps - anchorBps), attainment, RESOURCE_SCALE, 'nearest');
  return Math.max(0, Math.min(ceiling, anchorBps + (targetBps >= anchorBps ? gap : -gap)));
}

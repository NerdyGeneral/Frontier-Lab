import { RESOURCE_SCALE as U } from '../contracts/types';
import type { StudioCheckpointSchedule, StudioRunPriority, StudioRunProfile, StudioRunWorkspace } from '../contracts/training-studio';
import { TRAINING_PROFILES } from './wave2-lab';
import { TRAINING_WORKSPACES } from './model-designs';

/* Layer 4 of the training studio, Run (docs/MODEL_AND_AI_DESIGN.md section 7): risk profile,
 * training workspace, checkpoint schedule, priority and branching for custom designs. The
 * profiles and workspaces are the guided tables, now open to custom designs; Balanced keeps no
 * variance for a custom design, because today's custom runs are fixed and the default must not
 * change them. Authored simulation tradeoffs, not claims about real model engineering. */

export interface RunProfileDefinition { id: StudioRunProfile; name: string; workMultiplierBps: number; targetBonusBps: number; varianceBps: number; researchId: string | null; description: string }
export const RUN_PROFILES: readonly RunProfileDefinition[] = [
  { id: 'stable', name: TRAINING_PROFILES.stable.name, workMultiplierBps: TRAINING_PROFILES.stable.workMultiplierBps, targetBonusBps: TRAINING_PROFILES.stable.targetBonusBps,
    varianceBps: TRAINING_PROFILES.stable.varianceBps, researchId: 'R4', description: '10% more work. Each skill lands within 1 point of its target, fixed for the plan.' },
  { id: 'balanced', name: TRAINING_PROFILES.balanced.name, workMultiplierBps: 10000, targetBonusBps: 0, varianceBps: 0, researchId: null,
    description: 'Normal work. The result is exactly the forecast.' },
  { id: 'ambitious', name: TRAINING_PROFILES.ambitious.name, workMultiplierBps: TRAINING_PROFILES.ambitious.workMultiplierBps, targetBonusBps: TRAINING_PROFILES.ambitious.targetBonusBps,
    varianceBps: TRAINING_PROFILES.ambitious.varianceBps, researchId: 'R4', description: '40% more work for 4 more points on each trained skill, up to its ceiling. Each skill lands within 5 points, fixed for the plan.' },
];

export interface RunWorkspaceDefinition { id: StudioRunWorkspace; name: string; memoryBps: number; workBps: number; researchId: string | null; description: string }
export const RUN_WORKSPACES: readonly RunWorkspaceDefinition[] = [
  { id: 'standard', name: 'Standard', memoryBps: 10000, workBps: 10000, researchId: null, description: 'Normal training memory and work.' },
  { id: 'recompute', name: TRAINING_WORKSPACES.recompute.name, memoryBps: TRAINING_WORKSPACES.recompute.memoryBps, workBps: TRAINING_WORKSPACES.recompute.workBps,
    researchId: TRAINING_WORKSPACES.recompute.researchId, description: '25% less training memory, 25% more work. Fits a run into a smaller pool.' },
  { id: 'large-batch', name: TRAINING_WORKSPACES['large-batch'].name, memoryBps: TRAINING_WORKSPACES['large-batch'].memoryBps, workBps: TRAINING_WORKSPACES['large-batch'].workBps,
    researchId: TRAINING_WORKSPACES['large-batch'].researchId, description: '50% more training memory, 15% less work. Finishes sooner on a big pool.' },
];

export interface CheckpointScheduleDefinition { id: StudioCheckpointSchedule; name: string; researchId: string | null; description: string }
/** Every 10%: as guided automated checkpoints, 50% and 100% free and each other point `U / 4`. */
export const CHECKPOINT_SCHEDULES: readonly CheckpointScheduleDefinition[] = [
  { id: 'midpoint', name: 'At 50% and the end', researchId: null, description: 'No extra work.' },
  { id: 'stage-ends', name: 'At every stage end', researchId: 'T1', description: '0.25 CUw for each after the first.' },
  { id: 'every-10', name: 'Every 10%', researchId: 'R3', description: 'Ten saved versions; 0.25 CUw for each of the eight extra.' },
];
export const EVERY_10_CHECKPOINTS = { stepBps: 1000, freeAtBps: [5000, 10000] as readonly number[], overheadCUw: U / 4 } as const;

export interface RunPriorityDefinition { id: StudioRunPriority; name: string; requestPriority: number; description: string }
/** Work request priority (lower is granted first). Serving (0) and deployments (10) still come
 * first; evaluations are 20 and data preparation 30. One rushed run per company. */
export const RUN_PRIORITIES: readonly RunPriorityDefinition[] = [
  { id: 'normal', name: 'Normal', requestPriority: 40, description: 'Runs after evaluations and data preparation.' },
  { id: 'rush', name: 'Rush', requestPriority: 15, description: 'Goes ahead of evaluations, data preparation and other runs. Customers are still served first.' },
];
export const RUSH_RULES = { maxPerCompany: 1, evaluationPriority: 20, preparationPriority: 30 } as const;

/** Branching from a saved checkpoint (Standalone forkQuote SO25): the branch pays its design fee x
 * the share of the source run left after the checkpoint, at least 20%. Two discounted branches per
 * checkpoint. Stage-end checkpoints need T1; midpoint and 10% checkpoints need R3. */
export const BRANCH_RULES = { minimumFeeShareBps: 2000, maxBranchesPerCheckpoint: 2, stageEndResearchId: 'T1', otherResearchId: 'R3' } as const;

export const runProfile = (id: StudioRunProfile) => RUN_PROFILES.find(item => item.id === id)!;
export const runWorkspace = (id: StudioRunWorkspace) => RUN_WORKSPACES.find(item => item.id === id)!;
export const runPriority = (id: StudioRunPriority) => RUN_PRIORITIES.find(item => item.id === id)!;

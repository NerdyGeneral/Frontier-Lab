import type { GameState, ModelVersion, TrainingRun } from '../contracts/types';
import { isActiveLabJob } from '../contracts/wave1';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { StudioRunReceipt } from '../contracts/training-studio';
import { BRANCH_RULES, RUSH_RULES, runPriority, runProfile, runWorkspace } from '../content/training-studio-run';
import { drawOnce } from '../core/random';
import { mulDiv } from '../core/math';

/* Layer 4 of the training studio, Run (docs/MODEL_AND_AI_DESIGN.md section 7): the run receipt a
 * design freezes at admission, its work and memory, the risk profile's fixed draw, rush priority
 * and branching from a saved checkpoint. Neutral choices (balanced, standard, normal, no branch)
 * change nothing: the work is the budget and the memory the design's workspace. */

/** The run choices of a design, as numbers frozen at admission. */
export function studioRunReceipt(spec: Pick<ModelDesignSpec, 'run'>, branch: StudioRunReceipt['branch'] = null): StudioRunReceipt {
  const profile = runProfile(spec.run.profile), workspace = runWorkspace(spec.run.workspace);
  return { profileWorkBps: profile.workMultiplierBps, targetBonusBps: profile.targetBonusBps, workspaceWorkBps: workspace.workBps, workspaceMemoryBps: workspace.memoryBps,
    requestPriority: runPriority(spec.run.priority).requestPriority, branch };
}
/** Required work: the budget times the profile's work, then times the workspace's work, rounded up. */
export function studioRunWork(budget: number, run: Pick<StudioRunReceipt, 'profileWorkBps' | 'workspaceWorkBps'>): number {
  return mulDiv(mulDiv(budget, run.profileWorkBps, 10000, 'ceil'), run.workspaceWorkBps, 10000, 'ceil');
}
/** Training memory of the workspace, rounded up. */
export function studioRunMemory(memory: number, run: Pick<StudioRunReceipt, 'workspaceMemoryBps'>): number {
  return mulDiv(memory, run.workspaceMemoryBps, 10000, 'ceil');
}

/** The risk profile's result for each core skill, in bps within +-variance. The draw is the lab's
 * seeded draw (`ctx.random.draw` of the lab module) keyed by the plan's result identity, so
 * renaming, re-queuing, or changing only the checkpoints, workspace or priority gives the same result. */
export function studioProfileDraw(seed: string, resultIdentity: string, domain: string, varianceBps: number): number {
  if (!varianceBps) return 0;
  return Math.floor(drawOnce(seed, 'lab:studio-profile:' + resultIdentity.slice(-64) + ':' + domain) * (2 * varianceBps + 1)) - varianceBps;
}

/** The checkpoint a branch continues: the saved version, its run, where in the run it was saved,
 * and whether it is a stage end. Undefined unless the model is a checkpoint before the end of a
 * custom run of the same company. */
export interface BranchSource { checkpoint: ModelVersion; run: TrainingRun; atBps: number; stageEnd: boolean }
export function branchSource(state: Readonly<GameState>, modelId: string): BranchSource | undefined {
  const checkpoint = state.slices.models.versions[modelId];
  const run = checkpoint?.trainingRunId ? state.slices.models.trainingRuns[checkpoint.trainingRunId] : undefined;
  if (!checkpoint || !run?.plan?.modelDesign || run.companyId !== checkpoint.companyId || checkpoint.id === run.outputModelId) return;
  const point = run.plan.checkpoints.find(item => item.atBps < 10000 && checkpoint.id === 'checkpoint-' + run.id + (item.atBps === 5000 ? '' : '-' + item.atBps));
  if (!point) return;
  const stages = run.plan.modelDesign.studio.stages, work = mulDiv(run.requiredWork, point.atBps, 10000, 'ceil');
  return { checkpoint, run, atBps: point.atBps, stageEnd: stages.length > 1 && stages.some(stage => stage.endWork === work) };
}
/** The share of the full setup fee a branch pays: the share of the source run left, at least 20%. */
export function branchFeeShareBps(remainingShareBps: number): number { return Math.max(BRANCH_RULES.minimumFeeShareBps, remainingShareBps); }
export function branchFee(fullFeeCents: number, feeShareBps: number): number { return mulDiv(fullFeeCents, feeShareBps, 10000, 'nearest'); }
/** Runs (and queued commands other than `commandId`) that branch from this checkpoint. */
export function branchesFrom(state: Readonly<GameState>, checkpointModelId: string, companyId: string, commandId?: string): number {
  const runs = Object.values(state.slices.models.trainingRuns).filter(run => run.companyId === companyId && run.plan?.modelDesign?.studio.run?.branch?.checkpointModelId === checkpointModelId).length;
  const queued = state.queuedCommands.filter(command => command.id !== commandId && command.companyId === companyId && command.payload.kind === 'start_training'
    && command.payload.modelDesign?.run?.branch === true && command.payload.baseModelId === checkpointModelId).length;
  return runs + queued;
}
/** Why a branch cannot start, or undefined. Same datasets as the source run, research for the
 * kind of checkpoint, and at most two discounted branches per checkpoint. */
export function branchRejection(state: Readonly<GameState>, companyId: string, baseModelId: string, packetIds: readonly string[] | undefined, known: (id: string) => boolean, commandId?: string): string | undefined {
  const source = branchSource(state, baseModelId);
  if (!source || source.run.companyId !== companyId) return 'Branch from a checkpoint your own custom run saved before it finished.';
  const research = source.stageEnd ? BRANCH_RULES.stageEndResearchId : BRANCH_RULES.otherResearchId;
  if (!known(research)) return `Complete ${research} before branching from ${source.stageEnd ? 'a stage-end' : 'this'} checkpoint.`;
  if (packetIds && [...new Set(packetIds)].sort().join() !== [...source.run.plan!.corpus.packetIds].sort().join())
    return 'A branch keeps the datasets of the run it continues. Select exactly those datasets.';
  if (branchesFrom(state, baseModelId, companyId, commandId) >= BRANCH_RULES.maxBranchesPerCheckpoint)
    return `This checkpoint has already been branched ${BRANCH_RULES.maxBranchesPerCheckpoint} times. Improve it as an ordinary run instead.`;
}
/** The remaining share of the source run after the checkpoint a design continues. */
export function branchReceipt(state: Readonly<GameState>, baseModelId: string, fullFeeCents: number): StudioRunReceipt['branch'] {
  const source = branchSource(state, baseModelId); if (!source) return null;
  const remainingShareBps = 10000 - source.atBps, feeShareBps = branchFeeShareBps(remainingShareBps);
  return { checkpointModelId: baseModelId, remainingShareBps, feeShareBps, fullFeeCents };
}

/** Unfinished rushed runs and queued rushed commands of a company, other than `commandId`. */
export function rushedRuns(state: Readonly<GameState>, companyId: string, commandId?: string): number {
  const runs = Object.values(state.slices.models.trainingRuns).filter(run => run.companyId === companyId && isActiveLabJob(run.status) && run.plan?.modelDesign?.spec.run.priority === 'rush').length;
  const queued = state.queuedCommands.filter(command => command.id !== commandId && command.companyId === companyId && command.payload.kind === 'start_training' && command.payload.modelDesign?.run?.priority === 'rush').length;
  return runs + queued;
}
/** A company with a customer deployment has something a rush would delay. */
export function hasReleasedProduct(state: Readonly<GameState>, companyId: string): boolean {
  return Object.values(state.slices.products.deployments).some(deployment => deployment.companyId === companyId && deployment.status === 'active');
}
export function rushRejection(state: Readonly<GameState>, companyId: string, commandId?: string): string | undefined {
  if (!hasReleasedProduct(state, companyId)) return 'Rush priority needs a released product: release a model to customers first.';
  if (rushedRuns(state, companyId, commandId) >= RUSH_RULES.maxPerCompany) return 'Only one run can be rushed at a time. Finish the rushed run first, or keep this one at normal priority.';
}

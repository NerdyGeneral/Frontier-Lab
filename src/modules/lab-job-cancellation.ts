import type { DomainResult, GameCommand, GameState, Rejection } from '../contracts/types';
import { isActiveLabJob } from '../contracts/wave1';
import { labCancellationFactId } from '../core/lab-cancellation-validation';
import { developmentPlanForCommand } from './development-plans';

function ownedRecord<T>(records: Record<string, T>, id: string): T | undefined {
  return Object.hasOwn(records, id) ? records[id] : undefined;
}

export function labJobForCancellation(state: Readonly<GameState>, jobId: string) {
  const { data, models } = state.slices;
  return ownedRecord(data.preparationJobs, jobId) ?? ownedRecord(models.trainingRuns, jobId)
    ?? ownedRecord(models.evaluationRuns, jobId) ?? ownedRecord(models.sandboxRuns ?? {}, jobId);
}

export function labJobCancellationIssue(state: Readonly<GameState>, companyId: string, jobId: string, commandId?: string): Rejection | undefined {
  const job = labJobForCancellation(state, jobId);
  if (!job || job.companyId !== companyId) return { code: 'NOT_READY', message: 'Choose one of your unfinished Lab jobs.' };
  if (!isActiveLabJob(job.status)) return { code: 'NO_IMPROVEMENT', message: job.status === 'cancelled' ? 'This Lab job was already cancelled.' : 'This Lab job is complete and its result is saved.' };
  if (!('environmentId' in job)) {
    const stage = job.id.slice(job.id.indexOf('-') + 1);
    const plan = developmentPlanForCommand(state, stage);
    if (plan && plan.status !== 'cancelled' && plan.status !== 'review') return { code: 'NOT_READY', message: 'Manage this stage from its active development plan.' };
  }
  if (state.queuedCommands.some(other => other.id !== commandId && other.companyId === companyId && (
    (other.payload.kind === 'cancel_lab_job' || other.payload.kind === 'set_job_paused') && other.payload.jobId === jobId
    || other.payload.kind === 'set_sandbox_run_paused' && other.payload.runId === jobId)))
    return { code: 'ALREADY_ACTIVE', message: 'A change to this Lab job is already scheduled.' };
}

export function applyLabJobCancellation(state: Readonly<GameState>, command: GameCommand): DomainResult {
  if (command.payload.kind !== 'cancel_lab_job') throw new Error('Expected a Lab cancellation.');
  const { jobId } = command.payload;
  const data = Object.hasOwn(state.slices.data.preparationJobs, jobId) ? structuredClone(state.slices.data) : undefined;
  const models = data ? undefined : structuredClone(state.slices.models);
  const job = data?.preparationJobs[jobId] ?? models?.trainingRuns[jobId] ?? models?.evaluationRuns[jobId] ?? models?.sandboxRuns?.[jobId];
  if (!job) throw new Error('This Lab job no longer exists.');
  job.status = 'cancelled';
  job.cancellation = { commandId: command.id, week: state.week };
  if ('lastProgress' in job) { job.lastProgress = 0; job.lastBottleneck = 'Cancelled by you.'; }
  return {
    updates: data ? { data } : { models: models! },
    facts: [{ id: labCancellationFactId(jobId, command.id), companyId: command.companyId, week: state.week, sourceId: jobId,
      category: 'operating', kind: 'expense', amountCents: 0, label: 'Lab job cancellation' }],
    messages: [{ companyId: command.companyId, category: 'project', message: `Cancelled ${jobId}. Paid work and saved results were retained.` }],
  };
}

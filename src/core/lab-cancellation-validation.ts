import type { GameState } from '../contracts/types';
import type { LabCancellation, LabJobStatus } from '../contracts/wave1';
import { canonicalStateHash } from './canonical';

export function labCancellationFactId(jobId: string, commandId: string): string {
  return 'lab-cancel:' + canonicalStateHash([jobId, commandId]);
}

export function assertLabCancellation(state: GameState, job: { id: string; companyId: string; startedWeek: number;
  status: LabJobStatus; cancellation?: LabCancellation; lastProgress?: number }): void {
  const cancellation = job.cancellation;
  if (job.status !== 'cancelled') {
    if (cancellation !== undefined) throw new Error('Only a cancelled Lab job may have a cancellation receipt.');
    return;
  }
  if (!cancellation || Object.keys(cancellation).sort().join() !== 'commandId,week'
    || typeof cancellation.commandId !== 'string' || !Object.hasOwn(state.commandReceipts, cancellation.commandId)
    || !Number.isSafeInteger(cancellation.week) || cancellation.week <= job.startedWeek || cancellation.week > state.week
    || (job.lastProgress !== undefined && job.lastProgress !== 0)) throw new Error('Lab cancellation has invalid progress or timing.');
  const receipt = state.commandReceipts[cancellation.commandId];
  const factId = labCancellationFactId(job.id, cancellation.commandId);
  const ledgerEntry = state.slices.company.ledger.find(entry => entry.id === factId);
  if (receipt.status !== 'accepted' || receipt.week !== cancellation.week || state.slices.company.postedFacts[factId] !== true
    || (ledgerEntry && (ledgerEntry.companyId !== job.companyId || ledgerEntry.sourceId !== job.id || ledgerEntry.week !== cancellation.week
      || ledgerEntry.category !== 'operating' || ledgerEntry.kind !== 'expense' || ledgerEntry.amountCents !== 0))) {
    throw new Error('Lab cancellation is missing its accepted job receipt.');
  }
}

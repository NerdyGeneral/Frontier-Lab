import type { GameState } from '../contracts/types';
import type { ResearchJobCancellation, ResearchJobStatus } from '../contracts/research-job-cancellation';
import { researchCancellationFactId } from '../modules/research-jobs';

interface CancellableResearchJob {
  id: string;
  companyId: string;
  status: ResearchJobStatus;
  startedWeek: number;
  lastProgress: number;
  cancellation?: ResearchJobCancellation;
}

export function assertResearchJobCancellation(state: GameState, job: CancellableResearchJob): void {
  const { cancellation } = job;
  if (job.status !== 'cancelled') {
    if (cancellation !== undefined) throw new Error('An uncancelled research job has a cancellation receipt.');
    return;
  }
  if (!cancellation || typeof cancellation !== 'object' || Array.isArray(cancellation) || Object.keys(cancellation).length !== 2
    || !Number.isSafeInteger(cancellation.week) || cancellation.week <= job.startedWeek || cancellation.week > state.week
    || typeof cancellation.commandId !== 'string' || !Object.hasOwn(state.commandReceipts, cancellation.commandId) || job.lastProgress !== 0) {
    throw new Error('Research cancellation has an invalid receipt, boundary or progress.');
  }
  const admission = state.commandReceipts[cancellation.commandId];
  const factId = researchCancellationFactId(job.id, cancellation.commandId);
  const { postedFacts, ledger } = state.slices.company;
  const fact = ledger.find(item => item.id === factId);
  if (admission.status !== 'accepted' || admission.week !== cancellation.week || postedFacts[factId] !== true
    || (fact && (fact.companyId !== job.companyId || fact.sourceId !== job.id || fact.week !== cancellation.week
      || fact.amountCents !== 0 || fact.category !== 'operating' || fact.kind !== 'expense'))) {
    throw new Error('Research cancellation lacks its exact accepted command and ledger proof.');
  }
}

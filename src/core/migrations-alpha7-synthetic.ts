import type { GameState } from '../contracts/types';

/** Alpha.6 only admitted teachers without synthetic ancestry. A finished audit
 * keeps its recorded quality, and work in flight keeps its original quality rule. */
export function backfillSyntheticGenerations(state: GameState): void {
  for (const job of Object.values(state.slices.data.syntheticJobs ?? {})) {
    job.dataGeneration ??= 1;
    job.resultQualityBps ??= job.audit?.qualityBps ?? Math.min(job.teacherScoreBps, job.teacherReliabilityBps, job.sourceQualityBps);
  }
  for (const packet of Object.values(state.slices.data.packets)) {
    if (packet.synthetic) packet.synthetic.generation ??= 1;
  }
}

export type ResearchJobStatus = 'running' | 'paused' | 'complete' | 'cancelled';

export interface ResearchJobCancellation {
  week: number;
  commandId: string;
}

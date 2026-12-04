import type { ResearchJobStatus } from '../contracts/research-job-cancellation';
import type { ResearchProject, ResearchSlice } from '../contracts/wave2-lab';

export function isOpenResearchJob(status: ResearchJobStatus): status is 'running' | 'paused' {
  return status === 'running' || status === 'paused';
}

export function findResearchProject(research: Pick<ResearchSlice, 'projects'>, companyId: string, researchId: string): ResearchProject | undefined {
  return Object.values(research.projects).find(project => project.companyId === companyId
    && project.researchId === researchId && project.status !== 'cancelled');
}

export function researchCancellationFactId(jobId: string, commandId: string): string {
  return `research-cancellation:${jobId}:${commandId}`;
}

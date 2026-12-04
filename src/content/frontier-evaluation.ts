import { RESOURCE_SCALE as U } from '../contracts/types';
import type { DesignDomain } from '../contracts/model-design';

export const FRONTIER_DIMENSIONS = [
  { id: 'generalization', name: 'Generalization', domain: 'conversation' },
  { id: 'autonomous-learning', name: 'Autonomous learning', domain: 'reasoning' },
  { id: 'long-term-planning', name: 'Long-term planning', domain: 'reasoning' },
  { id: 'cross-domain-reasoning', name: 'Cross-domain reasoning', domain: 'multimodal' },
  { id: 'knowledge-retention', name: 'Knowledge retention', domain: 'longContext' },
  { id: 'scientific-problem-solving', name: 'Scientific problem-solving', domain: 'coding' },
  { id: 'reliability-and-control', name: 'Reliability & control', domain: 'reasoning' },
  { id: 'tool-experimentation', name: 'Tool experimentation', domain: 'tools' },
] as const satisfies readonly { id: string; name: string; domain: DesignDomain }[];

/** V1's benchmark and admission terms remain fixed for saved runs. */
export const FRONTIER_EVALUATION_V1 = {
  protocol: 1,
  workCUw: 16 * U,
  researchStaff: 3 * U,
  maxScoreBps: 9900,
  qualificationDimensionBps: 6500,
  qualificationAverageBps: 7200,
  casesPerDimension: 20,
  firstCaseBps: 3000,
  caseStepBps: 300,
  defaultConfidentErrorBps: 1000,
  controlBaseBps: 1200,
  generalizationWeights: [65, 35],
  learningWeights: [60, 25, 15],
  planningWeights: [55, 30, 15],
  crossDomainWeights: [50, 50],
  retentionWeights: [58, 42],
  scienceWeights: [42, 34, 24],
  toolsWeights: [50, 28, 22],
} as const;

export const FRONTIER_EVALUATION_SUITE = {
  id: 'frontier-capability-1',
  name: 'Frontier capability suite',
  cases: FRONTIER_DIMENSIONS.length * FRONTIER_EVALUATION_V1.casesPerDimension,
  workCUw: FRONTIER_EVALUATION_V1.workCUw,
  researchStaff: FRONTIER_EVALUATION_V1.researchStaff,
  requiredResearch: 'verify2',
  description: 'Measure eight frontier dimensions on this exact model. A paid capability report is required. The results can support an era milestone or a research assistant upgrade.',
} as const;

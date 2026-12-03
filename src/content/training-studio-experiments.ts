import type { DesignDomain } from '../contracts/model-design';
import type { StudioExperimentId, StudioTrialMethod } from '../contracts/studio-experiments';
import { RESOURCE_SCALE as U } from '../contracts/types';

export const STUDIO_EXPERIMENT_IDS = ['T5', 'T12', 'T16'] as const;
/** The current Studio discoveries share two lines for failed experiments to inform. */
export const STUDIO_EXPERIMENT_LINES: Readonly<Partial<Record<string, 'design' | 'methods'>>> = {
  T5: 'design', T16: 'design', T12: 'methods', T17: 'methods',
};
export const STUDIO_EXPERIMENTS: Record<StudioExperimentId, { name: string; description: string; metric: DesignDomain }> = {
  T5: { name: 'Neuro-symbolic backbones', description: 'Use a rule engine to check and support reasoning.', metric: 'reasoning' },
  T12: { name: 'Model merging', description: 'Combine related specialist models and test the result.', metric: 'coding' },
  T16: { name: 'Retrieval-native designs', description: 'Use a smaller network with a maintained reference store.', metric: 'documents' },
};

/** Section 12 and release 1.2 §5.2/11.4. The row retains the worked resource terms. */
export const STUDIO_TRIAL_METHODS: Record<StudioTrialMethod, {
  name: string; feeBps: number; points: number; uncertaintyBps: number; work: number; staff: number; canAccept: boolean;
}> = {
  pilot: { name: 'Pilot trial', feeBps: 5500, points: 18, uncertaintyBps: 1200, work: 3 * U, staff: U, canAccept: false },
  controlled: { name: 'Controlled trial', feeBps: 10000, points: 32, uncertaintyBps: 500, work: 6 * U, staff: 2 * U, canAccept: true },
  replication: { name: 'Replication trial', feeBps: 17500, points: 48, uncertaintyBps: 200, work: 8 * U, staff: 3 * U, canAccept: true },
};
export const STUDIO_EXPERIMENT_RULES = {
  outcomes: {
    strong: { weightBps: 2500, scaleBps: 13000 },
    'as-forecast': { weightBps: 5000, scaleBps: 10000 },
    weak: { weightBps: 2500, scaleBps: 5000 },
  },
  prototypeRangeBps: 3000, thresholdRatioBps: 9000,
  minimumTrialThresholdBps: 3000,
  baseTrialFeeCents: 140000, maximumObservedBps: 9900, minimumUncertaintyBps: 50,
  maximumTrialsPerCompany: 240, requestPriority: 55,
  failure: { behaviorUnits: 60, qualityBps: 8000, staffDiscountBps: 2500 },
} as const;

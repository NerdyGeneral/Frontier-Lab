import type { TrialMethodId } from '../contracts/technology-trials';

interface TechnologyTrialMethod {
  id: TrialMethodId;
  name: string;
  feeBps: number;
  workBps: number;
  uncertaintyBps: number;
  acceptable: boolean;
}

/** Expansion 1.2 §5.2. Earlier Studio prototypes retain their own budgets. */
export const TECHNOLOGY_TRIAL_METHODS: Readonly<Record<TrialMethodId, TechnologyTrialMethod>> = {
  pilot: { id: 'pilot', name: 'Pilot trial', feeBps: 5500, workBps: 5500, uncertaintyBps: 1200, acceptable: false },
  controlled: { id: 'controlled', name: 'Controlled trial', feeBps: 10000, workBps: 10000, uncertaintyBps: 500, acceptable: true },
  replication: { id: 'replication', name: 'Replication', feeBps: 17500, workBps: 15000, uncertaintyBps: 200, acceptable: true },
};

export const TECHNOLOGY_TRIAL_RULES = {
  archiveLimit: 240,
  minUncertaintyBps: 50,
  pointsPerStaffWeek: 16,
  pointsPerComputeWeek: 6,
  requestPriority: 55,
} as const;

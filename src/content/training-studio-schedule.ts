import type { StudioLearningSchedule } from '../contracts/training-studio';

interface LearningScheduleDefinition {
  name: string;
  researchId: string | null;
  computeRatioBps: number;
  finalTargetDeltaBps: number;
  extraVarianceBps: number;
  description: string;
}

/** Learning schedules change progress and results without changing the paid compute budget. */
export const LEARNING_SCHEDULES = {
  even: { id: 'even', name: 'Even', researchId: null, computeRatioBps: 10000, finalTargetDeltaBps: 0, extraVarianceBps: 0,
    description: 'Build skills evenly as training progresses.' },
  early: { id: 'early', name: 'Early gains', researchId: 'R3', computeRatioBps: 10000, finalTargetDeltaBps: -200, extraVarianceBps: 0,
    description: 'By halfway, the work counts for three quarters of the possible gain. Final skill targets are 2 points lower.' },
  late: { id: 'late', name: 'Late gains', researchId: 'R3', computeRatioBps: 10000, finalTargetDeltaBps: 150, extraVarianceBps: 0,
    description: 'Earn a quarter of the work-based gain by halfway. Final skill targets are 1.5 points higher, up to their ceilings.' },
  efficient: { id: 'efficient', name: 'Efficient', researchId: 'T14', computeRatioBps: 11800, finalTargetDeltaBps: 0, extraVarianceBps: 200,
    description: 'Get 18% more learning from the same compute budget. Core skill results can vary by 2 more points.' },
} as const satisfies { [Schedule in StudioLearningSchedule]: LearningScheduleDefinition & { id: Schedule } };

const U = 1_000_000_000;

/** The choices a safe rollout makes on the lab's behalf. Each step is the ordinary release command. */
export const SAFE_ROLLOUT_RULES = {
  /** The rehearsal fails when the candidate gives this many fewer useful answers, or this many
   * more confident errors, than the current model on the same reserved cases. */
  rehearsalToleranceCases: 5,
  /** Live test: share of paid requests, completed requests needed in each cohort, and the
   * candidate's work allowance. */
  liveTestShareBps: 1000 as const,
  liveTestSampleFloor: 100,
  liveTestBudgetCUw: 32 * U,
} as const;

/** The upper bound a researched Frontier family may use. Smaller family caps stay in Studio. */
export const ERA_FRONTIER_MAX_MILLIONS = 1_024_000;
export const BASE_FRONTIER_MAX_MILLIONS = 500_000;

/** Cumulative era effects are bounded even when later releases add more technologies. */
export const ERA_DESIGN_MULTIPLIER_MINIMUMS = {
  servingWorkBps: 3500,
  residentMemoryBps: 4000,
  reliabilityFailureBps: 2500,
  evidenceBps: 6000,
  checkpointOverheadBps: 5000,
  sessionMemoryBps: 4000,
} as const;
export const ERA_DESIGN_COMPUTE_EFFICIENCY_MAX_BPS = 40_000;
export const ERA_DESIGN_DELTA_LIMITS = {
  capacityBonusBps: 1500,
  verifiedDeltaBps: 3000,
  retentionDeltaBps: 3000,
  controlDeltaBps: 3000,
  reasoningCeilingDeltaBps: 3000,
} as const;

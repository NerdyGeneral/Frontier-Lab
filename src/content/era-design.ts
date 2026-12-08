/** The upper bound a researched Frontier family may use (Stellar-scale representations, arch7). Smaller family caps stay in Studio. */
export const ERA_FRONTIER_MAX_MILLIONS = 262_144_000;
export const BASE_FRONTIER_MAX_MILLIONS = 500_000;

/** Cumulative era effects are bounded even when later releases add more technologies. */
export const ERA_DESIGN_MULTIPLIER_MINIMUMS = {
  servingWorkBps: 1000,
  residentMemoryBps: 4000,
  reliabilityFailureBps: 2500,
  evidenceBps: 6000,
  checkpointOverheadBps: 5000,
  scaleCostBps: 10,
  sessionMemoryBps: 1500,
} as const;
export const ERA_DESIGN_COMPUTE_EFFICIENCY_MAX_BPS = 250_000;
export const ERA_DESIGN_DELTA_LIMITS = {
  capacityBonusBps: 1500,
  verifiedDeltaBps: 4000,
  retentionDeltaBps: 3000,
  controlDeltaBps: 4000,
  reasoningCeilingDeltaBps: 3000,
} as const;

import { RESOURCE_SCALE as U } from '../contracts/types';

/**
 * Release 1.1: how a rival recovers from a cash crisis under the same rules as the player.
 * The planner proposes one command a week, the first in `crisisOrder` that applies and that
 * the owner module accepts. Each still passes the crisis allow-list in the engine.
 * Slot, term-loan, equity and incident rules arrive with those systems.
 */
export const RIVAL_FINANCE_RULES = {
  /** In a cash crisis: borrow first, then cut costs. */
  crisisOrder: ['take_emergency_loan', 'allocate_compute', 'set_cloud_capacity', 'dismiss_staff', 'set_job_paused'] as const,
  /** A rival in a crisis keeps at least this much cloud capacity for its customers. */
  crisisMinCloudCU: 4 * U,
  /** Cloud capacity is released down to the serving allocation rounded up to this step. */
  crisisCloudStepCU: U,
} as const;

import { RESOURCE_SCALE as U } from '../contracts/types';

/**
 * Release 1.1: how a rival recovers from a cash crisis under the same rules as the player.
 * The planner proposes one command a week, the first in `crisisOrder` that applies and that
 * the owner module accepts. Each still passes the crisis allow-list in the engine.
 * Ordinary capital and incident decisions use the same company and Fleet commands.
 */
export const RIVAL_FINANCE_RULES = {
  /** In a cash crisis: borrow first, then cut costs. */
  crisisOrder: ['take_emergency_loan', 'allocate_compute', 'set_cloud_capacity', 'dismiss_staff', 'set_job_paused', 'clear_model_slot', 'raise_equity_round'] as const,
  /** A rival in a crisis keeps at least this much cloud capacity for its customers. */
  crisisMinCloudCU: 4 * U,
  /** Cloud capacity is released down to the serving allocation rounded up to this step. */
  crisisCloudStepCU: U,
  termLoanMinWeeksOfBaseCost: 8,
  termLoanWeeksOfBaseCost: 16,
  termLoanTermWeeks: 52 as const,
  /** A rival buys back one equity step only while outside investors hold a majority... */
  buybackBelowFounderBps: 5_000,
  /** ...and its spare budget covers the price this many times. */
  buybackBudgetMultiple: 4,
} as const;

export const RIVAL_SLOT_ORDER = {
  frontier: ['service-monitor', 'research-assistant', 'support-agent', 'data-curator'],
  efficient: ['service-monitor', 'data-curator', 'support-agent', 'research-assistant'],
  enterprise: ['service-monitor', 'support-agent', 'data-curator', 'research-assistant'],
} as const;

export const RIVAL_SLOT_RESEARCH = {
  frontier: ['R1A'],
  efficient: ['R1A', 'R2A'],
  enterprise: ['R1A', 'R6', 'R9', 'R9A'],
} as const;

export const RIVAL_SLOT_RULES = {
  minFitBps: 4_500,
  replaceMarginBps: 800,
  oversightBps: 5_000,
  maxShareOfSpareServingBps: 5_000,
} as const;

export const RIVAL_INCIDENT_RULES = { compensationCostBps: 20_000 } as const;

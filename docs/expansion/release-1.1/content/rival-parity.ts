/**
 * Release 1.1 — how rival planners use slots, finance and incident responses under the
 * same rules as the player. Target path: src/content/rival-parity.ts
 *
 * Rival styles come from RIVAL_STARTS (src/core/wave2-state.ts:6-9): atlas 'frontier',
 * swift 'efficient', harbor 'enterprise'. The planner (src/modules/rivals.ts:186) proposes at
 * most one ordinary command per rival per plan step; these tables only order its choices.
 * All values new.
 */
import type { RivalState } from '../contracts/wave2-market';
import type { SlotId } from './slots';

const U = 1_000_000_000;

/** Which empty slot a rival fills first. A slot is skipped until its requirements are met. */
export const RIVAL_SLOT_ORDER: Readonly<Record<RivalState['style'], readonly SlotId[]>> = {
  frontier: ['service-monitor', 'research-assistant', 'support-agent', 'data-curator'],
  efficient: ['service-monitor', 'data-curator', 'support-agent', 'research-assistant'],
  enterprise: ['service-monitor', 'support-agent', 'data-curator', 'research-assistant'],
};

export const RIVAL_SLOT_RULES = {
  /** A rival only slots a model whose fit for that slot is at least this. */
  minFitBps: 4_500,
  /** Replace an assigned model when another evaluated version beats its fit by this much. */
  replaceMarginBps: 800,
  oversightBps: 5_000,
  /** Rivals cap a slot's scale at this share of their spare serving allocation. */
  maxShareOfSpareServingBps: 5_000,
  minScaleCU: U / 4,
} as const;

/** Rivals put these discoveries ahead of the existing campaign priorities once a product is live, so slots unlock (src/modules/rivals.ts:340-343). */
export const RIVAL_SLOT_RESEARCH: Readonly<Record<RivalState['style'], readonly string[]>> = {
  frontier: ['R1A'],
  efficient: ['R1A', 'R2A'],
  enterprise: ['R1A', 'R6', 'R9', 'R9A'],
};

export const RIVAL_FINANCE_RULES = {
  /** In a cash crisis: emergency loan first, then cost cuts (SPEC §9.2). */
  crisisOrder: ['take_emergency_loan', 'allocate_compute', 'set_cloud_capacity', 'dismiss_staff', 'set_job_paused', 'clear_model_slot'] as const,
  /** Take a 52-week term loan when protecting cash, no loan is open, and the quoted limit covers this many weeks of base cost. */
  termLoanMinWeeksOfBaseCost: 8,
  termLoanTermWeeks: 52 as const,
  /** Borrow at most this many weeks of base cost (and never above the quoted limit). */
  termLoanWeeksOfBaseCost: 16,
  /** Rivals raise the next equity round only while protecting cash and only if the round is open to them. */
  raiseEquityWhenProtectingCash: true,
  /** Rivals never pay dividends in 1.1. */
  payDividends: false,
} as const;

/** Incident responses: compensate if the budget covers 2 x cost, otherwise investigate. */
export const RIVAL_INCIDENT_RULES = {
  compensateIfBudgetCoversMultipleBps: 20_000,
} as const;

import type { CommandPayload, CompanyRecord, GameContent, GameState } from '../contracts/types';
import { DIVIDEND_RULES } from '../content/finance';
import { checkedAdd } from './math';
import { getKnownWeeklyBaseCost } from './selectors';
import { slotAssignmentId } from '../contracts/fleet';
import { fixedEnergyRateBps } from '../modules/industry-energy';
import { defenderLimitCU } from '../modules/world-model-availability';

/** Weeks a company has to clear unpaid bills before it goes bankrupt. */
export const CRISIS_WEEKS = 4;
/** Emergency loan terms offered today. A loan already taken keeps the terms stored on it. */
export const LOAN_RULES = {
  /** The loan covers the unpaid bills plus this many weeks of known base cost. */
  runwayWeeks: 4,
  /** Repaid in this many weekly instalments. */
  termWeeks: 26,
  /** Total repaid, as a percentage of the amount borrowed. */
  repaymentPercent: 130,
};
export const LOAN_RUNWAY_WEEKS = LOAN_RULES.runwayWeeks;
export const LOAN_TERM_WEEKS = LOAN_RULES.termWeeks;
export const LOAN_REPAYMENT_PERCENT = LOAN_RULES.repaymentPercent;
export const CRISIS_COMMAND_MESSAGE = 'Only cost-cutting and financing are available during a cash crisis. Clear the unpaid bills first.';
export const BANKRUPT_MESSAGE = 'This company ran out of time to pay its bills and the run has ended. Review or export it, or start a new lab.';

export const isBankrupt = (company: Readonly<CompanyRecord> | undefined): boolean => company?.bankruptWeek !== undefined;

/** A company (the player's by default) has unpaid bills and is inside its recovery window. */
export function inCashCrisis(state: Readonly<GameState>, companyId: string = state.playerCompanyId): boolean {
  const company = state.slices.company.companies[companyId];
  return !!company && company.arrearsCents > 0 && !isBankrupt(company);
}

/** Whether a company's staff, compute, serving and jobs are stopped. Every company,
 * the player and rivals alike, keeps operating through a cash crisis and stops only
 * at bankruptcy. */
export function operationsSuspended(state: Readonly<GameState>, companyId: string): boolean {
  const company = state.slices.company.companies[companyId];
  return !!company && isBankrupt(company);
}

/** Commands a company in a cash crisis may still give: ones that cut cost, stop
 * work, sell something, or raise cash. Starting or expanding anything is refused. */
export function crisisAllows(payload: CommandPayload, state: Readonly<GameState>, companyId: string): boolean {
  switch (payload.kind) {
    case 'set_site_automation': return payload.plan===null;
    case 'set_model_offline': return payload.offline;
    case 'rename_company': case 'dismiss_staff': case 'set_staff_allocation': case 'assign_founder': case 'allocate_compute':
    case 'set_dataset_archived': case 'rename_model': case 'set_model_archived': case 'set_models_archived': case 'claim_government_grant':
    case 'set_model_pinned': case 'set_model_housekeeping':
    case 'sell_rack_to_rival': case 'license_research_to_rival': case 'license_patent_to_rival': case 'stop_release_canary': case 'retire_product':
    case 'set_product_terms': case 'set_business_renewal': case 'take_emergency_loan': case 'clear_model_slot': case 'raise_equity_round':
    case 'take_term_loan': case 'repay_term_loan': case 'repay_emergency_loan':
    case 'accept_cloud_tender': case 'set_cloud_spot_offer': case 'license_chip_design':
      return true;
    case 'set_defender_limit': return payload.limitCU <= defenderLimitCU(state, companyId);
    case 'set_overhaul_threshold': return payload.thresholdBps === null;
    case 'sign_energy_contract': return fixedEnergyRateBps(state.slices.industry.energy.nextSpotBps, payload.termWeeks) < state.slices.industry.energy.nextSpotBps;
    case 'configure_model_slot': {
      const slot = state.slices.fleet.assignments[slotAssignmentId(companyId, payload.slotId, payload.scopeId)];
      return !!slot && payload.scaleCU <= slot.scaleCU;
    }
    case 'set_cloud_capacity': return payload.cu <= state.slices.compute.fleets[companyId].cloudCU;
    case 'set_rack_parked': return payload.parked === true;
    case 'set_product_efficiency_enabled': case 'set_runtime_guardrail_enabled': return payload.enabled === false;
    case 'set_slot_automation': return payload.enabled === false;
    case 'respond_to_incident': return payload.response === 'investigate';
    case 'pay_dividend': case 'buy_back_equity': case 'assign_model_slot': case 'package_operational_logs': return false;
    case 'apply_studio_plan': return payload.commands.every(member => crisisAllows(member as CommandPayload, state, companyId));
    // Ending an assurance contract early can carry a penalty, so it waits for the crisis to end.
    case 'cancel_assurance_contract': return false;
    default: {
      const kind: string = payload.kind;
      if (kind.startsWith('cancel_')) return true;
      if (kind.endsWith('_paused')) return (payload as { paused?: unknown }).paused === true;
      return false;
    }
  }
}

export interface EmergencyLoanTerms { principalCents: number; totalRepaidCents: number; weeklyPaymentCents: number; termWeeks: number }
export const LOAN_CHANGE_COMMANDS = ['take_term_loan', 'take_emergency_loan', 'repay_term_loan', 'repay_emergency_loan'] as const;

export function loanChangeQueued(state: Readonly<GameState>, companyId: string, exceptId?: string): boolean {
  return state.queuedCommands.some(command => command.companyId === companyId && command.id !== exceptId
    && LOAN_CHANGE_COMMANDS.some(kind => kind === command.payload.kind));
}

/** What the lender offers today. The amount is fixed when the loan is drawn. The weekly cost it
 * covers is the known base cost, which already includes any term-loan instalments. */
export function emergencyLoanTerms(state: Readonly<GameState>, content: GameContent, companyId: string = state.playerCompanyId): EmergencyLoanTerms {
  const company = state.slices.company.companies[companyId];
  const principalCents = checkedAdd(company.arrearsCents, LOAN_RULES.runwayWeeks * getKnownWeeklyBaseCost(state, content, { companyId }));
  const totalRepaidCents = Math.ceil(principalCents * LOAN_RULES.repaymentPercent / 100);
  return { principalCents, totalRepaidCents, weeklyPaymentCents: Math.ceil(totalRepaidCents / LOAN_RULES.termWeeks), termWeeks: LOAN_RULES.termWeeks };
}

/** Why the emergency loan is unavailable, or null when it can be drawn. */
export function emergencyLoanBlocker(state: Readonly<GameState>, companyId: string, atWeek = state.week + 1, exceptId?: string): string | null {
  const company = state.slices.company.companies[companyId];
  if (!company) return 'The company does not exist.';
  if (isBankrupt(company)) return BANKRUPT_MESSAGE;
  if (company.loan && company.loan.remainingCents > 0) return 'The emergency loan is still being repaid. Only one can be open at a time.';
  // An open term loan does not block the rescue: its instalments are part of the weekly cost the
  // emergency loan covers. Only the reverse is refused (no new term loan while this one is open).
  if (loanChangeQueued(state, companyId, exceptId)) return 'A loan change is already queued.';
  if (company.arrearsCents <= 0) return 'An emergency loan is offered only while bills are unpaid.';
  const dividend = company.finance?.dividends.at(-1);
  if (dividend && atWeek - dividend.week < DIVIDEND_RULES.emergencyLoanCooldownWeeks)
    return `Emergency borrowing is available from Week ${dividend.week + DIVIDEND_RULES.emergencyLoanCooldownWeeks}, after the dividend cooldown.`;
  return null;
}

export type TermLoanWeeks = 52 | 104;
export type EquityRoundId = 'seed' | 'series-a' | 'growth' | 'industrial';

export type FinanceCommand =
  | { kind: 'take_term_loan'; amountCents: number; termWeeks: TermLoanWeeks }
  | { kind: 'repay_term_loan' }
  | { kind: 'repay_emergency_loan' }
  | { kind: 'raise_equity_round'; roundId: EquityRoundId }
  | { kind: 'pay_dividend'; amountCents: number };

export interface LoanAprAdjustment {
  reason: 'low-trust' | 'high-trust' | 'recent-unsafe-answer' | 'investor-confidence';
  deltaBps: number;
}

export interface TermLoan {
  id: string;
  takenWeek: number;
  termWeeks: TermLoanWeeks;
  principalCents: number;
  balanceCents: number;
  /** The priced APR that opened the loan, before a possible covenant step-up. */
  baseAprBps: number;
  aprBps: number;
  pricing: { optionAprBps: number; adjustments: LoanAprAdjustment[] };
  weeklyPaymentCents: number;
  elapsedWeeks: number;
  interestPaidCents: number;
  covenantStrikes: number;
  steppedUp: boolean;
}

export interface ClosedLoan {
  id: string;
  takenWeek: number;
  closedWeek: number;
  principalCents: number;
  interestPaidCents: number;
  early: boolean;
}

export interface EquityRoundRecord {
  roundId: EquityRoundId;
  week: number;
  commandId: string;
  amountCents: number;
  stakeBps: number;
  valuationMultiplierBps: number;
  founderAfterBps: number;
}

export interface DividendRecord { week: number; commandId: string; amountCents: number; founderCents: number }
export interface RevenueWindowRow { week: number; recurringCents: number; incidentCostCents: number }

export interface CompanyFinance {
  termLoan: TermLoan | null;
  closedLoans: ClosedLoan[];
  rounds: EquityRoundRecord[];
  dividends: DividendRecord[];
  founderProceedsCents: number;
  investorProceedsCents: number;
  revenueWindow: RevenueWindowRow[];
}

export function emptyCompanyFinance(): CompanyFinance {
  return { termLoan: null, closedLoans: [], rounds: [], dividends: [], founderProceedsCents: 0, investorProceedsCents: 0, revenueWindow: [] };
}

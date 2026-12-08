import type { EquityRoundId, TermLoanWeeks } from '../contracts/finance';

/**
 * Release 1.1 — finance: term loans, equity rounds, dividends. Target path: src/content/finance.ts
 *
 * Money is integer cents; rates are basis points. Standalone money is whole dollars at
 * the same opening scale ($48,000 in both), so Standalone dollars x100 = cents.
 *
 * Sources: Standalone engine.js L252-L257 (EQUITY_ROUNDS), L421-L449 (loanDue, loanQuote,
 * equityQuote, dividendCapacity, settleDebt), L3435-L3442 (equity, borrow, repay-loan,
 * dividend actions). The emergency loan stays in src/core/cash-crisis.ts (CRISIS_WEEKS 4,
 * LOAN_RUNWAY_WEEKS 4, LOAN_TERM_WEEKS 26, LOAN_REPAYMENT_PERCENT 130) and is unchanged
 * except that its record now stores what it will repay (SPEC §5.3).
 */

export interface TermLoanOption { termWeeks: TermLoanWeeks; baseAprBps: number }
/** Standalone loanQuote: apr .09 for 52 weeks, .12 for 104 weeks (L432). */
export const TERM_LOAN_OPTIONS: readonly TermLoanOption[] = [
  { termWeeks: 52, baseAprBps: 900 },
  { termWeeks: 104, baseAprBps: 1_200 },
];

export const TERM_LOAN_RULES = {
  /** Standalone: amount >= 5000 dollars, limit floored to 100 dollars (L431, L433). */
  minimumCents: 500_000,
  stepCents: 10_000,
  /** Standalone limit = min(100,000,000 dollars, 26 x revenue, 52 x margin x 0.70) (L431). */
  absoluteLimitCents: 10_000_000_000,
  revenueWeeks: 26,
  marginWeeks: 52,
  marginShareBps: 7_000,
  /** Standalone: payment must be <= 85% of margin (L435). */
  maxPaymentShareOfMarginBps: 8_500,
  /** Averaging window for recurring revenue and incident costs (Standalone uses 8 history rows, L428-L429). */
  historyWeeks: 8,
  /** Interest uses weekly periods: r = aprBps / (52 x 10000). */
  periodsPerYear: 52,
  /** One active term loan at a time (Standalone activeLoan, L421). */
  maxActive: 1,
  maxClosedHistory: 8,
} as const;

/**
 * APR adjustments from the model-driven state of the company. (new: the design doc says
 * "published evaluation evidence and product margin set the terms offered", §7.2)
 */
export const TERM_LOAN_PRICING = {
  lowTrustBelowBps: 4_000, lowTrustAddBps: 300,
  highTrustAtLeastBps: 7_000, highTrustDiscountBps: 100,
  /** Any 'unsafe-answer' incident in the last `historyWeeks` weeks. */
  recentUnsafeIncidentAddBps: 200,
  minAprBps: 500, maxAprBps: 3_000,
} as const;

/** Covenants: "covenants that limit risk-taking" (design doc §7.2). (new) */
export const TERM_LOAN_COVENANTS = {
  /** Trust below this for `strikeWeeks` consecutive settlements steps the APR up once. */
  trustFloorBps: 3_500,
  strikeWeeks: 4,
  stepUpBps: 400,
  /** No dividends while any term or emergency loan is outstanding. */
  blockDividends: true,
} as const;

export interface EquityRoundDefinition {
  id: EquityRoundId;
  name: string;
  amountCents: number;
  /** Stake sold at valuation multiplier 10000. */
  baseStakeBps: number;
  minPaidAccounts: number;
  /** Last settled week's recurring revenue (getRecentRecurringRevenueCents, src/core/selectors.ts:55). */
  minWeeklyRecurringRevenueCents: number;
  requiresResearch: string | null;
  /** Evidence on a released model that has served paid accounts for >= EQUITY_RULES.servingWeeks. */
  evidence: 'capability' | 'advanced';
  minTrustBps: number;
}
/**
 * Standalone EQUITY_ROUNDS (L253-L256): seed 125,000 @ 15%; series-a 750,000 @ 20%, 100 accounts,
 * 2,500 revenue; growth 5,000,000 @ 20%, 300 accounts, 12,000 revenue, hardware2; industrial
 * 40,000,000 @ 15%, 1,000 accounts, 75,000 revenue, hardware4.
 * Changes: research gates mapped to Original ids (hardware2 -> R12 Enterprise operations,
 * hardware4 -> R16 Chip feasibility); industrial revenue lowered to $40,000/week because the
 * Original's finite market tops out near $100k/week (src/content/wave2-market.ts populations x
 * reference prices) — unverified until the long-campaign test; evidence and trust gates are new.
 */
export const EQUITY_ROUNDS: readonly EquityRoundDefinition[] = [
  { id: 'seed', name: 'Seed round', amountCents: 12_500_000, baseStakeBps: 1_500, minPaidAccounts: 0, minWeeklyRecurringRevenueCents: 0, requiresResearch: null, evidence: 'capability', minTrustBps: 0 },
  { id: 'series-a', name: 'Series A', amountCents: 75_000_000, baseStakeBps: 2_000, minPaidAccounts: 100, minWeeklyRecurringRevenueCents: 250_000, requiresResearch: null, evidence: 'capability', minTrustBps: 5_000 },
  { id: 'growth', name: 'Growth round', amountCents: 500_000_000, baseStakeBps: 2_000, minPaidAccounts: 300, minWeeklyRecurringRevenueCents: 1_200_000, requiresResearch: 'R12', evidence: 'advanced', minTrustBps: 5_500 },
  { id: 'industrial', name: 'Industrial expansion', amountCents: 4_000_000_000, baseStakeBps: 1_500, minPaidAccounts: 1_000, minWeeklyRecurringRevenueCents: 4_000_000, requiresResearch: 'R16', evidence: 'advanced', minTrustBps: 6_000 },
];

/**
 * Valuation multiplier (new): 10000 + (bestScore - 6000) x 6/10 + (trust - 5000) x 4/10,
 * minus distressedPenaltyBps during a cash crisis, then clamped to [7000, 13000].
 * bestScore = highest mean of the four capability domains over released models that have a
 * capability report and have served paid accounts for >= servingWeeks.
 * stakeBps = ceil(baseStakeBps x 10000 / multiplier).
 */
export const EQUITY_RULES = {
  neutralScoreBps: 6_000, scoreSlopeTenths: 6,
  neutralTrustBps: 5_000, trustSlopeTenths: 4,
  minMultiplierBps: 7_000, maxMultiplierBps: 13_000,
  distressedPenaltyBps: 2_000,
  servingWeeks: 4,
  /** Validation floor only. All four rounds at the minimum multiplier leave the founder ~31.5%; at 10000, ~46.2%. */
  minFounderOwnershipBps: 2_500,
} as const;

/**
 * Dividends. Standalone dividendCapacity (L443): cash - 4 x (wages + infrastructure + loan due +
 * last safety, cloud penalties, support and extraction costs). (ported; incident cost from fleet)
 */
export const DIVIDEND_RULES = {
  reserveWeeks: 4,
  minimumCents: 10_000,
  /** No emergency loan may be drawn within this many weeks after a dividend. (new, SPEC §11 X8) */
  emergencyLoanCooldownWeeks: 8,
  maxHistory: 26,
} as const;

/**
 * Investor confidence (new, alpha.16). Dividends paid over the trailing window make the next
 * equity round and term loan slightly cheaper. Each effect is sized against the capital it
 * prices (the round amount, or the loan's principal-years), and never against less than a year
 * of the company's recurring revenue, so it is worth at most about `shareBps` of the dividends
 * paid: a trade of cash now for cheaper capital later, never free money.
 */
export const INVESTOR_CONFIDENCE_RULES = {
  windowWeeks: 52,
  /** Valuation bonus (multiplier bps) = dividends x valuationShareBps / max(round amount, yearly recurring revenue). */
  valuationShareBps: 5_000,
  /** At most +10% valuation (1,000 bps of the multiplier). */
  maxValuationBonusBps: 1_000,
  /** APR discount (bps) = dividends x aprShareBps / max(amount x term / 52, yearly recurring revenue). */
  aprShareBps: 5_000,
  /** At most 1 percentage point of APR. */
  maxAprDiscountBps: 100,
} as const;

/**
 * Investor pressure (new, alpha.16). Once outside investors own more than half the company they
 * expect a share of its profit back. If dividends over the trailing window fall short of
 * `expectedPayoutShareBps` of the trailing operating profit, investor confidence turns negative
 * in proportion to the shortfall, within the same caps as INVESTOR_CONFIDENCE_RULES: the next
 * equity round is valued lower and the next term loan costs more. It never applies while the
 * company is unprofitable or in a cash crisis, and asks for no weekly action.
 */
export const INVESTOR_PRESSURE_RULES = {
  /** Pressure applies while founder ownership is strictly below this. */
  founderBelowBps: 5_000,
  /** Expected dividends = trailing operating profit x this share. */
  expectedPayoutShareBps: 2_000,
  /** Trailing operating profit = average weekly margin over the finance revenue window x this many weeks. */
  profitWeeks: 52,
} as const;

/**
 * Equity buyback (new, alpha.16). The company repurchases and cancels outside shares at its
 * current valuation plus a premium. Valuation = the latest round's post-money value at the base
 * valuation multiplier (amount x 10000 / baseStakeBps) re-rated by today's multiplier, without
 * dividend confidence or pressure. Raising founder ownership from f to f' cancels (f' - f) / f'
 * of the shares, the exact inverse of a round's dilution, so the price is
 * valuation x (f' - f) / f' x (10000 + premiumBps) / 10000.
 */
export const EQUITY_BUYBACK_RULES = {
  /** Each tranche raises founder ownership by this much (the last one stops at 100%). */
  stepBps: 500,
  premiumBps: 2_000,
  maxTranchesPerCommand: 20,
  maxHistory: 32,
} as const;

/**
 * Founder standing (new, alpha.16). Endings and company ambitions earn points; the founder's
 * standing is those points weighted by founder ownership:
 * weight = floorBps + (10000 - floorBps) x ownership / 10000.
 */
export const FOUNDER_STANDING_RULES = {
  endingPoints: 100,
  ambitionPoints: 40,
  floorBps: 5_000,
} as const;

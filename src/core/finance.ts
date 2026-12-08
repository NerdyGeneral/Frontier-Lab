import { CONTENT } from '../content/catalog';
import { DIVIDEND_RULES, EQUITY_ROUNDS, EQUITY_RULES, INVESTOR_CONFIDENCE_RULES, TERM_LOAN_COVENANTS, TERM_LOAN_OPTIONS, TERM_LOAN_PRICING, TERM_LOAN_RULES } from '../content/finance';
import type { EquityRoundId, FinanceCommand, LoanAprAdjustment, RevenueWindowRow, TermLoan, TermLoanWeeks } from '../contracts/finance';
import type { CommandQuote, CompanyRecord, DomainResult, GameCommand, GameContent, GameState, LedgerFact, Rejection } from '../contracts/types';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { BANKRUPT_MESSAGE, inCashCrisis, isBankrupt, loanChangeQueued } from './cash-crisis';
import { checkedAdd, formatMoney, mulDiv } from './math';
import { getKnownWeeklyBaseCost, getRecentRecurringRevenueCents, getWeeklyBaseCost, reservedCash } from './selectors';

export const FINANCE_COMMANDS = ['take_term_loan', 'repay_term_loan', 'repay_emergency_loan', 'raise_equity_round', 'pay_dividend'] as const;
const RATE_DENOMINATOR = TERM_LOAN_RULES.periodsPerYear * 10000;
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));
const rejection = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });

const average = (rows: readonly RevenueWindowRow[], field: 'recurringCents' | 'incidentCostCents') => rows.length
  ? Math.floor(rows.reduce((sum, row) => checkedAdd(sum, row[field]), 0) / rows.length) : 0;

/** Integer annuity with weekly compounding, rounded up to the next cent. */
export function termLoanPaymentCents(principalCents: number, aprBps: number, weeks: number): number {
  if (principalCents === 0 || weeks === 0) return 0;
  if (!aprBps) return Math.ceil(principalCents / weeks);
  const base = BigInt(RATE_DENOMINATOR), rate = BigInt(aprBps), periods = BigInt(weeks);
  const grown = (base + rate) ** periods, divisor = base * (grown - base ** periods);
  return Number((BigInt(principalCents) * rate * grown + divisor - BigInt(1)) / divisor);
}

export function termLoanInstallment(loan: Pick<TermLoan, 'balanceCents' | 'aprBps' | 'weeklyPaymentCents' | 'termWeeks' | 'elapsedWeeks'>) {
  const interestCents = mulDiv(loan.balanceCents, loan.aprBps, RATE_DENOMINATOR, 'ceil');
  const principalCents = loan.elapsedWeeks + 1 >= loan.termWeeks ? loan.balanceCents
    : Math.min(loan.balanceCents, Math.max(0, loan.weeklyPaymentCents - interestCents));
  return { interestCents, principalCents };
}

/** Scheduled debt for the requested boundary. A new loan starts repaying the following week. */
export function getDebtServiceCents(state: Readonly<GameState>, companyId = state.playerCompanyId, week = state.week + 1): number {
  const company = state.slices.company.companies[companyId];
  if (!company || isBankrupt(company)) return 0;
  const emergency = company.loan && company.loan.takenWeek < week ? Math.min(company.loan.remainingCents, company.loan.weeklyPaymentCents) : 0;
  const term = company.finance?.termLoan;
  if (!term || term.takenWeek >= week) return emergency;
  const { interestCents, principalCents } = termLoanInstallment(term);
  return checkedAdd(emergency, checkedAdd(interestCents, principalCents));
}

function interestIfUnchanged(principalCents: number, aprBps: number, termWeeks: TermLoanWeeks, weeklyPaymentCents: number): number {
  let balanceCents = principalCents, interest = 0;
  for (let elapsedWeeks = 0; elapsedWeeks < termWeeks && balanceCents > 0; elapsedWeeks++) {
    const due = termLoanInstallment({ balanceCents, aprBps, termWeeks, weeklyPaymentCents, elapsedWeeks });
    balanceCents -= due.principalCents;
    interest = checkedAdd(interest, due.interestCents);
  }
  return interest;
}

const trustFor = (state: Readonly<GameState>, companyId: string) => state.slices.markets.companyTrustBps[companyId] ?? 5000;
const settledWeek = (state: Readonly<GameState>) => state.lastTick?.week ?? state.week;

/**
 * Dividends paid in the trailing investor-confidence window and after the latest financing (equity
 * round or term loan), so each dividend backs at most one financing and its benefit stays below its cash.
 */
export function trailingDividendsCents(state: Readonly<GameState>, companyId = state.playerCompanyId, week = settledWeek(state)): number {
  const finance = state.slices.company.companies[companyId]?.finance;
  const lastFinancingWeek = Math.max(-1, ...(finance?.rounds ?? []).map(row => row.week), ...(finance?.closedLoans ?? []).map(row => row.takenWeek),
    finance?.termLoan?.takenWeek ?? -1);
  return (finance?.dividends ?? []).filter(row => row.week <= week && row.week > lastFinancingWeek
    && row.week > week - INVESTOR_CONFIDENCE_RULES.windowWeeks).reduce((total, row) => checkedAdd(total, row.amountCents), 0);
}

const yearlyRevenue = (weeklyCents: number) => weeklyCents * TERM_LOAN_RULES.periodsPerYear;

/** Term-loan APR discount from recent dividends, sized against the loan's principal-years. */
export function investorConfidenceAprDiscountBps(dividendsCents: number, amountCents: number, termWeeks: number, avgRecurringCents: number): number {
  const rules = INVESTOR_CONFIDENCE_RULES;
  const capital = Math.max(amountCents * termWeeks, yearlyRevenue(avgRecurringCents) * TERM_LOAN_RULES.periodsPerYear);
  if (!dividendsCents || capital <= 0) return 0;
  return Math.min(rules.maxAprDiscountBps, mulDiv(dividendsCents, rules.aprShareBps * TERM_LOAN_RULES.periodsPerYear, capital));
}

/** Equity valuation bonus (multiplier bps) from recent dividends, sized against the round amount. */
export function investorConfidenceValuationBonusBps(dividendsCents: number, roundAmountCents: number, recurringCents: number): number {
  const rules = INVESTOR_CONFIDENCE_RULES, capital = Math.max(roundAmountCents, yearlyRevenue(recurringCents));
  if (!dividendsCents || capital <= 0) return 0;
  return Math.min(rules.maxValuationBonusBps, mulDiv(dividendsCents, rules.valuationShareBps, capital));
}

export function termLoanQuote(state: Readonly<GameState>, termWeeks: TermLoanWeeks, amountCents: number = TERM_LOAN_RULES.minimumCents,
  companyId = state.playerCompanyId, content: GameContent = CONTENT) {
  const company = state.slices.company.companies[companyId], history = company.finance?.revenueWindow ?? [];
  const avgRecurringCents = average(history, 'recurringCents'), avgIncidentCents = average(history, 'incidentCostCents');
  const marginCents = Math.max(0, avgRecurringCents - getWeeklyBaseCost(state, content, companyId) - avgIncidentCents);
  const { absoluteLimitCents, marginWeeks, marginShareBps, revenueWeeks, stepCents, minimumCents, maxPaymentShareOfMarginBps } = TERM_LOAN_RULES;
  const limitCents = Math.floor(Math.min(absoluteLimitCents, Math.min(avgRecurringCents, absoluteLimitCents) * revenueWeeks,
    mulDiv(Math.min(marginCents, absoluteLimitCents), marginWeeks * marginShareBps, 10000)) / stepCents) * stepCents;
  const option = TERM_LOAN_OPTIONS.find(item => item.termWeeks === termWeeks), baseAprBps = option?.baseAprBps ?? 0;
  const trust = trustFor(state, companyId), week = settledWeek(state), pricing = TERM_LOAN_PRICING;
  const adjustments: LoanAprAdjustment[] = [];
  if (trust < pricing.lowTrustBelowBps) adjustments.push({ reason: 'low-trust', deltaBps: pricing.lowTrustAddBps });
  if (trust >= pricing.highTrustAtLeastBps) adjustments.push({ reason: 'high-trust', deltaBps: -pricing.highTrustDiscountBps });
  if (Object.values(state.slices.fleet.incidents).some(incident => incident.companyId === companyId && incident.type === 'unsafe-answer'
    && incident.week > week - TERM_LOAN_RULES.historyWeeks && incident.week <= week))
    adjustments.push({ reason: 'recent-unsafe-answer', deltaBps: pricing.recentUnsafeIncidentAddBps });
  const confidenceBps = Number.isSafeInteger(amountCents) && amountCents > 0
    ? investorConfidenceAprDiscountBps(trailingDividendsCents(state, companyId, week), amountCents, termWeeks, avgRecurringCents) : 0;
  if (confidenceBps) adjustments.push({ reason: 'investor-confidence', deltaBps: -confidenceBps });
  const aprBps = clamp(baseAprBps + adjustments.reduce((sum, item) => sum + item.deltaBps, 0), pricing.minAprBps, pricing.maxAprBps);
  const amountValid = Number.isSafeInteger(amountCents) && amountCents >= minimumCents && amountCents <= absoluteLimitCents;
  const weeklyPaymentCents = option && amountValid ? termLoanPaymentCents(amountCents, aprBps, termWeeks) : 0;
  const reason = !option ? 'Choose a 52-week or 104-week term.'
    : isBankrupt(company) ? BANKRUPT_MESSAGE
      : company.loan || company.finance?.termLoan ? 'Pay off the outstanding loan before borrowing again.'
        : limitCents < minimumCents ? 'Build more recurring revenue and operating margin before borrowing.'
          : !amountValid || amountCents % stepCents !== 0 || amountCents > limitCents ? `Choose ${formatMoney(minimumCents)} to ${formatMoney(limitCents)} in ${formatMoney(stepCents)} increments.`
            : weeklyPaymentCents > mulDiv(marginCents, maxPaymentShareOfMarginBps, 10000) ? `The weekly payment exceeds ${maxPaymentShareOfMarginBps / 100}% of the operating margin.` : null;
  return { amountCents, termWeeks, limitCents, avgRecurringCents, avgIncidentCents, marginCents, baseAprBps, aprBps, adjustments, weeklyPaymentCents,
    totalInterestCents: weeklyPaymentCents ? interestIfUnchanged(amountCents, aprBps, termWeeks, weeklyPaymentCents) : 0, reason };
}

/** A product's current deployment must have served throughout the invoice window. */
function publishedEvidence(state: Readonly<GameState>, companyId: string, week: number) {
  const { offers, deployments, invoices } = state.slices.products;
  const start = week - EQUITY_RULES.servingWeeks + 1;
  const modelIds = new Set(Object.values(offers).flatMap(offer => {
    const deployment = deployments[offer.deploymentId];
    if (offer.companyId !== companyId || !deployment || deployment.status !== 'active' || deployment.readyWeek === null || deployment.readyWeek > start) return [];
    const billedWeeks = new Set(invoices.filter(invoice => invoice.companyId === companyId && invoice.productId === offer.id
      && invoice.week >= start && invoice.week <= week && invoice.accounts > 0 && invoice.amountCents > 0).map(invoice => invoice.week));
    return billedWeeks.size === EQUITY_RULES.servingWeeks ? [deployment.modelId] : [];
  }));
  const reports = Object.values(state.slices.models.reports).filter(report => report.companyId === companyId && report.heldOut && report.week <= week);
  return [...modelIds].flatMap(id => {
    const model = state.slices.models.versions[id], earned = reports.filter(report => report.modelId === id);
    if (!model || model.companyId !== companyId || model.status !== 'released' || !earned.some(report => isCapabilitySuite(report.suiteId ?? 'basic-conversation-1'))) return [];
    const scoreBps = Math.floor(Object.values(model.capabilityBps).reduce((a, b) => a + b, 0) / 4);
    return [{ scoreBps, advanced: earned.some(report => report.suiteId === 'advanced-capabilities-1') }];
  });
}

export type EquityGate = { kind: 'order' | 'accounts' | 'revenue' | 'research' | 'evidence' | 'trust'; met: boolean; detail: string };

export function equityRoundQuote(state: Readonly<GameState>, roundId: EquityRoundId, companyId = state.playerCompanyId, content: GameContent = CONTENT) {
  const company = state.slices.company.companies[companyId], round = EQUITY_ROUNDS.find(item => item.id === roundId);
  if (!round) throw new Error('Choose an available equity round.');
  const completed = company.finance?.rounds ?? [], next = EQUITY_ROUNDS[completed.length], week = settledWeek(state);
  const paidAccounts = state.slices.markets.cohorts.filter(cohort => cohort.companyId === companyId && cohort.activeWeek <= week).reduce((sum, cohort) => sum + cohort.count, 0);
  const recurringCents = getRecentRecurringRevenueCents(state, companyId, week), evidence = publishedEvidence(state, companyId, week);
  const bestScoreBps = Math.max(0, ...evidence.map(item => item.scoreBps)), trustBps = trustFor(state, companyId), distressed = inCashCrisis(state, companyId);
  const signedAdjustment = (difference: number, slope: number) => Math.sign(difference) * mulDiv(Math.abs(difference), slope, 10);
  const baseMultiplierBps = clamp(10000 + signedAdjustment(bestScoreBps - EQUITY_RULES.neutralScoreBps, EQUITY_RULES.scoreSlopeTenths)
    + signedAdjustment(trustBps - EQUITY_RULES.neutralTrustBps, EQUITY_RULES.trustSlopeTenths) - (distressed ? EQUITY_RULES.distressedPenaltyBps : 0),
  EQUITY_RULES.minMultiplierBps, EQUITY_RULES.maxMultiplierBps);
  const investorConfidenceBps = Math.min(EQUITY_RULES.maxMultiplierBps - baseMultiplierBps,
    investorConfidenceValuationBonusBps(trailingDividendsCents(state, companyId, week), round.amountCents, recurringCents));
  const valuationMultiplierBps = baseMultiplierBps + investorConfidenceBps;
  const stakeBps = mulDiv(round.baseStakeBps, 10000, valuationMultiplierBps, 'ceil');
  const founderAfterBps = mulDiv(company.founderOwnershipBps, 10000 - stakeBps, 10000);
  const research = round.requiresResearch, researchName = content.research.find(item => item.id === research)?.name ?? research;
  const gates: EquityGate[] = [
    { kind: 'order', met: next?.id === roundId, detail: next?.id === roundId ? 'Earlier rounds complete.'
      : completed.some(item => item.roundId === roundId) ? 'This round has already closed.' : `Raise earlier rounds before ${round.name}.` },
    { kind: 'accounts', met: paidAccounts >= round.minPaidAccounts, detail: `${round.minPaidAccounts.toLocaleString('en-US')} paying accounts` },
    { kind: 'revenue', met: recurringCents >= round.minWeeklyRecurringRevenueCents, detail: `${formatMoney(round.minWeeklyRecurringRevenueCents)} in weekly recurring revenue` },
    ...(research ? [{ kind: 'research' as const, met: (state.slices.research.completedByCompany[companyId] ?? []).includes(research), detail: `Complete ${researchName}.` }] : []),
    { kind: 'evidence', met: evidence.some(item => round.evidence === 'capability' || item.advanced),
      detail: `Release a model with ${round.evidence === 'advanced' ? 'Advanced capabilities and capability reports' : 'a capability report'}, then bill customers for ${EQUITY_RULES.servingWeeks} consecutive weeks.` },
    { kind: 'trust', met: trustBps >= round.minTrustBps, detail: `Public trust of at least ${round.minTrustBps / 100}%` },
  ];
  return { roundId, amountCents: round.amountCents, baseStakeBps: round.baseStakeBps, stakeBps, founderAfterBps, valuationMultiplierBps, investorConfidenceBps, bestScoreBps,
    trustBps, distressed, gates, reason: isBankrupt(company) ? 'This company has stopped trading.' : gates.find(gate => !gate.met)?.detail ?? null };
}

export function nextEquityRoundQuote(state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT) {
  const rounds = state.slices.company.companies[companyId]?.finance?.rounds ?? [];
  const next = EQUITY_ROUNDS[rounds.length];
  return next ? equityRoundQuote(state, next.id, companyId, content) : null;
}

export function dividendCapacity(state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT): number {
  const company = state.slices.company.companies[companyId];
  if (company.loan || company.finance?.termLoan || isBankrupt(company) || inCashCrisis(state, companyId)) return 0;
  const weekly = checkedAdd(getKnownWeeklyBaseCost(state, content, { companyId }), average(company.finance?.revenueWindow ?? [], 'incidentCostCents'));
  return Math.max(0, company.cashCents - reservedCash(state, companyId) - DIVIDEND_RULES.reserveWeeks * weekly);
}

type FinanceGameCommand = GameCommand & { payload: FinanceCommand };
export function isFinanceCommand(command: GameCommand): command is FinanceGameCommand {
  return FINANCE_COMMANDS.some(kind => command.payload.kind === kind);
}

export function validateFinanceCommand(state: Readonly<GameState>, command: FinanceGameCommand, content: GameContent): Rejection | undefined {
  const { payload, companyId } = command, company = state.slices.company.companies[companyId];
  const queued = (kinds: readonly GameCommand['payload']['kind'][]) => state.queuedCommands.some(other => other.id !== command.id
    && other.companyId === companyId && kinds.includes(other.payload.kind));
  if (payload.kind === 'take_term_loan') {
    if (company.loan || company.finance.termLoan || loanChangeQueued(state, companyId, command.id) || queued(['pay_dividend']))
      return rejection('Settle the existing loan or pending financing change first.', 'ALREADY_ACTIVE');
    const quote = termLoanQuote(state, payload.termWeeks, payload.amountCents, companyId, content);
    return quote.reason ? rejection(quote.reason) : undefined;
  }
  if (payload.kind === 'repay_term_loan' || payload.kind === 'repay_emergency_loan') {
    if (loanChangeQueued(state, companyId, command.id)) return rejection('A loan change is already queued.', 'ALREADY_ACTIVE');
    const balance = payload.kind === 'repay_term_loan' ? company.finance.termLoan?.balanceCents : company.loan?.remainingCents;
    if (!balance) return rejection('There is no outstanding balance on this loan.');
    return;
  }
  if (payload.kind === 'raise_equity_round') {
    if (!EQUITY_ROUNDS.some(round => round.id === payload.roundId)) return rejection('Choose an available equity round.');
    if (queued(['raise_equity_round'])) return rejection('An equity round is already queued.', 'ALREADY_ACTIVE');
    const quote = equityRoundQuote(state, payload.roundId, companyId, content);
    return quote.reason ? rejection(quote.reason) : undefined;
  }
  if (company.loan || company.finance.termLoan || queued(['take_term_loan', 'take_emergency_loan'])) return rejection('Pay down both types of borrowing before distributing dividends.');
  if (!Number.isSafeInteger(payload.amountCents) || payload.amountCents < DIVIDEND_RULES.minimumCents || payload.amountCents > dividendCapacity(state, companyId, content))
    return rejection(`Distribute at least ${formatMoney(DIVIDEND_RULES.minimumCents)} while keeping four weeks of operating expenses in reserve.`, 'INSUFFICIENT_FUNDS');
}

const APR_REASON: Record<LoanAprAdjustment['reason'], string> = { 'low-trust': 'low public trust', 'high-trust': 'strong public trust', 'recent-unsafe-answer': 'recent unsafe answer',
  'investor-confidence': 'investor confidence from recent dividends' };

export function quoteFinanceCommand(state: Readonly<GameState>, command: FinanceGameCommand, content: GameContent): CommandQuote {
  const { payload, companyId } = command, company = state.slices.company.companies[companyId];
  switch (payload.kind) {
    case 'take_term_loan': {
      const q = termLoanQuote(state, payload.termWeeks, payload.amountCents, companyId, content);
      const adjustments = q.adjustments.map(item => ` ${item.deltaBps > 0 ? '+' : ''}${item.deltaBps / 100} percentage points for ${APR_REASON[item.reason]}.`).join('');
      return { upfrontCostCents: 0, weeklyCostDeltaCents: q.weeklyPaymentCents,
        summary: `${q.aprBps / 100}% APR from a ${q.baseAprBps / 100}% base rate.${adjustments} Repay ${formatMoney(q.weeklyPaymentCents)} per week for ${q.termWeeks} weeks, with ${formatMoney(q.totalInterestCents)} interest at this rate. The rate rises once if public trust stays below ${TERM_LOAN_COVENANTS.trustFloorBps / 100}% for ${TERM_LOAN_COVENANTS.strikeWeeks} weeks.` };
    }
    case 'repay_term_loan': case 'repay_emergency_loan': {
      const balance = (payload.kind === 'repay_term_loan' ? company.finance.termLoan?.balanceCents : company.loan?.remainingCents) ?? 0;
      return { upfrontCostCents: balance, weeklyCostDeltaCents: -getDebtServiceCents(state, companyId), payoffAfterBills: true,
        summary: `Pay the full ${formatMoney(balance)} balance only if enough cash remains after this week’s bills and all arrears. If cash is short, the loan continues on its usual schedule.` };
    }
    case 'raise_equity_round': {
      const q = equityRoundQuote(state, payload.roundId, companyId, content);
      return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
        summary: `Raise ${formatMoney(q.amountCents)} for a ${q.stakeBps / 100}% stake. The ${q.valuationMultiplierBps / 100}% valuation reflects a published capability score of ${q.bestScoreBps / 100} and trust of ${q.trustBps / 100}%${q.investorConfidenceBps ? `, plus ${q.investorConfidenceBps / 100} points of investor confidence from recent dividends` : ''}.${q.distressed ? ' The round has distressed terms.' : ''} Founder ownership falls to ${q.founderAfterBps / 100}%.` };
    }
    case 'pay_dividend':
      return { upfrontCostCents: payload.amountCents, weeklyCostDeltaCents: 0,
        summary: `Distribute ${formatMoney(payload.amountCents)}, including ${formatMoney(mulDiv(payload.amountCents, company.founderOwnershipBps, 10000))} to the founder. Dividends from the last ${INVESTOR_CONFIDENCE_RULES.windowWeeks} weeks slightly improve the next equity valuation (up to ${INVESTOR_CONFIDENCE_RULES.maxValuationBonusBps / 100}%) and term-loan rate (up to ${INVESTOR_CONFIDENCE_RULES.maxAprDiscountBps / 100} percentage point).` };
  }
}

function closeLoan(company: CompanyRecord, loan: TermLoan, week: number, early: boolean): void {
  company.finance.closedLoans.push({ id: loan.id, principalCents: loan.principalCents, takenWeek: loan.takenWeek,
    closedWeek: week, interestPaidCents: loan.interestPaidCents, early });
  company.finance.closedLoans = company.finance.closedLoans.slice(-TERM_LOAN_RULES.maxClosedHistory);
  company.finance.termLoan = null;
}

export function applyFinanceCommand(state: Readonly<GameState>, command: FinanceGameCommand, content: GameContent): DomainResult {
  const { payload, companyId } = command, week = state.week, company = structuredClone(state.slices.company);
  const record = company.companies[companyId], finance = record.finance;
  const finish = (id: string, kind: LedgerFact['kind'], amountCents: number, label: string, message: string, sourceId = command.id): DomainResult => ({
    updates: { company }, facts: [{ id, companyId, week, sourceId, category: 'financing', kind, amountCents, label }], messages: [{ companyId, category: 'finance', message }],
  });
  if (payload.kind === 'take_term_loan') {
    const q = termLoanQuote(state, payload.termWeeks, payload.amountCents, companyId, content), id = 'term-loan:' + command.id;
    finance.termLoan = { id, takenWeek: week, termWeeks: payload.termWeeks, principalCents: q.amountCents, balanceCents: q.amountCents,
      baseAprBps: q.aprBps, aprBps: q.aprBps, pricing: { optionAprBps: q.baseAprBps, adjustments: q.adjustments },
      weeklyPaymentCents: q.weeklyPaymentCents, elapsedWeeks: 0, interestPaidCents: 0, covenantStrikes: 0, steppedUp: false };
    return finish(id, 'receipt', q.amountCents, 'Term loan funded', `Received a ${formatMoney(q.amountCents)} term loan. Repayments start next week.`);
  }
  if (payload.kind === 'repay_term_loan' || payload.kind === 'repay_emergency_loan') {
    const term = payload.kind === 'repay_term_loan';
    return { facts: [{ id: `${term ? 'term' : 'emergency'}-loan-repay:${command.id}`, companyId, week,
      sourceId: term ? finance.termLoan!.id : 'emergency-loan', category: 'financing', kind: 'expense',
      amountCents: term ? finance.termLoan!.balanceCents : record.loan!.remainingCents, label: `${term ? 'Term' : 'Emergency'} loan paid off early` }] };
  }
  if (payload.kind === 'raise_equity_round') {
    const q = equityRoundQuote(state, payload.roundId, companyId, content), name = EQUITY_ROUNDS.find(round => round.id === q.roundId)!.name;
    finance.rounds.push({ roundId: q.roundId, week, commandId: command.id, amountCents: q.amountCents,
      stakeBps: q.stakeBps, valuationMultiplierBps: q.valuationMultiplierBps, founderAfterBps: q.founderAfterBps });
    record.founderOwnershipBps = q.founderAfterBps;
    return finish('equity:' + command.id, 'receipt', q.amountCents, name, `${name} closed at ${formatMoney(q.amountCents)}. The founder retains ${q.founderAfterBps / 100}% ownership.`);
  }
  const founderCents = mulDiv(payload.amountCents, record.founderOwnershipBps, 10000);
  finance.dividends.push({ week, commandId: command.id, amountCents: payload.amountCents, founderCents });
  finance.dividends = finance.dividends.slice(-DIVIDEND_RULES.maxHistory);
  finance.founderProceedsCents = checkedAdd(finance.founderProceedsCents, founderCents);
  finance.investorProceedsCents = checkedAdd(finance.investorProceedsCents, payload.amountCents - founderCents);
  return finish('dividend:' + command.id, 'expense', payload.amountCents, 'Dividend paid', `Distributed ${formatMoney(payload.amountCents)}, including ${formatMoney(founderCents)} to the founder.`);
}

export function termLoanFacts(company: Readonly<CompanyRecord>, week: number): LedgerFact[] {
  const loan = company.finance?.termLoan;
  if (!loan || loan.takenWeek >= week) return [];
  const { interestCents, principalCents } = termLoanInstallment(loan);
  return (['interest', 'principal'] as const).map(part => ({ id: `${company.id}:term-loan-${part}:${week}`, companyId: company.id,
    week, sourceId: loan.id, category: 'financing', amountCents: part === 'interest' ? interestCents : principalCents, kind: 'expense', label: `Term loan ${part}` }));
}

export function isConditionalLoanPayoff(fact: LedgerFact): boolean {
  return fact.category === 'financing' && fact.kind === 'expense'
    && (fact.id.startsWith('term-loan-repay:') || fact.id.startsWith('emergency-loan-repay:'));
}

function isScheduledLoanPayment(fact: LedgerFact, week: number): boolean {
  return fact.id === `${fact.companyId}:term-loan-principal:${week}` || fact.id === `${fact.companyId}:term-loan-interest:${week}`
    || fact.id === `${fact.companyId}:loan-repayment:${week}`;
}

/** Accounting after the company settles only sees the chosen payoff or ordinary instalment. */
export function settledLoanFacts(state: Readonly<GameState>, facts: readonly LedgerFact[], week: number): readonly LedgerFact[] {
  const attempts = new Set(facts.filter(isConditionalLoanPayoff).map(fact => fact.companyId));
  if (!attempts.size) return facts;
  const posted = state.slices.company.postedFacts;
  return facts.filter(fact => !attempts.has(fact.companyId) || !isConditionalLoanPayoff(fact) && !isScheduledLoanPayment(fact, week)
    || Object.hasOwn(posted, fact.id));
}

/** Payoffs replace the normal instalment only when actual cash can cover every other bill and existing arrears. */
export function selectLoanPayoffs(state: Readonly<GameState>, facts: readonly LedgerFact[], week: number) {
  const requests = facts.filter(isConditionalLoanPayoff), finance = state.slices.company;
  const funded = new Map<string, LedgerFact>();
  const skipped: NonNullable<DomainResult['messages']> = [];
  if (!requests.length) return { facts, funded, skipped };

  for (const payoff of requests) {
    if (funded.has(payoff.companyId) || Object.hasOwn(finance.postedFacts, payoff.id)) continue;
    const company = finance.companies[payoff.companyId];
    let cashAfterBills = checkedAdd(company.cashCents, -company.arrearsCents);
    const counted = new Set<string>();
    for (const fact of facts) {
      if (fact.companyId !== company.id || counted.has(fact.id) || Object.hasOwn(finance.postedFacts, fact.id)
        || isConditionalLoanPayoff(fact) || isScheduledLoanPayment(fact, week)) continue;
      counted.add(fact.id);
      cashAfterBills = checkedAdd(cashAfterBills, fact.kind === 'receipt' ? fact.amountCents : -fact.amountCents);
    }
    if (cashAfterBills >= payoff.amountCents) funded.set(company.id, payoff);
    else skipped.push({ category: 'finance', companyId: company.id,
      message: 'Early loan repayment was skipped because cash did not cover the full balance after this week’s bills and arrears. The ordinary repayment schedule continues.' });
  }

  return { funded, skipped, facts: facts.filter(fact => {
    const payoff = funded.get(fact.companyId);
    return isConditionalLoanPayoff(fact) ? payoff?.id === fact.id : !payoff || !isScheduledLoanPayment(fact, week);
  }) };
}

export function closeEarlyLoan(company: CompanyRecord, payoff: LedgerFact, week: number): NonNullable<DomainResult['messages']>[number] {
  if (payoff.id.startsWith('term-loan-repay:')) {
    const loan = company.finance.termLoan;
    if (!loan || loan.id !== payoff.sourceId || loan.balanceCents !== payoff.amountCents) throw new Error('Early term loan payoff must match the full open balance.');
    closeLoan(company, loan, week, true);
    return { category: 'finance', companyId: company.id, message: 'The term loan was paid off early.' };
  }
  if (!company.loan || company.loan.remainingCents !== payoff.amountCents) throw new Error('Early emergency loan payoff must match the full open balance.');
  delete company.loan;
  return { category: 'finance', companyId: company.id, message: 'The emergency loan was paid off early.' };
}

export function settleCompanyFinance(company: CompanyRecord, state: Readonly<GameState>, week: number, facts: readonly LedgerFact[]): NonNullable<DomainResult['messages']> {
  const finance = company.finance, loan = finance.termLoan, messages: NonNullable<DomainResult['messages']> = [];
  if (loan && loan.takenWeek < week) {
    const principal = facts.find(fact => fact.id === `${company.id}:term-loan-principal:${week}`);
    const interest = facts.find(fact => fact.id === `${company.id}:term-loan-interest:${week}`);
    if (!principal || !interest) throw new Error('A term loan payment is missing from settlement.');
    loan.balanceCents -= principal.amountCents;
    loan.interestPaidCents = checkedAdd(loan.interestPaidCents, interest.amountCents);
    loan.elapsedWeeks++;
    if (loan.balanceCents === 0) {
      closeLoan(company, loan, week, false);
      messages.push({ category: 'finance', companyId: company.id, message: 'The term loan is fully repaid.' });
    } else {
      const { trustFloorBps, strikeWeeks, stepUpBps } = TERM_LOAN_COVENANTS;
      loan.covenantStrikes = trustFor(state, company.id) < trustFloorBps ? loan.covenantStrikes + 1 : 0;
      if (!loan.steppedUp && loan.covenantStrikes >= strikeWeeks) {
        loan.aprBps = Math.min(TERM_LOAN_PRICING.maxAprBps, loan.aprBps + stepUpBps);
        loan.weeklyPaymentCents = termLoanPaymentCents(loan.balanceCents, loan.aprBps, loan.termWeeks - loan.elapsedWeeks);
        loan.steppedUp = true;
        messages.push({ category: 'finance', companyId: company.id, message: `The term loan’s trust covenant raised the APR to ${loan.aprBps / 100}%. The new weekly payment is ${formatMoney(loan.weeklyPaymentCents)}.` });
      }
    }
  }
  const incidentCostCents = facts.find(fact => fact.id === `${company.id}:incident-response:${week}`)?.amountCents ?? 0;
  finance.revenueWindow.push({ week, recurringCents: getRecentRecurringRevenueCents(state, company.id, week), incidentCostCents });
  finance.revenueWindow = finance.revenueWindow.slice(-TERM_LOAN_RULES.historyWeeks);
  return messages;
}

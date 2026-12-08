import type { ClosedLoan, EquityBuybackRecord, EquityRoundRecord, TermLoan } from '../contracts/finance';
import type { CompanyRecord, GameState } from '../contracts/types';
import { checkedAdd, mulDiv } from './math';

// Structural limits for saved finance history. A loan or round keeps the terms it was signed with,
// so these are generous bounds that no rebalance of the finance tables would cross, not today's
// prices, limits or round list.
/** Highest rate any term loan may carry. */
const MAX_LOAN_APR_BPS = 10_000;
/** Most closed loans and equity rounds the history may keep. */
const MAX_CLOSED_LOANS = 64;
const MAX_EQUITY_ROUNDS = 64;
const MAX_EQUITY_BUYBACKS = 256;

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const count = (value: unknown, high = Number.MAX_SAFE_INTEGER, low = 0): boolean => typeof value === 'number' && Number.isSafeInteger(value) && value >= low && value <= high;
const keys = (value: unknown, fields: readonly string[]): boolean => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));

function checkFact(state: GameState, companyId: string, id: string, commandId: string, week: number, amountCents: number, kind: 'receipt' | 'expense'): void {
  const receipt = state.commandReceipts[commandId], account = state.slices.company;
  const entry = account.ledger.find(item => item.id === id);
  check(receipt?.status === 'accepted' && receipt.week === week && account.postedFacts[id] === true && (!entry || entry.companyId === companyId
    && entry.sourceId === commandId && entry.week === week && entry.amountCents === amountCents && entry.kind === kind && entry.category === 'financing'),
  'Finance history has no matching accepted command and charge.');
}

function checkLoanStart(state: GameState, companyId: string, loan: Pick<TermLoan, 'id' | 'takenWeek' | 'principalCents'>): void {
  check(typeof loan.id === 'string' && loan.id.startsWith('term-loan:') && count(loan.takenWeek, state.week, 1) && count(loan.principalCents, Number.MAX_SAFE_INTEGER, 1),
    'Term loan does not have a valid origination.');
  checkFact(state, companyId, loan.id, loan.id.slice('term-loan:'.length), loan.takenWeek, loan.principalCents, 'receipt');
}

function checkOpenLoan(state: GameState, company: CompanyRecord, loan: TermLoan): void {
  check(keys(loan, ['id', 'takenWeek', 'termWeeks', 'principalCents', 'balanceCents', 'baseAprBps', 'aprBps', 'pricing', 'weeklyPaymentCents',
    'elapsedWeeks', 'interestPaidCents', 'covenantStrikes', 'steppedUp']) && (!company.loan || company.loan.takenWeek > loan.takenWeek),
  'A term loan cannot be taken while an emergency loan is open.');
  checkLoanStart(state, company.id, loan);
  const finalWeek = company.bankruptWeek ?? state.week;
  check((loan.termWeeks === 52 || loan.termWeeks === 104) && count(loan.balanceCents, loan.principalCents, 1)
    && count(loan.aprBps, MAX_LOAN_APR_BPS, 1) && count(loan.baseAprBps, loan.aprBps, 1) && count(loan.weeklyPaymentCents, loan.principalCents, 1)
    && loan.weeklyPaymentCents * loan.termWeeks >= loan.principalCents
    && count(loan.elapsedWeeks, loan.termWeeks - 1) && loan.elapsedWeeks === finalWeek - loan.takenWeek
    && count(loan.interestPaidCents) && count(loan.covenantStrikes, loan.elapsedWeeks) && typeof loan.steppedUp === 'boolean',
  'Term loan balance, pricing, covenant or elapsed period is out of bounds.');
  const pricing = loan.pricing, reasons = new Set<string>();
  check(keys(pricing, ['optionAprBps', 'adjustments']) && count(pricing.optionAprBps, MAX_LOAN_APR_BPS, 1) && Array.isArray(pricing.adjustments) && pricing.adjustments.length <= 3,
    'Term loan lacks its frozen opening price.');
  for (const adjustment of pricing.adjustments) {
    check(keys(adjustment, ['reason', 'deltaBps']) && !reasons.has(adjustment.reason)
      && ['low-trust', 'high-trust', 'recent-unsafe-answer', 'investor-confidence', 'investor-pressure'].includes(adjustment.reason)
      && (adjustment.reason === 'high-trust' || adjustment.reason === 'investor-confidence' ? count(-adjustment.deltaBps, MAX_LOAN_APR_BPS, 1) : count(adjustment.deltaBps, MAX_LOAN_APR_BPS, 1)),
    'Term loan has a malformed opening rate adjustment.');
    reasons.add(adjustment.reason);
  }
  // The opening rate is the option rate plus its adjustments, clamped to the rate band in force when
  // the loan was signed. The band is not stored, so the stored rate is checked against the scale only.
  check(!(reasons.has('low-trust') && reasons.has('high-trust')) && !(reasons.has('investor-confidence') && reasons.has('investor-pressure'))
    && count(loan.baseAprBps, MAX_LOAN_APR_BPS, 1), 'Term loan price does not match its frozen rate adjustments.');
  if (!loan.steppedUp) check(loan.aprBps === loan.baseAprBps, 'Term loan changes require a recorded covenant step-up.');
}

function checkClosedLoan(state: GameState, companyId: string, loan: ClosedLoan): void {
  check(keys(loan, ['id', 'takenWeek', 'closedWeek', 'principalCents', 'interestPaidCents', 'early']) && count(loan.closedWeek, state.week, loan.takenWeek + 1)
    && count(loan.interestPaidCents) && typeof loan.early === 'boolean', 'Closed loan has an invalid history.');
  checkLoanStart(state, companyId, loan);
}

/**
 * Founder ownership is rebuilt from rounds (dilution) and buybacks (cancelled outside shares) in
 * week order; a round and a buyback never share a week. Returns the ownership change points.
 */
function checkEquity(state: GameState, company: CompanyRecord): { week: number; founderAfterBps: number }[] {
  const rounds = company.finance.rounds, buybacks = company.finance.buybacks;
  check(Array.isArray(buybacks) && buybacks.length <= MAX_EQUITY_BUYBACKS, 'Equity buyback history is missing or too long.');
  const roundWeeks = new Set(rounds.map(round => round.week)), seen = new Set<string>();
  let previousBuyback = 0;
  for (const row of buybacks as EquityBuybackRecord[]) {
    check(keys(row, ['week', 'commandId', 'priceCents', 'valuationCents', 'founderBeforeBps', 'founderAfterBps'])
      && count(row.week, state.week, Math.max(1, previousBuyback + 1)) && !roundWeeks.has(row.week) && typeof row.commandId === 'string' && !seen.has(row.commandId)
      && count(row.priceCents, Number.MAX_SAFE_INTEGER, 1) && count(row.valuationCents, Number.MAX_SAFE_INTEGER, 1)
      && count(row.founderBeforeBps, 9999, 1) && count(row.founderAfterBps, 10000, row.founderBeforeBps + 1),
    'Equity buyback history is out of order or invalid.');
    checkFact(state, company.id, 'equity-buyback:' + row.commandId, row.commandId, row.week, row.priceCents, 'expense');
    seen.add(row.commandId); previousBuyback = row.week;
  }
  const events = [...rounds.map(round => ({ week: round.week, round })), ...buybacks.map(buyback => ({ week: buyback.week, buyback }))]
    .sort((a, b) => a.week - b.week);
  const changes: { week: number; founderAfterBps: number }[] = [];
  let founder = 10000, previousWeek = 0;
  const seenRounds = new Set<string>();
  for (const event of events) {
    if ('buyback' in event) {
      check(event.buyback.founderBeforeBps === founder, 'Equity buyback does not start from the founder ownership of its week.');
      founder = event.buyback.founderAfterBps;
    } else {
      const { round } = event as { round: EquityRoundRecord };
      check(keys(round, ['roundId', 'week', 'commandId', 'amountCents', 'stakeBps', 'valuationMultiplierBps', 'founderAfterBps'])
        && typeof round.roundId === 'string' && round.roundId.length > 0 && !seenRounds.has(round.roundId) && count(round.week, state.week, Math.max(1, previousWeek)) && count(round.amountCents, Number.MAX_SAFE_INTEGER, 1)
        && count(round.stakeBps, 9999, 1) && count(round.valuationMultiplierBps, 100_000, 1)
        && round.founderAfterBps === mulDiv(founder, 10000 - round.stakeBps, 10000) && count(round.founderAfterBps, founder - 1, 1),
      'Equity history has an out-of-order round or invalid dilution.');
      checkFact(state, company.id, 'equity:' + round.commandId, round.commandId, round.week, round.amountCents, 'receipt');
      founder = round.founderAfterBps; previousWeek = round.week; seenRounds.add(round.roundId);
    }
    changes.push({ week: event.week, founderAfterBps: founder });
  }
  check(company.founderOwnershipBps === founder, 'Founder ownership does not match the saved rounds and buybacks.');
  return changes;
}

export function assertFinanceState(state: GameState): void {
  for (const company of Object.values(state.slices.company.companies)) {
    const finance = company.finance;
    check(keys(finance, ['termLoan', 'closedLoans', 'rounds', 'buybacks', 'dividends', 'founderProceedsCents', 'investorProceedsCents', 'revenueWindow'])
      && Array.isArray(finance.closedLoans) && finance.closedLoans.length <= MAX_CLOSED_LOANS && Array.isArray(finance.rounds) && finance.rounds.length <= MAX_EQUITY_ROUNDS
      && Array.isArray(finance.dividends) && finance.dividends.length <= 26 && Array.isArray(finance.revenueWindow) && finance.revenueWindow.length <= 8,
    'Company finance is missing or exceeds its history bounds.');
    const loanIds = new Set<string>();
    let lastClosed = 0;
    for (const loan of finance.closedLoans) {
      checkClosedLoan(state, company.id, loan);
      check(loan.takenWeek > lastClosed && !loanIds.has(loan.id), 'Term loan history overlaps or repeats a loan.');
      loanIds.add(loan.id); lastClosed = loan.closedWeek;
    }
    if (finance.termLoan !== null) {
      checkOpenLoan(state, company, finance.termLoan);
      check(!loanIds.has(finance.termLoan.id) && finance.termLoan.takenWeek > lastClosed, 'Open term loan overlaps another loan.');
    }
    const ownership = checkEquity(state, company);
    let founder = 0, investor = 0, lastDividend = 0;
    const dividends = new Set<string>();
    for (const row of finance.dividends) {
      check(keys(row, ['week', 'commandId', 'amountCents', 'founderCents']) && count(row.amountCents, Number.MAX_SAFE_INTEGER, 1)
        && count(row.founderCents, row.amountCents) && count(row.week, state.week, Math.max(1, lastDividend)) && !dividends.has(row.commandId),
      'Dividend history has a duplicate or invalid distribution.');
      checkFact(state, company.id, 'dividend:' + row.commandId, row.commandId, row.week, row.amountCents, 'expense');
      const prior = ownership.filter(change => change.week < row.week).at(-1)?.founderAfterBps ?? 10000;
      const allowed = [prior, ...ownership.filter(change => change.week === row.week).map(change => change.founderAfterBps)];
      check(allowed.some(bps => mulDiv(row.amountCents, bps, 10000) === row.founderCents), 'Dividend proceeds do not match ownership at distribution.');
      founder = checkedAdd(founder, row.founderCents); investor = checkedAdd(investor, row.amountCents - row.founderCents);
      lastDividend = row.week; dividends.add(row.commandId);
    }
    check(count(finance.founderProceedsCents, Number.MAX_SAFE_INTEGER, founder) && count(finance.investorProceedsCents, Number.MAX_SAFE_INTEGER, investor),
      'Cumulative dividend proceeds omit a retained distribution.');
    let lastWeek = 0;
    for (const row of finance.revenueWindow) {
      check(keys(row, ['week', 'recurringCents', 'incidentCostCents']) && count(row.week, state.week, lastWeek + 1)
        && count(row.recurringCents) && count(row.incidentCostCents), 'Finance revenue window contains invalid weeks or charges.');
      lastWeek = row.week;
    }
  }
}

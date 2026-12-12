import type { GameState, MarketsSlice } from '../contracts/types';
import type { CancellationReasons, ForecastTotals, OfferExpectation, OfferReview } from '../contracts/offer-results';

export const REVIEW_LIMIT = 6;

export function withOfferReview(state: GameState, commandId: string, expectation: OfferExpectation): GameState {
  const markets = state.slices.markets;
  const reviews = (markets.reviews ?? []).slice(1 - REVIEW_LIMIT);
  reviews.push({ ...expectation, commandId, start: state.week, through: state.week,
    startCash: state.slices.company.companies[state.playerCompanyId].cashCents,
    actual: { accounts: 0, bills: 0, cash: 0, profit: 0, trials: 0 } });
  return { ...state, slices: { ...state.slices, markets: { ...markets, reviews } } };
}

/** Keep the same accounting boundary in the preview and the live week. */
export function offerWeek(state: Readonly<GameState>, market: MarketsSlice, id: string) {
  let profit = 0, trials = 0, accounts = 0;
  for (const fact of state.slices.company.ledger) {
    if (fact.companyId !== state.playerCompanyId || fact.week !== state.week || fact.category === 'capital' || fact.category === 'financing'
      || (fact.kind === 'receipt' && fact.category !== 'revenue')) continue;
    profit += fact.kind === 'expense' ? -fact.amountCents : fact.amountCents;
  }
  for (const t of market.trials) if (t.productId === id && t.createdWeek === state.week) trials += t.count;
  for (const c of market.cohorts) if (c.productId === id) accounts += c.count;
  const usage = state.slices.products.lastUsage[id];
  const bills = usage?.week === state.week ? usage.billedCents : 0;
  return { accounts, trials, profit, bills };
}

export function settleReviews(state: Readonly<GameState>, market: MarketsSlice) {
  if (!market.reviews) return;
  const reviews: OfferReview[] = [];
  for (const review of market.reviews) {
    if (review.start + 1 === state.week && state.commandReceipts[review.commandId]?.status !== 'accepted') continue;
    if (review.through + 1 === state.week && review.start + review.weeks >= state.week) {
      const week = offerWeek(state, market, review.offerId);
      review.through = state.week;
      review.actual.accounts = week.accounts;
      review.actual.bills += week.bills;
      review.actual.trials += week.trials;
      review.actual.profit += week.profit;
      review.actual.cash = state.slices.company.companies[state.playerCompanyId].cashCents - review.startCash;
    }
    reviews.push(review);
  }
  if (reviews.length) market.reviews = reviews;
  else delete market.reviews;
}

export function forecastTotals(row: Omit<ForecastTotals, 'trials'> & { totalTrials: number }): ForecastTotals {
  const { accounts, bills, profit, cash, totalTrials: trials } = row;
  return { accounts, bills, profit, cash, trials };
}

export function noCancellations(): CancellationReasons {
  return { price: 0, service: 0, limits: 0, quality: 0, trust: 0, turnover: 0 };
}

/** Attribute the observed total proportionally to churn pressure. Largest
 * remainders keep the displayed numbers additive without changing the sim. */
export function cancellationShares(weights: CancellationReasons, lost: number) {
  const result = noCancellations();
  const sum = Object.values(weights).reduce((n, value) => n + value, 0);
  if (!sum) return { ...result, turnover: lost };
  const keys = Object.keys(weights) as (keyof CancellationReasons)[];
  let remaining = lost;
  for (const key of keys) {
    result[key] = Math.floor(lost * weights[key] / sum);
    remaining -= result[key];
  }
  keys.sort((a, b) => (lost * weights[b]) % sum - (lost * weights[a]) % sum);
  for (let i = 0; i < remaining; i++) result[keys[i]]++;
  return result;
}

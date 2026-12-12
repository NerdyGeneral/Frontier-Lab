import type { CustomerCohort, GameState, ModelVersion, ProductOffer, SegmentDefinition } from '../contracts/types';
import type { PriceReview } from '../contracts/offer-results';
import type { StarterTerms } from '../contracts/wave1';
import { DEFAULT_FEATURES, SEGMENT_BY_ID } from '../content/wave2-market';
import { mulDiv } from '../core/math';
import { commercialPressure } from './commercial-pricing';
import { taskScore } from './product-models';
import { effectiveTerms } from './tier-rules';

const clamp = (n: number) => Math.min(10000, Math.max(0, n));

/** Budget at which the segment is still willing to pay its normal rate.
 * Quality beyond the admission threshold and useful features support a premium. */
export function consumerValue(offer: ProductOffer, model: ModelVersion, segment: SegmentDefinition) {
  const features = offer.features ?? DEFAULT_FEATURES;
  const quality = Math.max(0, taskScore(model, segment, features) - Math.max(5000, segment.minConversationBps));
  const reliability = Math.max(0, model.reliabilityBps - Math.max(8600, segment.minReliabilityBps));
  const continuity = offer.sessionProfile === 'extended' ? 1100 : offer.sessionProfile ? 600 : 0;
  const feature = (features.memory ? 600 : 0) + (features.extendedContext && segment.id === 'professional' ? 1200 : 0);
  return mulDiv(segment.referencePriceCents, 10000 + Math.min(14000, 2 * quality + reliability + continuity + feature), 10000);
}

// The segment's normal price range already accounts for model fit. Apply
// the quality premium only to the part of a higher price above that range.
export function premiumBudget(price: number, reference: number, value: number) {
  const premium = Math.max(0, price - Math.floor(1.5 * reference));
  return Math.min(value, reference + Math.floor(premium * 0.6));
}

/** Above twice the budget the buyer pool contracts to zero at four times value. */
export function consumerPriceFit(price: number, value: number) {
  const ratio = mulDiv(price, 10000, value);
  const buyers = clamp(10000 - Math.floor((ratio - 20000) / 2));
  return mulDiv(Math.min(15000, mulDiv(value, 10000, price)), buyers, 10000);
}

export function consumerPriceChurn(price: number, value: number) {
  const ratio = mulDiv(price, 10000, value);
  return Math.min(9000, Math.max(0, Math.floor((ratio - 10000) / 50)) + Math.max(0, Math.floor((ratio - 15000) / 45)) + Math.max(0, Math.floor((ratio - 29000) / 4)));
}

/** Reliable answers reduce ordinary turnover only. A bad service week,
 * price pressure and short allowances still carry their full penalties. */
export function accuracyReliefBps(errorBps: number, serviceBps: number) {
  return serviceBps < 9800 ? 0 : Math.min(3000, Math.max(0, 1000 - errorBps) * 15);
}

export function switchRate(from: { weeklyPriceCents: number; allowance: number }, to: { weeklyPriceCents: number; allowance: number }, upgrade: boolean, limited: boolean) {
  if (upgrade && to.allowance <= from.allowance) return 0;
  if (!upgrade && to.weeklyPriceCents >= from.weeklyPriceCents) return 0;
  const relative = mulDiv(to.weeklyPriceCents * from.allowance, 10000, from.weeklyPriceCents * to.allowance);
  const relief = upgrade && limited ? 3000 : 0;
  // Spread willingness across an 80 percentage point band around parity.
  return clamp(5000 + Math.floor((10000 + relief - relative) * 5 / 4));
}

export function signedValue(terms: StarterTerms | undefined, pro: number, count: number) {
  return (terms?.weeklyPriceCents ?? pro) * count;
}

function portion(c: CustomerCohort, count: number, starter?: StarterTerms): CustomerCohort {
  const row = { ...c, count };
  if (starter) row.starter = starter;
  if (c.sessionHistory) {
    const accounts = mulDiv(c.sessionHistory.accounts, count, c.count);
    if (!accounts) delete row.sessionHistory;
    else row.sessionHistory = { accounts, tokens: mulDiv(c.sessionHistory.tokens, accounts, c.sessionHistory.accounts) };
  }
  return row;
}

/** Resolve each price change once, after all commands and before serving work
 * is reserved. New conversions also have the chance to decline the new price. */
export function reviewRenewals(state: Readonly<GameState>, week: number,
  demand: (offer: ProductOffer) => Parameters<typeof commercialPressure>[2]) {
  const commercial: Record<string, number> = {};
  const changes: Record<string, PriceReview> = {};
  const products = state.slices.products;
  for (const p of Object.values(products.offers)) {
    const terms = products.contracts[p.contractId], prior = products.lastUsage[p.id];
    if (p.retiredWeek !== undefined) continue;
    const lastPrice = prior?.week === week - 1
      ? prior.meter?.weeklyPriceCents ?? (prior.canary ? products.canaryReleases?.[prior.canary.canaryId]?.priceCents : undefined)
      : undefined;
    // Old saves may lack a usage meter. Never invent a price increase, but
    // still reject a commercial rate beyond every buyer's budget.
    const previous = lastPrice ?? terms.weeklyPriceCents;
    const raised = terms.effectiveWeek === week && terms.weeklyPriceCents > previous;
    if (p.kind !== 'basic-chat') {
      const segment = SEGMENT_BY_ID[p.kind === 'developer-api' ? 'developers' : 'business'];
      if (!raised && terms.weeklyPriceCents <= segment.referencePriceCents) continue;
      const current = demand(p);
      const pressure = commercialPressure(terms.weeklyPriceCents, segment, current);
      // Expensive legacy saves also respect the hard ceiling. For smaller
      // increases, charge only the incremental resistance to this change.
      if (!raised && pressure < 10000) continue;
      commercial[p.id] = pressure === 10000 ? pressure : Math.max(0, pressure - commercialPressure(previous, segment, current));
    } else if (!raised) continue;
    changes[p.id] = { previous, newAccounts: 0, exits: {}, downgrades: 0 };
  }
  if (!Object.keys(changes).length) return;
  const cohorts = state.slices.markets.cohorts.flatMap(c => {
    const review = changes[c.productId];
    if (review && c.activeWeek === week && c.id.startsWith('cohort:')) review.newAccounts += signedValue(c.starter, review.previous, c.count);
    if (!review || c.starter || c.activeWeek > week) return [c];
    const offer = products.offers[c.productId], price = products.contracts[c.contractId].weeklyPriceCents;
    const segment = SEGMENT_BY_ID[c.segmentId ?? 'regular'];
    const model = state.slices.models.versions[products.deployments[offer.deploymentId].modelId];
    const value = offer.kind === 'basic-chat' ? consumerValue(offer, model, segment) : segment.referencePriceCents;
    const shock = Math.max(0, mulDiv(Math.max(0, price - review.previous), 10000, review.previous) - 1000);
    const pressure = commercial[offer.id] ?? Math.floor(Math.max(0, mulDiv(price, 10000, value) - 12500) / 2);
    const decline = clamp(Math.floor(shock / 5) + pressure);
    const leaving = mulDiv(c.count, decline, 10000, 'nearest');
    if (!leaving) return [c];
    const alternative = segment.id === 'casual' && offer.starter ? effectiveTerms(offer.starter) : null;
    const moving = alternative && alternative.weeklyPriceCents <= Math.min(review.previous, value)
      ? mulDiv(leaving, Math.min(8000, alternative.allowance * 200), 10000, 'nearest') : 0;
    review.downgrades += moving;
    review.exits[segment.id] = (review.exits[segment.id] ?? 0) + leaving - moving;
    return [...(leaving < c.count ? [portion(c, c.count - leaving)] : []), ...(moving ? [portion(c, moving, offer.starter)] : [])];
  });
  return { cohorts, changes };
}

import type { GameState, ProductOffer } from '../contracts/types';
import { weakestServiceBps } from './tier-rules';

export const OUTREACH_COST = 7500;
export function signupHold(state: Readonly<GameState>, offer: ProductOffer) {
  if (!state.slices.products.operatingRules?.protect || offer.companyId !== state.playerCompanyId) return false;
  const u = state.slices.products.lastUsage[offer.id];
  return !!u?.paidAccounts && weakestServiceBps(u) < 9800;
}

export function signupsOpen(state: Readonly<GameState>, offer: ProductOffer) {
  return !offer.transition && offer.trialLimit !== 0 && !signupHold(state, offer);
}

export function outreachPool(state: Readonly<GameState>, id: string) {
  return Object.values(state.slices.markets.audience?.[id]?.departures ?? {}).reduce((n, count) => n + count, 0);
}

export function outreachBlock(state: Readonly<GameState>, offer: ProductOffer, week: number) {
  if (offer.kind === 'business-docs' || offer.status !== 'active' || offer.retiredWeek !== undefined || !signupsOpen(state, offer))
    return 'Open signups on an active Chat or API offer first.';
  if (offer.winBackWeek && week < offer.winBackWeek + 4) return 'Next campaign available in Week ' + (offer.winBackWeek + 4) + '.';
  if (!outreachPool(state, offer.id)) return 'No recent cancellations to contact.';
  const usage = state.slices.products.lastUsage[offer.id];
  if (usage?.paidAccounts && weakestServiceBps(usage) < 9800) return 'Restore paid fulfillment to 98% before inviting customers back.';
}

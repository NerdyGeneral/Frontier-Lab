import type { GameCommand, GameState, ProductOffer, Rejection } from '../contracts/types';
import type { StarterBill, StarterTerms } from '../contracts/wave1';
import { canonicalEqual } from '../core/canonical';

export const MAX_WEEKLY_TRIAL_LIMIT = 5000;

export function validStarterTerms(terms: StarterTerms) {
  return !!terms && Object.keys(terms).sort().join() === 'allowance,weeklyPriceCents' && Number.isSafeInteger(terms.weeklyPriceCents) && terms.weeklyPriceCents >= 100 && terms.weeklyPriceCents <= 10_000
    && Number.isSafeInteger(terms.allowance) && terms.allowance >= 10 && terms.allowance <= 49;
}

export function validStarterBill(bill: StarterBill, totalAccounts: number, casualAccounts: number) {
  return !!bill && Object.keys(bill).sort().join() === 'accounts,grossCents,rateLimitedRequests'
    && Object.values(bill).every(Number.isSafeInteger) && bill.accounts > 0 && bill.accounts <= Math.min(totalAccounts, casualAccounts)
    && bill.grossCents >= bill.accounts * 100 && bill.grossCents <= bill.accounts * 10_000
    && bill.rateLimitedRequests >= bill.accounts && bill.rateLimitedRequests <= bill.accounts * 40;
}

export function validateOfferAccess(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const change = command.payload;
  if (change.kind !== 'set_offer_access') return;
  const offer = state.slices.products.offers[change.productId];
  if (!offer || offer.companyId !== command.companyId || offer.status === 'deploying' || offer.retiredWeek !== undefined)
    return { code: 'NOT_READY', message: 'Choose an owned deployed offer.' };
  if (change.trialLimit !== null && (!Number.isSafeInteger(change.trialLimit) || change.trialLimit < 0 || change.trialLimit > MAX_WEEKLY_TRIAL_LIMIT))
    return { code: 'INVALID_COMMAND', message: 'Enter a weekly trial cap from 0 to 5,000.' };
  if (change.starter) {
    const pro = state.slices.products.contracts[offer.contractId];
    if (offer.kind !== 'basic-chat' || !validStarterTerms(change.starter)
      || change.starter.weeklyPriceCents >= pro.weeklyPriceCents || change.starter.allowance >= pro.allowance)
      return { code: 'INVALID_COMMAND', message: 'Starter requires Basic Chat, 10–49 requests and a lower price and allowance than Pro.' };
  } else if (change.invite === 'starter') {
    return { code: 'INVALID_COMMAND', message: 'Open Starter before inviting current customers.' };
  }
  if (change.invite === 'pro' && offer.kind !== 'basic-chat') return { code: 'INVALID_COMMAND', message: 'Only Basic Chat has paid plans.' };
  if (state.queuedCommands.some(item => item.id !== command.id && item.payload.kind === change.kind && item.payload.productId === offer.id)
    || (!change.invite && (offer.trialLimit ?? null) === change.trialLimit && canonicalEqual(offer.starter ?? null, change.starter)))
    return { code: 'ALREADY_ACTIVE', message: 'These access settings already apply or another access change is queued.' };
}

export function applyOfferAccess(offer: ProductOffer, change: Extract<GameCommand['payload'], { kind: 'set_offer_access' }>, week: number) {
  if (change.trialLimit === null) delete offer.trialLimit;
  else offer.trialLimit = change.trialLimit;
  if (change.starter === null) delete offer.starter;
  else offer.starter = change.starter;
  if (change.invite) offer.planInvitation = { target: change.invite, week };
  else delete offer.planInvitation;
}

export function newStarterTerms(offer: ProductOffer, segmentId: string): StarterTerms | undefined {
  return segmentId === 'casual' ? offer.starter : undefined;
}

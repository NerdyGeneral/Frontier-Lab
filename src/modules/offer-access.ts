import type { GameCommand, GameState, ProductOffer, Rejection } from '../contracts/types';
import type { StarterBill, StarterTerms } from '../contracts/wave1';
import { validTierPolicy } from './tier-rules';
import { compactModelReason } from './tier-routing';
import { canonicalEqual } from '../core/canonical';

export const MAX_WEEKLY_TRIAL_LIMIT = 5000;

export function validStarterTerms(terms: StarterTerms) {
  return !!terms && ['allowance,weeklyPriceCents','allowance,overageCents,weeklyPriceCents'].includes(Object.keys(terms).sort().join())
    && (terms.overageCents === undefined || (Number.isSafeInteger(terms.overageCents) && terms.overageCents >= 1 && terms.overageCents <= 20)) && Number.isSafeInteger(terms.weeklyPriceCents) && terms.weeklyPriceCents >= 100 && terms.weeklyPriceCents <= 10_000
    && Number.isSafeInteger(terms.allowance) && terms.allowance >= 10 && terms.allowance <= 49;
}

export function validStarterBill(bill: StarterBill, totalAccounts: number, casualAccounts: number, plans = false) {
  return !!bill && Object.keys(bill).sort().join() === 'accounts,grossCents,rateLimitedRequests'
    && Object.values(bill).every(Number.isSafeInteger) && bill.accounts > 0 && bill.accounts <= Math.min(totalAccounts, casualAccounts)
    && bill.grossCents >= bill.accounts * 100 && bill.grossCents <= bill.accounts * 10_000
    && bill.rateLimitedRequests >= (plans ? 0 : bill.accounts) && bill.rateLimitedRequests <= bill.accounts * (plans ? 45 : 40);
}

export function validateOfferAccess(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const change = command.payload;
  if (change.kind !== 'set_offer_access') return;
  const offer = state.slices.products.offers[change.productId];
  if (!offer || offer.companyId !== command.companyId || offer.status === 'deploying' || offer.retiredWeek !== undefined)
    return { code: 'NOT_READY', message: 'Choose an owned deployed offer.' };
  if (change.trialLimit !== null && (!Number.isSafeInteger(change.trialLimit) || change.trialLimit < 0 || change.trialLimit > MAX_WEEKLY_TRIAL_LIMIT))
    return { code: 'INVALID_COMMAND', message: 'Enter a weekly trial cap from 0 to 5,000.' };
  if (change.tierPolicy != null) {
    const policy = change.tierPolicy;
    if (offer.kind !== 'basic-chat' || !validTierPolicy(policy))
      return { code: 'INVALID_COMMAND', message: 'Choose a valid Basic Chat serving policy.' };
    if (policy.compactModelId) {
      const reason = compactModelReason(state, offer, policy.compactModelId);
      if (reason) return { code: 'NOT_READY', message: reason };
    }
  }
  if (change.starter) {
    const pro = state.slices.products.contracts[offer.contractId];
    if (offer.kind !== 'basic-chat' || !validStarterTerms(change.starter)
      || change.starter.weeklyPriceCents >= pro.weeklyPriceCents || change.starter.allowance >= pro.allowance)
      return { code: 'INVALID_COMMAND', message: 'Starter requires Basic Chat, 10–49 requests and a lower price and allowance than Pro.' };
  } else if (change.invite === 'starter') {
    return { code: 'INVALID_COMMAND', message: 'Open Starter before inviting current customers.' };
  }
  if (change.autoInvite && !change.starter) return { code: 'INVALID_COMMAND', message: 'Open Starter to schedule Pro invitations.' };
  if (change.invite === 'pro' && offer.kind !== 'basic-chat') return { code: 'INVALID_COMMAND', message: 'Only Basic Chat has paid plans.' };
  if (state.queuedCommands.some(item => item.id !== command.id && item.payload.kind === change.kind && item.payload.productId === offer.id)
    || (!change.invite && (offer.trialLimit ?? null) === change.trialLimit && canonicalEqual(offer.starter ?? null, change.starter)
      && (change.autoInvite === undefined || change.autoInvite === (offer.proInviteStart !== undefined))
      && (change.tierPolicy === undefined || canonicalEqual(offer.tierPolicy ?? null, change.tierPolicy))))
    return { code: 'ALREADY_ACTIVE', message: 'These access settings already apply or another access change is queued.' };
}

export function applyOfferAccess(offer: ProductOffer, change: Extract<GameCommand['payload'], { kind: 'set_offer_access' }>, week: number) {
  if (change.tierPolicy === null) delete offer.tierPolicy;
  else if (change.tierPolicy) offer.tierPolicy = change.tierPolicy;
  if (change.trialLimit === null) delete offer.trialLimit;
  else offer.trialLimit = change.trialLimit;
  if (change.starter === null) delete offer.starter;
  else offer.starter = change.starter;
  if (!offer.starter || change.autoInvite === false) delete offer.proInviteStart;
  else if (change.autoInvite) offer.proInviteStart ??= week;
  if (change.invite) offer.planInvitation = { target: change.invite, week };
  else delete offer.planInvitation;
}

export function nextProInvite(start: number, from: number) {
  return start + 4 * Math.max(0, Math.ceil((from - start) / 4));
}

export function planInvitation(offer: ProductOffer, week: number, serviceBps: number) {
  if (offer.planInvitation?.week === week) return offer.planInvitation.target;
  if (offer.proInviteStart !== undefined && offer.status === 'active' && offer.starter && serviceBps >= 9500
    && nextProInvite(offer.proInviteStart, week) === week) return 'pro';
}

export function newStarterTerms(offer: ProductOffer, segmentId: string): StarterTerms | undefined {
  return segmentId === 'casual' ? offer.starter : undefined;
}

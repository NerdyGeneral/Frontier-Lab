import { mulDiv } from '../core/math';
import type { StarterTerms, TierPolicy, WeeklyUsage } from '../contracts/wave1';

export function validTierPolicy(policy: TierPolicy) {
  return !!policy && Object.keys(policy).sort().join() === 'compactModelId,fallback,protectPro,starterOnCompact,throttlePercent'
    && [policy.fallback, policy.protectPro, policy.starterOnCompact].every(value => typeof value === 'boolean')
    && [0, 25, 50].includes(policy.throttlePercent)
    && (policy.compactModelId === null ? !policy.fallback && !policy.starterOnCompact
      : typeof policy.compactModelId === 'string' && !!policy.compactModelId && (policy.fallback || policy.starterOnCompact));
}

/** Casual subscribers accept at most ten extra requests inside their $8 weekly budget. */
export function overageAllowance(terms: StarterTerms) {
  return terms.overageCents ? Math.max(0, Math.min(10, 50 - terms.allowance, Math.floor((800 - terms.weeklyPriceCents) / terms.overageCents))) : 0;
}

export function effectiveTerms(terms: StarterTerms) {
  const extra = overageAllowance(terms);
  return { weeklyPriceCents: terms.weeklyPriceCents + extra * (terms.overageCents ?? 0), allowance: terms.allowance + extra };
}

export function planKey(terms?: StarterTerms) {
  return terms ? ':starter:' + terms.weeklyPriceCents + ':' + terms.allowance + (terms.overageCents ? ':' + terms.overageCents : '') : '';
}

/** The allocator measures work, but service promises refer to included requests. */
export function weakestServiceBps(usage: WeeklyUsage) {
  const plans = usage.plans;
  if (!plans) return usage.fulfillmentBps;
  return Math.min(plans.starter.accounts ? plans.starter.fulfillmentBps : 10000, plans.pro.accounts ? plans.pro.fulfillmentBps : 10000);
}

/** Company-level exposure reflects the volume of included service at risk.
 * Older receipts only recorded work coverage, so keep their original metric. */
export function paidServiceBps(usage: WeeklyUsage) {
  const plans = usage.plans;
  if (!plans?.service) return usage.fulfillmentBps;
  const included = plans.service.included + plans.pro.requests;
  const served = Math.min(plans.starter.served, plans.service.included) + plans.pro.served;
  return included ? mulDiv(served, 10000, included) : 10000;
}

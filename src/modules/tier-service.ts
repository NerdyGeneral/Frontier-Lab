import type { CustomerCohort, ProductOffer, SegmentUsage } from '../contracts/types';
import type { PlanUsage, TierResult } from '../contracts/wave1';
import { SEGMENT_BY_ID } from '../content/wave2-market';
import { mulDiv } from '../core/math';
import { returningExchanges, SESSION_MEMORY_PER_TOKEN, SESSION_PROFILES, sessionExchanges } from './consumer-sessions';
import { segmentForProduct } from './product-models';
import { overageAllowance } from './tier-rules';

/** Attribute retained tokens before combining cohorts. In particular, a returning
 * Starter subscriber neither uses Pro's allowance nor creates a returning Pro user. */
export function paidTraffic(product: ProductOffer, cohorts: CustomerCohort[], allowance: number, throttle = 0) {
  const profile = product.sessionProfile;
  let weightedTokens = 0, requests = 0, historyMemory = 0, throttled = 0;
  let included = 0, optional = 0, starterRequests = 0, overageRequests = 0, overageCents = 0;
  const bill = { accounts: 0, grossCents: 0, rateLimitedRequests: 0 };
  const segments: SegmentUsage[] = segmentForProduct(product.kind).map(segment => {
    let accounts = 0, requestedExchanges = 0;
    const history = { accounts: 0, tokens: 0 };
    for (const cohort of cohorts) {
      if ((cohort.segmentId ?? 'regular') !== segment.id) continue;
      const { count, starter, sessionHistory } = cohort;
      accounts += count;
      let limit = allowance;
      if (starter) {
        const normal = starter.allowance + overageAllowance(starter);
        included += starter.allowance * count;
        optional += (normal - starter.allowance) * count;
        limit = Math.max(1, Math.floor(normal * (100 - throttle) / 100));
        const extra = Math.max(0, limit - starter.allowance) * count;
        throttled += (normal - limit) * count;
        overageRequests += extra;
        overageCents += extra * (starter.overageCents ?? 0);
        starterRequests += limit * count;
        bill.accounts += count;
        bill.grossCents += count * starter.weeklyPriceCents;
        bill.rateLimitedRequests += count * (SEGMENT_BY_ID.casual.exchanges - limit);
      }
      if (profile && sessionHistory) {
        const tokens = Math.min(sessionHistory.tokens, sessionHistory.accounts * SESSION_PROFILES[profile].maxTokens);
        history.accounts += sessionHistory.accounts;
        history.tokens += tokens;
        weightedTokens += tokens * returningExchanges(profile, segment, limit);
        historyMemory += tokens * SESSION_MEMORY_PER_TOKEN;
      }
      requestedExchanges += profile ? sessionExchanges(profile, segment, limit, count, sessionHistory?.accounts ?? 0)
        : count * Math.min(segment.exchanges, limit);
    }
    requests += requestedExchanges;
    return { segmentId: segment.id, accounts, requestedExchanges, requestedWork: 0, errorBps: 0, ...(profile ? { sessionHistory: history } : {}) };
  });
  return { included, optional, starterBill: bill.accounts ? bill : undefined, starterRequests, proRequests: requests - starterRequests,
    throttled, overageRequests, overageCents, retainedInput: requests ? Math.floor(weightedTokens / requests) : 0, segments, historyMemory };
}

type Traffic = ReturnType<typeof paidTraffic>;
export interface PlanDemand {
  starterModelId: string; proModelId: string; fallback: boolean; protectPro: boolean;
  starterWork: number; proWork: number; proAccounts: number; proPrice: number;
  traffic: Traffic;
  qualityBps: number; primaryQualityBps: number; workSaved: number;
}

/** Unserved included usage earns credits. Extra requests are served last on
 * Starter and only completed extras are billed, at their signed blended rate. */
export function settlePlans(d: PlanDemand, granted: number): PlanUsage {
  const { included, optional, starterBill: bill, starterRequests, proRequests, throttled, overageRequests: extras, overageCents: value } = d.traffic;
  const work = d.proWork + d.starterWork;
  const proGrant = d.protectPro ? Math.min(granted, d.proWork) : work ? mulDiv(granted, d.proWork, work) : 0;
  const share = (grant: number, cost: number) => cost ? mulDiv(grant, 10000, cost) : 10000;
  const proBps = share(proGrant, d.proWork);
  const served = d.starterWork ? mulDiv(starterRequests, granted - proGrant, d.starterWork) : 0;
  const starterBps = Math.min(10000, share(served, included));
  const overageRequests = Math.max(0, served - included);
  const overageCents = extras ? mulDiv(value, overageRequests, extras, 'nearest') : 0;
  const row = (modelId: string, accounts: number, requests: number, served: number, fulfillmentBps: number, price: number, extra = 0): TierResult => {
    const creditsCents = mulDiv(price, 10000 - fulfillmentBps, 10000, 'nearest');
    return { modelId, accounts, requests, served, fulfillmentBps, creditsCents, billedCents: price - creditsCents + extra };
  };

  return {
    service: { wanted: (bill?.accounts ?? 0) * SEGMENT_BY_ID.casual.exchanges, included, optional,
      qualityBps: d.qualityBps, primaryQualityBps: d.primaryQualityBps, workSaved: d.workSaved },
    starter: row(d.starterModelId, bill?.accounts ?? 0, starterRequests, served, starterBps, bill?.grossCents ?? 0, overageCents),
    pro: row(d.proModelId, d.proAccounts, proRequests, d.proWork ? mulDiv(proRequests, proGrant, d.proWork) : 0, proBps, d.proPrice * d.proAccounts),
    fallback: d.fallback, throttled, overageRequests, overageCents, satisfactionBps: starterBps,
  };
}

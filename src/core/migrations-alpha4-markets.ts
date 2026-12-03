import type { GameState, UsageMeter, WeeklyUsage } from '../contracts/types';

/* Batch E1 backfill for the 1.0.0-alpha.3 to 1.0.0-alpha.4 step: a week of product usage, an
 * evidence check meter and a feedback review start storing what they were computed with, so
 * validation stops re-running today's meters, prices and effects against them. Each value is
 * read back from the save's own records where they determine it; otherwise it is a frozen copy
 * of the alpha.3 table below, which must never be edited, so this step gives the same result
 * forever whatever the live tables say later. Fields that are already present are left alone. */

/** EVIDENCE_LINKS.workPerRequestCUw in alpha.3: checking work per business document request. */
const ALPHA_3_EVIDENCE_CHECK_WORK = 20_000;
/** FEEDBACK_REVIEW_RULES.maximumWeeklyStaff in alpha.3: one data staff-week. */
const ALPHA_3_FEEDBACK_REVIEW_WEEKLY_STAFF = 1_000_000_000;
/** content.firstSale.trialWork in alpha.3: the trial work per account before trials stored their own. */
const ALPHA_3_TRIAL_WORK = 5_000_000;
/** content.firstSale.exchangeWork in alpha.3: the request work of a week whose records do not determine it (nothing ran). */
const ALPHA_3_EXCHANGE_WORK = 200_000;

/** The smallest per-request token count that reproduces `total` tokens over `paidWork` at `requestWork` per request. */
function tokensPerRequest(total: number, paidWork: number, requestWork: number): number {
  if (paidWork <= 0) return 0;
  return Number((BigInt(total) * BigInt(requestWork) + BigInt(paidWork) - BigInt(1)) / BigInt(paidWork));
}

/** The request work at which `work` completes exactly `exchanges` whole requests. */
function workPerExchange(work: number, exchanges: number): number | undefined {
  if (work <= 0) return undefined;
  return exchanges > 0 ? Math.floor(work / exchanges) : work + 1;
}

/** Rebuilds a week's meter from the usage itself: the per-request work from its segments, its
 * session receipt, its evidence or guardrail meter or its served exchanges; the tokens per
 * request from its executed paid work; a subscription's price from its bill. What the usage
 * does not determine (an API price, the allowance) comes from the product's contract. */
export function alpha3UsageMeter(usage: WeeklyUsage, contract: { weeklyPriceCents: number; allowance: number } | undefined, subscription: boolean): UsageMeter {
  const sessions = usage.consumerSessions, rows = usage.segments ?? [];
  const checkedWork = usage.evidence?.requestWorkCUw ?? usage.guardrail?.requestWorkCUw;
  const row = rows.find(item => item.requestedExchanges > 0 && item.requestedWork % item.requestedExchanges === 0);
  const paidRequestWork = sessions?.paidWorkPerExchange ?? (row ? row.requestedWork / row.requestedExchanges : undefined) ?? checkedWork
    ?? workPerExchange(usage.executedWork, usage.exchanges) ?? ALPHA_3_EXCHANGE_WORK;
  const requestWork = !sessions ? paidRequestWork
    : checkedWork ?? workPerExchange(usage.trialExecutedWork, usage.exchanges - Math.floor(usage.paidExecutedWork / paidRequestWork)) ?? paidRequestWork;
  const tokens = usage.tokens;
  const perRequest = (total: number | undefined) => tokensPerRequest(total ?? 0, usage.paidExecutedWork, paidRequestWork);
  const billedPrice = subscription && usage.paidAccounts > 0 && usage.grossBillCents % usage.paidAccounts === 0 ? usage.grossBillCents / usage.paidAccounts : undefined;
  const weeklyPriceCents = billedPrice ?? contract?.weeklyPriceCents ?? 1;
  const requested = rows.reduce((most, item) => item.accounts > 0 ? Math.max(most, Math.ceil(item.requestedExchanges / item.accounts)) : most, 0);
  return { requestWork, paidRequestWork, inputTokens: perRequest(tokens?.inputTokens), outputTokens: perRequest(tokens?.outputTokens),
    internalTokens: perRequest(tokens?.internalTokens), weeklyPriceCents, allowance: Math.max(contract?.allowance ?? 1, requested, 1) };
}

/** Fills, in place, each ordinary week of usage's meter, each evidence meter's check work per
 * request, each feedback review's weekly staff cap and each trial's work per account. Safe on a
 * state that holds none of these records. */
export function backfillAlpha4Markets(state: GameState): void {
  const products = state.slices.products;
  for (const usage of Object.values(products.lastUsage ?? {})) {
    if (usage.canary) continue;
    const product = products.offers?.[usage.productId], contract = product ? products.contracts?.[product.contractId] : undefined;
    if (usage.evidence) (usage.evidence as Partial<typeof usage.evidence>).checkWorkPerRequest ??= ALPHA_3_EVIDENCE_CHECK_WORK;
    usage.meter ??= alpha3UsageMeter(usage, contract, product?.kind !== 'developer-api');
  }
  for (const review of Object.values(state.slices.data.feedbackReviews ?? {}) as Partial<NonNullable<GameState['slices']['data']['feedbackReviews']>[string]>[]) {
    review.weeklyStaffCap ??= ALPHA_3_FEEDBACK_REVIEW_WEEKLY_STAFF;
  }
  for (const trial of state.slices.markets.trials ?? []) (trial as { workPerAccount?: number }).workPerAccount ??= ALPHA_3_TRIAL_WORK;
}

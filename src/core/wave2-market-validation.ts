import { assertExpansion } from './expansion-validation';
import { DIRECTIVES, GOALS, POSITIONS } from '../contracts/strategy';
import { validRules } from '../contracts/operations';
import { REVIEW_LIMIT } from '../modules/offer-results';
import { validTierPolicy, planKey } from '../modules/tier-rules';
import { MAX_WEEKLY_TRIAL_LIMIT, validStarterTerms, validStarterBill } from '../modules/offer-access';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameContent, GameState, UsageMeter, WeeklyUsage } from '../contracts/types';
import { MARKET_SEGMENTS, SEGMENT_BY_ID } from '../content/wave2-market';
import { isKnownOrRetired } from '../content/retired-ids';
import { checkedAdd, checkedInteger, mulDiv } from './math';
import { canonicalEqual } from './canonical';
import { SESSION_PROFILES, retainedAccounts } from '../modules/consumer-sessions';
import { meteredBill, segmentForProduct } from '../modules/products';
import { assertEvidenceCheckUsage } from '../modules/retrieval-evidence';
import { assertRuntimeGuardrailUsage } from './wave12-guardrails-validation';
import { commercialOrganizationCount } from '../modules/business';
import { assertCanaryUsage } from './wave27-canary-validation';
import { assertProductWorkloadReceipt, activePortfolio, productRetirementObligationReason } from '../modules/product-workloads';
const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (a: unknown, b: unknown): boolean => canonicalEqual(a, b);
function record(value: unknown, name: string): void { check(!!value && typeof value === 'object' && !Array.isArray(value), name + ' must be a record.'); }
function bps(value: number): void { checkedInteger(value); check(value <= 10000, 'Market score exceeds 100%.'); }
function fraction(value: number, denominator: number): void { checkedInteger(value); check(value < denominator, 'Market fractional carry is outside its denominator.'); }
function note(value: unknown): void { check(typeof value === 'string' && value.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(value), 'Public activity text is invalid.'); }

/** Save-size limits, not balance. The live rules (segment populations, session context caps,
 * the product portfolio and the business renewal term) are enforced when customers are won,
 * offers are made and renewals are scheduled; validation only refuses a save no version of
 * those rules could have produced, so a later change to any of them never rejects history. */
export const MARKET_HARD_LIMITS = {
  /** Paying accounts, trials, commitments and deferred returns in one market segment. */
  segmentAccounts: 1_000_000,
  /** Retained session context per account, in tokens. */
  sessionTokensPerAccount: 1_000_000,
  /** Live public offers per company, and per product kind. */
  portfolio: 32, portfolioPerKind: 16,
  /** How far ahead a business renewal may fall, and how many consecutive breach weeks a cohort may carry. */
  weeks: 52,
} as const;

const METER_KEYS = ['allowance', 'inputTokens', 'internalTokens', 'outputTokens', 'paidRequestWork', 'requestWork', 'weeklyPriceCents'] as const satisfies readonly (keyof UsageMeter)[];
const SEGMENT_IDS = new Set<string>(MARKET_SEGMENTS.map(segment => segment.id));

/** The stored meter of an ordinary (non-canary) week: its shape and bounds. A new stored input
 * joins METER_KEYS and gets its bound here; everything else about the week is checked against it. */
export function assertUsageMeter(usage: WeeklyUsage): UsageMeter {
  const meter = usage.meter;
  record(meter, 'Weekly usage meter');
  check(Object.keys(meter!).sort().join() === METER_KEYS.join(), 'Weekly usage meter contains an unknown or missing field.');
  for (const key of METER_KEYS) checkedInteger(meter![key], 'Weekly usage meter ' + key);
  check(meter!.requestWork > 0 && meter!.paidRequestWork > 0 && meter!.weeklyPriceCents > 0 && meter!.allowance > 0, 'Weekly usage meter must price and size every request.');
  // Only retained session context makes a paid request differ from the standard one.
  check(usage.consumerSessions || usage.plans?.fallback || (usage.plans && usage.plans.starter.modelId !== usage.plans.pro.modelId) || meter!.paidRequestWork === meter!.requestWork, 'Stateless paid requests used a different meter from trials.');
  return meter!;
}

/** Cross-company finite markets, public releases, and physically metered customer bills.
 * A week's usage is history: it reconciles with the meter, prices and effects it stored and
 * with the other saved records of that week, never with a re-run of today's formulas. */
export function assertWave2MarketState(state: GameState, content: GameContent): void {
  const { company, models, products, markets } = state.slices;
  if(products.expansion!==undefined)assertExpansion(state,products.expansion);
  const strategy=products.strategy;
  if (strategy!==undefined) {
    record(strategy,'Company strategy');
    check(POSITIONS.includes(strategy.position) && GOALS.includes(strategy.goal)
      && (strategy.enrolled===undefined || typeof strategy.enrolled==='boolean')
      && Array.isArray(strategy.history) && strategy.history.length<=8,'Invalid strategy or report history.');
    check(checkedInteger(strategy.outreachUntil??0)<=state.week+25 && checkedInteger(strategy.rewardUntil??0)<=state.week+13,'Invalid reach bonus.');
    let next=state.week+1;
    if(strategy.milestones!==undefined) {
      check(Array.isArray(strategy.milestones)&&strategy.milestones.length<=16,'Invalid milestone history.');
      for(const entry of strategy.milestones)check((entry.imported===undefined||typeof entry.imported==='boolean')&&checkedInteger(entry.week)<=state.week&&typeof entry.id==='string'&&entry.id.length<=30&&typeof entry.title==='string'&&entry.title.length<=120&&typeof entry.detail==='string'&&entry.detail.length<=500,'Invalid milestone.');
    }
    for (const q of strategy.current?[strategy.current,...strategy.history]:strategy.history) {
      for(const n of [q.from,q.to,q.openingPaid,q.paid,q.newPaid,q.exits,q.revenue,q.serviceWeeks,q.businessWeeks,q.research,q.discoveries]) checkedInteger(n);
      for(const n of [q.operating,q.openingCash,q.closingCash]) checkedInteger(n,'Company balance',false);
      for(const n of [q.launches,q.regions,q.deals,q.openingRent,q.closingRent]) if(n!==undefined)checkedInteger(n);
      if(q.runRate!==undefined)checkedInteger(q.runRate,'Run rate',false);
      const length=q.to-q.from+1;
      check(q.from>0 && q.to<next && length>=1 && length<=13 && q.serviceWeeks<=length && q.businessWeeks<=length
        && GOALS.includes(q.goal) && typeof q.eligible==='boolean' && typeof q.earned==='boolean' && (!q.earned || (q.eligible && length===13))
        && (q===strategy.current?q.to%13!==0:q.to%13===0) && Array.isArray(q.events) && q.events.length<=10,'Invalid quarterly report.');
      record(q.shares,'Market shares');
      for (const [owner,count] of Object.entries(q.shares)) { check(!!company.companies[owner],'Unknown company in market shares.'); checkedInteger(count); }
      q.events.forEach(note);
      next=q.from;
    }
  }
  for(const source of Object.values(products.offers)) {
    if(source.directive!==undefined)check(DIRECTIVES.includes(source.directive),'Unknown objective.');
    if(source.cutPercent!==undefined)check(checkedInteger(source.cutPercent)<=100,'Invalid discount.');
    if(source.position!==undefined)check(POSITIONS.includes(source.position),'Invalid product positioning.');
    if(source.lastPriceCutWeek!==undefined) check(checkedInteger(source.lastPriceCutWeek)<=state.week,'Invalid price cut week.');
    const t=source.transition;
    if (t===undefined) continue;
    record(t,'Offer retirement');
    const target=t.to===null?undefined:products.offers[t.to];
    const terms=products.contracts[source.contractId];
    check(source.companyId===state.playerCompanyId && source.kind!=='business-docs' && !source.retiredWeek
      && checkedInteger(t.due)>0 && t.due<=state.week+13 && t.price===terms.weeklyPriceCents && t.allowance===terms.allowance
      && (t.to===null || (target && target.companyId===source.companyId && target.id!==source.id && target.kind===source.kind && !target.transition)),
      'Invalid retirement schedule.');
    if (t.hold!==undefined) note(t.hold);
  }
  const policy = products.operatingRules;
  if (policy !== undefined) check(validRules(policy)
    && (policy.evaluationLoan===undefined||!!policy.evaluationLoan&&typeof policy.evaluationLoan.rented==='boolean'&&typeof policy.evaluationLoan.command==='string'&&/^capacity-rule-[0-9]+$/.test(policy.evaluationLoan.command))
    && (policy.baselineCU===undefined || Number.isSafeInteger(policy.baselineCU) && policy.baselineCU>=0)
    && (policy.rentSavedCents===undefined || Number.isSafeInteger(policy.rentSavedCents)) && Number.isSafeInteger(policy.quiet) && policy.quiet >= 0 && policy.quiet <= 3
    && typeof policy.note === 'string' && policy.note.length < 400, 'Invalid capacity policy.');
  if (markets.audience !== undefined) record(markets.audience, 'Audience history');
  const exits = new Map<string, number>();
  let switches = 0, wins = 0;
  for (const [id, week] of Object.entries(markets.audience ?? {})) {
    check(!!products.offers[id], 'Unknown customer group.');
    for (const n of [week.returned, week.won, week.switched, week.saved]) checkedInteger(n);
    record(week.departures, 'Departures');
    const offer = products.offers[id];
    const movement = markets.movements?.[id];
    const total = Object.values(week.departures).reduce((sum, n) => sum + n, 0);
    if (movement) check(total <= movement.lost && week.saved <= movement.downgraded, 'Departures exceed settled cancellations.');
    switches += week.switched;
    wins += week.won;
    if (week.returned) check(offer.winBackWeek === state.week, 'Unexpected win-back campaign.');
    for (const [key, count] of Object.entries(week.departures)) {
      const segment = MARKET_SEGMENTS.find(item => item.id === key);
      const departed = checkedAdd(exits.get(key) ?? 0, checkedInteger(count));
      check(segment && segment.market !== 'business' && segmentForProduct(offer.kind).some(s => s.id === key)
        && departed <= (markets.returnedNextWeek[key] ?? 0), 'Invalid audience history.');
      exits.set(key, departed);
    }
  }
  check(wins === switches, 'Customer transfers do not reconcile.');
  check(markets.priceReviews === undefined, 'Unsettled renewal review.');
  for (const [id, row] of Object.entries(markets.movements ?? {})) {
    check(products.offers[id]?.companyId === state.playerCompanyId && row.week === state.week, 'Stale customer movement.');
    for (const n of [row.gained, row.lost, row.upgraded, row.downgraded, row.expired, row.priceExits, row.priceDowngrades,
      row.nextCancellations, row.net, row.extras, row.credits]) checkedInteger(n);
    if (row.reasons !== undefined) {
      check(row.reasons && Object.keys(row.reasons).sort().join() === 'limits,price,quality,service,trust,turnover'
        && Object.values(row.reasons).reduce((n, value) => n + checkedInteger(value), 0) + row.priceExits === row.lost,
        'Cancellation counts do not reconcile.');
    }
    checkedInteger(row.nextSwitches, 'plan change', false);
    if (row.bridge) {
      const b = row.bridge;
      for (const n of [b.previous, b.newAccounts, b.cancellations, b.switches, b.price, b.extras, b.credits]) checkedInteger(n, 'bill change', false);
      check(b.previous + b.newAccounts + b.cancellations + b.switches + b.price + b.extras + b.credits === row.net, 'Revenue change does not reconcile.');
    }
  }
  if (markets.reviews !== undefined) {
    check(Array.isArray(markets.reviews) && markets.reviews.length <= REVIEW_LIMIT, 'Invalid forecast history.');
    const seen = new Set<string>();
    for (const r of markets.reviews) {
      checkedInteger(r.start); checkedInteger(r.startCash); checkedInteger(r.through);
      check(typeof r.commandId === 'string' && r.commandId.length > 0 && r.commandId.length <= 200 && !seen.has(r.commandId)
        && products.offers[r.offerId]?.companyId === state.playerCompanyId && [2, 4, 8, 13].includes(r.weeks)
        && r.start <= state.week && r.through === Math.min(state.week, r.start + r.weeks), 'Invalid forecast period.');
      seen.add(r.commandId);
      for (const totals of [r.actual, r.projected]) {
        checkedInteger(totals.trials); checkedInteger(totals.accounts); checkedInteger(totals.bills);
        checkedInteger(totals.profit, 'forecast operating profit', false); checkedInteger(totals.cash, 'forecast cash change', false);
      }
    }
  }
  const ownCompany = (id: string) => check(Object.hasOwn(company.companies, id), 'Market record has an unknown company.');
  for (const product of Object.values(products.offers)) {
    if (product.trialLimit !== undefined) check(Number.isSafeInteger(product.trialLimit) && product.trialLimit >= 0 && product.trialLimit <= MAX_WEEKLY_TRIAL_LIMIT, 'Invalid weekly trial cap.');
    if (product.starter !== undefined) check(product.kind === 'basic-chat' && validStarterTerms(product.starter), 'Invalid Starter plan.');
    if (product.winBackWeek !== undefined) check(Number.isSafeInteger(product.winBackWeek) && product.winBackWeek >= product.createdWeek && product.winBackWeek <= state.week, 'Invalid outreach date.');
    if (product.tierPolicy !== undefined) {
      const policy = product.tierPolicy;
      check(product.kind === 'basic-chat' && validTierPolicy(policy), 'Invalid plan serving policy.');
      const model = policy.compactModelId && state.slices.models.versions[policy.compactModelId];
      check(!policy.compactModelId || (model && model.companyId === product.companyId && model.status === 'released'), 'Unknown compact serving model.');
    }
    if (product.proInviteStart !== undefined) check(product.kind === 'basic-chat' && product.starter
      && Number.isSafeInteger(product.proInviteStart) && product.proInviteStart >= product.createdWeek
      && product.proInviteStart <= state.week, 'Invalid Pro invitation schedule.');
    const invite = product.planInvitation;
    if (invite !== undefined) check(invite && product.kind === 'basic-chat' && Object.keys(invite).sort().join() === 'target,week'
      && (invite.target === 'pro' || (invite.target === 'starter' && product.starter))
      && Number.isSafeInteger(invite.week) && invite.week >= product.createdWeek && invite.week <= state.week, 'Invalid paid plan invitation.');
    if (product.workload) { assertProductWorkloadReceipt(product.workload, state); check(product.workload.selectedWeek >= product.createdWeek, 'Customer workload predates its offer.'); }
    if (product.retiredWeek !== undefined) {
      checkedInteger(product.retiredWeek);
      check(product.retiredWeek >= product.createdWeek && product.retiredWeek <= state.week && product.status === 'paused'
        && !markets.cohorts.some(cohort => cohort.productId === product.id) && !markets.trials.some(trial => trial.productId === product.id), 'A retired offer still serves customers or has an invalid retirement date.');
      check(!productRetirementObligationReason(state, product.id), 'A retired offer abandoned a paid customer commitment or unfinished installation.');
    }
    if (Object.hasOwn(product, 'sessionProfile')) check(product.kind === 'basic-chat' && Object.hasOwn(SESSION_PROFILES, product.sessionProfile ?? ''), 'Persistent sessions require an authored Basic Chat profile.');
    if (product.features !== undefined) {
      check(Object.keys(product.features).sort().join() === ['deepReasoning', 'extendedContext', 'memory'].sort().join()
        && Object.values(product.features).every(value => typeof value === 'boolean'), 'Product features must be three explicit boolean choices.');
    }
    if (product.publicModelId !== undefined) {
      const model = models.versions[product.publicModelId];
      check(model && model.companyId === product.companyId && model.status === 'released', 'A public product exposes an unreleased or foreign model.');
      if (product.status !== 'deploying') check(product.publicModelId === products.deployments[product.deploymentId].modelId, 'An active product advertises a different model from the one it serves.');
    }
    const deployment = products.deployments[product.deploymentId];
    // The rollout requirement is stored on the deployment when it is accepted.
    if (!deployment.scenarioStart) check(deployment.requiredStaff > 0, 'Deployment rollout staff requirement was changed.');
    if (deployment.status === 'ready') check(state.scheduled.some(item => item.kind === 'model_release' && item.targetId === deployment.modelId && item.companyId === deployment.companyId && item.dueWeek === deployment.readyWeek), 'A ready deployment has no matching future release boundary.');
  }
  for (const companyId of Object.keys(company.companies)) {
    const live = activePortfolio(state, companyId);
    check(live.length <= MARKET_HARD_LIMITS.portfolio && ['basic-chat', 'developer-api', 'business-docs'].every(kind => live.filter(product => product.kind === kind).length <= MARKET_HARD_LIMITS.portfolioPerKind), 'Public offers exceed the shared company portfolio limit.');
    check(new Set(live.map(product => product.name.toLowerCase())).size === live.length, 'Live product offers have duplicate names.');
  }
  for (const contract of Object.values(products.contracts)) {
    if (contract.tokenBillRemainder !== undefined) { fraction(contract.tokenBillRemainder, 1_000_000); check(products.offers[contract.productId]?.kind === 'developer-api', 'Only token contracts can carry token billing fractions.'); }
  }
  for (const usage of Object.values(products.lastUsage)) {
    if (usage.canary) { assertCanaryUsage(state, usage, content); continue; }
    const product = products.offers[usage.productId], contract = products.contracts[product.contractId];
    const meter = assertUsageMeter(usage), sessions = usage.consumerSessions;
    if (usage.week === state.week) check(meter.weeklyPriceCents === contract.weeklyPriceCents && meter.allowance === contract.allowance, 'This week\'s usage meter differs from the contract it served.');
    if (usage.workload) {
      check(product.workload, 'Customer workload usage has no accepted offer promise.');
      for (const value of [usage.workload.retentionBps, usage.workload.verifiedCompletionBps, usage.workload.routingQualityBps, usage.workload.fitBps]) bps(value);
      checkedInteger(usage.workload.latencyBps); checkedInteger(usage.workload.memoryMU);
    }
    assertEvidenceCheckUsage(state, usage);
    assertRuntimeGuardrailUsage(state, usage);
    for (const checked of [usage.evidence, usage.guardrail]) if (checked) check(checked.requestWorkCUw === meter.requestWork, 'Checked requests were not priced at the week\'s own request meter.');
    if (usage.week === state.week) check(sessions?.profile === product.sessionProfile, 'Settled session history differs from the active policy.');
    if (Object.hasOwn(usage, 'consumerSessions')) {
      check(sessions && product.kind === 'basic-chat' && Object.hasOwn(SESSION_PROFILES, sessions.profile) && Object.keys(sessions).sort().join() === 'paidWorkPerExchange,profile', 'Invalid consumer session receipt.');
      checkedInteger(sessions!.paidWorkPerExchange);
      check(sessions!.paidWorkPerExchange > 0 && Array.isArray(usage.segments) && usage.segments.length > 0 && usage.tokens, 'Session receipt lacks measured traffic.');
      check(sessions!.paidWorkPerExchange === meter.paidRequestWork, 'Session meter differs from executed paid and trial exchanges.');
    }
    check(usage.exchanges === (sessions || meter.paidRequestWork !== meter.requestWork ? Math.floor(usage.paidExecutedWork / meter.paidRequestWork) + Math.floor(usage.trialExecutedWork / meter.requestWork)
      : Math.floor(usage.executedWork / meter.requestWork)), 'Session meter differs from executed paid and trial exchanges.');
    if (product.kind === 'developer-api') check(usage.tokens !== undefined, 'Developer API usage requires its executed-token meter.');
    if (usage.paidRequestedWork > 0) check(usage.fulfillmentBps === mulDiv(usage.paidExecutedWork, 10000, usage.paidRequestedWork), 'Service fulfillment differs from actually executed paid work.');
    check(usage.paidAccounts > 0 || usage.grossBillCents === 0, 'A product billed nonexistent paid accounts.');
    if (usage.behavior !== undefined) {
      bps(usage.behavior.confidentErrorBps); bps(usage.behavior.falseRefusalBps);
      check(usage.behavior.confidentErrorBps <= usage.errorBps, 'Confident errors exceed all technical errors.');
      // The guardrail meter stores the refusal effect it applied that week.
      if (usage.guardrail) check(usage.behavior.falseRefusalBps === usage.guardrail.baselineFalseRefusalBps + usage.guardrail.addedFalseRefusalBps,
        'Behavior meter differs from the executing model, evidence checks, and runtime guardrail.');
    }
    if (usage.segments !== undefined) {
      check(Array.isArray(usage.segments) && usage.segments.length <= 6, 'Usage segments are invalid.');
      const seen = new Set<string>(); let accounts = 0, requested = 0, weightedError = 0;
      for (const row of usage.segments) {
        const segment = SEGMENT_BY_ID[row.segmentId];
        check(segment && segmentForProduct(product.kind).some(item => item.id === segment.id) && !seen.has(segment.id), 'Usage has duplicate or incompatible market segments.'); seen.add(segment.id);
        for (const value of [row.accounts, row.requestedExchanges, row.requestedWork]) checkedInteger(value);
        const history = row.sessionHistory;
        if (sessions) {
          check(history && Object.keys(history).sort().join() === 'accounts,tokens', 'Session usage is missing its cohort history.');
          checkedInteger(history!.accounts); checkedInteger(history!.tokens);
          check(history!.accounts <= row.accounts && history!.tokens >= history!.accounts && history!.tokens <= history!.accounts * MARKET_HARD_LIMITS.sessionTokensPerAccount, 'Session usage exceeds its cohort or context ceiling.');
        } else check(!Object.hasOwn(row, 'sessionHistory'), 'Stateless traffic carried retained history.');
        bps(row.errorBps); check(row.accounts <= MARKET_HARD_LIMITS.segmentAccounts, 'Segment usage exceeds its entire market.');
        check(row.requestedWork === row.requestedExchanges * meter.paidRequestWork && row.requestedExchanges <= row.accounts * (usage.starterBill && row.segmentId === 'casual' ? Math.max(meter.allowance, usage.plans ? 50 : 49) : meter.allowance),
          'Feature or family costs disappeared from requested usage.');
        accounts = checkedAdd(accounts, row.accounts); requested = checkedAdd(requested, row.requestedWork); weightedError = checkedAdd(weightedError, row.accounts * row.errorBps);
      }
      check(accounts === usage.paidAccounts && requested === usage.paidRequestedWork, 'Segment accounts or requested work do not reconcile with the bill.');
      if (usage.paidAccounts > 0) check(usage.errorBps === Math.floor(weightedError / usage.paidAccounts), 'Public workload outcome summary differs from its delivered segments.');
    }
    if (usage.tokens !== undefined) {
      const tokens = usage.tokens;
      for (const value of [tokens.inputTokens, tokens.outputTokens, tokens.internalTokens, tokens.inputPriceCentsPerMillion, tokens.outputPriceCentsPerMillion, tokens.physicalWork, tokens.ownedVariableCostCents]) checkedInteger(value);
      if (tokens.billCarryIn !== undefined) fraction(tokens.billCarryIn, 1_000_000);
      if (tokens.billCarryOut !== undefined) fraction(tokens.billCarryOut, 1_000_000);
      check(usage.executedWork > 0 || (tokens.physicalWork === 0 && tokens.inputTokens === 0 && tokens.outputTokens === 0 && tokens.internalTokens === 0), 'A failed or unexecuted operation created billable tokens.');
      check(usage.paidExecutedWork > 0 || tokens.inputTokens + tokens.outputTokens + tokens.internalTokens === 0, 'Free trial tokens became a paid API bill.');
      check(tokens.inputTokens === mulDiv(usage.paidExecutedWork, meter.inputTokens, meter.paidRequestWork)
        && tokens.outputTokens === mulDiv(usage.paidExecutedWork, meter.outputTokens, meter.paidRequestWork)
        && tokens.internalTokens === mulDiv(usage.paidExecutedWork, meter.internalTokens, meter.paidRequestWork), 'Token meter differs from actual executed paid work.');
      check(tokens.inputPriceCentsPerMillion > 0 && tokens.outputPriceCentsPerMillion > 0, 'Token prices differ from the current contract.');
      if (product.kind === 'developer-api') {
        const bill = meteredBill(tokens.inputTokens, tokens.outputTokens, tokens.internalTokens, tokens.inputPriceCentsPerMillion, tokens.outputPriceCentsPerMillion, tokens.billCarryIn ?? 0);
        check(usage.creditsCents === 0 && usage.grossBillCents === bill.cents && usage.billedCents === bill.cents, 'API revenue is not the executed-token bill.');
        if (tokens.billCarryOut !== undefined) check(tokens.billCarryOut === bill.remainder, 'API billing fraction was lost or duplicated.');
        if (usage.week === state.week && tokens.billCarryOut !== undefined) check(contract.tokenBillRemainder === tokens.billCarryOut, 'Token contract lost its saved billing remainder.');
      } else check((tokens.billCarryIn ?? 0) === 0 && (tokens.billCarryOut ?? 0) === 0, 'A subscription contains an API billing carry.');
    }
    const starter = usage.starterBill;
    if (starter !== undefined) check(product.kind === 'basic-chat' && validStarterBill(starter, usage.paidAccounts, usage.segments?.find(row => row.segmentId === 'casual')?.accounts ?? 0, !!usage.plans), 'Invalid Starter bill.');
    if (usage.plans !== undefined) {
      const plans = usage.plans;
      check(product.kind === 'basic-chat' && plans && typeof plans.fallback === 'boolean', 'Invalid plan summary.');
      for (const row of [plans.starter, plans.pro]) {
        const model = state.slices.models.versions[row.modelId];
        check(model && model.companyId === product.companyId, 'Unknown plan model.');
        for (const n of [row.accounts, row.requests, row.served, row.billedCents, row.creditsCents]) checkedInteger(n);
        bps(row.fulfillmentBps);
        check(row.served <= row.requests && (row.accounts || !row.requests), 'Invalid plan request count.');
      }
      const { starter: lower, pro } = plans;
      for (const n of [plans.throttled, plans.overageRequests, plans.overageCents]) checkedInteger(n);
      bps(plans.satisfactionBps);
      if (plans.service !== undefined) {
        const { wanted, included, optional, qualityBps, primaryQualityBps, workSaved } = plans.service;
        for (const n of [wanted, included, optional, workSaved]) checkedInteger(n);
        bps(qualityBps); bps(primaryQualityBps);
        const covered = included ? Math.min(10000, mulDiv(lower.served, 10000, included)) : 10000;
        check(wanted === lower.accounts * 50 && included >= lower.accounts * 10 && included + optional <= wanted
          && optional <= lower.accounts * 10 && lower.requests + plans.throttled === included + optional
          && lower.fulfillmentBps === covered && plans.satisfactionBps === covered
          && lower.creditsCents === mulDiv(starter?.grossCents ?? 0, 10000 - covered, 10000, 'nearest')
          && plans.overageRequests === Math.max(0, lower.served - included), 'Starter service or credits differ from the signed allowance.');
      }
      check(lower.accounts === (starter?.accounts ?? 0) && pro.accounts + lower.accounts === usage.paidAccounts
        && lower.requests + (starter?.rateLimitedRequests ?? 0) === lower.accounts * 50
        && lower.requests + pro.requests === usage.segments?.reduce((n, row) => n + row.requestedExchanges, 0)
        && plans.throttled <= (starter?.rateLimitedRequests ?? 0) && plans.satisfactionBps <= lower.fulfillmentBps
        && plans.overageRequests <= Math.min(lower.served, lower.accounts * 10)
        && plans.overageCents >= plans.overageRequests && plans.overageCents <= plans.overageRequests * 20
        && lower.billedCents + lower.creditsCents === (starter?.grossCents ?? 0) + plans.overageCents
        && pro.billedCents + pro.creditsCents === pro.accounts * meter.weeklyPriceCents
        && lower.creditsCents + pro.creditsCents === usage.creditsCents, 'Plan results do not reconcile with usage.');
    }
    if (product.kind !== 'developer-api') check(usage.grossBillCents === (usage.paidAccounts - (starter?.accounts ?? 0)) * meter.weeklyPriceCents + (starter?.grossCents ?? 0) + (usage.plans?.overageCents ?? 0) && usage.creditsCents <= usage.grossBillCents,
      'Subscription credits do not match unserved usage.');
  }
  for (const invoice of products.invoices) {
    if (invoice.billing !== undefined) check(invoice.billing === (products.offers[invoice.productId].kind === 'developer-api' ? 'tokens' : 'subscription'), 'Invoice billing mode differs from its product.');
    if (invoice.inputTokens !== undefined) checkedInteger(invoice.inputTokens);
    if (invoice.outputTokens !== undefined) checkedInteger(invoice.outputTokens);
    const usage = products.lastUsage[invoice.productId];
    if (usage && usage.week === invoice.week) check(invoice.amountCents === usage.billedCents && invoice.grossCents === usage.grossBillCents && invoice.creditsCents === usage.creditsCents && invoice.accounts === usage.paidAccounts, 'Invoice and executed weekly usage differ.');
  }
  record(markets.companyTrustBps, 'Company trust'); record(markets.carries, 'Company market carries'); record(markets.shopperCarry, 'Shopper carries'); record(markets.returnedNextWeek, 'Deferred market returns'); record(markets.rivals, 'Rival policies');
  for (const [id, value] of Object.entries(markets.companyTrustBps)) { ownCompany(id); bps(value); }
  check(markets.trustBps === (markets.companyTrustBps[state.playerCompanyId] ?? 5000), 'Player trust alias includes another company’s reputation.');
  const companyIds = Object.keys(company.companies).sort((a, b) => b.length - a.length);
  const knownSegment = (id: string) => isKnownOrRetired('segments', id, SEGMENT_IDS);
  for (const [key, value] of Object.entries(markets.carries)) {
    const owner = companyIds.find(id => key.startsWith(id + ':'));
    check(owner, 'Market fractional carry has no company owner.');
    const suffix = key.slice(owner!.length + 1);
    check(knownSegment(suffix) || ['reach:basic-chat', 'reach:developer-api', 'reach:business-docs'].includes(suffix), 'Market fractional carry has an unknown segment.');
    fraction(value.conversion, 10000); fraction(value.churn, 10000); fraction(value.reach, U);
  }
  for (const [id, value] of Object.entries(markets.shopperCarry)) { check(knownSegment(id), 'Shopper carry has an unknown segment.'); fraction(value, 10000); }
  for (const [id, value] of Object.entries(markets.returnedNextWeek)) { check(knownSegment(id), 'Deferred return has an unknown segment.'); checkedInteger(value); check(value <= MARKET_HARD_LIMITS.segmentAccounts, 'Deferred returns exceed a finite segment.'); }
  for (const cohort of markets.cohorts) {
    const product = products.offers[cohort.productId], segment = SEGMENT_BY_ID[cohort.segmentId ?? 'regular'];
    check(segment && segmentForProduct(product.kind).some(item => item.id === segment.id), 'Customer cohort is assigned to an incompatible product market.');
    // A renewed cohort keeps the retained sessions of its surviving, actually served accounts.
    const usage = products.lastUsage[cohort.productId];
    const starter = cohort.starter;
    if (starter !== undefined) check(product.kind === 'basic-chat' && segment.id === 'casual' && validStarterTerms(starter), 'Invalid Starter customer terms.');
    if (cohort.tenure !== undefined) check(Number.isSafeInteger(cohort.tenure) && cohort.tenure >= 0 && cohort.tenure <= 5200, 'Invalid subscriber tenure.');
    const renewalId = 'renewals:' + product.id + ':' + segment.id + planKey(starter);
    const renewed = cohort.id === renewalId && cohort.activeWeek === state.week;
    const row = renewed && usage?.week === state.week && usage.consumerSessions && usage.paidRequestedWork ? usage.segments?.find(item => item.segmentId === segment.id) : undefined;
    const settled = row?.sessionHistory && row.accounts ? retainedAccounts(cohort.count, usage!, !!starter) : 0;
    const history = cohort.sessionHistory;
    check(settled === 0 ? !Object.hasOwn(cohort, 'sessionHistory')
      : !!history && Object.keys(history).sort().join() === 'accounts,tokens' && history.accounts === settled
        && Number.isSafeInteger(history.tokens) && history.tokens >= 0 && history.tokens <= history.accounts * MARKET_HARD_LIMITS.sessionTokensPerAccount,
    'Retained sessions must reconcile to surviving paid accounts and executed service.');
    if (segment.market === 'business') {
      if (cohort.renewalWeek !== undefined) { checkedInteger(cohort.renewalWeek); check(cohort.renewalWeek > state.week && cohort.renewalWeek <= state.week + MARKET_HARD_LIMITS.weeks && cohort.renewalWeek >= cohort.activeWeek, 'Business renewal is outside its next twelve-week term.'); }
      if (cohort.breachWeeks !== undefined) { checkedInteger(cohort.breachWeeks); check(cohort.breachWeeks <= MARKET_HARD_LIMITS.weeks, 'An organization stayed after two consecutive service breaches.'); }
    } else check(cohort.renewalWeek === undefined && cohort.breachWeeks === undefined, 'Consumer or developer accounts acquired an enterprise commitment.');
  }
  for (const trial of markets.trials) {
    const product = products.offers[trial.productId], segment = SEGMENT_BY_ID[trial.segmentId ?? 'regular'];
    check(segment && segmentForProduct(product.kind).some(item => item.id === segment.id), 'Trial is assigned to an incompatible product market.');
    if (trial.winBack !== undefined) check(trial.winBack === true && product.winBackWeek === trial.createdWeek
      && product.companyId === state.playerCompanyId, 'Trial has no matching win-back campaign.');
    const perAccount = trial.workPerAccount;
    checkedInteger(perAccount); check(perAccount > 0 && trial.requiredWork === trial.count * perAccount && trial.workCompleted < perAccount, 'Trial work does not retain a valid unfinished account fraction.');
  }
  for (const segment of MARKET_SEGMENTS) {
    const occupied = markets.cohorts.filter(item => (item.segmentId ?? 'regular') === segment.id).reduce((sum, item) => checkedAdd(sum, item.count), 0)
      + markets.trials.filter(item => (item.segmentId ?? 'regular') === segment.id).reduce((sum, item) => checkedAdd(sum, item.count), 0);
    check(occupied + (markets.returnedNextWeek[segment.id] ?? 0) + (segment.market === 'business' ? commercialOrganizationCount(state) : 0) <= MARKET_HARD_LIMITS.segmentAccounts, 'Customers, trials, commercial commitments and deferred returns exceed a finite segment.');
  }
  check(new Set(markets.activeRivalIds).size === markets.activeRivalIds.length && same([...markets.activeRivalIds].sort(), Object.keys(markets.rivals).sort()), 'Registered rival identities do not reconcile.');
  for (const [id, rival] of Object.entries(markets.rivals)) {
    ownCompany(id); check(id !== state.playerCompanyId && id === rival.companyId && ['frontier', 'efficient', 'enterprise'].includes(rival.style), 'Rival policy has an invalid owner or style.');
    for (const value of [rival.interval, rival.reserveWeeks, rival.nextPlanWeek, rival.lastPriceWeek, rival.lastActionWeek]) checkedInteger(value);
    check(rival.interval > 0 && rival.interval <= 52 && rival.reserveWeeks > 0 && rival.reserveWeeks <= 52 && rival.lastPriceWeek <= state.week && rival.lastActionWeek <= state.week && typeof rival.withdrawn === 'boolean', 'Rival policy timing or reserves are invalid.');
    note(rival.publicActivity);
    checkedInteger(rival.lastPaid??0); checkedInteger(rival.lastBill??0);
    if (rival.serviceReview!==undefined) {
      const r=rival.serviceReview;
      check(models.versions[r.previous]?.companyId===id && models.versions[r.candidate]?.companyId===id && r.previous!==r.candidate
        && checkedInteger(r.start)<=state.week,'Invalid deployment review.');
      checkedInteger(r.paid); checkedInteger(r.revenue);
    }
    if (rival.avoid!==undefined) check(models.versions[rival.avoid.modelId]?.companyId===id
      && checkedInteger(rival.avoid.until)<=state.week+52,'Invalid rival release cooldown.');
  }
}

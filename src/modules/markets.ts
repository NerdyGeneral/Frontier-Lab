import { expansionRequests } from './global-markets';
import { positionLabels, strategyReach } from './company-strategy';
import { signupsOpen } from './customer-retention';
import type { AudienceWeek } from '../contracts/operations';
import { apiQuote, commercialPressure } from './commercial-pricing';
import { cancellationShares, noCancellations, settleReviews } from './offer-results';
import { pilotFollowOnRequests } from './pilot-follow-on';
import { accuracyReliefBps, consumerPriceChurn, consumerPriceFit, consumerValue, premiumBudget, reviewRenewals, signedValue, switchRate } from './consumer-pricing';
import type { OfferMovement } from '../contracts/offer-results';
import { paidServiceBps, weakestServiceBps, effectiveTerms, planKey } from './tier-rules';
import { newStarterTerms, planInvitation } from './offer-access';
import { sessionChurnRelief, settledSessionHistory } from './consumer-sessions';
import type { CustomerCohort, DomainModule, GameContent, GameState, MarketSegmentId, MarketsSlice, ModuleContext, ProductOffer, SegmentDefinition, TrialBatch, WorkRequest } from '../contracts/types';
import { RESOURCE_SCALE } from '../contracts/types';
import { conversationAdmissionBps, MARKET_SEGMENTS, REGULAR_CONVERSATION_FLOOR_BPS, REGULAR_STARTER_CONVERSION_BPS, SEGMENT_BY_ID } from '../content/wave2-market';
import { checkedAdd, mulDiv } from '../core/math';
import { getAvailableRoleCapacity, getWorkforce } from './workforce';
import { executionErrorBps, productBehaviorMeter, productDemand, requestMeter, segmentForProduct, standardServingRequests, taskScore } from './products';
import { productRuntimeActive } from './product-runtime-availability';
import { hasSensitiveCharacterBehavior, sensitiveCharacterTraffic } from './product-models';
import { effectiveStudioSkill } from './studio-quirks';
import { planRivals } from './rivals';
import { createComputeModule } from './compute';
import { BASE_BEHAVIOR } from './lab-planner';
import { activeEfficiency } from './product-efficiency';
import { PREFIX_CACHE } from '../content/wave4-research';
import { TRUST_PACING } from '../content/wave5-balance';
import { incidentExposureActive, lowTrustChurnBps, nextPublicTrustBps, publicProductEffect, weeklyIncidentTrust } from './incidents';
import { commercialCapacityRequests, commercialOrganizationCount } from './business';
import { EVIDENCE_LINKS } from '../content/wave6-evidence';
import { evidenceGoodForTrust, evidenceWithheldBps } from './retrieval-evidence';
import { audienceAcquisitionBps } from './product-strategy';
import { marketOpportunityDemandMultiplierBps } from './market-opportunities';
import { workloadErrorBps, workloadAcquisitionBps, workloadChurnReliefBps, workloadErrorToleranceBps } from './product-workloads';
import { clientRelationshipAcquisitionBps } from './systems-client-relationships';
import { getCompanyWorld } from './company-progression';
import { getResearchProgramLevel } from './research-programs';
import { operationsSuspended } from '../core/cash-crisis';
import { governmentProductAccessBps } from './world-certificates';
import { certificationOfferBonusBps, certificationTrustGainBps } from './model-challenges';

export { MARKET_SEGMENTS } from '../content/wave2-market';
const clamp = (n: number, min = 0, max = 10000) => Math.max(min, Math.min(max, n));
function carry(market: MarketsSlice, company: string, segment: string) {
  const key = company + ':' + segment;
  return market.carries[key] ?? (market.carries[key] = { conversion: 0, churn: 0, reach: 0 });
}
export function expectedProductBill(product: ProductOffer, price: number, meter: ReturnType<typeof requestMeter>): number {
  return product.kind === 'developer-api' ? apiQuote(price, meter, SEGMENT_BY_ID.developers.exchanges) : price;
}
function billFit(product: ProductOffer, price: number, segment: SegmentDefinition, meter: ReturnType<typeof requestMeter>): number {
  return Math.min(15000, mulDiv(segment.referencePriceCents, 10000, Math.max(1, expectedProductBill(product, price, meter))));
}

export function customerFeatureBonus(demand: ReturnType<typeof productDemand>, segment: SegmentDefinition) {
  return (demand.features.deepReasoning ? 1000 : 0)
    + (demand.features.extendedContext && (segment.market !== 'consumer' || segment.id === 'professional') ? 500 : 0)
    + (segment.market === 'business' ? demand.documentBonusBps : 0);
}

export function marketErrorBps(d: ReturnType<typeof productDemand>, segment: SegmentDefinition) {
  return d.workload ? d.segments.find(row => row.segmentId === segment.id)!.errorBps : executionErrorBps(d.model, segment, d.features);
}

export function offerEligible(state: Readonly<GameState>, product: ProductOffer, segment: SegmentDefinition, content: GameContent): boolean {
  if (product.retiredWeek !== undefined || !productRuntimeActive(state, product) || operationsSuspended(state, product.companyId) || !segmentForProduct(product.kind).some(s => s.id === segment.id)) return false;
  const d = productDemand(state, product, content, state.week);
  const bonus = customerFeatureBonus(d, segment);
  if (effectiveStudioSkill(d.model, 'conversation') + bonus < conversationAdmissionBps(segment)
    || effectiveStudioSkill(d.model, 'documents') + bonus < segment.minDocumentsBps
    || effectiveStudioSkill(d.model, 'coding') + bonus < segment.minCodingBps
    || d.model.reliabilityBps < segment.minReliabilityBps) return false;
  if (segment.market === 'consumer' && marketErrorBps(d, segment) > workloadErrorToleranceBps(segment, product.workload)) return false;
  if (segment.market === 'business') return (state.slices.research.completedByCompany[product.companyId] ?? []).some(id => id === 'R6' || id === 'R12') && getWorkforce(state, product.companyId, state.week).capacity.commercial >= RESOURCE_SCALE / 4 && (state.slices.products.lastUsage[product.id]?.fulfillmentBps ?? 10000) >= 9800;
  return true;
}
export function getProductDemandAccess(state: Readonly<GameState>, product: ProductOffer) {
  if (!product.workload) return { relationshipBps: 10000, researchBps: 10000, worldBps: 10000, originBps: 10000, totalBps: 10000 };
  const workload = product.workload.id;
  const program = workload === 'responsive' || workload === 'local' ? 'efficient-systems' : workload === 'continuity' ? 'persistent-systems' : workload === 'verified' ? 'verified-systems' : null;
  const relationshipBps = clientRelationshipAcquisitionBps(state, product.companyId, workload);
  const researchBps = 10000 + (program && product.companyId === state.playerCompanyId ? Math.min(4, getResearchProgramLevel(state, program)) * 200 : 0);
  const world = getCompanyWorld(state), worldBps = world?.favoredWorkload === workload ? world.acquisitionBps : 10000;
  const originBps = product.companyId === state.playerCompanyId && state.slices.campaign.origin === 'consultancy' && relationshipBps > 10000 ? 10300 : 10000;
  return { relationshipBps, researchBps, worldBps, originBps, totalBps: mulDiv(mulDiv(mulDiv(relationshipBps, researchBps, 10000), worldBps, 10000), originBps, 10000) };
}
/** The multipliers behind an offer's trial-to-paid conversion in one segment, in the order the
 * market applies them (each floors), and the bounded rate they multiply out to. */
export function conversionFactors(state: Readonly<GameState>, market: MarketsSlice, p: ProductOffer, segment: SegmentDefinition, content: GameContent, service = 10000) {
  const d = productDemand(state, p, content, state.week);
  const requirement = segment.market === 'developer' ? 5000 : segment.market === 'business' ? 5500 : segment.minConversationBps;
  const factors: { id: string; label: string; bps: number }[] = [];
  const push = (id: string, label: string, bps: number) => { factors.push({ id, label, bps }); };
  push('base', 'Base conversion', 4500);
  push('fit', 'Model fit', Math.min(15000, mulDiv(taskScore(d.model, segment, d.features, d.documentBonusBps), 10000, requirement)));
  if (segment.id === 'regular') {
    const score = effectiveStudioSkill(d.model, 'conversation') + customerFeatureBonus(d, segment);
    if (score < segment.minConversationBps) push('starter-conversation', 'Regular customer fit',
      REGULAR_STARTER_CONVERSION_BPS + mulDiv(Math.max(0, score - REGULAR_CONVERSATION_FLOOR_BPS),
        10000 - REGULAR_STARTER_CONVERSION_BPS, segment.minConversationBps - REGULAR_CONVERSATION_FLOOR_BPS));
  }
  const entry = newStarterTerms(p, segment.id);
  const plan = entry ? effectiveTerms(entry) : d.contract;
  const priceFit = p.kind === 'basic-chat' ? consumerPriceFit(plan.weeklyPriceCents,
    premiumBudget(plan.weeklyPriceCents, segment.referencePriceCents, consumerValue(p, d.model, segment)))
    : billFit(p, plan.weeklyPriceCents, segment, d.meter);
  push('price', 'Price', priceFit);
  const pressure = commercialPressure(plan.weeklyPriceCents, segment, d);
  if (pressure) push('affordability', 'Above customer budget', 10000 - pressure);
  push('trust', 'Trust', Math.min(15000, 5000 + (market.companyTrustBps[p.companyId] ?? 5000)));
  push('allowance', 'Allowance', Math.min(10000, mulDiv(plan.allowance, 10000, segment.exchanges)));
  push('fulfilment', 'Fulfilment', service);
  push('audience', 'Audience strategy', audienceAcquisitionBps(p, segment, {
    expectedBillCents: expectedProductBill(p, plan.weeklyPriceCents, d.meter),
    taskScoreBps: taskScore(d.model, segment, d.features, d.documentBonusBps), reliabilityBps: d.model.reliabilityBps,
    fulfillmentBps: state.slices.products.lastUsage[p.id] ? paidServiceBps(state.slices.products.lastUsage[p.id]) : 10000,
  }));
  if (d.features.memory && segment.market === 'consumer' && segment.id !== 'casual') push('memory', 'Memory feature', 10500);
  if (d.workload) {
    push('workload', 'Workload fit', workloadAcquisitionBps(segment, d.workload));
    push('access', 'Client access', getProductDemandAccess(state, p).totalBps);
  }
  if (state.slices.world?.unlockedWeek != null) {
    push('government', 'Government access', governmentProductAccessBps(state, p));
    push('pressure', 'World pressure', 10_000 - Math.floor(state.slices.world.pressureBps / 5));
  }
  const position = p.companyId===state.playerCompanyId && p.kind!=='business-docs' ? p.position??state.slices.products.strategy?.position : undefined;
  if(position && position!=='general'){
    const match = position==='privacy' ? !p.sessionProfile && !d.features.memory
      : position==='efficiency' ? d.meter.work<=400000 : position==='reliability' ? service>=9900 && d.model.reliabilityBps>=9500
      : position==='capability' ? taskScore(d.model,segment,d.features,d.documentBonusBps)>=7000
      : (newStarterTerms(p,segment.id)?.weeklyPriceCents ?? d.contract.weeklyPriceCents)<=segment.referencePriceCents;
    push('position',positionLabels[position]+(match?' promise met':' promise missed'),match?10800:8800);
  }
  // Professional traffic rewards efficient, dependable high-volume APIs.
  if (p.kind==='developer-api' && d.contract.allowance>=600 && d.model.reliabilityBps>=9400 &&
    service>=9900 && (state.slices.products.lastUsage[p.id]?.fulfillmentBps ?? 0)>=9900) {
    const economy = d.meter.work<=600000 ? 700 : 250;
    push('volume','Reliable bulk API service',10000+economy+Math.min(600,Math.floor(d.accounts/10)*100));
  }
  // A held research title (Applied, Frontier, Horizon) adds a small standing bonus.
  const certified = certificationOfferBonusBps(state, p.companyId, d.model.id);
  if (certified) push('certification', 'Research title', 10000 + certified);
  let rate = 10000;
  for (const factor of factors) rate = mulDiv(rate, factor.bps, 10000);
  return { factors, rateBps: clamp(rate, p.kind === 'basic-chat' || pressure ? 0 : 500, 8000) };
}
export function conversionRate(state: Readonly<GameState>, market: MarketsSlice, p: ProductOffer, segment: SegmentDefinition, content: GameContent, service = 10000): number {
  return conversionFactors(state, market, p, segment, content, service).rateBps;
}
/** Compare only published terms and observed service. Qualification is checked separately. */
export function shortlistWeight(state: Readonly<GameState>, market: MarketsSlice, product: ProductOffer, segment: SegmentDefinition, content: GameContent): number {
  const base = conversionRate(state, market, product, segment, content);
  if (!base) return 0;
  const demand = productDemand(state, product, content, state.week);
  const usage = state.slices.products.lastUsage[product.id];
  const fulfilled = usage?.paidAccounts ? Math.max(4000, weakestServiceBps(usage)) : 10000;
  // Budget shoppers care more about the bill. Heavy, professional and enterprise
  // buyers put more weight on a relevant model and observed reliability.
  const budget = segment.id === 'casual' || segment.market === 'developer';
  const entry = newStarterTerms(product, segment.id);
  const value = budget
    ? billFit(product, entry ? effectiveTerms(entry).weeklyPriceCents : demand.contract.weeklyPriceCents, segment, demand.meter)
    : Math.floor((demand.model.reliabilityBps + taskScore(demand.model, segment, demand.features, demand.documentBonusBps)) / 2);
  return Math.max(1, mulDiv(mulDiv(base, 5000 + Math.floor(value / 2), 10000), fulfilled, 10000));
}

/** Members of a segment who are neither customers, in a trial, returning next week nor committed elsewhere. */
export function segmentOutsideCount(state: Readonly<GameState>, market: Readonly<MarketsSlice>, segment: SegmentDefinition, week: number): number {
  return Math.max(0, segment.population - market.cohorts.filter(c => (c.segmentId ?? 'regular') === segment.id).reduce((n, c) => n + c.count, 0) - market.trials.filter(t => (t.segmentId ?? 'regular') === segment.id).reduce((n, t) => n + t.count, 0) - (market.returnedNextWeek[segment.id] ?? 0) - (segment.market === 'business' ? commercialOrganizationCount(state, week) : 0));
}

/** One offer's weekly trial reach before the saved remainder: a base split among the company's
 * offers of the same kind plus its share of the commercial staff granted to acquisition. */
export function offerReachTerms(state: Readonly<GameState>, offers: readonly ProductOffer[], p: ProductOffer, grantedCommercial: number) {
  const activeCount = offers.filter(o => o.companyId === p.companyId && signupsOpen(state, o) && productRuntimeActive(state, o)).length || 1;
  const commercial = Math.floor(grantedCommercial / activeCount);
  const sameKind = offers.filter(o => o.companyId === p.companyId && o.kind === p.kind && signupsOpen(state, o) && productRuntimeActive(state, o)).length || 1;
  const base = Math.floor((p.kind === 'basic-chat' ? 20 * RESOURCE_SCALE : p.kind === 'developer-api' ? 3 * RESOURCE_SCALE : RESOURCE_SCALE / 4) / sameKind);
  const perFte = p.kind === 'basic-chat' ? 15 * RESOURCE_SCALE : p.kind === 'developer-api' ? 3 * RESOURCE_SCALE : RESOURCE_SCALE / 2;
  return { activeCount, sameKind, commercial, base, perFte, numerator: mulDiv(base + mulDiv(commercial, perFte, RESOURCE_SCALE),strategyReach(state,p.companyId,state.week),10000) };
}

/** Offers that qualify for a segment with their shopper weights after each company's offers split
 * one competitive share, highest first. `ownWeight` is the weight before the split. */
export function segmentShortlist(state: Readonly<GameState>, market: MarketsSlice, offers: readonly ProductOffer[], segment: SegmentDefinition, content: GameContent) {
  const eligible = offers.filter(p => signupsOpen(state, p) && offerEligible(state, p, segment, content)).map(p => { const weight = shortlistWeight(state, market, p, segment, content); return { p, weight, ownWeight: weight }; }).filter(item => item.weight > 0);
  // One company earns one competitive share. Its offers split that
  // share; cloning the same product cannot manufacture new shoppers.
  const groups = new Map<string, { total: number; best: number }>();
  for (const item of eligible) { const group = groups.get(item.p.companyId) ?? { total: 0, best: 0 }; group.total += item.weight; group.best = Math.max(group.best, item.weight); groups.set(item.p.companyId, group); }
  for (const item of eligible) { const group = groups.get(item.p.companyId)!; item.weight = Math.max(1, mulDiv(item.weight, group.best, group.total)); }
  eligible.sort((a, b) => b.weight - a.weight || a.p.id.localeCompare(b.p.id));
  return eligible;
}

/** The most new trials an offer's serving capacity and memory can take next week, up to `limit`,
 * keeping the company's other work at its real size and priority. */
export function offerTrialSlots(state: Readonly<GameState>, content: GameContent, compute: DomainModule, ctx: ModuleContext, p: ProductOffer, segment: SegmentDefinition, limit: number): number {
  if (limit <= 0) return 0;
  const demand = productDemand(state, p, content, ctx.week + 1);
  const serving = standardServingRequests(state, content, ctx.week + 1, p.companyId);
  const protectedWork=expansionRequests(state,ctx.week+1,p.companyId).filter(r=>r.priority<99);
  const commercial=commercialCapacityRequests(state,p.companyId);
  const pilot=p.companyId===state.playerCompanyId?pilotFollowOnRequests(state,ctx.week+1):[];
  const fits = (extra: number) => {
    // New trials remain with the incumbent while the candidate keeps its
    // real work, resident memory and allocator priority in the forecast.
    const requests: WorkRequest[] = serving.map(request => request.id === 'serve:' + p.id ? { ...request,
      normalizedWorkCUw: request.normalizedWorkCUw + extra * segment.trialExchanges * demand.meter.work,
      memoryMU: request.memoryMU + extra * (demand.meter.sessionMemory + (activeEfficiency(state, p.id, 'prefix-cache') ? PREFIX_CACHE.tenantMemoryMU : 0)) } : request);
    requests.push(...commercial,...pilot,...protectedWork);
    const forecast = compute.grantResources!(state, { ...ctx, resources: { requests, computeGrants: [], staffGrants: ctx.resources.staffGrants } });
    return requests.every(request => { const grant = forecast.computeGrants?.find(item => item.requestId === request.id); return grant && grant.hardwareEffectiveCUw === request.normalizedWorkCUw && grant.memoryMU >= request.memoryMU; });
  };
  let low = 0, high = Math.max(0, limit);
  if (!high || !fits(0)) return 0;
  while (low < high) { const middle = Math.ceil((low + high) / 2); if (fits(middle)) low = middle; else high = middle - 1; }
  return low;
}

export function getMarketView(state: GameState, content: GameContent) {
  const offers = Object.values(state.slices.products.offers);
  const market = state.slices.markets;
  const segments = MARKET_SEGMENTS.map(segment => {
    const cohorts = state.slices.markets.cohorts.filter(c => (c.segmentId ?? 'regular') === segment.id);
    const trials = state.slices.markets.trials.filter(c => (c.segmentId ?? 'regular') === segment.id);
    const paying = cohorts.reduce((n, c) => n + c.count, 0), trialCount = trials.reduce((n, c) => n + c.count, 0);
    const committed = segment.market === 'business' ? commercialOrganizationCount(state) : 0;
    const publicContenders = offers.filter(product => signupsOpen(state, product) && offerEligible(state, product, segment, content))
      .map(product => ({ companyId: product.companyId, name: state.slices.company.companies[product.companyId].name,
        score: shortlistWeight(state, market, product, segment, content) })).filter(row => row.score > 0)
      .sort((a, b) => b.score - a.score || a.companyId.localeCompare(b.companyId));
    const contenders = publicContenders.filter((contender, index) => publicContenders.findIndex(other => other.companyId === contender.companyId) === index);
    const opportunityMultiplierBps = marketOpportunityDemandMultiplierBps(state, segment.id);
    return { ...segment, opportunityMultiplierBps, effectiveShoppingBps: mulDiv(segment.shoppingBps, opportunityMultiplierBps, 10000), contenders, paying, trials: trialCount, committed, returning: state.slices.markets.returnedNextWeek[segment.id] ?? 0, outside: Math.max(0, segment.population - paying - trialCount - committed - (state.slices.markets.returnedNextWeek[segment.id] ?? 0)), yours: cohorts.filter(c => c.companyId === state.playerCompanyId).reduce((n, c) => n + c.count, 0), eligible: contenders.some(offer => offer.companyId === state.playerCompanyId) };
  });
  const rivals = Object.values(state.slices.markets.rivals).map(r => ({ companyId: r.companyId, name: state.slices.company.companies[r.companyId].name, style: r.style, publicActivity: r.publicActivity, withdrawn: r.withdrawn,
    products: Object.values(state.slices.products.offers).filter(p => p.companyId === r.companyId).flatMap(p => { const deployment = state.slices.products.deployments[p.deploymentId], model = state.slices.models.versions[p.publicModelId ?? deployment.modelId]; if (!model || model.status !== 'released') return []; const contract = state.slices.products.contracts[p.contractId]; return [{ name: p.name, kind: p.kind, status: p.status, priceCents: contract.weeklyPriceCents, accounts: state.slices.markets.cohorts.filter(c => c.productId === p.id).reduce((n, c) => n + c.count, 0), model: model.name, capabilityBps: model.capabilityBps, reliabilityBps: model.reliabilityBps, allowance: contract.allowance, serviceBps: state.slices.products.lastUsage[p.id]?.fulfillmentBps }]; }),
    commitments: Object.values(state.slices.products.commercialContracts).filter(contract => contract.companyId === r.companyId
      && ['building', 'ready', 'active'].includes(contract.status)) }));
  return { segments, rivals, trustBps: state.slices.markets.companyTrustBps[state.playerCompanyId] ?? 5000, lastExplanation: state.slices.markets.lastExplanation };
}

/** Every acquisition reserves one member of a finite segment until conversion or expiry. */
export function createMarketsModule(content: GameContent): DomainModule {
  const forecastCompute = createComputeModule(content);
  return {
    id: 'markets', owns: ['markets'],
    handlers: {
      reserve(state, ctx) {
        const workRequests: WorkRequest[] = [];
        // One shared commercial request per company; products never duplicate its staff.
        for (const companyId of Object.keys(state.slices.company.companies)) if (Object.values(state.slices.products.offers).some(p => p.companyId === companyId && signupsOpen(state, p) && productRuntimeActive(state, p))) {
          const commercial = getAvailableRoleCapacity(state, companyId, 'commercial', ctx.week);
          if (commercial > 0) workRequests.push({ id: 'acquire-company:' + companyId, companyId, taskId: companyId, category: 'serving', normalizedWorkCUw: 0, memoryMU: 0, priority: 70, poolId: 'auto', staffDemand: [{ role: 'commercial', staffWeeks: commercial }] });
        }
        const review = reviewRenewals(state, ctx.week, p => productDemand(state, p, content, ctx.week));
        if (!review) return { workRequests };
        return { workRequests, updates: { markets: { ...state.slices.markets, cohorts: review.cohorts, priceReviews: review.changes } } };
      },
      market(state, ctx) {
        const market = structuredClone(state.slices.markets), messages: { category: 'market'; message: string; companyId: string }[] = [];
        const incidents = Object.values(state.slices.fleet.incidents);
        market.lastGained = 0; market.lastLost = 0; market.lastTrialCount = 0; market.returnedNextWeek = {};
        const returned = (segment: string, count: number) => { market.returnedNextWeek[segment] = (market.returnedNextWeek[segment] ?? 0) + count; };
        const audience: Record<string, AudienceWeek> = {};
        const activity = (id: string) => audience[id] ??= { departures: {}, returned: 0, won: 0, switched: 0, saved: 0 };
        const movements: Record<string, OfferMovement> = {};
        const reviews = market.priceReviews;
        delete market.priceReviews;
        const offers = Object.values(state.slices.products.offers).filter(offer => offer.retiredWeek === undefined).sort((a, b) => a.id.localeCompare(b.id));
        const trustObservations: Record<string, { good: boolean; calibrated: boolean }> = {};
        for (const p of offers) {
          const d = productDemand(state, p, content, ctx.week), u = state.slices.products.lastUsage[p.id];
          if (!u || u.week !== ctx.week) continue;
          const review = reviews?.[p.id], prior = market.movements?.[p.id];
          const priceExits = Object.entries(review?.exits ?? {}).reduce((n, [id, count]) => { returned(id, count); return n + count; }, 0);
          const weights = p.companyId === state.playerCompanyId && p.kind !== 'business-docs' ? noCancellations() : null;
          let upgraded = 0, downgraded = 0, nextCancellations = 0, nextSwitches = 0;
          const lowTrust = incidentExposureActive(state, p.companyId, ctx.week) ? lowTrustChurnBps(market.companyTrustBps[p.companyId] ?? 5000) : 0;
          const supportBps = publicProductEffect(state, p.companyId, p.id, 'support-coverage', ctx.week)?.reliefBps ?? 0;
          let availableTrialWork = u.trialExecutedWork, gainedTotal = 0, lostTotal = 0, expiredTotal = 0;
          const gainedBySegment: Partial<Record<MarketSegmentId, number>> = {};
          const remainingTrials: TrialBatch[] = [];
          for (const savedTrial of [...market.trials].sort((a, b) => a.activeWeek - b.activeWeek || a.id.localeCompare(b.id))) {
            if (savedTrial.productId !== p.id || savedTrial.activeWeek > ctx.week) { remainingTrials.push(savedTrial); continue; }
            const t = structuredClone(d.trials.find(trial => trial.id === savedTrial.id) ?? savedTrial);
            const segment = SEGMENT_BY_ID[t.segmentId ?? 'regular'], perAccount = t.workPerAccount ?? content.firstSale.trialWork;
            const work = t.expiresWeek >= ctx.week ? Math.min(availableTrialWork, t.requiredWork - t.workCompleted) : 0;
            availableTrialWork -= work; const total = checkedAdd(t.workCompleted, work);
            const finished = Math.min(t.count, Math.floor(total / perAccount));
            const c = carry(market, p.companyId, segment.id), rate = conversionRate(state, market, p, segment, content, weakestServiceBps(u));
            // Recent customers already know the product. They still need a served trial.
            const adjusted = t.winBack ? Math.min(10000, Math.floor(rate * 1.5)) : rate;
            const numerator = finished * adjusted + c.conversion, gained = Math.floor(numerator / 10000); c.conversion = numerator % 10000;
            gainedBySegment[segment.id] = (gainedBySegment[segment.id] ?? 0) + gained; gainedTotal += gained;
            returned(segment.id, finished - gained); t.count -= finished; t.requiredWork = t.count * perAccount; t.workCompleted = total - finished * perAccount;
            if (t.count > 0 && t.expiresWeek > ctx.week) remainingTrials.push(t);
            else if (t.count > 0) { returned(segment.id, t.count); expiredTotal += t.count; }
          }
          market.trials = remainingTrials;
          const retained: CustomerCohort[] = market.cohorts.filter(c => c.productId !== p.id || c.activeWeek > ctx.week);
          const scopedBehavior = !u.canary && hasSensitiveCharacterBehavior(d.model);
          for (const segment of segmentForProduct(p.kind)) {
            const cohorts = market.cohorts.filter(c => c.productId === p.id && c.activeWeek <= ctx.week && (c.segmentId ?? 'regular') === segment.id);
            const c = carry(market, p.companyId, segment.id);
            const sessionRow = u.consumerSessions || u.canary || u.workload || u.plans ? u.segments?.find(row => row.segmentId === segment.id) : undefined;
            const tolerance = workloadErrorToleranceBps(segment, p.workload);
            const segmentError = sessionRow?.errorBps ?? executionErrorBps(d.model, segment, d.features, d.documentBonusBps);
            const excess = clamp(segmentError - tolerance);
            const pressure = commercialPressure(d.contract.weeklyPriceCents, segment, d);
            const overprice = clamp(mulDiv(d.contract.weeklyPriceCents, 10000, segment.referencePriceCents) - 10000);
            const behavior = scopedBehavior ? productBehaviorMeter(d.model, u.errorBps, u.evidence, u.guardrail, sensitiveCharacterTraffic(segment) ? 10000 : 0) : u.behavior;
            const confidentExcess = Math.max(0, (behavior?.confidentErrorBps ?? Math.min(u.errorBps, BASE_BEHAVIOR.confidentErrorBps)) - Math.floor(tolerance / 2));
            const refusalExcess = Math.max(0, (behavior?.falseRefusalBps ?? BASE_BEHAVIOR.falseRefusalBps) - 500);
            // Fictional retention rule: confident errors and needless refusals create distinct friction.
            const behaviorFriction = mulDiv(400, confidentExcess, 10000) + mulDiv(200, refusalExcess, 10000)
              + mulDiv(EVIDENCE_LINKS.maximumWithheldChurnBps, evidenceWithheldBps(u.evidence), 10000);
            const unmet = 10000 - paidServiceBps(u), lowAllowance = 10000 - Math.min(10000, mulDiv(d.contract.allowance, 10000, segment.exchanges));
            const threatChurn = state.slices.world?.unlockedWeek == null ? 0 : mulDiv(state.slices.world.pressureBps, 150, 10_000);
            let lost = 0;
            if (segment.market === 'business') {
              for (const cohort of cohorts) {
                const breachWeeks = u.fulfillmentBps < 9000 ? (cohort.breachWeeks ?? 0) + 1 : 0;
                const renewal = cohort.renewalWeek ?? (cohort.activeWeek + 12);
                let count = cohort.count;
                if (breachWeeks >= 2 || renewal <= ctx.week) {
                  const good = effectiveStudioSkill(d.model, 'documents') >= 5500 && d.model.reliabilityBps >= 9000 && d.contract.weeklyPriceCents <= mulDiv(segment.referencePriceCents, 12500, 10000) && (!u.workload || u.workload.fitBps >= 9500);
                  let competitivePressure = 0;
                  if (breachWeeks < 2) {
                    const own = shortlistWeight(state, market, p, segment, content);
                    const bestAlternative = offers.filter(other => other.companyId !== p.companyId && offerEligible(state, other, segment, content))
                      .reduce((best, other) => Math.max(best, shortlistWeight(state, market, other, segment, content)), own);
                    competitivePressure = Math.min(1000, Math.floor((bestAlternative - own) / 2));
                  }
                  const continuity = u.workload?.id === 'continuity' && u.workload.fitBps === 10000 ? 500 : 0;
                  const baseRenewal = breachWeeks >= 2 ? 0 : clamp((good ? 9000 : 6000) + continuity - Math.min(3000, mulDiv(unmet + excess, 3000, 10000) + behaviorFriction) - competitivePressure - lowTrust - threatChurn);
                  const renewalRate = mulDiv(baseRenewal, 10000 - pressure, 10000);
                  const numerator = count * (10000 - renewalRate) + c.churn, churn = Math.min(count, Math.floor(numerator / 10000)); c.churn = numerator % 10000; count -= churn; lost += churn;
                }
                if (count > 0) retained.push({ ...cohort, count, breachWeeks, renewalWeek: renewal <= ctx.week ? ctx.week + 12 : renewal });
              }
            } else {
              const baseChurn = d.features.memory && segment.market === 'consumer' && segment.id !== 'casual' ? mulDiv(segment.churnBps, 7500, 10000) : segment.churnBps;
              const supportRelief = mulDiv(baseChurn, supportBps, 10000);
              // Churn belongs to the plan actually served. Invitations apply only
              // to survivors and take effect on the next bill.
              const plans = new Map<string, { subscribers: number; weeks: number; terms?: CustomerCohort['starter'] }>();
              const collect = (count: number, age: number, terms?: CustomerCohort['starter']) => {
                if (!count) return;
                const key = planKey(terms), group = plans.get(key);
                if (group) { group.subscribers += count; group.weeks += count * age; }
                else plans.set(key, { subscribers: count, weeks: age * count, terms });
              };
              const starter = newStarterTerms(p, segment.id);
              const invite = planInvitation(p, ctx.week, weakestServiceBps(u));
              const pro = { weeklyPriceCents: d.contract.weeklyPriceCents, allowance: Math.min(segment.exchanges, d.contract.allowance) };
              const value = p.kind === 'basic-chat' ? consumerValue(p, d.model, segment) : segment.referencePriceCents;
              // A clearly stronger open alternative puts up to one point of weekly
              // pressure on retention. Closed offers still have a service value.
              const rivals = cohorts.length ? offers.filter(other => other.companyId !== p.companyId && signupsOpen(state, other)
                && offerEligible(state, other, segment, content)) : [];
              const score = rivals.length ? shortlistWeight(state, market, p, segment, content) : 0;
              const alternative = rivals.reduce((best, other) => Math.max(best, shortlistWeight(state, market, other, segment, content)), 0);
              const switching = clamp(Math.floor((alternative - score * 1.15) / 20), 0, 100);
              for (const cohort of cohorts) {
                const terms = cohort.starter, actual = terms ? effectiveTerms(terms) : pro;
                const planUnmet = u.plans ? 10000 - (terms ? u.plans.starter : u.plans.pro).fulfillmentBps : unmet;
                const dissatisfaction = terms && u.plans ? Math.max(0, u.plans.starter.fulfillmentBps - u.plans.satisfactionBps) : 0;
                const priceChurn = p.kind === 'basic-chat' ? consumerPriceChurn(actual.weeklyPriceCents,
                  premiumBudget(actual.weeklyPriceCents, segment.referencePriceCents, value)) : mulDiv(200, overprice, 10000) + mulDiv(pressure, pressure, 10000);
                const planAllowancePressure = terms ? 10000 - mulDiv(actual.allowance, 10000, segment.exchanges) : lowAllowance;
                const ordinary = baseChurn - sessionChurnRelief(u, segment, baseChurn) - workloadChurnReliefBps(baseChurn, u.workload) - supportRelief;
                // Split plans can serve different models in the same segment.
                const plan = u.plans && u.plans.starter.modelId !== u.plans.pro.modelId ? (terms ? u.plans.starter : u.plans.pro) : undefined;
                const error = plan ? workloadErrorBps(executionErrorBps(state.slices.models.versions[plan.modelId], segment, d.features), u.workload) : segmentError;
                const relief = p.kind === 'basic-chat' ? accuracyReliefBps(error, 10000 - planUnmet) : 0;
                // Merging cohorts preserves the average time served on both sides of a plan change.
                const age = Math.min(5200, (cohort.tenure ?? 0) + 100);
                const loyalty = Math.min(1800, Math.floor((cohort.tenure ?? 0) / 2));
                const turnover = ordinary - mulDiv(Math.max(0, ordinary), relief + loyalty, 10000)
                  + mulDiv(switching, 10000 - 4 * loyalty, 10000);
                const service = mulDiv(600, planUnmet, 10000) + mulDiv(1600, dissatisfaction, 10000);
                const quality = mulDiv(400, excess, 10000) + behaviorFriction;
                const limits = mulDiv(600, planAllowancePressure, 10000);
                const churnBps = clamp(turnover + service + quality + priceChurn + limits + lowTrust + threatChurn,
                  0, p.kind === 'basic-chat' || pressure ? 10000 : 2500);
                if (weights && churnBps) {
                  weights.turnover += cohort.count * Math.max(0, turnover + threatChurn);
                  weights.price += cohort.count * priceChurn;
                  weights.service += cohort.count * service;
                  weights.quality += cohort.count * quality;
                  weights.limits += cohort.count * limits;
                  weights.trust += cohort.count * lowTrust;
                }
                const numerator = cohort.count * churnBps + c.churn, planLost = Math.min(cohort.count, Math.floor(numerator / 10000));
                c.churn = numerator % 10000;
                // Budget-sensitive Pro users can stay on a cheaper Starter plan.
                const rescue = starter && !terms && !invite && priceChurn > 0 && effectiveTerms(starter).weeklyPriceCents <= value
                  ? Math.min(planLost, mulDiv(planLost, priceChurn, Math.max(1, 2 * churnBps), 'nearest')) : 0;
                if (rescue) {
                  collect(rescue, age, starter); downgraded += rescue; activity(p.id).saved += rescue;
                  nextSwitches += signedValue(starter, pro.weeklyPriceCents, rescue) - pro.weeklyPriceCents * rescue;
                }
                lost += planLost - rescue;
                if (p.kind === 'basic-chat') nextCancellations += signedValue(terms, pro.weeklyPriceCents, planLost - rescue);
                const count = cohort.count - planLost;
                const toPro = invite === 'pro' && terms && actual.allowance < segment.exchanges && pro.weeklyPriceCents <= value * 2;
                const toStarter = invite === 'starter' && !terms && starter;
                const rate = toPro ? switchRate(actual, pro, true, (u.plans?.starter.fulfillmentBps ?? 0) >= 9500)
                  : toStarter ? switchRate(pro, effectiveTerms(toStarter), false, false) : 0;
                const moving = mulDiv(count, rate, 10000, 'nearest');
                if (moving) {
                  const target = toPro ? undefined : starter;
                  collect(moving, age, target);
                  if (toPro) upgraded += moving; else downgraded += moving;
                  nextSwitches += signedValue(target, pro.weeklyPriceCents, moving) - signedValue(terms, pro.weeklyPriceCents, moving);
                }
                collect(count - moving, age, terms);
              }
              for (const [key, { subscribers, terms, weeks }] of plans) {
                const history = settledSessionHistory(sessionRow, subscribers, u, !!terms);
                retained.push({ id: 'renewals:' + p.id + ':' + segment.id + key, companyId: p.companyId, productId: p.id, contractId: p.contractId, segmentId: segment.id,
                  count: subscribers, tenure: Math.floor(weeks / subscribers), activeWeek: ctx.week, ...(terms ? { starter: terms } : {}), ...(history ? { sessionHistory: history } : {}) });
              }
            }
            const departed = lost + (review?.exits[segment.id] ?? 0);
            if (departed && segment.market !== 'business') activity(p.id).departures[segment.id] = departed;
            returned(segment.id, lost); lostTotal += lost;
            const gained = gainedBySegment[segment.id] ?? 0;
            const starter = newStarterTerms(p, segment.id);
            if (gained > 0) retained.push({ ...(starter ? { starter } : {}), id: 'cohort:' + p.id + ':' + segment.id + ':' + ctx.week, companyId: p.companyId, productId: p.id, contractId: p.contractId, segmentId: segment.id, count: gained, activeWeek: ctx.week + 1, ...(segment.market === 'business' ? { renewalWeek: ctx.week + 13, breachWeeks: 0 } : {}) });
          }
          if (p.companyId === state.playerCompanyId) {
            const priceDowngrades = review?.downgrades ?? 0;
            const row: OfferMovement = { week: ctx.week, gained: gainedTotal, lost: lostTotal + priceExits, upgraded, downgraded: downgraded + priceDowngrades,
              priceExits, priceDowngrades, expired: expiredTotal, net: u.billedCents, credits: u.creditsCents, extras: u.plans?.overageCents ?? 0,
              nextCancellations, nextSwitches, ...(weights && lostTotal ? { reasons: cancellationShares(weights, lostTotal) } : {}) };
            if (p.kind === 'basic-chat' && prior?.week === ctx.week - 1) {
              const previous = prior.net;
              const newAccounts = review?.newAccounts ?? market.cohorts.filter(c => c.productId === p.id && c.activeWeek === ctx.week && c.id.startsWith('cohort:'))
                .reduce((n, c) => n + signedValue(c.starter, review?.previous ?? d.contract.weeklyPriceCents, c.count), 0);
              const cancellations = 0 - prior.nextCancellations - priceExits * (review?.previous ?? 0);
              const switches = prior.nextSwitches + priceDowngrades * ((p.starter?.weeklyPriceCents ?? 0) - (review?.previous ?? 0));
              const extras = row.extras - prior.extras, credits = prior.credits - row.credits;
              const price = row.net - previous - newAccounts - cancellations - switches - extras - credits;
              row.bridge = { previous, newAccounts, cancellations, switches, price, extras, credits };
            }
            movements[p.id] = row;
          }
          lostTotal += priceExits;
          market.cohorts = retained;
          if (d.accounts > 0) {
            const observation = trustObservations[p.companyId] ??= { good: true, calibrated: true };
            const promisedErrorTolerance = u.workload?.id === 'verified' ? 2000 : 1800;
            observation.good &&= weakestServiceBps(u) >= 9800 && u.errorBps <= promisedErrorTolerance && (!u.workload || u.workload.fitBps >= 9500) && evidenceGoodForTrust(u.evidence);
            observation.calibrated &&= (u.canary ? u.behavior?.confidentErrorBps ?? BASE_BEHAVIOR.confidentErrorBps
              : d.model.behavior?.confidentErrorBps ?? BASE_BEHAVIOR.confidentErrorBps) < BASE_BEHAVIOR.confidentErrorBps;
          }
          if (p.companyId === state.playerCompanyId) { market.lastGained += gainedTotal; market.lastLost += lostTotal; }
          if (gainedTotal || lostTotal || expiredTotal) messages.push({ category: 'market', companyId: p.companyId, message: `${p.name}: ${gainedTotal} subscriptions start next week; ${lostTotal} accounts left; ${expiredTotal} unfinished trials expired.` });
        }
        // A newly earned research title gives its one-time trust gain this week.
        const certified: Record<string, number> = {};
        for (const companyId of Object.keys(state.slices.company.companies)) { const gain = certificationTrustGainBps(state, companyId, ctx.week); if (gain) certified[companyId] = gain; }
        const affected = new Set([...Object.keys(trustObservations), ...incidents.filter(incident => incident.trustCharge?.week === ctx.week || incident.resolvedWeek === ctx.week)
          .map(incident => incident.companyId), ...Object.keys(certified)]);
        for (const companyId of affected) {
          const observation = trustObservations[companyId];
          const incidentChange = weeklyIncidentTrust(incidents.filter(incident => incident.companyId === companyId), ctx.week);
          const change = { ...incidentChange, recoveryBps: incidentChange.recoveryBps + (certified[companyId] ?? 0) };
          const pacing = !observation ? 0 : !observation.good ? -TRUST_PACING.poorWeekLossBps
            : observation.calibrated ? TRUST_PACING.calibratedGoodWeekBps : TRUST_PACING.goodWeekBps;
          market.companyTrustBps[companyId] = nextPublicTrustBps(market.companyTrustBps[companyId] ?? 5000, pacing, change);
        }
        const transient = (): GameState => ({ ...state, slices: { ...state.slices, markets: market } });
        const outside = (segment: SegmentDefinition) => segmentOutsideCount(state, market, segment, ctx.week);
        const reach: Record<string, number> = {}, sharedReach = new Set<string>();
        for (const p of offers) {
          if (!signupsOpen(state, p) || !productRuntimeActive(state, p)) continue;
          const granted = ctx.resources.staffGrants.find(g => g.requestId === 'acquire-company:' + p.companyId)?.grants.find(g => g.role === 'commercial')?.staffWeeks ?? 0;
          const c = carry(market, p.companyId, 'reach:' + p.kind);
          const numerator = offerReachTerms(state, offers, p, granted).numerator + c.reach;
          // Even without a manual cap, professional offers have finite weekly reach.
          // Give smaller audiences a share before casual shoppers fill the queue.
          if ((p.trialLimit && p.trialLimit < Math.floor(numerator / RESOURCE_SCALE))
            || (p.kind === 'basic-chat' && offerEligible(state, p, SEGMENT_BY_ID.professional, content))) sharedReach.add(p.id);
          reach[p.id] = Math.min(p.trialLimit ?? Infinity, Math.floor(numerator / RESOURCE_SCALE)); c.reach = numerator % RESOURCE_SCALE;
        }
        // Reach belongs to the whole offer. Reserve each segment's share
        // before admitting anyone, then let later segments take unused places.
        const quotas = new Map<string, Map<string, number>>();
        const remaining = (p: ProductOffer, segment: SegmentDefinition) => quotas.get(p.id)?.get(segment.id) ?? reach[p.id] ?? 0;
        const available = new Map<string, number>();
        const slots = (p: ProductOffer, segment: SegmentDefinition) => {
          const limit = Math.min(reach[p.id] ?? 0, remaining(p, segment));
          if (limit <= 0) return 0;
          const key = p.id + '/' + segment.id;
          const prior = available.get(key);
          if (prior !== undefined) return prior;
          const slots = offerTrialSlots(transient(), content, forecastCompute, ctx, p, segment, limit);
          available.set(key, slots);
          return slots;
        };
        const admit = (p: ProductOffer, segment: SegmentDefinition, requested: number, winBack = false) => {
          const count = Math.min(requested, outside(segment), slots(p, segment)); if (count <= 0) return 0;
          const d = productDemand(transient(), p, content, ctx.week + 1), perAccount = segment.trialExchanges * d.meter.work;
          const id = 'trial-' + market.nextTrialId; market.nextTrialId = checkedAdd(market.nextTrialId, 1);
          market.trials.push({ id, ...(winBack ? { winBack: true as const } : {}), companyId: p.companyId, productId: p.id, segmentId: segment.id, count, createdWeek: ctx.week, activeWeek: ctx.week + 1, expiresWeek: ctx.week + 2, workCompleted: 0, requiredWork: count * perAccount, workPerAccount: perAccount });
          available.clear();
          const quota = quotas.get(p.id);
          if (quota) quota.set(segment.id, remaining(p, segment) - count);
          reach[p.id] -= count; if (p.companyId === state.playerCompanyId) market.lastTrialCount += count; return count;
        };
        // Preserve the authored 40-person opening waitlist, within the regular population.
        const opening = offers.find(p => p.companyId === state.playerCompanyId && p.kind === 'basic-chat' && signupsOpen(state, p) && offerEligible(state, p, SEGMENT_BY_ID.regular, content) && conversionRate(state, market, p, SEGMENT_BY_ID.regular, content) > 0);
        if (opening && market.waitlistRemaining > 0) market.waitlistRemaining -= admit(opening, SEGMENT_BY_ID.regular, market.waitlistRemaining);
        const capped = offers.filter(p => sharedReach.has(p.id) && reach[p.id] > 0);
        for (const p of capped) {
          const weights = segmentForProduct(p.kind).map(segment => {
            const list = segmentShortlist(state, market, offers, segment, content);
            const share = list.find(x => x.p.id === p.id)?.weight ?? 0;
            const rate = mulDiv(segment.shoppingBps, marketOpportunityDemandMultiplierBps(state, segment.id, ctx.week), 10000);
            const shoppers = Math.floor((outside(segment) * rate + (market.shopperCarry[segment.id] ?? 0)) / 10000);
            const total = list.reduce((sum, x) => sum + x.weight, 0);
            return { segment, weight: share && shoppers ? Math.max(1, mulDiv(shoppers, share * 100, total)) : 0 };
          });
          const total = weights.reduce((sum, x) => sum + x.weight, 0);
          if (!total) continue;
          // Systematic proportional rounding with a rotating offset prevents
          // the same customer group winning every one-place week.
          let cursor = (ctx.week * 6181 % 10000) * total / 10000;
          const quota = new Map<string, number>();
          for (const { segment, weight } of weights) {
            const start = Math.floor(cursor / total);
            cursor += reach[p.id] * weight;
            quota.set(segment.id, Math.floor(cursor / total) - start);
          }
          quotas.set(p.id, quota);
        }
        // Admit targeted returns before ordinary shopping can use up reach.
        // Carry rounding across segments so two odd groups grant just one extra trial.
        const invitations = new Map<string, Map<string, number>>();
        for (const from of offers) {
          if (from.winBackWeek !== ctx.week || !signupsOpen(state, from)) continue;
          const departures = state.slices.markets.audience?.[from.id]?.departures;
          if (!departures) continue;
          let contacted = 0;
          const results = new Map<string, number>();
          for (const segment of MARKET_SEGMENTS) {
            const left = departures[segment.id];
            if (!left || !offerEligible(state, from, segment, content) || !shortlistWeight(state, market, from, segment, content)) continue;
            const quota = Math.ceil((contacted + left) / 2) - Math.ceil(contacted / 2);
            contacted += left;
            const back = admit(from, segment, quota, true);
            if (back) {
              activity(from.id).returned += back;
              results.set(segment.id, back);
            }
          }
          invitations.set(from.id, results);
        }
        for (const segment of MARKET_SEGMENTS) {
          // Last week's exits have just rejoined the finite outside population.
          const returning = offers.filter(p => state.slices.markets.audience?.[p.id]?.departures[segment.id]);
          if (returning.length) {
            const list = segmentShortlist(state, market, offers, segment, content);
            for (const from of returning) {
              const left = state.slices.markets.audience![from.id].departures[segment.id]!;
              const own = list.find(x => x.p.id === from.id)?.weight ?? 0;
              const back = invitations.get(from.id)?.get(segment.id) ?? 0;
              const best = list.filter(x => x.p.companyId !== from.companyId && x.weight * 100 > own * 115)
                .sort((a,b) => b.weight - a.weight)[0];
              if (!best || left <= back) continue;
              const n = admit(best.p, segment, Math.floor((left - back + (ctx.week % 3)) / 3));
              if (n) { activity(best.p.id).won += n; activity(from.id).switched += n; }
            }
          }
          const shoppingBps = mulDiv(segment.shoppingBps, marketOpportunityDemandMultiplierBps(state, segment.id, ctx.week), 10000);
          const available = outside(segment), numerator = available * shoppingBps + (market.shopperCarry[segment.id] ?? 0);
          let shoppers = Math.floor(numerator / 10000); market.shopperCarry[segment.id] = numerator % 10000;
          const eligible = segmentShortlist(state, market, offers, segment, content);
          // Reallocate leftover shares only among offers with remaining reach and capacity.
          for (let round = 0; shoppers > 0 && round < eligible.length + 1; round++) {
            const candidates = eligible.filter(x => slots(x.p, segment) > 0); if (!candidates.length) break;
            const sum = candidates.reduce((n, x) => n + x.weight, 0), before = shoppers; let admitted = 0;
            for (const x of candidates) admitted += admit(x.p, segment, Math.min(shoppers - admitted, Math.max(1, Math.floor(before * x.weight / sum))));
            if (!admitted) break; shoppers -= admitted;
          }
          for (const quota of quotas.values()) {
            const unused = quota.get(segment.id) ?? 0;
            quota.delete(segment.id);
            const next = [...quota].find(([, n]) => n > 0);
            if (unused && next) quota.set(next[0], next[1] + unused);
          }
        }
        if (Object.keys(audience).length) market.audience = audience;
        else delete market.audience;
        if (Object.keys(movements).length) market.movements = movements;
        else delete market.movements;
        market.payingConsumers = market.cohorts.filter(c => c.companyId === state.playerCompanyId && SEGMENT_BY_ID[c.segmentId ?? 'regular'].market === 'consumer').reduce((n, c) => n + c.count, 0);
        market.trustBps = market.companyTrustBps[state.playerCompanyId] ?? 5000;
        const regularCarry = carry(market, state.playerCompanyId, 'regular'); market.conversionCarry = regularCarry.conversion; market.churnCarry = regularCarry.churn;
        market.lastExplanation = `${market.lastTrialCount} new trials; ${market.lastGained} paid accounts start next week; ${market.lastLost} left. Offers compete on model fit, price, service and trust; reach, serving capacity and memory limit growth.`;
        const playerIncidents = weeklyIncidentTrust(incidents.filter(incident => incident.companyId === state.playerCompanyId), ctx.week);
        if (playerIncidents.lossBps) market.lastExplanation += ` ${playerIncidents.count} ${playerIncidents.count === 1 ? 'incident cost' : 'incidents cost'} ${playerIncidents.lossBps / 100} trust points.`;
        if (playerIncidents.recoveryBps) market.lastExplanation += ` Incident responses restored ${playerIncidents.recoveryBps / 100} trust points.`;
        settleReviews(state, market);
        return { updates: { markets: market }, messages };
      },
      plan(state, ctx) { return planRivals(state, ctx); },
    },
  };
}

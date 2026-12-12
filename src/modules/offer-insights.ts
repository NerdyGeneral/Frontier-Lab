import { rememberFor } from '../core/canonical';
import { signupHold, signupsOpen } from './customer-retention';
import { weakestServiceBps } from './tier-rules';
import { CONTENT } from '../content/catalog';
import { conversationAdmissionBps, SEGMENT_BY_ID } from '../content/wave2-market';
import type { CommandPayload, GameCommand, GameContent, GameState, MarketsSlice, ModuleContext, ProductKind, ProductOffer, Rejection, SegmentDefinition } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { mulDiv } from '../core/math';
import { createComputeModule } from './compute';
import { getInfrastructureOperatingStaff, getInstalledOwnedCU, getResourceCoverage, infrastructureOperationsId } from './compute-pools';
import { customerFeatureBonus, marketErrorBps, conversionFactors, offerEligible, offerReachTerms, offerTrialSlots, segmentOutsideCount, segmentShortlist } from './markets';
import { marketOpportunityDemandMultiplierBps } from './market-opportunities';
import { archivedModelReason } from './model-library';
import { compareModels, getModelReleaseGates, getModelScoreValues, type ComparisonRow, type ScorecardGate } from './model-scorecard';
import { productRuntimeActive } from './product-runtime-availability';
import { createProductsModule, productDemand, segmentForProduct } from './products';
import { createProductWorkloadReceipt, workloadErrorToleranceBps } from './product-workloads';
import { effectiveStudioSkill } from './studio-quirks';
import { getAvailableRoleCapacity, getWorkforce } from './workforce';

const BPS = 10000;

function offerOf(state: Readonly<GameState>, offerId: string): ProductOffer | undefined {
  const offer = Object.hasOwn(state.slices.products.offers, offerId) ? state.slices.products.offers[offerId] : undefined;
  return offer && offer.retiredWeek === undefined && state.slices.products.deployments[offer.deploymentId] ? offer : undefined;
}
const liveOffers = (state: Readonly<GameState>) => Object.values(state.slices.products.offers).filter(offer => offer.retiredWeek === undefined).sort((a, b) => a.id.localeCompare(b.id));

function segmentRequirementGaps(state: Readonly<GameState>, offer: ProductOffer, segment: SegmentDefinition, content: GameContent): string[] {
  const demand = productDemand(state, offer, content, state.week), gaps: string[] = [];
  const model = demand.model, bonus = customerFeatureBonus(demand, segment);
  if (effectiveStudioSkill(model, 'conversation') + bonus < conversationAdmissionBps(segment)) gaps.push(`conversation ${conversationAdmissionBps(segment) / 100}`);
  if (effectiveStudioSkill(model, 'documents') + bonus < segment.minDocumentsBps) gaps.push(`documents ${segment.minDocumentsBps / 100}`);
  if (effectiveStudioSkill(model, 'coding') + bonus < segment.minCodingBps) gaps.push(`coding ${segment.minCodingBps / 100}`);
  if (model.reliabilityBps < segment.minReliabilityBps) gaps.push(`reliability ${segment.minReliabilityBps / 100}`);
  if (segment.market === 'consumer') {
    const tolerance = workloadErrorToleranceBps(segment, offer.workload), error = marketErrorBps(demand, segment);
    if (error > tolerance) gaps.push(`an error rate of ${tolerance / 100}% or less (currently ${error / 100}%)`);
  }
  return gaps;
}

// ---------------------------------------------------------------------------------------------
// Demand breakdown

export interface SegmentDemand {
  segmentId: string; name: string; eligible: boolean;
  /** Requirements the served model misses, or service and research conditions, when not eligible. */
  ineligibleReason: string | null;
  /** The conversion factors in the order the market applies them; they multiply out to `conversionBps`. */
  competitor?: { name:string; score:number; yours:number; advantage:string };
  factors: { id: string; label: string; bps: number }[];
  /** Trial-to-paid conversion the market uses for this offer and segment after price resistance and the conversion ceiling. */
  conversionBps: number;
  /** Shoppers looking this week, from people outside every offer. */
  shoppers: number;
  /** This offer's weight among all qualifying offers, after its company's offers split one share. */
  shareBps: number;
  /** Share of the segment's shopper weight held by other companies' offers. */
  rivalPressureBps: number;
  /** The fraction of this offer's own weight it keeps after sharing with the company's other offers here. */
  ownSplitBps: number;
  /** New trials this offer's share would ask for, before reach and capacity. */
  expectedTrials: number;
  lastWeek: { trials: number; converted: number };
}

/** The factors behind an offer's demand in each segment it serves, read from the market's own functions. */
export function getOfferDemandBreakdown(state: Readonly<GameState>, offerId: string, content:GameContent=CONTENT) {
  const calculate=()=>measureInterest(state,offerId,content);
  return content===CONTENT ? rememberFor(state,'interest:'+offerId,calculate) : calculate();
}
function measureInterest(state: Readonly<GameState>, offerId: string, content: GameContent = CONTENT): { offerId: string; segments: SegmentDemand[] } | null {
  const offer = offerOf(state, offerId);
  if (!offer) return null;
  const market = state.slices.markets as MarketsSlice, offers = liveOffers(state), usage = state.slices.products.lastUsage[offer.id];
  const segments = segmentForProduct(offer.kind).map(segment => {
    const eligible = signupsOpen(state, offer) && offerEligible(state, offer, segment, content);
    const { factors, rateBps } = conversionFactors(state, market, offer, segment, content, usage ? weakestServiceBps(usage) : BPS);
    const shopping = mulDiv(segment.shoppingBps, marketOpportunityDemandMultiplierBps(state, segment.id, state.week + 1), BPS);
    const shoppers = Math.floor((segmentOutsideCount(state, market, segment, state.week) * shopping + (market.shopperCarry[segment.id] ?? 0)) / BPS);
    const shortlist = segmentShortlist(state, market, offers, segment, content);
    const total = shortlist.reduce((sum, item) => sum + item.weight, 0), own = shortlist.find(item => item.p.id === offer.id);
    const rivals = shortlist.filter(item => item.p.companyId !== offer.companyId).reduce((sum, item) => sum + item.weight, 0);
    const leader = shortlist.find(row=>row.p.companyId!==offer.companyId);
    const other=leader && productDemand(state,leader.p,content,state.week);
    const rivalUsage=leader && state.slices.products.lastUsage[leader.p.id];
    const theirFactors=leader ? conversionFactors(state,market,leader.p,segment,content,rivalUsage?weakestServiceBps(rivalUsage):10000).factors : [];
    const strongest=theirFactors.map(f=>({label:f.label,diff:f.bps-(factors.find(x=>x.id===f.id)?.bps??10000)}))
      .filter(f=>f.diff>0).sort((a,b)=>b.diff-a.diff)[0];
    const competitor=leader && other ? {name:state.slices.company.companies[leader.p.companyId].name,
      score:leader.weight,yours:own?.weight??0,advantage:strongest ? strongest.label+' (+'+(strongest.diff/100).toFixed(1)+' points)' :
        own && own.weight<own.ownWeight ? 'Your offers split the same audience' : 'Price, model fit and observed service'} : undefined;
    const gaps = eligible ? [] : segmentRequirementGaps(state, offer, segment, content);
    return { ...(competitor?{competitor}:{}), segmentId: segment.id, name: segment.name, eligible,
      ineligibleReason: eligible ? null : offer.transition ? 'Signups closed during retirement notice.' : signupHold(state, offer) ? 'Signups held until paid service recovers to 98%.' : offer.trialLimit === 0 ? 'New signups are closed.' : gaps.length ? `The model needs ${gaps.join(', ')}.` : !productRuntimeActive(state, offer) ? 'The offer is not serving.' : 'Service, research or staffing conditions for this segment are not met.',
      factors, conversionBps: rateBps, shoppers,
      shareBps: own && total ? mulDiv(own.weight, BPS, total) : 0, rivalPressureBps: total ? mulDiv(rivals, BPS, total) : 0,
      ownSplitBps: own && own.ownWeight ? Math.min(BPS, mulDiv(own.weight, BPS, own.ownWeight)) : 0,
      expectedTrials: own && total && shoppers ? Math.max(1, Math.floor(shoppers * own.weight / total)) : 0,
      lastWeek: { trials: market.trials.filter(trial => trial.productId === offer.id && trial.createdWeek === state.week && (trial.segmentId ?? 'regular') === segment.id).reduce((n, trial) => n + trial.count, 0),
        converted: market.cohorts.filter(cohort => cohort.id === `cohort:${offer.id}:${segment.id}:${state.week}`).reduce((n, cohort) => n + cohort.count, 0) } };
  });
  return { offerId, segments };
}

// ---------------------------------------------------------------------------------------------
// Growth limit

export type GrowthLimitId = 'reach' | 'capacity' | 'price-value' | 'model-gate' | 'market-size' | 'signup-limit';
export interface GrowthLimit {
  id: GrowthLimitId; label: string;
  /** New trials a week this limit allows (null when it does not apply). */
  trialsPerWeek: number | null;
  detail: string;
  /** The cheapest single action that lifts this limit, and by how much. */
  fix: { action: string; liftsTrialsPerWeek: number | null; restoresCU?: number; upfrontCents?: number; weeklyCents?: number } | null;
}
export interface OfferGrowthLimit {
  offerId: string;
  lastWeek: { trials: number; binding: GrowthLimitId | null };
  nextWeek: { binding: GrowthLimitId | null };
  limits: GrowthLimit[];
  operations: { requiredStaff: number; availableStaff: number; coverageBps: number; ownedCU: number; usableOwnedCU: number } | null;
}

function marketCtx(state: Readonly<GameState>, content: GameContent): ModuleContext {
  // The capacity check uses each company's full Operations team, as the pools do when no grant is given.
  const staffGrants = Object.keys(state.slices.company.companies).map(companyId => ({ requestId: infrastructureOperationsId(companyId),
    grants: [{ role: 'infrastructure' as const, staffWeeks: getWorkforce(state, companyId).capacity.infrastructure }] }));
  return { week: state.week, phase: 'market', content, facts: [], resources: { requests: [], computeGrants: [], staffGrants }, random: { draw: () => 0 } };
}

/** Estimate the binding constraint at the current load. Actual admissions are simulated by forecastPaths. */
export function getOfferGrowthLimit(state: Readonly<GameState>, offerId: string, content: GameContent = CONTENT) {
  const measure=()=>measureLimits(state,offerId,content);
  return content===CONTENT ? rememberFor(state,'growth:'+offerId,measure) : measure();
}
function measureLimits(state: Readonly<GameState>, offerId: string, content: GameContent = CONTENT): OfferGrowthLimit | null {
  const offer = offerOf(state, offerId);
  if (!offer) return null;
  const market = state.slices.markets, offers = liveOffers(state), demand = getOfferDemandBreakdown(state, offerId, content)!;
  const carry = market.carries[offer.companyId + ':reach:' + offer.kind]?.reach ?? 0;
  const nextReach = offerReachTerms(state, offers, offer, getAvailableRoleCapacity(state, offer.companyId, 'commercial', state.week + 1));
  const lastReach = offerReachTerms(state, offers, offer, state.slices.company.lastStaff[offer.companyId]?.granted.commercial ?? 0);
  const reachTrials = Math.floor((nextReach.numerator + carry) / U), lastReachTrials = Math.floor(lastReach.numerator / U);
  const eligible = demand.segments.filter(segment => segment.eligible);
  const requested = eligible.reduce((sum, segment) => sum + segment.expectedTrials, 0);
  const outside = segmentForProduct(offer.kind).reduce((sum, segment) => sum + segmentOutsideCount(state, market, segment, state.week), 0);
  const primary = [...eligible].sort((a, b) => b.expectedTrials - a.expectedTrials || a.segmentId.localeCompare(b.segmentId))[0];
  const segment = primary ? SEGMENT_BY_ID[primary.segmentId as keyof typeof SEGMENT_BY_ID] : segmentForProduct(offer.kind)[0];
  const capacity = segment && productRuntimeActive(state, offer) ? offerTrialSlots(state, content, createComputeModule(content), marketCtx(state, content), offer, segment, Math.max(reachTrials, requested, 5000)) : 0;
  const required = getInfrastructureOperatingStaff(state, offer.companyId, content), available = getWorkforce(state, offer.companyId).capacity.infrastructure;
  const coverage = getResourceCoverage(available, required), ownedCU = getInstalledOwnedCU(state, offer.companyId, content);
  const usableOwned = mulDiv(ownedCU, coverage, U), hire = required ? mulDiv(ownedCU, getResourceCoverage(available + U, required), U) - usableOwned : 0;
  const staff = (role: string) => content.staff.find(item => item.id === role);
  const commercial = staff('commercial'), infrastructure = staff('infrastructure');
  const reachPerHire = Math.floor(mulDiv(Math.floor(U / nextReach.activeCount), nextReach.perFte, U) / U);
  const weakest = primary?.factors.filter(factor => factor.id !== 'base').sort((a, b) => a.bps - b.bps)[0];
  const limits: GrowthLimit[] = [
    { id: 'reach', label: 'Reach', trialsPerWeek: reachTrials, detail: `Commercial staff can reach up to ${reachTrials} prospective customers weekly (shared among ${nextReach.activeCount} active offers).`,
      fix: { action: 'Hire one commercial staff member', liftsTrialsPerWeek: reachPerHire, upfrontCents: commercial?.recruitmentCents, weeklyCents: commercial?.weeklyCents } },
    { id: 'capacity', label: 'Serving capacity', trialsPerWeek: capacity,
      detail: required && coverage < U ? `Spare slots are estimated for ${segment?.name.toLowerCase() ?? "typical customers"} after queued trials and paid work. Operations staff cover ${Math.round(usableOwned / U)} of ${Math.round(ownedCU / U)} owned CU.` : `Spare slots are estimated for ${segment?.name.toLowerCase() ?? "typical customers"} after queued trials and paid work. Renewals and churn can change admissions.`,
      fix: required && coverage < U ? { action: 'Hire one infrastructure staff member', liftsTrialsPerWeek: null, restoresCU: hire, upfrontCents: infrastructure?.recruitmentCents, weeklyCents: infrastructure?.weeklyCents }
        : { action: 'Compare reallocation and rent to check actual admissions', liftsTrialsPerWeek: null } },
    { id: 'price-value', label: 'Price and value', trialsPerWeek: requested,
      detail: `Initial preference is ${requested} trials before competitors fill up. The weekly forecast includes overflow and returning customers.`,
      fix: weakest ? { action: `Improve its weakest factor: ${weakest.label.toLowerCase()} (${weakest.bps / 100}%)`, liftsTrialsPerWeek: null } : null },
    { id: 'model-gate', label: 'Model gate', trialsPerWeek: eligible.length ? null : 0,
      detail: eligible.length ? `The model qualifies for ${eligible.length} of ${demand.segments.length} segments.` : demand.segments.map(row => `${row.name}: ${row.ineligibleReason}`).join(' '),
      fix: eligible.length === demand.segments.length ? null : { action: 'Serve a model that meets the missing segment requirements', liftsTrialsPerWeek: null } },
    { id: 'market-size', label: 'Market size', trialsPerWeek: outside, detail: `${outside} people in this offer’s segments are not yet customers or in a trial.`, fix: null },
  ];
  if (offer.transition) limits.push({id:'signup-limit',label:'Retirement notice',trialsPerWeek:0,detail:'Current customers stay on their existing terms.',fix:null});
  else if (signupHold(state, offer)) limits.push({ id: 'signup-limit', label: 'Service protection', trialsPerWeek: 0,
    detail: 'New trials resume once every paid plan reaches 98% fulfillment.', fix: null });
  else if (offer.trialLimit !== undefined) limits.push({ id: 'signup-limit', label: 'Signup limit', trialsPerWeek: offer.trialLimit,
    detail: offer.trialLimit === 0 ? 'New signups are closed. Paid service and existing trials continue.' : 'You allow up to ' + offer.trialLimit + ' new trials weekly.', fix: null });
  const pick = (trials: number, reach: number, requestedTrials: number, capacityTrials: number): GrowthLimitId | null => {
    if (!signupsOpen(state, offer)) return 'signup-limit';
    if (!eligible.length) return 'model-gate';
    if (outside === 0) return 'market-size';
    const candidates: [GrowthLimitId, number][] = [['reach', reach], ['capacity', capacityTrials], ['price-value', requestedTrials]];
    if (offer.trialLimit !== undefined && offer.trialLimit <= Math.min(reach, requestedTrials, capacityTrials)) return 'signup-limit';
    if (trials >= reach && reach <= requestedTrials) return 'reach';
    return candidates.sort((a, b) => a[1] - b[1])[0][0];
  };
  const lastTrials = demand.segments.reduce((sum, row) => sum + row.lastWeek.trials, 0);
  return { offerId,
    lastWeek: { trials: lastTrials, binding: lastTrials >= lastReachTrials && lastReachTrials > 0 ? 'reach' : pick(lastTrials, lastReachTrials, requested, Math.max(lastTrials, capacity)) },
    nextWeek: { binding: pick(0, reachTrials, requested, capacity) }, limits,
    operations: required ? { requiredStaff: required, availableStaff: available, coverageBps: mulDiv(coverage, BPS, U), ownedCU, usableOwnedCU: usableOwned } : null };
}

// ---------------------------------------------------------------------------------------------
// Model replacement preview

function withModel(state: Readonly<GameState>, offer: ProductOffer, modelId: string): Readonly<GameState> {
  const products = state.slices.products, deployment = products.deployments[offer.deploymentId];
  return { ...state, slices: { ...state.slices, products: { ...products, deployments: { ...products.deployments, [deployment.id]: { ...deployment, modelId } } } } };
}

export interface ReplacementPath { kind: 'swap' | 'rollout'; command: CommandPayload; permitted: boolean; reason: string | null; upfrontCostCents: number; weeklyCostDeltaCents: number; summary: string }
export interface ModelReplacementPreview {
  offerId: string; currentModelId: string; candidateModelId: string;
  /** Scorecard rows side by side: values[0] current, values[1] candidate. */
  rows: ComparisonRow[];
  demand: { segmentId: string; name: string; current: Pick<SegmentDemand, 'eligible' | 'conversionBps' | 'expectedTrials' | 'ineligibleReason'>;
    candidate: Pick<SegmentDemand, 'eligible' | 'conversionBps' | 'expectedTrials' | 'ineligibleReason'> }[];
  gates: ScorecardGate[];
  paths: ReplacementPath[];
}

function assessPath(state: Readonly<GameState>, offer: ProductOffer, kind: ReplacementPath['kind'], command: CommandPayload, content: GameContent): ReplacementPath {
  const products = createProductsModule(content), game: GameCommand = { id: 'preview-replacement', companyId: offer.companyId, issuedForWeek: state.week + 1, payload: command };
  const archived = 'candidateModelId' in command ? archivedModelReason(state, offer.companyId, command.candidateModelId) : 'modelId' in command ? archivedModelReason(state, offer.companyId, command.modelId) : undefined;
  let rejection: Rejection | undefined = archived ? { code: 'NOT_READY', message: archived } : undefined;
  try { rejection ??= products.validateCommand!(state, game, content); } catch (error) { rejection = { code: 'INVALID_COMMAND', message: error instanceof Error ? error.message : 'This change cannot be checked.' }; }
  const quote = rejection ? null : products.quoteCommand!(state, game, content);
  return { kind, command, permitted: !rejection, reason: rejection?.message ?? null, upfrontCostCents: quote?.upfrontCostCents ?? 0, weeklyCostDeltaCents: quote?.weeklyCostDeltaCents ?? 0, summary: quote?.summary ?? '' };
}

/** Current versus candidate for one offer: scorecard rows, forecast demand per segment, gates and
 * whether an instant swap or a safe rollout is allowed. Changes nothing. */
export function previewModelReplacement(state: Readonly<GameState>, offerId: string, candidateModelId: string, content: GameContent = CONTENT): ModelReplacementPreview | null {
  const offer = offerOf(state, offerId), candidate = state.slices.models.versions[candidateModelId];
  if (!offer || !candidate || candidate.companyId !== offer.companyId) return null;
  const currentModelId = state.slices.products.deployments[offer.deploymentId].modelId;
  const comparison = currentModelId === candidateModelId ? null : compareModels(state, [currentModelId, candidateModelId], content);
  const rows = comparison?.rows ?? getModelScoreValues(state, currentModelId).map(value => ({ key: value.key, group: value.group, label: value.label, unit: value.unit, better: value.better,
    values: [0, 1].map(() => ({ modelId: currentModelId, value: value.value, source: value.source, reportId: value.reportId })), best: [], vsFirst: [0, 0] }));
  const before = getOfferDemandBreakdown(state, offerId, content)!, after = getOfferDemandBreakdown(withModel(state, offer, candidateModelId), offerId, content)!;
  return { offerId, currentModelId, candidateModelId, rows,
    demand: before.segments.map((row, index) => ({ segmentId: row.segmentId, name: row.name,
      current: { eligible: row.eligible, ineligibleReason: row.ineligibleReason, conversionBps: row.conversionBps, expectedTrials: row.expectedTrials },
      candidate: { eligible: after.segments[index].eligible, ineligibleReason: after.segments[index].ineligibleReason, conversionBps: after.segments[index].conversionBps, expectedTrials: after.segments[index].expectedTrials } })),
    gates: getModelReleaseGates(state, candidateModelId, content).filter(gate => gate.productKind === offer.kind),
    paths: [assessPath(state, offer, 'swap', { kind: 'upgrade_product', productId: offer.id, modelId: candidateModelId }, content),
      assessPath(state, offer, 'rollout', { kind: 'start_release_rehearsal', productId: offer.id, candidateModelId }, content)] };
}

// ---------------------------------------------------------------------------------------------
// Offer overlap

export interface DraftOffer { productKind: ProductKind; modelId: string; priceCents: number; allowance: number; features?: ProductOffer['features']; workload?: NonNullable<ProductOffer['workload']>['id'] }
export interface OfferOverlapPreview {
  draftSegments: string[];
  overlaps: { offerId: string; offerName: string; sharedSegments: string[]; sharedBps: number }[];
  /** The company's expected new trials a week before and with the draft, before capacity limits. */
  trialsPerWeek: { before: number; after: number; netNew: number };
}

function companyExpectedTrials(state: Readonly<GameState>, companyId: string, content: GameContent): number {
  const market = state.slices.markets as MarketsSlice, offers = liveOffers(state);
  const commercial = getAvailableRoleCapacity(state, companyId, 'commercial', state.week + 1);
  return offers.filter(offer => offer.companyId === companyId && productRuntimeActive(state, offer)).reduce((sum, offer) => {
    const reach = Math.floor((offerReachTerms(state, offers, offer, commercial).numerator + (market.carries[companyId + ':reach:' + offer.kind]?.reach ?? 0)) / U);
    const wanted = segmentForProduct(offer.kind).reduce((total, segment) => {
      const shopping = mulDiv(segment.shoppingBps, marketOpportunityDemandMultiplierBps(state, segment.id, state.week + 1), BPS);
      const shoppers = Math.floor((segmentOutsideCount(state, market, segment, state.week) * shopping + (market.shopperCarry[segment.id] ?? 0)) / BPS);
      const list = segmentShortlist(state, market, offers, segment, content), all = list.reduce((n, item) => n + item.weight, 0), own = list.find(item => item.p.id === offer.id);
      return total + (own && all && shoppers ? Math.max(1, Math.floor(shoppers * own.weight / all)) : 0);
    }, 0);
    return sum + Math.min(reach, wanted, offer.trialLimit ?? Infinity);
  }, 0);
}

/** How much a proposed offer shares segments with each existing offer of the company, and the net new
 * trials a week it would add once reach and shoppers are split among the company's offers. */
export function previewOfferOverlap(state: Readonly<GameState>, companyId: string, draft: DraftOffer, content: GameContent = CONTENT): OfferOverlapPreview | null {
  const model = state.slices.models.versions[draft.modelId];
  if (!model || model.companyId !== companyId) return null;
  const id = 'draft-offer', products = state.slices.products;
  const offer: ProductOffer = { id, companyId, name: 'Draft offer', kind: draft.productKind, features: draft.features ?? { memory: false, extendedContext: false, deepReasoning: false },
    deploymentId: id + ':deployment', contractId: id + ':contract', status: 'active', createdWeek: state.week,
    ...(draft.workload ? { workload: createProductWorkloadReceipt(draft.workload, state.week) } : {}) };
  const hypothetical: Readonly<GameState> = { ...state, slices: { ...state.slices, products: { ...products,
    offers: { ...products.offers, [id]: offer },
    deployments: { ...products.deployments, [offer.deploymentId]: { id: offer.deploymentId, companyId, productId: id, modelId: draft.modelId, status: 'active', startedWeek: state.week, requiredStaff: 0, completedStaff: 0, readyWeek: state.week, lastBottleneck: '' } },
    contracts: { ...products.contracts, [offer.contractId]: { id: offer.contractId, companyId, productId: id, weeklyPriceCents: draft.priceCents, allowance: draft.allowance, creditBps: BPS, effectiveWeek: state.week } } } } };
  const eligibleFor = (s: Readonly<GameState>, item: ProductOffer) => !signupsOpen(s, item) ? [] : segmentForProduct(item.kind).filter(segment => offerEligible(s, item, segment, content)).map(segment => segment.id);
  const draftSegments = eligibleFor(hypothetical, offer);
  const overlaps = liveOffers(state).filter(item => item.companyId === companyId).map(item => {
    const segments = eligibleFor(state, item), shared = draftSegments.filter(segment => segments.includes(segment));
    return { offerId: item.id, offerName: item.name, sharedSegments: shared, sharedBps: draftSegments.length ? mulDiv(shared.length, BPS, draftSegments.length) : 0 };
  });
  const before = companyExpectedTrials(state, companyId, content), after = companyExpectedTrials(hypothetical, companyId, content);
  return { draftSegments, overlaps, trialsPerWeek: { before, after, netNew: after - before } };
}

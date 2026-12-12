import { serviceFit } from './service-fit';
import { isOpenResearchJob } from './research-jobs';
import { datasetAvailableForNewWork } from './dataset-availability';
import type { CommandPayload, DomainModule, DomainResult, GameContent, GameState, ModelVersion, ModuleContext, ProductOffer, StaffMember } from '../contracts/types';
import type { RivalCampaign, RivalCampaignKind } from '../contracts/market-dynamics';
import type { RivalState } from '../contracts/wave2-market';
import { RESOURCE_SCALE } from '../contracts/types';
import { isRetiredSlot } from '../contracts/fleet';
import { BUSINESS_BY_ID, COMMERCE_RULES } from '../content/wave3-commerce';
import { RIVAL_CAMPAIGN_RULES, RIVAL_TACTIC_RULES } from '../content/market-dynamics';
import { DEFAULT_FEATURES, SEGMENT_BY_ID } from '../content/wave2-market';
import { getWeeklyBaseCost } from '../core/selectors';
import { crisisAllows, inCashCrisis, isBankrupt } from '../core/cash-crisis';
import { RIVAL_FINANCE_RULES, RIVAL_SLOT_RESEARCH } from '../content/rival-parity';
import { nextEquityRoundQuote } from '../core/finance';
import { createFleetModule } from './fleet';
import { proposeRivalFinanceAndResponse, proposeRivalSlotStep } from './rival-fleet';
import { proposeRivalResearchEraStep, proposeStalledRivalEraResearchStaff } from './rival-research-eras';
import { proposeRivalIndustryStep } from './rival-industry';
import { createIndustryModule } from './industry';
import { createWorldModule } from './world';
import { proposeRivalGovernance } from './rival-governance';
import { licensedResearchToStart } from './patents';
import { careerSalary, getEmployeeTeamSpecialty } from './staff-careers';
import { createLabModule } from './lab';
import { getTrainingPreview } from './lab-planner';
import { getActiveModelResearch } from './model-research';
import { createResearchModule, getResearchView } from './research';
import { createProductsModule, productDemand, taskScore } from './products';
import { createComputeModule } from './compute';
import { marketOpportunityAnnouncement } from './market-opportunities';
import { policyHoldoutReport } from './policy-holdouts';
import { rivalCampaignPriceTarget, rivalTacticFor } from './rival-tactics';
import { requestMeter } from './product-models';
import { createCompanyModule } from './company';
import { prototypeReleaseRejection } from './experimental-models';
import { proposeRivalCharacterStep, proposeRivalNorthlineStep, rivalCharacterReady } from './rival-character';
import { atlasExperimentPolicy, proposeRivalExperimentStep, swiftExperimentPolicy } from './rival-experiments';
import { RIVAL_SYSTEMS_RULES, isRivalBackboneTestbed, proposeRivalSystemsStep, rivalSystemModelFits, rivalSystemsFocus } from './rival-systems';

/** An observed-state policy proposes normal commands; the engine validates/quotes/applies them. */
export function planRivals(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  if (state.slices.markets.opportunityCalendar) return planRivalCampaigns(state, ctx);
  return planLegacyRivals(state, ctx);
}

/** Frozen historical policy for saves that have not adopted the market calendar. */
function planLegacyRivals(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const lab = createLabModule(ctx.content);
  const markets = { ...state.slices.markets, rivals: structuredClone(state.slices.markets.rivals) }, commands: NonNullable<DomainResult['commands']> = [];
  for (const rival of Object.values(markets.rivals)) {
    const company = state.slices.company.companies[rival.companyId], fleet = state.slices.compute.fleets[rival.companyId];
    if (company.arrearsCents > 0) { rival.withdrawn = true; rival.publicActivity = 'Operations suspended after unpaid bills.'; continue; }
    if (rival.nextPlanWeek > ctx.week || state.queuedCommands.some(c => c.companyId === rival.companyId)) continue;
    rival.nextPlanWeek = ctx.week + rival.interval;
    const base = getWeeklyBaseCost(state as GameState, ctx.content, company.id);
    const loss = Math.max(0, base - company.lastWeek.revenueCents), reserve = Math.max(base * 8, loss * rival.reserveWeeks);
    const budget = Math.max(0, company.cashCents - reserve);
    const offers = Object.values(state.slices.products.offers).filter(p => p.companyId === company.id), live = offers.find(p => p.status === 'active');
    let action: CommandPayload | undefined, activity = '';
    const publish = (payload: CommandPayload, label: string) => { action = payload; activity = label; };
    // Preserve already-paid work. Operational repairs take precedence over speculative research.
    const pressure = offers.reduce((n, p) => n + (state.slices.products.lastUsage[p.id]?.requestedWork ?? 0), 0);
    const desiredServing = Math.ceil(pressure * 1.1 / (RESOURCE_SCALE / 4)) * (RESOURCE_SCALE / 4);
    const failing = offers.some(p => (state.slices.products.lastUsage[p.id]?.paidAccounts ?? 0) > 0 && (state.slices.products.lastUsage[p.id]?.fulfillmentBps ?? 10000) < 9800);
    if (failing && desiredServing > fleet.allocation.serving && desiredServing <= fleet.cloudCU + fleet.ownedCU) {
      const remaining = fleet.cloudCU + fleet.ownedCU - desiredServing, research = Math.min(fleet.allocation.research, remaining);
      publish({ kind: 'allocate_compute', serving: desiredServing, research, development: Math.max(0, remaining - research) }, 'Reallocated capacity to improve service.');
    } else if (failing && budget > base * 4 && fleet.cloudCU < ctx.content.firstSale.maxCloudCU) {
      publish({ kind: 'set_cloud_capacity', cu: Math.min(ctx.content.firstSale.maxCloudCU, fleet.cloudCU + 4 * RESOURCE_SCALE) }, 'Reserved additional cloud capacity.');
    } else if (company.cashCents < reserve && live && ctx.week - rival.lastPriceWeek >= 8) {
      const d = productDemand(state, live, ctx.content, ctx.week), max = live.kind === 'basic-chat' ? 10000 : 100000;
      publish({ kind: 'set_product_terms', productId: live.id, priceCents: Math.min(max, Math.ceil(d.contract.weeklyPriceCents * 1.1)), allowance: d.contract.allowance }, 'Adjusted public prices to protect operating runway.');
      rival.lastPriceWeek = ctx.week;
    } else {
      if (rival.style === 'enterprise' && live) {
        const customer = BUSINESS_BY_ID['northline-operations'];
        const contract = state.slices.products.commercialContracts['business:' + customer.id];
        const terms = productDemand(state, live, ctx.content, ctx.week);
        if (contract?.companyId === company.id && ['building', 'ready', 'active'].includes(contract.status) && !contract.autoRenew && company.cashCents >= reserve) {
          publish({ kind: 'set_business_renewal', contractId: contract.id, renew: true }, `Offered to renew its license with ${customer.name} if service meets the SLA.`);
        } else if (ctx.week >= 36 && (!contract || (contract.endedWeek !== null && ctx.week >= contract.endedWeek + COMMERCE_RULES.reofferDelayWeeks))
          && budget >= customer.licenseSetupCents + base && terms.model.capabilityBps.documents >= customer.minimumScoreBps
          && terms.model.reliabilityBps >= customer.minimumReliabilityBps) {
          publish({ kind: 'sign_business_contract', customerId: customer.id, contractKind: 'customer-hosted', modelId: terms.model.id }, `Pursuing a buyer-hosted weight license with ${customer.name}.`);
        }
      }
      if (rival.style === 'efficient' && live && ctx.week - rival.lastPriceWeek >= 8 && budget >= base * 2) {
        const demand = productDemand(state, live, ctx.content, ctx.week);
        const proposed = Math.max(4800, demand.contract.weeklyPriceCents - 300);
        const usage = state.slices.products.lastUsage[live.id];
        // Protect paid workload contribution. The separate cash reserve limits
        // how long this strategy can carry an underused fleet.
        const servingCost = Math.ceil(fleet.lastWork.serving / RESOURCE_SCALE * ctx.content.opening.rentCentsPerCUWeek);
        if (usage?.paidAccounts && proposed < demand.contract.weeklyPriceCents
          && usage.billedCents * proposed >= servingCost * 1.25 * demand.contract.weeklyPriceCents) {
          publish({ kind: 'set_product_terms', productId: live.id, priceCents: proposed, allowance: demand.contract.allowance }, 'Cut its API reference bill while protecting paid serving contribution.');
          rival.lastPriceWeek = ctx.week;
        }
      }
      const unfinished = Object.values(state.slices.research.projects).some(p => p.companyId === company.id && isOpenResearchJob(p.status)) || Object.values(state.slices.models.trainingRuns).some(p => p.companyId === company.id && p.status !== 'complete') || Object.values(state.slices.models.evaluationRuns).some(p => p.companyId === company.id && p.status !== 'complete');
      if (!action && unfinished) { rival.publicActivity = 'Continuing funded research and model work.'; continue; }
      const newCandidate = Object.values(state.slices.models.versions).filter(m => m.companyId === company.id && m.trainingRunId && state.slices.models.trainingRuns[m.trainingRunId]?.outputModelId === m.id && state.slices.models.trainingRuns[m.trainingRunId]?.status === 'complete').find(m => !m.evaluationReportId);
      if (!action && newCandidate) publish({ kind: 'evaluate_model', modelId: newCandidate.id, suiteId: 'expanded-capabilities-1' }, 'Testing a new candidate before release.');
      if (!action && live) {
        const d = productDemand(state, live, ctx.content, ctx.week);
        const better = Object.values(state.slices.models.versions).find(m => m.companyId === company.id && m.id !== d.model.id && m.evaluationReportId && m.reliabilityBps >= d.model.reliabilityBps && m.capabilityBps[live.kind === 'developer-api' ? 'coding' : live.kind === 'business-docs' ? 'documents' : 'conversation'] >= d.model.capabilityBps[live.kind === 'developer-api' ? 'coding' : live.kind === 'business-docs' ? 'documents' : 'conversation'] && (m.reliabilityBps > d.model.reliabilityBps || (m.behavior?.confidentErrorBps ?? 1000) < (d.model.behavior?.confidentErrorBps ?? 1000)));
        if (better) publish({ kind: 'upgrade_product', productId: live.id, modelId: better.id }, 'Deploying a tested model update.');
      }
      if (!action) {
        const priority = rival.style === 'efficient' ? ['R5','R1A','R5A'] : ['R1A','R5A','R5','R4','R3'];
        const options = getResearchView(state, company.id, ctx.content).filter(r => r.status === 'available' && r.feeCents <= budget);
        const research = priority.map(id => options.find(r => r.id === id)).find(Boolean);
        if (research) publish({ kind: 'start_research', researchId: research.id }, 'Investing in evaluation and model research.');
      }
      if (!action && live && budget >= base * 2) {
        const modelId = state.slices.products.deployments[live.deploymentId].modelId;
        const packets = Object.values(state.slices.data.packets).filter(p => p.companyId === company.id && p.prepared
          && datasetAvailableForNewWork(state, company.id, p.id));
        for (const recipeId of ['calibration-curriculum','behavior-reliability']) {
          const p = packets.find(p => (p.behaviorUnits ?? 0) >= 100); if (!p) continue;
          const payload = { kind: 'start_training' as const, baseModelId: modelId, packetId: p.id, recipeId };
          if (!lab.validateCommand!(state, { id: `rival-preview-${company.id}-${ctx.week}-${recipeId}`, companyId: company.id, issuedForWeek: ctx.week + 1, payload }, ctx.content)) { publish(payload, 'Training a behavior-focused model candidate.'); break; }
        }
      }
    }
    if (action) { commands.push({ companyId: company.id, payload: action }); rival.publicActivity = 'Planning: ' + activity; rival.lastActionWeek = ctx.week; }
    else rival.publicActivity = 'Maintaining current products and cash reserves.';
  }
  return { updates: { markets }, commands };
}

export function rivalOperatingBudget(state: Readonly<GameState>, companyId: string, content: GameContent) {
  const company = state.slices.company.companies[companyId], rival = state.slices.markets.rivals[companyId];
  const base = getWeeklyBaseCost(state as GameState, content, companyId);
  const loss = Math.max(0, base - company.lastWeek.revenueCents);
  const reserve = Math.max(base * 8, loss * rival.reserveWeeks);
  const committed = state.queuedCommands.filter(command => command.companyId === companyId).reduce((sum, command) => sum + (command.reservedCents ?? 0), 0);
  return { base, reserve, budget: Math.max(0, company.cashCents - reserve - committed) };
}

function campaignSegment(kind: RivalCampaignKind, style: RivalState['style']) {
  return kind === 'value-expansion' ? 'developers' : kind === 'enterprise-service' ? 'business' : kind === 'quality-leadership' ? 'professional'
    : style === 'efficient' ? 'developers' : style === 'enterprise' ? 'business' : 'regular';
}

export function createRivalCampaign(state: Readonly<GameState>, rival: RivalState, content: GameContent, week = state.week): RivalCampaign {
  const company = state.slices.company.companies[rival.companyId], financial = rivalOperatingBudget(state, rival.companyId, content);
  const kind: RivalCampaignKind = company.cashCents < financial.reserve ? 'cash-recovery' : rival.style === 'efficient' ? 'value-expansion'
    : rival.style === 'enterprise' ? 'enterprise-service' : 'quality-leadership';
  const offer = Object.values(state.slices.products.offers).find(product => product.companyId === rival.companyId && product.status === 'active');
  const demand = offer ? productDemand(state, offer, content, week) : null;
  const targetSegment = campaignSegment(kind, rival.style);
  const tactics = { version: 1 as const, focus: rivalTacticFor(state.seed, rival.companyId, week, rival.style) };
  const systemFocus = rivalSystemsFocus(state, rival.style);
  return { id: `rival-campaign:${rival.companyId}:${week}`, kind, startedWeek: week,
    ...(tactics ? { tactics } : {}),
    ...(systemFocus ? { systems: { version: 1 as const, focus: systemFocus } } : {}),
    reviewWeek: week + RIVAL_CAMPAIGN_RULES[kind].durationWeeks, targetSegment,
    startingCashCents: company.cashCents, startingAccounts: state.slices.markets.cohorts.filter(cohort => cohort.companyId === rival.companyId
      && (cohort.segmentId ?? 'regular') === targetSegment && cohort.activeWeek <= week).reduce((sum, cohort) => sum + cohort.count, 0),
    startingModelId: demand?.model.id ?? null, startingPriceCents: demand?.contract.weeklyPriceCents ?? null,
    priceTargetCents: rivalCampaignPriceTarget(kind, demand?.contract.weeklyPriceCents ?? null, tactics?.focus),
    reserveTargetCents: financial.reserve, status: kind === 'cash-recovery' ? 'protecting-cash' : 'pursuing',
    lastDecisionWeek: week, lastDecision: 'A public direction; individual steps still need available cash, capacity and completed work.' };
}

function efficientModelImprovement(candidate: ModelVersion, baseline: ModelVersion, domain: keyof ModelVersion['capabilityBps']): boolean {
  return candidate.reliabilityBps >= baseline.reliabilityBps && candidate.capabilityBps[domain] >= baseline.capabilityBps[domain] - 300
    && requestMeter(candidate, { ...DEFAULT_FEATURES }).work <= Math.floor(requestMeter(baseline, { ...DEFAULT_FEATURES }).work * 0.9);
}

function campaignAchieved(state: Readonly<GameState>, rival: RivalState, live: ProductOffer | undefined, content: GameContent): boolean {
  const campaign = rival.campaign!;
  if (campaign.kind === 'cash-recovery') return state.slices.company.companies[rival.companyId].cashCents >= campaign.reserveTargetCents;
  if (!live) return false;
  const demand = productDemand(state, live, content, state.week), baseline = campaign.startingModelId ? state.slices.models.versions[campaign.startingModelId] : null;
  if (campaign.systems) {
    const usage = state.slices.products.lastUsage[live.id];
    return rivalSystemModelFits(state, campaign, demand.model) && live.workload?.id === campaign.systems.focus && !!usage?.billedCents && usage.fulfillmentBps >= 9500
      && (campaign.kind !== 'value-expansion' || campaign.priceTargetCents !== null && demand.contract.weeklyPriceCents <= campaign.priceTargetCents);
  }
  const domain = campaign.tactics ? live.kind === 'developer-api' ? 'coding' : live.kind === 'business-docs' ? 'documents' : 'conversation'
    : campaign.kind === 'enterprise-service' ? 'documents' : 'conversation';
  if (campaign.tactics?.focus === 'efficiency' && (!baseline || !efficientModelImprovement(demand.model, baseline, domain))) return false;
  if (campaign.kind === 'value-expansion') {
    const accounts = state.slices.markets.cohorts.filter(cohort => cohort.companyId === rival.companyId && cohort.segmentId === 'developers'
      && cohort.activeWeek <= state.week).reduce((sum, cohort) => sum + cohort.count, 0);
    return campaign.priceTargetCents !== null && demand.contract.weeklyPriceCents <= campaign.priceTargetCents && accounts >= campaign.startingAccounts;
  }
  if (campaign.kind === 'enterprise-service' && Object.values(state.slices.products.commercialContracts).some(contract => contract.companyId === rival.companyId
    && contract.status === 'active' && contract.signedWeek >= campaign.startedWeek)) return true;
  if (campaign.tactics?.focus === 'efficiency' && baseline && demand.model.id !== baseline.id) return true;
  return !!baseline && demand.model.id !== baseline.id && demand.model.status === 'released' && demand.model.reliabilityBps >= baseline.reliabilityBps
    && demand.model.capabilityBps[domain] >= baseline.capabilityBps[domain]
    && (demand.model.reliabilityBps > baseline.reliabilityBps || demand.model.capabilityBps[domain] > baseline.capabilityBps[domain]
      || (demand.model.behavior?.confidentErrorBps ?? 1000) < (baseline.behavior?.confidentErrorBps ?? 1000));
}

/** The first crisis command, in the content's order, that applies to this rival and that
 * its owner module accepts. Every one is on the crisis allow-list, and the engine still
 * admits it through the same gates as the player's. There is no budget check: a company
 * in a crisis has no spare cash, and these commands are how it gets out. */
function rentalFloor(state: Readonly<GameState>, id:string, content: GameContent) {
  const f=state.slices.compute.fleets[id];
  const memory = Object.values(state.slices.products.offers).filter(p=>p.companyId===id && p.status!=='paused' && !p.retiredWeek)
    .reduce((n,p)=>n+productDemand(state,p,content,state.week+1).memory,0);
  return Math.min(f.cloudCU,Math.ceil(Math.max(memory,f.lastReservedMemoryMU)/(2*RESOURCE_SCALE))*RESOURCE_SCALE);
}

function rivalCrisisStep(state: Readonly<GameState>, ctx: ModuleContext, companyId: string, owners: readonly DomainModule[]): CommandPayload | undefined {
  const fleet = state.slices.compute.fleets[companyId];
  const candidate = (kind: typeof RIVAL_FINANCE_RULES.crisisOrder[number]): CommandPayload | undefined => {
    switch (kind) {
      case 'take_emergency_loan': return { kind };
      case 'allocate_compute':
        return fleet.allocation.development > 0 || fleet.allocation.research > 0 ? { kind, serving: fleet.allocation.serving, development: 0, research: 0 } : undefined;
      case 'set_cloud_capacity': {
        const step = RIVAL_FINANCE_RULES.crisisCloudStepCU;
        // Development and research shrink automatically when the reservation drops; keep serving.
        const needed = Math.max(0, fleet.allocation.serving - fleet.ownedCU, rentalFloor(state,companyId,ctx.content));
        const cu = Math.max(RIVAL_FINANCE_RULES.crisisMinCloudCU, Math.ceil(needed / step) * step);
        return cu < fleet.cloudCU ? { kind, cu } : undefined;
      }
      case 'dismiss_staff': {
        const salary = (member: StaffMember) => careerSalary(member, ctx.content.staff.find(role => role.id === member.role)!.weeklyCents, getEmployeeTeamSpecialty(state, member));
        const member = Object.values(state.slices.company.staff).filter(item => item.companyId === companyId && item.role !== 'commercial')
          .sort((a, b) => salary(b) - salary(a) || a.id.localeCompare(b.id))[0];
        return member ? { kind, staffId: member.id } : undefined;
      }
      case 'set_job_paused': {
        const run = Object.values(state.slices.models.trainingRuns).filter(item => item.companyId === companyId && item.status !== 'complete' && item.status !== 'paused')
          .sort((a, b) => a.id.localeCompare(b.id))[0];
        return run ? { kind, jobId: run.id, paused: true } : undefined;
      }
      case 'clear_model_slot': {
        const slot = Object.values(state.slices.fleet.assignments).filter(item => item.companyId === companyId && !isRetiredSlot(item.slotId))
          .sort((a, b) => b.scaleCU - a.scaleCU || a.id.localeCompare(b.id))[0];
        return slot ? { kind, slotId: slot.slotId } : undefined;
      }
      case 'raise_equity_round': {
        const equity = nextEquityRoundQuote(state, companyId, ctx.content);
        return equity && !equity.reason ? { kind, roundId: equity.roundId } : undefined;
      }
    }
  };
  for (const kind of RIVAL_FINANCE_RULES.crisisOrder) {
    const payload = candidate(kind);
    if (!payload || !crisisAllows(payload, state, companyId)) continue;
    const owner = owners.find(module => module.commandKinds?.includes(payload.kind));
    const command = { id: `rival-preview-${companyId}-${ctx.week}`, companyId, issuedForWeek: ctx.week + 1, payload };
    if (owner?.validateCommand && !owner.validateCommand(state, command, ctx.content)) return payload;
  }
  return undefined;
}

/** A campaign persists across review intervals. Each step is still an ordinary paid command. */
function planRivalCampaigns(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const markets = { ...state.slices.markets, rivals: structuredClone(state.slices.markets.rivals) }, commands: NonNullable<DomainResult['commands']> = [];
  const messages: NonNullable<DomainResult['messages']> = [];
  const announcement = marketOpportunityAnnouncement(state, ctx.week);
  if (announcement) messages.push({ category: 'market', message: announcement });
  const owners: DomainModule[] = [createLabModule(ctx.content), createResearchModule(ctx.content), createProductsModule(ctx.content), createComputeModule(ctx.content), createCompanyModule(ctx.content), createFleetModule(), createIndustryModule(), createWorldModule()];
  for (const rival of Object.values(markets.rivals)) {
    const company = state.slices.company.companies[rival.companyId], fleet = state.slices.compute.fleets[rival.companyId];
    // Only bankruptcy takes a rival out of the market. Inside its recovery window it
    // keeps operating under the same rules as the player.
    rival.withdrawn = isBankrupt(company);
    if (rival.withdrawn || inCashCrisis(state, company.id)) {
      rival.publicActivity = rival.withdrawn ? 'Stopped operating after going bankrupt.' : 'Cutting costs to clear unpaid bills.';
      if (rival.campaign) { rival.campaign.status = 'protecting-cash'; rival.campaign.lastDecisionWeek = ctx.week; rival.campaign.lastDecision = rival.publicActivity; }
      // In a crisis the rival reviews its costs every week, one command at a time.
      const step = rival.withdrawn || state.queuedCommands.some(command => command.companyId === company.id) ? undefined : rivalCrisisStep(state, ctx, company.id, owners);
      if (step) { commands.push({ companyId: company.id, payload: step }); rival.lastActionWeek = ctx.week; }
      continue;
    }
    const financial = rivalOperatingBudget(state, company.id, ctx.content);
    const offers = Object.values(state.slices.products.offers).filter(product => product.companyId === company.id), live = offers.find(product => product.status === 'active');
    if (!rival.campaign || ctx.week >= rival.campaign.reviewWeek) {
      rival.campaign = createRivalCampaign(state, rival, ctx.content, ctx.week);
      messages.push({ category: 'market', public: true, companyId: company.id,
        message: `${company.name} announced “${rival.campaign.systems ? RIVAL_SYSTEMS_RULES[rival.campaign.systems.focus].name : RIVAL_CAMPAIGN_RULES[rival.campaign.kind].name}”${rival.campaign.tactics ? ' · ' + RIVAL_TACTIC_RULES[rival.campaign.tactics.focus].name : ''}, with a strategy review in Week ${rival.campaign.reviewWeek}. Plans depend on its ordinary budget and delivered results.` });
    }
    const campaign = rival.campaign;
    const usageNow = live && state.slices.products.lastUsage[live.id];
    const shrinking = !!usageNow && (usageNow.paidAccounts < (rival.lastPaid ?? 0) ||
      usageNow.billedCents < (rival.lastBill ?? 0) || usageNow.fulfillmentBps < 9900);
    const test = rival.serviceReview;
    const current = live && state.slices.products.deployments[live.deploymentId]?.modelId;
    const undo = test && live && current===test.candidate && usageNow &&
      (usageNow.fulfillmentBps < 9000 || test.start+3<=ctx.week && (usageNow.paidAccounts < test.paid*.72 || usageNow.billedCents < test.revenue*.65));
    if (test && !undo && live && (test.start+7<=ctx.week || current!==test.candidate)) delete rival.serviceReview;
    if (rival.avoid && ctx.week >= rival.avoid.until) delete rival.avoid;
    campaign.status = company.cashCents < financial.reserve ? 'protecting-cash' : campaignAchieved(state, rival, live, ctx.content) ? 'completed' : 'pursuing';
    if ((!undo && rival.nextPlanWeek > ctx.week) || state.queuedCommands.some(command => command.companyId === company.id)) continue;
    if (usageNow) { rival.lastPaid=usageNow.paidAccounts; rival.lastBill=usageNow.billedCents; }
    // Tactical steps may advance every two weeks; strategic direction lasts a full campaign.
    rival.nextPlanWeek = ctx.week + Math.min(2, rival.interval);
    let action: CommandPayload | undefined, activity = '';
    const propose = (payload: CommandPayload, label: string, speculative = false): boolean => {
      if (action || speculative && (campaign.status === 'protecting-cash' || financial.budget < financial.base * 2)) return false;
      if (payload.kind==='upgrade_product' && live && !(undo && payload.modelId===test?.previous)) {
        if (rival.serviceReview || rival.avoid?.modelId===payload.modelId || !usageNow || !current) return false;
        const fit = serviceFit(state,live,payload.modelId,ctx.content);
        if (!fit.fits || !fit.viable || financial.budget < usageNow.billedCents) return false;
        // A document specialist avoids downtime near contracted renewals. A low-cost lab
        // must be able to keep its current unit economics after switching.
        if (rival.style==='enterprise' && state.slices.markets.cohorts.some(c=>c.productId===live.id && (c.renewalWeek??Infinity)<=ctx.week+2)) return false;
        if (rival.style==='efficient' && fit.weeklyCost > serviceFit(state,live,current,ctx.content).weeklyCost*1.05) return false;
      }
      if (payload.kind==='set_cloud_capacity' && payload.cu < fleet.cloudCU && payload.cu < rentalFloor(state,company.id,ctx.content)) return false;
      const owner = owners.find(module => module.commandKinds?.includes(payload.kind));
      if (!owner?.validateCommand || !owner.quoteCommand) return false;
      const command = { id: `rival-preview-${company.id}-${ctx.week}`, companyId: company.id, issuedForWeek: ctx.week + 1, payload };
      if (owner.validateCommand(state, command, ctx.content)) return false;
      const quote = owner.quoteCommand(state, command, ctx.content);
      // Include eight weeks of a new recurring obligation; ordinary overhead remains reserved.
      const newCapital = payload.kind === 'take_term_loan' ? payload.amountCents : 0;
      if (quote.upfrontCostCents + Math.max(0, quote.weeklyCostDeltaCents) * 8 > financial.budget + newCapital) return false;
      if (payload.kind==='upgrade_product' && live && current && usageNow && !undo)
        rival.serviceReview={previous:current,candidate:payload.modelId,start:ctx.week,paid:usageNow.paidAccounts,revenue:usageNow.billedCents};
      action = payload; activity = label; return true;
    };
    if (undo && test && live && propose({kind:'upgrade_product',productId:live.id,modelId:test.previous},'Restoring the previous release after a service or revenue regression.')) {
      rival.avoid={modelId:test.candidate,until:ctx.week+52};
      delete rival.serviceReview;
    }
    proposeRivalGovernance(state, rival, live, propose);
    const licensed = licensedResearchToStart(state, company.id);
    if (licensed) propose({ kind: 'start_research', researchId: licensed }, 'Started research on a technology it licensed.');
    const incomingRack = Object.values(state.slices.compute.racks).find(rack => rack.companyId === company.id && rack.status === 'inventory'
      && state.slices.compute.rivalRackSales?.[rack.id]?.settled);
    if (incomingRack) {
      const hasOperationsStaff = Object.values(state.slices.company.staff).some(member => member.companyId === company.id && member.role === 'infrastructure');
      if (!hasOperationsStaff) propose({ kind: 'hire_staff', role: 'infrastructure' }, 'Hired operations staff to commission a purchased accelerator rack.');
      if (hasOperationsStaff) propose({ kind: 'install_rack', rackId: incomingRack.id }, 'Started installation of a rack purchased from another lab.');
    }
    const pressure = offers.filter(product => product.status === 'active').reduce((sum, product) => {
      const demand = productDemand(state, product, ctx.content, ctx.week + 1); return sum + demand.paidWork + demand.trialWork;
    }, 0);
    const trials = [...Object.values(state.slices.research.trials), ...Object.values(state.slices.research.technologyTrials)]
      .filter(trial => trial.companyId === company.id && isOpenResearchJob(trial.status));
    const researching = trials.length > 0 || !!getActiveModelResearch(state, company.id)
      || Object.values(state.slices.research.projects).some(project => project.companyId === company.id && isOpenResearchJob(project.status));
    const developing = Object.values(state.slices.models.trainingRuns).some(run => run.companyId === company.id && run.status !== 'complete')
      || Object.values(state.slices.models.evaluationRuns).some(run => run.companyId === company.id && run.status !== 'complete')
      || !!campaign.tactics && Object.values(state.slices.models.applicationRuns ?? {}).some(run => run.companyId === company.id && run.status !== 'complete')
      || (!!campaign.systems || rival.style === 'frontier') && Object.values(state.slices.data.preparationJobs).some(job => job.companyId === company.id && job.status !== 'complete');
    const unfinished = researching || developing;
    // A systems ambition does not by itself justify paying for a training cluster.
    // Grow the engineering floor once ordinary commands have actually funded work;
    // keep the small prospective budget while saving for the next prerequisite.
    const minimumResearch = campaign.tactics && (researching || campaign.status === 'pursuing') ? (campaign.systems && researching ? 2 : 1) * RESOURCE_SCALE : 0;
    const developmentFloor = campaign.tactics && (developing || campaign.status === 'pursuing') ? (campaign.systems && developing ? 4 : 1) * RESOURCE_SCALE : 0;
    const desiredServing = Math.ceil(pressure * (campaign.tactics ? 1.25 : 1.1) / (RESOURCE_SCALE / 4)) * (RESOURCE_SCALE / 4);
    // Use already rented spare capacity to finish a funded enterprise foundation.
    // The extra allocation can never trigger a rental or displace paid service.
    const spare = Math.max(0,fleet.cloudCU+fleet.ownedCU-desiredServing-minimumResearch);
    const minimumDevelopment = rival.style==='enterprise' && developing && campaign.systems &&
      Object.values(state.slices.models.trainingRuns).some(run=>run.companyId===company.id && run.status==='running')
      ? Math.max(developmentFloor,Math.min(6*RESOURCE_SCALE,spare)) : developmentFloor;
    const failing = offers.some(product => (state.slices.products.lastUsage[product.id]?.paidAccounts ?? 0) > 0
      && (state.slices.products.lastUsage[product.id]?.fulfillmentBps ?? 10000) < 9800);
    const needsCapacity = campaign.tactics ? failing || pressure > fleet.allocation.serving * 0.95
      || fleet.allocation.research < minimumResearch || fleet.allocation.development < minimumDevelopment : failing || desiredServing > fleet.allocation.serving;
    const plannedCapacity = desiredServing + minimumResearch + minimumDevelopment;
    if (!action && needsCapacity && plannedCapacity <= fleet.cloudCU + fleet.ownedCU) {
      const remaining = fleet.cloudCU + fleet.ownedCU - desiredServing;
      const research = campaign.tactics ? Math.max(minimumResearch, Math.min(fleet.allocation.research, remaining - minimumDevelopment)) : Math.min(fleet.allocation.research, remaining);
      // Preserve the engineering budget, including a floor for already-paid
      // work. Filling every spare CU would undo a cash-recovery trim before
      // the following plan can release its idle cloud reservation.
      const development = campaign.tactics ? Math.max(minimumDevelopment, Math.min(fleet.allocation.development, remaining - research)) : Math.max(0, remaining - research);
      if (desiredServing > fleet.allocation.serving || campaign.tactics && (fleet.allocation.research < minimumResearch || fleet.allocation.development < minimumDevelopment))
        propose({ kind: 'allocate_compute', serving: desiredServing, research, development }, campaign.tactics
          ? 'Reserved serving headroom while retaining a small funded engineering budget.' : 'Moved existing capacity to protect customer service.');
    }
    if (!action && (campaign.tactics ? failing || needsCapacity && plannedCapacity > fleet.cloudCU + fleet.ownedCU : failing || desiredServing > fleet.cloudCU + fleet.ownedCU) && fleet.cloudCU < ctx.content.firstSale.maxCloudCU)
      propose({ kind: 'set_cloud_capacity', cu: Math.min(ctx.content.firstSale.maxCloudCU, fleet.cloudCU + 4 * RESOURCE_SCALE) }, 'Reserved additional paid cloud capacity to repair service.');
    if (!action && campaign.systems && unfinished && needsCapacity) {
      // A larger ideal budget must not strand already-paid work when another
      // rental is unaffordable. Reuse the remaining owned/rented capacity;
      // slower real progress is preferable to a zeroed research or model queue.
      const serving = Math.min(desiredServing, fleet.cloudCU + fleet.ownedCU);
      const available = fleet.cloudCU + fleet.ownedCU - serving;
      const research = researching ? Math.min(minimumResearch, Math.floor(available / (developing ? 2 : 1))) : 0;
      const development = developing ? Math.min(minimumDevelopment, available - research) : 0;
      if (research + development > 0 && (serving !== fleet.allocation.serving || research !== fleet.allocation.research || development !== fleet.allocation.development))
        propose({ kind: 'allocate_compute', serving, research, development }, 'Reused funded capacity to preserve paid engineering while new rentals are unaffordable.');
    }
    // A cheaper player offer can trigger one counterbid. A loss-making lab or
    // a strained service keeps its price. The ordinary eight-week cooldown still applies.
    if (!action && live && rival.style!=='enterprise' && usageNow?.paidAccounts && usageNow.fulfillmentBps>=9900 &&
        ctx.week-rival.lastPriceWeek>=8 && campaign.status!=='protecting-cash' && company.lastWeek.revenueCents>financial.base) {
      const terms=state.slices.products.contracts[live.contractId];
      const discounted=Object.values(state.slices.products.offers).some(o=>o.companyId===state.playerCompanyId && o.kind===live.kind &&
        o.status==='active' && o.lastPriceCutWeek!==undefined && o.lastPriceCutWeek>=ctx.week-3 &&
        state.slices.products.contracts[o.contractId].weeklyPriceCents<terms.weeklyPriceCents);
      if (discounted) {
        const price=Math.floor(terms.weeklyPriceCents*(rival.style==='efficient' ? 0.95 : 0.97));
        if (usageNow.billedCents*price>financial.base*terms.weeklyPriceCents &&
            propose({kind:'set_product_terms',productId:live.id,priceCents:price,allowance:terms.allowance},
              'Answered a competitor’s discount while keeping the service profitable.')) rival.lastPriceWeek=ctx.week;
      }
    }
    if (!action && campaign.status === 'protecting-cash' && live && !shrinking && usageNow?.paidAccounts && ctx.week - rival.lastPriceWeek >= 8) {
      const demand = productDemand(state, live, ctx.content, ctx.week), maximum = live.kind === 'basic-chat' ? 10000 : 100000;
      const step = rival.style==='efficient' ? 1.02 : rival.style==='enterprise' ? 1.05 : 1.03;
      const reference = live.kind==='basic-chat' ? 1200 : live.kind==='developer-api' ? 6000 : 30000;
      const price = Math.min(maximum, Math.floor(reference*(rival.style==='enterprise'?1.2:1.08)), Math.ceil(demand.contract.weeklyPriceCents * step));
      if (price > demand.contract.weeklyPriceCents && propose({ kind: 'set_product_terms', productId: live.id, priceCents: price, allowance: demand.contract.allowance }, 'Protected operating runway with a revised public price.')) rival.lastPriceWeek = ctx.week;
    }
    // A tight budget stops new projects; it does not erase or restart already-paid work.
    if (!action && campaign.status === 'protecting-cash' && !unfinished) {
      const target = Math.min(fleet.cloudCU, Math.max(rentalFloor(state,company.id,ctx.content), 4 * RESOURCE_SCALE, Math.ceil((desiredServing + 2 * RESOURCE_SCALE) / RESOURCE_SCALE) * RESOURCE_SCALE));
      // The release shrinks development and research automatically, as it does for the player.
      if (target < fleet.cloudCU) propose({ kind: 'set_cloud_capacity', cu: target }, 'Released idle cloud capacity to reduce ongoing costs.');
    }
    if (!action) proposeRivalFinanceAndResponse(state, company.id, ctx.content, financial, campaign.status === 'protecting-cash', propose);
    // An announced efficiency tactic funds its compressed candidate before optional Fleet slot work.
    // A rival acts once a week, so qualifying and filling slots first could outlast the tactic.
    if (!action && !unfinished && live && campaign.status === 'pursuing' && campaign.tactics?.focus === 'efficiency') {
      const serving = productDemand(state, live, ctx.content, ctx.week).model;
      if (!serving.runtimeVariant) propose({ kind: 'create_model_variant', modelId: serving.id, variant: 'compression' },
        'Funding a compressed deployment candidate; its task tradeoff will need a separate paid evaluation.', true);
    }
    if (!action && !unfinished && live && campaign.status === 'pursuing' && financial.budget >= financial.base * 2)
      proposeRivalSlotStep(state, rival, ctx.content, financial.budget, propose);
    if (!action && live && campaign.kind === 'enterprise-service' && campaign.status !== 'protecting-cash')
      proposeRivalNorthlineStep(state, rival, productDemand(state, live, ctx.content, ctx.week).model, ctx.content, financial, propose);
    if (!action && campaign.status === 'pursuing' && live) {
      const demand = productDemand(state, live, ctx.content, ctx.week), usage = state.slices.products.lastUsage[live.id];
      if (campaign.kind === 'value-expansion') {
        if (live.strategy?.audience !== 'value') propose({ kind: 'set_product_strategy', productId: live.id, audience: 'value', routingPolicy: 'balanced' }, 'Positioned its API for value-conscious developer teams.');
        if (!action && campaign.priceTargetCents !== null && ctx.week - rival.lastPriceWeek >= 8) {
          const price = Math.max(campaign.priceTargetCents, demand.contract.weeklyPriceCents - 300);
          const servingCost = Math.ceil(fleet.lastWork.serving / RESOURCE_SCALE * ctx.content.opening.rentCentsPerCUWeek);
          if (usage?.paidAccounts && price < demand.contract.weeklyPriceCents && usage.billedCents * price >= servingCost * 1.25 * demand.contract.weeklyPriceCents
            && propose({ kind: 'set_product_terms', productId: live.id, priceCents: price, allowance: demand.contract.allowance }, 'Advanced its announced lower-bill target while protecting serving contribution.')) rival.lastPriceWeek = ctx.week;
        }
      }
      if (!action && campaign.tactics?.focus === 'reach' && campaign.kind !== 'value-expansion') {
        if (live.strategy?.audience !== 'broad') propose({ kind: 'set_product_strategy', productId: live.id, audience: 'broad', routingPolicy: 'balanced' }, 'Opened its existing service to a broader audience without adding free customers.');
        const price = campaign.priceTargetCents;
        const servingCost = Math.ceil(fleet.lastWork.serving / RESOURCE_SCALE * ctx.content.opening.rentCentsPerCUWeek);
        if (!action && price !== null && ctx.week - rival.lastPriceWeek >= 8 && price < demand.contract.weeklyPriceCents && usage?.paidAccounts
          && usage.billedCents * price >= servingCost * 1.25 * demand.contract.weeklyPriceCents
          && propose({ kind: 'set_product_terms', productId: live.id, priceCents: price, allowance: demand.contract.allowance }, 'Tested its announced five-percent lower bill while preserving serving contribution.')) rival.lastPriceWeek = ctx.week;
      }
      if (!action && campaign.tactics?.focus !== 'reach' && campaign.kind !== 'value-expansion' && taskScore(demand.model, SEGMENT_BY_ID[campaign.targetSegment], demand.features, demand.documentBonusBps) >= 7500
        && demand.model.reliabilityBps >= 9000 && (usage?.fulfillmentBps ?? 10000) >= 9500 && live.strategy?.audience !== 'professional')
        propose({ kind: 'set_product_strategy', productId: live.id, audience: 'professional', routingPolicy: 'balanced' }, 'Positioned its qualified service for demanding professional work.');
    }
    if (!action && unfinished) {
      const servingMemory = offers.filter(product => product.status === 'active').reduce((sum, product) => sum + productDemand(state, product, ctx.content, ctx.week + 1).memory, 0);
      const workMemory = Math.max(0, ...Object.values(state.slices.models.trainingRuns).filter(run => run.companyId === company.id && run.status === 'running').map(run => run.requiredMemory),
        ...trials.filter(trial => trial.status === 'running' && trial.completedWork < trial.requiredWork).map(trial => trial.memoryMU));
      if (servingMemory + workMemory > fleet.memoryMU && fleet.cloudCU < ctx.content.firstSale.maxCloudCU)
        propose({ kind: 'set_cloud_capacity', cu: Math.min(ctx.content.firstSale.maxCloudCU, fleet.cloudCU + 4 * RESOURCE_SCALE) }, 'Funded memory headroom so paid model work can continue alongside service.');
      if (!action && researching) proposeStalledRivalEraResearchStaff(state, company.id, ctx.content, propose);
      if (!action) activity = trials.length ? 'Continuing its paid technology trial before taking another experimental step.'
        : 'Continuing funded research, training or evaluation before the next campaign step.';
    }
    if (!action && !unfinished && live && campaign.status !== 'protecting-cash') {
      if (rival.style === 'efficient') proposeRivalExperimentStep(state, rival, live, ctx.content, financial, propose, swiftExperimentPolicy(state, company.id));
      const frontierReady = rival.style === 'frontier' && (
        Object.values(state.slices.models.trainingRuns).some(run => run.companyId === company.id && run.completedWork > 0)
        || Object.values(state.slices.models.applicationRuns).some(run => run.companyId === company.id && run.completedWork > 0)
        || Object.values(state.slices.research.experiments).some(experiment => experiment.companyId === company.id && experiment.researchId === 'T5'));
      if (frontierReady || rival.style === 'enterprise' && Object.values(state.slices.research.experiments).some(experiment =>
        experiment.companyId !== company.id && experiment.researchId === 'T5' && experiment.provenWeek !== null && experiment.provenWeek <= state.week))
        proposeRivalExperimentStep(state, rival, live, ctx.content, financial, propose, atlasExperimentPolicy());
    }
    if (!action && !unfinished && campaign.status === 'completed' && live && campaign.systems)
      proposeRivalSystemsStep(state, rival, live, ctx.content, propose);
    if (!action && !unfinished && campaign.status === 'pursuing' && live) {
      if (campaign.systems) proposeRivalSystemsStep(state, rival, live, ctx.content, propose);
      const demand = productDemand(state, live, ctx.content, ctx.week), domain = live.kind === 'developer-api' ? 'coding' : live.kind === 'business-docs' ? 'documents' : 'conversation';
      const models = Object.values(state.slices.models.versions).filter(model => model.companyId === company.id && !isRivalBackboneTestbed(model));
      const candidate = models.find(model => !model.evaluationReportId && (model.trainingRunId && state.slices.models.trainingRuns[model.trainingRunId]?.outputModelId === model.id
        && state.slices.models.trainingRuns[model.trainingRunId]?.status === 'complete' || campaign.tactics && model.runtimeVariant
        && state.slices.models.applicationRuns[model.runtimeVariant.applicationId]?.outputModelId === model.id
        && state.slices.models.applicationRuns[model.runtimeVariant.applicationId]?.status === 'complete'));
      if (candidate) propose({ kind: 'evaluate_model', modelId: candidate.id, suiteId: 'expanded-capabilities-1' }, 'Independently testing its finished candidate before a public release.');
      const better = models.filter(model => model.id !== demand.model.id && model.evaluationReportId && !prototypeReleaseRejection(state, model.id)
        && policyHoldoutReport(state, model.id)?.policy?.qualified !== false
        && (campaign.tactics?.focus === 'efficiency' && efficientModelImprovement(model, demand.model, domain)
        || (campaign.tactics?.focus !== 'efficiency' || requestMeter(model, { ...DEFAULT_FEATURES }).work <= requestMeter(demand.model, { ...DEFAULT_FEATURES }).work)
        && model.reliabilityBps >= demand.model.reliabilityBps && model.capabilityBps[domain] >= demand.model.capabilityBps[domain] && (model.reliabilityBps > demand.model.reliabilityBps
          || model.capabilityBps[domain] > demand.model.capabilityBps[domain] || (model.behavior?.confidentErrorBps ?? 1000) < (demand.model.behavior?.confidentErrorBps ?? 1000))))
        .sort((left, right) => right.capabilityBps[domain] - left.capabilityBps[domain] || right.reliabilityBps - left.reliabilityBps || left.id.localeCompare(right.id))[0];
      if (!action && better) {
        proposeRivalCharacterStep(state, rival, better, ctx.content, propose);
        if (rivalCharacterReady(state, rival, better))
          propose({ kind: 'upgrade_product', productId: live.id, modelId: better.id }, 'Releasing its independently tested model improvement.');
      }
      if (!action && campaign.tactics?.focus === 'efficiency' && !demand.model.runtimeVariant)
        propose({ kind: 'create_model_variant', modelId: demand.model.id, variant: 'compression' }, 'Funding a compressed deployment candidate; its task tradeoff will need a separate paid evaluation.', true);
      if (!action) {
        const priority = campaign.tactics?.focus === 'efficiency' ? ['R7', 'R1A', 'R5A', 'R5']
          : campaign.tactics?.focus === 'reach' || campaign.kind === 'value-expansion' ? ['R5', 'R1A', 'R5A'] : ['R1A', 'R5A', 'R5'];
        const options = getResearchView(state, company.id, ctx.content).filter(research => research.status === 'available');
        for (const id of new Set([...RIVAL_SLOT_RESEARCH[rival.style], ...priority])) if (options.some(research => research.id === id) && propose({ kind: 'start_research', researchId: id }, 'Funded the next research prerequisite for its announced model campaign.', true)) break;
      }
      if (!action) {
        const packet = Object.values(state.slices.data.packets).find(item => item.companyId === company.id && item.prepared && (item.behaviorUnits ?? 0) >= 100
          && datasetAvailableForNewWork(state, company.id, item.id));
        const recipes = campaign.tactics?.focus === 'reliability' ? ['calibration-curriculum', 'behavior-reliability', ...(campaign.kind === 'quality-leadership' ? ['medium-foundation'] : [])]
          : [...(campaign.kind === 'quality-leadership' ? ['medium-foundation'] : []), 'behavior-reliability', 'calibration-curriculum'];
        if (packet) for (const recipeId of recipes) {
          const payload: Extract<CommandPayload, { kind: 'start_training' }> = { kind: 'start_training', baseModelId: demand.model.id, packetId: packet.id, recipeId };
          const preview = getTrainingPreview(state, company.id, payload, ctx.content);
          if (preview.reason || preview.feeCents > financial.budget || preview.capabilityRange.minimum[domain] < demand.model.capabilityBps[domain]
            || preview.reliabilityRange.minimum < demand.model.reliabilityBps) continue;
          if (preview.memoryMU + demand.memory > fleet.memoryMU) {
            if (fleet.cloudCU < ctx.content.firstSale.maxCloudCU && propose({ kind: 'set_cloud_capacity', cu: Math.min(ctx.content.firstSale.maxCloudCU, fleet.cloudCU + 4 * RESOURCE_SCALE) }, 'Reserved paid memory capacity before starting its model candidate.', true)) break;
          } else if (propose(payload, 'Started a paid model candidate for its multiweek campaign.', true)) break;
        }
      }
    }
    if (!action && !unfinished && live && campaign.status !== 'protecting-cash' && financial.budget >= financial.base * 2)
      proposeRivalResearchEraStep(state, company.id, productDemand(state, live, ctx.content, ctx.week).model, campaign, ctx.content, financial.budget, propose);
    if (!action && campaign.status !== 'protecting-cash') proposeRivalIndustryStep(state, company.id, ctx, financial.budget, !unfinished, propose);
    if (action) { commands.push({ companyId: company.id, payload: action }); rival.lastActionWeek = ctx.week; }
    campaign.lastDecisionWeek = ctx.week;
    campaign.lastDecision = activity || (campaign.status === 'completed' ? 'The announced objective was reached; maintaining service until the scheduled strategy review.'
      : campaign.status === 'protecting-cash' ? 'Holding new projects while protecting operating reserves.' : 'Maintaining the current offer; the next affordable improvement is not ready yet.');
    rival.publicActivity = `${campaign.systems ? RIVAL_SYSTEMS_RULES[campaign.systems.focus].name : RIVAL_CAMPAIGN_RULES[campaign.kind].name}${campaign.tactics ? ' · ' + RIVAL_TACTIC_RULES[campaign.tactics.focus].name : ''}: ${action ? 'planning to act next week. ' : ''}${campaign.lastDecision}`;
  }
  return { updates: { markets }, commands, messages };
}

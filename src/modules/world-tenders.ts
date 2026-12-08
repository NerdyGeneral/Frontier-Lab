import type { CommandQuote, DomainResult, GameCommand, GameState, ModelVersion, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import { RESOURCE_SCALE } from '../contracts/types';
import type { Tender, TenderKind, WorldSlice } from '../contracts/world';
import { GOVERNMENT_AID_RULES, JURISDICTION_IDS, JURISDICTIONS } from '../content/governance/jurisdictions';
import { CORRUPTION_RULES } from '../content/governance/containment';
import { TENDER_KINDS, TENDER_RULES as T } from '../content/governance/tenders-consortiums';
import { formatMoney, mulDiv } from '../core/math';
import { governmentAnalystFit, governmentModel, governmentModelFit, governmentRejection, certificationLevel, usableCertificate } from './world-certificates';
import { effectiveGovernance, governanceCorruptionBps, isGovernanceRestoring } from './governance-profile';
import { slotOutputBps } from './slot-math';
import { manualModelOfflineReason } from './world-model-availability';

const BPS = 10_000;
const workId = (id: string) => `${id}:delivery`;
const bidPriceValid = (value: number) => Number.isSafeInteger(value) && value % 100 === 0 && value >= T.minPriceBps && value <= T.maxPriceBps;

function tenderModelIssue(state: Readonly<GameState>, tender: Tender, companyId: string, model: ModelVersion, atWeek: number): string | null {
  const offline = manualModelOfflineReason(state, model.id);
  if (offline) return offline;
  if (isGovernanceRestoring(state, model.id) || governanceCorruptionBps(state, model.id) >= CORRUPTION_RULES.rogueBps) return 'This model is offline or compromised.';
  if (!usableCertificate(state, tender.jurisdictionId, companyId, model.id, tender.level)) return `This exact model needs a valid tier ${tender.level} certificate in ${JURISDICTIONS[tender.jurisdictionId].name}.`;
  if (!effectiveGovernance(state, model.id, atWeek)) return 'Run a Character audit on this exact model.';
  return null;
}

function tenderAwardCents(tender: Tender, priceBps: number): number {
  return mulDiv(tender.ceilingCents, priceBps, BPS);
}

export function tenderFitBps(state: Readonly<GameState>, modelId: string, kind: TenderKind, atWeek = state.week): number {
  const model = state.slices.models.versions[modelId], profile = effectiveGovernance(state, modelId, atWeek);
  return model && profile ? governmentModelFit(model, profile, TENDER_KINDS[kind].weights) : 0;
}

function companyAwardInJurisdiction(world: WorldSlice, companyId: string, tender: Tender): boolean {
  return Object.values(world.governance.tenders).some(row => row.jurisdictionId === tender.jurisdictionId && row.status === 'delivering' && row.award?.companyId === companyId);
}

function bidTerms(state: Readonly<GameState>, tender: Tender, companyId: string, modelId: string, priceBps: number, atWeek: number) {
  const fitBps = tenderFitBps(state, modelId, tender.kind, atWeek);
  const analystFitBps = governmentAnalystFit(state, companyId, atWeek);
  const priceScoreBps = mulDiv(T.maxPriceBps - priceBps, BPS, T.maxPriceBps - T.minPriceBps);
  const { fit, price, analyst } = T.scoreWeights;
  return { amountCents: tenderAwardCents(tender, priceBps), fitBps, analystFitBps, priceScoreBps,
    scoreBps: Math.floor((fit * fitBps + price * priceScoreBps + analyst * analystFitBps) / (fit + price + analyst)) };
}

export function tenderBidEstimate(state: Readonly<GameState>, tenderId: string, companyId: string, modelId: string, priceBps: number) {
  const tender = state.slices.world.governance.tenders[tenderId], model = governmentModel(state, companyId, modelId);
  if (!tender || !model || !bidPriceValid(priceBps)) return null;
  return bidTerms(state, tender, companyId, modelId, priceBps, state.week);
}

export function getTenderView(state: Readonly<GameState>, tenderId: string, companyId = state.playerCompanyId) {
  const tender = state.slices.world.governance.tenders[tenderId];
  if (!tender) return null;
  const { bids, ...publicTender } = tender;
  const open = tender.status === 'open' && state.week + 1 <= tender.closesWeek;
  const ownBid = bids[companyId] ?? null;
  const models = Object.values(state.slices.models.versions).filter(model => governmentModel(state, companyId, model.id)).map(model => ({
    modelId: model.id, name: model.name, fitBps: tenderFitBps(state, model.id, tender.kind),
    reason: !open ? 'Bidding is closed.' : companyAwardInJurisdiction(state.slices.world, companyId, tender)
      ? 'Your company is already delivering a programme in this jurisdiction.' : tenderModelIssue(state, tender, companyId, model, state.week),
  }));
  return { tender: publicTender, definition: TENDER_KINDS[tender.kind], jurisdiction: JURISDICTIONS[tender.jurisdictionId], ownBid, models,
    canWithdraw: !!ownBid && !ownBid.withdrawn && open && state.week + 1 < tender.closesWeek,
    canPause: tender.status === 'delivering' && tender.award?.companyId === companyId };
}

export function validateTenderCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const p = command.payload;
  if (p.kind !== 'bid_tender' && p.kind !== 'cancel_tender_bid' && p.kind !== 'set_tender_programme_paused') return governmentRejection('Choose a tender decision.', 'INVALID_COMMAND');
  const tender = state.slices.world.governance.tenders[p.tenderId];
  if (!tender) return governmentRejection('Choose an available tender.');
  if (p.kind === 'set_tender_programme_paused') {
    if (tender.status !== 'delivering' || tender.award?.companyId !== command.companyId) return governmentRejection('Choose one of your programmes currently being delivered.');
    if (tender.award.paused === p.paused) return governmentRejection(p.paused ? 'This programme is already paused.' : 'This programme is already running.', 'ALREADY_ACTIVE');
    return;
  }
  if (tender.status !== 'open' || command.issuedForWeek > tender.closesWeek) return governmentRejection('Bidding is closed.');
  if (p.kind === 'cancel_tender_bid') {
    const bid = tender.bids[command.companyId];
    if (command.issuedForWeek >= tender.closesWeek || !bid || bid.withdrawn) return governmentRejection('Choose an active bid that can be withdrawn before the closing week.');
    return;
  }
  if (!bidPriceValid(p.priceBps)) return governmentRejection('Bid a whole percentage from 70% to 100% of the award ceiling.', 'INVALID_COMMAND');
  const model = governmentModel(state, command.companyId, p.modelId);
  if (!model) return governmentRejection('Choose one of your evaluated models.');
  const issue = tenderModelIssue(state, tender, command.companyId, model, Math.min(state.week, command.issuedForWeek - 1));
  if (issue) return governmentRejection(issue);
  if (companyAwardInJurisdiction(state.slices.world, command.companyId, tender)) return governmentRejection('Finish your existing programme in this jurisdiction before bidding again.');
}

export function quoteTenderCommand(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const p = command.payload;
  if (p.kind === 'bid_tender') {
    const tender = state.slices.world.governance.tenders[p.tenderId];
    return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
      summary: `If awarded, receive ${formatMoney(tenderAwardCents(tender, p.priceBps))} on delivery. Full weekly progress uses 2 research CUw and half a researcher, for about six weeks.` };
  }
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: p.kind === 'cancel_tender_bid' ? 'Withdraw this tender bid before it closes.'
    : p.kind === 'set_tender_programme_paused' && p.paused ? 'Pause delivery. Paused weeks count toward forfeiture.' : 'Resume the paid programme with its saved delivery points.' };
}

export function applyTenderCommand(state: Readonly<GameState>, command: GameCommand, world: WorldSlice): DomainResult {
  const p = command.payload, companyId = command.companyId;
  if (p.kind === 'bid_tender') {
    world.governance.tenders[p.tenderId].bids[companyId] = { companyId, modelId: p.modelId, priceBps: p.priceBps, commandId: command.id, week: state.week, withdrawn: false };
    return { messages: [{ companyId, category: 'project', message: 'Tender bid submitted. The award is decided after bidding closes.' }] };
  }
  if (p.kind === 'cancel_tender_bid') world.governance.tenders[p.tenderId].bids[companyId].withdrawn = true;
  else if (p.kind === 'set_tender_programme_paused') world.governance.tenders[p.tenderId].award!.paused = p.paused;
  return {};
}

export function openGovernmentTenders(world: WorldSlice, week: number): void {
  for (const tender of Object.values(world.governance.tenders)) {
    if (tender.status === 'open' || tender.status === 'delivering') continue;
    const ended = tender.award?.deliveredWeek ?? tender.award?.last?.week ?? tender.closesWeek;
    if (week - ended >= 26) delete world.governance.tenders[tender.id];
  }
  for (const id of JURISDICTION_IDS) {
    const jurisdiction = world.governance.jurisdictions[id], definition = JURISDICTIONS[id];
    const offset = week - world.unlockedWeek! - T.firstTenderWeeksAfterUnlock - definition.reviewOffsetWeeks;
    const ceilingCents = T.awardCeilingGrantMultiple * definition.grantCents;
    if (offset < 0 || offset % T.intervalWeeks !== 0 || jurisdiction.budgetCents < ceilingCents + T.budgetReserveCents
      || Object.values(world.governance.tenders).some(tender => tender.jurisdictionId === id && (tender.status === 'open' || tender.status === 'delivering'))) continue;
    const serial = world.governance.nextTenderSerial++, tenderId = `tender-${serial}`;
    // Each jurisdiction alternates its advertised programmes even when one opening is skipped.
    const kind = offset / T.intervalWeeks % 2 === 0 ? 'research' : 'operations';
    world.governance.tenders[tenderId] = { id: tenderId, serial, jurisdictionId: id, kind, openedWeek: week, closesWeek: week + T.biddingWeeks,
      level: certificationLevel(jurisdiction), ceilingCents, status: 'open', bids: {}, award: null };
  }
}

export function reserveGovernmentTenders(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  const messages: NonNullable<DomainResult['messages']> = [], workRequests: WorkRequest[] = [];
  for (const tender of Object.values(world.governance.tenders)) {
    if (tender.status === 'open' && tender.closesWeek <= ctx.week) {
      const jurisdiction = world.governance.jurisdictions[tender.jurisdictionId];
      const qualified = Object.values(tender.bids).flatMap(bid => {
        const model = governmentModel(state, bid.companyId, bid.modelId);
        if (!model || bid.withdrawn || tenderModelIssue(state, tender, bid.companyId, model, ctx.week - 1)
          || companyAwardInJurisdiction(world, bid.companyId, tender)) return [];
        const terms = bidTerms(state, tender, bid.companyId, bid.modelId, bid.priceBps, ctx.week);
        return terms.amountCents + T.budgetReserveCents > jurisdiction.budgetCents ? [] : [{ bid, terms }];
      }).sort((a, b) => b.terms.scoreBps - a.terms.scoreBps || a.bid.priceBps - b.bid.priceBps || a.bid.commandId.localeCompare(b.bid.commandId));
      const winner = qualified[0];
      if (!winner) { tender.status = 'unawarded'; continue; }
      const { bid, terms } = winner;
      jurisdiction.budgetCents -= terms.amountCents;
      tender.status = 'delivering';
      tender.award = { companyId: bid.companyId, modelId: bid.modelId, amountCents: terms.amountCents, scoreBps: terms.scoreBps, fitBps: terms.fitBps,
        companyPoints: 0, partnerPoints: 0, requiredPoints: T.points, paused: false, ineligibleWeeks: 0, last: null, deliveredWeek: null };
      messages.push({ companyId: bid.companyId, category: 'project', message: `Won ${TENDER_KINDS[tender.kind].name}. ${formatMoney(terms.amountCents)} is held for completed delivery.` });
    }
    const award = tender.award;
    if (tender.status !== 'delivering' || !award || award.paused) continue;
    const model = governmentModel(state, award.companyId, award.modelId);
    if (!model || tenderModelIssue(state, tender, award.companyId, model, ctx.week - 1)) continue;
    workRequests.push({ id: workId(tender.id), companyId: award.companyId, taskId: tender.id, category: 'research', workloadKind: 'general',
      normalizedWorkCUw: T.requestedWorkCUwPerWeek, memoryMU: 0, priority: 60, poolId: 'auto',
      staffDemand: [{ role: 'research', staffWeeks: T.requestedResearchStaffWeeksPerWeek }],
      supervision: { role: 'research', workPerStaffWeek: mulDiv(T.requestedWorkCUwPerWeek, RESOURCE_SCALE, T.requestedResearchStaffWeeksPerWeek) } });
  }
  return { messages, workRequests };
}

export function resolveGovernmentTenders(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  const facts: NonNullable<DomainResult['facts']> = [], messages: NonNullable<DomainResult['messages']> = [];
  for (const tender of Object.values(world.governance.tenders)) {
    const award = tender.award;
    if (tender.status !== 'delivering' || !award) continue;
    const model = governmentModel(state, award.companyId, award.modelId);
    const issue = award.paused ? 'Programme paused.' : model ? tenderModelIssue(state, tender, award.companyId, model, ctx.week - 1) : 'The awarded model is unavailable.';
    if (issue) {
      award.ineligibleWeeks++;
      award.last = { week: ctx.week, companyPoints: 0, partnerPoints: 0, reason: issue };
      if (award.ineligibleWeeks >= T.forfeitAfterIneligibleWeeks) {
        const jurisdiction = world.governance.jurisdictions[tender.jurisdictionId];
        jurisdiction.budgetCents = Math.min(GOVERNMENT_AID_RULES.budgetCapCents, jurisdiction.budgetCents + award.amountCents);
        tender.status = 'forfeited';
        messages.push({ companyId: award.companyId, category: 'project', message: 'The tender was forfeited after eight paused or ineligible weeks. The award returned to the jurisdiction.' });
      }
      continue;
    }
    const remaining = award.requiredPoints - award.companyPoints - award.partnerPoints;
    const work = ctx.resources.computeGrants.find(grant => grant.requestId === workId(tender.id))?.hardwareEffectiveCUw ?? 0;
    const fitBps = tenderFitBps(state, award.modelId, tender.kind, ctx.week - 1), outputBps = Math.min(BPS, slotOutputBps(fitBps));
    const companyPoints = Math.min(remaining, mulDiv(work, T.maxPlayerPointsPerWeek * outputBps, T.requestedWorkCUwPerWeek * BPS));
    const partnerPoints = Math.min(remaining - companyPoints, mulDiv(companyPoints, T.partnerPointsPerPlayerPoint.numerator, T.partnerPointsPerPlayerPoint.denominator));
    award.companyPoints += companyPoints;
    award.partnerPoints += partnerPoints;
    award.last = { week: ctx.week, companyPoints, partnerPoints, reason: companyPoints ? '' : 'Delivery needs research compute and researcher supervision.' };
    if (companyPoints + partnerPoints === remaining) {
      tender.status = 'delivered'; award.deliveredWeek = ctx.week;
      facts.push({ id: `government-tender:${tender.id}`, companyId: award.companyId, week: ctx.week, sourceId: tender.id,
        category: 'revenue', amountCents: award.amountCents, kind: 'receipt', label: TENDER_KINDS[tender.kind].name });
      messages.push({ companyId: award.companyId, category: 'project', message: `Delivered ${TENDER_KINDS[tender.kind].name} and received ${formatMoney(award.amountCents)}.` });
    }
  }
  return { facts, messages };
}

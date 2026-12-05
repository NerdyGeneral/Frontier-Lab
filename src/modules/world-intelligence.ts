import { INTEL_RULES, INTEL_TOPICS } from '../content/governance/intelligence';
import type { IntelPayload, IntelReport, WorldSlice } from '../contracts/world';
import type { CommandPayload, CommandQuote, DomainResult, GameCommand, GameState, ModuleContext, Rejection } from '../contracts/types';
import type { SlotAssignment } from '../contracts/fleet';
import { isRetiredSlot } from '../contracts/fleet';
import { isBankrupt } from '../core/cash-crisis';
import { formatMoney } from '../core/math';
import { effectiveGovernance, getGovernanceSlot, governanceCorruptionBps } from './governance-profile';
import { tenderFitBps } from './world-tenders';

export const INTELLIGENCE_COMMAND = 'commission_intelligence_report' as const;
const ANALYST = 'market.intelligence-analyst';
const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);
const reportFee = (id: string) => `world-intel:${id}:fee`;

function lastAnalyst(state: Readonly<GameState>, companyId: string) {
  return getGovernanceSlot(state, companyId, ANALYST) ?? getGovernanceSlot(state, companyId, ANALYST, state.week - 1);
}

function intelligenceBand(fitBps: number): number {
  return Math.max(INTEL_RULES.minBandBps, Math.min(INTEL_RULES.maxBandBps, Math.floor((10_000 - fitBps) / INTEL_RULES.bandDivisor)));
}

export function validateIntelligenceCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const p = command.payload;
  if (p.kind !== INTELLIGENCE_COMMAND) return { code: 'INVALID_COMMAND', message: 'Choose a rival and an intelligence topic.' };
  const rival = state.slices.markets.rivals[p.targetCompanyId];
  if (!rival || p.targetCompanyId === command.companyId || isBankrupt(state.slices.company.companies[p.targetCompanyId]))
    return { code: 'NOT_READY', message: 'Choose another company that is still operating.' };
  const { intelligence, governance } = state.slices.world;
  if (p.topic === 'tender' && (!p.tenderId || governance.tenders[p.tenderId]?.status !== 'open'
    || governance.tenders[p.tenderId].closesWeek < command.issuedForWeek))
    return { code: 'NOT_READY', message: 'Choose a tender that will still be open when the report is commissioned.' };
  const reserved = state.queuedCommands.reduce((sum, row) => row.id !== command.id && row.companyId === command.companyId
    && row.payload.kind === INTELLIGENCE_COMMAND ? sum + INTEL_TOPICS[row.payload.topic].points : sum, 0);
  const cost = INTEL_TOPICS[p.topic].points;
  if ((intelligence.pointsByCompany[command.companyId] ?? 0) - reserved < cost)
    return { code: 'NOT_READY', message: `This report needs ${cost} uncommitted intelligence points.` };
  const reports = Object.values(intelligence.reports).filter(row => row.companyId === command.companyId);
  if (reports.length >= INTEL_RULES.maxReportsPerCompany && reports.every(row => row.deliveredWeek === null))
    return { code: 'CAPACITY_EXCEEDED', message: 'Wait for an intelligence report to arrive before ordering another.' };
}

export function quoteIntelligenceCommand(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const p = command.payload;
  if (p.kind !== INTELLIGENCE_COMMAND) throw new Error('Expected an intelligence order.');
  const terms = INTEL_TOPICS[p.topic], fit = lastAnalyst(state, command.companyId)?.receipt.fitBps ?? 0;
  return { upfrontCostCents: terms.feeCents, weeklyCostDeltaCents: 0,
    summary: `${terms.name} costs ${formatMoney(terms.feeCents)} and ${terms.points} intelligence points. It arrives a week after commissioning. Measured ranges extend up to ${intelligenceBand(fit) / 100} points either side.` };
}

export function applyIntelligenceCommand(state: Readonly<GameState>, command: GameCommand, world: WorldSlice): DomainResult {
  const p = command.payload;
  if (p.kind !== INTELLIGENCE_COMMAND) throw new Error('Expected an intelligence order.');
  const owner = command.companyId, terms = INTEL_TOPICS[p.topic], intelligence = world.intelligence;
  const old = Object.values(intelligence.reports).filter(row => row.companyId === owner);
  if (old.length >= INTEL_RULES.maxReportsPerCompany) {
    const oldest = old.filter(row => row.deliveredWeek !== null).sort((a, b) => a.commissionedWeek - b.commissionedWeek || byId(a, b))[0];
    if (oldest) delete intelligence.reports[oldest.id];
  }
  const analystFitBps = lastAnalyst(state, owner)?.receipt.fitBps ?? 0;
  const id = `intel-${intelligence.nextSerial++}`;
  intelligence.pointsByCompany[owner] -= terms.points;
  intelligence.reports[id] = { id, companyId: owner, targetCompanyId: p.targetCompanyId, topic: p.topic, tenderId: p.tenderId ?? null,
    commissionedWeek: state.week, deliveredWeek: null, analystFitBps, bandBps: intelligenceBand(analystFitBps), pointsSpent: terms.points,
    feePaidCents: terms.feeCents, detectedByTarget: false, payload: null };
  return { facts: [{ id: reportFee(id), sourceId: id, companyId: owner, week: state.week, category: 'operating', kind: 'expense',
    amountCents: terms.feeCents, label: terms.name }], messages: [{ category: 'project', companyId: owner, message: `${terms.name} commissioned for Week ${state.week + 1}.` }] };
}

const range = (value: number, bandBps: number) => ({ low: Math.max(0, value - bandBps), high: Math.min(10_000, value + bandBps) });

function observeRival(state: Readonly<GameState>, report: IntelReport): IntelPayload {
  const target = report.targetCompanyId, band = report.bandBps;
  const models = state.slices.models.versions;
  switch (report.topic) {
    case 'fleet': return { topic: 'fleet', slots: Object.values(state.slices.fleet.assignments).filter(row => row.companyId === target && row.status === 'active' && !isRetiredSlot(row.slotId))
      .sort(byId).slice(0, 24).map(row => {
        const fit = range(state.slices.fleet.receipts[row.id]?.fitBps ?? 0, band);
        return { slotId: row.slotId, modelName: models[row.modelId]?.name ?? 'Unavailable model', fitLowBps: fit.low, fitHighBps: fit.high };
      }) };
    case 'governance': {
      const audited = Object.values(models).filter(model => model.companyId === target).sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || byId(a, b))
        .flatMap(model => {
          const profile = effectiveGovernance(state, model.id);
          if (!profile) return [];
          const measured = range(profile.alignment, band);
          return [{ modelName: model.name, stat: 'alignment' as const, lowBps: measured.low, highBps: measured.high }];
        }).slice(0, 6);
      return { topic: 'governance', certificates: Object.values(state.slices.world.governance.certificates).filter(row => row.companyId === target && row.status === 'valid')
        .sort(byId).slice(0, 24).map(row => ({ jurisdictionId: row.jurisdictionId, level: row.level })), audits: audited,
        corruptedModels: Object.keys(state.slices.world.containment.corruptionBps).filter(id => models[id]?.companyId === target && governanceCorruptionBps(state, id) >= 5000).length };
    }
    case 'roadmap': return { topic: 'roadmap', campaign: state.slices.markets.rivals[target]?.campaign?.kind ?? 'Reviewing options',
      queuedTraining: state.queuedCommands.filter(row => row.companyId === target && row.payload.kind === 'start_training').length,
      nextPlanWeek: state.slices.markets.rivals[target]?.nextPlanWeek ?? state.week };
    case 'tender': {
      const tender = state.slices.world.governance.tenders[report.tenderId ?? ''], bid = tender?.bids[target];
      const filed = !!bid && !bid.withdrawn;
      const price = filed ? range(bid.priceBps, band) : { low: 7000, high: 10_000 };
      const fit = filed && tender ? range(tenderFitBps(state, bid.modelId, tender.kind), band) : { low: 0, high: 10_000 };
      return { topic: 'tender', tenderId: report.tenderId ?? '', filed, priceLowBps: price.low, priceHighBps: price.high, fitLowBps: fit.low, fitHighBps: fit.high };
    }
  }
}

export function intelligenceCommit(state: Readonly<GameState>, world: WorldSlice, context: ModuleContext): DomainResult {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const report of Object.values(world.intelligence.reports).sort(byId)) {
    if (report.deliveredWeek !== null || report.commissionedWeek + INTEL_RULES.deliveryWeeks > context.week) continue;
    const target = lastAnalyst(state, report.targetCompanyId);
    report.payload = observeRival(state, report);
    report.deliveredWeek = context.week;
    report.detectedByTarget = !!target && target.receipt.fitBps >= report.analystFitBps;
    messages.push({ category: 'project', companyId: report.companyId, message: `${INTEL_TOPICS[report.topic].name} is ready in Rival intelligence.` });
    if (report.detectedByTarget) messages.push({ category: 'project', companyId: report.targetCompanyId, message: 'Your analyst detected a rival intelligence report.' });
  }
  return { messages };
}

export function intelligenceResolve(state: Readonly<GameState>, world: WorldSlice, context: ModuleContext): void {
  for (const company of Object.values(state.slices.company.companies)) {
    if (isBankrupt(company)) continue;
    const analyst = getGovernanceSlot(state, company.id, ANALYST, context.week);
    const assignment = Object.values(state.slices.fleet.assignments).some(item => item.companyId === company.id && item.slotId === ANALYST && item.status === 'active');
    const points = analyst?.receipt.outputUnits ?? (assignment ? 0 : INTEL_RULES.emptySlotPoints);
    world.intelligence.pointsByCompany[company.id] = Math.min(INTEL_RULES.maxStoredPoints, (world.intelligence.pointsByCompany[company.id] ?? 0) + points);
  }
}

export function intelligenceAutomationCandidate(state: Readonly<GameState>, assignment: SlotAssignment): CommandPayload | undefined {
  const { governance, intelligence } = state.slices.world, companyId = assignment.companyId;
  const tenders = Object.values(governance.tenders).filter(row => row.status === 'open' && row.closesWeek >= state.week + 1
    && row.bids[companyId] && !row.bids[companyId].withdrawn).sort(byId);
  const rivals = Object.values(state.slices.markets.rivals).filter(row => !row.withdrawn && row.companyId !== companyId)
    .sort((a, b) => a.companyId.localeCompare(b.companyId));
  for (const tender of tenders) {
    const ranked = [...rivals].sort((a, b) => Number(!!tender.bids[b.companyId]) - Number(!!tender.bids[a.companyId]));
    for (const rival of ranked) {
      if (Object.values(intelligence.reports).some(row => row.companyId === companyId && row.targetCompanyId === rival.companyId && row.tenderId === tender.id)) continue;
      const payload = { kind: INTELLIGENCE_COMMAND, targetCompanyId: rival.companyId, topic: 'tender', tenderId: tender.id } as const;
      return validateIntelligenceCommand(state, { id: 'intel-automation-preview', companyId, issuedForWeek: state.week + 1, payload }) ? undefined : payload;
    }
  }
}

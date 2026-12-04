import type { CommandPayload, CommandQuote, DomainResult, GameCommand, GameContent, GameState, ModuleContext, Rejection } from '../contracts/types';
import type { Certificate, LawLevel, WorldSlice } from '../contracts/world';
import { AI_LAWS, GOVERNMENT_AID_RULES as AID, GRANT_RULES, JURISDICTION_IDS, JURISDICTIONS, LAW_REVIEW_RULES as REVIEW } from '../content/governance/jurisdictions';
import { formatMoney, mulDiv } from '../core/math';
import { certificationEvidenceIssue, certificationFeeCents, certificationIssue, certificationLevel, governmentGrantIssue, governmentModel,
  governmentRejection, grantKey } from './world-certificates';
import { applyTenderCommand, getTenderView, openGovernmentTenders, quoteTenderCommand, reserveGovernmentTenders, resolveGovernmentTenders, validateTenderCommand } from './world-tenders';
import { applyConsortiumCommand, quoteConsortiumCommand, resolveConsortiumMatching, validateConsortiumCommand } from './world-consortiums';
import { governanceAudit } from './governance-profile';

export { getGovernmentView, governmentJurisdictionAccessBps, governmentModelAccessBps, governmentProductAccessBps } from './world-certificates';
export { getTenderView, tenderBidEstimate, tenderFitBps } from './world-tenders';
export { getConsortiumView } from './world-consortiums';

export const GOVERNMENT_COMMANDS = ['certify_model', 'claim_government_grant', 'bid_tender', 'cancel_tender_bid',
  'set_tender_programme_paused', 'join_consortium'] as const;

export function validateGovernmentCommand(state: Readonly<GameState>, command: GameCommand, _content: GameContent): Rejection | undefined {
  if (state.slices.world.unlockedWeek === null) return governmentRejection('Act IV opens when Act III is complete.');
  if (!state.slices.company.companies[command.companyId]) return governmentRejection('The company does not exist.', 'UNKNOWN_COMPANY');
  const p = command.payload;
  if (p.kind === 'certify_model' || p.kind === 'claim_government_grant') {
    const jurisdiction = state.slices.world.governance.jurisdictions[p.jurisdictionId];
    if (!jurisdiction) return governmentRejection('Choose an available jurisdiction.', 'INVALID_COMMAND');
    const model = governmentModel(state, command.companyId, p.modelId);
    if (!model) return governmentRejection('Choose one of your evaluated models.');
    const atWeek = Math.min(state.week, command.issuedForWeek - 1);
    const issue = p.kind === 'certify_model' ? certificationIssue(state, jurisdiction, model, atWeek) : governmentGrantIssue(state, jurisdiction, model, atWeek);
    if (issue) return governmentRejection(issue);
    return;
  }
  if (p.kind === 'join_consortium') return validateConsortiumCommand(state, { ...command, payload: p });
  return validateTenderCommand(state, command);
}

export function quoteGovernmentCommand(state: Readonly<GameState>, command: GameCommand, _content: GameContent): CommandQuote {
  const p = command.payload;
  if (p.kind === 'certify_model') {
    const jurisdiction = state.slices.world.governance.jurisdictions[p.jurisdictionId], definition = JURISDICTIONS[p.jurisdictionId];
    const level = certificationLevel(jurisdiction), model = state.slices.models.versions[p.modelId];
    return { upfrontCostCents: certificationFeeCents(state, command.companyId, level, Math.min(state.week, command.issuedForWeek - 1)), weeklyCostDeltaCents: 0,
      summary: `Certify ${model.name} at ${AI_LAWS[level].name} in ${definition.name}. This jurisdiction represents ${definition.marketWeight}% of every market segment.` };
  }
  if (p.kind === 'claim_government_grant') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: `Receive a one-time ${formatMoney(JURISDICTIONS[p.jurisdictionId].grantCents)} research grant.` };
  if (p.kind === 'join_consortium') return quoteConsortiumCommand({ ...command, payload: p });
  return quoteTenderCommand(state, command);
}

export function applyGovernmentCommand(state: Readonly<GameState>, command: GameCommand, world: WorldSlice, content: GameContent): DomainResult {
  const p = command.payload, companyId = command.companyId;
  if (p.kind === 'certify_model') {
    const jurisdiction = world.governance.jurisdictions[p.jurisdictionId], level = certificationLevel(jurisdiction);
    const model = state.slices.models.versions[p.modelId], atWeek = Math.min(state.week, command.issuedForWeek - 1);
    const id = `${p.jurisdictionId}:${companyId}:${model.id}:${command.id}`;
    const feePaidCents = quoteGovernmentCommand(state, command, content).upfrontCostCents;
    for (const older of Object.values(world.governance.certificates)) {
      if (older.jurisdictionId !== p.jurisdictionId || older.companyId !== companyId || older.modelId !== model.id || older.status === 'superseded') continue;
      if (older.level > level) continue;
      older.status = 'superseded'; older.reason = null;
    }
    world.governance.certificates[id] = { id, jurisdictionId: p.jurisdictionId, companyId, modelId: model.id, level,
      auditReportId: governanceAudit(state, model.id, atWeek)!.reportId, issuedWeek: state.week, feePaidCents, commandId: command.id, status: 'valid', reason: null };
    const jurisdictionName = JURISDICTIONS[p.jurisdictionId].name;
    return { facts: [{ id: `government-certification:${command.id}`, companyId, week: state.week, sourceId: id,
      category: 'operating', kind: 'expense', amountCents: feePaidCents, label: `Certification audit · ${jurisdictionName}` }],
    messages: [{ companyId, category: 'project', message: `${model.name} received tier ${level} certification in ${jurisdictionName}.` }] };
  }
  if (p.kind === 'claim_government_grant') {
    const jurisdiction = world.governance.jurisdictions[p.jurisdictionId], definition = JURISDICTIONS[p.jurisdictionId];
    const amountCents = definition.grantCents, id = grantKey(p.jurisdictionId, companyId);
    jurisdiction.budgetCents -= amountCents;
    world.governance.grants[id] = { jurisdictionId: p.jurisdictionId, companyId, modelId: p.modelId, week: state.week, amountCents, commandId: command.id };
    return { facts: [{ id: `government-grant:${command.id}`, companyId, week: state.week, sourceId: id,
      category: GRANT_RULES.ledgerCategory, kind: 'receipt', amountCents, label: definition.name + ' research grant' }],
    messages: [{ companyId, category: 'project', message: `Received a ${formatMoney(amountCents)} research grant from ${definition.name}.` }] };
  }
  if (p.kind === 'join_consortium') return applyConsortiumCommand(state, { ...command, payload: p }, world);
  return applyTenderCommand(state, command, world);
}

function certificateRecheckIssue(state: Readonly<GameState>, certificate: Certificate, level: LawLevel, week: number): string | null {
  const model = governmentModel(state, certificate.companyId, certificate.modelId);
  if (!model) return 'This model is unavailable.';
  if (certificate.level < level) return `This jurisdiction now requires a tier ${level} certificate.`;
  return certificationEvidenceIssue(state, model, certificate.level, week - 1);
}

export function governanceCommit(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  if (world.unlockedWeek === null) return {};
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const district of Object.values(world.governance.jurisdictions)) {
    if (!district.proposal || district.proposal.effectiveWeek > ctx.week) continue;
    district.level = district.proposal.level;
    district.proposal = null;
    messages.push({ companyId: state.playerCompanyId, category: 'project', message: `${JURISDICTIONS[district.id].name} enacted tier ${district.level} AI law.` });
  }
  const current = new Set<string>();
  const certificates = Object.values(world.governance.certificates).sort((a, b) => b.level - a.level || b.issuedWeek - a.issuedWeek || a.id.localeCompare(b.id));
  for (const certificate of certificates) {
    if (certificate.status === 'superseded') continue;
    const district = world.governance.jurisdictions[certificate.jurisdictionId];
    const key = `${certificate.jurisdictionId}:${certificate.companyId}:${certificate.modelId}`;
    if (current.has(key)) {
      certificate.status = 'superseded'; certificate.reason = null;
      continue;
    }
    const issue = certificateRecheckIssue(state, certificate, district.level, ctx.week), status = issue ? 'suspended' : 'valid';
    if (!issue) current.add(key);
    if (status !== certificate.status) {
      const label = state.slices.models.versions[certificate.modelId]?.name ?? certificate.modelId;
      messages.push({ companyId: certificate.companyId, category: 'project', message: issue
        ? `${JURISDICTIONS[district.id].name} suspended ${label}’s certificate. ${issue}`
        : `${label}’s certificate in ${JURISDICTIONS[district.id].name} is valid again.` });
    }
    certificate.status = status;
    certificate.reason = issue;
  }
  openGovernmentTenders(world, ctx.week);
  return { messages };
}

/** NPC-only government budgets and aid. No company ledger entries are issued. */
function resolveGovernmentAid(world: WorldSlice, week: number): void {
  for (const district of Object.values(world.governance.jurisdictions)) {
    const terms = JURISDICTIONS[district.id], available = district.budgetCents + terms.appropriationCents;
    const affordable = Math.max(0, Math.floor((available - AID.reserveFloorCents) / AID.costPerCUCents));
    const defenceCU = world.containment.threat && district.readinessBps >= AID.qualifiedReadinessBps
      ? Math.min(affordable, mulDiv(terms.computeCU, AID.defenceShareBps, 10_000)) : 0;
    const developmentCU = Math.min(terms.computeCU - defenceCU, affordable - defenceCU,
      Math.ceil((10_000 - district.readinessBps) / terms.readinessPerCUBps));
    const costCents = AID.costPerCUCents * (defenceCU + developmentCU);
    const capability = Math.floor((AID.capabilityWeights.readiness * district.readinessBps + AID.capabilityWeights.alignment * terms.alignmentBps) / 100);
    const aid = Math.floor(defenceCU * capability * terms.alignmentBps * AID.aidFactorBps / 1_000_000_000_000);
    district.readinessBps = Math.min(10_000, district.readinessBps + developmentCU * terms.readinessPerCUBps);
    district.budgetCents = Math.min(AID.budgetCapCents, available - costCents);
    district.aidTotal += aid;
    district.last = { week, defenceCU, developmentCU, costCents, aid };
  }
}

export function governanceReserve(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  // The engine applies due commands after commit handlers, so close here to
  // honor bids accepted for the advertised closing week.
  return world.unlockedWeek === null ? {} : reserveGovernmentTenders(state, world, ctx);
}

export function governanceResolve(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  if (world.unlockedWeek === null) return {};
  const result = resolveGovernmentTenders(state, world, ctx);
  resolveConsortiumMatching(state, world, ctx);
  resolveGovernmentAid(world, ctx.week);
  return result;
}

export function governancePlan(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  if (world.unlockedWeek === null) return {};
  const messages: NonNullable<DomainResult['messages']> = [];
  const high = world.pressureBps >= REVIEW.highPressureBps || world.stabilityBps < REVIEW.highStabilityBelowBps || ctx.week < world.rogueAlertUntilWeek;
  const quiet = world.pressureBps <= REVIEW.quietPressureBps && world.stabilityBps >= REVIEW.quietStabilityAtLeastBps && ctx.week >= world.rogueAlertUntilWeek;
  for (const id of JURISDICTION_IDS) {
    const district = world.governance.jurisdictions[id], terms = JURISDICTIONS[id];
    const target: LawLevel = high ? (terms.preferredLevel === 0 ? 1 : 2) : quiet ? terms.preferredLevel : district.level;
    if (district.proposal || target === district.level || (ctx.week - world.unlockedWeek + terms.reviewOffsetWeeks) % REVIEW.reviewEveryWeeks !== 0) continue;
    const effectiveWeek = ctx.week + REVIEW.noticeWeeks;
    district.proposal = { level: target, announcedWeek: ctx.week, effectiveWeek };
    messages.push({ companyId: state.playerCompanyId, category: 'project', message: `${terms.name} announced tier ${target} AI law for Week ${effectiveWeek}.` });
  }
  return { messages };
}

export function governmentAutomationCandidate(state: Readonly<GameState>, assignment: { companyId: string }, automationId: string,
  settings: { priceBps?: number }): CommandPayload | undefined {
  const companyId = assignment.companyId, world = state.slices.world;
  if (world.unlockedWeek === null) return;
  if (automationId === 'certification-renewal') {
    const successors = Object.values(state.slices.models.versions).filter(model => model.parentModelId && governmentModel(state, companyId, model.id))
      .sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.id.localeCompare(b.id));
    for (const model of successors) {
      for (const jurisdiction of Object.values(world.governance.jurisdictions)) {
        const predecessorCertified = Object.values(world.governance.certificates).some(certificate => certificate.companyId === companyId
          && certificate.modelId === model.parentModelId && certificate.jurisdictionId === jurisdiction.id);
        if (predecessorCertified && !certificationIssue(state, jurisdiction, model, state.week)) {
          return { kind: 'certify_model', jurisdictionId: jurisdiction.id, modelId: model.id };
        }
      }
    }
  }
  if (automationId === 'tender-bidding' && settings.priceBps !== undefined) {
    const tenders = Object.values(world.governance.tenders).filter(tender => tender.status === 'open' && tender.closesWeek >= state.week + 1
      && (!tender.bids[companyId] || tender.bids[companyId].withdrawn)).sort((a, b) => a.closesWeek - b.closesWeek || b.ceilingCents - a.ceilingCents || a.id.localeCompare(b.id));
    for (const tender of tenders) {
      const best = getTenderView(state, tender.id, companyId)?.models.filter(model => !model.reason)
        .sort((a, b) => b.fitBps - a.fitBps || a.modelId.localeCompare(b.modelId))[0];
      if (best) return { kind: 'bid_tender', tenderId: tender.id, modelId: best.modelId, priceBps: settings.priceBps };
    }
  }
}

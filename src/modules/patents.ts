import { CONTENT } from '../content/catalog';
import { PATENT_RULES } from '../content/patents';
import { technologyOf } from '../content/research-eras';
import { rivalResearchInterest } from '../content/rival-research-eras';
import { patentLicenceFactNamespaces } from '../contracts/patents';
import type { Patent, PatentLicence } from '../contracts/patents';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Rejection, ResearchDefinition } from '../contracts/types';
import type { ResearchSlice } from '../contracts/wave2-lab';
import { isBankrupt } from '../core/cash-crisis';
import { checkedAdd, formatMoney, mulDiv } from '../core/math';
import { researchTierBottleneck } from './research-gates';
import { buyerBudget, paymentPair } from './rival-deals';

export { PATENT_COMMANDS } from '../contracts/patents';
export const PATENT_PROGRESS_BONUS_BPS = PATENT_RULES.progressBonusBps;
export const patentId = (companyId: string, researchId: string): string => `patent:${companyId}:${researchId}`;
export const patentFeeFactId = (id: string): string => `${id}:fee`;
export const patentFeeCents = (researchFeeCents: number): number =>
  Math.max(PATENT_RULES.minFeeCents, mulDiv(researchFeeCents, PATENT_RULES.feeBps, 10000));

export function patentRoyaltyCents(researchFeeCents: number, availableBudgetCents: number): number {
  return Math.max(PATENT_RULES.minRoyaltyCents, Math.min(mulDiv(researchFeeCents, PATENT_RULES.royaltyFeeBps, 10000),
    mulDiv(availableBudgetCents, PATENT_RULES.royaltyBudgetBps, 10000)));
}

export function patentLicenceFactIds(licence: PatentLicence, week: number) {
  const { payment, receipt } = patentLicenceFactNamespaces(licence.commandId);
  return { payment: `${payment}:${week}`, receipt: `${receipt}:${week}` };
}

export function patentLicenceEndedWeek(licence: PatentLicence, patent: Patent): number | null {
  if (licence.status === 'active') return null;
  return licence.status === 'patent-expired' ? patent.expiresWeek : licence.startWeek + licence.weeksElapsed - 1;
}

const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
const knowledge = (state: Readonly<GameState>, owner: string) => state.slices.research.completedByCompany[owner] ?? [];
const definitionOf = (content: GameContent, researchId: string) => content.research.find(definition => definition.id === researchId);
const failure = (code: Rejection['code'], message: string): Rejection => ({ code, message });

function filingRejection(state: Readonly<GameState>, companyId: string, definition: ResearchDefinition | undefined,
  commandId?: string): Rejection | undefined {
  if (!definition || !knowledge(state, companyId).includes(definition.id))
    return failure('NOT_READY', 'Complete this technology before filing a patent.');
  const company = state.slices.company.companies[companyId];
  if (!company || isBankrupt(company) || company.arrearsCents)
    return failure('ARREARS', 'Settle the lab’s unpaid bills before filing a patent.');
  if (state.slices.research.patents?.[patentId(companyId, definition.id)] || state.queuedCommands.some(other =>
    other.id !== commandId && other.companyId === companyId && other.payload.kind === 'file_patent' && other.payload.researchId === definition.id))
    return failure('ALREADY_ACTIVE', 'This lab has already filed or queued a patent on this technology.');
}

function rivalInterest(state: Readonly<GameState>, rivalId: string, researchId: string, content: GameContent): boolean {
  const rival = Object.hasOwn(state.slices.markets.rivals, rivalId) && state.slices.markets.rivals[rivalId];
  if (!rival) return false;
  const technology = technologyOf(researchId, content);
  if (!technology) return true;
  const tactic = rival.campaign?.tactics?.focus ?? (rival.style === 'efficient' ? 'efficiency' : rival.style === 'enterprise' ? 'reliability' : 'reach');
  return rivalResearchInterest(tactic, technology.track);
}

function licenceOffer(state: Readonly<GameState>, patent: Patent, buyerId: string, issueWeek: number, content: GameContent, commandId?: string) {
  const research = state.slices.research;
  const licences = Object.values(research.patentLicences ?? {});
  const definition = definitionOf(content, patent.researchId);
  const selling = buyerId !== state.playerCompanyId;
  const interested = !selling || rivalInterest(state, buyerId, patent.researchId, content);
  const startWeek = Math.max(state.week, issueWeek) + 1;
  const termWeeks = Math.max(0, Math.min(PATENT_RULES.maxLicenceWeeks, patent.expiresWeek - startWeek));
  const buyer = Object.hasOwn(state.slices.company.companies, buyerId) && state.slices.company.companies[buyerId];
  const activeRival = selling ? state.slices.markets.rivals[buyerId] : state.slices.markets.rivals[patent.companyId];
  const availableCents = buyer ? buyerBudget(state, buyerId, content) : 0;
  const royaltyCents = definition && buyer ? patentRoyaltyCents(definition.feeCents, availableCents) : null;

  let rejection: Rejection | undefined;
  if (selling ? patent.companyId !== state.playerCompanyId : !activeRival) {
    rejection = failure('NOT_READY', selling ? 'Choose one of your lab’s patents.' : 'Choose a patent held by a rival lab.');
  } else if (patent.status !== 'active' || !termWeeks || !definition) {
    rejection = failure('NOT_READY', 'This patent expires before a licence can begin.');
  } else if (!buyer || isBankrupt(buyer) || !activeRival || (selling && activeRival.withdrawn)) {
    rejection = failure('NOT_READY', 'Choose a rival that is still operating.');
  } else if (licences.some(licence => licence.patentId === patent.id && licence.licenseeId === buyerId)
    || state.queuedCommands.some(other => {
      if (other.id === commandId || other.companyId !== state.playerCompanyId) return false;
      const payload = other.payload;
      return selling ? payload.kind === 'license_patent_to_rival' && payload.patentId === patent.id && payload.rivalId === buyerId
        : payload.kind === 'buy_patent_licence' && payload.patentId === patent.id;
    })) {
    rejection = failure('ALREADY_ACTIVE', 'This buyer already has or has queued a licence for this patent.');
  } else if (!interested) {
    rejection = failure('NOT_READY', 'This technology is outside the rival’s research interests.');
  } else if (!selling && !definition.requires.every(id => knowledge(state, buyerId).includes(id))
    && !Object.values(research.projects).some(project => project.companyId === buyerId && project.researchId === patent.researchId && project.status !== 'cancelled')) {
    rejection = failure('NOT_READY', 'Complete the technology’s prerequisites or start a project on it before buying a licence.');
  } else if (royaltyCents === null || availableCents < PATENT_RULES.budgetCoverMultiple * royaltyCents) {
    rejection = failure('INSUFFICIENT_FUNDS', 'The buyer’s available budget must cover four weekly royalties.');
  }
  return { interested, startWeek, termWeeks: termWeeks || null, royaltyCents, rejection };
}

function patentForCommand(state: Readonly<GameState>, patentKey: string): Patent | undefined {
  const patents = state.slices.research.patents;
  return patents && Object.hasOwn(patents, patentKey) ? patents[patentKey] : undefined;
}

export function validatePatentCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const payload = command.payload;
  if (payload.kind === 'file_patent') return filingRejection(state, command.companyId, definitionOf(content, payload.researchId), command.id);
  if (payload.kind !== 'license_patent_to_rival' && payload.kind !== 'buy_patent_licence')
    return failure('INVALID_COMMAND', 'Choose a patent command.');
  if (command.companyId !== state.playerCompanyId) return failure('NOT_READY', 'Only the player’s lab can start a patent licence.');
  if (payload.kind === 'license_patent_to_rival' && payload.rivalId === command.companyId)
    return failure('NOT_READY', 'Choose a rival lab to license this patent to.');
  const patent = patentForCommand(state, payload.patentId);
  if (!patent) return failure('NOT_READY', 'This patent is no longer available.');
  const buyerId = payload.kind === 'license_patent_to_rival' ? payload.rivalId : command.companyId;
  return licenceOffer(state, patent, buyerId, command.issuedForWeek, content, command.id).rejection;
}

export function quotePatentCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): CommandQuote {
  const payload = command.payload;
  const counterpart = payload.kind === 'license_patent_to_rival' ? payload.rivalId : command.companyId;
  if (payload.kind === 'file_patent') {
    const definition = definitionOf(content, payload.researchId)!;
    return { upfrontCostCents: patentFeeCents(definition.feeCents), weeklyCostDeltaCents: 0,
      summary: `File a non-exclusive patent on ${definition.name}. It expires in Week ${Math.max(state.week, command.issuedForWeek) + PATENT_RULES.termWeeks}.` };
  }
  if (payload.kind !== 'license_patent_to_rival' && payload.kind !== 'buy_patent_licence') throw new Error('Expected a patent licence command.');
  const patent = patentForCommand(state, payload.patentId)!;
  const offer = licenceOffer(state, patent, counterpart, command.issuedForWeek, content, command.id);
  const selling = payload.kind === 'license_patent_to_rival';
  return { upfrontCostCents: 0, weeklyCostDeltaCents: selling ? 0 : offer.royaltyCents!,
    summary: `${selling ? 'Receive' : 'Pay'} ${formatMoney(offer.royaltyCents!)} weekly for ${offer.termWeeks} weeks from Week ${offer.startWeek}. The buyer can add up to ${PATENT_PROGRESS_BONUS_BPS / 100}% of its grants to one relevant research project. Royalties are due even without a project.` };
}

export function applyPatentCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): DomainResult {
  const payload = command.payload, research = state.slices.research;
  if (payload.kind === 'file_patent') {
    const definition = definitionOf(content, payload.researchId)!;
    const id = patentId(command.companyId, definition.id), feeCents = patentFeeCents(definition.feeCents);
    const patent: Patent = { id, companyId: command.companyId, researchId: definition.id, feeCents, filedWeek: state.week,
      expiresWeek: state.week + PATENT_RULES.termWeeks, status: 'active' };
    return { updates: { research: { ...research, patents: { ...research.patents, [id]: patent } } },
      facts: [{ id: patentFeeFactId(id), sourceId: id, companyId: command.companyId, week: state.week, amountCents: feeCents,
        kind: 'expense', category: 'operating', label: `${definition.name} patent filing` }],
      messages: [{ category: 'project', companyId: command.companyId, public: command.companyId !== state.playerCompanyId,
        message: `${definition.name} patent filed. It expires in Week ${patent.expiresWeek}.` }] };
  }
  if (payload.kind !== 'license_patent_to_rival' && payload.kind !== 'buy_patent_licence') throw new Error('Expected a patent licence command.');
  const patent = patentForCommand(state, payload.patentId)!;
  const licenseeId = payload.kind === 'license_patent_to_rival' ? payload.rivalId : command.companyId;
  const { startWeek, termWeeks, royaltyCents } = licenceOffer(state, patent, licenseeId, state.week, content, command.id);
  const id = `patent-licence:${command.id}`;
  const licence: PatentLicence = { id, commandId: command.id, patentId: patent.id, researchId: patent.researchId, licensorId: patent.companyId,
    licenseeId, startWeek, termWeeks: termWeeks!, royaltyCents: royaltyCents!, weeksElapsed: 0, weeksPaid: 0, earnedCents: 0, status: 'active', payments: [] };
  return { updates: { research: { ...research, patentLicences: { ...research.patentLicences, [id]: licence } } },
    messages: licenceMessages(licence, `Patent licence begins in Week ${startWeek} at ${formatMoney(licence.royaltyCents)} per week.`) };
}

function licenceMessages(licence: PatentLicence, message: string): NonNullable<DomainResult['messages']> {
  return [licence.licensorId, licence.licenseeId].map(companyId => ({ companyId, category: 'market', message }));
}

export function commitPatents(research: ResearchSlice, week: number): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const patent of Object.values(research.patents ?? {})) if (patent.expiresWeek <= week) patent.status = 'expired';
  for (const licence of Object.values(research.patentLicences ?? {}).sort(byId)) {
    if (licence.status !== 'active' || research.patents?.[licence.patentId]?.status !== 'expired') continue;
    licence.status = 'patent-expired';
    messages.push(...licenceMessages(licence, `The ${licence.researchId} patent expired and its licence ended.`));
  }
  return messages;
}

export function resolvePatentLicences(state: Readonly<GameState>, ctx: ModuleContext, research: ResearchSlice, priorFacts: readonly LedgerFact[]) {
  const facts: LedgerFact[] = [], messages: NonNullable<DomainResult['messages']> = [];
  const licences = Object.values(research.patentLicences ?? {}).filter(licence =>
    licence.status === 'active' && licence.startWeek + licence.weeksElapsed === ctx.week).sort(byId);
  if (!licences.length) return { facts, messages };
  const running = Object.values(research.projects).filter(project => project.status === 'running'
    && !researchTierBottleneck(state, project.companyId, project.eraGate?.tier ?? null, ctx.content)).sort(byId);
  const definitions = new Map(ctx.content.research.map(definition => [definition.id, definition]));
  // Fleet draws incidents before research resolves but posts their costs at settlement.
  const incidentExpenses = new Map<string, number>();
  for (const incident of Object.values(state.slices.fleet.incidents)) {
    if (incident.week === ctx.week)
      incidentExpenses.set(incident.companyId, checkedAdd(incidentExpenses.get(incident.companyId) ?? 0, incident.responseCostCents));
  }
  for (const licence of licences) {
    licence.weeksElapsed++;
    if (buyerBudget(state, licence.licenseeId, ctx.content, [...ctx.facts, ...priorFacts, ...facts], incidentExpenses.get(licence.licenseeId)) < licence.royaltyCents) {
      licence.status = 'defaulted';
      messages.push(...licenceMessages(licence, `The ${licence.researchId} patent licence defaulted because the buyer could not cover the royalty.`));
      continue;
    }
    const project = running.find(row => row.companyId === licence.licenseeId && row.researchId === licence.researchId)
      ?? running.find(row => row.companyId === licence.licenseeId && definitions.get(row.researchId)?.requires.includes(licence.researchId));
    let computeBonus = 0, staffBonus = 0;
    if (project) {
      const requestId = `${project.id}:work`;
      const work = ctx.resources.computeGrants.find(grant => grant.requestId === requestId)?.hardwareEffectiveCUw ?? 0;
      const staff = ctx.resources.staffGrants.find(grant => grant.requestId === requestId)?.grants.find(grant => grant.role === project.role)?.staffWeeks ?? 0;
      computeBonus = Math.min(project.requiredWork - project.completedWork, mulDiv(work, PATENT_PROGRESS_BONUS_BPS, 10000));
      staffBonus = Math.min(project.requiredStaff - project.completedStaff, mulDiv(staff, PATENT_PROGRESS_BONUS_BPS, 10000));
      project.completedWork = checkedAdd(project.completedWork, computeBonus);
      project.completedStaff = checkedAdd(project.completedStaff, staffBonus);
      project.lastProgress = checkedAdd(project.lastProgress, computeBonus);
    }
    licence.payments.push({ week: ctx.week, royaltyCents: licence.royaltyCents, computeBonus, staffBonus, projectId: project?.id ?? null });
    licence.weeksPaid++;
    licence.earnedCents = checkedAdd(licence.earnedCents, licence.royaltyCents);
    facts.push(...paymentPair(licence.id, licence.licenseeId, licence.licensorId, licence.royaltyCents, ctx.week,
      patentLicenceFactIds(licence, ctx.week), 'operating', 'Patent royalty'));
    if (licence.weeksElapsed === licence.termWeeks) {
      licence.status = 'complete';
      messages.push(...licenceMessages(licence, `The ${licence.researchId} patent licence completed all ${licence.weeksPaid} weekly payments.`));
    }
  }
  return { facts, messages };
}

export function getPatentOverview(state: Readonly<GameState>, content = CONTENT, exactPatentId?: string) {
  const { research, company, markets } = state.slices, owner = state.playerCompanyId;
  const patents = Object.values(research.patents ?? {}).sort(byId), licences = Object.values(research.patentLicences ?? {}).sort(byId);
  const licenceSummary = (patent: Patent, buyerId: string) => {
    const { interested, royaltyCents, termWeeks, rejection } = licenceOffer(state, patent, buyerId, state.week + 1, content);
    return { interested, royaltyCents, termWeeks, reason: rejection?.message ?? null };
  };
  const own = patents.filter(patent => patent.companyId === owner).map(patent => {
    const patentLicences = licences.filter(licence => licence.patentId === patent.id);
    return { patent, technologyName: definitionOf(content, patent.researchId)?.name ?? patent.researchId, licences: patentLicences,
      earnedCents: patentLicences.reduce((total, licence) => checkedAdd(total, licence.earnedCents), 0),
      rivals: Object.keys(markets.rivals).sort().map(rivalId => ({ rivalId, name: company.companies[rivalId].name, ...licenceSummary(patent, rivalId) })) };
  });
  const rival = patents.filter(patent => Object.hasOwn(markets.rivals, patent.companyId) && (patent.id === exactPatentId || !knowledge(state, owner).includes(patent.researchId)
    || licences.some(licence => licence.patentId === patent.id && licence.licenseeId === owner))).map(patent => ({
    patent, technologyName: definitionOf(content, patent.researchId)?.name ?? patent.researchId,
    licensorName: company.companies[patent.companyId].name, licence: licences.find(licence => licence.patentId === patent.id && licence.licenseeId === owner) ?? null,
    ...licenceSummary(patent, owner),
  }));
  const fileable = content.research.filter(definition => knowledge(state, owner).includes(definition.id) && !research.patents?.[patentId(owner, definition.id)])
    .map(definition => ({ researchId: definition.id, name: definition.name, feeCents: patentFeeCents(definition.feeCents),
      expiresWeek: state.week + 1 + PATENT_RULES.termWeeks, reason: filingRejection(state, owner, definition)?.message ?? null }));
  const projectLicences = Object.values(research.rivalLicenses ?? {}).filter(licence => licence.sellerId === owner)
    .sort((a, b) => a.projectId.localeCompare(b.projectId));
  return { own, rival, fileable, projectLicences };
}

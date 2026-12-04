import type { RivalRackSale, RivalResearchLicense } from '../contracts/rival-deals';
import type { ResearchSlice } from '../contracts/wave2-lab';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, HardwareRack, LedgerFact, ModuleContext, Rejection } from '../contracts/types';
import { formatMoney, formatUnits, mulDiv } from '../core/math';
import { getWeeklyBaseCost } from '../core/selectors';
import { getRackCapacity } from './compute-pools';
import { operationsSuspended } from '../core/cash-crisis';
import { RIVAL_DEAL_RULES } from '../content/rival-deals';

/** Term of a research license signed when this module loaded; prefer RIVAL_DEAL_RULES.licenseWeeks.
 * A signed license keeps its own `termWeeks`. */
export const LICENSE_WEEKS = RIVAL_DEAL_RULES.licenseWeeks;
export const rackSalePrice = (rack: HardwareRack) => mulDiv(rack.referencePurchaseCents ?? rack.purchaseCents, 7, 10);
export const licenseRoyalty = (feeCents: number) => Math.max(10_000, Math.floor(feeCents / 4));

export function buyerBudget(state: Readonly<GameState>, buyerId: string, content: GameContent, facts: readonly LedgerFact[] = [], upcomingExpenseCents = 0) {
  const buyer = Object.hasOwn(state.slices.company.companies, buyerId) && state.slices.company.companies[buyerId];
  const rival = Object.hasOwn(state.slices.markets.rivals, buyerId) && state.slices.markets.rivals[buyerId];
  if (!buyer || buyer.arrearsCents || (buyerId === state.playerCompanyId
    ? operationsSuspended(state, buyerId) : !rival || rival.withdrawn)) return 0;
  const operatingReserve = getWeeklyBaseCost(state as GameState, content, buyerId) * 4;
  const pendingExpense = facts.filter(fact => fact.companyId === buyerId && fact.kind === 'expense' && !state.slices.company.postedFacts[fact.id])
    .reduce((sum, fact) => sum + fact.amountCents, upcomingExpenseCents);
  const commitments = state.queuedCommands.filter(command => command.companyId === buyerId)
    .reduce((sum, command) => sum + (command.reservedCents ?? 0), 0);
  return Math.max(0, buyer.cashCents - Math.max(operatingReserve, pendingExpense) - commitments);
}

function checkPlayer(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  if (command.companyId !== state.playerCompanyId) {
    return { code: 'NOT_READY', message: 'Rival deals are available to the player’s lab in the current campaign.' };
  }
  if (operationsSuspended(state, command.companyId)) return { code: 'ARREARS', message: 'Settle the lab’s unpaid bills before making another deal.' };
}

function rivalRackRoom(state: Readonly<GameState>, buyerId: string, content: GameContent) {
  const racks = Object.values(state.slices.compute.racks).filter(rack => rack.companyId === buyerId).length;
  return racks < content.infrastructure.maxRacksPerCompany;
}

export function validateRivalRackSale(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const playerCheck = checkPlayer(state, command, content);
  if (playerCheck) return playerCheck;
  const p = command.payload;
  if (p.kind !== 'sell_rack_to_rival') return { code: 'INVALID_COMMAND', message: 'Choose a rack and a rival.' };
  const rack = Object.hasOwn(state.slices.compute.racks, p.rackId) && state.slices.compute.racks[p.rackId];
  if (!rack || rack.companyId !== command.companyId || rack.status !== 'inventory'
    || rack.arrivalWeek >= command.issuedForWeek) return { code: 'NOT_READY', message: 'Choose a delivered, uninstalled rack in your inventory.' };
  if (state.slices.compute.rivalRackSales?.[rack.id] || state.queuedCommands.some(other => {
    const payload = other.payload;
    return other.id !== command.id && (payload.kind === 'sell_rack_to_rival' && (payload.rackId === rack.id || payload.rivalId === p.rivalId)
      || payload.kind === 'install_rack' && payload.rackId === rack.id);
  })) return { code: 'ALREADY_ACTIVE', message: 'This rack or buyer already has a commitment for the coming week.' };
  const rival = Object.hasOwn(state.slices.markets.rivals, p.rivalId) && state.slices.markets.rivals[p.rivalId];
  if (!rival || rival.withdrawn || !state.slices.compute.fleets[p.rivalId] || rackSalePrice(rack) <= 0) return { code: 'NOT_READY', message: 'Choose an active rival and a rack with resale value.' };
  if (!rivalRackRoom(state, p.rivalId, content)) return { code: 'CAPACITY_EXCEEDED', message: 'This rival has reached its rack limit.' };
  if (buyerBudget(state, p.rivalId, content) < rackSalePrice(rack)) {
    return { code: 'INSUFFICIENT_FUNDS', message: 'This rival cannot cover the price from its available budget.' };
  }
}

export function quoteRivalRackSale(state: Readonly<GameState>, command: GameCommand, content: GameContent): CommandQuote {
  if (command.payload.kind !== 'sell_rack_to_rival') throw new Error('Expected a rival rack sale.');
  const { rackId, rivalId } = command.payload, rack = state.slices.compute.racks[rackId];
  const name = state.slices.company.companies[rivalId].name;
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: `Sell the rack to ${name} for ${formatMoney(rackSalePrice(rack))} at next week’s settlement. The buyer receives ${formatUnits(getRackCapacity(rack, content))} CU of nominal hardware and can commission it with its Operations team. The transfer requires the buyer to cover the purchase at settlement.` };
}

export function applyRivalRackSale(state: Readonly<GameState>, command: GameCommand): DomainResult {
  if (command.payload.kind !== 'sell_rack_to_rival') throw new Error('Expected a rival rack sale.');
  const compute = structuredClone(state.slices.compute), { rackId, rivalId } = command.payload;
  (compute.rivalRackSales ??= {})[rackId] = { commandId: command.id, buyerId: rivalId, sellerId: command.companyId, rackId,
    originalLocation: compute.racks[rackId].location, shippedWeek: state.week, priceCents: rackSalePrice(compute.racks[rackId]), settled: false };
  return { updates: { compute } };
}

export function rivalRackFactIds(deal: RivalRackSale) {
  return { payment: 'rival-rack-purchase:' + deal.commandId, receipt: 'rival-rack-sale:' + deal.commandId };
}

export function paymentPair(sourceId: string, buyerId: string, sellerId: string, amountCents: number, week: number,
  ids: { payment: string; receipt: string }, expenseCategory: 'capital' | 'operating', label: string): LedgerFact[] {
  return [
    { id: ids.payment, sourceId, companyId: buyerId, week, amountCents, kind: 'expense', category: expenseCategory, label },
    { id: ids.receipt, sourceId, companyId: sellerId, week, amountCents, kind: 'receipt', category: 'revenue', label },
  ];
}

export function settleRivalRackSales(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const pending = Object.values(state.slices.compute.rivalRackSales ?? {}).filter(deal => !deal.settled);
  if (!pending.length) return {};
  const compute = structuredClone(state.slices.compute), facts: LedgerFact[] = [], messages: NonNullable<DomainResult['messages']> = [];
  for (const deal of pending) {
    const rack = compute.racks[deal.rackId], buyer = state.slices.company.companies[deal.buyerId];
    if (!rack || rack.companyId !== deal.sellerId || rack.status !== 'inventory' || !rivalRackRoom(state, deal.buyerId, ctx.content)
      || buyerBudget(state, deal.buyerId, ctx.content, [...ctx.facts, ...facts]) < deal.priceCents) {
      delete compute.rivalRackSales![deal.rackId];
      messages.push({ companyId: deal.sellerId, category: 'market', message: `The rack sale to ${buyer.name} did not settle. Check inventory and the buyer’s available budget.` });
      continue;
    }
    const source = compute.fleets[deal.sellerId], destination = compute.fleets[deal.buyerId];
    destination.deliveredEquipmentIds.push(rack.id);
    destination.inventory[rack.id] = source.inventory[rack.id];
    source.deliveredEquipmentIds = source.deliveredEquipmentIds.filter(id => id !== rack.id);
    delete source.inventory[rack.id];
    rack.companyId = buyer.id;
    rack.location = 'colocation';
    compute.rivalRackSales![rack.id].settled = true;
    facts.push(...paymentPair(rack.id, deal.buyerId, deal.sellerId, deal.priceCents, ctx.week, rivalRackFactIds(deal), 'capital', 'Rival accelerator transfer'));
    messages.push({ companyId: deal.sellerId, category: 'market', message: `${buyer.name} paid ${formatMoney(deal.priceCents)} for your rack. It is now in their hardware inventory.` });
  }
  return { updates: { compute }, facts, messages };
}

export function validateRivalLicense(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const playerCheck = checkPlayer(state, command, content);
  if (playerCheck) return playerCheck;
  if (command.payload.kind !== 'license_research_to_rival') return { code: 'INVALID_COMMAND', message: 'Choose a rival research project.' };
  const { projectId } = command.payload, research = state.slices.research;
  const project = Object.hasOwn(research.projects, projectId) && research.projects[projectId];
  if (!project || project.status !== 'running' || !state.slices.markets.rivals[project.companyId]) {
    return { code: 'NOT_READY', message: 'A rival must have an active, funded discovery project.' };
  }
  if (!(research.completedByCompany[command.companyId] ?? []).includes(project.researchId)) {
    return { code: 'NOT_READY', message: 'Finish and unlock this discovery before licensing it.' };
  }
  if (research.rivalLicenses?.[projectId] || state.queuedCommands.some(other => other.id !== command.id
    && other.payload.kind === 'license_research_to_rival' && other.payload.projectId === projectId)) {
    return { code: 'ALREADY_ACTIVE', message: 'A license has already been committed for this rival’s project.' };
  }
  const method = content.research.find(item => item.id === project.researchId)!;
  if (buyerBudget(state, project.companyId, content) < licenseRoyalty(method.feeCents)) {
    return { code: 'INSUFFICIENT_FUNDS', message: 'This rival cannot cover the royalty from its available budget.' };
  }
}

export function quoteRivalLicense(state: Readonly<GameState>, command: GameCommand, content: GameContent): CommandQuote {
  if (command.payload.kind !== 'license_research_to_rival') throw new Error('Expected a rival research license.');
  const project = state.slices.research.projects[command.payload.projectId];
  const method = content.research.find(item => item.id === project.researchId)!;
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: `License ${method.name} to ${state.slices.company.companies[project.companyId].name} for ${RIVAL_DEAL_RULES.licenseWeeks} weeks at ${formatMoney(licenseRoyalty(method.feeCents))} per week of paid use. The license can add up to 50% more research progress to work they perform. Payments require actual extra progress and available buyer cash.` };
}

export function applyRivalLicense(state: Readonly<GameState>, command: GameCommand, content: GameContent): DomainResult {
  if (command.payload.kind !== 'license_research_to_rival') throw new Error('Expected a rival research license.');
  const research = structuredClone(state.slices.research), project = research.projects[command.payload.projectId];
  const method = content.research.find(item => item.id === project.researchId)!;
  (research.rivalLicenses ??= {})[project.id] = { commandId: command.id, projectId: project.id, researchId: project.researchId,
    buyerId: project.companyId, sellerId: command.companyId, royaltyCents: licenseRoyalty(method.feeCents), startedWeek: state.week, termWeeks: RIVAL_DEAL_RULES.licenseWeeks, payments: [] };
  return { updates: { research }, messages: [{ companyId: command.companyId, category: 'market', message: `${method.name} licensed for ${RIVAL_DEAL_RULES.licenseWeeks} weeks. Royalties are due when the rival gains usable research progress.` }] };
}

export function rivalLicenseFactIds(license: RivalResearchLicense, week: number) {
  const key = license.commandId + ':' + week;
  return { payment: 'rival-license-paid:' + key, receipt: 'rival-license-royalty:' + key };
}

export function applyRivalLicenseProgress(state: Readonly<GameState>, ctx: ModuleContext, research: ResearchSlice): LedgerFact[] {
  const facts: LedgerFact[] = [];
  for (const license of Object.values(research.rivalLicenses ?? {})) {
    if (ctx.week < license.startedWeek || ctx.week >= license.startedWeek + license.termWeeks || license.payments.some(payment => payment.week === ctx.week)) continue;
    const project = research.projects[license.projectId];
    if (project.status !== 'running' || buyerBudget(state, license.buyerId, ctx.content, [...ctx.facts, ...facts]) < license.royaltyCents) continue;
    const requestId = project.id + ':work';
    const work = ctx.resources.computeGrants.find(grant => grant.requestId === requestId)?.hardwareEffectiveCUw ?? 0;
    const staff = ctx.resources.staffGrants.find(grant => grant.requestId === requestId)?.grants.find(grant => grant.role === project.role)?.staffWeeks ?? 0;
    const computeBonus = Math.min(project.requiredWork - project.completedWork, Math.floor(work / 2));
    const staffBonus = Math.min(project.requiredStaff - project.completedStaff, Math.floor(staff / 2));
    if (!computeBonus && !staffBonus) continue;
    project.completedWork += computeBonus;
    project.completedStaff += staffBonus;
    project.lastProgress += computeBonus;
    license.payments.push({ week: ctx.week, computeBonus, staffBonus });
    facts.push(...paymentPair(project.id, license.buyerId, license.sellerId, license.royaltyCents, ctx.week, rivalLicenseFactIds(license, ctx.week), 'operating', 'Discovery royalty'));
  }
  return facts;
}

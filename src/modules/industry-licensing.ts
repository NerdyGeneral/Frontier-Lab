import { CHIP_LICENSE_RULES } from '../content/industry/chip-licensing';
import { chipProductionTerms } from '../content/silicon-market';
import type { ChipLicense, IndustrySlice } from '../contracts/industry';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Rejection } from '../contracts/types';
import type { ChipBatch, ChipDesign, ChipFoundry } from '../contracts/wave4-hardware';
import { canonicalStateHash } from '../core/canonical';
import { checkedAdd, formatMoney, mulDiv } from '../core/math';
import { RIVAL_INDUSTRY_RULES } from '../content/industry/rival-industry';
import { chipDesignValues } from '../content/wave4-hardware';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { committedCompanyRackCount } from './industry-fab-capacity';
import { buyerBudget, paymentPair } from './rival-deals';
import { royaltyLimitRejection } from './royalty-limits';
import { getStaffPointProfile } from './workforce-points';

export function chipEngineeringFingerprint(design: Pick<ChipDesign, 'spec' | 'successor'>): string {
  // The successor keeps its parent's specification. The old engineering-history
  // fingerprint also includes player and prototype IDs, so licences use the neutral parent key.
  const parentFingerprint = canonicalStateHash({ spec: design.spec, successor: null });
  if (!design.successor) return parentFingerprint;
  // Generation 2 keeps its original key; later generations add their full upgrade path.
  return canonicalStateHash({ spec: design.spec, successor: design.successor.generation > 2
    ? { improvement: design.successor.improvement, lineage: design.successor.lineage, parentFingerprint }
    : { improvement: design.successor.improvement, parentFingerprint } });
}

export function chipLicenseRoyaltyCents(designFeeCents: number, budgetCents: number): number {
  return Math.max(CHIP_LICENSE_RULES.minRoyaltyCents, Math.min(mulDiv(designFeeCents, CHIP_LICENSE_RULES.feeShareBps, 10_000),
    mulDiv(budgetCents, CHIP_LICENSE_RULES.cashShareBps, 10_000)));
}

const licenseRejection = (code: Rejection['code'], message: string): Rejection => ({ code, message });

export function validateChipLicenseCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const p = command.payload;
  if (p.kind !== 'license_chip_design') return licenseRejection('INVALID_COMMAND', 'Choose a chip design and a rival licensee.');
  if (command.companyId !== state.playerCompanyId) return licenseRejection('NOT_READY', 'Only your lab can offer chip design licences.');
  const design = state.slices.compute.chipDesigns[p.designId], rival = state.slices.markets.rivals[p.rivalId];
  if (!design || design.companyId !== command.companyId || design.status !== 'validated'
    || !Object.values(state.slices.compute.chipBatches).some(batch => batch.designId === design.id && batch.companyId === command.companyId && batch.status === 'delivered')) {
    return licenseRejection('NOT_READY', 'Qualify one of your chip designs and wait for its first delivered production batch.');
  }
  if (!rival || rival.withdrawn || !state.slices.compute.fleets[p.rivalId]) return licenseRejection('NOT_READY', 'Choose an active rival.');
  const fingerprint = chipEngineeringFingerprint(design);
  const history = Object.values(state.slices.industry.chipLicenses).filter(license => license.licensorId === command.companyId);
  const pending = state.queuedCommands.filter(other => other.id !== command.id && other.companyId === command.companyId && other.payload.kind === 'license_chip_design');
  if (history.some(license => license.licenseeId === p.rivalId && license.fingerprint === fingerprint && license.status !== 'defaulted')
    || pending.some(other => {
      if (other.payload.kind !== 'license_chip_design' || other.payload.rivalId !== p.rivalId) return false;
      const otherDesign = state.slices.compute.chipDesigns[other.payload.designId];
      return !!otherDesign && chipEngineeringFingerprint(otherDesign) === fingerprint;
    })) return licenseRejection('ALREADY_ACTIVE', 'This rival already has or completed a licence for the same engineering specification.');
  if (history.filter(license => license.status === 'active').length + pending.length >= CHIP_LICENSE_RULES.maxActiveLicensesPerCompany) {
    return licenseRejection('CAPACITY_EXCEEDED', 'All eight active chip licences are taken or queued.');
  }
  if (history.length + pending.length >= CHIP_LICENSE_RULES.maxLicenseHistoryPerCompany)
    return licenseRejection('CAPACITY_EXCEEDED', 'This lab has reached its chip licence history limit.');
  if (buyerBudget(state, p.rivalId, content) < CHIP_LICENSE_RULES.minLicenseeBudgetCents)
    return licenseRejection('INSUFFICIENT_FUNDS', 'This rival cannot cover a new chip licence from its available budget.');
  return chipLicenseBuyerRejection(state, design, p.rivalId, Math.max(state.week, command.issuedForWeek), content);
}

/** What designing an equivalent chip would cost the licensee itself: the design fee recorded on
 * the licensed design, plus its engineering staff and research compute at standard rates. */
export function chipDesignCostToBuyer(design: ChipDesign, content: GameContent): number {
  const values = chipDesignValues(design);
  const hardware = content.staff.find(role => role.id === 'hardware')?.weeklyCents ?? 0;
  return [design.designFeeCents, mulDiv(values.designHardwareStaff, hardware, getStaffPointProfile('hardware').hardware, 'ceil'),
    mulDiv(values.designWorkCUw, content.opening.rentCentsPerCUWeek, U, 'ceil')].reduce(checkedAdd, 0);
}

/**
 * A rival signs a chip licence only as a rational buyer: it has no qualified chip of its own,
 * it would actually order a licensed batch now (room for racks, under its licensed-rack cap and
 * with the budget its own ordering rule needs on top of every royalty), and the royalties over
 * the whole term are well under what designing the chip itself would cost.
 */
export function chipLicenseBuyerRejection(state: Readonly<GameState>, design: ChipDesign, rivalId: string, signWeek: number,
  content: GameContent): Rejection | undefined {
  const budget = buyerBudget(state, rivalId, content);
  const royalty = chipLicenseRoyaltyCents(design.designFeeCents, budget), total = royalty * CHIP_LICENSE_RULES.termWeeks;
  if (Object.values(state.slices.compute.chipDesigns).some(own => own.companyId === rivalId && own.status === 'validated'))
    return licenseRejection('NOT_READY', 'This rival already has a qualified chip design of its own.');
  const licensedRacks = Object.values(state.slices.compute.chipBatches).filter(batch => batch.companyId === rivalId && batch.licenseId)
    .reduce((sum, batch) => sum + batch.racks, 0);
  if (licensedRacks >= RIVAL_INDUSTRY_RULES.maxLicensedRacks || committedCompanyRackCount(state, rivalId) >= content.infrastructure.maxRacksPerCompany)
    return licenseRejection('CAPACITY_EXCEEDED', 'This rival has no room for more licensed racks.');
  const rackPrice = licensedChipProductionTerms(design, 1, content.infrastructure.rackCU, 'standard').costCents;
  if (budget < checkedAdd(total, RIVAL_INDUSTRY_RULES.investmentReserveMultiple * rackPrice))
    return licenseRejection('INSUFFICIENT_FUNDS', `This rival would not order a licensed rack: it needs ${formatMoney(checkedAdd(total, RIVAL_INDUSTRY_RULES.investmentReserveMultiple * rackPrice))} available for the royalties and a funded batch.`);
  const ownCost = chipDesignCostToBuyer(design, content);
  if (total > mulDiv(ownCost, CHIP_LICENSE_RULES.maxShareOfOwnDesignCostBps, 10_000))
    return licenseRejection('NOT_READY', `The rival declines: ${formatMoney(total)} in royalties is more than ${CHIP_LICENSE_RULES.maxShareOfOwnDesignCostBps / 100}% of the ${formatMoney(ownCost)} it would spend designing a chip itself.`);
  return royaltyLimitRejection(state, rivalId, royalty, signWeek, content);
}

export function quoteChipLicenseCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): CommandQuote {
  const p = command.payload;
  if (p.kind !== 'license_chip_design') throw new Error('Expected a chip licence command.');
  const design = state.slices.compute.chipDesigns[p.designId];
  const royalty = chipLicenseRoyaltyCents(design.designFeeCents, buyerBudget(state, p.rivalId, content)), term = CHIP_LICENSE_RULES.termWeeks;
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: `Receive ${formatMoney(royalty)} per week for ${term} weeks, or ${formatMoney(royalty * term)} if fully paid. The rival can order foundry batches of this design while the licence is active.` };
}

export function applyChipLicenseCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): DomainResult {
  const p = command.payload;
  if (p.kind !== 'license_chip_design') throw new Error('Expected a chip licence command.');
  const industry = state.slices.industry, design = state.slices.compute.chipDesigns[p.designId];
  const id = `chip-license-${canonicalStateHash({ companyId: command.companyId, commandId: command.id })}`;
  const license: ChipLicense = { id, licensorId: command.companyId, licenseeId: p.rivalId, designId: design.id, fingerprint: chipEngineeringFingerprint(design),
    royaltyCentsPerWeek: chipLicenseRoyaltyCents(design.designFeeCents, buyerBudget(state, p.rivalId, content)), termWeeks: CHIP_LICENSE_RULES.termWeeks,
    startWeek: state.week, weeksPaid: 0, earnedCents: 0, status: 'active' };
  return { updates: { industry: { ...industry, chipLicenses: { ...industry.chipLicenses, [id]: license } } },
    messages: [{ companyId: command.companyId, category: 'market', message: `${design.name} licensed to ${state.slices.company.companies[p.rivalId].name} for ${formatMoney(license.royaltyCentsPerWeek)} per week.` }] };
}

export function chipLicenceFactIds(id: string, week: number) {
  return { payment: `chip-license-paid:${id}:${week}`, receipt: `chip-license-royalty:${id}:${week}` };
}

export function settleChipLicences(state: Readonly<GameState>, ctx: ModuleContext, industry: IndustrySlice): LedgerFact[] {
  const facts: LedgerFact[] = [];
  const licenses = Object.values(industry.chipLicenses).sort((a, b) => a.id.localeCompare(b.id));
  for (const license of licenses) {
    if (license.status !== 'active' || ctx.week !== license.startWeek + license.weeksPaid) continue;
    const available = buyerBudget(state, license.licenseeId, ctx.content, [...ctx.facts, ...facts]);
    if (available < license.royaltyCentsPerWeek) {
      license.status = 'defaulted';
      continue;
    }
    license.weeksPaid++;
    license.earnedCents = checkedAdd(license.earnedCents, license.royaltyCentsPerWeek);
    if (license.weeksPaid >= license.termWeeks) license.status = 'complete';
    facts.push(...paymentPair(license.id, license.licenseeId, license.licensorId, license.royaltyCentsPerWeek, ctx.week,
      chipLicenceFactIds(license.id, ctx.week), 'operating', 'Chip design royalty'));
  }
  return facts;
}

export function activeChipLicense(state: Readonly<GameState>, design: ChipDesign, buyerId: string, atWeek = state.week): ChipLicense | undefined {
  const fingerprint = chipEngineeringFingerprint(design);
  return Object.values(state.slices.industry.chipLicenses).find(license => license.licensorId === design.companyId && license.licenseeId === buyerId
    && license.fingerprint === fingerprint && license.status === 'active' && atWeek >= license.startWeek && atWeek < license.startWeek + license.termWeeks);
}

export function licensedChipProductionTerms(design: ChipDesign, racks: number, rackCU: number, foundry?: ChipFoundry) {
  const terms = chipProductionTerms(design, racks, rackCU, foundry);
  const costCents = racks * mulDiv(terms.costCents / racks, 10_000 + CHIP_LICENSE_RULES.licenseeFoundryPremiumBps, 10_000, 'ceil');
  return { ...terms, costCents };
}

export function chipLicenseCoversBatch(state: Readonly<GameState>, batch: ChipBatch, design: ChipDesign): boolean {
  const license = batch.licenseId ? state.slices.industry.chipLicenses[batch.licenseId] : undefined;
  return !!license && batch.fabBatchId === undefined && license.licensorId === design.companyId && license.licenseeId === batch.companyId
    && license.fingerprint === chipEngineeringFingerprint(design) && batch.orderedWeek >= license.startWeek
    && batch.orderedWeek < license.startWeek + license.termWeeks
    && (license.status !== 'defaulted' || batch.orderedWeek <= license.startWeek + license.weeksPaid);
}

export function assertChipLicenseState(state: GameState): void {
  const pairs = new Set<string>(), retained = new Map<string, number>(), active = new Map<string, number>();
  for (const [id, license] of Object.entries(state.slices.industry.chipLicenses)) {
    const design = state.slices.compute.chipDesigns[license.designId];
    if (!/^chip-license-[a-f0-9]{8}$/.test(id) || id !== license.id || license.licensorId !== state.playerCompanyId
      || !state.slices.markets.rivals[license.licenseeId] || !design || design.companyId !== license.licensorId || design.status !== 'validated'
      || license.fingerprint !== chipEngineeringFingerprint(design)) throw new Error('Chip licence lost its qualified engineering identity or parties.');
    if (![license.startWeek, license.termWeeks, license.weeksPaid, license.royaltyCentsPerWeek, license.earnedCents].every(Number.isSafeInteger)
      || license.startWeek < 1 || license.startWeek > state.week || license.termWeeks < 1 || license.termWeeks > 52
      || license.royaltyCentsPerWeek <= 0 || license.weeksPaid < 0 || license.weeksPaid > license.termWeeks
      || license.weeksPaid > state.week - license.startWeek + 1 || license.earnedCents !== license.royaltyCentsPerWeek * license.weeksPaid
      || !['active', 'complete', 'defaulted'].includes(license.status) || ((license.status === 'complete') !== (license.weeksPaid === license.termWeeks)))
      throw new Error('Chip licence royalty history or term is invalid.');
    const pair = `${license.fingerprint}:${license.licenseeId}`;
    if (license.status !== 'defaulted') {
      if (pairs.has(pair)) throw new Error('Chip licence duplicated an engineering specification for this rival.');
      pairs.add(pair);
    }
    retained.set(license.licensorId, (retained.get(license.licensorId) ?? 0) + 1);
    if (license.status === 'active') active.set(license.licensorId, (active.get(license.licensorId) ?? 0) + 1);
  }
  if ([...retained.values()].some(count => count > CHIP_LICENSE_RULES.maxLicenseHistoryPerCompany)
    || [...active.values()].some(count => count > CHIP_LICENSE_RULES.maxActiveLicensesPerCompany)) throw new Error('Chip licence collection exceeds safe bounds.');
}

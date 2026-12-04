import { CHIP_LICENSE_RULES } from '../content/industry/chip-licensing';
import { chipProductionTerms } from '../content/silicon-market';
import type { ChipLicense, IndustrySlice } from '../contracts/industry';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Rejection } from '../contracts/types';
import type { ChipBatch, ChipDesign, ChipFoundry } from '../contracts/wave4-hardware';
import { canonicalStateHash } from '../core/canonical';
import { checkedAdd, formatMoney, mulDiv } from '../core/math';
import { buyerBudget, paymentPair } from './rival-deals';

export function chipEngineeringFingerprint(design: Pick<ChipDesign, 'spec' | 'successor'>): string {
  // The successor keeps its parent's specification. The old engineering-history
  // fingerprint also includes player and prototype IDs, so licences use the neutral parent key.
  const parentFingerprint = canonicalStateHash({ spec: design.spec, successor: null });
  return design.successor ? canonicalStateHash({ spec: design.spec, successor: { improvement: design.successor.improvement, parentFingerprint } })
    : parentFingerprint;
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

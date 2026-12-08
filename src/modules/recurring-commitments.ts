import { regionalEnergyTerms } from '../content/facility-regions';
import { ENERGY_RULES } from '../content/industry/energy-market';
import { FAB_TYPES } from '../content/industry/fabs';
import type { GameState } from '../contracts/types';
import { checkedAdd, mulDiv } from '../core/math';
import { calculateEnergyBill, energyContractCovers, type EnergyUsage } from './industry-energy';
import { isIndustryActive } from './industry-state';

/**
 * Recurring bills a company is contractually certain to pay in `week`, beyond rent,
 * overhead, payroll, installed-infrastructure upkeep and debt service (which
 * `getWeeklyBaseCost` already counts). Usage-priced charges are left out on purpose:
 * owned GPU work and the electricity it draws, defence operations sized from spare cash,
 * incident responses and anything else that depends on next week's work.
 */
export interface RecurringCommitments {
  /** Fabrication line upkeep, including the electricity share priced at next week's index. */
  fabUpkeepCents: number;
  /** Patent royalties this company owes as a licensee. */
  patentRoyaltyCents: number;
  /** Chip design royalties this company owes as a licensee. */
  chipRoyaltyCents: number;
}

const BPS = 10_000;

/** Upkeep of every commissioned fab, as `executeIndustryEnergy` charges it. The electricity
 * share is priced at the index the coming week will use, rounded up to the whole cent. */
export function fabUpkeepCommitmentCents(state: Readonly<GameState>, companyId: string, week = state.week + 1): number {
  const industry = state.slices.industry;
  const fabs = Object.values(industry?.fabs ?? {}).filter(fab => fab.companyId === companyId && fab.status === 'active');
  if (!fabs.length) return 0;
  const split = isIndustryActive(state, companyId, week), shareBps = ENERGY_RULES.fabUpkeepEnergyShareBps;
  let total = 0;
  const usages: EnergyUsage[] = [];
  for (const fab of fabs) {
    const upkeepCents = FAB_TYPES.find(type => type.id === fab.type)?.upkeepCentsPerWeek ?? 0;
    if (!split) { total = checkedAdd(total, upkeepCents); continue; }
    total = checkedAdd(total, mulDiv(upkeepCents, BPS - shareBps, BPS));
    const { worldRegion, energyBasisBps } = regionalEnergyTerms(state.slices.compute.facilities[fab.siteId]?.region);
    usages.push({ region: worldRegion, basisBps: energyBasisBps, shareBps, workNumerator: BigInt(upkeepCents) * BigInt(1_000_000_000), training: false });
  }
  if (usages.length) {
    const contract = industry.companies[companyId]?.energyContract;
    const fixed = energyContractCovers(contract, week) ? contract.rateBps : null;
    const { bill, carry } = calculateEnergyBill(week, usages, industry.energy.nextSpotBps, fixed, 0, '0');
    total = checkedAdd(total, checkedAdd(bill.chargedCents, carry === '0' ? 0 : 1));
  }
  return total;
}

/** Patent royalties a licensee owes in `week` under licences that are still running. */
export function patentRoyaltyCommitmentCents(state: Readonly<GameState>, companyId: string, week = state.week + 1): number {
  return Object.values(state.slices.research.patentLicences ?? {}).reduce((total, licence) =>
    licence.licenseeId === companyId && licence.status === 'active' && licence.startWeek <= week
      && week < licence.startWeek + licence.termWeeks && state.slices.research.patents?.[licence.patentId]?.expiresWeek !== undefined
      && week < state.slices.research.patents[licence.patentId].expiresWeek ? checkedAdd(total, licence.royaltyCents) : total, 0);
}

/** Chip design royalties a licensee owes in `week` under licences that are still running. */
export function chipRoyaltyCommitmentCents(state: Readonly<GameState>, companyId: string, week = state.week + 1): number {
  return Object.values(state.slices.industry?.chipLicenses ?? {}).reduce((total, licence) =>
    licence.licenseeId === companyId && licence.status === 'active' && licence.startWeek <= week
      && week < licence.startWeek + licence.termWeeks ? checkedAdd(total, licence.royaltyCentsPerWeek) : total, 0);
}

/** Every royalty (patent and chip) a company owes as a licensee in `week`. */
export function royaltyCommitmentCents(state: Readonly<GameState>, companyId: string, week = state.week + 1): number {
  return checkedAdd(patentRoyaltyCommitmentCents(state, companyId, week), chipRoyaltyCommitmentCents(state, companyId, week));
}

export function getRecurringCommitments(state: Readonly<GameState>, companyId: string, week = state.week + 1): RecurringCommitments {
  return { fabUpkeepCents: fabUpkeepCommitmentCents(state, companyId, week),
    patentRoyaltyCents: patentRoyaltyCommitmentCents(state, companyId, week), chipRoyaltyCents: chipRoyaltyCommitmentCents(state, companyId, week) };
}

export function recurringCommitmentCents(state: Readonly<GameState>, companyId: string, week = state.week + 1): number {
  const row = getRecurringCommitments(state, companyId, week);
  return checkedAdd(row.fabUpkeepCents, checkedAdd(row.patentRoyaltyCents, row.chipRoyaltyCents));
}

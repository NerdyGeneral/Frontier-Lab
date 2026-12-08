import { CONTENT } from '../content/catalog';
import { regionalEnergyTerms } from '../content/facility-regions';
import { ENERGY_RULES, ENERGY_SEASONAL_BPS, ENERGY_TERMS, type EnergyTermWeeks } from '../content/industry/energy-market';
import { WORLD_REGIONS, type WorldRegionId } from '../content/industry/world-regions';
import type { EnergyBill, EnergyContract, EnergyMarketState, IndustrySlice } from '../contracts/industry';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Rejection } from '../contracts/types';
import { isBankrupt } from '../core/cash-crisis';
import { checkedInteger, mulDiv } from '../core/math';
import { drawOnce } from '../core/random';
import { getComputePools, getPoolWorkCostRate } from './compute-pools';
import { isIndustryActive } from './industry-state';
import { eraOperationsModifiers } from './era-technology-effects';

const BPS = 10_000;
const BIG_BPS = BigInt(BPS);
const UNIT = BigInt(U);
export const ENERGY_CARRY_DENOMINATOR = UNIT * BIG_BPS ** BigInt(3);

export const ENERGY_COMMANDS = ['sign_energy_contract'] as const;

export function seasonalSpotBps(week: number): number {
  return BPS + ENERGY_SEASONAL_BPS[week % ENERGY_SEASONAL_BPS.length];
}

export function energySpotBps(seed: string, phaseOffset: number, week: number): number {
  const phase = (week + phaseOffset) % ENERGY_RULES.shockCycleWeeks;
  const noise = Math.round((drawOnce(seed, `industry:energy-noise:${week}`) - 0.5) * 2 * ENERGY_RULES.noiseBps);
  return Math.max(ENERGY_RULES.floorBps, Math.min(ENERGY_RULES.ceilingBps,
    seasonalSpotBps(week) + (ENERGY_RULES.shockByPhase[phase] ?? 0) + noise));
}

export function energyMarketForSeed(seed: string, week: number): EnergyMarketState {
  const shockPhaseOffset = Math.floor(drawOnce(seed, 'industry:energy-phase') * ENERGY_RULES.shockCycleWeeks);
  return { shockPhaseOffset, lastSpotBps: energySpotBps(seed, shockPhaseOffset, week), nextSpotBps: energySpotBps(seed, shockPhaseOffset, week + 1) };
}

export function advanceEnergyMarket(energy: EnergyMarketState, seed: string, week: number): EnergyMarketState {
  return { shockPhaseOffset: energy.shockPhaseOffset, lastSpotBps: energy.nextSpotBps, nextSpotBps: energySpotBps(seed, energy.shockPhaseOffset, week + 1) };
}

export function fixedEnergyRateBps(spotBps: number, term: EnergyTermWeeks): number {
  return Math.floor((spotBps + BPS + 1) / 2) + ENERGY_RULES.termPremiumBps[term];
}

export function energyContractCovers(contract: EnergyContract | null | undefined, week: number): contract is EnergyContract {
  return !!contract && contract.startWeek <= week && week < contract.endWeek;
}

const worldById = new Map(WORLD_REGIONS.map(region => [region.id, region]));

export function ownedWorkNumerator(physicalCUw: number, centsPerCUw: number): bigint {
  return BigInt(physicalCUw) * BigInt(centsPerCUw);
}

export function ownedWorkNonEnergyShareBps(state: Readonly<GameState>, companyId: string, week: number): number {
  return isIndustryActive(state, companyId, week) ? BPS - ENERGY_RULES.ownedWorkEnergyShareBps : BPS;
}

/** Regional electricity basis after the company's energy research; unchanged without it. */
export function companyEnergyBasisBps(state: Readonly<GameState>, companyId: string, basisBps: number, week: number, content?: GameContent): number {
  const { energyBps } = eraOperationsModifiers(state, companyId, week, content);
  return energyBps === BPS ? basisBps : mulDiv(basisBps, energyBps, BPS);
}

/** Keep the fleet's existing carry in billionths of a cent. Energy carries its full precision separately. */
export function ownedWorkTariffNumerator(rawNumerator: bigint, shareBps: number): bigint {
  return rawNumerator * BigInt(shareBps) / BIG_BPS;
}

type EnergyLoad = { region: WorldRegionId; eligible: bigint; based: bigint; training: bigint };
export type EnergyUsage = { region: WorldRegionId; basisBps: number; shareBps: number; workNumerator: bigint; training: boolean };

function cents(value: bigint): number {
  return checkedInteger(Number(value), 'Electricity charge');
}

/** Prices exact fixed-point workload quantities and attributes carry without losing regional cents. */
export function calculateEnergyBill(week: number, usages: readonly EnergyUsage[], spotBps: number,
  fixedRateBps: number | null, dispatcherBps: number, carry: string) {
  const totals = new Map<WorldRegionId, EnergyLoad>();
  for (const usage of usages) {
    if (!usage.workNumerator) continue;
    const load = totals.get(usage.region) ?? { region: usage.region, eligible: BigInt(0), based: BigInt(0), training: BigInt(0) };
    const eligible = usage.workNumerator * BigInt(usage.shareBps);
    const based = eligible * BigInt(usage.basisBps);
    load.eligible += eligible;
    load.based += based;
    if (usage.training) load.training += based;
    totals.set(load.region, load);
  }
  const indexBps = fixedRateBps ?? spotBps;
  let charged = BigInt(0), unsubsidized = BigInt(carry), spotEquivalent = BigInt(carry), remainder = BigInt(carry), eligible = BigInt(0);
  const byRegion: EnergyBill['byRegion'] = {};
  for (const load of [...totals.values()].sort((a, b) => a.region.localeCompare(b.region))) {
    const regionalCharge = load.based * BigInt(indexBps) - load.training * BigInt(indexBps) * BigInt(dispatcherBps) / BIG_BPS;
    const whole = (regionalCharge + remainder) / ENERGY_CARRY_DENOMINATOR;
    remainder = (regionalCharge + remainder) % ENERGY_CARRY_DENOMINATOR;
    const spot = load.based * BigInt(spotBps) - load.training * BigInt(spotBps) * BigInt(dispatcherBps) / BIG_BPS;
    spotEquivalent += spot;
    unsubsidized += load.based * BigInt(indexBps);
    charged += whole;
    eligible += load.eligible;
    byRegion[load.region] = cents(whole);
  }
  const bill: EnergyBill = { week, mode: fixedRateBps === null ? 'spot' : 'fixed', indexBps, spotIndexBps: spotBps,
    eligibleCents: cents(eligible / (UNIT * BIG_BPS)), chargedCents: cents(charged),
    spotEquivalentCents: cents(spotEquivalent / ENERGY_CARRY_DENOMINATOR),
    dispatcherSavingCents: cents(unsubsidized / ENERGY_CARRY_DENOMINATOR) - cents(charged), byRegion };
  return { bill, carry: remainder.toString() };
}

export interface FabUpkeepEntry { fabId: string; companyId: string; siteId: string; upkeepCents: number }

export function executeIndustryEnergy(state: Readonly<GameState>, ctx: ModuleContext, industry: IndustrySlice,
  fabs: readonly FabUpkeepEntry[] = [], dispatchFor: (companyId: string) => number = () => 0): LedgerFact[] {
  const facts: LedgerFact[] = [];
  const companies = Object.values(industry.companies).filter(company => !isBankrupt(state.slices.company.companies[company.companyId]));
  const loads = new Map<string, EnergyUsage[]>();
  const active = new Set(companies.filter(company => isIndustryActive(state, company.companyId, ctx.week)).map(company => company.companyId));
  const requests = new Map(ctx.resources.requests.map(request => [request.id, request]));
  const ownersWithWork = new Set(ctx.resources.computeGrants.filter(grant => grant.physicalCUw && grant.poolId.startsWith('owned:'))
    .map(grant => requests.get(grant.requestId)?.companyId).filter((owner): owner is string => !!owner && active.has(owner)));
  const pools = new Map([...ownersWithWork].flatMap(owner => getComputePools(state, owner, ctx.content, ctx.resources.staffGrants)
    .filter(pool => pool.ownership === 'owned').map(pool => [`${owner}:${pool.id}`, pool] as const)));
  const basisFor = new Map<string, number>();
  const basis = (owner: string, basisBps: number) => {
    const key = `${owner}:${basisBps}`;
    if (!basisFor.has(key)) basisFor.set(key, companyEnergyBasisBps(state, owner, basisBps, ctx.week, ctx.content));
    return basisFor.get(key)!;
  };
  const loadFor = (owner: string) => {
    const found = loads.get(owner);
    if (found) return found;
    const created: EnergyUsage[] = [];
    loads.set(owner, created);
    return created;
  };
  for (const grant of ctx.resources.computeGrants) {
    const request = requests.get(grant.requestId);
    if (!request || !grant.physicalCUw) continue;
    const pool = pools.get(`${request.companyId}:${grant.poolId}`);
    if (!pool) continue;
    const { worldRegion, energyBasisBps } = regionalEnergyTerms(state.slices.compute.facilities[pool.location]?.region);
    loadFor(request.companyId).push({ region: worldRegion, basisBps: basis(request.companyId, energyBasisBps), shareBps: ENERGY_RULES.ownedWorkEnergyShareBps,
      workNumerator: ownedWorkNumerator(grant.physicalCUw, getPoolWorkCostRate(pool, request)),
      training: request.workloadKind === 'training' || request.category === 'development' });
  }
  for (const fab of fabs) {
    if (isBankrupt(state.slices.company.companies[fab.companyId])) continue;
    const split = active.has(fab.companyId);
    const shareBps = ENERGY_RULES.fabUpkeepEnergyShareBps;
    const amountCents = split ? cents(BigInt(fab.upkeepCents) * BigInt(BPS - shareBps) / BIG_BPS) : fab.upkeepCents;
    facts.push({ id: `${fab.fabId}:fab-upkeep:${ctx.week}`, companyId: fab.companyId, sourceId: fab.fabId, week: ctx.week,
      category: 'operating', kind: 'expense', label: 'Fabrication line upkeep', amountCents });
    if (split) {
      const { worldRegion, energyBasisBps } = regionalEnergyTerms(state.slices.compute.facilities[fab.siteId]?.region);
      loadFor(fab.companyId).push({ region: worldRegion, basisBps: basis(fab.companyId, energyBasisBps), shareBps,
        workNumerator: BigInt(fab.upkeepCents) * UNIT, training: false });
    }
  }
  for (const company of companies) {
    if (!active.has(company.companyId)) continue;
    const contract = company.energyContract;
    const fixedRate = energyContractCovers(contract, ctx.week) ? contract.rateBps : null;
    const { bill, carry } = calculateEnergyBill(ctx.week, loads.get(company.companyId) ?? [], industry.energy.nextSpotBps, fixedRate,
      dispatchFor(company.companyId), company.energyCarry);
    company.energyCarry = carry;
    company.energyBills = [...company.energyBills, bill].slice(-ENERGY_RULES.historyWeeks);
    if (bill.chargedCents) facts.push({ id: `${company.companyId}:energy:${ctx.week}`, companyId: company.companyId, week: ctx.week,
      sourceId: 'industry-energy', category: 'operating', kind: 'expense', label: 'Owned electricity', amountCents: bill.chargedCents });
  }
  return facts;
}

function getEnergyOffer(state: Readonly<GameState>, companyId: string, termWeeks: EnergyTermWeeks, issuedForWeek: number) {
  const startWeek = Math.max(state.week, issuedForWeek) + 1, account = state.slices.industry.companies[companyId];
  const nextSpotBps = state.slices.industry.energy.nextSpotBps, rateBps = fixedEnergyRateBps(nextSpotBps, termWeeks);
  const last = account?.energyBills.at(-1);
  // Reuse the settled regional basis of the latest bill when estimating the next one.
  const lastTariff = last?.indexBps ?? 0;
  const weeklyCostDeltaCents = last && lastTariff ? Math.trunc((last.chargedCents + last.dispatcherSavingCents) * (rateBps - nextSpotBps) / lastTariff) : 0;
  const forecast = Array.from({ length: termWeeks }, (_, index) => ({ week: startWeek + index, indexBps: seasonalSpotBps(startWeek + index) }));
  const seasonalMeanBps = Math.floor(forecast.reduce((total, row) => total + row.indexBps, 0) / forecast.length);
  return { termWeeks, startWeek, endWeek: startWeek + termWeeks, rateBps, nextSpotBps, seasonalMeanBps, weeklyCostDeltaCents };
}

export function validateEnergyCommand(state: Readonly<GameState>, command: GameCommand, _content?: GameContent): Rejection | undefined {
  const payload = command.payload, owner = command.companyId;
  if (payload.kind !== 'sign_energy_contract' || !ENERGY_TERMS.includes(payload.termWeeks))
    return { code: 'INVALID_COMMAND', message: 'Choose a 13-, 26-, or 52-week electricity contract.' };
  if (!(state.slices.research.completedByCompany[owner] ?? []).includes('IND1') || !isIndustryActive(state, owner)) {
    return { code: 'NOT_READY', message: 'Complete IND1 and begin industrial operations to sign an electricity contract.' };
  }
  const contract = state.slices.industry.companies[owner].energyContract;
  if (contract && contract.endWeek > Math.max(state.week, command.issuedForWeek)) {
    return { code: 'ALREADY_ACTIVE', message: `A contract already covers next week. It ends in Week ${contract.endWeek}. Contracts do not renew automatically.` };
  }
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === owner && other.payload.kind === 'sign_energy_contract')) {
    return { code: 'ALREADY_ACTIVE', message: 'An electricity contract is already queued.' };
  }
}

export function quoteEnergyCommand(state: Readonly<GameState>, command: GameCommand, _content?: GameContent): CommandQuote {
  if (command.payload.kind !== 'sign_energy_contract') throw new Error('Expected an electricity contract.');
  const offer = getEnergyOffer(state, command.companyId, command.payload.termWeeks, command.issuedForWeek);
  return { upfrontCostCents: 0, weeklyCostDeltaCents: offer.weeklyCostDeltaCents,
    summary: `Fix electricity at ${offer.rateBps / 100}% of the bundled tariff for ${offer.termWeeks} weeks from Week ${offer.startWeek}. Next spot is ${offer.nextSpotBps / 100}%; the seasonal mean is ${offer.seasonalMeanBps / 100}%. The seasonal forecast excludes shocks and weekly noise.` };
}

export function applyEnergyCommand(state: Readonly<GameState>, command: GameCommand, _content?: GameContent): DomainResult {
  if (command.payload.kind !== 'sign_energy_contract') throw new Error('Expected an electricity contract.');
  const industry = structuredClone(state.slices.industry), owner = command.companyId;
  const { termWeeks, startWeek, endWeek, rateBps } = getEnergyOffer(state, owner, command.payload.termWeeks, state.week);
  industry.companies[owner].energyContract = { termWeeks, startWeek, endWeek, rateBps, signedWeek: state.week, commandId: command.id };
  return { updates: { industry }, messages: [{ category: 'finance', companyId: owner,
    message: `Electricity rate fixed at ${rateBps / 100}% of the bundled tariff through Week ${endWeek - 1}.` }] };
}

export function getIndustryEnergyView(state: Readonly<GameState>, companyId = state.playerCompanyId) {
  const { energy, companies } = state.slices.industry, account = companies[companyId];
  const nextWeek = state.week + 1;
  const bills = (account?.energyBills ?? []).slice().reverse(), latestBill = bills[0] ?? null;
  const forecast = Array.from({ length: ENERGY_RULES.forecastWeeks }, (_, index) => ({ week: nextWeek + index, indexBps: seasonalSpotBps(nextWeek + index) }));
  const forecastMeanBps = Math.floor(forecast.reduce((total, row) => total + row.indexBps, 0) / forecast.length);
  const offers = ENERGY_TERMS.map(termWeeks => ({
    ...getEnergyOffer(state, companyId, termWeeks, nextWeek),
    reason: validateEnergyCommand(state, { id: 'energy-view', companyId, issuedForWeek: nextWeek, payload: { kind: 'sign_energy_contract', termWeeks } }, CONTENT)?.message ?? null,
  }));
  const locations = new Set([
    ...Object.values(state.slices.compute.racks).filter(rack => rack.companyId === companyId && rack.status === 'installed').map(rack => rack.location),
    ...Object.values(state.slices.industry.fabs).filter(fab => fab.companyId === companyId && fab.status === 'active').map(fab => fab.siteId),
  ]);
  const basisByRegion = new Map<WorldRegionId, Set<number>>();
  for (const location of locations) {
    const { worldRegion, energyBasisBps } = regionalEnergyTerms(state.slices.compute.facilities[location]?.region);
    const bases = basisByRegion.get(worldRegion) ?? new Set<number>();
    bases.add(companyEnergyBasisBps(state, companyId, energyBasisBps, nextWeek));
    basisByRegion.set(worldRegion, bases);
  }
  const regions = Object.entries(latestBill?.byRegion ?? {}).map(([id, chargedCents]) => {
    const region = worldById.get(id as WorldRegionId)!;
    const bases = [...(basisByRegion.get(region.id) ?? [region.energyBasisBps])].sort((a, b) => a - b);
    return { id: region.id, name: region.name, energyBasisBps: bases[0], maximumEnergyBasisBps: bases.at(-1)!, chargedCents };
  });
  return { active: isIndustryActive(state, companyId), nextSpotBps: energy.nextSpotBps, lastSpotBps: energy.lastSpotBps,
    contract: account?.energyContract ?? null, latestBill, bills, forecast, forecastMeanBps, offers, regions };
}

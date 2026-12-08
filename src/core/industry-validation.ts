import { CLOUD_TEMPLATES } from '../content/industry/cloud-market';
import { WORLD_REGIONS } from '../content/industry/world-regions';
import { OVERHAUL_BATCH_HORIZON_WEEKS, OVERHAUL_BATCH_LIMIT, type CloudContract, type IndustryCompanyState, type OverhaulOrder } from '../contracts/industry';
import type { GameState } from '../contracts/types';
import { mulDiv } from './math';
import { ENERGY_CARRY_DENOMINATOR } from '../modules/industry-energy';
import { RESOURCE_SCALE as U } from '../contracts/types';

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && min <= value && value <= max;
}

function record(value: unknown): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function past(value: unknown, week: number): value is number {
  return integer(value, 0, week);
}

// Structural limits for saved industry records. Energy contracts, bills, spot sales and compute
// contracts keep the terms they were signed or settled with, so these are generous bounds that no
// rebalance of the energy or cloud tables would cross, not today's terms, index band or caps.
const MAX_INDUSTRY_TERM_WEEKS = 520;
const MAX_INDEX_BPS = 100_000;
const MAX_SPOT_PRICE_CENTS = 10_000_000;
const MAX_CLOUD_CONTRACTS_PER_COMPANY = 1_000;
const MAX_CLOUD_TENDERS = 1_000;
const MAX_TENDER_LIFETIME_WEEKS = 52;
const MAX_INDUSTRY_HISTORY = 520;

const owns = (state: GameState, owner: string) => Object.hasOwn(state.slices.company.companies, owner);
const worldIds = new Set<string>(WORLD_REGIONS.map(region => region.id));
const tenderTemplates = new Set<string>(CLOUD_TEMPLATES.map(template => template.id));
const hasOwnedPoolShape = (value: unknown) => typeof value === 'string' && value.startsWith('owned:') && value.length <= 160;

function checkAccount(state: GameState, owner: string, account: IndustryCompanyState): void {
  check(record(account) && account.companyId === owner && owns(state, owner)
    && (account.activeSinceWeek === null || past(account.activeSinceWeek, state.week + 1)), 'Industry account identity or activation week is invalid.');
  check(typeof account.energyCarry === 'string' && /^(0|[1-9]\d{0,20})$/.test(account.energyCarry)
    && BigInt(account.energyCarry) < ENERGY_CARRY_DENOMINATOR, 'Energy bill carry is invalid.');
  check(account.overhaulThresholdBps === null || integer(account.overhaulThresholdBps, 2000, 9000), 'Maintenance threshold is invalid.');
  check(account.maintenanceCrew === undefined || account.maintenanceCrew === true && account.overhaulThresholdBps !== null,
    'Automatic maintenance requires a threshold.');
  check(integer(account.profitStreak, 0, 13) && integer(account.slotStreak, 0, 4)
    && (account.actIICompletedWeek === null || past(account.actIICompletedWeek, state.week))
    && (account.actIIICompletedWeek === null || past(account.actIIICompletedWeek, state.week)), 'Industry chapter progress is invalid.');
  const contract = account.energyContract;
  if (contract !== null) {
    const accepted = contract && state.commandReceipts[contract.commandId];
    check(record(contract) && !!accepted && accepted.status === 'accepted' && accepted.week === contract.signedWeek && past(contract.signedWeek, state.week)
      && integer(contract.termWeeks, 1, MAX_INDUSTRY_TERM_WEEKS) && contract.startWeek === contract.signedWeek + 1
      && contract.endWeek === contract.startWeek + contract.termWeeks && integer(contract.rateBps, 1, MAX_INDEX_BPS), 'Energy contract admission, date or rate is invalid.');
  }
  check(Array.isArray(account.energyBills) && account.energyBills.length <= MAX_INDUSTRY_HISTORY, 'Energy bill history exceeds its limit.');
  let previous = -1;
  for (const bill of account.energyBills) {
    check(integer(bill.spotIndexBps, 1, MAX_INDEX_BPS) && (bill.mode !== 'spot' || bill.spotIndexBps === bill.indexBps), 'Energy bill does not match its settled spot index.');
    check(record(bill) && past(bill.week, state.week) && bill.week > previous && ['bundled', 'spot', 'fixed'].includes(bill.mode)
      && integer(bill.indexBps, 1, MAX_INDEX_BPS) && integer(bill.eligibleCents) && integer(bill.chargedCents)
      && integer(bill.spotEquivalentCents) && Number.isSafeInteger(bill.dispatcherSavingCents) && record(bill.byRegion), 'Energy bill dates or amounts are invalid.');
    let sum = 0;
    for (const [region, price] of Object.entries(bill.byRegion)) {
      check(worldIds.has(region) && integer(price), 'Energy bill region or its charges are invalid.');
      sum += price;
    }
    check(sum === bill.chargedCents, 'Energy bill total does not match its regional charges.');
    previous = bill.week;
  }
  previous = -1;
  check(Array.isArray(account.history) && account.history.length <= 12, 'Industry week history exceeds its limit.');
  for (const week of account.history) {
    check(record(week) && past(week.week, state.week) && week.week > previous
      && ['energyCents', 'fabUpkeepCents', 'robotFeesCents', 'overhaulCents', 'cloudRevenueCents', 'cloudPenaltyCents',
        'licenseRoyaltyCents', 'derateLostCU', 'fabRacksCompleted'].every(id => integer(week[id as keyof typeof week])), 'Industry week record is invalid.');
    const spare = week.spareOwnedPool;
    if (spare !== undefined) check(record(spare) && hasOwnedPoolShape(spare.poolId) && integer(spare.usableCU, 1)
      && integer(spare.idleCU, 0, spare.usableCU), 'Industry spare capacity must belong to one owned pool.');
    previous = week.week;
  }
  const offer = account.spotOffer;
  if (offer !== null) check(record(offer) && hasOwnedPoolShape(offer.poolId) && integer(offer.priceCents, 1, MAX_SPOT_PRICE_CENTS)
    && integer(offer.maxCU, U / 4, 256 * U) && offer.maxCU % (U / 4) === 0 && ['player', 'slot'].includes(offer.setBy), 'Compute spot offer is invalid.');
}

function validOverhaulSchedule(state: GameState, order: OverhaulOrder): boolean {
  if (order.batchCommandId === undefined) return order.offlineWeek === order.orderedWeek + 1;
  const commandId = order.batchCommandId;
  if (typeof commandId !== 'string' || order.source !== 'player') return false;
  const prefix = `workshop-batch:${commandId}:`;
  if (!order.id.startsWith(prefix)) return false;
  const index = Number(order.id.slice(prefix.length));
  const receipt = Object.hasOwn(state.commandReceipts, commandId) ? state.commandReceipts[commandId] : undefined;
  return integer(index, 1, OVERHAUL_BATCH_LIMIT) && order.id === prefix + index
    && receipt?.status === 'accepted' && receipt.week === order.orderedWeek
    && state.slices.company.postedFacts[`overhaul:${order.id}`] === true
    && integer(order.offlineWeek, order.orderedWeek + 1, order.orderedWeek + OVERHAUL_BATCH_HORIZON_WEEKS);
}

function checkCloudContract(state: GameState, id: string, contract: CloudContract): void {
  const accepted = state.commandReceipts[id.slice('compute-contract:'.length)];
  check(record(contract) && id === contract.id && id.startsWith('compute-contract:') && owns(state, contract.companyId)
    && tenderTemplates.has(contract.templateId) && typeof contract.tenderId === 'string' && contract.tenderId.startsWith('cloud-')
    && hasOwnedPoolShape(contract.poolId) && accepted?.status === 'accepted' && contract.startWeek === accepted.week + 1
    && ['inference', 'training'].includes(contract.workloadKind)
    && (contract.precision === null || ['bf16', 'fp8', 'int4'].includes(contract.precision)), 'Compute contract identity, pool or admission is invalid.');
  check(integer(contract.cu, U / 4, 256 * U) && integer(contract.termWeeks, 1, MAX_INDUSTRY_TERM_WEEKS) && integer(contract.rateCentsPerCUWeek, 1, MAX_SPOT_PRICE_CENTS)
    && integer(contract.weeksServed, 0, contract.termWeeks) && integer(contract.misses, 0, contract.weeksServed)
    && integer(contract.consecutiveMisses, 0, contract.misses) && integer(contract.earnedCents) && integer(contract.penaltyCents), 'Compute contract terms or settled totals are invalid.');
  const settledThrough = Math.min(state.week, contract.endedWeek ?? state.week);
  check(contract.weeksServed === Math.max(0, settledThrough - contract.startWeek + 1), 'Compute contract skipped a reserved week.');
  // The miss limit that ends a contract is a market rule; a saved ending is checked for consistency.
  if (contract.status === 'active') check(contract.endedWeek === null && contract.weeksServed < contract.termWeeks, 'Active compute contract has ended.');
  else check(past(contract.endedWeek, state.week) && (contract.status === 'complete' && contract.weeksServed === contract.termWeeks
    || contract.status === 'terminated' && contract.consecutiveMisses > 0), 'Closed compute contract has no valid ending.');
  const last = contract.last;
  if (!contract.weeksServed) check(last === null && !contract.earnedCents && !contract.penaltyCents, 'Unstarted compute contract has receipts.');
  else check(!!last && record(last) && last.week === settledThrough && integer(last.deliveredCU, 0, contract.cu)
    && last.revenueCents === mulDiv(last.deliveredCU, contract.rateCentsPerCUWeek, U)
    && integer(last.revenueCents, 0, contract.earnedCents) && integer(last.penaltyCents, 0, contract.penaltyCents), 'Latest compute delivery differs from its contract.');
}

export function assertIndustryState(state: GameState): void {
  const { industry, compute } = state.slices;
  const collections = [industry.companies, industry.fabs, industry.fabBatches, industry.energy, industry.condition,
    industry.overhauls, industry.cloud, industry.cloudContracts, industry.robotPrograms, industry.chipLicenses];
  check(Object.keys(industry).length === collections.length + Number(Object.hasOwn(industry, 'supply')) && collections.every(record), 'Industry collections are missing or unknown.');
  const market = industry.energy;
  check(integer(market.shockPhaseOffset, 0, 36) && integer(market.lastSpotBps, 1, MAX_INDEX_BPS) && integer(market.nextSpotBps, 1, MAX_INDEX_BPS), 'Energy market index is invalid.');
  for (const [owner, company] of Object.entries(industry.companies)) checkAccount(state, owner, company);
  const assetOwner = (assetKey: string) => {
    if (assetKey.startsWith('rack:')) return compute.racks[assetKey.slice(5)]?.companyId;
    if (assetKey.startsWith('fab:')) return industry.fabs[assetKey.slice(4)]?.companyId;
  };
  for (const [key, row] of Object.entries(industry.condition)) {
    check(record(row) && key === row.assetKey && owns(state, row.companyId) && assetOwner(key) === row.companyId
      && integer(row.conditionBps, 0, 10000) && past(row.lastWearWeek, state.week)
      && integer(row.lastWearBps, 0, 375) && integer(row.lastLoadBps, 0, 10000), 'Asset condition or ownership is invalid.');
    if (row.firstBandWeeks !== undefined) check(record(row.firstBandWeeks) && Object.entries(row.firstBandWeeks).every(([band, week]) =>
      ['Worn', 'Degraded', 'Failing'].includes(band) && past(week, row.lastWearWeek)), 'Asset condition band history is invalid.');
  }
  const pending = new Set<string>();
  for (const [id, order] of Object.entries(industry.overhauls)) {
    check(record(order) && id === order.id && owns(state, order.companyId) && (order.status === 'complete' || assetOwner(order.assetKey) === order.companyId)
      && past(order.orderedWeek, state.week) && validOverhaulSchedule(state, order)
      && integer(order.conditionBeforeBps, 0, 9999) && integer(order.feeCents) && ['player', 'standing-order'].includes(order.source)
      && (order.status === 'scheduled' && order.offlineWeek > state.week && !pending.has(order.assetKey)
        || order.status === 'complete' && order.offlineWeek <= state.week), 'Overhaul identity, funding or schedule is invalid.');
    if (order.status === 'scheduled') pending.add(order.assetKey);
  }
  const { cloud } = industry;
  check((cloud.openedWeek === null || past(cloud.openedWeek, state.week + 1)) && record(cloud.tenders)
    && Object.keys(cloud.tenders).length <= MAX_CLOUD_TENDERS, 'Compute market opening or tender count is invalid.');
  for (const [id, tender] of Object.entries(cloud.tenders)) check(record(tender) && id === tender.id
    && id === `cloud-${tender.epoch}-${tender.templateId}` && tenderTemplates.has(tender.templateId)
    && past(tender.epoch, state.week) && integer(tender.expiresWeek, state.week, state.week + MAX_TENDER_LIFETIME_WEEKS)
    && (tender.claimedBy === null || owns(state, tender.claimedBy)), 'Compute market tender is invalid.');
  const spot = cloud.lastSpot;
  if (spot !== null) {
    check(record(spot) && past(spot.week, state.week) && integer(spot.potentialCU, 0, 512 * U) && record(spot.sold), 'Compute spot settlement is invalid.');
    let sold = 0;
    for (const [id, row] of Object.entries(spot.sold)) {
      check(owns(state, id) && record(row) && integer(row.cu, 0, 256 * U) && integer(row.priceCents, 1, MAX_SPOT_PRICE_CENTS), 'Compute spot buyer or payment is invalid.');
      sold += row.cu;
    }
    check(sold <= spot.potentialCU, 'Compute spot settlement exceeds shared demand.');
  }
  const contracts = new Map<string, { all: number; active: number }>();
  for (const [id, contract] of Object.entries(industry.cloudContracts)) {
    checkCloudContract(state, id, contract);
    const count = contracts.get(contract.companyId) ?? { all: 0, active: 0 };
    count.all++;
    if (contract.status === 'active') count.active++;
    check(count.all <= MAX_CLOUD_CONTRACTS_PER_COMPANY, 'Compute contract archive exceeds its limit.');
    contracts.set(contract.companyId, count);
  }
}

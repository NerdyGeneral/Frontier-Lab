import { CONTENT } from '../content/catalog';
import { CONDITION_BANDS, RELIABILITY_RULES } from '../content/industry/reliability';
import type { IndustrySlice, OverhaulOrder } from '../contracts/industry';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, HardwareRack, LedgerFact, ModuleContext, Rejection } from '../contracts/types';
import { inCashCrisis, isBankrupt } from '../core/cash-crisis';
import { checkedAdd, checkedInteger, formatMoney, mulDiv } from '../core/math';
import { getKnownWeeklyBaseCost, reservedCash } from '../core/selectors';
import { emptyIndustryCompany, isIndustryActive } from './industry-state';
import { activeRackRelocation } from './rack-relocation';

const BPS = 10_000;
const BIG_BPS = BigInt(BPS);
export const RELIABILITY_COMMANDS = ['start_overhaul', 'set_overhaul_threshold'] as const;

export function conditionBand(conditionBps: number) {
  return CONDITION_BANDS.find(band => conditionBps >= band.minConditionBps) ?? CONDITION_BANDS.at(-1)!;
}

export function isAssetOfflineForOverhaul(state: Readonly<GameState>, assetKey: string, week = state.week): boolean {
  return Object.values(state.slices.industry?.overhauls ?? {}).some(order => order.assetKey === assetKey && order.offlineWeek === week);
}

function conditionBpsAt(state: Readonly<GameState>, assetKey: string, week: number, beforeWear: boolean): number {
  const row = state.slices.industry?.condition[assetKey];
  if (!row) return RELIABILITY_RULES.newConditionBps;
  return row.conditionBps + (beforeWear && row.lastWearWeek === week ? row.lastWearBps : 0);
}

export function assetPerformanceBps(state: Readonly<GameState>, assetKey: string, week = state.week, beforeWear = false): number {
  if (isAssetOfflineForOverhaul(state, assetKey, week)) return 0;
  return conditionBand(conditionBpsAt(state, assetKey, week, beforeWear)).performanceBps;
}

export function getRackOnlineCU(state: Readonly<GameState>, rack: HardwareRack, week = state.week, beforeWear = false): number {
  return rack.status === 'installed' ? mulDiv(rack.usableCU, assetPerformanceBps(state, `rack:${rack.id}`, week, beforeWear), BPS) : 0;
}

export function weeklyAssetWearBps(loadBps: number, adjustmentBps = 0, parked = false): number {
  const load = Math.max(0, Math.min(BPS, loadBps));
  const base = parked ? RELIABILITY_RULES.parkedWearBps : RELIABILITY_RULES.baseWearBps * (1 + Math.floor(2 * load / BPS));
  return mulDiv(base, BPS - adjustmentBps, BPS);
}

export function overhaulFeeCents(priceCents: number, conditionBps: number): number {
  const numerator = BigInt(priceCents) * BigInt(BPS - conditionBps) * BigInt(RELIABILITY_RULES.overhaulFeeBps);
  const denominator = BIG_BPS * BIG_BPS;
  return checkedInteger(Number((numerator + denominator - BigInt(1)) / denominator), 'Asset overhaul fee');
}

type ReliabilityAsset = {
  assetKey: string;
  kind: 'rack' | 'fab';
  id: string;
  name: string;
  companyId: string;
  priceCents: number;
  nominalCU: number;
  status: string;
  location: string;
};

function reliabilityAsset(state: Readonly<GameState>, assetKey: string, content: GameContent = CONTENT): ReliabilityAsset | undefined {
  if (assetKey.startsWith('rack:')) {
    const id = assetKey.slice(5), racks = state.slices.compute.racks;
    const rack = Object.hasOwn(racks, id) && racks[id];
    if (!rack) return;
    const hardwareName = (rack.chipDesignId ? state.slices.compute.chipDesigns?.[rack.chipDesignId]?.name : undefined)
      ?? content.hardware.find(definition => definition.id === rack.hardwareId)?.name ?? 'Owned';
    const location = rack.location === 'colocation' ? 'Colocation' : state.slices.compute.facilities[rack.location]?.name ?? rack.location;
    return { assetKey, kind: 'rack', id, name: `${hardwareName} rack`, location,
      companyId: rack.companyId, priceCents: rack.purchaseCents, nominalCU: rack.usableCU, status: rack.status };
  }
  if (!assetKey.startsWith('fab:')) return;
  const id = assetKey.slice(4), fabs = state.slices.industry.fabs;
  const fab = Object.hasOwn(fabs, id) && fabs[id];
  if (fab) return { assetKey, kind: 'fab', id, name: fab.name, location: state.slices.compute.facilities[fab.siteId]?.name ?? fab.siteId,
    companyId: fab.companyId, priceCents: fab.buildPaidCents, nominalCU: 0, status: fab.status };
}

function overhaulBlocker(state: Readonly<GameState>, asset: ReliabilityAsset | undefined, owner: string,
  industry: IndustrySlice, commandId?: string): Rejection | undefined {
  if (!asset || asset.companyId !== owner) return { code: 'NOT_READY', message: 'Choose one of this company’s installed racks or active fabrication lines.' };
  if (asset.kind === 'rack' ? asset.status !== 'installed' && asset.status !== 'parked' : asset.status !== 'active')
    return { code: 'NOT_READY', message: 'Only an installed or parked rack or an active fabrication line can be overhauled.' };
  if (asset.kind === 'rack' && (activeRackRelocation(state, asset.id) || state.queuedCommands.some(other =>
    (other.payload.kind === 'sell_rack_to_rival' || other.payload.kind === 'start_rack_relocation') && other.payload.rackId === asset.id))) {
    return { code: 'NOT_READY', message: 'Finish the rack’s transfer before scheduling an overhaul.' };
  }
  if (Object.values(industry.overhauls).some(order => order.assetKey === asset.assetKey && order.status === 'scheduled')
    || state.queuedCommands.some(other => other.id !== commandId && other.companyId === owner
      && other.payload.kind === 'start_overhaul' && other.payload.assetKey === asset.assetKey)) {
    return { code: 'ALREADY_ACTIVE', message: 'An overhaul is already scheduled for this asset.' };
  }
  if ((industry.condition[asset.assetKey]?.conditionBps ?? BPS) >= BPS)
    return { code: 'NO_IMPROVEMENT', message: 'This asset is already at full condition.' };
}

export function validateReliabilityCommand(state: Readonly<GameState>, command: GameCommand, _content?: GameContent): Rejection | undefined {
  const payload = command.payload, owner = command.companyId;
  if (payload.kind === 'start_overhaul') return overhaulBlocker(state, reliabilityAsset(state, payload.assetKey), owner, state.slices.industry, command.id);
  if (payload.kind !== 'set_overhaul_threshold') return { code: 'INVALID_COMMAND', message: 'Choose a reliability action.' };
  const threshold = payload.thresholdBps;
  if (threshold !== null && (!Number.isInteger(threshold) || threshold < RELIABILITY_RULES.minimumThresholdBps || threshold > RELIABILITY_RULES.maximumThresholdBps))
    return { code: 'INVALID_COMMAND', message: 'Set the overhaul threshold between 20% and 90%, or turn it off.' };
  if ((state.slices.industry.companies[owner]?.overhaulThresholdBps ?? null) === threshold)
    return { code: 'NO_IMPROVEMENT', message: 'That overhaul threshold is already set.' };
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === owner && other.payload.kind === 'set_overhaul_threshold'))
    return { code: 'ALREADY_ACTIVE', message: 'An overhaul threshold change is already queued.' };
}

export function quoteReliabilityCommand(state: Readonly<GameState>, command: GameCommand, _content?: GameContent): CommandQuote {
  const payload = command.payload;
  if (payload.kind === 'set_overhaul_threshold') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: payload.thresholdBps === null ? 'Turn off standing overhauls.' : `Schedule overhauls below ${payload.thresholdBps / 100}% when a qualified maintenance planner is working.` };
  if (payload.kind !== 'start_overhaul') throw new Error('Expected an overhaul command.');
  const asset = reliabilityAsset(state, payload.assetKey)!;
  const fee = overhaulFeeCents(asset.priceCents, state.slices.industry.condition[asset.assetKey].conditionBps);
  const offlineWeek = Math.max(state.week, command.issuedForWeek) + 1;
  return { upfrontCostCents: fee, weeklyCostDeltaCents: 0,
    summary: `${asset.name}: ${formatMoney(fee)}. Offline for Week ${offlineWeek}; restored to full condition at the end of that week.` };
}

function scheduleOverhaul(industry: IndustrySlice, asset: ReliabilityAsset, id: string, week: number, source: OverhaulOrder['source']) {
  const conditionBeforeBps = industry.condition[asset.assetKey].conditionBps, feeCents = overhaulFeeCents(asset.priceCents, conditionBeforeBps);
  industry.overhauls[id] = { id, companyId: asset.companyId, assetKey: asset.assetKey, conditionBeforeBps, feeCents,
    orderedWeek: week, offlineWeek: week + RELIABILITY_RULES.overhaulWeeks, status: 'scheduled', source };
  const fact: LedgerFact = { id: `overhaul:${id}`, companyId: asset.companyId, sourceId: id, week, kind: 'expense', category: 'operating',
    amountCents: feeCents, label: `${asset.name} overhaul` };
  return fact;
}

export function applyReliabilityCommand(state: Readonly<GameState>, command: GameCommand, _content?: GameContent): DomainResult {
  const industry = structuredClone(state.slices.industry), payload = command.payload;
  if (payload.kind === 'set_overhaul_threshold') {
    const company = industry.companies[command.companyId] ??= emptyIndustryCompany(command.companyId);
    company.overhaulThresholdBps = payload.thresholdBps;
    return { updates: { industry } };
  }
  if (payload.kind !== 'start_overhaul') throw new Error('Expected an overhaul command.');
  const asset = reliabilityAsset(state, payload.assetKey)!;
  const fact = scheduleOverhaul(industry, asset, `workshop-${command.id}`, state.week, 'player');
  return { facts: [fact], updates: { industry }, messages: [{ companyId: command.companyId, category: 'project',
    message: `${asset.name} will be offline for its Week ${state.week + 1} overhaul.` }] };
}

type PlannerEffect = { wearReductionBps: number; scheduling: boolean };
const noPlanner: PlannerEffect = { wearReductionBps: 0, scheduling: false };

export function resolveIndustryReliability(state: Readonly<GameState>, ctx: ModuleContext, industry: IndustrySlice,
  plannerFor: (companyId: string) => PlannerEffect = () => noPlanner) {
  const facts: LedgerFact[] = [], messages: NonNullable<DomainResult['messages']> = [];
  const week = ctx.week, requests = new Map(ctx.resources.requests.map(request => [request.id, request]));
  const poolWork = new Map<string, number>(), poolNominal = new Map<string, number>();
  const racks = Object.values(state.slices.compute.racks);
  for (const rack of racks) {
    if (rack.status !== 'installed' && rack.status !== 'parked') continue;
    const key = `${rack.companyId}:owned:${rack.location}:${rack.hardwareId}`;
    poolNominal.set(key, checkedAdd(poolNominal.get(key) ?? 0, rack.usableCU));
  }
  for (const grant of ctx.resources.computeGrants) {
    const request = requests.get(grant.requestId);
    if (!request || !grant.poolId.startsWith('owned:') || !grant.physicalCUw) continue;
    const key = `${request.companyId}:${grant.poolId}`;
    const reserved = mulDiv(grant.physicalCUw, BPS + (request.headroomBps ?? 0), BPS, 'ceil');
    poolWork.set(key, checkedAdd(poolWork.get(key) ?? 0, reserved));
  }
  const plannerByCompany = new Map(Object.keys(industry.companies).map(owner => [owner, plannerFor(owner)]));
  const offline = new Set(Object.values(industry.overhauls).filter(order => order.offlineWeek === week).map(order => order.assetKey));
  const wear = (assetKey: string, owner: string, loadBps: number, parked = false) => {
    if (!isIndustryActive(state, owner, week) || isBankrupt(state.slices.company.companies[owner]) || offline.has(assetKey)) return;
    const previous = industry.condition[assetKey], prior = previous?.conditionBps ?? BPS;
    const wearBps = Math.min(prior, weeklyAssetWearBps(loadBps, plannerByCompany.get(owner)?.wearReductionBps, parked));
    const conditionBps = prior - wearBps;
    const nextBand = conditionBand(conditionBps);
    const crossed = conditionBand(prior) !== nextBand;
    let firstBandWeeks = previous?.firstBandWeeks;
    if (crossed && nextBand.label !== 'Good' && firstBandWeeks?.[nextBand.label] === undefined)
      firstBandWeeks = { ...firstBandWeeks, [nextBand.label]: week };
    industry.condition[assetKey] = { assetKey, companyId: owner, conditionBps, lastWearWeek: week, lastWearBps: wearBps, lastLoadBps: loadBps,
      ...(firstBandWeeks ? { firstBandWeeks } : {}) };
    if (crossed) messages.push({ companyId: owner, category: 'project',
      message: `${reliabilityAsset(state, assetKey)?.name ?? assetKey} is now ${nextBand.label.toLowerCase()} at ${conditionBps / 100}% condition.` });
  };
  for (const rack of racks) {
    if (rack.status !== 'installed' && rack.status !== 'parked') continue;
    const pool = `${rack.companyId}:owned:${rack.location}:${rack.hardwareId}`;
    const nominal = poolNominal.get(pool) ?? 0, parked = rack.status === 'parked';
    const load = nominal && !parked ? Math.min(BPS, mulDiv(poolWork.get(pool) ?? 0, BPS, nominal)) : 0;
    wear(`rack:${rack.id}`, rack.companyId, load, parked);
  }
  for (const fab of Object.values(industry.fabs)) {
    if (fab.status !== 'active') continue;
    const last = fab.lastWeek;
    const load = last?.week === week && last.workAvailable ? Math.min(BPS, mulDiv(last.workUsed, BPS, last.workAvailable)) : 0;
    wear(`fab:${fab.id}`, fab.companyId, load);
  }
  for (const order of Object.values(industry.overhauls)) {
    if (order.status === 'scheduled' && order.offlineWeek === week) {
      order.status = 'complete';
      const firstBandWeeks = industry.condition[order.assetKey]?.firstBandWeeks;
      industry.condition[order.assetKey] = { assetKey: order.assetKey, companyId: order.companyId, conditionBps: BPS,
        lastWearWeek: week, lastWearBps: 0, lastLoadBps: 0, ...(firstBandWeeks ? { firstBandWeeks } : {}) };
      messages.push({ companyId: order.companyId, category: 'project',
        message: `${reliabilityAsset(state, order.assetKey)?.name ?? order.assetKey} has completed its overhaul and returned to full condition.` });
    } else if (order.status === 'complete' && order.offlineWeek + 4 < week) delete industry.overhauls[order.id];
  }
  for (const company of Object.values(industry.companies)) {
    const owner = company.companyId, threshold = company.overhaulThresholdBps;
    if (threshold === null || !plannerByCompany.get(owner)?.scheduling || isBankrupt(state.slices.company.companies[owner]) || inCashCrisis(state, owner)) continue;
    const assets = Object.values(industry.condition).filter(row => row.companyId === owner && row.conditionBps < threshold)
      .sort((a, b) => a.conditionBps - b.conditionBps || a.assetKey.localeCompare(b.assetKey));
    const cash = state.slices.company.companies[owner].cashCents;
    const pending = ctx.facts.filter(fact => fact.companyId === owner && fact.kind === 'expense' && !Object.hasOwn(state.slices.company.postedFacts, fact.id))
      .reduce((sum, fact) => checkedAdd(sum, fact.amountCents), 0);
    let budget = cash - pending - reservedCash(state, owner) - 4 * getKnownWeeklyBaseCost(state, ctx.content, { companyId: owner });
    let scheduled = 0;
    for (const row of assets) {
      if (scheduled >= RELIABILITY_RULES.plannerOverhaulsPerWeek || budget <= 0) break;
      const asset = reliabilityAsset(state, row.assetKey);
      if (!asset || overhaulBlocker(state, asset, owner, industry)) continue;
      const fee = overhaulFeeCents(asset.priceCents, row.conditionBps);
      if (fee > budget) continue;
      const id = `standing-overhaul:${row.assetKey}:${week}`;
      facts.push(scheduleOverhaul(industry, asset, id, week, 'standing-order'));
      messages.push({ companyId: owner, category: 'project', message: `Maintenance planner scheduled ${asset.name} for a Week ${week + 1} overhaul.` });
      budget -= fee;
      scheduled++;
    }
  }
  return { facts, messages };
}

export function getIndustryReliabilityView(state: Readonly<GameState>, companyId = state.playerCompanyId, content = CONTENT) {
  const { industry } = state.slices, account = industry.companies[companyId], nextWeek = state.week + 1;
  const keys = [
    ...Object.values(state.slices.compute.racks).filter(rack => rack.companyId === companyId && ['installed', 'parked'].includes(rack.status)).map(rack => `rack:${rack.id}`),
    ...Object.values(industry.fabs).filter(fab => fab.companyId === companyId && fab.status === 'active').map(fab => `fab:${fab.id}`),
  ];
  const assets = keys.map(key => {
    const asset = reliabilityAsset(state, key, content)!;
    const condition = industry.condition[key], conditionBps = condition?.conditionBps ?? BPS;
    const band = conditionBand(conditionBps), wearBps = condition?.lastWearBps ?? 0;
    const weeksToNextBand = band.minConditionBps && wearBps ? Math.floor((conditionBps - band.minConditionBps) / wearBps) + 1 : null;
    const latestOverhaul = Object.values(industry.overhauls).filter(order => order.assetKey === key)
      .sort((a, b) => b.orderedWeek - a.orderedWeek || a.id.localeCompare(b.id))[0] ?? null;
    const rack = asset.kind === 'rack' ? state.slices.compute.racks[asset.id] : null;
    return { ...asset, conditionBps, band, wearBps, loadBps: condition?.lastLoadBps ?? 0, weeksToNextBand, overhaul: latestOverhaul,
      onlineCU: rack ? getRackOnlineCU(state, rack, nextWeek) : 0, performanceBps: assetPerformanceBps(state, key, nextWeek),
      feeCents: overhaulFeeCents(asset.priceCents, conditionBps), nextBandFeeCents: weeksToNextBand === null ? null : overhaulFeeCents(asset.priceCents, band.minConditionBps - 1),
      reason: overhaulBlocker(state, asset, companyId, industry)?.message ?? null };
  }).sort((a, b) => a.conditionBps - b.conditionBps || a.assetKey.localeCompare(b.assetKey));
  return { active: isIndustryActive(state, companyId), assets, thresholdBps: account?.overhaulThresholdBps ?? null,
    onlineCU: assets.reduce((n, asset) => checkedAdd(n, asset.onlineCU), 0), nominalCU: assets.reduce((n, asset) => checkedAdd(n, asset.nominalCU), 0),
    below80: assets.filter(asset => asset.conditionBps < CONDITION_BANDS[0].minConditionBps).length,
    overhaulSpendCents: (account?.history ?? []).reduce((n, row) => checkedAdd(n, row.overhaulCents), 0) };
}

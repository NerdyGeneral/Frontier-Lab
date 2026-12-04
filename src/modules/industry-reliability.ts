import { CONTENT } from '../content/catalog';
import { CONDITION_BANDS, RELIABILITY_RULES } from '../content/industry/reliability';
import { OVERHAUL_BATCH_LIMIT } from '../contracts/industry';
import type { IndustrySlice, OverhaulOrder } from '../contracts/industry';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, HardwareRack, LedgerFact, ModuleContext, Rejection } from '../contracts/types';
import { inCashCrisis, isBankrupt } from '../core/cash-crisis';
import { checkedAdd, checkedInteger, formatMoney, mulDiv } from '../core/math';
import { getKnownWeeklyBaseCost, reservedCash } from '../core/selectors';
import { emptyIndustryCompany, isIndustryActive } from './industry-state';
import { createStandingOverhaulScheduler, planOverhaulBatch } from './overhaul-stagger';
import { activeRackRelocation } from './rack-relocation';

const BPS = 10_000;
const BIG_BPS = BigInt(BPS);
export const RELIABILITY_COMMANDS = ['start_overhaul', 'start_overhaul_batch', 'set_overhaul_threshold'] as const;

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
  if (parked || loadBps <= 0) return 0;
  const load = Math.max(0, Math.min(BPS, loadBps));
  const base = mulDiv(load, RELIABILITY_RULES.fullLoadWearBps, BPS, 'ceil');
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
  industry: IndustrySlice, commandId?: string, scheduledAssets?: ReadonlySet<string>): Rejection | undefined {
  if (!asset || asset.companyId !== owner) return { code: 'NOT_READY', message: 'Choose one of this company’s installed racks or active fabrication lines.' };
  if (asset.kind === 'rack' ? asset.status !== 'installed' && asset.status !== 'parked' : asset.status !== 'active')
    return { code: 'NOT_READY', message: 'Only an installed or parked rack or an active fabrication line can be overhauled.' };
  if (asset.kind === 'rack' && (activeRackRelocation(state, asset.id) || state.queuedCommands.some(other =>
    (other.payload.kind === 'sell_rack_to_rival' || other.payload.kind === 'start_rack_relocation') && other.payload.rackId === asset.id))) {
    return { code: 'NOT_READY', message: 'Finish the rack’s transfer before scheduling an overhaul.' };
  }
  if ((scheduledAssets?.has(asset.assetKey) ?? Object.values(industry.overhauls).some(order => order.assetKey === asset.assetKey && order.status === 'scheduled'))
    || state.queuedCommands.some(other => other.id !== commandId && other.companyId === owner
      && (other.payload.kind === 'start_overhaul' && other.payload.assetKey === asset.assetKey
        || other.payload.kind === 'start_overhaul_batch' && other.payload.assetKeys.includes(asset.assetKey)))) {
    return { code: 'ALREADY_ACTIVE', message: 'An overhaul is already scheduled for this asset.' };
  }
  if ((industry.condition[asset.assetKey]?.conditionBps ?? BPS) >= BPS)
    return { code: 'NO_IMPROVEMENT', message: 'This asset is already at full condition.' };
}

export interface OverhaulBatchQuote {
  feeCents: number;
  orders: { assetKey: string; name: string; feeCents: number; offlineWeek: number }[];
  reason: string | null;
}

function assessOverhaulBatch(state: Readonly<GameState>, assetKeys: readonly string[], owner: string, commandId: string,
  orderedWeek: number, content: GameContent): { quote: OverhaulBatchQuote; rejection?: Rejection } {
  const refused = (rejection: Rejection) => ({ quote: { feeCents: 0, orders: [], reason: rejection.message }, rejection });
  if (!assetKeys.length || assetKeys.length > OVERHAUL_BATCH_LIMIT || new Set(assetKeys).size !== assetKeys.length) {
    return refused({ code: 'INVALID_COMMAND', message: `Choose 1 to ${OVERHAUL_BATCH_LIMIT} different assets for this maintenance batch.` });
  }
  const industry = state.slices.industry;
  const assets = new Map<string, ReliabilityAsset>();
  for (const assetKey of assetKeys) {
    const asset = reliabilityAsset(state, assetKey, content);
    const rejection = overhaulBlocker(state, asset, owner, industry, commandId);
    if (rejection) return refused(asset ? { ...rejection, message: `${asset.name}: ${rejection.message}` } : rejection);
    assets.set(assetKey, asset!);
  }
  const planned = planOverhaulBatch(state, owner, assetKeys, orderedWeek + RELIABILITY_RULES.overhaulWeeks, commandId);
  if (planned.reason) return refused({ code: 'NOT_READY', message: planned.reason });
  const orders = planned.orders.map(order => {
    const asset = assets.get(order.assetKey)!;
    const condition = industry.condition[order.assetKey].conditionBps;
    return { ...order, name: asset.name, feeCents: overhaulFeeCents(asset.priceCents, condition) };
  });
  return { quote: { orders, feeCents: orders.reduce((total, order) => checkedAdd(total, order.feeCents), 0), reason: null } };
}

export function getOverhaulBatchQuote(state: Readonly<GameState>, assetKeys: readonly string[], companyId = state.playerCompanyId,
  content: GameContent = CONTENT): OverhaulBatchQuote {
  return assessOverhaulBatch(state, assetKeys, companyId, 'preview', state.week + 1, content).quote;
}

export function validateReliabilityCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent = CONTENT): Rejection | undefined {
  const payload = command.payload, owner = command.companyId;
  if (payload.kind === 'start_overhaul') return overhaulBlocker(state, reliabilityAsset(state, payload.assetKey, content), owner, state.slices.industry, command.id);
  if (payload.kind === 'start_overhaul_batch') {
    return assessOverhaulBatch(state, payload.assetKeys, owner, command.id, Math.max(state.week, command.issuedForWeek), content).rejection;
  }
  if (payload.kind !== 'set_overhaul_threshold') return { code: 'INVALID_COMMAND', message: 'Choose a reliability action.' };
  const threshold = payload.thresholdBps;
  if (threshold !== null && (!Number.isInteger(threshold) || threshold < RELIABILITY_RULES.minimumThresholdBps || threshold > RELIABILITY_RULES.maximumThresholdBps))
    return { code: 'INVALID_COMMAND', message: 'Set the overhaul threshold between 20% and 90%, or turn it off.' };
  const policy = state.slices.industry.companies[owner];
  if ((policy?.overhaulThresholdBps ?? null) === threshold && (policy?.maintenanceCrew === true) === (threshold !== null && payload.crew === true))
    return { code: 'NO_IMPROVEMENT', message: 'That overhaul threshold is already set.' };
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === owner && other.payload.kind === 'set_overhaul_threshold'))
    return { code: 'ALREADY_ACTIVE', message: 'An overhaul threshold change is already queued.' };
}

export function quoteReliabilityCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent = CONTENT): CommandQuote {
  const payload = command.payload;
  if (payload.kind === 'set_overhaul_threshold') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: payload.thresholdBps === null ? 'Turn off standing overhauls.' : payload.crew
      ? `Use a maintenance crew to schedule funded overhauls below ${payload.thresholdBps / 100}%. A group’s only operating asset may go offline for one week.`
      : `Schedule funded overhauls below ${payload.thresholdBps / 100}% when a qualified maintenance planner is working. A group’s only operating asset may go offline for one week.` };
  if (payload.kind === 'start_overhaul_batch') {
    const quote = assessOverhaulBatch(state, payload.assetKeys, command.companyId, command.id, Math.max(state.week, command.issuedForWeek), content).quote;
    if (quote.reason) return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: quote.reason };
    const first = Math.min(...quote.orders.map(order => order.offlineWeek)), last = Math.max(...quote.orders.map(order => order.offlineWeek));
    return { upfrontCostCents: quote.feeCents, weeklyCostDeltaCents: 0,
      summary: `Fund ${quote.orders.length} overhauls. Each asset is offline for one week. Maintenance runs in ${first === last ? `Week ${first}` : `Weeks ${first}–${last}`}.` };
  }
  if (payload.kind !== 'start_overhaul') throw new Error('Expected an overhaul command.');
  const asset = reliabilityAsset(state, payload.assetKey, content)!;
  const fee = overhaulFeeCents(asset.priceCents, state.slices.industry.condition[asset.assetKey].conditionBps);
  const offlineWeek = Math.max(state.week, command.issuedForWeek) + 1;
  return { upfrontCostCents: fee, weeklyCostDeltaCents: 0,
    summary: `${asset.name}: ${formatMoney(fee)}. Offline for Week ${offlineWeek}; restored to full condition at the end of that week.` };
}

function scheduleOverhaul(industry: IndustrySlice, asset: ReliabilityAsset, id: string, week: number, source: OverhaulOrder['source'],
  offlineWeek = week + RELIABILITY_RULES.overhaulWeeks, batchCommandId?: string) {
  const conditionBeforeBps = industry.condition[asset.assetKey].conditionBps, feeCents = overhaulFeeCents(asset.priceCents, conditionBeforeBps);
  industry.overhauls[id] = { id, companyId: asset.companyId, assetKey: asset.assetKey, conditionBeforeBps, feeCents,
    orderedWeek: week, offlineWeek, status: 'scheduled', source, ...(batchCommandId ? { batchCommandId } : {}) };
  const fact: LedgerFact = { id: `overhaul:${id}`, companyId: asset.companyId, sourceId: id, week, kind: 'expense', category: 'operating',
    amountCents: feeCents, label: `${asset.name} overhaul` };
  return fact;
}

export function applyReliabilityCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent = CONTENT): DomainResult {
  const industry = structuredClone(state.slices.industry), payload = command.payload;
  if (payload.kind === 'set_overhaul_threshold') {
    const company = industry.companies[command.companyId] ??= emptyIndustryCompany(command.companyId);
    company.overhaulThresholdBps = payload.thresholdBps;
    if (payload.thresholdBps !== null && payload.crew) company.maintenanceCrew = true;
    else delete company.maintenanceCrew;
    return { updates: { industry } };
  }
  if (payload.kind === 'start_overhaul_batch') {
    const { orders, reason } = assessOverhaulBatch(state, payload.assetKeys, command.companyId, command.id, state.week, content).quote;
    if (reason) throw new Error(reason);
    const facts = orders.map((order, index) => scheduleOverhaul(industry, reliabilityAsset(state, order.assetKey, content)!,
      `workshop-batch:${command.id}:${index + 1}`, state.week, 'player', order.offlineWeek, command.id));
    return { facts, updates: { industry }, messages: [{ companyId: command.companyId, category: 'project',
      message: `Funded ${orders.length} ${orders.length === 1 ? 'overhaul' : 'overhauls'}. Review the downtime dates in Reliability.` }] };
  }
  if (payload.kind !== 'start_overhaul') throw new Error('Expected an overhaul command.');
  const asset = reliabilityAsset(state, payload.assetKey, content)!;
  const fact = scheduleOverhaul(industry, asset, `workshop-${command.id}`, state.week, 'player');
  return { facts: [fact], updates: { industry }, messages: [{ companyId: command.companyId, category: 'project',
    message: `${asset.name} will be offline for its Week ${state.week + 1} overhaul.` }] };
}

type PlannerEffect = { wearReductionBps: number; scheduling: boolean };
const noPlanner: PlannerEffect = { wearReductionBps: 0, scheduling: false };

function appendAssetName(namesByOwner: Map<string, string[]>, owner: string, name: string): void {
  const names = namesByOwner.get(owner);
  if (names) names.push(name);
  else namesByOwner.set(owner, [name]);
}

export function resolveIndustryReliability(state: Readonly<GameState>, ctx: ModuleContext, industry: IndustrySlice,
  plannerFor: (companyId: string) => PlannerEffect = () => noPlanner) {
  const facts: LedgerFact[] = [], messages: NonNullable<DomainResult['messages']> = [];
  const week = ctx.week, requests = new Map(ctx.resources.requests.map(request => [request.id, request]));
  const poolWork = new Map<string, number>(), poolNominal = new Map<string, number>();
  const racks = Object.values(state.slices.compute.racks);
  const offline = new Set(Object.values(industry.overhauls).filter(order => order.offlineWeek === week).map(order => order.assetKey));
  for (const rack of racks) {
    if (rack.status !== 'installed' || offline.has(`rack:${rack.id}`)) continue;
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
  const firstWear = new Map<string, NonNullable<DomainResult['messages']>>();
  const wear = (assetKey: string, owner: string, loadBps: number, parked = false) => {
    if (!isIndustryActive(state, owner, week) || isBankrupt(state.slices.company.companies[owner]) || offline.has(assetKey)) return;
    const previous = industry.condition[assetKey], prior = previous?.conditionBps ?? BPS;
    const wearBps = Math.min(prior, weeklyAssetWearBps(loadBps, plannerByCompany.get(owner)?.wearReductionBps, parked));
    const conditionBps = prior - wearBps;
    const nextBand = conditionBand(conditionBps);
    let firstBandWeeks = previous?.firstBandWeeks;
    if (conditionBand(prior) !== nextBand && nextBand.label !== 'Good' && firstBandWeeks?.[nextBand.label] === undefined) {
      firstBandWeeks = { ...firstBandWeeks, [nextBand.label]: week };
      const notice = { companyId: owner, category: 'project' as const,
        message: `${reliabilityAsset(state, assetKey)?.name ?? assetKey} is now ${nextBand.label.toLowerCase()} at ${conditionBps / 100}% condition.` };
      const notices = firstWear.get(owner);
      if (notices) notices.push(notice);
      else firstWear.set(owner, [notice]);
    }
    industry.condition[assetKey] = { assetKey, companyId: owner, conditionBps, lastWearWeek: week, lastWearBps: wearBps, lastLoadBps: loadBps,
      ...(firstBandWeeks ? { firstBandWeeks } : {}) };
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
  for (const [owner, notices] of firstWear) {
    messages.push(notices.length === 1 ? notices[0] : { companyId: owner, category: 'project',
      message: `${notices.length} assets reached a new wear band. Review Reliability for their condition and next maintenance dates.` });
  }
  const completedOverhauls = new Map<string, string[]>();
  for (const order of Object.values(industry.overhauls)) {
    if (order.status === 'scheduled' && order.offlineWeek === week) {
      order.status = 'complete';
      const firstBandWeeks = industry.condition[order.assetKey]?.firstBandWeeks;
      industry.condition[order.assetKey] = { assetKey: order.assetKey, companyId: order.companyId, conditionBps: BPS,
        lastWearWeek: week, lastWearBps: 0, lastLoadBps: 0, ...(firstBandWeeks ? { firstBandWeeks } : {}) };
      appendAssetName(completedOverhauls, order.companyId, reliabilityAsset(state, order.assetKey, ctx.content)?.name ?? order.assetKey);
    } else if (order.status === 'complete' && order.offlineWeek + 4 < week) delete industry.overhauls[order.id];
  }
  for (const [owner, names] of completedOverhauls) messages.push({ companyId: owner, category: 'project',
    message: names.length === 1 ? `${names[0]} has completed its overhaul and returned to full condition.`
      : `${names.length} assets completed their overhauls and returned to full condition.` });
  const offlineWeek = week + RELIABILITY_RULES.overhaulWeeks;
  let scheduleStanding: ReturnType<typeof createStandingOverhaulScheduler> | undefined;
  for (const company of Object.values(industry.companies)) {
    const owner = company.companyId, threshold = company.overhaulThresholdBps;
    const planner = plannerByCompany.get(owner)?.scheduling, crew = company.maintenanceCrew === true;
    if (threshold === null || (!planner && !crew) || !isIndustryActive(state, owner, week)
      || isBankrupt(state.slices.company.companies[owner]) || inCashCrisis(state, owner)) continue;
    const assets = Object.values(industry.condition).filter(row => row.companyId === owner && row.conditionBps < threshold)
      .sort((a, b) => a.conditionBps - b.conditionBps || a.assetKey.localeCompare(b.assetKey));
    const cash = state.slices.company.companies[owner].cashCents;
    const pending = ctx.facts.filter(fact => fact.companyId === owner && fact.kind === 'expense' && !Object.hasOwn(state.slices.company.postedFacts, fact.id))
      .reduce((sum, fact) => checkedAdd(sum, fact.amountCents), 0);
    let budget = cash - pending - reservedCash(state, owner) - RELIABILITY_RULES.overhaulRunwayWeeks * getKnownWeeklyBaseCost(state, ctx.content, { companyId: owner });
    const limit = planner ? RELIABILITY_RULES.plannerOverhaulsPerWeek : RELIABILITY_RULES.crewOverhaulsPerWeek;
    const scheduled: string[] = [];
    for (const row of assets) {
      if (scheduled.length >= limit || budget <= 0) break;
      const asset = reliabilityAsset(state, row.assetKey, ctx.content);
      if (!asset || overhaulBlocker(state, asset, owner, industry)) continue;
      const fee = overhaulFeeCents(asset.priceCents, row.conditionBps);
      if (fee > budget) continue;
      scheduleStanding ??= createStandingOverhaulScheduler(state, industry, offlineWeek);
      if (!scheduleStanding(row.assetKey)) continue;
      const id = `standing-overhaul:${row.assetKey}:${week}`;
      facts.push(scheduleOverhaul(industry, asset, id, week, 'standing-order'));
      budget -= fee;
      scheduled.push(asset.name);
    }
    if (scheduled.length) {
      const maintenance = planner ? 'Maintenance planner' : 'Maintenance crew';
      messages.push({ companyId: owner, category: 'project', message: scheduled.length === 1
        ? `${maintenance} scheduled ${scheduled[0]} for a Week ${offlineWeek} overhaul.`
        : `${maintenance} scheduled ${scheduled.length} assets for Week ${offlineWeek} overhauls.` });
    }
  }
  return { facts, messages };
}

export function getIndustryReliabilityView(state: Readonly<GameState>, companyId = state.playerCompanyId, content = CONTENT) {
  const { industry } = state.slices, account = industry.companies[companyId], nextWeek = state.week + 1;
  const latestOverhauls = new Map<string, OverhaulOrder>();
  const scheduledAssets = new Set<string>(), nextWeekOutages = new Set<string>();
  for (const order of Object.values(industry.overhauls)) {
    if (order.companyId !== companyId) continue;
    const latest = latestOverhauls.get(order.assetKey);
    if (!latest || order.orderedWeek > latest.orderedWeek || order.orderedWeek === latest.orderedWeek && order.id.localeCompare(latest.id) < 0)
      latestOverhauls.set(order.assetKey, order);
    if (order.status === 'scheduled') scheduledAssets.add(order.assetKey);
    if (order.offlineWeek === nextWeek) nextWeekOutages.add(order.assetKey);
  }
  const keys = [
    ...Object.values(state.slices.compute.racks).filter(rack => rack.companyId === companyId && ['installed', 'parked'].includes(rack.status)).map(rack => `rack:${rack.id}`),
    ...Object.values(industry.fabs).filter(fab => fab.companyId === companyId && fab.status === 'active').map(fab => `fab:${fab.id}`),
  ];
  const assets = keys.map(key => {
    const asset = reliabilityAsset(state, key, content)!;
    const condition = industry.condition[key], conditionBps = condition?.conditionBps ?? BPS;
    const band = conditionBand(conditionBps), wearBps = condition?.lastWearBps ?? 0;
    const weeksToNextBand = band.minConditionBps && wearBps ? Math.floor((conditionBps - band.minConditionBps) / wearBps) + 1 : null;
    const performanceBps = nextWeekOutages.has(key) ? 0 : band.performanceBps;
    return { ...asset, conditionBps, band, wearBps, loadBps: condition?.lastLoadBps ?? 0, weeksToNextBand, overhaul: latestOverhauls.get(key) ?? null,
      onlineCU: asset.kind === 'rack' && asset.status === 'installed' ? mulDiv(asset.nominalCU, performanceBps, BPS) : 0, performanceBps,
      feeCents: overhaulFeeCents(asset.priceCents, conditionBps), nextBandFeeCents: weeksToNextBand === null ? null : overhaulFeeCents(asset.priceCents, band.minConditionBps - 1),
      reason: overhaulBlocker(state, asset, companyId, industry, undefined, scheduledAssets)?.message ?? null };
  }).sort((a, b) => a.conditionBps - b.conditionBps || a.assetKey.localeCompare(b.assetKey));
  return { active: isIndustryActive(state, companyId), assets, thresholdBps: account?.overhaulThresholdBps ?? null, crewEnabled: account?.maintenanceCrew === true,
    onlineCU: assets.reduce((n, asset) => checkedAdd(n, asset.onlineCU), 0), nominalCU: assets.reduce((n, asset) => checkedAdd(n, asset.nominalCU), 0),
    below80: assets.filter(asset => asset.conditionBps < CONDITION_BANDS[0].minConditionBps).length,
    overhaulSpendCents: (account?.history ?? []).reduce((n, row) => checkedAdd(n, row.overhaulCents), 0) };
}

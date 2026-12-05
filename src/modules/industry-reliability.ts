import type { IndustrySlice } from '../contracts/industry';
import type { CommandQuote, DomainResult, GameContent, GameState, HardwareRack, ModuleContext, Rejection } from '../contracts/types';

const BPS = 10_000;
const LEGACY_OVERHAUL_REJECTION: Rejection = { code: 'NOT_READY', message: 'Routine maintenance is included in weekly hardware upkeep.' };

export function isAssetOfflineForOverhaul(state: Readonly<GameState>, assetKey: string, week = state.week): boolean {
  return Object.values(state.slices.industry?.overhauls ?? {}).some(order => order.assetKey === assetKey && order.offlineWeek === week);
}

export function assetPerformanceBps(state: Readonly<GameState>, assetKey: string, week = state.week): number {
  return isAssetOfflineForOverhaul(state, assetKey, week) ? 0 : BPS;
}

export function getRackOnlineCU(state: Readonly<GameState>, rack: HardwareRack, week = state.week): number {
  return rack.status === 'installed' && !isAssetOfflineForOverhaul(state, `rack:${rack.id}`, week) ? rack.usableCU : 0;
}

// These command kinds stay registered so older saves and their receipts remain readable.
export function validateReliabilityCommand(): Rejection {
  return LEGACY_OVERHAUL_REJECTION;
}

export function quoteReliabilityCommand(): CommandQuote {
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: LEGACY_OVERHAUL_REJECTION.message };
}

export function applyReliabilityCommand(): DomainResult {
  throw new Error(LEGACY_OVERHAUL_REJECTION.message);
}

function assetName(state: Readonly<GameState>, assetKey: string, content: GameContent): string {
  if (assetKey.startsWith('rack:')) {
    const rack = state.slices.compute.racks[assetKey.slice(5)];
    if (!rack) return assetKey;
    const hardwareName = (rack.chipDesignId ? state.slices.compute.chipDesigns?.[rack.chipDesignId]?.name : undefined)
      ?? content.hardware.find(definition => definition.id === rack.hardwareId)?.name ?? 'Owned';
    return `${hardwareName} rack`;
  }
  return state.slices.industry.fabs[assetKey.slice(4)]?.name ?? assetKey;
}

export function resolveIndustryReliability(state: Readonly<GameState>, ctx: ModuleContext, industry: IndustrySlice): NonNullable<DomainResult['messages']> {
  const week = ctx.week;
  const completedOverhauls = new Map<string, string[]>();
  for (const order of Object.values(industry.overhauls)) {
    if (order.status !== 'scheduled' || order.offlineWeek !== week) continue;
    order.status = 'complete';
    const firstBandWeeks = industry.condition[order.assetKey]?.firstBandWeeks;
    industry.condition[order.assetKey] = { assetKey: order.assetKey, companyId: order.companyId, conditionBps: BPS,
      lastWearWeek: week, lastWearBps: 0, lastLoadBps: 0, ...(firstBandWeeks ? { firstBandWeeks } : {}) };
    const name = assetName(state, order.assetKey, ctx.content), names = completedOverhauls.get(order.companyId);
    if (names) names.push(name);
    else completedOverhauls.set(order.companyId, [name]);
  }
  return Array.from(completedOverhauls, ([owner, names]) => ({ companyId: owner, category: 'project',
    message: names.length === 1 ? `${names[0]} has completed its paid overhaul.` : `${names.length} assets completed their paid overhauls.` }));
}

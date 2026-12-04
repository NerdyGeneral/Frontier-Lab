import { RELIABILITY_RULES } from '../content/industry/reliability';
import type { IndustrySlice } from '../contracts/industry';
import { OVERHAUL_BATCH_HORIZON_WEEKS, OVERHAUL_BATCH_LIMIT } from '../contracts/industry';
import type { GameState } from '../contracts/types';
import { checkedAdd } from '../core/math';

type Outage = { assetKey: string; offlineWeek: number };

/** Match the allocator's connected racks even while a funded overhaul temporarily
 * removes their capacity. Parked racks and paused fabs supply no operating peer. */
function operatingGroups(state: Readonly<GameState>, industry: Readonly<IndustrySlice>, companyId?: string): Map<string, string> {
  const groups = new Map<string, string>();
  for (const rack of Object.values(state.slices.compute.racks)) {
    if ((!companyId || rack.companyId === companyId) && rack.status === 'installed' && rack.usableCU > 0)
      groups.set(`rack:${rack.id}`, JSON.stringify([rack.companyId, `owned:${rack.location}:${rack.hardwareId}`]));
  }
  for (const fab of Object.values(industry.fabs)) {
    if ((!companyId || fab.companyId === companyId) && fab.status === 'active' && !fab.paused)
      groups.set(`fab:${fab.id}`, JSON.stringify([fab.companyId, 'fab', fab.siteId]));
  }
  return groups;
}

/** Only one operating asset per connected rack pool or fab site is taken offline
 * each week. Explicit orders may use a group with only one operating asset. */
export function planOverhaulBatch(state: Readonly<GameState>, companyId: string, assetKeys: readonly string[], earliestWeek: number,
  exceptCommandId?: string): { orders: Outage[]; reason: string | null } {
  if (assetKeys.length === 0 || assetKeys.length > OVERHAUL_BATCH_LIMIT || new Set(assetKeys).size !== assetKeys.length)
    return { orders: [], reason: `Choose between one and ${OVERHAUL_BATCH_LIMIT} different assets.` };

  const industry = state.slices.industry, groups = operatingGroups(state, industry, companyId);
  const occupied = new Map<string, Set<number>>();
  const reserve = ({ assetKey, offlineWeek }: Outage) => {
    const group = groups.get(assetKey);
    if (!group) return;
    const weeks = occupied.get(group) ?? new Set<number>();
    weeks.add(offlineWeek);
    occupied.set(group, weeks);
  };
  const allocate = (keys: readonly string[], firstWeek: number): Outage[] | null => {
    const lastWeek = checkedAdd(firstWeek, OVERHAUL_BATCH_HORIZON_WEEKS - RELIABILITY_RULES.overhaulWeeks);
    const latestByGroup = new Map<string, number>(), orders: Outage[] = [];
    for (const assetKey of [...keys].sort()) {
      const group = groups.get(assetKey), reserved = group ? occupied.get(group) : undefined;
      const previous = group ? latestByGroup.get(group) : undefined;
      let offlineWeek = previous === undefined ? firstWeek : checkedAdd(previous, 1);
      while (offlineWeek <= lastWeek && reserved?.has(offlineWeek)) offlineWeek = checkedAdd(offlineWeek, 1);
      if (offlineWeek > lastWeek) return null;
      if (group) latestByGroup.set(group, offlineWeek);
      orders.push({ assetKey, offlineWeek });
    }
    orders.forEach(reserve);
    return orders;
  };

  for (const order of Object.values(industry.overhauls)) {
    if (order.companyId === companyId && order.status === 'scheduled') reserve(order);
  }

  // Assessing a command already in the queue must use the same same-week order
  // as commit. At apply, earlier commands have become actual funded orders.
  const orderedWeek = earliestWeek - RELIABILITY_RULES.overhaulWeeks;
  const ownIndex = state.queuedCommands.findIndex(command => command.id === exceptCommandId);
  const earlier = state.queuedCommands.filter((command, index) => command.companyId === companyId && command.id !== exceptCommandId
    && (command.issuedForWeek < orderedWeek || command.issuedForWeek === orderedWeek && (ownIndex < 0 || index < ownIndex)))
    .sort((a, b) => a.issuedForWeek - b.issuedForWeek);
  for (const command of earlier) {
    const payload = command.payload, offlineWeek = checkedAdd(command.issuedForWeek, RELIABILITY_RULES.overhaulWeeks);
    if (payload.kind === 'start_overhaul') reserve({ assetKey: payload.assetKey, offlineWeek });
    if (payload.kind === 'start_overhaul_batch') allocate(payload.assetKeys, offlineWeek);
  }

  const orders = allocate(assetKeys, earliestWeek);
  return orders ? { orders, reason: null } : { orders: [], reason: `This batch cannot fit within ${OVERHAUL_BATCH_HORIZON_WEEKS} weeks alongside scheduled maintenance.` };
}

/** An enabled standing order can work on a sole asset. It may not share the
 * operating outage slot with another asset in that pool or at that fab site. */
export function createStandingOverhaulScheduler(state: Readonly<GameState>, industry: Readonly<IndustrySlice>, offlineWeek: number): (assetKey: string) => boolean {
  const groups = operatingGroups(state, industry), occupied = new Set<string>();
  for (const order of Object.values(industry.overhauls)) {
    const group = groups.get(order.assetKey);
    if (group && order.status === 'scheduled' && order.offlineWeek === offlineWeek) occupied.add(group);
  }
  return assetKey => {
    const group = groups.get(assetKey);
    if (!group) return true;
    if (occupied.has(group)) return false;
    occupied.add(group);
    return true;
  };
}

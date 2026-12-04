import { FAB_RULES, FAB_TYPES } from '../content/industry/fabs';
import type { GameState } from '../contracts/types';

export function committedFabRacks(state: Readonly<GameState>, companyId: string, location?: string) {
  return Object.values(state.slices.industry?.fabBatches ?? {}).filter(batch => batch.companyId === companyId
    && (location === undefined || batch.location === location) && batch.status !== 'cancelled'
    && !Object.hasOwn(state.slices.compute.chipBatches, batch.id));
}

/** A batch reserves footprints immediately. Delivery replaces that reservation with actual inventory. */
export function committedCompanyRackCount(state: Readonly<GameState>, companyId: string, excludeCommandId?: string): number {
  let total = Object.values(state.slices.compute.racks).filter(rack => rack.companyId === companyId).length;
  total += committedFabRacks(state, companyId).reduce((sum, batch) => sum + batch.racks, 0);
  for (const command of state.queuedCommands) {
    if (command.companyId !== companyId || command.id === excludeCommandId) continue;
    const p = command.payload;
    if (p.kind === 'order_rack') total++;
    if (p.kind === 'order_chip_batch' || p.kind === 'order_fab_batch') total += p.racks;
  }
  return total;
}

export function fabSiteSlotsCU(state: Readonly<GameState>, companyId: string, siteId: string, excludeCommandId?: string): number {
  let total = Object.values(state.slices.industry?.fabs ?? {}).filter(fab => fab.siteId === siteId && fab.companyId === companyId)
    .reduce((sum, fab) => sum + fab.siteSlotsCU, 0);
  for (const command of state.queuedCommands) {
    if (command.companyId !== companyId || command.id === excludeCommandId) continue;
    const p = command.payload;
    if (p.kind === 'build_fab' && p.siteId === siteId) total += FAB_RULES.siteSlotsCU[p.type];
  }
  return total;
}

export function fabPowerUnitsAtSite(state: Readonly<GameState>, siteId: string): number {
  const fabs = Object.values(state.slices.industry?.fabs ?? {});
  if (!fabs.length) return 0;
  const running = new Set(Object.values(state.slices.industry.fabBatches).filter(batch => batch.status === 'queued' || batch.status === 'fabricating').map(batch => batch.fabId));
  const offline = new Set(Object.values(state.slices.industry.overhauls).filter(order => order.status === 'scheduled' && order.offlineWeek === state.week).map(order => order.assetKey));
  return fabs.filter(fab => fab.siteId === siteId && fab.status === 'active' && !fab.paused && running.has(fab.id) && !offline.has('fab:' + fab.id))
    .reduce((sum, fab) => sum + (FAB_TYPES.find(type => type.id === fab.type)?.powerUnits ?? 0), 0);
}

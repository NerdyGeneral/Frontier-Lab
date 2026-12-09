import { CONTENT } from '../content/catalog';
import type { GameContent, GameState } from '../contracts/types';
import { operationsSuspended } from '../core/cash-crisis';
import { checkedAdd } from '../core/math';
import { getComputePools } from './compute-pools';
import { observeComputeReservation } from './compute-reservation-view';

export function getSiteMemory(state: Readonly<GameState>, siteId: string, content: GameContent = CONTENT) {
  const site = state.slices.compute.facilities[siteId];
  if (site?.companyId !== state.playerCompanyId) return null;

  const owner = site.companyId, suspended = operationsSuspended(state, owner);
  const serviceIssue = site.status === 'building' ? (site.paused ? 'Construction is paused.' : 'This site is under construction.')
    : site.status === 'commissioning' ? 'This site is awaiting commissioning.'
    : suspended ? 'Unpaid bills have suspended operations.' : null;
  const installedPools = getComputePools(state, owner, content).filter(pool => pool.location === site.id && pool.ownership === 'owned');
  let observation: ReturnType<typeof observeComputeReservation>;
  if (!serviceIssue && installedPools.some(pool => pool.rackCount > 0)) {
    try { observation = observeComputeReservation(state, owner, content); }
    catch { /* Show capacity without asserting how much is in use if the reservation cannot be read. */ }
  }

  const usedMemory = new Map<string, number>();
  for (const grant of observation?.grants ?? []) {
    const occupied = grant.memoryMU - (grant.sharedMemoryMU ?? 0);
    usedMemory.set(grant.poolId, checkedAdd(usedMemory.get(grant.poolId) ?? 0, occupied));
  }
  const rows = (observation?.pools.filter(pool => pool.location === site.id && pool.ownership === 'owned') ?? installedPools).map(pool => {
    const totalMU = serviceIssue ? 0 : pool.memoryMU;
    const usedMU = totalMU === 0 ? 0 : observation ? (usedMemory.get(pool.id) ?? 0) : null;
    // A linked pool can host training larger than itself; its own free memory never shows below zero.
    return { id: pool.id, name: pool.name, totalMU, usedMU, freeMU: usedMU === null ? null : Math.max(0, totalMU - usedMU),
      linkedMU: serviceIssue ? 0 : pool.linkedMemoryMU ?? 0,
      note: serviceIssue ? null : (pool.bottleneck || null) };
  });
  const usable = rows.filter(row => row.totalMU > 0);
  const issue = serviceIssue ?? (!rows.length ? 'No GPU racks are installed at this site.'
    : !usable.length ? 'No GPU pool is online at this site.'
    : !observation ? 'Current reservations could not be read.' : null);

  return { rows, issue, week: observation ? state.week : null,
    largestFreeMU: usable.length && observation ? Math.max(...usable.map(pool => pool.freeMU!)) : null };
}

import { SLOT_DEFINITIONS } from '../content/slots';
import { INDUSTRY_SLOT_IDS, isRetiredSlot, slotAssignmentId } from '../contracts/fleet';
import type { IndustrySlotId, SlotId } from '../contracts/fleet';
import type { GameState } from '../contracts/types';
import { mulDiv } from '../core/math';
import { manualModelOffline } from './world-model-availability';

export function isIndustrySlot(id: SlotId): id is IndustrySlotId {
  return INDUSTRY_SLOT_IDS.some(slot => slot === id);
}

export function validSlotScope(state: Readonly<GameState>, companyId: string, slotId: SlotId, scopeId?: string | null): boolean {
  const scope = SLOT_DEFINITIONS[slotId]?.scope;
  if (scope === 'company') return scopeId == null;
  if (!scopeId) return false;
  if (scope === 'fab') return state.slices.industry.fabs[scopeId]?.companyId === companyId;
  return scope === 'site' && state.slices.compute.facilities[scopeId]?.companyId === companyId;
}

/** The command boundary can use the preceding funded week. Active work uses the receipt
 * already published by Fleet for the current week. Unfunded or faulted slots confer no benefit. */
export function getIndustrySlot(state: Readonly<GameState>, companyId: string, slotId: IndustrySlotId, scopeId?: string, atWeek = state.week) {
  if (isRetiredSlot(slotId)) return undefined;
  const key = slotAssignmentId(companyId, slotId, scopeId);
  const assignment = state.slices.fleet.assignments[key];
  if (assignment?.status !== 'active' || manualModelOffline(state, assignment.modelId)) return undefined;
  const receipt = state.slices.fleet.receipts[key];
  const current = receipt?.modelId === assignment.modelId && receipt.week >= atWeek - 1 && receipt.week <= atWeek ? receipt : undefined;
  const funded = !!current && !current.fault && current.executedCUw > 0 && current.outputUnits > 0;
  const quality = current ? current.outputBps - 10_000 : 0;
  return {
    assignment,
    funded,
    qBps: funded ? Math.sign(quality) * mulDiv(Math.abs(quality), current.executedCUw, current.requestedCUw) : 0,
    planningBps: current?.planningBps ?? 0,
  };
}

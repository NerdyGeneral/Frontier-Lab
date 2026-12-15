import {projectQueuedCompute} from './compute-allocation-fit';
import { type GameState, type GameContent, type GameCommand } from '../contracts/types';
import { observeComputeReservation } from './compute-reservation-view';
import { formatUnits } from '../core/math';

export function queuedFleet(state: GameState) {
  const id = state.playerCompanyId, compute = state.slices.compute, original = compute.fleets[id];
  const {changed,cloudCU,allocation}=projectQueuedCompute(state,id);
  if(!changed) return state;
  const fleet={...original,cloudCU,allocation};
  fleet.memoryMU += 2*(fleet.cloudCU-original.cloudCU);
  return { ...state, slices: { ...state.slices, compute: { ...compute, fleets: { ...compute.fleets, [id]:fleet } } } };
}

export function isRentalReturn(state:GameState,c:GameCommand){
  return c.companyId===state.playerCompanyId && c.id.startsWith('capacity-rule-') && c.payload.kind==='apply_studio_plan'
    && c.payload.commands.some(p=>p.kind==='set_cloud_capacity' && p.cu<state.slices.compute.fleets[c.companyId].cloudCU);
}

// The normal reserve pass accounts for placement, shared memory, chip fit, staff,
// headroom and all other workloads. Compare each grant, never just fleet totals.
export function returnRisk(state:GameState, command:GameCommand, content:GameContent) {
  if(!isRentalReturn(state,command)) return;
  const id=state.playerCompanyId;
  const candidate=queuedFleet({...state,queuedCommands:[command]});
  const grants=(s:GameState)=>observeComputeReservation({...s,week:s.week+1},id,content)?.fleet?.lastGrants;
  const after=grants(candidate);
  if(!after) return 'Placement could not be verified.';
  const short=after.filter(g=>g.grantedWork<g.requestedWork);
  if(!short.length) return;
  const before=grants(state);
  const worse=short.find(g=>g.grantedWork<(before?.find(b=>b.requestId===g.requestId)?.grantedWork??g.requestedWork));
  if(worse) {
    const name=state.slices.products.offers[worse.requestId.replace(/^serve:/,'')]?.name??'Active work';
    return name+' would receive '+formatUnits(worse.grantedWork)+' of '+formatUnits(worse.requestedWork)+' CUw. '+worse.reason;
  }
}

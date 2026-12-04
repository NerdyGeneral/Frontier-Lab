import type { DomainModule, GameContent, GameState, LedgerFact, ModuleContext, ResourceFrame, WorkRequest } from '../contracts/types';
import { createDefaultModules } from '../core/foundation-modules';
import { drawOnce } from '../core/random';
import { getComputePools } from './compute-pools';

/** Run the current reserve phase in isolation, using the real request builders,
 * workforce and GPU grants. No clock, queue, cash or saved result changes. */
export function observeComputeReservation(state: Readonly<GameState>, companyId: string, content: GameContent, candidate?: WorkRequest) {
  const modules = createDefaultModules(content);
  const resources: ResourceFrame = { requests: [], staffGrants: [], computeGrants: [] };
  const facts: LedgerFact[] = [];
  let snapshot = state;
  const context = (owner: DomainModule): ModuleContext => ({ week: state.week, phase: 'reserve', content, facts, resources,
    random: { draw: key => drawOnce(state.seed, owner.id + ':' + key) } });
  const reserveOrder = [...modules].sort((a, b) => Number(a.owns.includes('fleet')) - Number(b.owns.includes('fleet')));
  for (const owner of reserveOrder) {
    const result = owner.handlers.reserve?.(snapshot, context(owner));
    if (!result) continue;
    if (result.updates) snapshot = { ...snapshot, slices: { ...snapshot.slices, ...result.updates } };
    resources.requests.push(...(result.workRequests ?? []).filter(request => request.companyId === companyId));
    facts.push(...(result.facts ?? []));
  }
  const company = modules.find(owner => owner.owns.includes('company'))!;
  const compute = modules.find(owner => owner.owns.includes('compute'))!;
  const staffing = company.grantResources!(snapshot, context(company));
  resources.staffGrants = staffing.staffGrants ?? [];
  if (staffing.updates) snapshot = { ...snapshot, slices: { ...snapshot.slices, ...staffing.updates } };
  const pools = getComputePools(snapshot, companyId, content, resources.staffGrants);
  if (candidate) {
    if (resources.requests.some(request => request.id === candidate.id)) return undefined;
    resources.requests.push(candidate);
  }
  const result = compute.grantResources!(snapshot, context(compute));
  return { pools, requests: resources.requests, grants: result.computeGrants ?? [], staffGrants: resources.staffGrants,
    fleet: result.updates?.compute?.fleets[companyId] };
}

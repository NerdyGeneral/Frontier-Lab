import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { GameState, HardwareRack, ModuleContext, WorkRequest } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { FastFabricProject } from '../src/contracts/wave4-hardware';
import { mulDiv } from '../src/core/math';
import { collectResourceResult } from '../src/core/resources';
import { createComputeModule } from '../src/modules/compute';
import { getComputePools, getInfrastructureOperatingStaff, infrastructureOperationsId, poolWorkMemoryMU, usesCrossRackTraining,
  workloadPoolMultiplierBps } from '../src/modules/compute-pools';
import { poolsLinked } from '../src/modules/era-technology-effects';
import { getTrainingReadiness } from '../src/modules/training-readiness';
import { createPlayerOnlyState } from './fixtures/player-only';

const SITE = 'link-site';
const LINK = CONTENT.research.find(row => 'effects' in row && (row.effects as { kind: string }[]).some(effect => effect.kind === 'pool-link'))!;

/** One 16 CU / 32 MU rack at colocation and one at an owned site. `fabric` names the locations with active fast fabric. */
function twoSites({ research = true, fabric = ['colocation', SITE] }: { research?: boolean; fabric?: string[] } = {}) {
  const state = createPlayerOnlyState(), companyId = state.playerCompanyId;
  if (research) {
    const known = new Set<string>();
    const add = (id: string) => { if (!known.has(id)) { known.add(id); CONTENT.research.find(row => row.id === id)?.requires.forEach(add); } };
    add(LINK.id);
    state.slices.research.completedByCompany[companyId] = [...known];
  }
  state.slices.compute.facilities[SITE] = { id: SITE, companyId, name: 'Link site', status: 'active', paused: false,
    stageIndex: 0, stages: [], slotsCU: 64 * U, startedWeek: 0, readyWeek: 1, lastBottleneck: '' };
  for (const location of ['colocation', SITE]) {
    const rack: HardwareRack = { id: `link-rack-${location}`, companyId, hardwareId: 'general', location, status: 'installed', orderedWeek: 1,
      arrivalWeek: 2, installationStartedWeek: 2, completedInstallStaff: U, readyWeek: 3, installedWeek: 3, usableCU: 16 * U, memoryMU: 32 * U,
      purchaseCents: 100_000, requiredInstallStaff: U, lastBottleneck: '' };
    state.slices.compute.racks[rack.id] = rack;
  }
  for (const location of fabric) {
    const project: FastFabricProject = { id: `link-fabric-${location}`, companyId, location, status: 'active', paused: false, startedWeek: 1,
      requiredWeeks: 1, elapsedWeeks: 1, requiredStaff: U, completedStaff: U, requiredWorkCUw: U, completedWorkCUw: U, completedWeek: 2, readyWeek: 3,
      purchaseCents: 1_000_000, paymentId: `link-fabric-${location}-payment`, lastBottleneck: '' };
    state.slices.compute.fabricProjects[project.id] = project;
  }
  state.week = 4;
  for (let index = 0; index < 12; index++) state.slices.company.staff[`link-operator-${index}`] = { id: `link-operator-${index}`, companyId,
    role: 'infrastructure', hiredWeek: 0, readyWeek: 2, assignedFte: U };
  const fleet = state.slices.compute.fleets[companyId];
  fleet.cloudCU = 0; fleet.ownedCU = 32 * U; fleet.allocation = { serving: 8 * U, development: 24 * U, research: 0 };
  return { state, companyId };
}

function work(companyId: string, id: string, memoryMU: number, extra: Partial<WorkRequest> = {}): WorkRequest {
  return { id, companyId, taskId: id, category: 'development', workloadKind: 'training', normalizedWorkCUw: 4 * U, memoryMU, priority: 5, poolId: 'auto', ...extra };
}

function context(state: GameState, ...requests: WorkRequest[]): ModuleContext {
  const companyId = state.playerCompanyId, operationsId = infrastructureOperationsId(companyId);
  const staffDemand = [{ role: 'infrastructure' as const, staffWeeks: getInfrastructureOperatingStaff(state, companyId, CONTENT) }];
  const operations: WorkRequest = { id: operationsId, taskId: operationsId, companyId, category: 'research', normalizedWorkCUw: 0, memoryMU: 0,
    priority: 0, poolId: 'auto', staffDemand };
  return { content: CONTENT, week: state.week, phase: 'reserve', facts: [], random: { draw: () => 0.5 },
    resources: { requests: [operations, ...requests], staffGrants: [{ requestId: operationsId, grants: staffDemand }], computeGrants: [] } };
}

function grant(state: GameState, ...requests: WorkRequest[]) {
  const module = createComputeModule(CONTENT), ctx = context(state, ...requests);
  const result = module.grantResources!(state, ctx);
  const pools = getComputePools(state, state.playerCompanyId, CONTENT, ctx.resources.staffGrants).filter(pool => pool.ownership === 'owned');
  const reason = (id: string) => result.updates!.compute!.fleets[state.playerCompanyId].lastGrants.find(item => item.requestId === id)?.reason ?? '';
  const validate = (grants = result.computeGrants!) => collectResourceResult(structuredClone(ctx.resources), module, { computeGrants: grants }, 'grant', state, CONTENT);
  return { result, pools, reason, validate, of: (id: string) => result.computeGrants!.find(item => item.requestId === id)! };
}

test('linked memory pools is an era-2 discovery that follows fast-fabric research', () => {
  assert.ok('era' in LINK && LINK.era === 2 && LINK.name === 'Linked memory pools');
  const requires = (id: string, target: string): boolean => (CONTENT.research.find(row => row.id === id)?.requires ?? [])
    .some(parent => parent === target || requires(parent, target));
  assert.ok(requires(LINK.id, 'R14'), 'Fast fabric is researched before pools can link.');
  const { state, companyId } = twoSites();
  assert.equal(poolsLinked(state, companyId), true);
  assert.equal(poolsLinked(twoSites({ research: false }).state, companyId), false);
});

test('without the discovery, or with fabric at one site only, each pool keeps its own memory', () => {
  for (const setup of [twoSites({ research: false }), twoSites({ fabric: ['colocation'] }), twoSites({ fabric: [] })]) {
    const { state, companyId } = setup, big = work(companyId, 'big-run', 48 * U);
    const { pools, of, reason, validate } = grant(state, big);
    assert.equal(pools.length, 2);
    assert.ok(pools.every(pool => pool.linkedMemoryMU === undefined && poolWorkMemoryMU(pool) === pool.memoryMU));
    assert.equal(of(big.id).hardwareEffectiveCUw, 0);
    assert.match(reason(big.id), /Memory full: this request needs 48 MU in one compatible pool/);
    assert.doesNotThrow(() => validate());
  }
});

test('linked pools lend memory to training across sites, at the cross-rack rate', () => {
  const { state, companyId } = twoSites(), big = work(companyId, 'big-run', 48 * U);
  const { pools, of, validate } = grant(state, big);
  const total = pools.reduce((sum, pool) => sum + pool.memoryMU, 0);
  assert.equal(total, 64 * U);
  for (const pool of pools) {
    assert.equal(pool.linkedMemoryMU, total - pool.memoryMU);
    assert.equal(poolWorkMemoryMU(pool), total);
    assert.equal(poolWorkMemoryMU(pool, 'serving'), pool.memoryMU, 'Serving never counts borrowed memory.');
  }
  const placed = of(big.id), host = pools.find(pool => pool.id === placed.poolId)!;
  assert.equal(placed.memoryMU, 48 * U);
  assert.equal(placed.hardwareEffectiveCUw, 4 * U);
  // The workspace is larger than the host pool, so the job runs across the fabric even from a single rack.
  assert.equal(host.rackCount, 1);
  assert.equal(usesCrossRackTraining(host, 'development', placed.physicalCUw, placed.memoryMU), true);
  const crossRate = workloadPoolMultiplierBps(host, big, true), localRate = workloadPoolMultiplierBps(host, big, false);
  assert.ok(crossRate < localRate);
  assert.equal(placed.physicalCUw, mulDiv(4 * U, 10_000, crossRate, 'ceil'));
  assert.doesNotThrow(() => validate());
  // A job that fits its own pool is unchanged by the link.
  const small = work(companyId, 'small-run', 16 * U), local = grant(state, small);
  assert.equal(usesCrossRackTraining(host, 'development', local.of(small.id).physicalCUw, 16 * U), false);
  assert.equal(local.of(small.id).physicalCUw, mulDiv(4 * U, 10_000, localRate, 'ceil'));
});

test('linked pools share one memory budget: what one job borrows the next cannot use', () => {
  const { state, companyId } = twoSites();
  const first = work(companyId, 'run-a', 48 * U, { priority: 5 }), tooBig = work(companyId, 'run-b', 20 * U, { priority: 6 });
  const refused = grant(state, first, tooBig);
  assert.equal(refused.of(first.id).memoryMU, 48 * U);
  assert.equal(refused.of(tooBig.id).memoryMU, 0);
  assert.match(refused.reason(tooBig.id), /Memory full: this request needs 20 MU; your linked pools have 16 MU free/);
  const fits = work(companyId, 'run-b', 16 * U, { priority: 6 }), both = grant(state, first, fits);
  assert.equal(both.of(fits.id).memoryMU, 16 * U);
  assert.doesNotThrow(() => both.validate());
  // The independent boundary refuses grants that together exceed the linked pools' memory,
  // even when rented cloud memory keeps the company-wide total within bounds.
  const rented = twoSites();
  rented.state.slices.compute.fleets[companyId].cloudCU = 64 * U;
  const hostId = both.of(first.id).poolId, pinned = { ...first, poolId: hostId }, second = work(companyId, 'run-b', 48 * U, { priority: 6, poolId: hostId });
  const honest = grant(rented.state, pinned, second);
  assert.equal(honest.of(second.id).memoryMU, 0);
  assert.doesNotThrow(() => honest.validate());
  const forged = honest.result.computeGrants!.map(item => item.requestId === second.id ? { ...honest.of(pinned.id), requestId: second.id } : item);
  assert.throws(() => honest.validate(forged), /exceeds the memory of its linked pools/);
});

test('serving stays inside one pool even when pools are linked', () => {
  const { state, companyId } = twoSites();
  const resident = work(companyId, 'serve-big', 48 * U, { category: 'serving', workloadKind: 'inference' });
  const { of, reason, validate } = grant(state, resident);
  assert.equal(of(resident.id).memoryMU, 0);
  assert.match(reason(resident.id), /Memory full/);
  assert.doesNotThrow(() => validate());
  // Serving memory in a lender pool comes out of what training can borrow.
  const serving = work(companyId, 'serve-small', 24 * U, { category: 'serving', workloadKind: 'inference', priority: 1 });
  const training = work(companyId, 'big-run', 48 * U), mixed = grant(state, serving, training);
  assert.equal(mixed.of(serving.id).memoryMU, 24 * U);
  assert.equal(mixed.of(training.id).memoryMU, 0);
  assert.match(mixed.reason(training.id), /your linked pools have 40 MU free/);
});

test('the training memory card counts linked memory', () => {
  const placement = { requiredMemoryMU: 48 * U, trainingWorkCUw: 4 * U, requestPriority: 5, hints: { modelArchitecture: 'dense' as const, workloadKind: 'training' as const } };
  const linked = getTrainingReadiness(twoSites().state, twoSites().companyId, placement);
  assert.equal(linked.largestCompatiblePoolMU, 64 * U);
  assert.equal(linked.capacityShortfallMU, 0);
  assert.ok(linked.pools.length === 2 && linked.pools.every(pool => pool.linked && pool.capacityMU === 64 * U));
  const apart = getTrainingReadiness(twoSites({ research: false }).state, twoSites().companyId, placement);
  assert.equal(apart.status, 'memory-shortfall');
  assert.equal(apart.largestCompatiblePoolMU, 32 * U);
  assert.ok(apart.pools.every(pool => !pool.linked));
});

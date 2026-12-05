import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { DomainModule, ResourceGrant, WorkRequest } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, createInitialState, submitCommand } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { deserializeState } from '../src/core/snapshot';
import { getTrainingPreview } from '../src/modules/lab-planner';
import { getTrainingReadiness } from '../src/modules/training-readiness';

const starter = { baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id };

function load(name: string) {
  const decoded = deserializeState(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8'));
  assert.ok(decoded.ok, decoded.ok ? undefined : decoded.error);
  return decoded.state;
}

test('current GPU data is available before cost tracking and excludes unapplied capacity orders', () => {
  const state = createInitialState(), owner = state.playerCompanyId;
  const { placement } = getTrainingPreview(state, owner, starter);
  const queued = submitCommand(state, { kind: 'set_cloud_capacity', cu: 6 * U });
  assert.ok(queued.accepted, queued.reason?.message);
  const before = canonicalStateHash(queued.state);
  const ready = getTrainingReadiness(queued.state, owner, placement);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.snapshotWeek, 0);
  assert.equal(ready.selectedPoolId, 'general-cloud');
  assert.deepEqual([ready.requiredMemoryMU, ready.largestCompatiblePoolMU, ready.largestCompatibleFreeMU, ready.remainingDevelopmentCU], [4, 8, 8, 2].map(n => n * U));
  assert.deepEqual(ready.pools, [{ id: 'general-cloud', name: 'General cloud', capacityMU: 8 * U, freeMU: 8 * U, servingMU: 0, otherWorkMU: 0 }]);
  assert.equal(canonicalStateHash(queued.state), before);
  const sparse = getTrainingReadiness(queued.state, owner, { ...placement, hints: { ...placement.hints, modelArchitecture: 'sparse', requiresFastFabric: true } });
  assert.equal(sparse.status, 'no-compatible-pool');
  assert.equal(sparse.incompatibility, 'fast-fabric');
  assert.equal(sparse.largestCompatibleFreeMU, null);
  assert.deepEqual(sparse.pools, []);
});

test('one compatible pool must fit the draft, with earlier serving and research counted in the pool that actually granted memory', () => {
  const state = load('wave9-snapshot'), owner = state.playerCompanyId;
  const { placement } = getTrainingPreview(state, owner, starter);
  const contended = getTrainingReadiness(state, owner, { ...placement, requiredMemoryMU: 100 * U });
  assert.equal(contended.status, 'contended');
  assert.equal(contended.selectedPoolId, undefined);
  assert.equal(contended.largestCompatiblePoolMU, 112 * U);
  assert.equal(contended.largestCompatibleFreeMU, 97_750_000_000);
  assert.equal(contended.memoryShortfallMU, 2_250_000_000);
  assert.equal(contended.capacityShortfallMU, 0);
  assert.equal(contended.pools.find(pool => pool.id === 'general-cloud')?.servingMU, 14_250_000_000);
  assert.equal(contended.pools.find(pool => pool.id === 'owned:colocation:training')?.otherWorkMU, 2_330_000_000);
  for (const pool of contended.pools) assert.equal(pool.freeMU! + pool.servingMU! + pool.otherWorkMU!, pool.capacityMU);
  const short = getTrainingReadiness(state, owner, { ...placement, requiredMemoryMU: 120 * U });
  assert.equal(short.status, 'memory-shortfall');
  assert.equal(short.capacityShortfallMU, 8 * U);
  assert.ok(short.pools.reduce((sum, pool) => sum + pool.capacityMU, 0) > short.requiredMemoryMU);

  const fleet = state.slices.compute.fleets[owner];
  fleet.allocation.development = U / 2;
  const reserved = getTrainingReadiness(state, owner, placement);
  assert.equal(reserved.status, 'contended');
  assert.equal(reserved.memoryShortfallMU, 0);
  assert.equal(reserved.remainingDevelopmentCU, 0);
  assert.equal(reserved.computeConstraint, 'reserved');
  assert.match(reserved.computeReason ?? '', /capacity|workload ceiling/);
  fleet.allocation.development = 0;
  const unassigned = getTrainingReadiness(state, owner, placement);
  assert.equal(unassigned.status, 'no-development-compute');
  assert.equal(unassigned.computeConstraint, 'unassigned');
});

test('the preview uses the same workspace and compatibility hints as an ordinary paid training request', () => {
  let state = load('alpha13-dataset-archival');
  const owner = state.playerCompanyId;
  const earlier = Object.values(state.slices.models.trainingRuns).find(run => run.companyId === owner && run.status === 'running');
  assert.ok(earlier);
  const paused = submitCommand(state, { kind: 'set_job_paused', jobId: earlier.id, paused: true });
  assert.ok(paused.accepted, paused.reason?.message);
  state = paused.state;
  // Let the committed data work finish so its earlier staff requests leave the
  // founder free to supply Design points to the new training job.
  for (let i = 0; i < 5; i++) {
    const tick = advanceWeek(state, CONTENT, createDefaultModules(CONTENT), { recover: false });
    assert.ok(tick.accepted, tick.reason?.message);
    state = tick.state;
  }
  assert.equal(state.slices.models.trainingRuns[earlier.id].status, 'paused');
  assert.ok(Object.values(state.slices.data.preparationJobs).filter(job => job.companyId === owner).every(job => job.status === 'complete'));
  const forecast = getTrainingPreview(state, owner, starter);
  const before = canonicalStateHash(state);
  const readiness = getTrainingReadiness(state, owner, forecast.placement);
  assert.equal(readiness.status, 'ready');
  assert.equal(canonicalStateHash(state), before);
  const submitted = submitCommand(state, { kind: 'start_training', ...starter });
  assert.ok(submitted.accepted, submitted.reason?.message);
  const id = `training-${submitted.commandId}:work`;
  let captured: { request: WorkRequest; grant?: ResourceGrant } | undefined;
  const observer: DomainModule = { id: 'test-training-readiness-observer', owns: [], handlers: {
    execute(_state, ctx) {
      const request = ctx.resources.requests.find(item => item.id === id);
      if (request) captured = { request, grant: ctx.resources.computeGrants.find(item => item.requestId === id) };
      return {};
    },
  } };
  const tick = advanceWeek(submitted.state, CONTENT, [observer, ...createDefaultModules(CONTENT)], { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  assert.equal(tick.state.commandReceipts[submitted.commandId!]?.status, 'accepted');
  assert.ok(captured, 'The paid run asked the scheduler for GPU placement.');
  assert.equal(captured.request.memoryMU, forecast.memoryMU);
  assert.equal(captured.request.priority, forecast.placement.requestPriority);
  for (const key of Object.keys(forecast.placement.hints) as (keyof typeof forecast.placement.hints)[]) {
    assert.deepEqual(captured.request[key], forecast.placement.hints[key]);
  }
  assert.ok(captured.grant?.hardwareEffectiveCUw, 'The real run received positive GPU work.');
  assert.equal(captured.grant?.memoryMU, readiness.requiredMemoryMU);
});

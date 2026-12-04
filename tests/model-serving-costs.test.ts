import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { ComputePool, LedgerFact, ModuleContext, WorkRequest } from '../src/contracts/types';
import { advanceWeek, createInitialState } from '../src/core/engine';
import { assertModelServingCosts } from '../src/core/model-serving-costs-validation';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { getComputePools } from '../src/modules/compute-pools';
import { emptyIndustryCompany } from '../src/modules/industry-state';
import { getModelServingCost, recordModelServingCosts } from '../src/modules/model-serving-costs';
import { servingModelBinding } from '../src/modules/serving-model-binding';

test('an older campaign gains a zero cost after its first metered inactive week', () => {
  const game = createInitialState(), modelId = CONTENT.seedModel.id;
  assert.equal(getModelServingCost(game, modelId), null);
  const tick = advanceWeek(game, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  assert.deepEqual(getModelServingCost(tick.state, modelId), {
    week: 1, modelId, totalCents: 0, cloudCents: 0, ownedWorkCents: 0, electricityCents: 0, physicalCUw: 0,
    workloads: [], sharedWorkloads: [],
  });
  const loaded = deserializeState(serializeState(tick.state));
  assert.ok(loaded.ok, !loaded.ok ? loaded.error : undefined);
  assert.deepEqual(getModelServingCost(loaded.state, modelId), getModelServingCost(tick.state, modelId));
});

test('cloud, owned work and electricity attribute only their metered grant, with shared routes shown once', () => {
  // This isolated meter fixture supplies settled grants and bills directly.
  const game = createInitialState(), companyId = game.playerCompanyId, first = CONTENT.seedModel.id, second = 'second-model';
  game.week = 1;
  game.slices.models.versions[second] = { ...game.slices.models.versions[first], id: second, name: 'Second model' };
  const account = game.slices.industry.companies[companyId] = emptyIndustryCompany(companyId);
  account.activeSinceWeek = 1;
  account.energyBills.push({ week: 1, mode: 'fixed', indexBps: 12_500, spotIndexBps: 11_000,
    eligibleCents: 18_000, chargedCents: 22_500, spotEquivalentCents: 19_800, dispatcherSavingCents: 0, byRegion: { 'north-america': 22_500 } });
  const cloud: ComputePool = { ...getComputePools(game, companyId)[0], nominalCU: 4 * U, capacityCU: 4 * U };
  const owned: ComputePool = { ...cloud, id: 'owned:colocation:general', ownership: 'owned', location: 'colocation', variableCentsPerCUw: 10_000 };
  const request = (id: string, category: WorkRequest['category'], headroomBps = 0): WorkRequest =>
    ({ id, companyId, taskId: id, category, normalizedWorkCUw: 2 * U, memoryMU: 0, priority: 0, poolId: 'auto', headroomBps });
  const requests = [
    { ...request('direct', 'serving'), servingModels: servingModelBinding('fleet-slot', 'slot-1', 'Research assistant', first) },
    { ...request('shared', 'serving', 1000), servingModels: servingModelBinding('product', 'product-1', 'Routed product', first, second) },
    request('training', 'development'), request('unrelated', 'serving'),
  ];
  const computeGrants = requests.map((row, index) => ({
    requestId: row.id, poolId: index === 0 || index === 2 ? owned.id : cloud.id,
    physicalCUw: index === 0 ? 2 * U : U, hardwareEffectiveCUw: index === 0 ? 2 * U : U, memoryMU: 0,
  }));
  const facts: LedgerFact[] = [
    { id: companyId + ':cloud-rent:1', companyId, week: 1, sourceId: 'general-cloud-reservation', label: 'Rent', category: 'rent', kind: 'expense', amountCents: 20_000 },
    { id: companyId + ':owned-variable:1', companyId, week: 1, sourceId: 'owned-gpu-work', label: 'Owned work', category: 'operating', kind: 'expense', amountCents: 12_000 },
    { id: companyId + ':energy:1', companyId, week: 1, sourceId: 'industry-energy', label: 'Energy', category: 'operating', kind: 'expense', amountCents: 22_500 },
  ];
  for (const fact of facts) {
    game.slices.company.postedFacts[fact.id] = true;
    game.slices.company.ledger.push({ ...fact, paidCents: fact.amountCents, unpaidCents: 0 });
  }
  game.slices.compute.fleets[companyId].lastWork.serving = 4 * U;
  const ctx: ModuleContext = { week: 1, phase: 'plan', content: CONTENT, random: { draw: () => 0 }, facts,
    resources: { requests, computeGrants, staffGrants: [] } };
  game.slices.compute.modelServingCosts = recordModelServingCosts(game, ctx, [cloud, owned]);
  assert.doesNotThrow(() => assertModelServingCosts(game));
  const direct = getModelServingCost(game, first)!, secondary = getModelServingCost(game, second)!;
  assert.deepEqual([direct.totalCents, direct.ownedWorkCents, direct.electricityCents, direct.physicalCUw], [23_000, 8_000, 15_000, 2 * U]);
  assert.equal(secondary.totalCents, 0);
  assert.equal(direct.sharedWorkloads[0].totalCents, 5500);
  assert.deepEqual(direct.sharedWorkloads, secondary.sharedWorkloads);
  assert.equal(game.slices.compute.modelServingCosts.lines.length, 2);

  const tampered = structuredClone(game);
  tampered.slices.compute.modelServingCosts!.lines[0].totalCents++;
  assert.throws(() => assertModelServingCosts(tampered), /invalid physical work or costs/);
});

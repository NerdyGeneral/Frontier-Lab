import test from 'node:test';
import assert from 'node:assert/strict';
import { RESOURCE_SCALE as CU, type Allocation } from '../src/contracts/types';
import { clampComputeAllocation, computeAllocationBounds, snapComputeAllocationSlider } from '../src/core/compute-allocation-draft';
import { advanceWeek, previewCommand, submitCommand } from '../src/core/index';
import { CONTENT } from '../src/content/catalog';
import { createPlayerOnlyState } from './fixtures/player-only';
import { createStudioPlanDraft, previewStudioPlan } from '../src/core/studio-planning';

test('compute sliders reserve the other workloads and stop at fleet capacity', () => {
  const allocation: Allocation = { serving: CU, development: 2 * CU, research: 0 };
  const before = structuredClone(allocation);
  const bounds = computeAllocationBounds(4 * CU, allocation);
  assert.equal(bounds.freeCU, CU);
  assert.deepEqual(bounds.maximumCU, { serving: 2 * CU, development: 3 * CU, research: CU });
  assert.equal(snapComputeAllocationSlider(4 * CU, allocation, 'research', 100 * CU), CU);
  assert.equal(snapComputeAllocationSlider(4 * CU, allocation, 'development', -CU), 0);
  assert.deepEqual(allocation, before, 'Moving a slider never mutates another workload');
});

test('slider snapping remains in integer resource units and exact fractional capacity is reachable', () => {
  const allocation: Allocation = { serving: 400_000_001, development: 3 * CU, research: 0 };
  const remaining = 599_999_999;
  assert.equal(snapComputeAllocationSlider(4 * CU, allocation, 'research', 0.39 * CU), CU / 2);
  assert.equal(snapComputeAllocationSlider(4 * CU, allocation, 'research', remaining), remaining);
  assert.equal(clampComputeAllocation(4 * CU, allocation, 'research', 123_456_789), 123_456_789, 'Exact entry is not snapped to slider increments');
  assert.equal(clampComputeAllocation(4 * CU, allocation, 'research', Number.NaN), 0);
});

test('a capacity reduction exposes the excess and sliders can recover without spending', () => {
  const allocation: Allocation = { serving: CU, development: 3 * CU, research: CU };
  const bounds = computeAllocationBounds(4 * CU, allocation);
  assert.equal(bounds.excessCU, CU);
  assert.equal(bounds.freeCU, 0);
  assert.equal(clampComputeAllocation(4 * CU, allocation, 'development', 2 * CU), 2 * CU);
});

test('rental reduction to one or zero CU stays recoverable using only sliders', () => {
  for (const capacityCU of [CU, 0]) {
    const game = createPlayerOnlyState(), plan = createStudioPlanDraft(game);
    plan.cloudCU = capacityCU;
    plan.allocation = { serving: 2 * CU, development: 2 * CU, research: 0 };
    // The engine now fits allocations to a smaller rental itself: development first, serving last.
    const shrunk = previewStudioPlan(game, plan);
    assert.equal(shrunk.valid, true, shrunk.reason ?? 'The reduced rental is admitted and the allocation shrinks to fit');
    const fitted = shrunk.proposed!.compute.allocation, total = shrunk.proposed!.compute.cloudCU + shrunk.proposed!.compute.ownedCU;
    assert.ok(fitted.serving + fitted.development + fitted.research <= total);
    assert.equal(fitted.development, 0, 'Development is cut before serving');
    assert.equal(fitted.serving, Math.min(2 * CU, total), 'Serving keeps what the smaller total can hold');
    assert.equal(snapComputeAllocationSlider(capacityCU, plan.allocation, 'serving', 3 * CU), 2 * CU, 'An over-capacity allocation cannot grow');
    for (const category of ['serving', 'development'] as const) {
      while (plan.allocation[category] > 0) {
        const bounds = computeAllocationBounds(capacityCU, plan.allocation);
        assert.ok(bounds.maximumCU[category] > 0, 'A nonzero workload retains an enabled slider');
        assert.ok(bounds.maximumCU[category] >= plan.allocation[category], 'The thumb shows its actual allocation');
        const previous = { ...plan.allocation };
        plan.allocation[category] = snapComputeAllocationSlider(capacityCU, plan.allocation, category, plan.allocation[category] - CU / 4);
        assert.ok(plan.allocation[category] < previous[category], 'An arrow-key reduction always makes progress');
        const other = category === 'serving' ? 'development' : 'serving';
        assert.equal(plan.allocation[other], previous[other], 'Recovery never redistributes another workload');
      }
    }
    assert.equal(computeAllocationBounds(capacityCU, plan.allocation).excessCU, 0);
    const recovered = previewStudioPlan(game, plan);
    assert.equal(recovered.valid, true, recovered.reason ?? 'The corrected plan should be admissible');
  }
});

test('allocation takes one accepted command, costs no rental money and applies only at the weekly boundary', () => {
  const initial = createPlayerOnlyState();
  const initialFleet = initial.slices.compute.fleets[initial.playerCompanyId];
  const allocation = { serving: CU, development: 2 * CU, research: CU };
  const payload = { kind: 'allocate_compute' as const, ...allocation };
  const quote = previewCommand(initial, payload, CONTENT);
  assert.equal(quote.accepted, true);
  assert.equal(quote.upfrontCostCents, 0);
  assert.equal(quote.weeklyCostDeltaCents, 0);
  const submitted = submitCommand(initial, payload, CONTENT);
  assert.equal(submitted.accepted, true);
  assert.equal(submitted.state.week, initial.week);
  assert.deepEqual(submitted.state.slices.compute.fleets[initial.playerCompanyId].allocation, initialFleet.allocation);
  assert.equal(submitted.state.queuedCommands.length, initial.queuedCommands.length + 1);
  const advanced = advanceWeek(submitted.state, CONTENT);
  assert.equal(advanced.accepted, true);
  assert.deepEqual(advanced.state.slices.compute.fleets[initial.playerCompanyId].allocation, allocation);
  assert.equal(advanced.state.slices.compute.fleets[initial.playerCompanyId].cloudCU, initialFleet.cloudCU);
});

test('an outdated capacity quote does not bypass engine validation on submission', () => {
  const initial = createPlayerOnlyState();
  const payload = { kind: 'allocate_compute' as const, serving: CU, development: 2 * CU, research: CU };
  assert.equal(previewCommand(initial, payload, CONTENT).accepted, true);
  const capacityChange = submitCommand(initial, { kind: 'set_cloud_capacity', cu: 3 * CU }, CONTENT);
  assert.equal(capacityChange.accepted, true);
  const changed = advanceWeek(capacityChange.state, CONTENT).state;
  const rejected = submitCommand(changed, payload, CONTENT);
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.reason?.code, 'CAPACITY_EXCEEDED');
  assert.equal(rejected.state.queuedCommands.length, changed.queuedCommands.length);
});

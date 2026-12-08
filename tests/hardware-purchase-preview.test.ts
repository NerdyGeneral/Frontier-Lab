import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, createInitialState, previewCommand, submitCommand } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { deserializeState } from '../src/core/snapshot';
import { observeComputeReservation } from '../src/modules/compute-reservation-view';
import { CONTENT } from '../src/content/catalog';
import { getHardwarePurchasePreview } from '../src/modules/hardware-purchase-preview';
import { getFabOrderQuote } from '../src/modules/industry-fabs';
import { getTrainingPreview } from '../src/modules/lab-planner';
import { getTrainingReadiness } from '../src/modules/training-readiness';

function tick(game: GameState, weeks = 1): GameState {
  let state = game;
  for (let i = 0; i < weeks; i++) {
    const advanced = advanceWeek(state);
    assert.ok(advanced.accepted, advanced.reason?.message);
    state = advanced.state;
  }
  return state;
}

function actThree() {
  const loaded = deserializeState(readFileSync(join(__dirname, 'fixtures', 'act-iii-complete.json'), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}

test('standard rack preview matches paid arrival and actual connected capacity only after installation', () => {
  let state = createInitialState();
  const draft = { kind: 'order_rack', hardwareId: 'general', location: 'colocation' } as const;
  const trainingDraft = getTrainingPreview(state, state.playerCompanyId, { baseModelId: CONTENT.seedModel.id,
    packetId: CONTENT.starterData.id, recipeId: 'medium-foundation' }).placement;
  assert.equal(trainingDraft.requiredMemoryMU, 24 * U);
  const hash = canonicalStateHash(state), look = getHardwarePurchasePreview(state, draft);
  const trainingLook = getHardwarePurchasePreview(state, draft, CONTENT, trainingDraft);
  const rich = getHardwarePurchasePreview(state, { ...draft, hardwareId: 'memory-rich' }, CONTENT, trainingDraft);
  assert.deepEqual([trainingLook.training?.freeMU, trainingLook.training?.shortfallMU], [16 * U, 8 * U],
    'Eight cloud MU cannot be combined with a new sixteen-MU owned pool.');
  assert.ok(rich.training);
  assert.deepEqual([rich.training?.freeMU, rich.training?.shortfallMU], [32 * U, 0]);
  assert.equal(rich.training.grantedPoolName, rich.destinationPool?.name);
  const sparseDraft = { ...trainingDraft, hints: { ...trainingDraft.hints, modelArchitecture: 'sparse', requiresFastFabric: true } } as const;
  const uncabled = getHardwarePurchasePreview(state, draft, CONTENT, sparseDraft);
  assert.equal(uncabled.training?.compatibilityReason, 'requires-fabric');
  assert.equal(uncabled.training?.freeMU, null);
  assert.equal(canonicalStateHash(state), hash);
  assert.deepEqual([look.orderWeek, look.arrivalWeek, look.earliestInstalledWeek, look.earliestOnlineWeek], [1, 7, 9, 9]);
  assert.deepEqual([look.footprintCU, look.hardwareCU, look.hardwareMU, look.installStaff], [8 * U, 8 * U, 16 * U, U]);
  assert.equal(look.pools.before.capacityCU, 4 * U);
  assert.equal(look.pools.after?.capacityCU, 12 * U);
  assert.equal(look.destinationPool?.capacityCU, 8 * U);
  const order = submitCommand(state, draft);
  assert.ok(order.accepted, order.reason?.message);
  const id = `rack-${order.commandId}`;
  state = tick(order.state);
  assert.equal(state.slices.compute.racks[id].purchaseCents, look.upfrontCostCents);
  assert.equal(state.slices.compute.racks[id].status, 'ordered');
  assert.equal(state.slices.compute.fleets[state.playerCompanyId].ownedCU, 0);
  state = tick(state, look.arrivalWeek! - state.week);
  assert.equal(state.slices.compute.racks[id].status, 'inventory');
  const install = submitCommand(state, { kind: 'install_rack', rackId: id });
  assert.ok(install.accepted, install.reason?.message);
  state = tick(install.state);
  assert.equal(state.slices.compute.racks[id].status, 'installing');
  assert.equal(state.slices.compute.racks[id].completedInstallStaff, look.installStaff);
  state = tick(state);
  assert.equal(state.slices.compute.racks[id].installedWeek, look.earliestInstalledWeek);
  const observed = observeComputeReservation(state, state.playerCompanyId, CONTENT);
  const actual = observed?.pools.find(pool => pool.id === look.destinationPool?.id);
  assert.equal(actual?.capacityCU, look.destinationPool?.capacityCU);
  assert.equal(actual?.memoryMU, look.destinationPool?.memoryMU);
  const actualTraining = getTrainingReadiness(state, state.playerCompanyId, trainingDraft);
  assert.equal(actualTraining.pools.find(pool => pool.id === actual?.id)?.freeMU, trainingLook.training?.freeMU);
});

test('a valid rack order at a construction site can have known inventory and installation weeks without an online week', () => {
  const opened = submitCommand(actThree(), { kind: 'start_facility' });
  assert.ok(opened.accepted, opened.reason?.message);
  const state = tick(opened.state), location = `facility-${opened.commandId}`;
  assert.equal(state.slices.compute.facilities[location].status, 'building');
  const look = getHardwarePurchasePreview(state, { kind: 'order_rack', hardwareId: 'training', location });
  assert.equal(look.reason, null);
  assert.equal(look.outcome, 'waiting-site');
  assert.equal(look.earliestInstalledWeek, look.arrivalWeek! + 2);
  assert.equal(look.earliestOnlineWeek, null);
  assert.equal(look.destinationPool?.capacityCU, 0);
  assert.match(look.destinationBottleneck ?? '', /commissioning/);
});

const fabDraft = { kind: 'order_fab_batch', fabId: 'fab-expansion13-factory-command-52', designId: 'chip-2aa96072', racks: 1, location: 'colocation' } as const;

test('outsourced preview matches the exact foundry order, including yielded CU rather than slot footprint', () => {
  const state = actThree(), draft = { kind: 'order_chip_batch', designId: fabDraft.designId, location: 'colocation', foundry: 'high-yield', racks: 2 } as const;
  const look = getHardwarePurchasePreview(state, draft), standard = getHardwarePurchasePreview(state, { ...draft, foundry: 'standard' });
  assert.equal(look.reason, null);
  assert.equal(look.arrivalKind, 'scheduled');
  assert.ok(look.hardwareCU > standard.hardwareCU);
  assert.ok(look.arrivalWeek! > standard.arrivalWeek!);
  const order = submitCommand(state, draft);
  assert.ok(order.accepted, order.reason?.message);
  const paid = tick(order.state), batch = paid.slices.compute.chipBatches[`chip-batch-${order.commandId}`];
  assert.deepEqual([look.upfrontCostCents, look.footprintCU, look.hardwareCU, look.arrivalWeek],
    [batch.purchaseCents, batch.attemptedCU, batch.usableCU, batch.arrivalWeek]);
  const racks = batch.rackIds.map(id => paid.slices.compute.racks[id]);
  assert.ok(racks.every(rack => rack.status === 'ordered'));
  assert.equal(look.hardwareMU, racks.reduce((sum, rack) => sum + rack.memoryMU, 0));
});

test('in-house estimate uses staffed production and exact yielded inventory, and stays unknown with no Hardware grant', () => {
  const state = actThree(), owner = state.playerCompanyId;
  const before = canonicalStateHash(state), look = getHardwarePurchasePreview(state, fabDraft);
  assert.equal(canonicalStateHash(state), before);
  assert.deepEqual([look.arrivalKind, look.orderWeek, look.arrivalWeek], ['estimated', 430, 431]);
  assert.deepEqual([look.upfrontCostCents, look.hardwareCU, look.hardwareMU], [448_000, 7_630_400_000, 15_260_800_000]);
  assert.ok(look.workloads.some(row => row.category === 'serving' && row.beforeCUw > 0));
  assert.ok(look.workloads.every(row => Number.isSafeInteger(row.afterCUw) && row.afterCUw >= 0));
  const order = submitCommand(state, fabDraft);
  assert.ok(order.accepted, order.reason?.message);
  const paid = tick(order.state), batch = paid.slices.industry.fabBatches[`chip-batch-${order.commandId}`];
  assert.equal(batch.completedWeek, look.arrivalWeek! - 1);
  assert.equal(batch.paidCents, look.upfrontCostCents);
  const delivered = tick(paid), rack = delivered.slices.compute.racks[`rack-${order.commandId}-1`];
  assert.deepEqual([rack.status, rack.arrivalWeek, rack.usableCU, rack.memoryMU], ['inventory', look.arrivalWeek, look.hardwareCU, look.hardwareMU]);

  let starved = state;
  for (const member of Object.values(state.slices.company.staff).filter(item => item.companyId === owner && item.role === 'hardware' && item.assignedFte > 0)) {
    const cut = submitCommand(starved, { kind: 'dismiss_staff', staffId: member.id });
    assert.ok(cut.accepted, cut.reason?.message);
    starved = cut.state;
  }
  starved = tick(starved);
  const blocked = getHardwarePurchasePreview(starved, fabDraft);
  assert.equal(blocked.arrivalWeek, null);
  assert.equal(blocked.arrivalKind, 'unknown');
  assert.equal(blocked.earliestOnlineWeek, null);
  const starvedTerms = getFabOrderQuote(starved, fabDraft).terms;
  assert.ok(starvedTerms);
  assert.equal(blocked.upfrontCostCents, starvedTerms.paidCents);
  assert.equal(blocked.hardwareCU, mulDiv(starvedTerms.rackFootprintCU, starvedTerms.yieldBps, 10_000));
});

test('fabrication lead time counts only same-week accepted orders ranked ahead of the new default ID', () => {
  const state = actThree(), earlier = { ...fabDraft, racks: 4 }, draft = { ...fabDraft, racks: 2 };
  const unqueued = getFabOrderQuote(state, draft);
  assert.ok(unqueued.estimatedArrivalWeek);
  const ahead = submitCommand(state, earlier, CONTENT, 'alpha-fab-queue');
  const behind = submitCommand(state, earlier, CONTENT, 'zulu-fab-queue');
  assert.ok(ahead.accepted, ahead.reason?.message);
  assert.ok(behind.accepted, behind.reason?.message);
  assert.equal(getFabOrderQuote(behind.state, draft).estimatedArrivalWeek, unqueued.estimatedArrivalWeek);
  const shared = getFabOrderQuote(ahead.state, draft);
  assert.equal(shared.workAhead, 40_000);
  assert.ok(shared.estimatedArrivalWeek && shared.estimatedArrivalWeek > unqueued.estimatedArrivalWeek);
  assert.equal(getHardwarePurchasePreview(ahead.state, draft).arrivalWeek, shared.estimatedArrivalWeek);
  assert.match(previewCommand(ahead.state, draft).summary, new RegExp(`Week ${shared.estimatedArrivalWeek}`));
  const paid = submitCommand(ahead.state, draft);
  assert.ok(paid.accepted, paid.reason?.message);
  const ordered = tick(paid.state), openingRate = ordered.slices.industry.fabs[fabDraft.fabId].lastWeek!.workAvailable;
  assert.equal(shared.estimatedArrivalWeek, ordered.week + Math.ceil(60_000 / openingRate));
  // Routine wear no longer slows a fab, so the opening rate holds and the estimate is the exact
  // delivery week: the batch completes the week before and arrives as inventory on the estimate.
  const completionWeek = tick(ordered, shared.estimatedArrivalWeek - 1 - ordered.week), batchId = `chip-batch-${paid.commandId}`;
  assert.equal(completionWeek.slices.industry.fabs[fabDraft.fabId].lastWeek!.workAvailable, openingRate);
  assert.equal(completionWeek.slices.industry.fabBatches[batchId].completedWeek, completionWeek.week);
  assert.equal(completionWeek.slices.compute.chipBatches[batchId], undefined);
  const delivery = tick(completionWeek);
  assert.equal(delivery.week, shared.estimatedArrivalWeek);
  assert.equal(delivery.slices.compute.chipBatches[batchId]?.deliveredWeek, shared.estimatedArrivalWeek);
});

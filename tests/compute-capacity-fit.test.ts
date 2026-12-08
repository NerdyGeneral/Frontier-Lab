import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { CAPACITY_FIT_RULES } from '../src/content/compute-capacity';
import { RESOURCE_SCALE as U, type Allocation, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { inCashCrisis } from '../src/core/cash-crisis';
import { selectCapacityPlan, selectCapacityStatus, selectCapacityWithdrawal, selectOperationsCoverage } from '../src/core/capacity-plan';
import { deserializeState } from '../src/core/snapshot';
import { createStudioPlanDraft, describeQueuedPlanChanges, previewStudioPlan, submitStudioPlan } from '../src/core/studio-planning';
import { canonicalStateHash } from '../src/core/canonical';
import { allocationTotal, fitAllocationToCapacity, projectQueuedCompute } from '../src/modules/compute-allocation-fit';
import { createComputeModule } from '../src/modules/compute';

const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
function fixture(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(directory, name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
let ids = 0;
function queue(state: GameState, payload: CommandPayload): GameState {
  const result = submitCommand(state, payload, CONTENT, 'capacity-' + ids++);
  assert.ok(result.accepted, `${payload.kind}: ${result.reason?.message}`);
  return result.state;
}
function step(state: GameState): GameState {
  const tick = advanceWeek(state, CONTENT);
  assert.ok(tick.accepted, tick.reason?.message);
  return tick.state;
}
const fleetOf = (state: GameState, id = state.playerCompanyId) => state.slices.compute.fleets[id];
const total = (state: GameState, id = state.playerCompanyId) => fleetOf(state, id).cloudCU + fleetOf(state, id).ownedCU;

test('the reported refusal is gone: releasing rent on the Act III save succeeds in one week', () => {
  const state = fixture('act-iii-complete.json'), before = fleetOf(state);
  assert.ok(allocationTotal(before.allocation) > 50 * U + before.ownedCU, 'the save allocates more than the smaller rental leaves');
  const preview = previewCommand(state, { kind: 'set_cloud_capacity', cu: 50 * U });
  assert.equal(preview.accepted, true, preview.reason?.message);
  assert.match(preview.summary, /reduced automatically/);
  const next = step(queue(state, { kind: 'set_cloud_capacity', cu: 50 * U })), after = fleetOf(next);
  assert.equal(after.cloudCU, 50 * U);
  assert.ok(allocationTotal(after.allocation) <= total(next));
  assert.equal(after.allocation.serving, before.allocation.serving, 'serving is untouched while development and research can absorb the cut');
  assert.deepEqual(after.allocation, preview.allocation, 'the preview shows the allocation the week produces');
  assert.deepEqual({ serving: before.allocation.serving - after.allocation.serving, development: before.allocation.development - after.allocation.development,
    research: before.allocation.research - after.allocation.research }, preview.allocationReduced);
  const line = next.journal.find(entry => entry.week === next.week && /Cloud reservation changed/.test(entry.message));
  assert.ok(line && /development .* → .* CU \(−.*\), research .* → .* CU \(−.*\)/.test(line.message), 'the journal line names each cut');
  assert.ok(!next.journal.some(entry => /Reduce compute allocations|Reduce allocations by/.test(entry.message)));
});

test('proportional cuts use whole steps and give the remainder to the largest share', () => {
  const allocation: Allocation = { serving: 98 * U, development: 8 * U, research: 12 * U };
  // Excess 4: shares 1.6 and 2.4; whole steps 1 and 2; the leftover step goes to development (0.6 > 0.4).
  const fit = fitAllocationToCapacity(allocation, 114 * U);
  assert.deepEqual(fit.reduced, { serving: 0, development: 2 * U, research: 2 * U });
  assert.equal(allocationTotal(fit.allocation), 114 * U);
  // Equal fractional shares go in the content's order.
  const tie = fitAllocationToCapacity({ serving: 0, development: 3 * U, research: 3 * U }, 5 * U);
  const [first, second] = CAPACITY_FIT_RULES.reductionGroups[0];
  assert.equal(tie.reduced[first], U); assert.equal(tie.reduced[second], 0);
  // An excess smaller than one step still fits exactly.
  const fine = fitAllocationToCapacity({ serving: U, development: 2 * U, research: U }, 4 * U - 7);
  assert.equal(allocationTotal(fine.allocation), 4 * U - 7);
  assert.equal(fine.reducedCU, 7);
  // Every result is integer and never negative.
  for (const capacity of [0, 1, U - 1, 3 * U + 5, 17 * U]) {
    const result = fitAllocationToCapacity({ serving: 5 * U + 3, development: 7 * U + 11, research: 2 * U + 1 }, capacity);
    for (const value of Object.values(result.allocation)) assert.ok(Number.isSafeInteger(value) && value >= 0);
    assert.equal(allocationTotal(result.allocation), Math.min(capacity, 14 * U + 15));
  }
  const unchanged = fitAllocationToCapacity(allocation, 500 * U);
  assert.deepEqual(unchanged.allocation, allocation); assert.equal(unchanged.reducedCU, 0);
});

test('serving is cut last and only as far as needed', () => {
  const fit = fitAllocationToCapacity({ serving: 10 * U, development: 4 * U, research: 2 * U }, 12 * U);
  assert.equal(fit.allocation.serving, 10 * U, 'development and research cover the cut');
  assert.equal(fit.reduced.development + fit.reduced.research, 4 * U);
  const deep = fitAllocationToCapacity({ serving: 10 * U, development: 4 * U, research: 2 * U }, 7 * U);
  assert.deepEqual(deep.allocation, { serving: 7 * U, development: 0, research: 0 });
  assert.deepEqual(deep.reduced, { serving: 3 * U, development: 4 * U, research: 2 * U });
});

test('a capacity change and an allocation change queued for the same week apply together, allocation first', () => {
  let state = createInitialState();
  const start = fleetOf(state);
  // Release rent and choose the new split in the same sitting: both are accepted.
  state = queue(state, { kind: 'set_cloud_capacity', cu: 2 * U });
  const allocate: CommandPayload = { kind: 'allocate_compute', serving: U, development: U, research: 0 };
  const allocationPreview = previewCommand(state, allocate);
  assert.equal(allocationPreview.accepted, true, allocationPreview.reason?.message);
  state = queue(state, allocate);
  let next = step(state);
  assert.equal(fleetOf(next).cloudCU, 2 * U);
  assert.deepEqual(fleetOf(next).allocation, { serving: U, development: U, research: 0 }, 'nothing is cut: the queued split already fits');
  // Growing in the same sitting: an allocation larger than today's rental is admitted
  // because the queued increase applies in the same week.
  next = queue(next, { kind: 'set_cloud_capacity', cu: start.cloudCU + 4 * U });
  const grow: CommandPayload = { kind: 'allocate_compute', serving: 2 * U, development: 3 * U, research: U };
  assert.ok(allocationTotal({ serving: 2 * U, development: 3 * U, research: U }) > total(next));
  next = queue(next, grow);
  const grown = step(next);
  assert.deepEqual(fleetOf(grown).allocation, { serving: 2 * U, development: 3 * U, research: U });
  assert.deepEqual(validateState(grown, CONTENT), []);
});

test('previews read queued changes, and each preview equals the outcome', () => {
  let state = createInitialState();
  state = queue(state, { kind: 'allocate_compute', serving: U, development: 2 * U, research: U });
  const release: CommandPayload = { kind: 'set_cloud_capacity', cu: U };
  const preview = previewCommand(state, release);
  assert.equal(preview.accepted, true, preview.reason?.message);
  const projected = projectQueuedCompute(state, state.playerCompanyId, undefined, [{ id: 'x', companyId: state.playerCompanyId, issuedForWeek: state.week + 1, payload: release }]);
  assert.deepEqual(preview.allocation, projected.allocation, 'the preview starts from the queued split, not the current one');
  const next = step(queue(state, release));
  assert.deepEqual(fleetOf(next).allocation, preview.allocation);
  assert.equal(allocationTotal(fleetOf(next).allocation), total(next));
});

test('the batch capacity plan keeps serving and shrinks development and research to fit', () => {
  const state = createInitialState(), module = createComputeModule(CONTENT), fleet = fleetOf(state);
  const scheduler = { ...state, slices: { ...state.slices, products: { ...state.slices.products, batchSchedulers: { [state.playerCompanyId]: { status: 'active', availableWeek: 0 } } } } } as unknown as GameState;
  const command = { id: 'batch', companyId: state.playerCompanyId, issuedForWeek: state.week + 1, payload: { kind: 'set_batch_capacity' as const, cloudCU: U, servingCU: U } };
  assert.equal(module.validateCommand!(scheduler, command, CONTENT), undefined, 'development no longer blocks a smaller plan');
  const quote = module.quoteCommand!(scheduler, command, CONTENT);
  assert.match(quote.summary, /reduced automatically/);
  const tooMuch = { ...command, payload: { ...command.payload, servingCU: U + fleet.ownedCU + U } };
  assert.equal(module.validateCommand!(scheduler, tooMuch, CONTENT)?.code, 'CAPACITY_EXCEEDED');
});

test('during a cash crisis, releasing rent is never blocked by allocations', () => {
  let state = createInitialState();
  for (const role of ['research', 'ml', 'data', 'infrastructure', 'commercial', 'research', 'ml', 'data', 'infrastructure', 'commercial'] as const) state = queue(state, { kind: 'hire_staff', role });
  for (let week = 0; week < 30 && !inCashCrisis(state); week++) state = step(state);
  assert.ok(inCashCrisis(state), 'the lab must run out of cash');
  const fleet = fleetOf(state);
  assert.ok(allocationTotal(fleet.allocation) > fleet.ownedCU, 'the allocation needs rented capacity');
  const preview = previewCommand(state, { kind: 'set_cloud_capacity', cu: 0 });
  assert.equal(preview.accepted, true, preview.reason?.message);
  const next = step(queue(state, { kind: 'set_cloud_capacity', cu: 0 }));
  assert.equal(fleetOf(next).cloudCU, 0);
  assert.ok(allocationTotal(fleetOf(next).allocation) <= total(next));
});

test('a rival releasing rent gets the same automatic fit', () => {
  let state = createInitialState();
  const rival = Object.keys(state.slices.markets.rivals).find(id => state.slices.compute.fleets[id])!;
  const fleet = fleetOf(state, rival);
  assert.ok(fleet.cloudCU > 0);
  const target = Math.max(0, allocationTotal(fleet.allocation) - fleet.ownedCU - U);
  assert.ok(target < fleet.cloudCU);
  // A rival command goes through the same queue and boundary as the player's.
  state = structuredClone(state);
  state.queuedCommands.push({ id: 'rival-command-test', companyId: rival, issuedForWeek: state.week + 1, payload: { kind: 'set_cloud_capacity', cu: target } });
  const next = step(state);
  assert.equal(next.commandReceipts['rival-command-test']?.status, 'accepted', next.commandReceipts['rival-command-test']?.reason?.message);
  assert.equal(fleetOf(next, rival).cloudCU, target);
  assert.ok(allocationTotal(fleetOf(next, rival).allocation) <= total(next, rival));
});

test('old saves load unchanged and project their queue without new saved fields', () => {
  for (const name of ['act-iii-complete.json', 'wave24-browser.json']) {
    const state = fixture(name);
    assert.deepEqual(validateState(state, CONTENT), []);
    const projection = projectQueuedCompute(state, state.playerCompanyId);
    assert.ok(allocationTotal(projection.allocation) <= projection.cloudCU + projection.ownedCU);
  }
});

test('the planner opens with queued changes, shows them and replaces them atomically', () => {
  let state = createInitialState();
  state = queue(state, { kind: 'hire_staff', role: 'ml' });
  state = queue(state, { kind: 'set_cloud_capacity', cu: 6 * U });
  const draft = createStudioPlanDraft(state);
  assert.equal(draft.cloudCU, 6 * U, 'the draft starts from the queued rental');
  assert.equal(draft.hires.ml, 1, 'and from the queued hire');
  assert.equal(describeQueuedPlanChanges(state).length, 2);
  const unchanged = previewStudioPlan(state, draft);
  assert.equal(unchanged.valid, false, 'a draft equal to the queue has nothing to apply');
  assert.equal(unchanged.queued.length, 2);
  draft.allocation = { ...draft.allocation, research: U };
  const preview = previewStudioPlan(state, draft);
  assert.equal(preview.valid, true, preview.reason ?? '');
  const applied = submitStudioPlan(state, draft, canonicalStateHash(state));
  assert.equal(applied.accepted, true, applied.reason?.message);
  const queued = applied.state.queuedCommands.filter(command => command.companyId === state.playerCompanyId);
  assert.deepEqual(queued.map(command => command.payload.kind), ['apply_studio_plan'], 'the plan replaced the separate changes');
  const next = step(applied.state);
  assert.equal(fleetOf(next).cloudCU, 6 * U);
  assert.equal(fleetOf(next).allocation.research, U);
  assert.equal(Object.values(next.slices.company.staff).filter(member => member.companyId === next.playerCompanyId && member.role === 'ml').length,
    Object.values(state.slices.company.staff).filter(member => member.companyId === state.playerCompanyId && member.role === 'ml').length + 1);
});

test('the capacity selector returns the fitted allocation, cuts, costs and contract shortfall', () => {
  const state = fixture('act-iii-complete.json'), fleet = fleetOf(state);
  const view = selectCapacityPlan(state, { cloudCU: 50 * U });
  assert.equal(view.valid, true, view.reason ?? '');
  assert.deepEqual(view.commands, [{ kind: 'set_cloud_capacity', cu: 50 * U }], 'a rental change alone leaves the fit to the engine');
  assert.equal(allocationTotal(view.proposed.allocation), 50 * U + fleet.ownedCU);
  assert.ok(view.autoReducedCU > 0 && /reduced automatically/.test(view.autoReduction));
  assert.ok(view.weeklyRentAfterCents < view.weeklyRentBeforeCents);
  assert.equal(view.weeklyCostBeforeCents - view.weeklyCostAfterCents, view.weeklyRentBeforeCents - view.weeklyRentAfterCents);
  assert.equal(view.contractShortfallCU, Math.max(0, view.contractedServingCU - view.proposed.allocation.serving));
  // The outcome matches the selector.
  const next = step(queue(state, view.commands[0]));
  assert.deepEqual(fleetOf(next).allocation, view.proposed.allocation);
  // An allocation edit larger than the total is queued already fitted.
  const edit = selectCapacityPlan(state, { allocation: { ...fleet.allocation, research: fleet.allocation.research + 500 * U } });
  assert.equal(edit.valid, true, edit.reason ?? '');
  assert.deepEqual(edit.commands, [{ kind: 'allocate_compute', ...edit.proposed.allocation }]);
  assert.ok(edit.autoReduced.research > 0 && edit.autoReduced.serving === 0);
  // Invalid input is explained, and nothing changes.
  const hash = canonicalStateHash(state);
  assert.equal(selectCapacityPlan(state, { cloudCU: U / 2 }).valid, false);
  assert.equal(canonicalStateHash(state), hash);
  // Serving that falls below signed contracts is reported, not hidden.
  const starved = selectCapacityPlan(state, { cloudCU: 0, allocation: { serving: 0, development: 0, research: 0 } });
  assert.equal(starved.contractShortfallCU, starved.contractedServingCU);
});

test('lowering rent with everything allocated gives one valid plan that replaces the queue', () => {
  const save = fixture('act-iii-complete.json'), saved = fleetOf(save), all = saved.cloudCU + saved.ownedCU;
  const state = step(queue(save, { kind: 'allocate_compute', serving: all - 20 * U, development: 10 * U, research: 10 * U })), fleet = fleetOf(state);
  assert.equal(allocationTotal(fleet.allocation), fleet.cloudCU + fleet.ownedCU, 'everything is allocated');
  const view = selectCapacityPlan(state, { cloudCU: fleet.cloudCU - 10 * U });
  assert.equal(view.valid, true, view.reason ?? '');
  assert.equal(view.changed, true);
  assert.ok(view.plan, 'a lower rental alone is a plan the player can confirm');
  assert.equal(view.plan!.cloudCU, fleet.cloudCU - 10 * U);
  assert.equal(allocationTotal(view.proposed.allocation) <= view.proposed.totalCU, true, 'the preview is already fitted');
  const applied = submitStudioPlan(state, view.plan!, canonicalStateHash(state));
  assert.equal(applied.accepted, true, applied.reason?.message);
  const next = step(applied.state);
  assert.equal(fleetOf(next).cloudCU, fleet.cloudCU - 10 * U);
  assert.deepEqual(fleetOf(next).allocation, view.proposed.allocation, 'the outcome is the fitted preview');
  // Nothing changed: nothing to confirm, and no error either.
  const same = selectCapacityPlan(state, {});
  assert.equal(same.changed, false);
  assert.equal(same.plan, null);
  assert.equal(same.valid, true);
});

test('queued compute changes start the edit, are listed, and can be withdrawn or replaced', () => {
  let state = createInitialState();
  assert.equal(selectCapacityWithdrawal(state), null, 'nothing queued, nothing to withdraw');
  state = queue(state, { kind: 'set_cloud_capacity', cu: 6 * U });
  const view = selectCapacityPlan(state, {});
  assert.equal(view.queued.changed, true);
  assert.equal(view.proposed.cloudCU, 6 * U, 'the edit starts from the queued rental');
  assert.ok(view.queuedChanges.length > 0);
  const withdrawal = selectCapacityWithdrawal(state);
  assert.equal(withdrawal?.kind, 'withdraw');
  // Replacing: confirming a new rental leaves exactly one plan in the queue.
  const replaced = selectCapacityPlan(state, { cloudCU: 5 * U });
  const applied = submitStudioPlan(state, replaced.plan!, canonicalStateHash(state));
  assert.equal(applied.accepted, true, applied.reason?.message);
  const own = applied.state.queuedCommands.filter(command => command.companyId === state.playerCompanyId);
  assert.deepEqual(own.map(command => command.payload.kind), ['apply_studio_plan']);
  assert.equal(fleetOf(step(applied.state)).cloudCU, 5 * U);
  // Mixed with a queued hire, withdrawing compute re-plans and keeps the hire.
  let mixed = createInitialState();
  mixed = queue(mixed, { kind: 'hire_staff', role: 'ml' });
  mixed = queue(mixed, { kind: 'set_cloud_capacity', cu: 6 * U });
  const replan = selectCapacityWithdrawal(mixed);
  assert.equal(replan?.kind, 'replan');
  if (replan?.kind !== 'replan') return;
  assert.equal(replan.plan.cloudCU, fleetOf(mixed).cloudCU);
  assert.equal(replan.plan.hires.ml, 1);
  const kept = submitStudioPlan(mixed, replan.plan, canonicalStateHash(mixed));
  assert.equal(kept.accepted, true, kept.reason?.message);
  const after = step(kept.state);
  assert.equal(fleetOf(after).cloudCU, fleetOf(mixed).cloudCU, 'the rental change is gone');
  assert.equal(Object.values(after.slices.company.staff).filter(member => member.companyId === after.playerCompanyId && member.role === 'ml').length,
    Object.values(mixed.slices.company.staff).filter(member => member.companyId === mixed.playerCompanyId && member.role === 'ml').length + 1, 'the hire stays');
});

test('the capacity status names sources, idle compute, costs and the operations limit when it binds', () => {
  const fresh = selectCapacityStatus(createInitialState());
  assert.deepEqual(fresh.sources.map(source => source.id), ['cloud'], 'a new lab rents cloud only');
  assert.equal(fresh.operations, null);
  assert.equal(fresh.idleCU, Math.max(0, fresh.totalCU - allocationTotal(fresh.allocation)));
  assert.ok(['none', 'unallocated', 'serving'].includes(fresh.limit.kind));

  const late = fixture('act-iii-complete.json');
  const status = selectCapacityStatus(late);
  assert.ok(status.sources.some(source => source.id !== 'cloud'), 'the late save owns hardware');
  assert.ok(status.weeklyOwnedUpkeepCents > 0);
  const coverage = selectOperationsCoverage(late)!;
  assert.ok(coverage && coverage.requiredPoints > 0);
  // Remove the operations team: the founder alone cannot run the owned racks.
  const short = structuredClone(late);
  for (const [id, member] of Object.entries(short.slices.company.staff)) if (member.companyId === short.playerCompanyId && member.role === 'infrastructure') delete short.slices.company.staff[id];
  const uncovered = selectOperationsCoverage(short)!;
  assert.ok(uncovered.coveredCU < uncovered.ownedCU, 'without operations staff part of the owned hardware cannot run');
  assert.ok(uncovered.perHireCU > 0 && uncovered.perHireCU <= uncovered.ownedCU - uncovered.coveredCU);
  const limit = selectCapacityStatus(short).limit;
  assert.equal(limit.kind, 'operations');
  assert.match(limit.sentence, /^Operations staff cover [\d.,]+ of [\d.,]+ owned CU: one more operations hire covers [\d.,]+ CU more\./);
});

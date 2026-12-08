import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { SLOT_DEFINITIONS } from '../src/content/slots';
import { slotAssignmentId } from '../src/contracts/fleet';
import type { SlotReceipt } from '../src/contracts/fleet';
import type { WeeklyUsage } from '../src/contracts/wave1';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { createInitialState, previewCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { deserializeState } from '../src/core/snapshot';
import { getGovernanceSlot, hasEnhancedMonitoring, isGovernanceFrontierModel } from '../src/modules/governance-profile';
import { slotExecutedOutput, slotFootprint } from '../src/modules/slot-math';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

test('governance role output retains the authored fraction until paid CU work is converted', () => {
  const state = createInitialState(), model = state.slices.models.versions[CONTENT.seedModel.id];
  const defender = slotFootprint(SLOT_DEFINITIONS['world.defender'], model, 17_763, 8000, 1, 8 * U, 5000);
  assert.equal(defender.needCUw, 8 * U);
  assert.equal(slotExecutedOutput(14, 8 * U, defender), 14);
  assert.equal(slotExecutedOutput(14, 4 * U, defender), 7);
  const weak = slotFootprint(SLOT_DEFINITIONS['world.defender'], model, 2500, 8000, 1, 8 * U, 5000);
  assert.equal(slotExecutedOutput(2, 8 * U, weak), 2);
  const analyst = slotFootprint(SLOT_DEFINITIONS['market.intelligence-analyst'], model, 15_558, 8000, 1, U / 2, 5000);
  assert.equal(slotExecutedOutput(6, U / 2, analyst), 6);
});

test('enhanced monitoring weights every actual same-week exchange, including uncovered products', () => {
  const state = createInitialState(), owner = state.playerCompanyId, id = slotAssignmentId(owner, 'service-monitor');
  state.week = 5;
  for (const [productId, exchanges] of [['covered', 3], ['partial', 1], ['previous', 999]] as const) {
    state.slices.products.offers[productId] = { id: productId, companyId: owner } as typeof state.slices.products.offers[string];
    state.slices.products.lastUsage[productId] = { productId, exchanges, week: productId === 'previous' ? 4 : 5 } as WeeklyUsage;
  }
  const receipt = { assignmentId: id, week: 5, executedCUw: U, fault: false, effects: [
    { kind: 'monitor-coverage', productId: 'covered', coverageBps: 10_000, reductionBps: 1000 },
    { kind: 'monitor-coverage', productId: 'partial', coverageBps: 2000, reductionBps: 1000 },
  ] } as SlotReceipt;
  state.slices.fleet.receipts[id] = receipt;
  assert.equal(hasEnhancedMonitoring(state, owner), true);
  assert.equal(hasEnhancedMonitoring(state, owner, 4), false);
  state.week++;
  assert.equal(hasEnhancedMonitoring(state, owner), true, 'The last settled week remains observable during commit.');
  receipt.effects.pop();
  assert.equal(hasEnhancedMonitoring(state, owner), false);
  state.week++;
  assert.equal(hasEnhancedMonitoring(state, owner), false);
});

test('an earned Act III campaign must fund and audit the exact Defender model before it supplies mitigation', () => {
  const fixtures = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const loaded = deserializeState(readFileSync(join(fixtures, 'act-iii-complete.json'), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  const lab = new NaturalBusinessCampaign(loaded.state, 'governance-defender'), owner = lab.state.playerCompanyId;
  const modelId = 'model-expansion11-budget-command-271';
  const baseline = Object.values(lab.state.slices.models.reports).find(report => report.companyId === owner && report.modelId === modelId
    && report.suiteId === 'expanded-capabilities-1');
  assert.ok(baseline);
  assert.equal(isGovernanceFrontierModel(lab.state, modelId), false, 'A paid Frontier evaluation on a Compact model does not grant frontier-class eligibility.');
  assert.equal(isGovernanceFrontierModel(lab.state, CONTENT.seedModel.id), false);
  const assignment = { kind: 'assign_model_slot', slotId: 'world.defender', modelId, reportId: baseline.id, scaleCU: 2 * U, oversightBps: 10_000 } as const;
  assert.match(previewCommand(lab.state, assignment).reason?.message ?? '', /Complete Act III to unlock governance slots/);
  lab.step();
  const discover = (id: string) => {
    if (lab.research.includes(id)) return;
    const definition = CONTENT.research.find(row => row.id === id);
    assert.ok(definition);
    definition.requires.forEach(discover);
    lab.discover(id);
  };
  discover('G3');
  assert.match(previewCommand(lab.state, assignment).reason?.message ?? '', /Character audit/);
  lab.evaluate(modelId, 'character-audit-1');
  lab.queue({ kind: 'allocate_compute', ...lab.fleet.allocation, serving: 120 * U });
  lab.queue(assignment);
  lab.until(state => !!getGovernanceSlot(state, owner, 'world.defender'), 6, 'funded audited Defender');
  const funded = getGovernanceSlot(lab.state, owner, 'world.defender');
  assert.ok(funded?.profile);
  assert.equal(funded.receipt.requestedCUw, 2 * U);
  assert.ok(funded.receipt.outputUnits > 0);
  assert.equal(funded.receipt.outputUnits, mulDiv(funded.receipt.executedCUw, funded.receipt.outputBps, U * 10_000));
  // The slot's compute terms are an admission rule: a smaller limit is refused when it is chosen.
  assert.ok(U / 2 < SLOT_DEFINITIONS['world.defender'].scale.minCU);
  const smaller = previewCommand(lab.state, { kind: 'configure_model_slot', slotId: 'world.defender', scaleCU: U / 2, oversightBps: 10_000 });
  assert.equal(smaller.accepted, false);
  assert.match(smaller.reason?.message ?? '', /supported compute limit/);
  // A saved assignment keeps the terms it was admitted with (validator rule: no comparison with
  // today's slot table), but compute that no slot could ever hold is still a structural error.
  const older = structuredClone(lab.state);
  older.slices.fleet.assignments[funded.assignment.id].scaleCU = U / 2;
  assert.deepEqual(validateState(older), [], 'A limit admitted under older slot terms still loads.');
  const forged = structuredClone(lab.state);
  forged.slices.fleet.assignments[funded.assignment.id].scaleCU = 3 * U / 8;
  assert.match(validateState(forged)[0]?.message ?? '', /compute, oversight or log carry is invalid/);
});

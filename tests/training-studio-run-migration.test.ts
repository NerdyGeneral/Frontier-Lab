import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, validateState } from '../src/core/engine';
import { ALPHA_5_BACKFILLS } from '../src/core/migrations-alpha5';
import { backfillStudioStage2 } from '../src/core/migrations-alpha5-studio';
import { deserializeState } from '../src/core/snapshot';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast } from '../src/modules/model-design';
import { customDesignIdentity } from '../src/modules/model-design-training';
import { expectedTrainingOutcome } from '../src/modules/lab-planner';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { getCustomizationReadyFixture } from './fixtures/model-customization';

const fixtures = join(__dirname, 'fixtures');
const load = (name: string): GameState => { const loaded = deserializeState(readFileSync(join(fixtures, name), 'utf8')); assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); return loaded.state; };
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
const RUN_FIELDS = ['profile', 'workspace', 'priority', 'branch'];

/** Remove what the Run layer adds, as an alpha.4 build (with stage 1 of the studio) wrote the save. */
function asAlpha4(state: GameState): { old: GameState; specs: number; receipts: number } {
  const old = structuredClone(state); let specs = 0, receipts = 0;
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const bag = node as Record<string, unknown>;
    for (const child of Object.values(bag)) visit(child);
    if (Object.hasOwn(bag, 'computeBudgetCUw') && Object.hasOwn(bag, 'dataMix') && bag.run && typeof bag.run === 'object') {
      for (const key of RUN_FIELDS) delete (bag.run as Record<string, unknown>)[key]; specs++;
    }
    if (Object.hasOwn(bag, 'spec') && Object.hasOwn(bag, 'advancedCeilings') && bag.studio && typeof bag.studio === 'object') {
      const studio = bag.studio as Record<string, unknown>; delete studio.run; delete studio.parentLossBps;
      for (const stage of studio.stages as Record<string, unknown>[]) delete stage.behaviorBps;
      receipts++;
    }
  };
  visit(old.slices); visit(old.queuedCommands); visit(old.commandReceipts); visit(old.scheduled);
  old.contentVersion = '1.0.0-alpha.4'; old.buildVersion = '1.0.0-alpha.4';
  return { old, specs, receipts };
}
const customRuns = (state: GameState) => Object.values(state.slices.models.trainingRuns).filter(run => run.plan?.modelDesign);

test('the Run layer backfill is registered for alpha.5 and is safe on any state', () => {
  assert.ok(ALPHA_5_BACKFILLS.includes(backfillStudioStage2));
  const state = load('wave0-snapshot.json'), before = canonicalStateHash(state);
  backfillStudioStage2(state); assert.equal(canonicalStateHash(state), before, 'a save with every field already present is unchanged');
  const current = load('systems-036-active-published.json'), hash = canonicalStateHash(current);
  backfillStudioStage2(current); assert.equal(canonicalStateHash(current), hash);
});

test('an alpha.4 save loads, gains the neutral Run layer fields, validates and keeps every model, plan and forecast', () => {
  for (const name of ['connected-037-paid-published.json', 'customization-034-active-published.json', 'systems-036-active-published.json']) {
    const current = load(name), { old, specs, receipts } = asAlpha4(current);
    assert.ok(specs > 0 && receipts > 0, name + ' holds saved custom designs');
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    assert.equal(loaded.migratedFrom, '1.0.0-alpha.4');
    assert.deepEqual(loaded.state.slices, current.slices, name + ': the backfill restores exactly what this build writes');
    assert.deepEqual(validateState(loaded.state), [], name);
    const state = loaded.state;
    for (const run of customRuns(state)) {
      const plan = run.plan!, receipt = plan.modelDesign!, spec = receipt.spec;
      assert.deepEqual(spec.run, { version: 1, checkpoints: spec.run.checkpoints, profile: 'balanced', workspace: 'standard', priority: 'normal', branch: false, overTraining: false });
      assert.deepEqual(receipt.studio.run, { profileWorkBps: 10000, targetBonusBps: 0, workspaceWorkBps: 10000, workspaceMemoryBps: 10000, requestPriority: 40, branch: null });
      assert.equal(receipt.studio.parentLossBps, 2500);
      assert.ok(receipt.studio.stages.every(stage => stage.behaviorBps.falseRefusalBps === 10000 && stage.behaviorBps.unsafeComplianceBps === 10000));
      assert.deepEqual([plan.profile, plan.profileApplied, plan.varianceBps], ['balanced', false, 0]);
      const base = state.slices.models.versions[run.baseModelId];
      assert.equal(plan.identity, customDesignIdentity(state, run.companyId, base, spec, plan.foundationRights === 'independent', receipt.researchLevel, receipt.researchFocus, plan.corpus.fingerprint, plan.advanced!.corpus.fingerprint));
      const forecast = getModelDesignForecast(state, run.companyId, run.baseModelId, plan.corpus.packetIds, spec, run.startedWeek);
      assert.deepEqual([forecast.targets, forecast.ceilings, forecast.advancedTargets, forecast.advancedCeilings], [plan.targets, plan.ceilings, plan.advanced!.targets, receipt.advancedCeilings], name);
      assert.deepEqual([forecast.feeCents, forecast.servingWorkBps, forecast.requiredEvidence, forecast.residentMU, forecast.reliabilityTargetBps, forecast.frontierRating, forecast.workCUw, forecast.requiredMemory],
        [plan.feeCents, receipt.servingWorkBps, receipt.requiredEvidence, plan.residentMU, plan.reliabilityTargetBps, receipt.frontierRating, run.requiredWork, run.requiredMemory], name);
      assert.deepEqual(forecast.studio, receipt.studio, name + ': the studio record');
      const model = state.slices.models.versions[run.outputModelId];
      if (run.status === 'complete' && model) {
        const outcome = expectedTrainingOutcome(run, run.requiredWork, CONTENT);
        assert.deepEqual(model.capabilityBps, outcome.capabilityBps, name + ' ' + model.id); assert.equal(model.reliabilityBps, outcome.reliabilityBps);
        assert.deepEqual(model.behavior, outcome.behavior); assert.deepEqual(model.policy, outcome.policy);
      }
    }
  }
});

test('an alpha.4 run in progress finishes on the plan it was admitted with', () => {
  for (const name of ['customization-034-active-published.json', 'systems-036-active-published.json']) {
    const { old } = asAlpha4(load(name)), loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    let state = loaded.state;
    const running = customRuns(state).filter(run => run.status === 'running');
    assert.ok(running.length, name + ' has a custom run in progress');
    const admitted = new Map(running.map(run => [run.id, structuredClone(run.plan)]));
    const expected = new Map(running.map(run => [run.id, expectedTrainingOutcome(run, run.requiredWork, CONTENT)]));
    for (let week = 0; week < 60 && running.some(run => state.slices.models.trainingRuns[run.id].status === 'running'); week++) {
      const result = advanceWeek(state); assert.ok(result.accepted, result.reason?.message); state = result.state;
    }
    for (const run of running) {
      const finished = state.slices.models.trainingRuns[run.id];
      assert.equal(finished.status, 'complete', name);
      assert.deepEqual(finished.plan, admitted.get(run.id), 'the frozen plan is unchanged');
      const model = state.slices.models.versions[finished.outputModelId];
      assert.deepEqual(model.capabilityBps, expected.get(run.id)!.capabilityBps); assert.equal(model.reliabilityBps, expected.get(run.id)!.reliabilityBps);
    }
    assert.deepEqual(validateState(state), [], name);
  }
});

test('a design and queued command this build makes at neutral run values equal what the backfill gives an alpha.4 save', () => {
  const fixture = getCustomizationReadyFixture(['T1']), run = new NaturalBusinessCampaign(fixture.state, 'studio-run-backfill');
  const spec = { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Neutral run layer', mode: 'foundation' as const, computeBudgetCUw: 24 * U,
    curriculum: { version: 1 as const, schedule: 'even' as const, stages: [{ kind: 'broad' as const, shareBps: 7000, focus: null, strengthBps: 0, teacherModelId: null }, { kind: 'specialise' as const, shareBps: 3000, focus: 'conversation' as const, strengthBps: 0, teacherModelId: null }] } };
  const payload = { baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: { ...spec, curriculum: structuredClone(DEFAULT_MODEL_DESIGN.curriculum) } };
  run.train(payload);
  run.queue({ kind: 'start_training', ...payload, modelDesign: { ...payload.modelDesign, name: 'Queued neutral run', computeBudgetCUw: 25 * U } });
  const { old, specs, receipts } = asAlpha4(run.state);
  assert.ok(specs >= 3 && receipts >= 2, 'models, the run and the queued command hold designs');
  const loaded = deserializeState(envelope(old));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  assert.deepEqual(loaded.state.slices, run.state.slices); assert.deepEqual(loaded.state.queuedCommands, run.state.queuedCommands);
  assert.deepEqual(validateState(loaded.state), []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type GameState, type TrainingRun } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, validateState } from '../src/core/engine';
import { ALPHA_4_BACKFILLS } from '../src/core/migrations-alpha4';
import { backfillStudioStage1 } from '../src/core/migrations-alpha4-studio';
import { deserializeState } from '../src/core/snapshot';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast, getModelDesignForBase } from '../src/modules/model-design';
import { customDesignIdentity } from '../src/modules/model-design-training';
import { expectedTrainingOutcome, getTrainingPreview } from '../src/modules/lab-planner';
import { withLegacyStudioFields } from '../src/modules/studio-architecture';
import { DEFAULT_MODEL_CUSTOMIZATION } from '../src/content/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { getCustomizationReadyFixture } from './fixtures/model-customization';

const fixtures = join(__dirname, 'fixtures');
const load = (name: string): GameState => { const loaded = deserializeState(readFileSync(join(fixtures, name), 'utf8')); assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); return loaded.state; };
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
const STUDIO_SPEC_FIELDS = ['architecture', 'curriculum', 'character', 'run'];

/** Undo what the training studio adds, as an alpha.3 build wrote the save (alpha.3 has the shape of alpha.2). */
function asAlpha3(state: GameState): { old: GameState; specs: number; receipts: number } {
  const old = structuredClone(state); let specs = 0, receipts = 0;
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const bag = node as Record<string, unknown>;
    for (const child of Object.values(bag)) visit(child);
    if (Object.hasOwn(bag, 'computeBudgetCUw') && Object.hasOwn(bag, 'dataMix') && Object.hasOwn(bag, 'architecture')) { for (const key of STUDIO_SPEC_FIELDS) delete bag[key]; specs++; }
    if (Object.hasOwn(bag, 'spec') && Object.hasOwn(bag, 'advancedCeilings') && Object.hasOwn(bag, 'studio')) { delete bag.studio; receipts++; }
  };
  visit(old.slices); visit(old.queuedCommands);
  old.contentVersion = '1.0.0-alpha.3'; old.buildVersion = '1.0.0-alpha.3';
  return { old, specs, receipts };
}
const customRuns = (state: GameState) => Object.values(state.slices.models.trainingRuns).filter(run => run.plan?.modelDesign);

test('the studio backfill is one entry, last in the alpha.4 list, and is safe on any state', () => {
  assert.ok(ALPHA_4_BACKFILLS.includes(backfillStudioStage1));
  const state = load('wave0-snapshot.json'), before = canonicalStateHash(state);
  backfillStudioStage1(state); assert.equal(canonicalStateHash(state), before, 'a save with every field already present is unchanged');
});

test('an alpha.3 save loads, gains the neutral studio fields, validates and keeps every model, plan and forecast', () => {
  for (const name of ['connected-037-paid-published.json', 'customization-034-active-published.json', 'systems-036-active-published.json']) {
    const current = load(name), { old, specs, receipts } = asAlpha3(current);
    assert.ok(specs > 0 && receipts > 0, name + ' holds saved custom designs');
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    assert.equal(loaded.migratedFrom, '1.0.0-alpha.3');
    assert.deepEqual(loaded.state.slices, current.slices, name + ': the backfill restores exactly what this build writes');
    assert.deepEqual(validateState(loaded.state), [], name);
    const state = loaded.state;
    for (const run of customRuns(state)) {
      const plan = run.plan!, receipt = plan.modelDesign!, spec = receipt.spec;
      // The neutral values: one broad stage over the whole run, the tier's own window and caution.
      assert.deepEqual(spec.curriculum, { version: 1, schedule: 'even', stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0, teacherModelId: null }] });
      assert.deepEqual([spec.architecture.layers, spec.architecture.heads, spec.run.checkpoints], [24, 16, 'midpoint']);
      assert.deepEqual(receipt.studio.stages.map(item => [item.startWork, item.endWork]), [[0, run.requiredWork]]);
      assert.equal(receipt.studio.effectiveBudgetCUw, spec.computeBudgetCUw);
      // The identity the run was admitted under is the one its saved design gives today.
      const base = state.slices.models.versions[run.baseModelId];
      assert.equal(plan.identity, customDesignIdentity(state, run.companyId, base, spec, plan.foundationRights === 'independent', receipt.researchLevel, receipt.researchFocus, plan.corpus.fingerprint, plan.advanced!.corpus.fingerprint));
      // The forecast for the unchanged design, at its admission week, is the plan the save holds.
      const forecast = getModelDesignForecast(state, run.companyId, run.baseModelId, plan.corpus.packetIds, spec, run.startedWeek);
      assert.deepEqual([forecast.targets, forecast.ceilings, forecast.advancedTargets, forecast.advancedCeilings], [plan.targets, plan.ceilings, plan.advanced!.targets, receipt.advancedCeilings], name);
      assert.deepEqual([forecast.feeCents, forecast.servingWorkBps, forecast.requiredEvidence, forecast.residentMU, forecast.reliabilityTargetBps, forecast.frontierRating, forecast.workCUw],
        [plan.feeCents, receipt.servingWorkBps, receipt.requiredEvidence, plan.residentMU, plan.reliabilityTargetBps, receipt.frontierRating, run.requiredWork], name);
      // The forecast's customization record is the saved one before the run adds its behavior targets.
      const savedCustomization = receipt.customization ? structuredClone(receipt.customization) : undefined;
      if (savedCustomization) delete savedCustomization.behaviorTraining;
      assert.deepEqual(forecast.customization, savedCustomization, name + ': the customization receipt');
      assert.deepEqual(forecast.studio.effects, receipt.studio.effects);
      // A finished run's model carries exactly the scores the run's outcome gives today.
      const model = state.slices.models.versions[run.outputModelId];
      if (run.status === 'complete' && model) {
        const outcome = expectedTrainingOutcome(run, run.requiredWork, CONTENT);
        assert.deepEqual(model.capabilityBps, outcome.capabilityBps, name + ' ' + model.id); assert.equal(model.reliabilityBps, outcome.reliabilityBps);
        assert.deepEqual(model.behavior, outcome.behavior);
      }
    }
  }
});

test('a design this build trains at neutral studio values is exactly what the backfill gives an older save', () => {
  const fixture = getCustomizationReadyFixture(['M4', 'M13']), run = new NaturalBusinessCampaign(fixture.state, 'studio-backfill');
  const customization = { ...DEFAULT_MODEL_CUSTOMIZATION, contextWindow: 'extended' as const, behavior: 'expressive' as const };
  const spec = withLegacyStudioFields({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Neutral studio design', mode: 'foundation' as const, computeBudgetCUw: 24 * U, customization,
    character: { version: 1, cautionBps: 0, charter: null } });
  run.train({ baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: spec });
  const pending = getModelDesignForBase(run.models().find(model => model.modelDesign?.spec.name === 'Neutral studio design')!);
  run.queue({ kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: { ...spec, name: 'Queued neutral design', computeBudgetCUw: 25 * U } });
  assert.equal(pending.architecture.contextK, 128); assert.equal(pending.character.cautionBps, -10000);
  const { old, specs, receipts } = asAlpha3(run.state);
  assert.ok(specs >= 3 && receipts >= 2, 'models, the run and the queued command hold designs');
  const loaded = deserializeState(envelope(old));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  assert.deepEqual(loaded.state.slices, run.state.slices); assert.deepEqual(loaded.state.queuedCommands, run.state.queuedCommands);
  assert.deepEqual(validateState(loaded.state), []);
});

test('a run in progress in an older save finishes on the plan it was admitted with', () => {
  for (const name of ['customization-034-active-published.json', 'polish-035-active-published.json', 'systems-036-active-published.json']) {
    let state = load(name);
    const running = customRuns(state).filter(run => run.status === 'running');
    assert.ok(running.length, name + ' has a custom run in progress');
    const admitted = new Map(running.map(run => [run.id, structuredClone(run)] as [string, TrainingRun]));
    const expected = new Map(running.map(run => [run.id, expectedTrainingOutcome(run, run.requiredWork, CONTENT)]));
    for (let week = 0; week < 60 && running.some(run => state.slices.models.trainingRuns[run.id].status === 'running'); week++) {
      const result = advanceWeek(state); assert.ok(result.accepted, result.reason?.message); state = result.state;
    }
    for (const run of running) {
      const finished = state.slices.models.trainingRuns[run.id];
      assert.equal(finished.status, 'complete', name);
      assert.deepEqual(finished.plan, admitted.get(run.id)!.plan, 'the frozen plan is unchanged');
      const model = state.slices.models.versions[finished.outputModelId];
      assert.deepEqual(model.capabilityBps, expected.get(run.id)!.capabilityBps); assert.equal(model.reliabilityBps, expected.get(run.id)!.reliabilityBps);
      assert.deepEqual(model.behavior, expected.get(run.id)!.behavior);
    }
    assert.deepEqual(validateState(state), [], name);
  }
});

test('the designer opens an older lab with a neutral draft whose forecast is valid', () => {
  const state = load('wave16-snapshot.json'), owner = state.playerCompanyId;
  const model = Object.values(state.slices.models.versions).filter(item => item.companyId === owner && !item.runtimeVariant).sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.id.localeCompare(b.id))[0];
  const draft = getModelDesignForBase(model);
  assert.deepEqual(draft.curriculum.stages, [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0, teacherModelId: null }]);
  const packets = Object.values(state.slices.data.packets).filter(packet => (packet.companyId ?? owner) === owner && packet.prepared).map(packet => packet.id);
  const preview = getTrainingPreview(state, owner, { baseModelId: model.id, packetId: packets[0], packetIds: packets.slice(0, 3), modelDesign: draft, recipeId: 'custom-model-adaptation' }, CONTENT);
  assert.ok(preview.capabilityRange.minimum.conversation > 0);
});

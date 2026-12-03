import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CONTENT } from '../src/content/catalog';
import type { GameState, ModelVersion, TrainingRun } from '../src/contracts/types';
import { assertDevelopmentPlansState } from '../src/core/development-plan-validation';
import { advanceWeek, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { getAISystemMetrics } from '../src/modules/ai-systems';
import { developmentObjectiveProofId } from '../src/modules/development-projects';
import { getTrainingPreview, type TrainingPreview } from '../src/modules/lab-planner';
import { getStageForecast, getTrainingCurve, getTrainingRunProgress, type StageForecastRow, type TrainingCurve, type TrainingRunProgress } from '../src/modules/training-insights';
import { workloadModelFingerprint } from '../src/modules/workload-evaluation';

const fixtures = join(__dirname, 'fixtures');

function recordedModel(model: ModelVersion) {
  return {
    capabilityBps: model.capabilityBps, advancedCapabilities: model.advancedCapabilities ?? null,
    reliabilityBps: model.reliabilityBps, behavior: model.behavior ?? null, policy: model.policy ?? null, residentMU: model.residentMU,
  };
}

function modelNumbers(model: ModelVersion) {
  return { ...recordedModel(model), metrics: getAISystemMetrics(model) };
}

function completedRun(state: GameState, id: string) {
  const run = state.slices.models.trainingRuns[id];
  assert.equal(run.status, 'complete');
  return {
    completedWeek: run.completedWeek, identity: run.plan!.identity,
    model: modelNumbers(state.slices.models.versions[run.outputModelId]),
    checkpoints: run.checkpointModelIds!.map(checkpoint => modelNumbers(state.slices.models.versions[checkpoint])),
  };
}

type Baseline = {
  modelId: string; activeId: string; queuedId: string; reportId: string;
  developmentPlanId: string; developmentProof: string; workloadFingerprint: string;
  model: ReturnType<typeof modelNumbers>;
  activeCurve: TrainingCurve;
  activeNow: TrainingRunProgress['now'];
  activeFinal: TrainingRunProgress['final'];
  activeStageResults: Pick<StageForecastRow, 'startWork' | 'endWork' | 'feeCents' | 'after'>[];
  queuedPreview: Pick<TrainingPreview, 'workCUw' | 'memoryMU' | 'preparationStaff' | 'feeCents' | 'checkpointOverheadWork'
    | 'capabilityRange' | 'reliabilityRange' | 'advancedCapabilityRange' | 'behavior'>;
  queuedCurve: TrainingCurve;
  activeResult: ReturnType<typeof completedRun> & { completedWeek: number };
  queuedResult: ReturnType<typeof completedRun> & { completedWeek: number };
};

test('an actual alpha.6 lab keeps its models, reports, forecasts and in-flight results after upgrading', () => {
  // Captured by alpha.6 (4530b1a) by playing the backbone fixture forward with ordinary commands.
  // The old build both wrote the save and continued playing it to capture the expected results.
  const text = readFileSync(join(fixtures, 'training-studio-alpha6-save.json'), 'utf8');
  const expected = JSON.parse(readFileSync(join(fixtures, 'training-studio-alpha6-expected.json'), 'utf8')) as Baseline;
  const original = JSON.parse(gunzipSync(Buffer.from(JSON.parse(text).payload, 'base64')).toString('utf8')).state as GameState;
  const loaded = deserializeState(text);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.equal(loaded.migratedFrom, '1.0.0-alpha.6');
  let state = loaded.state;
  const expectedReports = structuredClone(original.slices.models.reports);
  for (const report of Object.values(expectedReports)) {
    // The older protocol used 125% of the model's recorded unsafe rate for adversarial cases.
    if (report.policy) {
      const unsafe = original.slices.models.versions[report.modelId]?.policy?.currentUnsafeComplianceBps ?? 1200;
      report.policy.adversarialUnsafeBps = Math.min(10000, mulDiv(unsafe, 12500, 10000));
    }
  }
  assert.deepEqual(state.slices.models.reports, expectedReports);
  assert.ok(state.slices.models.reports[expected.reportId]);
  for (const [id, model] of Object.entries(original.slices.models.versions)) {
    const upgraded = state.slices.models.versions[id];
    assert.deepEqual(recordedModel(upgraded), recordedModel(model), id);
    assert.equal(upgraded.identityFingerprint, model.identityFingerprint, id);
  }
  assert.deepEqual(modelNumbers(state.slices.models.versions[expected.modelId]), expected.model);
  assert.equal(workloadModelFingerprint(state.slices.models.versions[expected.modelId]), expected.workloadFingerprint);
  const project = state.slices.models.developmentPlans![expected.developmentPlanId];
  assert.equal(developmentObjectiveProofId(project), expected.developmentProof);
  assert.equal(state.slices.company.postedFacts[expected.developmentProof], true);
  const forged = structuredClone(state);
  forged.slices.models.developmentPlans![project.id].training.modelDesign!.curriculum.schedule = 'late';
  assert.throws(() => assertDevelopmentPlansState(forged), /the authorized objective or design changed/);

  const active: TrainingRun = state.slices.models.trainingRuns[expected.activeId];
  const originalActive: TrainingRun = original.slices.models.trainingRuns[expected.activeId];
  assert.equal(active.status, 'running');
  assert.ok(active.completedWork > 0 && active.completedWork < active.requiredWork);
  assert.equal(active.completedWork, originalActive.completedWork);
  assert.equal(active.plan!.identity, originalActive.plan!.identity);
  assert.equal(active.plan!.feeCents, originalActive.plan!.feeCents);
  const progress = getTrainingRunProgress(state, active.id, CONTENT);
  assert.ok(progress);
  assert.deepEqual(progress.now, expected.activeNow);
  assert.deepEqual(progress.final, expected.activeFinal);
  assert.deepEqual(progress.curve, expected.activeCurve);
  const activeOptions = { baseModelId: active.baseModelId, packetId: active.packetId,
    packetIds: active.plan!.corpus.packetIds, recipeId: active.recipeId, modelDesign: active.plan!.modelDesign!.spec };
  const stages = getStageForecast(state, active.companyId, activeOptions, CONTENT);
  assert.ok(stages);
  assert.deepEqual(stages.stages.map(({ startWork, endWork, feeCents, after }) => ({ startWork, endWork, feeCents, after })), expected.activeStageResults);

  const queued = state.queuedCommands.find(command => command.id === expected.queuedId);
  assert.ok(queued?.payload.kind === 'start_training' && queued.payload.modelDesign);
  assert.equal(queued.reservedCents, original.queuedCommands.find(command => command.id === queued.id)?.reservedCents);
  const { workCUw, memoryMU, preparationStaff, feeCents, checkpointOverheadWork, capabilityRange, reliabilityRange, advancedCapabilityRange, behavior } =
    getTrainingPreview(state, queued.companyId, queued.payload, CONTENT);
  assert.deepEqual({ workCUw, memoryMU, preparationStaff, feeCents, checkpointOverheadWork, capabilityRange, reliabilityRange, advancedCapabilityRange, behavior }, expected.queuedPreview);
  assert.deepEqual(getTrainingCurve(state, queued.companyId, queued.payload, CONTENT), expected.queuedCurve);

  const queuedRunId = 'training-' + queued.id;
  while (state.week < Math.max(expected.activeResult.completedWeek, expected.queuedResult.completedWeek)) {
    const tick = advanceWeek(state);
    assert.ok(tick.accepted, tick.reason?.message);
    state = tick.state;
  }
  assert.equal(state.commandReceipts[queued.id]?.status, 'accepted');
  assert.deepEqual(completedRun(state, active.id), expected.activeResult);
  assert.deepEqual(completedRun(state, queuedRunId), expected.queuedResult);
  assert.deepEqual(validateState(state), []);
  const reloaded = deserializeState(serializeState(state, CONTENT, { compress: true }));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  assert.deepEqual(completedRun(reloaded.state, active.id), expected.activeResult);
  assert.deepEqual(completedRun(reloaded.state, queuedRunId), expected.queuedResult);
});

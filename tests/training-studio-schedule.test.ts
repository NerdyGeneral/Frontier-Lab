import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { LEARNING_SCHEDULES } from '../src/content/training-studio-schedule';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { StudioLearningSchedule } from '../src/contracts/training-studio';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { createInitialState, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { finiteOutcome } from '../src/modules/lab-math';
import { continuedScore, expectedTrainingOutcome, getTrainingPreview } from '../src/modules/lab-planner';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast, modelDesignRejection } from '../src/modules/model-design';
import { buildCustomTrainingPlan } from '../src/modules/model-design-training';
import { getTrainingCurve } from '../src/modules/training-insights';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

function design(schedule: StudioLearningSchedule): ModelDesignSpec {
  const base = structuredClone(DEFAULT_MODEL_DESIGN);
  return { ...base, name: 'Schedule trial', mode: 'foundation', curriculum: { ...base.curriculum, schedule } };
}

test('early and late curves reach three quarters and one quarter of the work gain halfway', () => {
  const input = { anchorBps: 2000, targetBps: 6000, completedWork: U, requiredWork: 2 * U, relevantEvidence: U, requiredEvidence: U, qualityBps: 9000 };
  const even = finiteOutcome({ ...input, schedule: 'even' });
  const early = finiteOutcome({ ...input, schedule: 'early' });
  const late = finiteOutcome({ ...input, schedule: 'late' });
  const finished = finiteOutcome({ ...input, completedWork: input.requiredWork });
  const gain = finished - input.anchorBps;
  assert.equal(even - input.anchorBps, gain / 2);
  assert.equal(early - input.anchorBps, gain * 3 / 4);
  assert.equal(late - input.anchorBps, gain / 4);
  assert.equal(continuedScore(input.anchorBps, finished, U, 2 * U, undefined, 'early'), early);
  assert.equal(continuedScore(input.anchorBps, finished, U, 2 * U, undefined, 'late'), late);
  for (const schedule of ['early', 'late'] as const) {
    assert.equal(finiteOutcome({ ...input, schedule, completedWork: input.requiredWork }), finished);
    const evidenceLimited = { ...input, relevantEvidence: U / 10 };
    assert.equal(finiteOutcome({ ...evidenceLimited, schedule }), finiteOutcome(evidenceLimited), 'the curve cannot overcome missing evidence');
  }
});

test('research gates the schedules and early and late change final targets without changing their work', () => {
  const state = createInitialState();
  const labs = (schedule: StudioLearningSchedule) => getModelDesignForecast(state, state.playerCompanyId, CONTENT.seedModel.id, [], design(schedule));
  const even = labs('even');
  for (const schedule of ['early', 'late', 'efficient'] as const) {
    const rejection = modelDesignRejection(state, state.playerCompanyId, CONTENT.seedModel.id, design(schedule));
    assert.equal(rejection?.code, 'NOT_READY');
    assert.ok(rejection?.message.includes(LEARNING_SCHEDULES[schedule].researchId));
    assert.equal(labs(schedule).workCUw, even.workCUw);
    assert.equal(labs(schedule).feeCents, even.feeCents);
  }
  for (const schedule of ['early', 'late'] as const) {
    const result = labs(schedule);
    assert.equal(result.targets.conversation, Math.min(result.ceilings.conversation, even.targets.conversation + LEARNING_SCHEDULES[schedule].finalTargetDeltaBps));
    assert.deepEqual(result.advancedTargets, even.advancedTargets, 'a skill without a data weight does not gain from the schedule');
  }
  const efficient = labs('efficient');
  assert.equal(efficient.studio.effectiveBudgetCUw, mulDiv(even.studio.effectiveBudgetCUw, LEARNING_SCHEDULES.efficient.computeRatioBps, 10000));
  assert.ok(efficient.targets.conversation > even.targets.conversation);
});

test('the paid Efficient run saves the forecast schedule, compute fit and fixed outcome range', () => {
  const fixture = getCustomizationReadyFixture(['T14']);
  const state = fixture.state, owner = state.playerCompanyId;
  const spec = design('efficient');
  const options = { baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, recipeId: 'custom-model-foundation', modelDesign: spec };
  const preview = getTrainingPreview(state, owner, options);
  assert.equal(preview.reason, undefined, preview.reason?.message);
  assert.ok(preview.capabilityRange.minimum.conversation < preview.capabilityRange.maximum.conversation);
  const curve = getTrainingCurve(state, owner, options);
  const finalPoint = curve.points.at(-1)!;
  assert.equal(finalPoint.minimum.conversation, preview.capabilityRange.minimum.conversation);
  assert.equal(finalPoint.maximum.conversation, preview.capabilityRange.maximum.conversation);
  const planned = buildCustomTrainingPlan(state, owner, options, CONTENT);
  assert.equal(planned.plan.varianceBps, LEARNING_SCHEDULES.efficient.extraVarianceBps);
  assert.notEqual(planned.plan.identity, buildCustomTrainingPlan(state, owner, { ...options, modelDesign: design('even') }, CONTENT).plan.identity);
  assert.deepEqual(planned.plan.savedAdjustments, buildCustomTrainingPlan(state, owner, { ...options, modelDesign: { ...spec, name: 'Renamed trial' } }, CONTENT).plan.savedAdjustments);

  const campaign = new NaturalBusinessCampaign(state, 'learning-schedule');
  const modelId = campaign.train(options);
  const model = campaign.state.slices.models.versions[modelId];
  const run = campaign.state.slices.models.trainingRuns[model.trainingRunId!];
  const checkpoint = campaign.state.slices.models.versions[`checkpoint-${run.id}`];
  const mid = curve.points.find(point => point.checkpoint && point.atBps < 10000)!;
  assert.equal(run.plan!.modelDesign!.spec.curriculum.schedule, 'efficient');
  assert.equal(run.plan!.modelDesign!.studio.effectiveBudgetCUw, planned.plan.modelDesign!.studio.effectiveBudgetCUw);
  assert.deepEqual(run.plan!.savedAdjustments, planned.plan.savedAdjustments);
  assert.deepEqual(checkpoint.capabilityBps, expectedTrainingOutcome(run, mid.work).capabilityBps);
  assert.ok(checkpoint.capabilityBps.conversation >= mid.minimum.conversation! && checkpoint.capabilityBps.conversation <= mid.maximum.conversation!);
  assert.ok(model.capabilityBps.conversation >= finalPoint.minimum.conversation! && model.capabilityBps.conversation <= finalPoint.maximum.conversation!);
  assert.equal(campaign.state.slices.company.ledger.find(entry => entry.id === run.id + ':setup')?.amountCents, preview.feeCents);
  const restored = deserializeState(serializeState(campaign.state));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state.slices.models.trainingRuns[run.id], run);
  const forged = structuredClone(campaign.state);
  const forgedPlan = forged.slices.models.trainingRuns[run.id].plan!;
  forgedPlan.savedAdjustments.conversation = forgedPlan.varianceBps + 1;
  assert.ok(validateState(forged).some(error => error.message.includes('adjustment exceeds its frozen variance')));
});

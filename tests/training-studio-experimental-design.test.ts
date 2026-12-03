import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { OVER_TRAINING, RETRIEVAL_NATIVE } from '../src/content/training-studio-experimental-design';
import { STUDIO_EXPERIMENT_RULES } from '../src/content/training-studio-experiments';
import { STUDIO_TEMPLATES } from '../src/content/training-studio-templates';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import { createInitialState, validateState } from '../src/core/engine';
import { drawOnce } from '../src/core/random';
import { expectedTrainingOutcome } from '../src/modules/lab-planner';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast, modelDesignShapeRejection } from '../src/modules/model-design';
import { buildCustomTrainingPlan } from '../src/modules/model-design-training';
import { finiteOutcome } from '../src/modules/lab-math';
import { getStudioEffects, withBackbone } from '../src/modules/studio-architecture';
import { studioFoundationAnchor, studioRetrievalNativeTerms, studioTransferReceipt, type StudioPrototypeOutlook } from '../src/modules/studio-experimental-design';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const baseId = CONTENT.seedModel.id;
const foundation = (): ModelDesignSpec => ({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Experimental foundation', mode: 'foundation' });
const forecast = (state: GameState, spec: ModelDesignSpec, outlook?: StudioPrototypeOutlook) =>
  getModelDesignForecast(state, state.playerCompanyId, baseId, [], spec, state.week, CONTENT, outlook);

test('Neuro-symbolic and native retrieval use their authored multipliers and public uncertainty', () => {
  const state = createInitialState(), owner = state.playerCompanyId;
  for (const id of ['T5', 'T16'] as const) state.slices.research.experiments[owner + ':' + id] = {
    researchId: id, companyId: owner, status: 'prototype', outcome: 'strong', outcomeScaleBps: 13000, failureScaleBps: 5000,
    outcomeWeightsBps: { strong: 2500, asForecast: 5000 },
    drawnWeek: state.week - 1, failedWeek: null, provenWeek: null, failureSource: null,
    failureTerms: STUDIO_EXPERIMENT_RULES.failure, discount: null, trialIds: [],
  };
  const neuro = withBackbone(foundation(), 'neuro-symbolic');
  const strong = getStudioEffects(neuro, { T5: 13000 }), weak = getStudioEffects(neuro, { T5: 5000 });
  assert.deepEqual([strong.skillBps.reasoning, weak.skillBps.reasoning], [11040, 10400]);
  assert.deepEqual([forecast(state, neuro).studio.architecture.confidentErrorBps, forecast(state, neuro, 'actual').studio.architecture.confidentErrorBps], [7000, 6100]);
  assert.equal(forecast(state, neuro, { T5: 7000 }).studio.architecture.confidentErrorBps, 7900);
  const failed = state.slices.research.experiments[owner + ':T5'];
  failed.status = 'failed'; failed.failedWeek = state.week;
  assert.equal(forecast(state, neuro).studio.architecture.confidentErrorBps, 8500);
  const verified = STUDIO_TEMPLATES.find(item => item.id === 'verified')!;
  assert.equal(modelDesignShapeRejection({ ...verified.design, mode: 'foundation', name: verified.name }), undefined);
  assert.deepEqual([verified.design.computeBudgetCUw, verified.design.dataMix.reasoning, verified.design.run.overTraining], [800 * U, 35, false]);

  const design = foundation();
  const baseline = forecast(state, design);
  design.architecture.retrievalNative = true;
  const retrieval = forecast(state, design);
  assert.equal(retrieval.residentMU, baseline.residentMU * 0.6);
  assert.equal(retrieval.servingWorkBps, baseline.servingWorkBps * 0.75);
  assert.ok(retrieval.targets.coding < baseline.targets.coding);
  assert.deepEqual(retrieval.studio.retrievalNative, {
    documentCapacityBps: 10600, confidentErrorBps: 6000, storeMemoryMU: 2 * U, upkeepStaff: U / 4,
  });
  assert.equal(studioRetrievalNativeTerms(true, 13000)?.confidentErrorBps, 4800);
  assert.match(modelDesignShapeRejection({ ...design, architecture: { ...design.architecture, backbone: 'recurrent', attentionShareBps: 0 } })!.message, /Retrieval-native/);
  assert.equal(getStudioEffects(design).computeIntensityBps, RETRIEVAL_NATIVE.effects.computeIntensityBps);
});

test('cross-architecture transfer starts with half the source skill and charges conversion work and fee', () => {
  const state = createInitialState();
  const source = state.slices.models.versions[baseId];
  const rating = { ...source, capabilityBps: { ...source.capabilityBps, coding: 7300 } };
  const anchor = studioFoundationAnchor(studioTransferReceipt(rating), rating);
  assert.equal(anchor.coding, 3650);
  assert.equal(finiteOutcome({ anchorBps: anchor.coding, targetBps: 8000, completedWork: U, requiredWork: U,
    relevantEvidence: U, requiredEvidence: U, qualityBps: 9000 }), 7565);
  const design = withBackbone(foundation(), 'state-space'), baseline = forecast(state, design);
  design.architecture.transferFromModelId = baseId;
  const converted = forecast(state, design);
  assert.equal(converted.studio.transfer?.sourceFingerprint, source.identityFingerprint);
  assert.equal(converted.workCUw, baseline.workCUw * 115 / 100);
  assert.equal(converted.feeCents, Math.round(baseline.feeCents * 1.1));
  assert.deepEqual([converted.targets, converted.ceilings], [baseline.targets, baseline.ceilings]);
  assert.equal(forecast(state, withBackbone(design, 'transformer')).studio.transfer, null);
});

test('paid over-training resolves only at completion and affects only the top skill', () => {
  const fixture = getCustomizationReadyFixture(['T14']);
  const lab = new NaturalBusinessCampaign(fixture.state, 'extra-training');
  const spec = foundation();
  spec.dataMix = { ...spec.dataMix, conversation: 10, documents: 70 };
  spec.run.overTraining = true;
  const owner = lab.state.playerCompanyId;
  const options = { baseModelId: baseId, packetId: fixture.packetId, recipeId: 'custom-model-foundation', modelDesign: spec };
  const chooseBudget = () => {
    for (let budget = 24; budget <= 100; budget++) {
      spec.computeBudgetCUw = budget * U;
      const { plan } = buildCustomTrainingPlan(lab.state, owner, options, CONTENT);
      if (drawOnce(lab.state.seed, 'lab:overtrain:' + plan.identity) < OVER_TRAINING.jumpChanceBps / 10000) return;
    }
    assert.fail('The fixed game seed supplied no successful over-training tokens.');
  };
  chooseBudget();
  const neutral = buildCustomTrainingPlan(lab.state, owner, { ...options, modelDesign: { ...spec, run: { ...spec.run, overTraining: false } } }, CONTENT);
  const boosted = buildCustomTrainingPlan(lab.state, owner, options, CONTENT);
  assert.equal(boosted.requiredWork, neutral.requiredWork * 1.5);
  assert.deepEqual(boosted.plan.targets, neutral.plan.targets);
  assert.equal(boosted.plan.modelDesign!.studio.effectiveBudgetCUw, neutral.plan.modelDesign!.studio.effectiveBudgetCUw);

  const id = 'training-' + lab.queue({ kind: 'start_training', ...options });
  lab.until(state => !!state.slices.models.versions['checkpoint-' + id], 50, 'midpoint before extra training pays off');
  assert.equal(lab.state.slices.models.trainingRuns[id].status, 'running');
  assert.equal(lab.state.slices.models.trainingRuns[id].plan!.modelDesign!.studio.overTraining!.resultBps, null);
  lab.until(state => state.slices.models.trainingRuns[id]?.status === 'complete', 50, 'paid over-training completion');
  const run = lab.state.slices.models.trainingRuns[id], model = lab.state.slices.models.versions[run.outputModelId];
  const checkpoint = lab.state.slices.models.versions['checkpoint-' + id];
  assert.equal(checkpoint.modelDesign?.studio.overTraining?.resultBps, null);
  assert.equal(model.modelDesign!.studio.overTraining!.resultBps, 600);
  assert.equal(model.modelDesign!.ceilings.documents, Math.min(10000, run.plan!.ceilings.documents + 600));
  const withoutJump = structuredClone(run);
  withoutJump.plan!.modelDesign!.studio.overTraining!.resultBps = 0;
  const baselineResult = expectedTrainingOutcome(withoutJump, run.requiredWork).capabilityBps;
  assert.ok(model.capabilityBps.documents > baselineResult.documents);
  assert.deepEqual({ ...model.capabilityBps, documents: baselineResult.documents }, baselineResult);
  assert.deepEqual(validateState(lab.state), []);
});

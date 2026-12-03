import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { CHARTER_TEMPLATES } from '../src/content/training-studio-character';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { StudioStageSpec } from '../src/contracts/training-studio';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { createInitialState, previewCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { DEFAULT_MODEL_DESIGN, getModelDesignForBase, getModelDesignForecast, modelDesignShapeRejection } from '../src/modules/model-design';
import { buildCustomTrainingPlan } from '../src/modules/model-design-training';
import { BASE_BEHAVIOR, getTrainingPreview } from '../src/modules/lab-planner';
import { withCaution } from '../src/modules/studio-architecture';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const guardian = CHARTER_TEMPLATES.find(template => template.id === 'guardian')!.weights;
const stage = (kind: StudioStageSpec['kind'], shareBps: number): StudioStageSpec =>
  ({ kind, shareBps, focus: null, strengthBps: 0, teacherModelId: null });
const spec = { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Charter trial', mode: 'foundation' as const, computeBudgetCUw: 24 * U,
  character: { version: 2 as const, cautionBps: 0, charter: guardian },
  curriculum: { version: 1 as const, schedule: 'even' as const, stages: [stage('broad', 7000), stage('align', 3000)] },
  run: { ...DEFAULT_MODEL_DESIGN.run, checkpoints: 'stage-ends' as const },
};
const options = (packetId: string, modelDesign: ModelDesignSpec = spec) =>
  ({ kind: 'start_training' as const, recipeId: 'custom-model-foundation', baseModelId: CONTENT.seedModel.id, packetId, modelDesign });

test('charter controls keep six valid weights and require researched Align training', () => {
  const state = createInitialState();
  assert.ok(modelDesignShapeRejection({ ...spec, character: { ...spec.character, version: 1 } }));
  assert.ok(modelDesignShapeRejection({ ...spec, character: { ...spec.character, charter: { ...guardian, oversight: 58 } } }));
  assert.match(getModelDesignForecast(state, state.playerCompanyId, CONTENT.seedModel.id, [], spec).reason?.message ?? '', /G1/);
});

test('a paid charter takes hold during Align and an ordinary adaptation keeps its earned share', () => {
  const fixture = getCustomizationReadyFixture(['G1', 'T1']);
  const campaign = new NaturalBusinessCampaign(fixture.state, 'paid-charter');
  const command = options(fixture.packetId);
  const withoutAlign = options(fixture.packetId, { ...spec, curriculum: { ...spec.curriculum, stages: [stage('broad', 10000)] } });
  assert.match(previewCommand(campaign.state, withoutAlign).reason?.message ?? '', /Align/);
  const noCharter = { ...spec, character: { ...spec.character, charter: null } };
  const neutral = getTrainingPreview(campaign.state, campaign.state.playerCompanyId, options(fixture.packetId, noCharter));
  const preview = getTrainingPreview(campaign.state, campaign.state.playerCompanyId, command);
  const quote = previewCommand(campaign.state, command);
  assert.equal(quote.accepted, true, quote.reason?.message);
  assert.ok(preview.characterForecast?.charter?.strengthBps);
  assert.ok(preview.characterForecast.profile.alignment > neutral.characterForecast!.profile.alignment);
  assert.ok(preview.behavior!.confidentErrorBps < neutral.behavior!.confidentErrorBps);
  const id = campaign.train(command);
  const trained = campaign.state.slices.models.versions[id];
  const run = campaign.state.slices.models.trainingRuns[trained.trainingRunId!];
  const checkpoint = campaign.state.slices.models.versions[`checkpoint-${run.id}-7000`];
  assert.ok(checkpoint);
  assert.equal(checkpoint.modelDesign!.studio.charter, null, 'before Align, a new foundation has no earned charter');
  assert.ok(trained.modelDesign!.servingWorkBps > checkpoint.modelDesign!.servingWorkBps);
  assert.deepEqual(trained.modelDesign!.studio.charter, preview.characterForecast.charter);
  assert.equal(campaign.state.slices.company.ledger.find(line => line.id === run.id + ':setup')?.amountCents, quote.upfrontCostCents);
  assert.equal(validateState(campaign.state).length, 0);
  const roundTrip = deserializeState(serializeState(campaign.state));
  assert.ok(roundTrip.ok, roundTrip.ok ? '' : roundTrip.error);
  assert.deepEqual(roundTrip.state.slices.models.versions[id], trained);

  const draft = getModelDesignForBase(trained);
  const continued = buildCustomTrainingPlan(campaign.state, campaign.state.playerCompanyId, {
    ...command, baseModelId: trained.id, recipeId: 'custom-model-adaptation', modelDesign: draft,
  }, CONTENT).plan.modelDesign!;
  assert.equal(draft.character.charter, null, 'continuation inherits the prior charter without ordering a new Align stage');
  assert.ok(continued.studio.charter!.strengthBps < trained.modelDesign!.studio.charter!.strengthBps);
  assert.equal(continued.servingWorkBps, trained.modelDesign!.servingWorkBps, 'charter serving overhead applies once across the lineage');
  const cautious = buildCustomTrainingPlan(campaign.state, campaign.state.playerCompanyId, {
    ...command, baseModelId: trained.id, recipeId: 'custom-model-adaptation', modelDesign: withCaution(draft, 3000),
  }, CONTENT).plan.modelDesign!;
  const before = cautious.studio.charterTerms!.beforeBehaviorBps;
  assert.equal(cautious.customization!.behaviorTraining!.anchor.confidentErrorBps,
    mulDiv(BASE_BEHAVIOR.confidentErrorBps, before.confidentErrorBps, 10000, 'nearest'),
    'caution earns the root-relative change in the entering charter before applying the new charter');

  const guided = { kind: 'start_training' as const, baseModelId: id, packetId: fixture.packetId, recipeId: 'compact-conversation-adaptation' };
  const guidedPreview = getTrainingPreview(campaign.state, campaign.state.playerCompanyId, guided);
  assert.equal(guidedPreview.reason, undefined, guidedPreview.reason?.message);
  const descendantId = campaign.train(guided), descendant = campaign.state.slices.models.versions[descendantId];
  const guidedRun = campaign.state.slices.models.trainingRuns[descendant.trainingRunId!];
  assert.equal(guidedRun.plan!.modelDesign, undefined);
  const charter = trained.modelDesign!.studio.charter!, inherited = guidedRun.plan!.inheritedCharter!;
  assert.equal(inherited.charter.strengthBps, mulDiv(charter.strengthBps, trained.modelDesign!.studio.characterForecast!.goalStability, 10000));
  assert.deepEqual(descendant.modelDesign!.studio.charter, inherited.charter);
  assert.deepEqual(descendant.modelDesign!.spec, trained.modelDesign!.spec);
  assert.equal(descendant.modelDesign!.servingWorkBps, trained.modelDesign!.servingWorkBps);
  assert.deepEqual(descendant.behavior, guidedPreview.behavior);
  assert.notDeepEqual(descendant.modelDesign!.studio.characterForecast, trained.modelDesign!.studio.characterForecast);
  const halfway = campaign.state.slices.models.versions[`checkpoint-${guidedRun.id}`].modelDesign!.studio.charter!;
  assert.ok(halfway.strengthBps > inherited.charter.strengthBps && halfway.strengthBps < charter.strengthBps);
  const resumed = deserializeState(serializeState(campaign.state));
  assert.ok(resumed.ok, resumed.ok ? undefined : resumed.error);
  assert.deepEqual(resumed.state.slices.models.versions[descendantId], descendant);
  assert.deepEqual(resumed.state.slices.models.trainingRuns[guidedRun.id].plan!.inheritedCharter, inherited);
  const altered = structuredClone(campaign.state);
  altered.slices.models.trainingRuns[guidedRun.id].plan!.inheritedCharter!.charter.strengthBps++;
  assert.ok(validateState(altered).some(error => /changed its retained charter/.test(error.message)));
});

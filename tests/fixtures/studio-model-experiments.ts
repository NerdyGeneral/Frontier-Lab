import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import { QUIRK_RULES, QUIRKS } from '../../src/content/training-studio-quirks';
import { RESOURCE_SCALE as U, type TrainingRun } from '../../src/contracts/types';
import { stampModelIdentity } from '../../src/core/model-identity';
import { drawOnce } from '../../src/core/random';
import { buildTrainingPlan, expectedTrainingOutcome } from '../../src/modules/lab-planner';
import { DEFAULT_MODEL_DESIGN } from '../../src/modules/model-design';
import { trainingEvidenceFingerprint } from '../../src/modules/replay-curriculum';
import { getCustomizationReadyFixture } from './model-customization';
import { NaturalBusinessCampaign } from './wave5-business';

/** Earn the operations, a same-lineage model pair, and a quirk that a paid suite can discover. */
export function getStudioOperationReadyFixture() {
  const { state, packetId } = getCustomizationReadyFixture(['T12', 'T17']), companyId = state.playerCompanyId;
  const baseModelId = CONTENT.seedModel.id;
  const training = { baseModelId, packetId, recipeId: 'custom-model-adaptation', modelDesign: { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Operation generalist' } };
  const planned = buildTrainingPlan(state, companyId, training, CONTENT, true);
  const plannedRun = { plan: planned.plan, requiredWork: planned.requiredWork, anchorScores: planned.anchorScores, anchorReliabilityBps: planned.anchorReliabilityBps } as TrainingRun;
  const outcome = expectedTrainingOutcome(plannedRun, planned.requiredWork), talent = QUIRKS.find(item => item.id === 'hidden-talent')!;
  const priorWeight = QUIRKS.slice(0, QUIRKS.indexOf(talent)).reduce((sum, item) => sum + item.weight, 0);
  const totalWeight = QUIRKS.reduce((sum, item) => sum + item.weight, 0);
  // Give the one paid fixture run a deterministic name for its independent test case draw.
  const prefix = Array.from({ length: 400 }, (_, index) => `studio-operation-${index}`).find(candidate => {
    const model = stampModelIdentity({ id: `model-${candidate}-command-1`, name: 'Operation generalist', companyId, status: 'checkpoint', source: '',
      family: planned.plan.family, architecture: planned.plan.architecture, residentMU: planned.plan.residentMU, ...outcome, parentModelId: baseModelId,
      trainingEvidenceId: trainingEvidenceFingerprint(planned.plan) });
    const kind = drawOnce(state.seed, 'lab:quirk-kind:' + model.identityFingerprint) * totalWeight;
    return drawOnce(state.seed, 'lab:quirk:' + model.identityFingerprint) * 10000 < QUIRK_RULES.baseChanceBps && kind >= priorWeight && kind < priorWeight + talent.weight;
  });
  assert.ok(prefix);
  const run = new NaturalBusinessCampaign(state, prefix);
  const modelIdA = run.train(training);
  run.evaluate(modelIdA);
  assert.equal(run.state.slices.models.versions[modelIdA].studioQuirk?.id, 'hidden-talent');
  assert.ok(run.state.slices.models.versions[modelIdA].studioQuirk?.reveal);
  const modelIdB = run.train({ ...training, modelDesign: { ...training.modelDesign, name: 'Operation specialist', computeBudgetCUw: 32 * U,
    dataMix: { ...training.modelDesign.dataMix, documents: 70 } } });
  run.evaluate(modelIdB);
  return { run, modelIdA, modelIdB };
}

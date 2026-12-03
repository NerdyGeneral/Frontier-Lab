import { characterForecast, characterRangeBps } from '../src/modules/studio-character';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { ModelCustomization } from '../src/contracts/model-customization';
import type { StudioStageSpec } from '../src/contracts/training-studio';
import { DEFAULT_MODEL_CUSTOMIZATION, MODEL_CUSTOMIZATION_OPTIONS } from '../src/content/model-customization';
import { HEAD_STEPS, LAYER_STEPS } from '../src/content/training-studio-architecture';
import { DEFAULT_STUDIO_RUN, STAGE_RULES } from '../src/content/training-studio-curriculum';
import { STUDIO_TEMPLATES } from '../src/content/training-studio-templates';
import { createInitialState, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { canonicalStateHash } from '../src/core/canonical';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast, modelDesignRejection, modelDesignShapeRejection } from '../src/modules/model-design';
import { buildCustomTrainingPlan, customDesignIdentity } from '../src/modules/model-design-training';
import { BASE_BEHAVIOR, expectedTrainingOutcome, getTrainingPreview } from '../src/modules/lab-planner';
import { buildCustomizationBehaviorTraining, getCustomizationEffects } from '../src/modules/model-customization';
import { getStudioEffects, withCaution, withContextK, withLegacyStudioFields } from '../src/modules/studio-architecture';
import { applyStageFinishing, buildStageReceipts, effectiveBudget, learnedProgress, stageStrength, stagedFee, studioCheckpoints, targetAt } from '../src/modules/studio-curriculum';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { getCustomizationReadyFixture } from './fixtures/model-customization';

const DOMAINS = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'] as const;
const stage = (kind: StudioStageSpec['kind'], shareBps: number, focus: StudioStageSpec['focus'] = null, strengthBps = 0): StudioStageSpec => ({ kind, shareBps, focus, strengthBps, teacherModelId: null });
function design(patch: Partial<ModelDesignSpec> = {}): ModelDesignSpec {
  return { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Studio test', mode: 'foundation', ...patch };
}
const staged = (stages: StudioStageSpec[], patch: Partial<ModelDesignSpec> = {}) => design({ ...patch, curriculum: { version: 1, schedule: 'even', stages } });
const flat = (value: number) => Object.fromEntries(DOMAINS.map(domain => [domain, value])) as Record<typeof DOMAINS[number], number>;

test('neutral studio values compose exactly the customization effects of every saved profile', () => {
  let checked = 0;
  for (const attention of MODEL_CUSTOMIZATION_OPTIONS.attention) for (const contextWindow of MODEL_CUSTOMIZATION_OPTIONS.contextWindow)
    for (const precision of MODEL_CUSTOMIZATION_OPTIONS.precision) for (const objective of MODEL_CUSTOMIZATION_OPTIONS.objective) for (const behavior of MODEL_CUSTOMIZATION_OPTIONS.behavior) {
      const customization: ModelCustomization = { version: 1, attention: attention.value, contextWindow: contextWindow.value, precision: precision.value, objective: objective.value, behavior: behavior.value };
      const spec = withLegacyStudioFields(design({ customization }));
      assert.equal(modelDesignShapeRejection(spec), undefined);
      assert.deepEqual(getStudioEffects(spec), { ...getCustomizationEffects(customization), latencyBps: 10000 });
      checked++;
    }
  assert.equal(checked, 4 * 3 * 3 * 5 * 3);
});

test('one broad stage changes nothing: budget, fee, targets, checkpoints and progress are the unstaged values', () => {
  const spec = design({ computeBudgetCUw: 37 * U });
  assert.equal(effectiveBudget(spec.computeBudgetCUw, spec.curriculum.stages), spec.computeBudgetCUw);
  assert.equal(stagedFee(123_457, 1), 123_457);
  const targets = { ...flat(4321), coding: 0 }, ceilings = flat(7600);
  const finishing = applyStageFinishing(spec.curriculum.stages, spec.dataMix, targets, ceilings, 9200);
  assert.deepEqual(finishing.targets, targets); assert.deepEqual(finishing.ceilings, ceilings); assert.equal(finishing.reliabilityTargetBps, 9200);
  assert.deepEqual(studioCheckpoints('midpoint', spec.curriculum.stages), [{ atBps: 5000, overheadWork: 0 }, { atBps: 10000, overheadWork: 0 }]);
  assert.deepEqual(studioCheckpoints('stage-ends', spec.curriculum.stages), [{ atBps: 5000, overheadWork: 0 }, { atBps: 10000, overheadWork: 0 }]);
  const receipts = buildStageReceipts(spec.curriculum.stages, spec.computeBudgetCUw, finishing.stages);
  for (const work of [0, 1, 13 * U, 37 * U]) assert.deepEqual(learnedProgress(receipts, work), { work, total: 37 * U });
  assert.equal(targetAt(5000, receipts, 'conversation', 0), 5000);
  const forecast = getModelDesignForecast(createInitialState(), 'player', CONTENT.seedModel.id, [], spec);
  assert.equal(forecast.studio.effectiveBudgetCUw, spec.computeBudgetCUw);
  assert.deepEqual(forecast.studio.stages.map(item => [item.startWork, item.endWork]), [[0, 37 * U]]);
});

test('the design worked example: stage boundaries, checkpoints, strength, effective budget and fee (section 5.5)', () => {
  // Assured guardian shape: 8B compact foundation, 300 CUw, three stages 55/30/15. Stage 1 has no
  // red-team stage, so the 15% stage here is Specialize; boundaries and fee depend only on shares.
  const stages = [stage('broad', 5500), stage('align', 3000), stage('specialise', 1500, 'conversation', 10000)];
  const spec = staged(stages, { family: 'compact', parameterMillions: 8000, computeBudgetCUw: 300 * U, dataMix: { conversation: 40, documents: 40, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 } });
  assert.equal(modelDesignShapeRejection(spec), undefined);
  const forecast = getModelDesignForecast(createInitialState(), 'player', CONTENT.seedModel.id, [], spec);
  assert.deepEqual(forecast.studio.stages.map(item => [item.startWork / U, item.endWork / U]), [[0, 165], [165, 255], [255, 300]]);
  assert.deepEqual(studioCheckpoints('stage-ends', stages), [{ atBps: 5500, overheadWork: 0 }, { atBps: 8500, overheadWork: U / 4 }, { atBps: 10000, overheadWork: 0 }]);
  assert.deepEqual(forecast.studio.stages.map(item => item.kBps), [5500, 10000, 7500]);
  assert.equal(stageStrength(stage('align', 1500)), 5000); assert.equal(stageStrength(stage('specialise', 2500)), 10000); assert.equal(stageStrength(stage('specialise', 1000)), 5000);
  // 300 x (5500 x 10000 + 3000 x 3500 + 1500 x 10000) / 1e8 = 241.5 CUw count toward fit.
  assert.equal(forecast.studio.effectiveBudgetCUw, 241.5 * U);
  // Fee: 50,000 + 8 x 15,000 = 170,000 cents, and 5% for each stage after the first.
  assert.equal(forecast.feeCents, 187_000);
  assert.equal(getModelDesignForecast(createInitialState(), 'player', CONTENT.seedModel.id, [], staged([stage('broad', 7000), stage('align', 3000)], { family: 'compact', parameterMillions: 8000 })).feeCents, 178_500);
});

test('align: a 30% stage adds exactly 360 to the top skill target and 150 to reliability, capped (section 5.7)', () => {
  const mix = { conversation: 40, documents: 40, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 };
  const targets = flat(6000), ceilings = flat(9000);
  for (const [share, skill, reliability] of [[3000, 360, 150], [1000, 120, 50], [4000, 400, 200], [6000, 400, 300]]) {
    const result = applyStageFinishing([stage('broad', 10000 - share), stage('align', share)], mix, targets, ceilings, 9200);
    assert.equal(result.targets.conversation - targets.conversation, skill, 'top skill (ties: the earlier domain)');
    assert.equal(result.reliabilityTargetBps - 9200, reliability);
    for (const domain of DOMAINS.filter(item => item !== 'conversation')) assert.equal(result.targets[domain], targets[domain]);
    assert.equal(result.stages[1].targetDeltaBps.conversation, skill); assert.equal(result.stages[1].reliabilityDeltaBps, reliability);
  }
  const capped = applyStageFinishing([stage('broad', 7000), stage('align', 3000)], mix, { ...targets, conversation: 8900 }, ceilings, 9900);
  assert.equal(capped.targets.conversation, 9000, 'capped at the ceiling'); assert.equal(capped.reliabilityTargetBps, 9950);
});

test('specialize pushes its focus by up to 5% and trims the other weighted skills by up to 2.5% (section 5.6)', () => {
  const mix = { conversation: 10, documents: 10, coding: 45, tools: 25, reasoning: 10, longContext: 0, multimodal: 0 };
  const targets = { ...flat(7000), longContext: 0, multimodal: 0 }, ceilings = flat(8000);
  let previous = 7000;
  for (const strength of [0, 3000, 7000, 10000]) {
    const result = applyStageFinishing([stage('broad', 7500), stage('specialise', 2500, 'coding', strength)], mix, targets, ceilings, 9200);
    assert.equal(result.targets.coding, Math.round(7000 * (10000 + 500 * strength / 10000) / 10000));
    assert.ok(result.targets.coding >= previous, 'the focus gain rises with strength'); previous = result.targets.coding;
    for (const domain of ['conversation', 'documents', 'tools', 'reasoning'] as const) {
      assert.equal(result.targets[domain], Math.round(7000 * (10000 - 250 * strength / 10000) / 10000)); assert.ok(result.targets[domain] <= 7000, 'others never rise');
    }
    assert.equal(result.targets.longContext, 0); assert.equal(result.targets.multimodal, 0);
    assert.equal(result.stages[1].evidenceBps, 10000 + 1500 * strength / 10000);
  }
  // At the top setting the focus ceiling also moves, so a skill at its ceiling still gains.
  const top = applyStageFinishing([stage('broad', 8000), stage('specialise', 2000, 'coding', 10000)], mix, { ...targets, coding: 8000 }, ceilings, 9200);
  assert.equal(top.ceilings.coding, 8400); assert.equal(top.targets.coding, 8400);
  // Half strength from a 10% stage (k = 5000).
  const half = applyStageFinishing([stage('broad', 9000), stage('specialise', 1000, 'coding', 10000)], mix, targets, ceilings, 9200);
  assert.equal(half.targets.coding, 7175); assert.equal(half.targets.tools, 6913);
});

test('caution: the ends equal the Careful and Expressive styles; steps between are linear (section 6.3)', () => {
  const anchor = { confidentErrorBps: 1000, falseRefusalBps: 700 };
  const careful = { ...DEFAULT_MODEL_CUSTOMIZATION, behavior: 'careful' as const }, expressive = { ...DEFAULT_MODEL_CUSTOMIZATION, behavior: 'expressive' as const };
  assert.deepEqual(buildCustomizationBehaviorTraining(careful, anchor, anchor, 0, 10000), buildCustomizationBehaviorTraining(careful, anchor, anchor));
  assert.deepEqual(buildCustomizationBehaviorTraining(expressive, anchor, anchor, 0, -10000), buildCustomizationBehaviorTraining(expressive, anchor, anchor));
  assert.deepEqual(buildCustomizationBehaviorTraining(careful, anchor, anchor)!.target, { confidentErrorBps: 400, falseRefusalBps: 1120 });
  assert.deepEqual(buildCustomizationBehaviorTraining(expressive, anchor, anchor)!.target, { confidentErrorBps: 1500, falseRefusalBps: 315 });
  assert.deepEqual(buildCustomizationBehaviorTraining(careful, anchor, anchor, 0, 3000)!.target, { confidentErrorBps: 820, falseRefusalBps: 826 });
  assert.deepEqual(buildCustomizationBehaviorTraining(expressive, anchor, anchor, 0, -3000)!.target, { confidentErrorBps: 1150, falseRefusalBps: 585 });
  let last = 1500;
  for (let caution = -10000; caution <= 10000; caution += 1000) {
    const spec = withCaution(design(), caution);
    assert.equal(modelDesignShapeRejection(spec), undefined);
    const target = buildCustomizationBehaviorTraining(spec.customization ?? DEFAULT_MODEL_CUSTOMIZATION, anchor, anchor, 0, caution)?.target ?? anchor;
    assert.ok(target.confidentErrorBps <= last, 'more caution, fewer confident errors'); last = target.confidentErrorBps;
  }
  assert.ok(modelDesignShapeRejection({ ...withCaution(design(), 3000), character: { version: 1, cautionBps: 3500, charter: null } }), 'caution moves in 10% steps');
  assert.ok(modelDesignShapeRejection({ ...design(), character: { version: 1, cautionBps: 3000, charter: null } }), 'caution keeps its research tier in the saved style');
});

test('layers, heads and context steps are real tradeoffs with the neutral row in the middle', () => {
  const compute = LAYER_STEPS.map(step => getStudioEffects({ ...design(), architecture: { ...design().architecture, layers: step.value } }));
  for (let index = 1; index < compute.length; index++) {
    assert.ok(compute[index].computeIntensityBps > compute[index - 1].computeIntensityBps && compute[index].latencyBps > compute[index - 1].latencyBps);
    assert.ok(compute[index].skillBps.reasoning > compute[index - 1].skillBps.reasoning && compute[index].skillBps.conversation < compute[index - 1].skillBps.conversation);
  }
  const heads = HEAD_STEPS.map(step => getStudioEffects({ ...design(), architecture: { ...design().architecture, heads: step.value } }));
  for (let index = 1; index < heads.length; index++) assert.ok(heads[index].workspaceMemoryBps > heads[index - 1].workspaceMemoryBps && heads[index].skillBps.documents > heads[index - 1].skillBps.documents);
  const contexts = [8, 16, 32, 64, 128, 256, 512].map(contextK => withContextK(design(), contextK));
  for (const spec of contexts) assert.equal(modelDesignShapeRejection(spec), undefined);
  assert.deepEqual(contexts.map(spec => spec.customization?.contextWindow ?? 'standard'), ['standard', 'standard', 'standard', 'extended', 'extended', 'ultra', 'ultra']);
  const effects = contexts.map(spec => getStudioEffects(spec));
  for (let index = 1; index < effects.length; index++) assert.ok(effects[index].skillBps.longContext > effects[index - 1].skillBps.longContext && effects[index].computeIntensityBps > effects[index - 1].computeIntensityBps);
  for (const bad of [{ layers: 20 }, { heads: 10 }, { contextK: 48 }, { contextK: 1024 }, { backbone: 'state-space' }])
    assert.ok(modelDesignShapeRejection({ ...design(), architecture: { ...design().architecture, ...bad } as ModelDesignSpec['architecture'] }), JSON.stringify(bad));
  assert.ok(modelDesignShapeRejection({ ...design(), architecture: { ...design().architecture, contextK: 128 } }), 'the window keeps its research tier');
});

test('stage plans: shape rules reject every malformed plan', () => {
  const mix = design().dataMix;
  for (const stages of [
    [], [stage('broad', 9000)], [stage('align', 3000), stage('broad', 7000)], [stage('broad', 7250), stage('align', 2750)],
    [stage('broad', 9500), stage('align', 500)], [stage('broad', 3000), stage('align', 7000)], [stage('broad', 7000), stage('align', 3000, 'coding')],
    [stage('broad', 6000), stage('align', 2000), stage('align', 2000)], [stage('broad', 7000), stage('specialise', 3000, 'reasoning', 5000)],
    [stage('broad', 7000), stage('specialise', 3000, null, 5000)], [stage('broad', 7000), stage('specialise', 3000, 'coding', 2501)],
    [stage('broad', 7000), stage('specialise', 3000, 'coding', 10500)], [stage('broad', 10000, null, 500)],
  ]) assert.ok(modelDesignShapeRejection({ ...design(), dataMix: mix, curriculum: { version: 1, schedule: 'even', stages } }), JSON.stringify(stages));
  assert.ok(modelDesignShapeRejection({ ...design(), curriculum: { version: 1, schedule: 'even', stages: [{ ...stage('broad', 10000), extra: 1 } as StudioStageSpec] } }));
  assert.ok(modelDesignShapeRejection({ ...design(), run: { version: 1, checkpoints: 'every-10' as 'midpoint' } }));
  for (const template of STUDIO_TEMPLATES) assert.equal(modelDesignShapeRejection({ ...template.design, name: template.name, mode: 'foundation' }), undefined, template.name);
});

test('identity: studio choices join the anti-reroll identity only when they differ from the neutral design', () => {
  const game = createInitialState(), base = game.slices.models.versions[CONTENT.seedModel.id];
  const identity = (spec: ModelDesignSpec) => customDesignIdentity(game, game.playerCompanyId, base, spec, true, 0, undefined, 'corpus', 'advanced');
  const neutral = design(), renamed = { ...neutral, name: 'Another name' };
  assert.equal(identity(neutral), identity(renamed));
  const variants = [
    staged([stage('broad', 7000), stage('align', 3000)]), staged([stage('broad', 7500), stage('align', 2500)]),
    { ...neutral, architecture: { ...neutral.architecture, layers: 32 } }, { ...neutral, architecture: { ...neutral.architecture, heads: 8 } },
    withContextK(neutral, 16), withCaution(neutral, 3000), withCaution(neutral, 10000), { ...neutral, run: { ...DEFAULT_STUDIO_RUN, checkpoints: 'stage-ends' as const } },
  ];
  const ids = variants.map(identity);
  assert.equal(new Set([identity(neutral), ...ids]).size, variants.length + 1, 'every studio choice changes the plan identity');
  // A caution of +100% is the Careful style the identity already holds through the saved tier.
  const careful = withLegacyStudioFields({ ...neutral, customization: { ...DEFAULT_MODEL_CUSTOMIZATION, behavior: 'careful' as const } });
  assert.equal(identity(careful), identity(withCaution(neutral, 10000)));
});

test('unlocks: staged training, deep networks, specialize evidence and caution all need research or evidence', () => {
  const fixture = getCustomizationReadyFixture(), game = fixture.state, owner = game.playerCompanyId;
  const reject = (spec: ModelDesignSpec) => modelDesignRejection(game, owner, CONTENT.seedModel.id, spec)?.message ?? '';
  assert.match(reject(staged([stage('broad', 7000), stage('align', 3000)])), /Complete T1/);
  assert.match(reject({ ...design(), run: { ...DEFAULT_STUDIO_RUN, checkpoints: 'stage-ends' } }), /Complete T1/);
  assert.match(reject({ ...design(), architecture: { ...design().architecture, layers: 64 } }), /Complete T6/);
  assert.match(reject({ ...design(), architecture: { ...design().architecture, heads: 128 } }), /Complete T6/);
  assert.match(reject(withCaution(design(), 3000)), /M12/);
  assert.match(reject(withCaution(design(), -3000)), /M13/);
  assert.equal(reject({ ...design(), architecture: { ...design().architecture, layers: 48, heads: 32 } }), '', '12 to 48 layers and 8 to 32 heads need no research');
  assert.equal(reject(withContextK(design(), 16)), '');
  const result = submitCommand(game, { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation',
    modelDesign: staged([stage('broad', 7000), stage('align', 3000)]) }, CONTENT);
  assert.equal(result.accepted, false); assert.match(result.reason?.message ?? '', /T1/);
});

test('a staged run learns, saves a checkpoint at each stage end, pauses across the boundary and finishes on its forecast', () => {
  const fixture = getCustomizationReadyFixture(['T1', 'M12']);
  const run = new NaturalBusinessCampaign(fixture.state, 'studio-stages'), owner = run.state.playerCompanyId;
  const packet = run.state.slices.data.packets[fixture.packetId];
  assert.ok((packet.behaviorUnits ?? 0) >= STAGE_RULES.alignBehaviorUnits, 'the prepared corpus holds reviewed behavior cases');
  const spec = withCaution(staged([stage('broad', 7000), stage('align', 3000)], { name: 'Staged guardian', computeBudgetCUw: 64 * U,
    dataMix: { conversation: 40, documents: 40, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 }, run: { ...DEFAULT_STUDIO_RUN, checkpoints: 'stage-ends' } }), 3000);
  const payload = { baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: spec };
  const preview = getTrainingPreview(run.state, owner, payload, CONTENT); assert.equal(preview.reason, undefined, preview.reason?.message);
  const unstaged = getTrainingPreview(run.state, owner, { ...payload, modelDesign: { ...spec, curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 10000)] }, run: { ...DEFAULT_STUDIO_RUN, checkpoints: 'midpoint' } } }, CONTENT);
  assert.ok(preview.reliabilityRange.minimum > unstaged.reliabilityRange.minimum, 'align raises reliability');
  const planned = buildCustomTrainingPlan(run.state, owner, payload, CONTENT);
  assert.deepEqual(planned.plan.checkpoints, [{ atBps: 7000, overheadWork: 0 }, { atBps: 10000, overheadWork: 0 }]);
  assert.ok(planned.plan.methods.includes('T1') && planned.plan.methods.includes('M12'));
  const commandId = run.queue({ kind: 'start_training', ...payload }), runId = 'training-' + commandId;
  run.step();
  const boundary = run.state.slices.models.trainingRuns[runId].plan!.modelDesign!.studio.stages[0].endWork;
  assert.equal(boundary, 44.8 * U);
  // Pause inside broad training, then resume across the stage boundary after a save and load.
  run.until(state => state.slices.models.trainingRuns[runId].completedWork > 0, 40, 'broad training starts');
  assert.ok(run.state.slices.models.trainingRuns[runId].completedWork < boundary);
  run.queue({ kind: 'set_job_paused', jobId: runId, paused: true }); run.step(2);
  const paused = run.state.slices.models.trainingRuns[runId];
  assert.equal(paused.status, 'paused'); const pausedWork = paused.completedWork;
  run.step(); assert.equal(run.state.slices.models.trainingRuns[runId].completedWork, pausedWork, 'a paused run makes no progress');
  const reloaded = deserializeState(serializeState(run.state)); assert.ok(reloaded.ok); run.state = reloaded.state;
  assert.deepEqual(validateState(run.state), []);
  run.queue({ kind: 'set_job_paused', jobId: runId, paused: false });
  const checkpointId = 'checkpoint-' + runId + '-7000';
  run.until(state => !!state.slices.models.versions[checkpointId], 40, 'stage-end checkpoint');
  const saved = run.state.slices.models.trainingRuns[runId], checkpoint = run.state.slices.models.versions[checkpointId];
  assert.ok(saved.completedWork >= boundary);
  const atBoundary = expectedTrainingOutcome(saved, boundary, CONTENT);
  assert.deepEqual(checkpoint.capabilityBps, atBoundary.capabilityBps); assert.equal(checkpoint.reliabilityBps, atBoundary.reliabilityBps);
  assert.deepEqual(checkpoint.behavior, BASE_BEHAVIOR, 'the response style is earned in the Align stage, not before');
  const storedDesign = saved.plan!.modelDesign!;
  const checkpointProfile = characterForecast(checkpoint, {
    charter: storedDesign.studio.charter, stages: storedDesign.studio.stages, completedWork: storedDesign.studio.stages[0].endWork,
    backbone: storedDesign.spec.architecture.backbone,
  });
  assert.deepEqual(checkpoint.modelDesign, { ...storedDesign, studio: {
    ...storedDesign.studio, characterForecast: checkpointProfile, characterRangeBps: characterRangeBps(checkpointProfile),
  } });
  assert.match(checkpoint.name, /70% checkpoint/);
  assert.deepEqual(validateState(run.state), []);
  run.until(state => state.slices.models.trainingRuns[runId].status === 'complete', 40, 'finished staged run');
  const model = run.state.slices.models.versions[run.state.slices.models.trainingRuns[runId].outputModelId];
  assert.deepEqual(model.capabilityBps, preview.capabilityRange.minimum); assert.equal(model.reliabilityBps, preview.reliabilityRange.minimum);
  assert.deepEqual(model.behavior, preview.behavior);
  assert.ok(model.behavior!.confidentErrorBps < BASE_BEHAVIOR.confidentErrorBps && model.behavior!.falseRefusalBps > BASE_BEHAVIOR.falseRefusalBps);
  assert.ok(model.reliabilityBps > checkpoint.reliabilityBps, 'finishing raises reliability after the checkpoint');
  assert.deepEqual(validateState(run.state), []);
  assert.deepEqual(run.state.slices.models.trainingRuns[runId].checkpointModelIds, [checkpointId, model.id]);

  // Tampering with the saved studio record is caught; the saved design is the only reference.
  const completed = run.state;
  const plan = (state: GameState) => state.slices.models.trainingRuns[runId].plan!;
  for (const [label, mutate] of [
    ['stage boundary', (state: GameState) => { plan(state).modelDesign!.studio.stages[0].endWork -= 1; plan(state).modelDesign!.studio.stages[1].startWork -= 1; }],
    ['learn weight', (state: GameState) => { plan(state).modelDesign!.studio.stages[1].learnWeightBps = 0; }],
    ['evidence need', (state: GameState) => { plan(state).modelDesign!.studio.stages[1].evidenceBps = 30000; }],
    ['broad change', (state: GameState) => { plan(state).modelDesign!.studio.stages[0].targetDeltaBps.coding = 100; }],
    ['target change', (state: GameState) => { plan(state).modelDesign!.studio.stages[1].targetDeltaBps.conversation = 20000; }],
    ['effective budget', (state: GameState) => { plan(state).modelDesign!.studio.effectiveBudgetCUw = 65 * U; }],
    ['effects', (state: GameState) => { plan(state).modelDesign!.studio.effects.latencyBps = 0; }],
    ['stage share', (state: GameState) => { plan(state).modelDesign!.studio.stages[1].shareBps = 2500; }],
    ['checkpoint schedule', (state: GameState) => { plan(state).checkpoints = [{ atBps: 5000, overheadWork: 0 }, { atBps: 10000, overheadWork: 0 }]; }],
    ['checkpoint overhead', (state: GameState) => { plan(state).checkpoints[0].overheadWork = U; plan(state).checkpointOverheadRequired = U; }],
    ['caution', (state: GameState) => { plan(state).modelDesign!.spec.character.cautionBps = 4000; }],
  ] as const) { const forged = structuredClone(completed); mutate(forged); assert.ok(validateState(forged).length, label + ' tamper must be rejected'); }
});

test('specialize unlocks with a measured skill of 50 and stages make the adaptation plan a different plan', () => {
  const fixture = getCustomizationReadyFixture(['T1']);
  const run = new NaturalBusinessCampaign(fixture.state, 'studio-specialise'), owner = run.state.playerCompanyId;
  const best = run.models().filter(model => model.status !== 'checkpoint' && !model.runtimeVariant).sort((a, b) => b.capabilityBps.conversation - a.capabilityBps.conversation || a.id.localeCompare(b.id))[0];
  assert.ok(best.capabilityBps.conversation >= 5000, 'the published lab has a model scoring 50 in conversation');
  const spec = staged([stage('broad', 8000), stage('specialise', 2000, 'conversation', 7000)], { computeBudgetCUw: 32 * U });
  const payload = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: spec };
  if (!Object.values(run.state.slices.models.reports).some(report => report.companyId === owner && report.suiteId === 'expanded-capabilities-1' && report.capabilityBps.conversation >= 5000)) {
    const locked = previewCommand(run.state, payload);
    assert.equal(locked.accepted, false); assert.match(locked.reason?.message ?? '', /Expanded capabilities report/);
    run.evaluate(best.id);
  }
  const open = previewCommand(run.state, payload); assert.equal(open.accepted, true, open.reason?.message);
  const forecast = getModelDesignForecast(run.state, owner, CONTENT.seedModel.id, [fixture.packetId], spec);
  const broad = getModelDesignForecast(run.state, owner, CONTENT.seedModel.id, [fixture.packetId], design({ computeBudgetCUw: 32 * U }));
  assert.ok(forecast.targets.conversation > broad.targets.conversation && forecast.targets.documents < broad.targets.documents);
  assert.equal(forecast.feeCents, stagedFee(broad.feeCents, 2));
  const evidence = forecast.studio.stages[1].evidenceBps; assert.equal(evidence, 11050);
  assert.notEqual(buildCustomTrainingPlan(run.state, owner, payload, CONTENT).plan.identity, buildCustomTrainingPlan(run.state, owner, { ...payload, modelDesign: design({ computeBudgetCUw: 32 * U }) }, CONTENT).plan.identity);
  assert.equal(canonicalStateHash(run.state), canonicalStateHash(structuredClone(run.state)));
});

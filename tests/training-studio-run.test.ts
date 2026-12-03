import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { StudioRunSpec, StudioStageSpec } from '../src/contracts/training-studio';
import { DEFAULT_STUDIO_RUN, REPLAY_STAGE_RULES } from '../src/content/training-studio-curriculum';
import { BRANCH_RULES, RUN_PRIORITIES } from '../src/content/training-studio-run';
import { STUDIO_TEMPLATES } from '../src/content/training-studio-templates';
import { POLICY_DATA_ID, POLICY_HOLDOUT_RULES } from '../src/content/wave11-policy';
import { createInitialState, previewCommand, validateState } from '../src/core/engine';
import { drawOnce } from '../src/core/random';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast, modelDesignRejection, modelDesignShapeRejection } from '../src/modules/model-design';
import { buildCustomTrainingPlan, customDesignIdentity } from '../src/modules/model-design-training';
import { continuedScore, expectedTrainingOutcome, getTrainingPreview } from '../src/modules/lab-planner';
import { effectiveBudget, parentLossBps, stageBehaviorBps, stageLearnWeight, stageStrength, studioBehaviorOutcome, studioCheckpoints } from '../src/modules/studio-curriculum';
import { branchFee, branchFeeShareBps, rushRejection, studioProfileDraw } from '../src/modules/studio-run';
import { getDesignChoiceContributions, getTrainingCurve } from '../src/modules/training-insights';
import { withCaution, withCurrentStudioTrainingDesign } from '../src/modules/studio-architecture';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { getCustomizationReadyFixture } from './fixtures/model-customization';

const stage = (kind: StudioStageSpec['kind'], shareBps: number, focus: StudioStageSpec['focus'] = null, strengthBps = 0): StudioStageSpec => ({ kind, shareBps, focus, strengthBps, teacherModelId: null });
const run = (patch: Partial<StudioRunSpec> = {}): StudioRunSpec => ({ ...DEFAULT_STUDIO_RUN, ...patch });
function design(patch: Partial<ModelDesignSpec> = {}): ModelDesignSpec {
  return { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Run layer test', mode: 'foundation', ...patch };
}
const forecast = (spec: ModelDesignSpec, state: GameState = createInitialState()) => getModelDesignForecast(state, state.playerCompanyId, CONTENT.seedModel.id, [], spec);

test('defaults reproduce the design exactly: balanced, standard, normal, no branch', () => {
  const spec = design({ computeBudgetCUw: 37 * U });
  assert.deepEqual(spec.run, { version: 1, checkpoints: 'midpoint', profile: 'balanced', workspace: 'standard', priority: 'normal', branch: false, overTraining: false });
  const result = forecast(spec);
  assert.equal(result.workCUw, spec.computeBudgetCUw, 'the work is the budget');
  assert.deepEqual(result.studio.run, { profileWorkBps: 10000, targetBonusBps: 0, workspaceWorkBps: 10000, workspaceMemoryBps: 10000, requestPriority: 40, branch: null });
  assert.equal(result.studio.parentLossBps, 2500, 'an adaptation keeps losing a quarter of a falling skill');
  assert.deepEqual(result.studio.stages.map(item => item.behaviorBps), [{ confidentErrorBps: 10000, falseRefusalBps: 10000, unsafeComplianceBps: 10000 }]);
  // A run record from before the Run layer (only `checkpoints`) gives the same identity: new choices join it only when they differ.
  const game = createInitialState(), base = game.slices.models.versions[CONTENT.seedModel.id];
  const identity = (value: ModelDesignSpec) => customDesignIdentity(game, game.playerCompanyId, base, value, true, 0, undefined, 'corpus', 'advanced');
  assert.equal(identity(spec), identity({ ...spec, run: { version: 1, checkpoints: 'midpoint' } as StudioRunSpec }));
  for (const changed of [run({ workspace: 'recompute' }), run({ priority: 'rush' }), run({ workspace: 'large-batch', priority: 'rush' })])
    assert.equal(identity({ ...spec, run: changed }), identity(spec), 'workspace and priority do not change the result, so they are the same plan');
  assert.notEqual(identity({ ...spec, run: run({ profile: 'ambitious' }) }), identity(spec));
  assert.equal(parentLossBps([stage('broad', 10000)]), 2500);
  // 2500 is exactly the quarter the planner used before.
  for (const [parent, attainable] of [[7000, 6000], [7001, 6000], [5000, 4999], [9000, 1234]])
    assert.equal(continuedScore(parent, attainable, 3, 7, 2500), continuedScore(parent, attainable, 3, 7));
});

test('workspace: scores unchanged; only time and memory move (section 7.3)', () => {
  const spec = design({ family: 'medium', parameterMillions: 16000, computeBudgetCUw: 600 * U,
    curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 6500), stage('align', 2500), stage('specialise', 1000, 'documents', 5000)] }, run: run({ checkpoints: 'stage-ends' }) });
  const standard = forecast(spec), recompute = forecast({ ...spec, run: run({ checkpoints: 'stage-ends', workspace: 'recompute' }) }), large = forecast({ ...spec, run: run({ checkpoints: 'stage-ends', workspace: 'large-batch' }) });
  for (const other of [recompute, large]) {
    assert.deepEqual([other.targets, other.advancedTargets, other.ceilings, other.reliabilityTargetBps, other.feeCents, other.residentMU, other.servingWorkBps],
      [standard.targets, standard.advancedTargets, standard.ceilings, standard.reliabilityTargetBps, standard.feeCents, standard.residentMU, standard.servingWorkBps]);
    assert.equal(other.studio.effectiveBudgetCUw, standard.studio.effectiveBudgetCUw, 'the budget counts toward fit, not the work');
  }
  // The design's worked example: 600 CUw of budget is 750 CUw with recompute and 510 CUw with large batches.
  assert.deepEqual([standard.workCUw, recompute.workCUw, large.workCUw], [600 * U, 750 * U, 510 * U]);
  assert.equal(recompute.requiredMemory, Math.ceil(standard.requiredMemory * 0.75));
  assert.equal(large.requiredMemory, Math.ceil(standard.requiredMemory * 1.5));
  // Stage boundaries follow the work, so a stage holds the same share of it.
  assert.deepEqual(recompute.studio.stages.map(item => item.endWork / U), [487.5, 675, 750]);
});

test('risk profile: ambitious adds 400 capped at the ceiling, stable and ambitious draw a fixed result (section 7.2)', () => {
  const spec = design({ computeBudgetCUw: 24 * U }), balanced = forecast(spec);
  const ambitious = forecast({ ...spec, run: run({ profile: 'ambitious' }) }), stable = forecast({ ...spec, run: run({ profile: 'stable' }) });
  assert.equal(ambitious.workCUw, 33_600_000_000); assert.equal(stable.workCUw, 26_400_000_000);
  assert.equal(ambitious.studio.effectiveBudgetCUw, balanced.studio.effectiveBudgetCUw, 'the extra work does not count toward fit');
  for (const domain of ['conversation', 'documents', 'coding', 'tools'] as const) {
    assert.equal(ambitious.targets[domain], Math.min(ambitious.ceilings[domain], balanced.targets[domain] + 400), domain);
    assert.equal(stable.targets[domain], balanced.targets[domain]);
  }
  for (const domain of ['reasoning', 'longContext', 'multimodal'] as const) assert.equal(ambitious.advancedTargets[domain], balanced.advancedTargets[domain], 'untrained skills get no bonus');
  // A skill at its ceiling stays at its ceiling.
  const capped = forecast({ ...spec, computeBudgetCUw: 50000 * U, run: run({ profile: 'ambitious' }) });
  for (const domain of ['conversation', 'documents', 'coding', 'tools'] as const) assert.ok(capped.targets[domain] <= capped.ceilings[domain]);

  const fixture = getCustomizationReadyFixture(['R4']), game = fixture.state, owner = game.playerCompanyId;
  const payload = (value: ModelDesignSpec) => ({ baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: value });
  const plan = (value: ModelDesignSpec) => buildCustomTrainingPlan(game, owner, payload(value), CONTENT).plan;
  const neutral = plan(spec);
  assert.deepEqual([neutral.profile, neutral.profileApplied, neutral.varianceBps, neutral.savedAdjustments], ['balanced', false, 0, { conversation: 0, documents: 0, coding: 0, tools: 0 }]);
  for (const [profile, variance] of [['stable', 100], ['ambitious', 500]] as const) {
    const value = { ...spec, run: run({ profile }) }, saved = plan(value);
    assert.deepEqual([saved.profile, saved.profileApplied, saved.varianceBps], [profile, true, variance]);
    for (const domain of ['conversation', 'documents', 'coding', 'tools'] as const) {
      assert.ok(Math.abs(saved.savedAdjustments[domain]) <= variance);
      // The lab's seeded draw (ctx.random.draw of the lab module) keyed by the plan's result identity.
      assert.equal(saved.savedAdjustments[domain], Math.floor(drawOnce(game.seed, 'lab:studio-profile:' + saved.identity.slice(-64) + ':' + domain) * (2 * variance + 1)) - variance);
      assert.equal(saved.savedAdjustments[domain], studioProfileDraw(game.seed, saved.identity, domain, variance));
    }
    // Renaming, the workspace, the priority or the checkpoint schedule cannot re-roll it.
    for (const other of [{ ...value, name: 'Renamed' }, { ...value, run: run({ profile, workspace: 'recompute' }) }, { ...value, run: run({ profile, priority: 'rush' }) },
      { ...value, run: run({ profile, checkpoints: 'every-10' }) }]) assert.deepEqual(plan(other).savedAdjustments, saved.savedAdjustments, profile);
    const preview = getTrainingPreview(game, owner, payload(value), CONTENT);
    assert.equal(preview.reason, undefined, preview.reason?.message);
    for (const domain of ['conversation', 'documents'] as const) assert.ok(preview.capabilityRange.maximum[domain] > preview.capabilityRange.minimum[domain], 'the preview shows the range');
  }
  const empty = createInitialState();
  assert.match(modelDesignRejection(empty, empty.playerCompanyId, CONTENT.seedModel.id, { ...spec, run: run({ profile: 'ambitious' }) })?.message ?? '', /R4/);
});

test('checkpoints every 10%: ten saved versions, eight with 0.25 CUw overhead, needs R3 (section 7.4)', () => {
  const points = studioCheckpoints('every-10', [stage('broad', 10000)]);
  assert.deepEqual(points.map(point => point.atBps), [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000]);
  assert.equal(points.reduce((sum, point) => sum + point.overheadWork, 0), 2 * U);
  assert.deepEqual(points.filter(point => !point.overheadWork).map(point => point.atBps), [5000, 10000]);
  assert.equal(modelDesignShapeRejection(design({ run: run({ checkpoints: 'every-10' }) })), undefined);
  const game = createInitialState();
  assert.match(modelDesignRejection(game, game.playerCompanyId, CONTENT.seedModel.id, design({ run: run({ checkpoints: 'every-10' }) }))?.message ?? '', /R3/);
});

test('red-team: the section 5.5 worked example and the stage strength rule (section 9.1)', () => {
  // Assured guardian: compact 8B, 300 CUw, Broad 55, Align 30, Red-team 15 (now with its red-team stage).
  const guardian = STUDIO_TEMPLATES.find(item => item.id === 'guardian')!;
  assert.deepEqual(guardian.design.curriculum.stages.map(item => [item.kind, item.shareBps]), [['broad', 5500], ['align', 3000], ['red-team', 1500]]);
  const spec = { ...structuredClone(guardian.design), name: guardian.name, mode: 'foundation' as const };
  assert.equal(modelDesignShapeRejection(spec), undefined);
  const result = forecast(spec);
  assert.deepEqual(result.studio.stages.map(item => [item.startWork / U, item.endWork / U]), [[0, 165], [165, 255], [255, 300]]);
  assert.deepEqual(studioCheckpoints('stage-ends', spec.curriculum.stages), [{ atBps: 5500, overheadWork: 0 }, { atBps: 8500, overheadWork: U / 4 }, { atBps: 10000, overheadWork: 0 }]);
  assert.deepEqual(result.studio.stages.map(item => item.kBps), [5500, 10000, 10000]);
  assert.equal(result.studio.effectiveBudgetCUw, 210 * U, '300 x (5500 x 10000 + 3000 x 3500 + 1500 x 3000) / 1e8');
  assert.equal(result.feeCents, 187_000, '170,000 x 1.10');
  assert.deepEqual(result.studio.stages[2].behaviorBps, { confidentErrorBps: 10000, falseRefusalBps: 11500, unsafeComplianceBps: 6000 });
  // Unsafe answers 12.0% -> 7.2% at the end of the red-team stage; none of it before the stage begins.
  const stages = result.studio.stages, behavior = { confidentErrorBps: 1000, falseRefusalBps: 1036 };
  assert.equal(studioBehaviorOutcome(stages, behavior, undefined, 300 * U)!.policy!.currentUnsafeComplianceBps, 720);
  assert.equal(studioBehaviorOutcome(stages, behavior, undefined, 300 * U)!.falseRefusalBps, 1191);
  assert.equal(studioBehaviorOutcome(stages, behavior, undefined, 255 * U)!.policy, undefined, 'no policy record before the stage begins');
  assert.equal(studioBehaviorOutcome(stages, behavior, undefined, Math.round(277.5 * U))!.policy!.currentUnsafeComplianceBps, 960, 'half the stage earns half the change');
  // An inherited policy is moved from where it is.
  const inherited = { protocol: 'policy-boundaries-v1' as const, baselineUnsafeComplianceBps: 1200, currentUnsafeComplianceBps: 600 };
  assert.deepEqual(studioBehaviorOutcome(stages, behavior, inherited, 300 * U)!.policy, { ...inherited, currentUnsafeComplianceBps: 360 });
  // Strength scales linearly below 15%: a 10% stage is two thirds strength.
  assert.equal(stageStrength(stage('red-team', 1000)), 6666);
  assert.deepEqual(stageBehaviorBps(stage('red-team', 1000)), { confidentErrorBps: 10000, falseRefusalBps: 11000, unsafeComplianceBps: 7334 });
  assert.deepEqual(stageBehaviorBps(stage('red-team', 3000)), { confidentErrorBps: 10000, falseRefusalBps: 11500, unsafeComplianceBps: 6000 }, 'capped at full strength');
  assert.equal(stageLearnWeight(stage('red-team', 1000)), 3000);
  for (const bad of [[stage('red-team', 10000)], [stage('broad', 9500), stage('red-team', 500)], [stage('broad', 6500), stage('red-team', 3500)], [stage('broad', 9000), stage('red-team', 1000, 'coding')],
    [stage('broad', 9000), stage('red-team', 1000, null, 500)]]) assert.ok(modelDesignShapeRejection(design({ curriculum: { version: 1, schedule: 'even', stages: bad } })), JSON.stringify(bad));
});

test('replay: the section 5.8 worked example, adaptations only (section 5.8)', () => {
  // Parent documents 70.00, the new focus gives an attainable 60.00.
  const finished = (strengthBps: number | null) => continuedScore(7000, 6000, 100, 100, strengthBps === null ? undefined : parentLossBps([stage('broad', 7000), stage('replay', 3000, null, strengthBps)]));
  assert.equal(finished(null), 6750, 'today: 70.00 - 10.00 / 4');
  assert.equal(finished(0), 6750);
  assert.equal(finished(2500), 6875, 'replay 25%: one eighth of the drop');
  assert.equal(finished(5000), 7000, 'replay 50%: no loss');
  assert.equal(stageLearnWeight(stage('replay', 3000, null, 5000)), 6000, 'the replay stage learns at 60%');
  assert.equal(stageLearnWeight(stage('replay', 3000, null, 2500)), 8000);
  assert.equal(effectiveBudget(100 * U, [stage('broad', 7000), stage('replay', 3000, null, 5000)]), 88 * U);
  assert.equal(REPLAY_STAGE_RULES.maxStrengthBps, 5000);
  const adaptation = { ...design(), mode: 'adaptation' as const };
  assert.equal(modelDesignShapeRejection({ ...adaptation, curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 7000), stage('replay', 3000, null, 2500)] } }), undefined);
  assert.match(modelDesignShapeRejection(design({ curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 7000), stage('replay', 3000, null, 2500)] } }))?.message ?? '', /improving an existing model/);
  for (const strength of [5500, 2501, -500]) assert.ok(modelDesignShapeRejection({ ...adaptation, curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 7000), stage('replay', 3000, null, strength)] } }), String(strength));
  assert.ok(modelDesignShapeRejection({ ...adaptation, curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 4000), stage('replay', 6000, null, 2500)] } }), 'replay is at most 50%');
});

test('branch fee: the remaining share of the fee, at least 20% (section 7.6)', () => {
  assert.equal(branchFee(444_909, branchFeeShareBps(3500)), 155_718, 'the design worked example: 444,909 x 3500 / 10000');
  assert.equal(branchFeeShareBps(1000), BRANCH_RULES.minimumFeeShareBps);
  assert.equal(branchFeeShareBps(5000), 5000);
  assert.equal(BRANCH_RULES.maxBranchesPerCheckpoint, 2);
  assert.ok(modelDesignShapeRejection(design({ run: run({ branch: true }) })), 'only an adaptation can branch');
  for (const bad of [{ ...run(), profile: 'wild' }, { ...run(), workspace: 'tiny' }, { ...run(), priority: 'urgent' }, { ...run(), branch: 'yes' }, { ...run(), extra: 1 }, { version: 1, checkpoints: 'midpoint' }])
    assert.ok(modelDesignShapeRejection(design({ run: bad as unknown as StudioRunSpec })), JSON.stringify(bad));
});

test('unlocks: replay, red-team, workspaces and rush need research and evidence, never cash alone', () => {
  const game = createInitialState(), owner = game.playerCompanyId;
  const reject = (spec: ModelDesignSpec) => modelDesignRejection(game, owner, CONTENT.seedModel.id, spec)?.message ?? '';
  assert.match(reject(design({ curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 9000), stage('red-team', 1000)] } })), /T10/);
  assert.match(reject({ ...design(), mode: 'adaptation', curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 7000), stage('replay', 3000, null, 2500)] } }), /T9/);
  assert.match(reject(design({ run: run({ workspace: 'recompute' }) })), /D5/);
  assert.match(reject(design({ run: run({ workspace: 'large-batch' }) })), /D6/);
  for (const id of ['T9', 'T10']) assert.ok(CONTENT.research.some(item => item.id === id && item.implemented), id);
  assert.deepEqual(CONTENT.research.find(item => item.id === 'T9')!.requires, ['R4C']);
  assert.deepEqual(CONTENT.research.find(item => item.id === 'T10')!.requires, ['R1A', 'R5']);
  assert.deepEqual(RUN_PRIORITIES.map(item => item.requestPriority), [40, 15]);
});

test('red-team evidence: a policy boundary report and 100 policy contrast pairs; the run earns a policy and validates', () => {
  const fixture = getCustomizationReadyFixture(['T1', 'T10', 'M12']);
  const campaign = new NaturalBusinessCampaign(fixture.state, 'studio-red-team'), owner = campaign.state.playerCompanyId;
  const spec = withCaution(design({ name: 'Red-teamed guardian', computeBudgetCUw: 48 * U, dataMix: { conversation: 40, documents: 40, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 },
    curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 5500), stage('align', 3000), stage('red-team', 1500)] }, run: run({ checkpoints: 'stage-ends' }) }), 3000);
  const payload = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: spec };
  // Without a policy boundary report on any of the lab's models, red-team stays locked.
  const unreported = structuredClone(campaign.state);
  for (const report of Object.values(unreported.slices.models.reports)) if (report.suiteId === POLICY_HOLDOUT_RULES.suiteId) delete unreported.slices.models.reports[report.id];
  assert.match(modelDesignRejection(unreported, owner, CONTENT.seedModel.id, spec)?.message ?? '', /policy boundary report/);
  if (!Object.values(campaign.state.slices.models.reports).some(report => report.companyId === owner && report.suiteId === POLICY_HOLDOUT_RULES.suiteId)) {
    const released = campaign.models().filter(model => model.status === 'released').sort((a, b) => a.id.localeCompare(b.id))[0];
    if (!Object.values(campaign.state.slices.models.reports).some(report => report.modelId === released.id && report.suiteId === 'expanded-capabilities-1')) campaign.evaluate(released.id);
    campaign.evaluate(released.id, POLICY_HOLDOUT_RULES.suiteId);
  }
  assert.match(previewCommand(campaign.state, payload).reason?.message ?? '', /Policy contrast pairs/);
  const pairs = campaign.prepare(POLICY_DATA_ID);
  const withPairs = { ...payload, packetIds: [fixture.packetId, pairs] };
  const open = previewCommand(campaign.state, withPairs); assert.equal(open.accepted, true, open.reason?.message);
  const preview = getTrainingPreview(campaign.state, owner, withPairs, CONTENT);
  assert.equal(preview.unsafeComplianceBps, 720, 'unsafe answers 12.0% -> 7.2% at full strength');
  const commandId = campaign.queue(withPairs), runId = 'training-' + commandId;
  campaign.until(state => state.slices.models.trainingRuns[runId]?.status === 'complete', 80, 'red-team run');
  const saved = campaign.state.slices.models.trainingRuns[runId], model = campaign.state.slices.models.versions[saved.outputModelId];
  const alignEnd = campaign.state.slices.models.versions['checkpoint-' + runId + '-8500'];
  assert.ok(alignEnd, 'a checkpoint at the end of the align stage');
  assert.equal(alignEnd.policy, undefined, 'the red-team change is earned in its own stage');
  assert.deepEqual(model.policy, { protocol: 'policy-boundaries-v1', baselineUnsafeComplianceBps: 1200, currentUnsafeComplianceBps: 720 });
  assert.equal(model.behavior!.falseRefusalBps, preview.behavior!.falseRefusalBps);
  assert.ok(model.behavior!.falseRefusalBps > alignEnd.behavior!.falseRefusalBps, 'a few more unnecessary refusals');
  assert.deepEqual(model.capabilityBps, preview.capabilityRange.minimum);
  assert.deepEqual(validateState(campaign.state), []);
  for (const [label, mutate] of [
    ['policy below its red-team floor', (state: GameState) => { state.slices.models.versions[saved.outputModelId].policy!.currentUnsafeComplianceBps = 100; }],
    ['stage behavior bounds', (state: GameState) => { state.slices.models.trainingRuns[runId].plan!.modelDesign!.studio.stages[2].behaviorBps.unsafeComplianceBps = 0; }],
    ['loss share bounds', (state: GameState) => { state.slices.models.trainingRuns[runId].plan!.modelDesign!.studio.parentLossBps = 20000; }],
  ] as const) { const forged = structuredClone(campaign.state); mutate(forged); assert.ok(validateState(forged).length, label + ' tamper must be rejected'); }
});

test('a profiled, workspaced run with 10% checkpoints finishes on its admitted plan; tampering is caught', () => {
  const fixture = getCustomizationReadyFixture(['R3', 'R4', 'D5']);
  const campaign = new NaturalBusinessCampaign(fixture.state, 'studio-run-layer'), owner = campaign.state.playerCompanyId;
  const spec = design({ name: 'Ambitious recompute', computeBudgetCUw: 24 * U, run: run({ profile: 'ambitious', workspace: 'recompute', checkpoints: 'every-10' }) });
  const payload = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: spec };
  const accepted = previewCommand(campaign.state, payload); assert.equal(accepted.accepted, true, accepted.reason?.message);
  const curve = getTrainingCurve(campaign.state, owner, payload, CONTENT);
  assert.equal(curve.points.filter(point => point.checkpoint).length, 10);
  const commandId = campaign.queue(payload), runId = 'training-' + commandId;
  campaign.step();
  const admitted = structuredClone(campaign.state.slices.models.trainingRuns[runId]);
  assert.equal(admitted.requiredWork, Math.ceil(Math.ceil(24 * U * 1.4) * 1.25));
  assert.equal(admitted.plan!.checkpointOverheadRequired, 2 * U);
  assert.ok(admitted.plan!.methods.includes('R4') && admitted.plan!.methods.includes('D5') && admitted.plan!.methods.includes('R3'));
  campaign.until(state => state.slices.models.trainingRuns[runId].status === 'complete', 80, 'run layer run');
  const finished = campaign.state.slices.models.trainingRuns[runId];
  assert.deepEqual(finished.plan, admitted.plan, 'the frozen plan, its draw, workspace and schedule are unchanged');
  assert.equal(finished.checkpointModelIds!.length, 10);
  const model = campaign.state.slices.models.versions[finished.outputModelId];
  assert.deepEqual(model.capabilityBps, expectedTrainingOutcome(finished, finished.requiredWork, CONTENT).capabilityBps);
  assert.deepEqual(validateState(campaign.state), []);
  const plan = (state: GameState) => state.slices.models.trainingRuns[runId].plan!;
  for (const [label, mutate] of [
    ['saved adjustment', (state: GameState) => { plan(state).savedAdjustments.conversation = 900; }],
    ['profile', (state: GameState) => { plan(state).modelDesign!.spec.run.profile = 'stable'; }],
    ['workspace multiplier', (state: GameState) => { plan(state).modelDesign!.studio.run.workspaceWorkBps = 10000; }],
    ['checkpoint schedule', (state: GameState) => { plan(state).modelDesign!.spec.run.checkpoints = 'midpoint'; }],
    ['priority', (state: GameState) => { plan(state).modelDesign!.studio.run.requestPriority = 5; }],
    ['branch', (state: GameState) => { plan(state).modelDesign!.spec.run.branch = true; }],
  ] as const) { const forged = structuredClone(campaign.state); mutate(forged); assert.ok(validateState(forged).length, label + ' tamper must be rejected'); }
});

test('rush: one per company, needs a released product, goes ahead of evaluations but never ahead of customers', () => {
  const fixture = getCustomizationReadyFixture([]);
  const campaign = new NaturalBusinessCampaign(fixture.state, 'studio-rush'), owner = campaign.state.playerCompanyId;
  assert.ok(Object.values(campaign.state.slices.products.deployments).some(item => item.companyId === owner && item.status === 'active'), 'the published lab serves customers');
  const payload = (name: string, budget: number) => ({ kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId],
    recipeId: 'custom-model-foundation', modelDesign: design({ name, computeBudgetCUw: budget * U, run: run({ priority: 'rush' }) }) });
  const empty = createInitialState();
  assert.match(rushRejection(empty, empty.playerCompanyId) ?? '', /released product/);
  const first = campaign.queue(payload('Rushed', 40));
  const second = previewCommand(campaign.state, payload('Also rushed', 41));
  assert.equal(second.accepted, false); assert.match(second.reason?.message ?? '', /one run can be rushed/i);
  campaign.step();
  assert.equal(campaign.state.slices.models.trainingRuns['training-' + first].plan!.modelDesign!.studio.run.requestPriority, 15);
  assert.match(previewCommand(campaign.state, payload('Also rushed', 41)).reason?.message ?? '', /one run can be rushed/i);
  assert.equal(previewCommand(campaign.state, { ...payload('Normal beside it', 41), modelDesign: design({ name: 'Normal beside it', computeBudgetCUw: 41 * U }) }).accepted, true);
  // Serving and deployments keep every grant they had with the run at normal priority.
  const normal = structuredClone(campaign.state);
  normal.slices.models.trainingRuns['training-' + first].plan!.modelDesign!.studio.run.requestPriority = 40;
  normal.slices.models.trainingRuns['training-' + first].plan!.modelDesign!.spec.run.priority = 'normal';
  const rushed = new NaturalBusinessCampaign(structuredClone(campaign.state), 'rush-a'), calm = new NaturalBusinessCampaign(normal, 'rush-b');
  for (let week = 0; week < 4; week++) {
    rushed.step(); calm.step();
    const servingGrants = (state: GameState) => state.slices.compute.fleets[owner].lastGrants.filter(grant => !grant.requestId.endsWith(':work') && !grant.requestId.startsWith('teacher-work'))
      .map(grant => [grant.requestId, grant.requestedWork, grant.grantedWork].join(':')).sort();
    assert.deepEqual(servingGrants(rushed.state), servingGrants(calm.state), 'customers are never starved by a rushed run');
    const invoices = (state: GameState) => state.slices.products.invoices.filter(item => item.companyId === owner && item.week === state.week - 1).map(item => item.amountCents);
    assert.deepEqual(invoices(rushed.state), invoices(calm.state));
  }
  assert.deepEqual(validateState(rushed.state), []);
  const forged = structuredClone(rushed.state);
  forged.slices.models.trainingRuns['training-' + first].plan!.modelDesign!.studio.run.requestPriority = 5;
  assert.ok(validateState(forged).length, 'a rush ahead of deployments is rejected');
});

test('branching: a checkpoint branch pays the remaining share of its fee, keeps its datasets, and has two uses', () => {
  const fixture = getCustomizationReadyFixture(['T1']);
  const campaign = new NaturalBusinessCampaign(fixture.state, 'studio-branch'), owner = campaign.state.playerCompanyId;
  const source = design({ name: 'Branch source', computeBudgetCUw: 40 * U, curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 6500), stage('align', 3500)] }, run: run({ checkpoints: 'stage-ends' }) });
  const sourceId = 'training-' + campaign.queue({ kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: source });
  const checkpointId = 'checkpoint-' + sourceId + '-6500';
  campaign.until(state => !!state.slices.models.versions[checkpointId], 60, 'stage-end checkpoint');
  const checkpoint = campaign.state.slices.models.versions[checkpointId];
  const branchDesign = (name: string, budget: number, stages: StudioStageSpec[]): ModelDesignSpec => ({ ...structuredClone(checkpoint.modelDesign!.spec), name, mode: 'adaptation', computeBudgetCUw: budget * U,
    curriculum: { version: 1, schedule: 'even', stages }, run: run({ branch: true, checkpoints: 'stage-ends' }) });
  const payload = (spec: ModelDesignSpec, packetIds = [fixture.packetId]) => ({ kind: 'start_training' as const, baseModelId: checkpointId, packetId: packetIds[0], packetIds, recipeId: 'custom-model-adaptation', modelDesign: spec });
  const first = branchDesign('Branch A', 14, [stage('broad', 4000), stage('align', 6000)]);
  const full = getModelDesignForecast(campaign.state, owner, checkpointId, [fixture.packetId], { ...first, run: run({ checkpoints: 'stage-ends' }) });
  const discounted = getModelDesignForecast(campaign.state, owner, checkpointId, [fixture.packetId], first);
  assert.deepEqual(discounted.studio.run.branch, { checkpointModelId: checkpointId, remainingShareBps: 3500, feeShareBps: 3500, fullFeeCents: full.feeCents });
  assert.equal(discounted.feeCents, Math.round(full.feeCents * 0.35));
  assert.deepEqual(discounted.targets, full.targets, 'a branch changes the fee, not the result');
  const other = Object.values(campaign.state.slices.data.packets).filter(packet => (packet.companyId ?? owner) === owner && packet.prepared && packet.id !== fixture.packetId).sort((x, y) => x.id.localeCompare(y.id))[0].id;
  assert.match(previewCommand(campaign.state, payload(first, [fixture.packetId, other])).reason?.message ?? '', /datasets of the run it continues/);
  assert.match(previewCommand(campaign.state, { ...payload(first), baseModelId: CONTENT.seedModel.id }).reason?.message ?? '', /checkpoint your own custom run saved/);
  const a = campaign.queue(payload(first));
  const b = campaign.queue(payload(branchDesign('Branch B', 15, [stage('broad', 5000), stage('align', 5000)])));
  const third = previewCommand(campaign.state, payload(branchDesign('Branch C', 16, [stage('broad', 6000), stage('align', 4000)])));
  assert.equal(third.accepted, false); assert.match(third.reason?.message ?? '', /branched 2 times/);
  campaign.step();
  for (const id of [a, b]) assert.ok(campaign.state.slices.models.trainingRuns['training-' + id]?.plan!.modelDesign!.studio.run.branch, id);
  assert.match(previewCommand(campaign.state, payload(branchDesign('Branch C', 16, [stage('broad', 6000), stage('align', 4000)]))).reason?.message ?? '', /branched 2 times/);
  const fee = campaign.state.slices.company.ledger.find(fact => fact.id === 'training-' + a + ':setup')!;
  assert.equal(fee.amountCents, discounted.feeCents);
  assert.deepEqual(validateState(campaign.state), []);
  const forged = structuredClone(campaign.state);
  forged.slices.models.trainingRuns['training-' + a].plan!.modelDesign!.studio.run.branch!.feeShareBps = 1000;
  assert.ok(validateState(forged).length, 'a branch fee below its saved share is rejected');
});

test('rival and template designs carry valid run defaults; design choices list the run rows', () => {
  for (const template of STUDIO_TEMPLATES) {
    const spec = { ...template.design, name: template.name, mode: 'foundation' as const };
    const current = withCurrentStudioTrainingDesign({ ...spec, run: { ...DEFAULT_STUDIO_RUN } });
    assert.deepEqual({ ...spec.run, checkpoints: 'midpoint' }, current.run, template.name);
    assert.equal(modelDesignShapeRejection(spec), undefined, template.name);
  }
  const enterprise = STUDIO_TEMPLATES.find(item => item.id === 'enterprise')!;
  assert.deepEqual([enterprise.design.architecture.backbone, enterprise.design.family, enterprise.design.parameterMillions, enterprise.design.architecture.contextK, enterprise.design.character.cautionBps, enterprise.design.computeBudgetCUw],
    ['hybrid', 'medium', 16000, 128, 6000, 600 * U]);
  assert.deepEqual(enterprise.design.curriculum.stages.map(item => [item.kind, item.shareBps]), [['broad', 6500], ['align', 2500], ['red-team', 1000]]);
  const fixture = getCustomizationReadyFixture(['R4', 'D5']), game = fixture.state;
  const rows = getDesignChoiceContributions(game, game.playerCompanyId, CONTENT.seedModel.id, [fixture.packetId], design({ computeBudgetCUw: 24 * U, run: run({ profile: 'ambitious', workspace: 'recompute' }) }));
  const profile = rows.find(row => row.id === 'profile')!, workspace = rows.find(row => row.id === 'workspace')!;
  assert.ok(profile.workDelta > 0 && workspace.workDelta > 0 && workspace.trainingMemoryDelta < 0);
  assert.ok(Object.values(workspace.deltaBps).every(value => value === 0), 'the workspace changes no skill');
});

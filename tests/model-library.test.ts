import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { isIntermediateModelCheckpoint, modelAvailableForNewWork } from '../src/modules/model-library';
import { trainingBaseUnavailableReason } from '../src/modules/lab-planner';

function load(text: string): GameState {
  const result = deserializeState(text);
  assert.ok(result.ok, result.ok ? undefined : result.error);
  return result.state;
}
function fixture(name: string): GameState {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  return load(readFileSync(join(directory, name), 'utf8'));
}
function queue(state: GameState, payload: CommandPayload, id: string): GameState {
  const result = submitCommand(state, payload, CONTENT, id);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}
function step(state: GameState): GameState {
  const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  for (const command of state.queuedCommands.filter(row => row.companyId === state.playerCompanyId))
    assert.equal(tick.state.commandReceipts[command.id]?.status, 'accepted', tick.state.commandReceipts[command.id]?.reason?.message);
  return tick.state;
}
const archive = (modelId: string, archived = true) => ({ kind: 'set_model_archived', modelId, archived } as const);
const rename = (modelId: string, name: string) => ({ kind: 'rename_model', modelId, name } as const);

test('renaming and archiving a live model and paid variant preserve their exact evidence and paid serving', () => {
  const previous = fixture('wave9-snapshot.json'), owner = previous.playerCompanyId;
  const modelId = 'model-wave7-natural-command-14', variantId = 'variant:wave9-natural-command-2';
  const source = previous.slices.models.versions[modelId], variant = previous.slices.models.versions[variantId];
  const current = Object.values(previous.slices.products.deployments).find(row => row.companyId === owner && row.modelId === modelId);
  assert.ok(current?.status === 'active' && variant.runtimeVariant?.sourceModelId === source.id);
  assert.equal(source.archived, undefined);
  assert.equal(variant.archived, undefined);
  const control = step(previous);
  let changed = queue(previous, rename(modelId, '   Serving model kept for history   '), 'rename-library-source');
  changed = queue(changed, rename(variantId, 'Compact runtime working label'), 'rename-library-variant');
  changed = step(queue(changed, { kind: 'set_models_archived', modelIds: [modelId, variantId], archived: true }, 'archive-library-pair'));
  assert.deepEqual(changed.slices.models.versions[modelId], { ...control.slices.models.versions[modelId], name: 'Serving model kept for history', archived: true });
  assert.deepEqual(changed.slices.models.versions[variantId], { ...control.slices.models.versions[variantId], name: 'Compact runtime working label', archived: true });
  assert.equal(changed.slices.models.versions[modelId].identityFingerprint, source.identityFingerprint);
  assert.equal(changed.slices.models.versions[variantId].identityFingerprint, variant.identityFingerprint);
  assert.deepEqual(changed.slices.models.reports, control.slices.models.reports);
  assert.deepEqual(changed.slices.products.lastUsage[current.productId], control.slices.products.lastUsage[current.productId]);
  assert.equal(modelAvailableForNewWork(changed, owner, modelId), false);
  assert.match(previewCommand(changed, { kind: 'deploy_product', modelId, priceCents: 20, allowance: 100 }).reason?.message ?? '', /Restore the archived model/);
  assert.deepEqual(load(serializeState(changed)), changed);
  changed = step(queue(changed, { kind: 'set_models_archived', modelIds: [modelId, variantId], archived: false }, 'restore-library-pair'));
  assert.equal(Object.hasOwn(changed.slices.models.versions[modelId], 'archived'), false);
  assert.equal(Object.hasOwn(changed.slices.models.versions[variantId], 'archived'), false);
  assert.equal(modelAvailableForNewWork(changed, owner, modelId), true);
});

test('Lab archive preserves an accepted queue and in-flight evaluation, and blocks fresh work until restored', () => {
  let state = fixture('alpha13-dataset-archival.json');
  const trainingId = 'training-archive-alpha13-command-7';
  for (let i = 0; i < 14 && !state.slices.models.trainingRuns[trainingId].checkpointModelId; i++) state = step(state);
  const training = state.slices.models.trainingRuns[trainingId], jobModelId = training.checkpointModelId!;
  assert.ok(isIntermediateModelCheckpoint(state, jobModelId));
  assert.equal(isIntermediateModelCheckpoint(state, training.outputModelId), false);
  const evaluation = { kind: 'evaluate_model', modelId: jobModelId, suiteId: 'basic-conversation-1' } as const;
  const queued = queue(state, evaluation, 'evaluate-before-archive');
  assert.match(previewCommand(queued, archive(jobModelId)).reason?.message ?? '', /scheduled work/);
  const batch = queue(state, { kind: 'queue_model_evaluations', evaluations: [{ modelId: jobModelId, suiteId: evaluation.suiteId }] }, 'batch-before-archive');
  assert.match(previewCommand(batch, archive(jobModelId)).reason?.message ?? '', /scheduled work/);
  const archivedFirst = queue(state, archive(jobModelId), 'archive-before-evaluate');
  assert.match(previewCommand(archivedFirst, evaluation).reason?.message ?? '', /Restore the archived model/);
  assert.match(trainingBaseUnavailableReason(archivedFirst, jobModelId) ?? '', /Restore the archived model/);

  const fleet = state.slices.compute.fleets[state.playerCompanyId];
  state = step(queue(queued, { kind: 'allocate_compute', ...fleet.allocation, development: U / 4 }, 'make-test-last-more-than-a-week'));
  const runId = 'evaluation-evaluate-before-archive';
  assert.equal(state.slices.models.evaluationRuns[runId].status, 'running');
  const control = step(state);
  state = step(queue(state, archive(jobModelId), 'archive-during-paid-evaluation'));
  assert.deepEqual(state.slices.models.evaluationRuns[runId], control.slices.models.evaluationRuns[runId]);
  assert.equal(state.slices.models.versions[jobModelId].archived, true);
  for (let i = 0; i < 14 && state.slices.models.evaluationRuns[runId].status !== 'complete'; i++) state = step(state);
  const result = state.slices.models.evaluationRuns[runId];
  assert.equal(result.status, 'complete');
  assert.equal(state.slices.models.reports[result.reportId!].modelId, jobModelId);
  assert.equal(state.slices.models.versions[jobModelId].archived, true);
  const extraTest = { ...evaluation, suiteId: 'behavior-cases-1' } as const;
  assert.match(previewCommand(state, extraTest).reason?.message ?? '', /Restore the archived model/);
  state = step(queue(state, archive(jobModelId, false), 'restore-evaluated-checkpoint'));
  assert.equal(trainingBaseUnavailableReason(state, jobModelId), undefined);
  assert.equal(isIntermediateModelCheckpoint(state, jobModelId), true);
  assert.deepEqual(load(serializeState(state)), state);
});

test('model library validates ownership, atomic selections, display names and neutral foundations', () => {
  const before = createInitialState(), seed = CONTENT.seedModel.id;
  const foreign = Object.values(before.slices.models.versions).find(model => model.companyId !== before.playerCompanyId)!;
  assert.equal(previewCommand(before, archive(foreign.id)).reason?.code, 'NOT_READY');
  assert.equal(previewCommand(before, rename(seed, '  ')).reason?.code, 'INVALID_NAME');
  assert.equal(previewCommand(before, rename(seed, 'broken\nname')).reason?.code, 'INVALID_NAME');
  assert.equal(previewCommand(before, { kind: 'set_models_archived', modelIds: [seed, seed], archived: true }).reason?.code, 'INVALID_COMMAND');
  const invalid = submitCommand(before, { kind: 'set_models_archived', modelIds: [seed, foreign.id], archived: true });
  assert.equal(invalid.accepted, false);
  assert.deepEqual(invalid.state, before);
  const badSave = structuredClone(before);
  Object.assign(badSave.slices.models.versions[seed], { archived: false });
  assert.match(validateState(badSave)[0]?.message ?? '', /archive state/i);

  const archived = step(queue(before, archive(seed), 'archive-opening-reference'));
  const draft = { kind: 'start_training', baseModelId: seed, packetId: CONTENT.starterData.id } as const;
  assert.match(previewCommand(archived, draft).reason?.message ?? '', /Restore the archived model/);
  const independent = { ...draft, recipeId: 'compact-foundation' };
  assert.doesNotMatch(previewCommand(archived, independent).reason?.message ?? '', /Restore the archived model/);
  assert.match(previewCommand(archived, { ...independent, teacherModelId: seed }).reason?.message ?? '', /Restore the archived model/);
});

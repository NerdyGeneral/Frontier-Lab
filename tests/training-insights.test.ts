import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { advanceWeek, createInitialState, submitCommand } from '../src/core/engine';
import { deserializeState } from '../src/core/snapshot';
import { canonicalStateHash } from '../src/core/canonical';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import { getTrainingPreview, validateTrainingOptions, type TrainingOptions } from '../src/modules/lab-planner';
import { getMarketView } from '../src/modules/markets';
import { getDatasetContributions, getDesignChoiceContributions, getRivalBenchmarks, getSkillLimits, getTrainingCurve, getTrainingRunChecks,
  getTrainingRunProgress, getTrainingTime, getTrainingValue } from '../src/modules/training-insights';
import { getComputePools } from '../src/modules/compute-pools';

function queue(game: GameState, payload: CommandPayload, id?: string): GameState {
  const result = submitCommand(game, payload, CONTENT, id); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function step(game: GameState): GameState {
  const result = advanceWeek(game); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function until(game: GameState, predicate: (s: GameState) => boolean, max = 80): GameState {
  for (let i = 0; i < max && !predicate(game); i++) game = step(game);
  assert.ok(predicate(game), 'Play sequence stalled in week ' + game.week); return game;
}
function prepared(): GameState {
  let game = createInitialState(CONTENT);
  game = queue(game, { kind: 'prepare_data', packetId: CONTENT.starterData.id });
  game = queue(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  return until(game, state => state.slices.data.packets[CONTENT.starterData.id].prepared);
}
const customOptions = (spec: ModelDesignSpec): TrainingOptions & { recipeId: string } => ({
  baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, packetIds: [CONTENT.starterData.id], recipeId: `custom-model-${spec.mode}`, modelDesign: spec,
});
const skillsOf = (model: GameState['slices']['models']['versions'][string]) => ({ ...model.capabilityBps, ...(model.advancedCapabilities ?? {}) });

test('the training curve and run progress equal the checkpoint and finished model the engine saves', () => {
  const game = prepared(), before = canonicalStateHash(game);
  const spec: ModelDesignSpec = { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Curve check', computeBudgetCUw: 24 * U };
  const options = customOptions(spec);
  const curve = getTrainingCurve(game, game.playerCompanyId, options);
  assert.equal(canonicalStateHash(game), before, 'reading the curve leaves the lab unchanged');
  assert.deepEqual(curve.points.map(point => point.atBps), [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000]);
  assert.deepEqual(curve.points.filter(point => point.checkpoint).map(point => point.atBps), [5000, 10000]);
  const preview = getTrainingPreview(game, game.playerCompanyId, options);
  const last = curve.points.at(-1)!;
  assert.deepEqual(last.minimum, { ...preview.capabilityRange.minimum, ...preview.advancedCapabilityRange!.minimum });
  assert.equal(last.reliability.minimum, preview.reliabilityRange.minimum);
  assert.deepEqual(last.minimum, last.maximum, 'a custom design has one fixed result');

  const commandId = 'command-' + game.nextId, runId = 'training-' + commandId;
  let running = until(queue(game, { kind: 'start_training', ...options }), state => (state.slices.models.trainingRuns[runId]?.completedWork ?? 0) > 0);
  const progress = getTrainingRunProgress(running, runId)!;
  const run = running.slices.models.trainingRuns[runId];
  assert.equal(progress.stage, 'training');
  assert.equal(progress.completedWork, run.completedWork);
  assert.equal(progress.lastWeekWork, run.lastProgress);
  assert.ok(progress.weeksLeft !== null && progress.weeksLeft > 0);
  assert.deepEqual(progress.final.skills, last.minimum, 'the finish readout is the same plan as the forecast');
  assert.equal(progress.setupFeeCents, preview.feeCents, 'the paid setup fee is read from the ledger');
  assert.deepEqual(progress.nextCheckpoint?.atBps, 5000);

  running = until(running, state => state.slices.models.trainingRuns[runId].status === 'complete');
  const checkpoint = running.slices.models.versions['checkpoint-' + runId], finished = running.slices.models.versions[run.outputModelId];
  const midpoint = curve.points.find(point => point.atBps === 5000)!;
  assert.deepEqual(skillsOf(checkpoint), midpoint.minimum, 'the 50% point is the saved checkpoint');
  assert.equal(checkpoint.reliabilityBps, midpoint.reliability.minimum);
  assert.deepEqual(skillsOf(finished), last.minimum, 'the last point is the finished model');
  assert.equal(finished.reliabilityBps, last.reliability.minimum);
  assert.equal(running.slices.models.trainingRuns[runId].completedWeek, progress.finishWeek, 'a steady pace finishes in the estimated week');
  const done = getTrainingRunProgress(running, runId)!;
  assert.equal(done.stage, 'complete'); assert.equal(done.weeksLeft, 0); assert.equal(done.nextCheckpoint, null);
  assert.deepEqual(done.now.skills, skillsOf(finished));
  assert.deepEqual(done.curve.points.find(point => point.atBps === 5000)!.minimum, skillsOf(checkpoint), 'the run curve marks the saved checkpoint scores');
  assert.deepEqual(done.curve.points.at(-1)!.minimum, skillsOf(finished));
});

test('a guided method curve matches its saved checkpoint as well', () => {
  const game = prepared();
  const options: TrainingOptions = { baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: CONTENT.firstTraining.id };
  const curve = getTrainingCurve(game, game.playerCompanyId, options);
  assert.deepEqual(curve.domains, ['conversation', 'documents', 'coding', 'tools']);
  const runId = 'training-command-' + game.nextId;
  const finished = until(queue(game, { kind: 'start_training', ...options }), state => state.slices.models.trainingRuns[runId]?.status === 'complete');
  const checkpoint = finished.slices.models.versions['checkpoint-' + runId];
  assert.deepEqual(checkpoint.capabilityBps, curve.points.find(point => point.atBps === 5000)!.minimum);
  assert.deepEqual(finished.slices.models.versions[finished.slices.models.trainingRuns[runId].outputModelId].capabilityBps, curve.points.at(-1)!.minimum);
});

test('archiving a dataset protects already-paid training while blocking its new dataset roles', () => {
  const game = prepared(), packetId = CONTENT.starterData.id;
  const guided = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId };
  const custom = customOptions({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Archived evidence', computeBudgetCUw: 24 * U });
  const anchor = getTrainingPreview(game, game.playerCompanyId, custom);
  const runId = 'training-archive-after-start';
  let running = step(queue(game, { kind: 'start_training', ...custom }, 'archive-after-start'));
  const original = structuredClone(running.slices.models.trainingRuns[runId]);
  assert.equal(original.status, 'running');
  running = step(queue(running, { kind: 'set_dataset_archived', packetId, archived: true }));
  assert.equal(running.slices.data.packets[packetId].archived, true);
  assert.deepEqual(running.slices.models.trainingRuns[runId].plan, original.plan);
  assert.deepEqual(running.slices.models.trainingRuns[runId].evidence, original.evidence);
  assert.deepEqual(getTrainingPreview(running, game.playerCompanyId, custom).corpus, anchor.corpus);

  const alternate = 'alternate-data';
  for (const options of [guided, { ...guided, ...custom },
    { ...guided, packetId: alternate, packetIds: [alternate, packetId] },
    { ...guided, packetId: alternate, replay: { domain: 'coding', shareBps: 5000, packetIds: [packetId] } },
    { ...guided, packetId: alternate, curriculum: { shareBps: 5000, tracks: [{ domain: 'coding', packetIds: [alternate] }, { domain: 'documents', packetIds: [packetId] }] } },
  ] satisfies TrainingOptions[]) {
    assert.match(validateTrainingOptions(running, game.playerCompanyId, options)?.message ?? '', /restore the dataset/i);
  }
  const finished = until(running, state => state.slices.models.trainingRuns[runId].status === 'complete');
  assert.deepEqual(finished.slices.models.trainingRuns[runId].evidence, original.evidence);
});

test('skill limits separate missing examples, data quality and the design ceiling', () => {
  const game = prepared();
  const spec: ModelDesignSpec = { ...structuredClone(DEFAULT_MODEL_DESIGN), dataMix: { ...DEFAULT_MODEL_DESIGN.dataMix, reasoning: 20 } };
  const options = customOptions(spec), preview = getTrainingPreview(game, game.playerCompanyId, options);
  const limits = getSkillLimits(game, game.playerCompanyId, options);
  assert.deepEqual(limits.map(row => row.domain), ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal']);
  const expected = { ...preview.capabilityRange.minimum, ...preview.advancedCapabilityRange!.minimum };
  for (const row of limits) {
    assert.equal(row.expectedBps, expected[row.domain], row.domain + ' expected equals the forecast');
    assert.ok(row.fullCoverageBps >= row.expectedBps && row.completeDataBps >= row.fullCoverageBps, row.domain + ' more evidence never lowers the result');
    assert.ok(row.completeDataBps <= row.ceilingBps || !row.trained);
    assert.ok(row.coverageBps >= 0 && row.coverageBps <= 10000);
  }
  const reasoning = limits.find(row => row.domain === 'reasoning')!;
  assert.equal(reasoning.relevantUnits, 0, 'the starter text has no reasoning examples');
  assert.equal(reasoning.limit, 'coverage');
  for (const domain of ['longContext', 'multimodal']) assert.equal(limits.find(row => row.domain === domain)!.limit, 'not-trained');
  // With complete, perfect data a trained skill reaches the engine target for this design.
  const conversation = limits.find(row => row.domain === 'conversation')!;
  assert.equal(conversation.completeDataBps, Math.min(conversation.targetBps, conversation.ceilingBps));
});

test('a single dataset contributes the whole gain, and a design choice contributes its own difference', () => {
  const game = prepared();
  const spec = structuredClone(DEFAULT_MODEL_DESIGN), options = customOptions(spec);
  const [only] = getDatasetContributions(game, game.playerCompanyId, options);
  const curve = getTrainingCurve(game, game.playerCompanyId, options);
  for (const domain of curve.domains) assert.equal(only.deltaBps[domain], (curve.points.at(-1)!.minimum[domain] ?? 0) - (curve.points[0].minimum[domain] ?? 0));
  assert.equal(only.name, game.slices.data.packets[CONTENT.starterData.id].name);

  const careful: ModelDesignSpec = { ...spec, customization: { version: 1, attention: 'standard', contextWindow: 'standard', precision: 'full', objective: 'agentic', behavior: 'balanced' } };
  const [objective, ...rest] = getDesignChoiceContributions(game, game.playerCompanyId, CONTENT.seedModel.id, [CONTENT.starterData.id], careful);
  assert.equal(rest.length, 0, 'only non-default choices are explained');
  assert.equal(objective.id, 'objective');
  const withChoice = getTrainingPreview(game, game.playerCompanyId, customOptions(careful));
  const without = getTrainingPreview(game, game.playerCompanyId, customOptions({ ...careful, customization: { ...careful.customization!, objective: 'generalist' } }));
  assert.equal(objective.deltaBps.tools, withChoice.capabilityRange.minimum.tools - without.capabilityRange.minimum.tools);
  assert.equal(objective.deltaBps.coding, withChoice.capabilityRange.minimum.coding - without.capabilityRange.minimum.coding);
});

test('rival benchmarks are the strongest released rival models the market already shows', () => {
  const imported = deserializeState(readFileSync(join(__dirname, 'fixtures/wave16-snapshot.json'), 'utf8'));
  assert.ok(imported.ok);
  const game = imported.state, benchmarks = getRivalBenchmarks(game);
  const published = getMarketView(game, CONTENT).rivals.flatMap(rival => rival.products);
  assert.ok(published.length > 0 && benchmarks.models > 0);
  for (const domain of ['conversation', 'documents', 'coding', 'tools'] as const)
    assert.equal(benchmarks.skills[domain]!.scoreBps, Math.max(...published.map(product => product.capabilityBps[domain])));
  assert.equal(benchmarks.reliability!.scoreBps, Math.max(...published.map(product => product.reliabilityBps)));
  const empty = getRivalBenchmarks(createInitialState(CONTENT));
  if (!empty.models) assert.equal(empty.skills.conversation, null);
});

test('training value and run checks are plain arithmetic on the plan', () => {
  const value = getTrainingValue({ conversation: 4000, documents: 3000, coding: 2000 }, { conversation: 5000, documents: 2500, coding: 2000 }, 50_000, 10 * U);
  assert.deepEqual(value, { gainedBps: 1000, lostBps: 500, skillsGained: 1, skillsLost: 1, feePerPointCents: 5000, workPerPoint: U });
  assert.equal(getTrainingValue({ conversation: 10 }, { conversation: 10 }, 100, U).feePerPointCents, null);
  const game = createInitialState(CONTENT);
  const checks = getTrainingRunChecks(game, game.playerCompanyId, { requiredMemory: 1000 * U, feeCents: 10 ** 12, preparationStaff: 0, fixedResult: false });
  const time = getTrainingTime(game, game.playerCompanyId, 24 * U), development = game.slices.compute.fleets[game.playerCompanyId].allocation.development;
  assert.equal(time.weeksNow, development ? Math.ceil(24 * U / development) : null);
  assert.equal(time.totalCU, getComputePools(game).reduce((sum, pool) => sum + pool.capacityCU, 0));
  assert.equal(time.weeksAllCompute, Math.ceil(24 * U / time.totalCU));
  assert.deepEqual(checks.map(check => [check.id, check.status]), [['admission', 'ok'], ['compute', game.slices.compute.fleets[game.playerCompanyId].allocation.development ? 'ok' : 'warning'], ['memory', 'warning'], ['cash', 'blocked'], ['result', 'warning']]);
});

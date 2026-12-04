import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { MODEL_EVALUATION_BATCH_LIMIT } from '../src/contracts/model-library';
import type { CommandPayload, GameState, DomainModule } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState, withdrawQueuedCommand } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { isPaidChallengeReport } from '../src/modules/model-challenges';
import { createPlayerOnlyState } from './fixtures/player-only';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const modelId = CONTENT.seedModel.id;
const basic = { modelId, suiteId: 'basic-conversation-1' } as const;
const expanded = { modelId, suiteId: 'expanded-capabilities-1' } as const;
const batch = { kind: 'queue_model_evaluations', evaluations: [basic, expanded] } satisfies CommandPayload;

function researchReady(prefix: string) {
  const lab = new NaturalBusinessCampaign(createPlayerOnlyState(), prefix);
  lab.founder('research');
  lab.queue({ kind: 'set_cloud_capacity', cu: 8 * U });
  lab.step();
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 4 * U });
  return lab.step().discover('R1');
}

function reload(state: GameState): GameState {
  const loaded = deserializeState(serializeState(state));
  assert.ok(loaded.ok, !loaded.ok ? loaded.error : undefined);
  return loaded.state;
}

test('an evaluation batch reserves one ordinary queue item and retains independent paid reports', () => {
  const lab = researchReady('evaluation-batch');
  const before = lab.state;
  const quote = previewCommand(before, batch);
  assert.equal(quote.accepted, true);
  assert.match(quote.summary, /2 model evaluations/);
  assert.equal(quote.upfrontCostCents, batch.evaluations.reduce((fee, pair) =>
    fee + previewCommand(before, { kind: 'evaluate_model', ...pair }).upfrontCostCents, 0));
  const batchId = lab.queue(batch);
  assert.equal(lab.state.queuedCommands.length, 1);
  assert.equal(lab.state.queuedCommands[0].reservedCents, quote.upfrontCostCents);
  assert.deepEqual(lab.state.slices.models.evaluationRuns, before.slices.models.evaluationRuns);
  assert.equal(previewCommand(lab.state, { kind: 'evaluate_model', modelId }).reason?.code, 'ALREADY_ACTIVE');
  assert.equal(previewCommand(lab.state, batch).reason?.code, 'ALREADY_ACTIVE');
  const conflict = submitCommand(lab.state, { kind: 'evaluate_model', ...basic }, CONTENT, batchId + ':evaluation:0');
  assert.equal(conflict.reason?.code, 'DUPLICATE_COMMAND');
  lab.state = reload(lab.state);
  lab.step();

  const admittedWeek = lab.week;
  const memberIds = batch.evaluations.map((_, index) => batchId + ':evaluation:' + index);
  const runIds = memberIds.map(id => 'evaluation-' + id);
  for (const memberId of memberIds) assert.deepEqual(lab.state.commandReceipts[memberId], {
    id: memberId, status: 'accepted', week: admittedWeek,
  });
  lab.until(state => runIds.every(id => state.slices.models.evaluationRuns[id].status === 'complete'), 12, 'each test has its own report');
  for (const [index, pair] of batch.evaluations.entries()) {
    const run = lab.state.slices.models.evaluationRuns[runIds[index]];
    const report = lab.state.slices.models.reports[run.reportId!];
    assert.equal(run.modelId, pair.modelId);
    assert.equal(run.suiteId, pair.suiteId);
    assert.equal(report.suiteId, pair.suiteId);
    assert.ok(isPaidChallengeReport(lab.state, report, lab.week));
  }
  assert.deepEqual(validateState(reload(lab.state)), []);
});

test('duplicates and research gates reject the entire batch and withdrawal releases all selected pairs', () => {
  const fresh = createPlayerOnlyState();
  const gated = submitCommand(fresh, batch);
  assert.equal(gated.accepted, false);
  assert.equal(gated.state, fresh);
  assert.match(gated.reason?.message ?? '', /Expanded capabilities.*Complete R1/);
  assert.equal(previewCommand(fresh, { ...batch, evaluations: [basic, basic] }).reason?.code, 'INVALID_COMMAND');
  assert.equal(previewCommand(fresh, { ...batch, evaluations: [] }).reason?.code, 'INVALID_COMMAND');
  const tooMany = Array.from({ length: MODEL_EVALUATION_BATCH_LIMIT + 1 }, (_, index) => ({ ...basic, modelId: 'checkpoint-' + index }));
  assert.equal(previewCommand(fresh, { ...batch, evaluations: tooMany }).reason?.code, 'INVALID_COMMAND');
  const lab = researchReady('withdraw-evaluation-batch');

  const single = lab.queue({ kind: 'evaluate_model', ...expanded });
  assert.equal(previewCommand(lab.state, batch).reason?.code, 'ALREADY_ACTIVE');
  const withdrawal = withdrawQueuedCommand(lab.state, single);
  assert.ok(withdrawal.accepted);
  lab.state = withdrawal.state;
  const batchId = lab.queue(batch);
  const withdrewBatch = withdrawQueuedCommand(lab.state, batchId);
  assert.ok(withdrewBatch.accepted);
  assert.equal(withdrewBatch.state.queuedCommands.length, 0);
  assert.ok(previewCommand(withdrewBatch.state, batch).accepted);
  assert.equal(withdrewBatch.state.commandReceipts[batchId].reason?.code, 'WITHDRAWN');
  assert.deepEqual(withdrewBatch.state.slices.models.evaluationRuns, {});
});

test('a later member failure rolls back every job and member receipt at commit', () => {
  const lab = researchReady('evaluation-rollback');
  const batchId = lab.queue(batch);
  const modules = createDefaultModules(CONTENT).map((module): DomainModule => module.id !== 'lab' ? module : {
    ...module,
    applyCommand(state, command, content) {
      if (command.payload.kind === 'evaluate_model' && command.payload.suiteId === expanded.suiteId) {
        throw new Error('Evaluation failed when applying its saved configuration.');
      }
      return module.applyCommand!(state, command, content);
    },
  });
  const tick = advanceWeek(lab.state, CONTENT, modules);
  assert.ok(tick.accepted, tick.reason?.message);
  assert.equal(tick.state.commandReceipts[batchId].status, 'rejected');
  assert.match(tick.state.commandReceipts[batchId].reason?.message ?? '', /applying its saved configuration/);
  assert.equal(tick.state.commandReceipts[batchId + ':evaluation:0'], undefined);
  assert.equal(tick.state.commandReceipts[batchId + ':evaluation:1'], undefined);
  assert.deepEqual(tick.state.slices.models.evaluationRuns, {});
  assert.equal(tick.recovered, undefined);
});

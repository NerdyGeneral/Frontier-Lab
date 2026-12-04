import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { labCancellationFactId } from '../src/core/lab-cancellation-validation';
import { deserializeState, serializeState } from '../src/core/snapshot';

const trainingId = 'training-archive-alpha13-command-7';
const curationId = 'preparation-archive-alpha13-command-8';
const prepId = 'preparation-archive-alpha13-command-9';

function read(raw: string) {
  const result = deserializeState(raw);
  assert.ok(result.ok, result.ok ? undefined : result.error);
  return result.state;
}
function fixture(file: string) {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  return read(readFileSync(join(directory, file), 'utf8'));
}
function queue(state: GameState, payload: CommandPayload, id: string) {
  const result = submitCommand(state, payload, CONTENT, id);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}
function week(state: GameState) {
  const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  for (const command of state.queuedCommands.filter(row => row.companyId === state.playerCompanyId))
    assert.equal(tick.state.commandReceipts[command.id]?.status, 'accepted', tick.state.commandReceipts[command.id]?.reason?.message);
  return tick.state;
}
const cancel = (jobId: string) => ({ kind: 'cancel_lab_job', jobId } as const);
const resume = (jobId: string) => ({ kind: 'set_job_paused', jobId, paused: false } as const);

function proof(state: GameState, jobId: string, commandId: string) {
  const id = labCancellationFactId(jobId, commandId);
  assert.equal(state.slices.company.postedFacts[id], true);
  assert.equal(state.slices.company.ledger.find(entry => entry.id === id)?.amountCents, 0);
  assert.ok(!state.slices.compute.fleets[state.playerCompanyId].lastGrants.some(grant => grant.requestId === `${jobId}:work` || grant.requestId === `sandbox-work:${jobId}`));
}

test('paid preparation and curation cancel at the boundary and preserve the original and derivative history', () => {
  let state = week(fixture('alpha13-dataset-archival.json'));
  const preparation = state.slices.data.preparationJobs[prepId], curation = state.slices.data.preparationJobs[curationId];
  assert.equal(preparation.status, 'running');
  assert.equal(curation.status, 'running');
  const corpus = state.slices.data.packets[curation.packetId];
  const quote = previewCommand(state, cancel(prepId));
  assert.ok(quote.accepted, quote.reason?.message);
  assert.equal(quote.upfrontCostCents, 0);
  state = queue(state, cancel(prepId), 'cancel-data-prep');
  assert.equal(previewCommand(state, cancel(prepId)).reason?.code, 'ALREADY_ACTIVE');
  state = week(queue(state, cancel(curationId), 'cancel-curation'));
  for (const [previous, commandId] of [[preparation, 'cancel-data-prep'], [curation, 'cancel-curation']] as const) {
    assert.deepEqual(state.slices.data.preparationJobs[previous.id], { ...previous, status: 'cancelled', lastProgress: 0,
      lastBottleneck: 'Cancelled by you.', cancellation: { commandId, week: state.week } });
    assert.match(previewCommand(state, resume(previous.id)).reason?.message ?? '', /cancelled/);
    proof(state, previous.id, commandId);
  }
  assert.deepEqual(state.slices.data.packets[corpus.id], corpus);
  assert.match(previewCommand(state, { kind: 'prepare_data', packetId: corpus.id }).reason?.message ?? '', /revision.*cancelled/i);
  assert.equal(state.slices.data.packets[preparation.packetId].prepared, false);
  const saved = read(serializeState(state));
  assert.deepEqual(saved, state);
  const forged = structuredClone(state);
  forged.slices.data.preparationJobs[prepId].cancellation!.commandId = 'cancel-curation';
  assert.match(validateState(forged)[0]?.message ?? '', /cancellation.*receipt/i);
  state = queue(state, { kind: 'prepare_data', packetId: preparation.packetId }, 'prepare-again');
  state = week(queue(state, { kind: 'curate_data', packetId: curation.sourcePacketId! }, 'curate-again'));
  assert.equal(state.slices.data.preparationJobs['preparation-prepare-again'].packetId, preparation.packetId);
  assert.equal(state.slices.data.preparationJobs['preparation-curate-again'].packetId, 'curated-curate-again');
  assert.equal(state.slices.data.preparationJobs[curationId].status, 'cancelled');
});

test('cancelling paid training retains its checkpoint and allows the same deterministic training and evaluation again', () => {
  let state = fixture('alpha13-dataset-archival.json');
  const run = () => state.slices.models.trainingRuns[trainingId];
  for (let weeks = 0; !run().checkpointModelId && weeks < 14; weeks++) state = week(state);
  const prior = run(), checkpointId = prior.checkpointModelId;
  assert.ok(checkpointId && prior.status === 'running');
  const checkpoint = state.slices.models.versions[checkpointId];
  const fleet = state.slices.compute.fleets[state.playerCompanyId];
  const testPayload = { kind: 'evaluate_model', modelId: checkpointId, suiteId: 'basic-conversation-1' } as const;
  state = queue(state, { kind: 'allocate_compute', ...fleet.allocation, development: U / 4 }, 'reduce-evaluation-capacity');
  state = week(queue(state, testPayload, 'unfinished-eval'));
  const before = run(), evaluation = state.slices.models.evaluationRuns['evaluation-unfinished-eval'];
  assert.equal(evaluation.status, 'running');
  assert.ok(evaluation.completedWork < evaluation.requiredWork);
  state = queue(state, cancel(trainingId), 'cancel-training');
  state = week(queue(state, cancel(evaluation.id), 'cancel-evaluation'));
  assert.equal(run().status, 'cancelled');
  assert.equal(run().completedWork, before.completedWork);
  assert.equal(run().physicalWork, before.physicalWork);
  assert.deepEqual(run().plan, before.plan);
  assert.deepEqual(state.slices.models.versions[checkpointId], checkpoint);
  assert.equal(state.slices.models.versions[run().outputModelId], undefined);
  const storedEval = state.slices.models.evaluationRuns[evaluation.id];
  assert.equal(storedEval.status, 'cancelled');
  assert.equal(storedEval.completedWork, evaluation.completedWork);
  assert.equal(storedEval.completedStaff, evaluation.completedStaff);
  assert.equal(storedEval.reportId, null);
  assert.match(previewCommand(state, resume(trainingId)).reason?.message ?? '', /cancelled/);
  proof(state, trainingId, 'cancel-training');
  proof(state, evaluation.id, 'cancel-evaluation');
  const retry = { kind: 'start_training', baseModelId: before.baseModelId, packetId: before.packetId, recipeId: before.recipeId } as const;
  state = queue(state, retry, 'repeat-training');
  state = week(queue(state, testPayload, 'repeat-evaluation'));
  const retrained = state.slices.models.trainingRuns['training-repeat-training'];
  assert.equal(retrained.plan?.identity, before.plan?.identity);
  assert.deepEqual(retrained.plan?.savedAdjustments, before.plan?.savedAdjustments);
  assert.ok(state.slices.models.evaluationRuns['evaluation-repeat-evaluation']);
  assert.deepEqual(read(serializeState(state)), state);
});

test('a cancelled Sandbox run keeps its paid history and consumes its exact attempt', () => {
  let state = fixture('act-iii-complete.json');
  const payload = { kind: 'start_sandbox_run', modelId: 'model-expansion11-budget-command-271', environmentId: 'factory', reviewLevel: 1 } as const;
  const fleet = state.slices.compute.fleets[state.playerCompanyId];
  state = queue(state, { kind: 'allocate_compute', ...fleet.allocation, development: U / 4 }, 'reduce-sandbox-capacity');
  state = week(queue(state, payload, 'sandbox-paid-before-cancel'));
  const id = 'sandbox:sandbox-paid-before-cancel', run = state.slices.models.sandboxRuns![id];
  assert.equal(run.status, 'running');
  assert.ok(run.completedWorkCUw < run.requiredWorkCUw);
  state = week(queue(state, cancel(id), 'cancel-sandbox'));
  assert.deepEqual(state.slices.models.sandboxRuns![id], { ...run, status: 'cancelled', cancellation: { commandId: 'cancel-sandbox', week: state.week } });
  assert.equal(state.slices.company.ledger.find(entry => entry.id === run.feeFactId)?.paidCents, run.feeCents);
  assert.equal(previewCommand(state, payload).reason?.code, 'ALREADY_ACTIVE');
  assert.match(previewCommand(state, { kind: 'set_sandbox_run_paused', runId: id, paused: false }).reason?.message ?? '', /cancelled/);
  assert.equal(previewCommand(state, { kind: 'export_sandbox_dataset', runId: id }).accepted, false);
  proof(state, id, 'cancel-sandbox');
  assert.deepEqual(read(serializeState(state)), state);
});

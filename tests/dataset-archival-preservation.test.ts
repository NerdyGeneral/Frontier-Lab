import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE, type CommandPayload, type DataPacket, type GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';

const originalId = 'starter-public';
const curatedId = 'curated-archive-alpha13-command-5';
const trainingId = 'training-archive-alpha13-command-7';
const nextCurationId = 'curated-archive-alpha13-command-8';
const curationJobId = 'preparation-archive-alpha13-command-8';
const preparationOrderId = 'archive-alpha13-command-9';
const preparationJobId = 'preparation-archive-alpha13-command-9';
const documentsId = 'data-company-player-specialist-documents-1';

/** Released alpha.13 (9eafa9f), Week 14. Ordinary garage commands prepared the
 * starter sample, earned R1/R2, curated the sample and bought the Documents pack.
 * Training and a second curation are running. Documents preparation is queued. */
function loadFixture() {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  return load(readFileSync(join(directory, 'alpha13-dataset-archival.json'), 'utf8'));
}

function load(raw: string) {
  const result = deserializeState(raw);
  assert.ok(result.ok, result.ok ? undefined : result.error);
  return result.state;
}

function archive(packetId: string, archived = true): CommandPayload {
  return { kind: 'set_dataset_archived', packetId, archived };
}

function submit(state: GameState, payload: CommandPayload, id: string) {
  const result = submitCommand(state, payload, CONTENT, id);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

function advance(state: GameState) {
  const tick = advanceWeek(state);
  assert.ok(tick.accepted, tick.reason?.message);
  assert.equal(tick.recovered, undefined, tick.recovered?.cause.message);
  for (const order of state.queuedCommands.filter(command => command.companyId === state.playerCompanyId)) {
    assert.equal(tick.state.commandReceipts[order.id]?.status, 'accepted', tick.state.commandReceipts[order.id]?.reason?.message);
  }
  return tick.state;
}

function originalPacket(packet: DataPacket) {
  const record = { ...packet };
  delete record.archived;
  return record;
}

function ownedData(state: GameState) {
  const packets = Object.entries(state.slices.data.packets).filter(([, packet]) => (packet.companyId ?? state.playerCompanyId) === state.playerCompanyId);
  const jobs = Object.entries(state.slices.data.preparationJobs).filter(([, job]) => job.companyId === state.playerCompanyId);
  return { packets: Object.fromEntries(packets.map(([id, packet]) => [id, originalPacket(packet)])), preparationJobs: Object.fromEntries(jobs) };
}

test('archiving a released save preserves its exact data, accepted queue and in-flight results, and restoring enables new work', () => {
  let state = loadFixture();
  assert.equal(state.week, 14);
  assert.equal(canonicalStateHash(ownedData(state)), '2052f220');
  assert.equal(canonicalStateHash(state.slices.models.trainingRuns[trainingId].plan), '5a1e1ffb');
  assert.equal(canonicalStateHash(state.queuedCommands.find(command => command.id === preparationOrderId)), 'dedd4ec9');
  const original = state.slices.data.packets[originalId], curated = state.slices.data.packets[curatedId];
  assert.ok(original.prepared && curated.prepared);
  assert.ok(!Object.hasOwn(original, 'archived') && !Object.hasOwn(curated, 'archived'));
  assert.equal(curated.parentPacketId, original.id);
  assert.deepEqual(curated.sourceIds, [original.id]);
  assert.equal(state.slices.data.preparationJobs[curationJobId].status, 'running');
  assert.equal(state.slices.models.trainingRuns[trainingId].status, 'running');

  const blocked = submitCommand(state, archive(documentsId), CONTENT, 'archive-before-queued-preparation');
  assert.equal(blocked.accepted, false);
  assert.match(blocked.reason?.message ?? '', /queued work/);
  assert.deepEqual(blocked.state.queuedCommands, state.queuedCommands);
  const quote = previewCommand(state, archive(curatedId));
  assert.ok(quote.accepted, quote.reason?.message);
  assert.equal(quote.upfrontCostCents, 0);

  const futureTraining = { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: curatedId, recipeId: 'document-adaptation' } as const;
  state = submit(state, archive(curatedId), 'archive-running-curated-source');
  assert.match(previewCommand(state, futureTraining).reason?.message ?? '', /restore|queued archive/i);
  state = submit(state, archive(originalId), 'archive-prepared-original');
  state = advance(state);
  assert.deepEqual(state.slices.data.packets[curatedId], { ...curated, archived: true });
  assert.deepEqual(state.slices.data.packets[originalId], { ...original, archived: true });
  assert.equal(state.slices.data.preparationJobs[preparationJobId].status, 'running');
  assert.equal(canonicalStateHash(state.commandReceipts[preparationOrderId]), '72259ace');
  assert.equal(canonicalStateHash(state.slices.models.trainingRuns[trainingId].plan), '5a1e1ffb');

  state = submit(state, archive(documentsId), 'archive-already-funded-preparation');
  state = advance(state);
  assert.equal(state.slices.data.packets[documentsId].archived, true);
  assert.equal(previewCommand(state, { kind: 'buy_data', catalogId: 'specialist-documents-1' }).reason?.code, 'NO_IMPROVEMENT');
  assert.deepEqual(load(serializeState(state)), state);
  while (state.week < 30) state = advance(state);

  const training = state.slices.models.trainingRuns[trainingId], result = state.slices.models.versions[training.outputModelId];
  assert.equal(training.status, 'complete');
  assert.deepEqual(result.capabilityBps, { conversation: 4900, documents: 3063, coding: 2000, tools: 2090 });
  assert.equal(canonicalStateHash(training), '958ac454');
  assert.equal(canonicalStateHash(result), 'cddf52d0');
  assert.equal(canonicalStateHash(ownedData(state)), '03cf7bbe');
  assert.equal(state.slices.company.companies[state.playerCompanyId].cashCents, 800_000);
  assert.equal(state.slices.data.preparationJobs[preparationJobId].status, 'complete');
  assert.equal(state.slices.data.preparationJobs[curationJobId].status, 'complete');
  assert.equal(state.slices.data.packets[nextCurationId].parentPacketId, curatedId);
  assert.equal(state.slices.data.packets[nextCurationId].archived, undefined);
  assert.equal(state.slices.data.packets[documentsId].prepared, true);
  assert.match(previewCommand(state, futureTraining).reason?.message ?? '', /restore/i);

  state = load(serializeState(state));
  state = submit(state, archive(curatedId, false), 'restore-curated');
  state = submit(state, archive(originalId, false), 'restore-original');
  state = submit(state, archive(documentsId, false), 'restore-documents');
  assert.match(previewCommand(state, futureTraining).reason?.message ?? '', /restore/i);
  state = advance(state);
  assert.deepEqual(state.slices.data.packets[curatedId], curated);
  assert.deepEqual(state.slices.data.packets[originalId], original);
  assert.ok(!Object.hasOwn(state.slices.data.packets[documentsId], 'archived'));
  assert.equal(canonicalStateHash(ownedData(state)), '03cf7bbe');
  state = submit(state, futureTraining, 'train-with-restored-data');
  state = advance(state);
  assert.equal(state.slices.models.trainingRuns['training-train-with-restored-data'].packetId, curatedId);
  assert.deepEqual(validateState(state), []);
});

test('archive admission rejects malformed choices and save import rejects noncanonical archive flags', () => {
  const state = loadFixture();
  for (const malformed of [{ ...archive(originalId), archived: 'yes' }, { ...archive(originalId), erase: true }]) {
    const payload = malformed as unknown as CommandPayload;
    assert.equal(previewCommand(state, payload).reason?.code, 'INVALID_COMMAND');
    assert.equal(submitCommand(state, payload).reason?.code, 'INVALID_COMMAND');
  }
  assert.equal(previewCommand(state, archive('missing-corpus')).reason?.code, 'NOT_READY');
  const foreign = Object.values(state.slices.data.packets).find(packet => packet.companyId && packet.companyId !== state.playerCompanyId);
  assert.ok(foreign);
  assert.equal(previewCommand(state, archive(foreign.id)).reason?.code, 'NOT_READY');
  for (const invalid of [false, null, 'true']) {
    const forged = structuredClone(state);
    Object.assign(forged.slices.data.packets[originalId], { archived: invalid });
    const validHeader = { format: 'frontier-lab', schemaVersion: forged.schemaVersion, contentVersion: forged.contentVersion };
    const decoded = deserializeState(JSON.stringify({ ...validHeader, state: forged, checksum: canonicalStateHash(forged) }));
    assert.equal(decoded.ok, false);
    assert.match(decoded.ok ? '' : decoded.error, /archival must be true or omitted/i);
  }
});

test('curation directs the player to the usable prepared revision before asking to restore an older match', () => {
  let state = loadFixture();
  const action = { kind: 'curate_data', packetId: originalId } as const;
  const original = state.slices.data.packets[originalId];
  const first = state.slices.data.packets[curatedId], next = state.slices.data.packets[nextCurationId];
  assert.deepEqual([original.qualityBps, first.qualityBps, next.qualityBps], [8000, 9000, 9500]);
  assert.equal(first.prepared, true);
  assert.equal(next.prepared, false);
  assert.deepEqual(previewCommand(state, action).reason, { code: 'NO_IMPROVEMENT', message: `${first.name} is already prepared and meets the target quality.` });

  state = submit(state, archive(curatedId), 'archive-shallower-curation');
  assert.deepEqual(previewCommand(state, action).reason, { code: 'ALREADY_ACTIVE', message: `Finish preparing ${next.name} to use it.` });
  for (let week = 0; week < 10 && !state.slices.data.packets[nextCurationId].prepared; week++) state = advance(state);
  assert.equal(state.slices.data.packets[curatedId].archived, true);
  assert.equal(state.slices.data.packets[nextCurationId].prepared, true);
  const duplicate = submitCommand(state, action);
  assert.equal(duplicate.accepted, false);
  assert.deepEqual(duplicate.reason, { code: 'NO_IMPROVEMENT', message: `${next.name} is already prepared and meets the target quality.` });
  assert.deepEqual(duplicate.state, state);

  state = submit(state, archive(nextCurationId), 'archive-final-curation');
  assert.deepEqual(previewCommand(state, action).reason, { code: 'NO_IMPROVEMENT', message: `Withdraw the scheduled archive for ${next.name} to use it again.` });
  state = load(serializeState(advance(state)));
  assert.deepEqual(previewCommand(state, action).reason, { code: 'NO_IMPROVEMENT', message: `Restore ${next.name} from Archived datasets to use it again.` });
});

test('a paused paid run resumes from its frozen evidence after its dataset is archived', () => {
  let state = loadFixture(), control = loadFixture();
  const funded = state.slices.models.trainingRuns[trainingId];
  const pause = { kind: 'set_job_paused', jobId: trainingId, paused: true } as const;
  state = advance(submit(state, pause, 'pause-before-archive'));
  control = advance(submit(control, pause, 'pause-before-archive'));
  assert.equal(state.slices.models.trainingRuns[trainingId].completedWork, funded.completedWork);
  state = advance(submit(state, archive(curatedId), 'archive-while-training-paused'));
  control = advance(control);
  state = load(serializeState(state));
  assert.equal(state.slices.models.trainingRuns[trainingId].status, 'paused');
  assert.equal(state.slices.data.packets[curatedId].archived, true);
  const resume = { kind: 'set_job_paused', jobId: trainingId, paused: false } as const;
  state = advance(submit(state, resume, 'resume-after-archive'));
  control = advance(submit(control, resume, 'resume-after-archive'));
  assert.equal(state.slices.models.trainingRuns[trainingId].status, 'running');
  // The ordinary data jobs use the shared founder budget through Week 18.
  while (state.week < 19) {
    state = advance(state);
    control = advance(control);
  }
  const resumed = state.slices.models.trainingRuns[trainingId];
  assert.equal(resumed.completedWork, RESOURCE_SCALE);
  assert.deepEqual(resumed, control.slices.models.trainingRuns[trainingId]);
  assert.deepEqual(resumed.evidence, funded.evidence);
  assert.deepEqual(resumed.plan, funded.plan);
});

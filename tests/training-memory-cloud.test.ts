import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, createInitialState, previewCommand, submitCommand } from '../src/core/engine';
import { deserializeState } from '../src/core/snapshot';
import { getTrainingPreview } from '../src/modules/lab-planner';
import { getTrainingCloudUpgrade } from '../src/modules/training-memory-cloud';
import { getTrainingReadiness } from '../src/modules/training-readiness';

const starter = { baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id };

test('training cloud rent uses one pool, the ordinary quote, and a paid next-week change', () => {
  const state = createInitialState(), owner = state.playerCompanyId;
  const draft = { ...getTrainingPreview(state, owner, starter).placement, requiredMemoryMU: 10 * U };
  const before = canonicalStateHash(state);
  const readiness = getTrainingReadiness(state, owner, draft);
  assert.equal(readiness.memoryShortfallMU, 2 * U);
  const upgrade = getTrainingCloudUpgrade(state, draft, readiness);
  assert.ok(upgrade?.kind === 'offer');
  assert.deepEqual(upgrade.payload, { kind: 'set_cloud_capacity', cu: 5 * U });
  assert.equal(upgrade.additionalMemoryMU, 2 * U);
  assert.equal(upgrade.projectedFreeMU, 10 * U);
  assert.equal(canonicalStateHash(state), before);

  const quote = previewCommand(state, upgrade.payload);
  assert.ok(quote.accepted, quote.reason?.message);
  assert.equal(quote.upfrontCostCents, 0);
  assert.equal(quote.weeklyCostDeltaCents, 20_000);
  const queued = submitCommand(state, upgrade.payload, CONTENT, 'memory-rental');
  assert.ok(queued.accepted, queued.reason?.message);
  assert.deepEqual(getTrainingCloudUpgrade(queued.state, draft, readiness), { kind: 'pending' });
  const next = advanceWeek(queued.state, CONTENT, undefined, { recover: false });
  assert.ok(next.accepted, next.reason?.message);
  assert.equal(next.state.commandReceipts['memory-rental'].status, 'accepted');
  assert.equal(next.state.slices.compute.fleets[owner].cloudCU, 5 * U);
  assert.deepEqual(next.state.slices.compute.fleets[owner].allocation, state.slices.compute.fleets[owner].allocation);
  assert.equal(getTrainingReadiness(next.state, owner, draft).largestCompatibleFreeMU, 10 * U);
  assert.equal(next.state.slices.company.ledger.find(entry => entry.companyId === owner && entry.sourceId === 'general-cloud-reservation')?.paidCents, 100_000);
});

test('a published save gets a reservation that includes the serving memory already in use', () => {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const loaded = deserializeState(readFileSync(join(directory, 'wave9-snapshot.json'), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  const state = loaded.state, owner = state.playerCompanyId;
  const draft = { ...getTrainingPreview(state, owner, starter).placement, requiredMemoryMU: 100 * U };
  const upgrade = getTrainingCloudUpgrade(state, draft, getTrainingReadiness(state, owner, draft));
  assert.ok(upgrade?.kind === 'offer');
  assert.equal(upgrade.payload.cu, 58 * U);
  assert.equal(upgrade.projectedFreeMU, 101_750_000_000);
  assert.equal(upgrade.additionalMemoryMU, 4 * U);
  const sparse = { ...draft, hints: { ...draft.hints, modelArchitecture: 'sparse' as const, requiresFastFabric: true } };
  assert.equal(getTrainingCloudUpgrade(state, sparse, getTrainingReadiness(state, owner, sparse)), null);
  const oversized = { ...draft, requiredMemoryMU: 300 * U };
  assert.deepEqual(getTrainingCloudUpgrade(state, oversized, getTrainingReadiness(state, owner, oversized)), { kind: 'limit' });
});

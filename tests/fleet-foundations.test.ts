import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { SLICE_KEYS, type DomainSlices } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { migrateState } from '../src/core/migrations';
import { deserializeState, serializeState } from '../src/core/snapshot';

const EMPTY_FLEET = { assignments: {}, receipts: {}, incidents: {}, automationLog: [], archive: [] };

test('Fleet has one owner between Compute and Lab and contributes no work before slot actions exist', () => {
  const modules = createDefaultModules(CONTENT);
  const owners = modules.flatMap(module => module.owns);
  assert.deepEqual([...owners].sort(), [...SLICE_KEYS].sort());
  assert.deepEqual(modules.slice(1, 5).map(module => module.id), ['compute', 'fleet', 'lab', 'research']);
  const first = createInitialState(), second = createInitialState();
  assert.deepEqual(first.slices.fleet, EMPTY_FLEET);
  assert.notEqual(first.slices.fleet.assignments, second.slices.fleet.assignments);
  const tick = advanceWeek(first);
  assert.equal(tick.state.week, 1);
  assert.deepEqual(tick.state.slices.fleet, EMPTY_FLEET);
});

test('alpha.10 migration adds Fleet without changing a queued action or the rest of the save', () => {
  const original = submitCommand(createInitialState(), { kind: 'prepare_data', packetId: CONTENT.starterData.id }).state;
  assert.equal(original.queuedCommands.length, 1);
  const historical = structuredClone(original);
  historical.contentVersion = historical.buildVersion = '1.0.0-alpha.10';
  delete (historical.slices as Partial<DomainSlices>).fleet;
  const before = canonicalStateHash(historical);
  const migrated = migrateState(historical, CONTENT.version, CONTENT.buildVersion);
  assert.ok(migrated.ok);
  assert.equal(migrated.migratedFrom, '1.0.0-alpha.10');
  assert.deepEqual(migrated.state, original);
  assert.equal(canonicalStateHash(historical), before);

  const loaded = deserializeState(JSON.stringify({ format: 'frontier-lab', contentVersion: historical.contentVersion,
    schemaVersion: historical.schemaVersion, checksum: before, state: historical }));
  assert.ok(loaded.ok);
  assert.equal(loaded.migratedFrom, historical.contentVersion);
  assert.deepEqual(deserializeState(serializeState(loaded.state)), { ok: true, state: original });
  assert.deepEqual(advanceWeek(loaded.state), advanceWeek(original));
});

test('current saves require the exact empty Fleet collections and reject fabricated records', () => {
  const missing = createInitialState();
  delete (missing.slices as Partial<DomainSlices>).fleet;
  assert.match(validateState(missing)[0]?.message ?? '', /Domain slices are missing or unknown/);

  const malformed = createInitialState();
  Object.assign(malformed.slices.fleet, { receipts: [] });
  assert.match(validateState(malformed)[0]?.message ?? '', /Fleet receipts must be an empty record/);

  const injected = createInitialState();
  Object.assign(injected.slices.fleet.assignments, { fabricated: {} });
  assert.match(validateState(injected)[0]?.message ?? '', /Fleet assignments must be an empty record/);
});

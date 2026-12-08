import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { CONTENT } from '../src/content/catalog';
import { createInitialState, advanceWeek, validateState } from '../src/core/engine';
import { canonicalStateHash } from '../src/core/canonical';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { deserializePortableSave, serializePortableSave } from '../src/persistence/portable-save';
import type { ModelWorkspaceData } from '../src/persistence/model-workspace';
import type { GameState } from '../src/contracts/types';
import { readBrowserSnapshotWithBytes, writeBrowserSnapshotWithBytes, readBrowserRecovery } from '../src/persistence/wave0-browser';

const workspace: ModelWorkspaceData = { manual: null, delegated: null,
  developmentGoal: { kind: 'purpose', id: 'coding' },
  blueprints: [{ id: 'coding-blueprint', name: 'Coding starter', suiteId: 'basic-conversation-1',
    objective: { kind: 'purpose', id: 'coding' },
    training: { kind: 'start_training', baseModelId: 'seed-0', packetId: CONTENT.starterData.id, recipeId: 'compact-conversation-adaptation', profile: 'stable' } }],
};

test('portable export restores exact game, objectives and blueprints without authorizing work', () => {
  const game = createInitialState(CONTENT);
  const raw = serializePortableSave(game, workspace);
  const restored = deserializePortableSave(raw);
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state, game);
  assert.deepEqual(restored.workspace, workspace);
  assert.equal(restored.state.queuedCommands.length, 0);
  restored.workspace!.blueprints[0].name = 'Independent copy';
  assert.equal(workspace.blueprints[0].name, 'Coding starter');
  const legacy = deserializePortableSave(serializeState(game));
  assert.ok(legacy.ok); assert.equal(legacy.workspace, undefined);
});

test('portable import rejects changed checksums, extra workspace authority, and malformed drafts', () => {
  const game = createInitialState(CONTENT);
  const clean = JSON.parse(serializePortableSave(game, workspace));
  const changed = structuredClone(clean); changed.workspace.blueprints[0].name = 'Tampered';
  assert.equal(deserializePortableSave(JSON.stringify(changed)).ok, false);
  // Loosely typed on purpose: these mutations forge fields a real save could never hold.
  type PortableSaveDraft = { workspace: { queuedCommands: unknown[]; delegated: unknown; blueprints: { id: string; training: Record<string, unknown> }[] } };
  for (const mutation of [
    (value: PortableSaveDraft) => { value.workspace.queuedCommands = [{ kind: 'start_training' }]; },
    (value: PortableSaveDraft) => { value.workspace.blueprints.push(...Array(13).fill(value.workspace.blueprints[0])); },
    (value: PortableSaveDraft) => { value.workspace.blueprints.push(structuredClone(value.workspace.blueprints[0])); },
    (value: PortableSaveDraft) => { value.workspace.blueprints[0].training.reservedCents = 0; },
    (value: PortableSaveDraft) => { value.workspace.blueprints[0].training.kind = 'buy_data'; },
    (value: PortableSaveDraft) => { value.workspace.delegated = { kind: 'start_development_plan' }; },
  ]) {
    const bad = structuredClone(clean); mutation(bad);
    bad.checksum = canonicalStateHash({ snapshot: bad.snapshot, workspace: bad.workspace });
    assert.equal(deserializePortableSave(JSON.stringify(bad)).ok, false);
  }
});

test('portable import drops a well-formed draft whose option no longer exists and keeps the rest', () => {
  // Rule from "Drop stale planning drafts instead of refusing a portable save": an option a
  // later balance change removed leaves the draft out; the game and other drafts load as saved.
  const game = createInitialState(CONTENT);
  const second = { ...structuredClone(workspace.blueprints[0]), id: 'second-blueprint', name: 'Second starter' };
  const clean = JSON.parse(serializePortableSave(game, { ...workspace, blueprints: [workspace.blueprints[0], second] }));
  const stale = structuredClone(clean); stale.workspace.blueprints[0].training.profile = 'retired-profile';
  stale.checksum = canonicalStateHash({ snapshot: stale.snapshot, workspace: stale.workspace });
  const restored = deserializePortableSave(JSON.stringify(stale));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state, game);
  assert.deepEqual(restored.workspace!.blueprints, [second]);
  assert.deepEqual(restored.workspace!.developmentGoal, workspace.developmentGoal);
  assert.equal(restored.state.queuedCommands.length, 0, 'A dropped draft authorizes nothing.');
});

// Captured by the paid 0.37 release scenario before this implementation. Gzip
// wraps the exact original bytes; no records were synthesized with new rules.
const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
const raw037 = readFileSync(join(directory, 'connected-037-paid-published.json'), 'utf8');
const compressed = JSON.parse(raw037);
const originalEnvelope = JSON.parse(gunzipSync(Buffer.from(compressed.payload, 'base64')).toString());
const original: GameState = originalEnvelope.state;

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalStateHash, createInitialState, deserializeState, serializeState, validateState, MAX_SNAPSHOT_BYTES } from '../src/core/index';
import {
  browserRecoveryOptions, readBrowserRecovery,
  readBrowserSnapshot, writeBrowserSnapshot,
} from '../src/persistence/wave0-browser';

const PRIMARY = 'frontier-lab.wave0.snapshot';
const ORIGINAL = 'frontier-lab.wave0.original';
const ORIGINAL_WAVE1 = 'frontier-lab.wave1.original';
const ORIGINAL_WAVE2 = 'frontier-lab.wave2.original';
const ORIGINAL_WAVE3 = 'frontier-lab.wave3.original';
const ORIGINAL_WAVE4 = 'frontier-lab.wave4.original';
const ORIGINAL_WAVE5 = 'frontier-lab.wave5.original';
const ORIGINAL_WAVE6 = 'frontier-lab.wave6.original';
const ORIGINAL_WAVE7 = 'frontier-lab.wave7.original';
const ORIGINAL_WAVE8 = 'frontier-lab.wave8.original';
const ORIGINAL_WAVE9 = 'frontier-lab.wave9.original';
const ORIGINAL_WAVE10 = 'frontier-lab.wave10.original';
const ORIGINAL_WAVE11 = 'frontier-lab.wave11.original';
const ORIGINAL_WAVE12 = 'frontier-lab.wave12.original';
const ORIGINAL_WAVE13 = 'frontier-lab.wave13.original';
const ORIGINAL_WAVE14 = 'frontier-lab.wave14.original';
const PREVIOUS = 'frontier-lab.previous.snapshot';
const legacyRaw = readFileSync(join(__dirname, 'fixtures/wave0-snapshot.json'), 'utf8');
const wave1Raw = readFileSync(join(__dirname, 'fixtures/wave1-snapshot.json'), 'utf8');
const wave2Raw = readFileSync(join(__dirname, 'fixtures/wave2-snapshot.json'), 'utf8');
const wave3Raw = readFileSync(join(__dirname, 'fixtures/wave3-snapshot.json'), 'utf8');
const wave4Raw = readFileSync(join(__dirname, 'fixtures/wave4-snapshot.json'), 'utf8');
const wave5Raw = readFileSync(join(__dirname, 'fixtures/wave5-snapshot.json'), 'utf8');

const wave6Raw = readFileSync(join(__dirname, 'fixtures/wave6-snapshot.json'), 'utf8');
const wave7Raw = readFileSync(join(__dirname, 'fixtures/wave7-snapshot.json'), 'utf8');
const wave8Raw = readFileSync(join(__dirname, 'fixtures/wave8-snapshot.json'), 'utf8');
const wave9Raw = readFileSync(join(__dirname, 'fixtures/wave9-snapshot.json'), 'utf8');
const wave10Raw = readFileSync(join(__dirname, 'fixtures/wave10-snapshot.json'), 'utf8');
const wave11Raw = readFileSync(join(__dirname, 'fixtures/wave11-snapshot.json'), 'utf8');
const wave12Raw = readFileSync(join(__dirname, 'fixtures/wave12-snapshot.json'), 'utf8');
const wave13Raw = readFileSync(join(__dirname, 'fixtures/wave13-snapshot.json'), 'utf8');
const wave14Raw = readFileSync(join(__dirname, 'fixtures/wave14-snapshot.json'), 'utf8');

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  writes: string[] = [];
  failRead = false;
  failWriteKey: string | null = null;
  get length() { return this.values.size; }
  getItem(key: string) {
    if (this.failRead) throw new Error('Storage access denied');
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWriteKey === key) throw new Error('Quota exceeded');
    this.writes.push(key);
    this.values.set(key, value);
  }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  seed(key: string, value: string) { this.values.set(key, value); }
}

function inBrowser(storage: MemoryStorage, run: () => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  try { run(); }
  finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
}

test('browser adapter writes and reads a current save without creating recovery copies', () => {
  const storage = new MemoryStorage();
  inBrowser(storage, () => {
    assert.deepEqual(readBrowserSnapshot(), { kind: 'empty' });
    const state = createInitialState();
    assert.deepEqual(writeBrowserSnapshot(state), { ok: true });
    const restored = readBrowserSnapshot();
    assert.equal(restored.kind, 'loaded');
    if (restored.kind !== 'loaded') throw new Error('Expected a restored run');
    assert.deepEqual(restored.state, state);
    assert.equal(restored.migratedFrom, undefined);
    assert.deepEqual(storage.writes, [PRIMARY]);
    assert.deepEqual(browserRecoveryOptions(), []);
    assert.equal(readBrowserRecovery('stored')?.text, serializeState(state));
  });
});

test('an existing original v1 copy is retained across later upgraded writes', () => {
  const storage = new MemoryStorage();
  const firstOriginal = legacyRaw + '\n';
  storage.seed(ORIGINAL, firstOriginal);
  storage.seed(PRIMARY, legacyRaw);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(storage.getItem(ORIGINAL), firstOriginal);
    assert.deepEqual(storage.writes, [PRIMARY]);
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(storage.getItem(ORIGINAL), firstOriginal);
  });
});

test('the first Wave 1 recovery remains unchanged across subsequent migrated writes', () => {
  const storage = new MemoryStorage();
  const firstOriginal = wave1Raw + '\n';
  storage.seed(ORIGINAL_WAVE1, firstOriginal);
  storage.seed(PRIMARY, wave1Raw);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 1 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(storage.getItem(ORIGINAL_WAVE1), firstOriginal);
    assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('the first Wave 2 recovery remains untouched across later migrated writes', () => {
  const storage = new MemoryStorage();
  const firstOriginal = wave2Raw + '\n';
  storage.seed(ORIGINAL_WAVE2, firstOriginal);
  storage.seed(PRIMARY, wave2Raw);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 2 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave2')?.text, firstOriginal);
    assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('the first Wave 3 recovery remains untouched across subsequent upgraded saves', () => {
  const storage = new MemoryStorage();
  const firstOriginal = wave3Raw + '\n';
  storage.seed(PRIMARY, wave3Raw);
  storage.seed(ORIGINAL_WAVE3, firstOriginal);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 3 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave3')?.text, firstOriginal);
    assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 4 recovery is never overwritten, including a later content upgrade', () => {
  const storage = new MemoryStorage(), original = wave4Raw + '\n';
  storage.seed(PRIMARY, wave4Raw); storage.seed(ORIGINAL_WAVE4, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 4 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave4')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 5 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave5Raw + '\n';
  storage.seed(PRIMARY, wave5Raw); storage.seed(ORIGINAL_WAVE5, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 5 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave5')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 6 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave6Raw + '\n';
  storage.seed(PRIMARY, wave6Raw); storage.seed(ORIGINAL_WAVE6, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 6 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave6')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 7 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave7Raw + '\n';
  storage.seed(PRIMARY, wave7Raw); storage.seed(ORIGINAL_WAVE7, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 7 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave7')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 8 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave8Raw + '\n';
  storage.seed(PRIMARY, wave8Raw); storage.seed(ORIGINAL_WAVE8, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 8 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave8')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 9 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave9Raw + '\n';
  storage.seed(PRIMARY, wave9Raw); storage.seed(ORIGINAL_WAVE9, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 9 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave9')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 10 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave10Raw + '\n';
  storage.seed(PRIMARY, wave10Raw); storage.seed(ORIGINAL_WAVE10, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 10 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave10')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 11 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave11Raw + '\n';
  storage.seed(PRIMARY, wave11Raw); storage.seed(ORIGINAL_WAVE11, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 11 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave11')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 12 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave12Raw + '\n';
  storage.seed(PRIMARY, wave12Raw); storage.seed(ORIGINAL_WAVE12, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 12 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave12')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 13 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave13Raw + '\n';
  storage.seed(PRIMARY, wave13Raw); storage.seed(ORIGINAL_WAVE13, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 13 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave13')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('Wave 14 original bytes are never overwritten by later saves', () => {
  const storage = new MemoryStorage(), original = wave14Raw + '\n';
  storage.seed(PRIMARY, wave14Raw); storage.seed(ORIGINAL_WAVE14, original);
  inBrowser(storage, () => {
    const restored = readBrowserSnapshot();
    if (restored.kind !== 'loaded') throw new Error('Expected a migrated Wave 14 run');
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.deepEqual(writeBrowserSnapshot(restored.state), { ok: true });
    assert.equal(readBrowserRecovery('wave14')?.text, original); assert.deepEqual(storage.writes, [PRIMARY, PRIMARY]);
  });
});

test('empty, corrupt and unknown-version stored bytes block automatic replacement and remain exportable', () => {
  const future = JSON.parse(serializeState(createInitialState()));
  future.schemaVersion = 99;
  for (const raw of ['', '{broken json', JSON.stringify(future)]) {
    const storage = new MemoryStorage();
    storage.seed(PRIMARY, raw);
    inBrowser(storage, () => {
      assert.equal(readBrowserSnapshot().kind, 'invalid');
      const result = writeBrowserSnapshot(createInitialState());
      assert.equal(result.ok, false);
      assert.equal(storage.getItem(PRIMARY), raw);
      assert.deepEqual(storage.writes, []);
      assert.equal(readBrowserRecovery('stored')?.text, raw);
      assert.deepEqual(browserRecoveryOptions(true).map(option => option.kind), ['stored']);
    });
  }
});

test('confirmed replacement keeps the previous raw save before installing the new run', () => {
  const storage = new MemoryStorage();
  const raw = '{an invalid save that the player chose to replace';
  storage.seed(PRIMARY, raw);
  inBrowser(storage, () => {
    const state = createInitialState();
    assert.deepEqual(writeBrowserSnapshot(state, { replace: true }), { ok: true });
    assert.deepEqual(storage.writes, [PREVIOUS, PRIMARY]);
    assert.equal(storage.getItem(PREVIOUS), raw);
    assert.equal(storage.getItem(PRIMARY), serializeState(state));
    assert.equal(readBrowserRecovery('previous')?.text, raw);
    assert.deepEqual(browserRecoveryOptions().map(option => option.kind), ['previous']);
  });
});

test('failed replacement backup prevents the new run from overwriting the current snapshot', () => {
  const storage = new MemoryStorage();
  const old = serializeState(createInitialState());
  storage.seed(PRIMARY, old);
  storage.failWriteKey = PREVIOUS;
  inBrowser(storage, () => {
    const next = createInitialState();
    next.slices.company.companies[next.playerCompanyId].name = 'A replacement lab';
    assert.equal(writeBrowserSnapshot(next, { replace: true }).ok, false);
    assert.equal(storage.getItem(PRIMARY), old);
    assert.deepEqual(storage.writes, []);
  });
});

test('unavailable storage and invalid live states fail without promising a saved run', () => {
  const storage = new MemoryStorage();
  storage.failRead = true;
  inBrowser(storage, () => {
    assert.equal(readBrowserSnapshot().kind, 'unavailable');
    assert.equal(writeBrowserSnapshot(createInitialState()).ok, false);
    assert.equal(readBrowserRecovery('stored'), null);
    assert.deepEqual(browserRecoveryOptions(true), []);
    assert.deepEqual(storage.writes, []);
  });
  storage.failRead = false;
  inBrowser(storage, () => {
    const invalid = createInitialState();
    invalid.week = -1;
    assert.equal(writeBrowserSnapshot(invalid).ok, false);
    assert.deepEqual(storage.writes, []);
  });
});

test('UTF-8 input remains bounded while larger legal histories autosave and export losslessly with compression', () => {
  const storage = new MemoryStorage(), state = createInitialState(), original = serializeState(state);
  storage.seed(PRIMARY, original);
  for (let i = 0; i < 700; i++) {
    const id = `historical-rejection-${i}`;
    state.commandReceipts[id] = { id, week: 0, status: 'rejected', reason: { code: 'NOT_READY', message: '界'.repeat(1000) } };
  }
  assert.deepEqual(validateState(state), []);
  const envelope = JSON.parse(original);
  envelope.state = state; envelope.checksum = canonicalStateHash(state);
  const oversized = JSON.stringify(envelope);
  assert.ok(oversized.length < MAX_SNAPSHOT_BYTES, 'Character count alone must not admit an oversized UTF-8 file.');
  assert.ok(new TextEncoder().encode(oversized).byteLength > MAX_SNAPSHOT_BYTES);
  const imported = deserializeState(oversized);
  assert.equal(imported.ok, false);
  if (imported.ok) throw new Error('Expected the UTF-8 byte limit to reject import');
  assert.match(imported.error, /2 MB/);
  const compressed = serializeState(state);
  assert.equal(JSON.parse(compressed).format, 'frontier-lab-compressed');
  assert.ok(Buffer.byteLength(compressed) < MAX_SNAPSHOT_BYTES);
  const restored = deserializeState(compressed); assert.ok(restored.ok, restored.ok ? '' : restored.error);
  assert.deepEqual(restored.state, state);
  inBrowser(storage, () => {
    const result = writeBrowserSnapshot(state);
    assert.deepEqual(result, { ok: true });
    assert.equal(storage.getItem(PRIMARY), compressed);
    assert.deepEqual(storage.writes, [PRIMARY]);
    const reopened = readBrowserSnapshot(); assert.equal(reopened.kind, 'loaded');
    if (reopened.kind === 'loaded') assert.deepEqual(reopened.state, state);
  });
});

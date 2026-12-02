import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalStateHash, createInitialState, deserializeState, serializeState, validateState, MAX_SNAPSHOT_BYTES } from '../src/core/index';
import {
  browserRecoveryOptions, readBrowserRecovery,
  readBrowserSnapshot, writeBrowserSnapshot, browserOldSaveNotice, dismissBrowserOldSaveNotice, PREVIOUS_KEY, SAVE_KEY,
} from '../src/persistence/wave0-browser';
import { OLD_SAVE_MESSAGE } from '../src/core/snapshot';

/** The form the browser stores: compressed whenever that is smaller. */
const storedForm = (state: Parameters<typeof serializeState>[0]) => serializeState(state, undefined, { compress: true });

const PRIMARY = SAVE_KEY;
const PREVIOUS = PREVIOUS_KEY;
const OLD_PRIMARY = 'frontier-lab.wave0.snapshot';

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
    assert.deepEqual(storage.writes, [PRIMARY]);
    assert.deepEqual(browserRecoveryOptions(), []);
    assert.equal(readBrowserRecovery('stored')?.text, storedForm(state));
  });
});

test('a save from before 1.0 is never opened, changed or removed, and can be downloaded', () => {
  const storage = new MemoryStorage();
  const oldSave = '{"format":"frontier-lab","schemaVersion":5,"contentVersion":"0.38.0","checksum":"00000000","state":{}}';
  const oldBackup = 'an older backup, kept exactly as written';
  storage.seed(OLD_PRIMARY, oldSave);
  storage.seed('frontier-lab.wave12.original', oldBackup);
  storage.seed('frontier-lab.previous.snapshot', oldBackup);
  storage.seed('unrelated.key', 'left alone');
  inBrowser(storage, () => {
    // The game starts empty: the old lab is not this version's save.
    assert.deepEqual(readBrowserSnapshot(), { kind: 'empty' });
    const notice = browserOldSaveNotice();
    assert.equal(notice?.pending, true);
    assert.equal(notice?.option.kind, 'old:' + OLD_PRIMARY);
    assert.deepEqual(browserRecoveryOptions().map(option => option.kind),
      ['old:' + OLD_PRIMARY, 'old:frontier-lab.previous.snapshot', 'old:frontier-lab.wave12.original']);
    assert.equal(readBrowserRecovery(`old:${OLD_PRIMARY}`)?.text, oldSave);
    assert.equal(readBrowserRecovery('old:frontier-lab.wave12.original')?.text, oldBackup);
    assert.equal(readBrowserRecovery('old:unrelated.key'), null);

    // A new lab is saved beside it without touching any old key.
    assert.deepEqual(writeBrowserSnapshot(createInitialState()), { ok: true });
    assert.deepEqual(storage.writes, [PRIMARY]);
    assert.equal(storage.getItem(OLD_PRIMARY), oldSave);
    assert.equal(storage.getItem('frontier-lab.wave12.original'), oldBackup);
    assert.equal(storage.getItem('frontier-lab.previous.snapshot'), oldBackup);

    // Dismissing the notice hides it but keeps the download.
    dismissBrowserOldSaveNotice();
    assert.equal(browserOldSaveNotice()?.pending, false);
    assert.equal(readBrowserRecovery(`old:${OLD_PRIMARY}`)?.text, oldSave);
  });
  const none = new MemoryStorage();
  inBrowser(none, () => assert.equal(browserOldSaveNotice(), null));
});

test('a file saved by an earlier or later version is refused with a plain explanation', () => {
  const current = JSON.parse(serializeState(createInitialState()));
  const older = deserializeState(JSON.stringify({ ...current, contentVersion: '0.38.0' }));
  assert.deepEqual(older, { ok: false, error: OLD_SAVE_MESSAGE });
  const olderSchema = deserializeState(JSON.stringify({ ...current, schemaVersion: current.schemaVersion - 1, contentVersion: '0.22.0' }));
  assert.deepEqual(olderSchema, { ok: false, error: OLD_SAVE_MESSAGE });
  const newer = deserializeState(JSON.stringify({ ...current, contentVersion: '99.0.0' }));
  assert.equal(newer.ok, false);
  if (!newer.ok) assert.match(newer.error, /different version/);
});

test('a lab saved by the first 1.0.0-alpha.1 package still opens', () => {
  // Those packages stored the rule set on the campaign and had no stored model fingerprints.
  const alpha1 = () => {
    const envelope = JSON.parse(serializeState(createInitialState()));
    envelope.contentVersion = envelope.state.contentVersion = envelope.state.buildVersion = '1.0.0-alpha.1';
    for (const model of Object.values(envelope.state.slices.models.versions) as Record<string, unknown>[]) delete model.identityFingerprint;
    return envelope;
  };
  const envelope = alpha1();
  envelope.state.slices.campaign.rules = 'release';
  envelope.checksum = canonicalStateHash(envelope.state);
  const opened = deserializeState(JSON.stringify(envelope));
  assert.ok(opened.ok, opened.ok ? '' : opened.error);
  if (opened.ok) {
    assert.equal(Object.hasOwn(opened.state.slices.campaign, 'rules'), false);
    assert.deepEqual(opened.state, createInitialState());
  }
  // Any other value was never written by a 1.0 build and is refused.
  const forged = alpha1();
  forged.state.slices.campaign.rules = 'classic';
  forged.checksum = canonicalStateHash(forged.state);
  assert.equal(deserializeState(JSON.stringify(forged)).ok, false);
});

test('empty, corrupt and unknown-version stored bytes block automatic replacement and remain exportable', () => {
  const future = JSON.parse(storedForm(createInitialState()));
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
    assert.equal(storage.getItem(PRIMARY), storedForm(state));
    assert.equal(readBrowserRecovery('previous')?.text, raw);
    assert.deepEqual(browserRecoveryOptions().map(option => option.kind), ['previous']);
  });
});

test('failed replacement backup prevents the new run from overwriting the current snapshot', () => {
  const storage = new MemoryStorage();
  const old = storedForm(createInitialState());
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
  const storage = new MemoryStorage(), state = createInitialState(), original = storedForm(state);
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
  const compressed = storedForm(state);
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

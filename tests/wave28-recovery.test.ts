import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInitialState, deserializeState, serializeState } from '../src/core/index';
import { browserRecoveryOptions, readBrowserRecovery, writeBrowserSnapshot, RecoveryArchiveError, PREVIOUS_KEY, SAVE_KEY } from '../src/persistence/wave0-browser';
import { decodeRecoveryArchive, encodeRecoveryArchive, RECOVERY_ARCHIVE_PREFIX } from '../src/persistence/recovery-codec';

/** The form the browser stores: compressed whenever that is smaller. */
const storedForm = (state: Parameters<typeof serializeState>[0]) => serializeState(state, undefined, { compress: true });

const PRIMARY = SAVE_KEY, ORIGINAL = 'frontier-lab.content027.original', PREVIOUS = PREVIOUS_KEY;
const OLD_COPY = 'frontier-lab.content026.original';
const raw = readFileSync(join(__dirname, 'fixtures/wave27-appliance-published.json'), 'utf8') + '\r\n';
const loaded = deserializeState(raw);
if (!loaded.ok) throw new Error(loaded.error);
const upgraded = loaded.state, next = storedForm(upgraded);
const packed = encodeRecoveryArchive(raw);

class QuotaStorage implements Storage {
  values = new Map<string, string>();
  attempts: Array<{ key: string; packed: boolean }> = [];
  writes: string[] = [];
  quotaBytes = Number.MAX_SAFE_INTEGER;
  failPrimary = false;
  archiveError: Error | null = null;
  get length() { return this.values.size; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  get usedBytes() { return [...this.values].reduce((sum, [key, value]) => sum + 2 * (key.length + value.length), 0); }
  setItem(key: string, value: string) {
    this.attempts.push({ key, packed: value.startsWith(RECOVERY_ARCHIVE_PREFIX) });
    if (key === ORIGINAL && this.archiveError) throw this.archiveError;
    if (key === PRIMARY && this.failPrimary) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    const prior = this.values.get(key), previousBytes = prior === undefined ? 0 : 2 * (key.length + prior.length);
    if (this.usedBytes - previousBytes + 2 * (key.length + value.length) > this.quotaBytes) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    this.writes.push(key);
    this.values.set(key, value);
  }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
}
function inBrowser(storage: QuotaStorage, run: () => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  try { run(); } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
}
function seeded() {
  const storage = new QuotaStorage();
  storage.values.set(PRIMARY, raw);
  storage.values.set(OLD_COPY, 'Earlier exact archive\r\n漢字 🧪\n');
  return storage;
}
function constrained() {
  const storage = seeded();
  storage.quotaBytes = storage.usedBytes + 2 * (ORIGINAL.length + packed.length) + Math.max(0, 2 * (next.length - raw.length)) + 128;
  return storage;
}

test('W28-R01: packed recovery returns exact Unicode, whitespace and even unpaired code units', () => {
  const text = '\ufeff{ "name": "研究 – café 🧪", "line": "literal\\n" }\r\n\t\n' + '\ud800 lone \udfff\u0000' + ' repeated archive content '.repeat(4000);
  const encoded = encodeRecoveryArchive(text);
  assert.ok(encoded.startsWith(RECOVERY_ARCHIVE_PREFIX));
  assert.ok(encoded.length < text.length);
  assert.equal(decodeRecoveryArchive(encoded), text);
  assert.deepEqual(Buffer.from(decodeRecoveryArchive(encoded)), Buffer.from(text));
  assert.equal(decodeRecoveryArchive(text), text);
  assert.equal(encodeRecoveryArchive(text), encoded, 'Packing is deterministic.');
});

test('W28-R07: explicit replacement can pack its new previous-run archive without changing older copies', () => {
  const storage = new QuotaStorage();
  const previous = 'Invalid original with exact newlines\r\n研究 🧪\n' + ' preserved '.repeat(8000);
  const current = createInitialState(), serialized = storedForm(current);
  storage.values.set(PRIMARY, previous); storage.values.set(OLD_COPY, raw);
  const encoded = encodeRecoveryArchive(previous);
  storage.quotaBytes = storage.usedBytes + 2 * (PREVIOUS.length + encoded.length) + Math.max(0, 2 * (serialized.length - previous.length)) + 128;
  inBrowser(storage, () => {
    assert.deepEqual(writeBrowserSnapshot(current, { replace: true }), { ok: true });
    assert.equal(storage.getItem(PREVIOUS), encoded);
    assert.equal(readBrowserRecovery('previous')?.text, previous);
    assert.equal(storage.getItem(OLD_COPY), raw);
    assert.equal(storage.getItem(PRIMARY), serialized);
    assert.deepEqual(storage.writes, [PREVIOUS, PRIMARY]);
  });
});

test('W28-R08: malformed packed archives fail actionably without rewriting or hiding the stored primary', () => {
  const cases = [
    'FRONTIER-LAB-RECOVERY:GZIP:99\n',
    RECOVERY_ARCHIVE_PREFIX + '2:00000000:2\nnot-base64!',
    packed.replace(/\n\d+:[0-9a-f]{8}:/, '\n123:00000000:'),
    packed.slice(0, -8),
  ];
  for (const corrupt of cases) {
    const storage = seeded(); storage.values.set(ORIGINAL, corrupt);
    inBrowser(storage, () => {
      assert.throws(() => readBrowserRecovery(`old:${ORIGINAL}`), error => error instanceof RecoveryArchiveError && /Export another recovery copy or import/.test(error.message));
      assert.equal(storage.getItem(ORIGINAL), corrupt);
      assert.equal(readBrowserRecovery('stored')?.text, raw);
      assert.deepEqual(storage.writes, []);
    });
  }
});


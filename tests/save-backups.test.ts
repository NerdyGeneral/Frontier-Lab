import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, deserializeState, serializeState } from '../src/core/index';
import {
  BACKUP_INTERVAL_WEEKS, browserRecoveryOptions, readBrowserRecovery, readBrowserSnapshot, writeBrowserSnapshot, SAVE_KEY,
} from '../src/persistence/wave0-browser';

const BACKUPS = ['frontier-lab.v1.backup.1', 'frontier-lab.v1.backup.2', 'frontier-lab.v1.backup.3'];

class QuotaStorage implements Storage {
  readonly values = new Map<string, string>();
  quota = Number.MAX_SAFE_INTEGER;
  reads = 0;
  get length() { return this.values.size; }
  get used() { return [...this.values].reduce((sum, [key, value]) => sum + key.length + value.length, 0); }
  getItem(key: string) { this.reads++; return this.values.get(key) ?? null; }
  setItem(key: string, value: string) {
    const before = this.values.get(key);
    if (this.used - (before === undefined ? 0 : key.length + before.length) + key.length + value.length > this.quota) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    this.values.set(key, value);
  }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
}
function inBrowser(storage: Storage, run: () => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  try { run(); } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
}
function play(state: GameState, weeks: number): GameState {
  for (let i = 0; i < weeks; i++) { const result = advanceWeek(state, CONTENT); assert.ok(result.accepted, result.reason?.message); state = result.state; }
  return state;
}
const backupWeeks = () => browserRecoveryOptions().filter(option => option.week !== undefined).map(option => option.week);

test('the stored save is compressed and reopens exactly', () => {
  const storage = new QuotaStorage(), state = play(createInitialState(), 6);
  inBrowser(storage, () => {
    assert.deepEqual(writeBrowserSnapshot(state), { ok: true });
    const stored = storage.values.get(SAVE_KEY)!;
    assert.equal(JSON.parse(stored).format, 'frontier-lab-compressed');
    assert.ok(stored.length < serializeState(state).length / 2, 'the stored form is much smaller than the readable one');
    const restored = readBrowserSnapshot();
    assert.equal(restored.kind, 'loaded');
    if (restored.kind === 'loaded') assert.deepEqual(restored.state, state);
  });
});

test('a backup is taken every interval and the three most recent are kept', () => {
  const storage = new QuotaStorage();
  let state = createInitialState();
  inBrowser(storage, () => {
    const saved: Record<number, GameState> = {};
    for (let week = 1; week <= BACKUP_INTERVAL_WEEKS * 4; week++) {
      state = play(state, 1); saved[state.week] = state;
      assert.deepEqual(writeBrowserSnapshot(state), { ok: true });
      const weeks = backupWeeks();
      assert.ok(weeks.length <= 3);
      assert.deepEqual(weeks, [...weeks].sort((a, b) => b! - a!), 'newest first');
    }
    const interval = BACKUP_INTERVAL_WEEKS;
    assert.deepEqual(backupWeeks(), [interval * 4, interval * 3, interval * 2]);
    // Each backup is the complete save of its week and opens as that week.
    for (const option of browserRecoveryOptions().filter(item => item.week !== undefined)) {
      const copy = readBrowserRecovery(option.kind)!;
      const opened = deserializeState(copy.text);
      assert.ok(opened.ok, opened.ok ? '' : opened.error);
      if (opened.ok) assert.deepEqual(opened.state, saved[option.week!]);
      assert.equal(copy.filename, 'frontier-lab-backup-week-' + option.week + '.json');
    }
  });
});

test('an ordinary weekly save does not read the backups back', () => {
  const storage = new QuotaStorage();
  let state = play(createInitialState(), BACKUP_INTERVAL_WEEKS);
  inBrowser(storage, () => {
    writeBrowserSnapshot(state);
    state = play(state, 1); writeBrowserSnapshot(state);
    const readsBefore = storage.reads;
    state = play(state, 1); writeBrowserSnapshot(state);
    assert.ok(storage.reads - readsBefore <= 2, 'only the primary save is read between backups');
  });
});

test('restoring an earlier week or starting another lab drops backups that are no longer its past', () => {
  const storage = new QuotaStorage();
  let state = createInitialState();
  inBrowser(storage, () => {
    let early: GameState | undefined;
    for (let week = 1; week <= BACKUP_INTERVAL_WEEKS * 3; week++) {
      state = play(state, 1); writeBrowserSnapshot(state);
      if (state.week === BACKUP_INTERVAL_WEEKS + 2) early = state;
    }
    assert.deepEqual(backupWeeks(), [BACKUP_INTERVAL_WEEKS * 3, BACKUP_INTERVAL_WEEKS * 2, BACKUP_INTERVAL_WEEKS]);
    // Going back to week interval+2 keeps only the backup from before it.
    assert.deepEqual(writeBrowserSnapshot(early!, { replace: true }), { ok: true });
    assert.deepEqual(backupWeeks(), [BACKUP_INTERVAL_WEEKS]);
    // A different lab has no past here at all.
    const other = play(createInitialState({ ...CONTENT, opening: { ...CONTENT.opening, seed: 'another-lab' } }), 2);
    assert.deepEqual(writeBrowserSnapshot(other, { replace: true }), { ok: true });
    assert.deepEqual(backupWeeks(), []);
    assert.ok(browserRecoveryOptions().some(option => option.kind === 'previous'), 'the lab that was left is still kept once');
  });
});

test('when the browser runs out of room the save still succeeds and old backups give way', () => {
  const storage = new QuotaStorage();
  let state = createInitialState();
  inBrowser(storage, () => {
    for (let week = 1; week <= BACKUP_INTERVAL_WEEKS * 3; week++) { state = play(state, 1); writeBrowserSnapshot(state); }
    assert.equal(backupWeeks().length, 3);
    // Leave no spare room at all, then keep playing: the save grows a little each week.
    storage.quota = storage.used;
    for (let week = 0; week < BACKUP_INTERVAL_WEEKS + 1; week++) {
      state = play(state, 1);
      assert.deepEqual(writeBrowserSnapshot(state), { ok: true }, 'Week ' + state.week + ' must still save');
      const restored = readBrowserSnapshot();
      assert.equal(restored.kind === 'loaded' && restored.state.week, state.week);
    }
    assert.ok(backupWeeks().length < 3, 'older backups were given up to make room');
    assert.ok(BACKUPS.every(key => !storage.values.has(key) || storage.values.get(key)!.startsWith('FLB1:')));
  });
});

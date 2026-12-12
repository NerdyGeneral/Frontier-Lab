import { CONTENT } from '../content/catalog';
import { deserializeState, serializeState, SnapshotTooLargeError } from '../core/index';
import { hashText } from '../core/canonical';
import type { GameState } from '../contracts/types';
import { compactRecoveryArchives, decodeRecoveryArchive, isRecoveryQuotaError, RecoveryArchiveError, writeRecoveryArchive } from './recovery-codec';
import { MODEL_WORKSPACE_KEY, parseModelWorkspace } from './model-workspace';
import type { ModelWorkspaceData } from './model-workspace';
import { serializePortableSaveFromSnapshot } from './portable-save';
import { hashSavedSnapshotSync } from './saved-snapshot-hash';
export { RecoveryArchiveError } from './recovery-codec';

/** 1.0 keeps one save and one previous-run backup under its own keys. Keys written
 * by earlier versions are never opened, changed or removed: they can only be downloaded. */
export const SAVE_KEY = 'frontier-lab.v1.save';
export const PREVIOUS_KEY = 'frontier-lab.v1.previous';
const WRITER_LOCK = 'frontier-lab.v1.writer';
/** Rolling backups of the current lab, newest first. One is taken every
 * BACKUP_INTERVAL_WEEKS game weeks, so the three reach back about nine months. */
const BACKUP_KEYS = ['frontier-lab.v1.backup.1', 'frontier-lab.v1.backup.2', 'frontier-lab.v1.backup.3'] as const;
export const BACKUP_INTERVAL_WEEKS = 13;
const BACKUP_HEADER = /^FLB1:(\d{1,7}):([0-9a-f]{8})\n/;
const LEGACY_PRIMARY_KEY = 'frontier-lab.wave0.snapshot';
const LEGACY_KEY = /^frontier-lab\.(?:wave\d{1,2}\.(?:snapshot|original)|content\d{3}\.original|previous\.snapshot)$/;
const LEGACY_NOTICE_KEY = 'frontier-lab.v1.old-save-notice';
let sessionTail: Promise<void> = Promise.resolve();

type PrimaryValidation = { ok: boolean };
/** One last-observed primary per actual storage object. Keep only validation
 * metadata, never a mutable GameState or a history of previously trusted saves. */
const primaryValidation = new WeakMap<Storage, { text: string; result: PrimaryValidation }>();
function rememberPrimary(storage: Storage, text: string, result: PrimaryValidation): PrimaryValidation {
  const metadata: PrimaryValidation = { ok: result.ok };
  primaryValidation.set(storage, { text, result: metadata });
  return metadata;
}
function validatePreviousPrimary(storage: Storage, text: string): PrimaryValidation {
  const previous = primaryValidation.get(storage);
  // Hashes, revision counters and object identities cannot stand in for the
  // exact bytes currently returned by this storage instance.
  return previous?.text === text ? previous.result : rememberPrimary(storage, text, deserializeState(text, CONTENT));
}

export type SessionMode = 'acquiring' | 'owner' | 'observer' | 'memory';
export type StoredSnapshot =
  | { kind: 'empty' }
  | { kind: 'loaded'; state: GameState }
  | { kind: 'invalid' | 'unavailable'; message: string };
export type RecoveryKind = 'stored' | 'previous' | `backup:${1 | 2 | 3}` | `old:${string}`;
export interface RecoveryOption { kind: RecoveryKind; label: string; filename: string; /** The game week of a rolling backup. */ week?: number }
const RECOVERY_OPTIONS: readonly RecoveryOption[] = [
  { kind: 'stored', label: 'Export untouched stored save', filename: 'frontier-lab-stored-save.json' },
  { kind: 'previous', label: 'Export previous saved run', filename: 'frontier-lab-previous-save.json' },
];
const RECOVERY_KEYS: Record<'stored' | 'previous', string> = { stored: SAVE_KEY, previous: PREVIOUS_KEY };
const ARCHIVE_KEYS = [PREVIOUS_KEY];

interface Backup { week: number; lab: string; raw: string }
/** The weeks of the stored backups, remembered per storage object so an ordinary
 * weekly save does not read three whole saves back just to learn nothing is due. */
const backupWeeks = new WeakMap<Storage, { lab: string; weeks: number[] }>();
const labTag = (state: GameState) => hashText(state.seed + ':' + state.playerCompanyId);
function readBackups(storage: Storage): Backup[] {
  const found: Backup[] = [];
  for (const key of BACKUP_KEYS) {
    const raw = storage.getItem(key), header = raw === null ? null : BACKUP_HEADER.exec(raw);
    if (raw !== null && header) found.push({ week: Number(header[1]), lab: header[2], raw });
  }
  return found;
}
/** Take a backup when one is due, and drop backups that are not this lab's past: another
 * lab's, or weeks that a restore or import has undone. A backup never blocks or fails a
 * save: if the browser has no room, the lab simply keeps fewer of them. */
function updateBackups(storage: Storage, state: GameState, saved: string, replaced: boolean): void {
  try {
    const lab = labTag(state), known = backupWeeks.get(storage);
    const newest = known && known.lab === lab && !replaced ? known.weeks[0] ?? 0 : undefined;
    if (newest !== undefined && newest <= state.week && state.week - newest < BACKUP_INTERVAL_WEEKS) return;
    const seen = new Set<number>();
    let keep = readBackups(storage).filter(item => item.lab === lab && item.week <= state.week && !seen.has(item.week) && !!seen.add(item.week))
      .sort((a, b) => b.week - a.week);
    if (state.week - (keep[0]?.week ?? 0) >= BACKUP_INTERVAL_WEEKS) keep = [{ week: state.week, lab, raw: `FLB1:${state.week}:${lab}\n${saved}` }, ...keep];
    keep = keep.slice(0, BACKUP_KEYS.length);
    const write = () => {
      // Oldest slot first, so a failure part-way never loses the newest copies.
      for (let slot = BACKUP_KEYS.length - 1; slot >= 0; slot--) {
        const key = BACKUP_KEYS[slot], wanted = keep[slot]?.raw ?? null;
        if (storage.getItem(key) === wanted) continue;
        if (wanted === null) storage.removeItem(key); else storage.setItem(key, wanted);
      }
    };
    try { write(); }
    catch (error) {
      if (!isRecoveryQuotaError(error) || keep.length < 2) throw error;
      keep = keep.slice(0, keep.length - 1); write();
    }
    backupWeeks.set(storage, { lab, weeks: keep.map(item => item.week) });
  } catch { backupWeeks.delete(storage); }
}
function backupOptions(storage: Storage): RecoveryOption[] {
  return BACKUP_KEYS.flatMap((key, slot) => {
    const raw = storage.getItem(key), header = raw === null ? null : BACKUP_HEADER.exec(raw);
    return header ? [{ kind: `backup:${(slot + 1) as 1 | 2 | 3}` as const, week: Number(header[1]),
      label: 'Download backup from Week ' + Number(header[1]), filename: 'frontier-lab-backup-week-' + Number(header[1]) + '.json' }] : [];
  });
}

function legacyKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) { const key = storage.key(i); if (key && LEGACY_KEY.test(key)) keys.push(key); }
  // The old primary save comes first; its backups follow in a stable order.
  return keys.sort((a, b) => Number(b === LEGACY_PRIMARY_KEY) - Number(a === LEGACY_PRIMARY_KEY) || a.localeCompare(b));
}
function legacyOption(key: string): RecoveryOption {
  const name = key.slice('frontier-lab.'.length).replace(/\.(snapshot|original)$/, '');
  return key === LEGACY_PRIMARY_KEY
    ? { kind: `old:${key}`, label: 'Download save from before 1.0', filename: 'frontier-lab-pre-1.0-save.json' }
    : { kind: `old:${key}`, label: 'Download pre-1.0 backup (' + name + ')', filename: 'frontier-lab-pre-1.0-' + name + '.json' };
}

/** A lab saved by a version before 1.0 is still in this browser. It cannot be
 * opened here, so the player is told once and offered the file. */
export function browserOldSaveNotice(): { pending: boolean; option: RecoveryOption } | null {
  try {
    const storage = window.localStorage, keys = legacyKeys(storage);
    return keys.length ? { pending: storage.getItem(LEGACY_NOTICE_KEY) === null, option: legacyOption(keys[0]) } : null;
  } catch { return null; }
}
export function dismissBrowserOldSaveNotice(): void {
  try { window.localStorage.setItem(LEGACY_NOTICE_KEY, 'dismissed'); } catch { /* The notice simply returns next time. */ }
}

function preserveRecoveryArchive(storage: Storage, key: string, text: string): void {
  const existing = storage.getItem(key);
  if (existing !== null) {
    try { if (decodeRecoveryArchive(existing) === text) return; }
    catch (error) { if (!(error instanceof RecoveryArchiveError)) throw error; }
  }
  try { writeRecoveryArchive(storage, key, text); }
  catch (error) {
    if (!isRecoveryQuotaError(error) || !compactRecoveryArchives(storage, ARCHIVE_KEYS.filter(archiveKey => archiveKey !== key))) throw error;
    writeRecoveryArchive(storage, key, text);
  }
}

export type StoredSnapshotWithBytes = Exclude<StoredSnapshot, { kind: 'loaded' }>
  | (Extract<StoredSnapshot, { kind: 'loaded' }> & { savedBytes: string });
export type SnapshotWriteResult = { ok: true } | { ok: false; error: string };
export type SnapshotWriteWithBytesResult = { ok: true; savedBytes: string } | { ok: false; error: string };
export interface SnapshotWriteOptions {
  replace?: boolean;
  /** Live planning edits may be newer than their sidecar after a storage error.
   * They can accompany only this exact successful primary-save receipt. */
  previousWorkspace?: { savedBytes: string; data: ModelWorkspaceData };
}

function previousRunArchive(storage: Storage, previous: string, valid: boolean, live?: SnapshotWriteOptions['previousWorkspace']): string {
  let workspace: ModelWorkspaceData | undefined;
  if (live) {
    if (!valid || live.savedBytes !== previous) throw new RecoveryArchiveError('The previous lab changed before its backup was ready. Your stored lab and recovery copy are unchanged. Try again after saving.');
    workspace = live.data;
  } else if (valid) {
    let stored: ReturnType<typeof parseModelWorkspace> = null;
    try { stored = parseModelWorkspace(storage.getItem(MODEL_WORKSPACE_KEY)); } catch { /* An unavailable optional sidecar cannot replace or corrupt the engine backup. */ }
    if (stored) {
      const binding = hashSavedSnapshotSync(previous);
      if (stored.binding.digest === binding.digest && stored.binding.byteLength === binding.byteLength) {
        const checked = deserializeState(previous, CONTENT);
        if (checked.ok && stored.playerId === checked.state.playerCompanyId) workspace = stored.data;
      }
    }
  }
  if (workspace === undefined) return previous;
  try { return serializePortableSaveFromSnapshot(previous, workspace, CONTENT); }
  catch (error) { throw new RecoveryArchiveError('The previous lab and its planning workspace could not be backed up. ' + (error instanceof Error ? error.message : 'Download a save before trying again.')); }
}

/** The additive receipt exposes only bytes actually validated on read or written
 * successfully. UI sidecars may hash them without altering snapshot contents. */
export function readBrowserSnapshotWithBytes(): StoredSnapshotWithBytes {
  try {
    const storage = window.localStorage, saved = storage.getItem(SAVE_KEY);
    if (saved === null) { primaryValidation.delete(storage); return { kind: 'empty' }; }
    const result = deserializeState(saved, CONTENT);
    rememberPrimary(storage, saved, result);
    return result.ok
      ? { kind: 'loaded', state: result.state, savedBytes: saved }
      : { kind: 'invalid', message: `The saved snapshot could not be opened: ${result.error}` };
  } catch {
    return { kind: 'unavailable', message: 'This browser is not allowing local saves.' };
  }
}

export function readBrowserSnapshot(): StoredSnapshot {
  const result = readBrowserSnapshotWithBytes();
  if (result.kind !== 'loaded') return result;
  return { kind: 'loaded', state: result.state };
}

export function browserSnapshotMatches(savedBytes: string): boolean {
  try { return window.localStorage.getItem(SAVE_KEY) === savedBytes; }
  catch { return false; }
}

export function writeBrowserSnapshotWithBytes(state: GameState, options: SnapshotWriteOptions = {}): SnapshotWriteWithBytesResult {
  try {
    return storePreparedBrowserSnapshot(state, serializeState(state, CONTENT, { compress: true }), options);
  } catch (error) {
    return { ok: false, error: error instanceof SnapshotTooLargeError ? error.message : 'Local save failed. Export a snapshot to keep this run.' };
  }
}

/** The caller supplies bytes serialized from this exact revision by the simulation worker. */
export function storePreparedBrowserSnapshot(state: GameState, next: string, options: SnapshotWriteOptions = {}): SnapshotWriteWithBytesResult {
  try {
    const storage = window.localStorage, previous = storage.getItem(SAVE_KEY);
    if (options.previousWorkspace && (!options.replace || previous === null)) throw new RecoveryArchiveError('The planning backup does not match a previous saved lab. Your stored lab and recovery copy are unchanged.');
    if (previous !== null) {
      const prior = validatePreviousPrimary(storage, previous);
      if (!prior.ok && !options.replace) {
        return { ok: false, error: 'The stored save failed validation. Its original bytes are untouched. Export it, or confirm an import or new lab before replacing it.' };
      }
      // Prepare the entire backup before writing either recovery key or primary.
      // Invalid or oversized planning data must abort replacement, not disappear.
      const previousArchive = options.replace ? previousRunArchive(storage, previous, prior.ok, options.previousWorkspace) : previous;
      if (options.replace && (previous !== next || previousArchive !== previous)) preserveRecoveryArchive(storage, PREVIOUS_KEY, previousArchive);
    } else primaryValidation.delete(storage);
    try { storage.setItem(SAVE_KEY, next); }
    catch (error) {
      // The old save stays in place until setItem succeeds. Make room by packing the
      // previous-run copy, then by giving up rolling backups, oldest first.
      if (!isRecoveryQuotaError(error)) throw error;
      let stored = false, last: unknown = error;
      const attempts: (() => boolean)[] = [() => compactRecoveryArchives(storage, ARCHIVE_KEYS),
        ...[...BACKUP_KEYS].reverse().map(key => () => { if (storage.getItem(key) === null) return false; storage.removeItem(key); backupWeeks.delete(storage); return true; })];
      for (const makeRoom of attempts) {
        if (!makeRoom()) continue;
        try { storage.setItem(SAVE_KEY, next); stored = true; break; }
        catch (retryError) { if (!isRecoveryQuotaError(retryError)) throw retryError; last = retryError; }
      }
      if (!stored) throw last;
    }
    updateBackups(storage, state, next, !!options.replace);
    // A failed archive or primary write must never prime the proposed bytes.
    rememberPrimary(storage, next, { ok: true });
    return { ok: true, savedBytes: next };
  } catch (error) {
    return { ok: false, error: error instanceof SnapshotTooLargeError || error instanceof RecoveryArchiveError ? error.message : 'Local save failed. Export a snapshot to keep this run.' };
  }
}

export function writeBrowserSnapshot(state: GameState, options: SnapshotWriteOptions = {}): SnapshotWriteResult {
  const result = writeBrowserSnapshotWithBytes(state, options);
  return result.ok ? { ok: true } : result;
}

export function browserRecoveryOptions(includeStored = false): RecoveryOption[] {
  try {
    const storage = window.localStorage;
    return [
      ...RECOVERY_OPTIONS.filter(option => (option.kind !== 'stored' || includeStored) && storage.getItem(RECOVERY_KEYS[option.kind as 'stored' | 'previous']) !== null).map(option => ({ ...option })),
      ...backupOptions(storage),
      ...legacyKeys(storage).map(legacyOption),
    ];
  } catch { return []; }
}

/** Recovery exports return the exact stored text without opening it as a game. */
export function readBrowserRecovery(kind: RecoveryKind): { text: string; filename: string } | null {
  try {
    const storage = window.localStorage;
    if (kind.startsWith('old:')) {
      const key = kind.slice(4);
      if (!LEGACY_KEY.test(key)) return null;
      const text = storage.getItem(key);
      return text === null ? null : { text: key === LEGACY_PRIMARY_KEY ? text : decodeRecoveryArchive(text), filename: legacyOption(key).filename };
    }
    if (kind.startsWith('backup:')) {
      const raw = storage.getItem(BACKUP_KEYS[Number(kind.slice(7)) - 1] ?? ''), header = raw === null ? null : BACKUP_HEADER.exec(raw);
      return raw !== null && header ? { text: raw.slice(header[0].length), filename: 'frontier-lab-backup-week-' + Number(header[1]) + '.json' } : null;
    }
    const option = RECOVERY_OPTIONS.find(option => option.kind === kind);
    if (!option) return null;
    const text = storage.getItem(RECOVERY_KEYS[kind as 'stored' | 'previous']);
    return text !== null ? { text: kind === 'stored' ? text : decodeRecoveryArchive(text), filename: option.filename } : null;
  } catch (error) {
    if (error instanceof RecoveryArchiveError) throw error;
    return null;
  }
}

/** A single tab may advance and write this local run. No lock means memory-only play. */
export function openBrowserSession(onMode: (mode: SessionMode) => void): () => void {
  let closed = false;
  let release: (() => void) | undefined;
  // Serialize a remount behind the previous cleanup. React's development
  // remount must not briefly compete with its own outstanding lock request.
  sessionTail = sessionTail.then(async () => {
    if (closed) return;
    if (!navigator.locks) {
      onMode('memory');
      return;
    }
    await navigator.locks.request(WRITER_LOCK, { ifAvailable: true }, async (lock) => {
      if (closed) return;
      if (!lock) {
        onMode('observer');
        return;
      }
      await new Promise<void>((resolve) => {
        release = resolve;
        onMode('owner');
      });
    });
  }).catch(() => {
    if (!closed) onMode('memory');
  });
  return () => {
    closed = true;
    release?.();
  };
}

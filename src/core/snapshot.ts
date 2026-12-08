import type { GameContent, GameState } from '../contracts/types';
import { SCHEMA_VERSION } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { canonicalStateHash } from './canonical';
import { validateState } from './validation';
import { knownValid, rememberValid } from './engine-mode';
import { gzipSync } from 'fflate';
import { decodeBase64, encodeBase64, gunzipBounded } from './bounded-gzip';
import { migrateState, migrationPath } from './migrations';

/** `migratedFrom` is set when the save was written by an earlier content version and upgraded on load. */
export type SnapshotResult = { ok: true; state: GameState; migratedFrom?: string } | { ok: false; error: string };
/** Shown when a save comes from a build before 1.0. Those saves are not converted. */
export const OLD_SAVE_MESSAGE = 'This save comes from a version before 1.0 and cannot be opened by this build. The file itself has not been changed.';
export const MAX_SNAPSHOT_BYTES = 2_000_000;
export const MAX_DECODED_SNAPSHOT_BYTES = 32 * 1024 * 1024;
const COMPRESSED_FORMAT = 'frontier-lab-compressed';
/** Above this many compact bytes, an uncompressed save is indented by one space instead of two. */
export const LARGE_RAW_SNAPSHOT_BYTES = 256 * 1024;
const snapshotEncoder = new TextEncoder();
// The capacity check and the next save can share compression when their full
// snapshot text matches. Retain only the most recent compressed value.
let preparedCompression: { compact: string; packed: string } | undefined;
export class SnapshotTooLargeError extends Error {
  constructor(bound: 'encoded' | 'decoded' = 'encoded') {
    super(bound === 'decoded'
      ? 'This lab exceeds the 32 MiB decoded save limit. The previous saved copy is unchanged.'
      : 'This lab cannot fit within the 2 MB compressed save-file limit. The previous saved copy is unchanged.');
    this.name = 'SnapshotTooLargeError';
  }
}

function snapshotEnvelope(state: GameState, content: GameContent, checksum: string) {
  return { format: 'frontier-lab', schemaVersion: SCHEMA_VERSION, contentVersion: content.version, checksum, state };
}

function decodedSnapshotBytes(compact: string): Uint8Array {
  if (compact.length > MAX_DECODED_SNAPSHOT_BYTES) throw new SnapshotTooLargeError('decoded');
  const bytes = snapshotEncoder.encode(compact);
  if (bytes.byteLength > MAX_DECODED_SNAPSHOT_BYTES) throw new SnapshotTooLargeError('decoded');
  return bytes;
}

function compressedSnapshot(compact: string, bytes: Uint8Array): string {
  if (preparedCompression?.compact === compact) return preparedCompression.packed;
  const payload = encodeBase64(gzipSync(bytes, { level: 6, mtime: 0 }));
  const packed = JSON.stringify({ format: COMPRESSED_FORMAT, version: 1, encoding: 'gzip-base64', decodedBytes: bytes.byteLength, payload });
  // All wrapper fields and base64 are ASCII, so code units equal UTF-8 bytes.
  if (packed.length > MAX_SNAPSHOT_BYTES) throw new SnapshotTooLargeError();
  preparedCompression = { compact, packed };
  return packed;
}

/** A capacity check for an already validated engine result. It does not replace
 * validation when a state is saved. Ordinary weeks need only a compact size pass. */
export function assertSnapshotCapacity(state: GameState, content: GameContent = CONTENT): void {
  const envelope = snapshotEnvelope(state, content, '00000000');
  const bytes = decodedSnapshotBytes(JSON.stringify(envelope));
  if (bytes.byteLength <= MAX_SNAPSHOT_BYTES) return;
  // The checksum has a fixed width, but its real bytes matter to compressed size.
  envelope.checksum = canonicalStateHash(state);
  const compact = JSON.stringify(envelope);
  compressedSnapshot(compact, decodedSnapshotBytes(compact));
}

export function serializeState(state: GameState, content: GameContent = CONTENT, options: { compress?: boolean } = {}): string {
  const invalid = knownValid(state, content) ? [] : validateState(state, content); if (invalid.length) throw new Error(invalid[0].message);
  const envelope = snapshotEnvelope(state, content, canonicalStateHash(state));
  const compact = JSON.stringify(envelope), bytes = decodedSnapshotBytes(compact);
  const required = bytes.byteLength > MAX_SNAPSHOT_BYTES;
  if (required || options.compress) {
    // Browser storage and downloads ask for the smaller form. A save that does not
    // shrink (a tiny or incompressible one) stays ordinary JSON.
    try {
      const packed = compressedSnapshot(compact, bytes);
      if (required || packed.length < bytes.byteLength) return packed;
    } catch (error) {
      if (required || !(error instanceof SnapshotTooLargeError)) throw error;
    }
  }
  // Large saves stay readable while spending less of the file on indentation.
  const pretty = JSON.stringify(envelope, null, bytes.byteLength > LARGE_RAW_SNAPSHOT_BYTES ? 1 : 2);
  return snapshotEncoder.encode(pretty).byteLength <= MAX_SNAPSHOT_BYTES ? pretty : compact;
}
/** Load a save. The format and checksum must pass. A save from this content version, or
 * from an earlier one that the migrations table (`migrations.ts`) can upgrade step by step,
 * is upgraded and must then pass full validation. A returned state is remembered as valid. */
export function deserializeState(text: string, content: GameContent = CONTENT): SnapshotResult {
  const result = parseSnapshot(text, content);
  if (result.ok && !knownValid(result.state, content) && validateState(result.state, content).length === 0) rememberValid(result.state, content);
  return result;
}
function isOlderVersion(saved: unknown, current: string): boolean {
  if (typeof saved !== 'string') return false;
  const parts = (v: string) => v.split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  const a = parts(saved), b = parts(current);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}
/** What the player sees when one upgrade step fails: which step, and why, so a report can name it. */
export function migrationFailureMessage(step: { from: string; to: string; message: string }): string {
  const reason = step.message.length > 200 ? step.message.slice(0, 200) + '…' : step.message;
  return `This save could not be upgraded: the step from version ${step.from} to ${step.to} failed (${reason || 'no reason given'}). Your current company has not changed.`;
}
function parseSnapshot(text: string, content: GameContent): SnapshotResult {
  try {
    if (typeof text !== 'string' || text.length > MAX_SNAPSHOT_BYTES || new TextEncoder().encode(text).byteLength > MAX_SNAPSHOT_BYTES) return { ok: false, error: 'Choose a Frontier Lab snapshot smaller than 2 MB.' };
    let data = JSON.parse(text);
    if (data?.format === COMPRESSED_FORMAT) {
      if (data.version !== 1 || data.encoding !== 'gzip-base64' || typeof data.payload !== 'string' || Object.keys(data).length !== 5) return { ok: false, error: 'This compressed snapshot format is not supported by this build.' };
      if (!Number.isSafeInteger(data.decodedBytes) || data.decodedBytes < 1 || data.decodedBytes > MAX_DECODED_SNAPSHOT_BYTES) return { ok: false, error: 'This compressed snapshot exceeds the 32 MiB decoded save limit or declares an invalid length.' };
      const compressed = decodeBase64(data.payload, MAX_SNAPSHOT_BYTES);
      const unpacked = gunzipBounded(compressed, data.decodedBytes, MAX_DECODED_SNAPSHOT_BYTES);
      data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(unpacked));
    }
    if (data?.format !== 'frontier-lab') return { ok: false, error: 'This snapshot format is not supported by this build.' };
    if (typeof data.checksum !== 'string' || canonicalStateHash(data.state) !== data.checksum) return { ok: false, error: 'The snapshot checksum does not match. Your current company has not changed.' };
    const upgradable = data.contentVersion === content.version || (data.state?.contentVersion === data.contentVersion && migrationPath(data.contentVersion, content.version) !== null);
    if (data.schemaVersion !== SCHEMA_VERSION || !upgradable) return { ok: false, error: isOlderVersion(data.contentVersion, content.version) ? OLD_SAVE_MESSAGE : 'This save was made by a different version of the game and cannot be opened by this build.' };
    // The envelope and the state must name the same version before a save is upgraded.
    const migrated = data.contentVersion === content.version ? { ok: true as const, state: data.state as GameState, migratedFrom: undefined } : migrateState(data.state as GameState, content.version, content.buildVersion);
    if (!migrated.ok) return { ok: false, error: migrated.failedStep ? migrationFailureMessage(migrated.failedStep) : 'This save was made by a different version of the game and cannot be opened by this build.' };
    const errors = validateState(migrated.state, content); if (errors.length) return { ok: false, error: errors[0].message };
    return { ok: true, state: rememberValid(migrated.state, content), ...(migrated.migratedFrom ? { migratedFrom: migrated.migratedFrom } : {}) };
  } catch { return { ok: false, error: 'This file is not a valid Frontier Lab snapshot.' }; }
}

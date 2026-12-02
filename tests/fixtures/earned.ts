import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GameState } from '../../src/contracts/types';
import { deserializeState } from '../../src/core/snapshot';

const directory = typeof __dirname === 'string' ? __dirname : join(process.cwd(), 'tests', 'fixtures');

/** A late-game company to start a feature test from. Each `earned-<name>.json` is a
 * real campaign played forward with recorded commands and captured as an ordinary save.
 * Its records were not edited by hand; the file was re-stamped once for the 1.0 format. */
export function loadEarned(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(directory, `earned-${name}.json`), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}

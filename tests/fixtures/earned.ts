import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GameState } from '../../src/contracts/types';
import { deserializeState } from '../../src/core/snapshot';

const directory = typeof __dirname === 'string' ? __dirname : join(process.cwd(), 'tests', 'fixtures');

/** A late-game company to start a feature test from. Each `earned-<name>.json` is a
 * real campaign: a published save played forward with its recorded commands, captured
 * once as an ordinary current-format save. Nothing in it was edited by hand. */
export function loadEarned(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(directory, `earned-${name}.json`), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}

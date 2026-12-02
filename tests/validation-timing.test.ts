import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { deserializeState } from '../src/core/snapshot';
import { STATE_VALIDATORS, validateState } from '../src/core/validation';

// Measures where validateState spends its time on late-game saves, one row per area check.
// It asserts only that the checks run and pass: the machine is shared, so absolute times vary.
const SAVES = ['connected-037-paid-published.json', 'systems-036-active-published.json', 'earned-wave17-progression.json', 'wave27-canary-published.json', 'wave27-appliance-published.json'];
const RUNS = 3;

function load(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : name + ': ' + loaded.error);
  return loaded.state;
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

test('validation timing per area check on late-game saves', () => {
  const totals = new Map<string, number>(); let whole = 0;
  for (const name of SAVES) {
    const state = load(name);
    // Each run validates a fresh unfrozen copy, so nothing is served from the frozen-record caches.
    const wholeRuns: number[] = [], perCheck = new Map<string, number[]>();
    for (let run = 0; run < RUNS; run++) {
      const copy = structuredClone(state);
      const started = performance.now();
      assert.deepEqual(validateState(copy, CONTENT), [], name + ' validates');
      wholeRuns.push(performance.now() - started);
      const parts = structuredClone(state);
      for (const [label, check] of STATE_VALIDATORS) {
        const begun = performance.now(); check(parts, CONTENT);
        (perCheck.get(label) ?? perCheck.set(label, []).get(label)!).push(performance.now() - begun);
      }
    }
    const wholeMedian = median(wholeRuns); whole += wholeMedian;
    let areas = 0;
    for (const [label, times] of perCheck) { const value = median(times); areas += value; totals.set(label, (totals.get(label) ?? 0) + value); }
    totals.set('(shared checks in validateState)', (totals.get('(shared checks in validateState)') ?? 0) + Math.max(0, wholeMedian - areas));
  }
  const rows = [...totals].sort((a, b) => b[1] - a[1]);
  const lines = [`validateState, median of ${RUNS} runs, summed over ${SAVES.length} saves: ${whole.toFixed(1)} ms`,
    'rank  ms        share  check',
    ...rows.map(([label, ms], index) => `${String(index + 1).padStart(4)}  ${ms.toFixed(1).padStart(8)}  ${(100 * ms / whole).toFixed(1).padStart(5)}%  ${label}`)];
  console.log(lines.join('\n'));
  assert.equal(rows.length, STATE_VALIDATORS.length + 1);
});

// Times the engine's hot paths on a late-game save. Run with: npm run bench
// Optional argument: a save file path (defaults to the largest bundled late-game fixture).
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { CONTENT } from '../src/content/catalog';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';

const file = process.argv[2] ?? new URL('../tests/fixtures/systems-036-active-published.json', import.meta.url).pathname;
const text = readFileSync(file, 'utf8');
const loaded = deserializeState(text, CONTENT);
if (!loaded.ok) throw new Error(loaded.error);
const start = loaded.state;

function time(label: string, runs: number, work: () => void): number {
  const samples: number[] = [];
  for (let run = 0; run < runs; run++) { const began = performance.now(); work(); samples.push(performance.now() - began); }
  samples.sort((a, b) => a - b);
  const median = samples[Math.floor(samples.length / 2)];
  console.log(label.padEnd(34) + median.toFixed(1).padStart(8) + ' ms median' + ('  (min ' + samples[0].toFixed(1) + ', max ' + samples.at(-1)!.toFixed(1) + ', ' + runs + ' runs)'));
  return median;
}

console.log(`Save: week ${start.week}, ${(text.length / 1024).toFixed(0)} KB on disk, ${Object.keys(start.random).length} saved streams, ${Object.keys(start.commandReceipts).length} receipts`);
time('validateState', 7, () => { validateState(start, CONTENT); });
time('previewCommand (rename)', 7, () => { previewCommand(start, { kind: 'rename_company', name: 'Bench' }, CONTENT); });
time('submitCommand (rename)', 7, () => { const result = submitCommand(start, { kind: 'rename_company', name: 'Bench' }, CONTENT); if (!result.accepted) throw new Error(result.reason?.message); });
time('serializeState', 5, () => { serializeState(start, CONTENT); });
// The same week repeated gives a stable figure; consecutive weeks show the spread.
time('advanceWeek (same week, repeated)', 11, () => { const tick = advanceWeek(start, CONTENT); if (!tick.accepted) throw new Error(tick.reason?.message); });
let state = start;
const began = performance.now();
for (let week = 0; week < 16; week++) { const tick = advanceWeek(state, CONTENT); if (!tick.accepted) throw new Error(tick.reason?.message); state = tick.state; }
console.log('advanceWeek (16 consecutive weeks)'.padEnd(34) + ((performance.now() - began) / 16).toFixed(1).padStart(8) + ' ms mean');

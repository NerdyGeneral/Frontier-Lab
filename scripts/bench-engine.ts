// Times the engine's hot paths on a late-game save. Run with: npm run bench
// Optional argument: a save file path (defaults to the largest bundled late-game fixture).
// Expansion comparison: npm run bench -- --expansion-1.1 /path/to/alpha.10.1
// Research era comparison: npm run bench -- --expansion-1.2 /path/to/alpha.11
// Industry comparison: npm run bench -- --expansion-1.3 /path/to/alpha.12
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type CommandPayload } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { measureExpansionBaseline } from '../tests/fixtures/expansion11-baseline';
import { playExpansionOperations } from '../tests/fixtures/expansion11-operations-campaign';

function time(label: string, runs: number, work: () => void): number {
  const samples: number[] = [];
  for (let run = 0; run < runs; run++) { const began = performance.now(); work(); samples.push(performance.now() - began); }
  samples.sort((a, b) => a - b);
  const median = samples[Math.floor(samples.length / 2)];
  console.log(label.padEnd(34) + median.toFixed(1).padStart(8) + ' ms median' + ('  (min ' + samples[0].toFixed(1) + ', max ' + samples.at(-1)!.toFixed(1) + ', ' + runs + ' runs)'));
  return median;
}

function benchmarkSnapshot(file: string): void {
  const text = readFileSync(file, 'utf8');
  const loaded = deserializeState(text, CONTENT);
  if (!loaded.ok) throw new Error(loaded.error);
  const start = loaded.state;
  console.log(`Save: week ${start.week}, ${(text.length / 1024).toFixed(0)} KB on disk, ${Object.keys(start.commandReceipts).length} receipts`);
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
}

function benchmarkExpansion(baselineRoot: string): void {
  const previous = measureExpansionBaseline(baselineRoot, fileURLToPath(new URL('..', import.meta.url)));
  process.env.FRONTIER_ENGINE_STRICT = '0';
  const { run } = playExpansionOperations();
  const state = run.state, owner = state.playerCompanyId;
  const window = run.cpuTickMs.slice(199);
  const meanCpu = window.reduce((sum, elapsed) => sum + elapsed, 0) / window.length;
  const save = serializeState(state);
  const currentBytes = Buffer.byteLength(save), normalizedBytes = Buffer.byteLength(JSON.stringify(JSON.parse(save)));
  const timeRatio = meanCpu / previous.meanCpuMs, sizeRatio = currentBytes / previous.rawBytes;
  console.log(`advanceWeek (weeks 200–260) ${meanCpu.toFixed(1)} ms mean CPU / ${previous.meanCpuMs.toFixed(1)} ms released baseline (${timeRatio.toFixed(3)}x)`);
  console.log(`Week 260 raw save ${currentBytes} bytes / ${previous.rawBytes} bytes released baseline (${sizeRatio.toFixed(3)}x)`);
  console.log(`Week 260 compact JSON ${normalizedBytes} bytes / ${previous.normalizedBytes} bytes released baseline (${(normalizedBytes / previous.normalizedBytes).toFixed(3)}x)`);
  const assignment = state.slices.fleet.assignments[`${owner}:data-curator`];
  const candidates: CommandPayload[] = Object.values(state.slices.models.reports)
    .filter(report => report.companyId === owner && report.modelId !== assignment?.modelId)
    .map(report => ({ kind: 'assign_model_slot', slotId: 'data-curator', modelId: report.modelId, reportId: report.id, scaleCU: U / 2, oversightBps: 5000 }));
  const payload = candidates.find(candidate => previewCommand(state, candidate, CONTENT).accepted);
  assert.ok(payload, 'The campaign needs a qualified alternate model for the assignment benchmark.');
  const assignmentMedian = time('previewCommand (assign_model_slot)', 21, () => { previewCommand(state, payload, CONTENT); });
  assert.ok(timeRatio <= 1.15, `Tick mean ${timeRatio.toFixed(3)}x exceeds the 1.15x baseline budget.`);
  assert.ok(sizeRatio <= 1.15, `Raw save ${sizeRatio.toFixed(3)}x exceeds the 1.15x baseline budget.`);
  assert.ok(assignmentMedian <= 25, `Assignment preview ${assignmentMedian.toFixed(1)} ms exceeds 25 ms.`);
}

async function benchmarkReleasedWeeks(baselineRoot: string, expansion: '1.2' | '1.3'): Promise<void> {
  const previous = resolve(baselineRoot);
  const current = fileURLToPath(new URL('..', import.meta.url));
  const fixture = expansion === '1.3' ? 'expansion13-alpha12-chip-foundry-queued.json' : 'expansion12-alpha11-fleet-queued.json';
  const previousVersion = expansion === '1.3' ? '1.0.0-alpha.12' : '1.0.0-alpha.11';
  const timeLimit = expansion === '1.3' ? 1.15 : 1.10;
  const save = readFileSync(new URL(`../tests/fixtures/${fixture}`, import.meta.url), 'utf8');
  process.env.FRONTIER_ENGINE_STRICT = '0';
  const load = async (directory: string, version: string) => {
    const packageVersion = JSON.parse(readFileSync(resolve(directory, 'package.json'), 'utf8')).version;
    assert.equal(packageVersion, version, `Use a checkout of the published ${version} release.`);
    const path = (name: string) => pathToFileURL(resolve(directory, 'src', name)).href;
    const engine: typeof import('../src/core/engine') = await import(path('core/engine.ts'));
    const snapshot: typeof import('../src/core/snapshot') = await import(path('core/snapshot.ts'));
    const portable: typeof import('../src/persistence/portable-save') = await import(path('persistence/portable-save.ts'));
    const loaded = portable.deserializePortableSave(save);
    assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
    return { engine, snapshot, state: loaded.state, samples: [] as number[] };
  };
  const earlier = await load(previous, previousVersion), next = await load(current, CONTENT.version);
  // Interleave both versions to share the same machine load and alternate which runs first.
  for (let week = 0; week < 67; week++) {
    for (const run of week % 2 === 0 ? [earlier, next] : [next, earlier]) {
      const began = process.cpuUsage();
      const tick = run.engine.advanceWeek(run.state, undefined, undefined, { recover: false });
      const cpu = process.cpuUsage(began);
      assert.ok(tick.accepted && !tick.recovered, tick.reason?.message);
      run.state = tick.state;
      if (week >= 6) run.samples.push((cpu.user + cpu.system) / 1000);
    }
  }
  const meanCpu = (samples: number[]) => samples.reduce((sum, tick) => sum + tick, 0) / samples.length;
  const bytes = (run: typeof earlier) => Buffer.byteLength(run.snapshot.serializeState(run.state));
  const earlierMs = meanCpu(earlier.samples), nextMs = meanCpu(next.samples), ratio = nextMs / earlierMs;
  console.log(`Same released save, 61 measured weeks: ${nextMs.toFixed(1)} ms mean CPU vs ${earlierMs.toFixed(1)} ms (${ratio.toFixed(3)}x).`);
  console.log(`Raw saves at the final week: ${bytes(next)} bytes vs ${bytes(earlier)} bytes.`);
  assert.ok(ratio <= timeLimit, `Weekly advance exceeds the ${timeLimit.toFixed(2)}x CPU budget.`);
  if (expansion === '1.3') {
    const growth = Buffer.byteLength(JSON.stringify(next.state)) - Buffer.byteLength(JSON.stringify(earlier.state));
    const industryBytes = Buffer.byteLength(JSON.stringify(next.state.slices.industry));
    const peakRatio = Math.max(...next.samples) / Math.max(...earlier.samples);
    console.log(`Industry state: ${industryBytes} bytes. Overall JSON growth: ${growth} bytes. Peak CPU ratio: ${peakRatio.toFixed(3)}x.`);
    assert.ok(industryBytes <= 80_000 && growth <= 250_000, 'Industry exceeds the save-growth budget.');
    assert.ok(peakRatio <= 2, 'Peak weekly advance exceeds the 2x CPU budget.');
  }
}

if (process.argv[2] === '--expansion-1.1') {
  assert.ok(process.argv[3], 'Supply a local alpha.10.1 source checkout.');
  benchmarkExpansion(process.argv[3]);
} else if (process.argv[2] === '--expansion-1.2') {
  assert.ok(process.argv[3], 'Supply a local checkout of alpha.11.');
  await benchmarkReleasedWeeks(process.argv[3], '1.2');
} else if (process.argv[2] === '--expansion-1.3') {
  assert.ok(process.argv[3], 'Supply a local checkout of alpha.12.');
  await benchmarkReleasedWeeks(process.argv[3], '1.3');
} else {
  benchmarkSnapshot(process.argv[2] ?? fileURLToPath(new URL('../tests/fixtures/systems-036-active-published.json', import.meta.url)));
}

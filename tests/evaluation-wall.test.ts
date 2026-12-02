import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import type { EvaluationSuiteId, GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { drawNamed, drawOnce } from '../src/core/random';
import { deserializeState } from '../src/core/snapshot';

const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');

test('a one-shot draw equals the first draw of a saved stream and stores nothing', () => {
  const state = createInitialState();
  for (const key of ['lab:eval:abc:0:technical', 'lab:eval:abc:0:execution', 'lab:eval:def:17:behavior']) {
    const saved = drawNamed(state, key);
    assert.equal(drawOnce(state.seed, key), saved.value);
    assert.ok(saved.value >= 0 && saved.value < 1);
  }
  assert.notEqual(drawOnce(state.seed, 'lab:eval:abc:0:technical'), drawOnce(state.seed, 'lab:eval:abc:1:technical'));
  assert.notEqual(drawOnce(state.seed, 'lab:eval:abc:0:technical'), drawOnce(state.seed + '-other', 'lab:eval:abc:0:technical'));
  assert.throws(() => drawOnce(state.seed, '__proto__'));
  assert.deepEqual(state.random, {});
});

// Before stateless draws, every evaluated case saved a stream entry forever. This late
// campaign already held 3,930 of them, and 36 more ordinary evaluations pushed the record
// past the 10,000-entry limit, after which no week could ever finish.
test('a long campaign can keep evaluating models without growing saved randomness', () => {
  const loaded = deserializeState(readFileSync(join(directory, 'polish-035-active-published.json'), 'utf8'), CONTENT);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  let state: GameState = loaded.state;
  const player = state.playerCompanyId, streamsAtStart = Object.keys(state.random).length;
  const reportsAtStart = Object.keys(state.slices.models.reports).length;
  const suites: EvaluationSuiteId[] = ['expanded-capabilities-1', 'advanced-capabilities-1', 'behavior-cases-1', 'basic-conversation-1'];
  const requested = new Set<string>();
  let submitted = 0;
  for (let week = 0; week < 12; week++) {
    let queued = 0;
    for (const suiteId of suites) for (const model of Object.values(state.slices.models.versions)) {
      if (model.companyId !== player || queued >= 4) continue;
      const pair = model.id + '|' + suiteId;
      if (requested.has(pair)) continue;
      requested.add(pair);
      if (Object.values(state.slices.models.reports).some(report => report.modelId === model.id && (report.suiteId ?? 'basic-conversation-1') === suiteId)) continue;
      const result = submitCommand(state, { kind: 'evaluate_model', modelId: model.id, suiteId }, CONTENT, 'wall-' + submitted);
      if (!result.accepted) continue;
      state = result.state; queued += 1; submitted += 1;
    }
    const tick = advanceWeek(state, CONTENT);
    assert.ok(tick.accepted, `Week ${state.week + 1} must finish: ${tick.reason?.message}`);
    state = tick.state;
  }
  assert.ok(submitted >= 36, `Expected at least 36 evaluations, queued ${submitted}.`);
  assert.ok(Object.keys(state.slices.models.reports).length >= reportsAtStart + 30, 'The evaluations must produce reports.');
  assert.equal(Object.keys(state.random).length, streamsAtStart, 'Evaluations must not save per-draw streams.');
  assert.deepEqual(validateState(state, CONTENT), []);
});

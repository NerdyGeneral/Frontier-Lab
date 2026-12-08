import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../src/core/engine';
import { serializeState } from '../src/core/snapshot';
import { STUDIO_TASKS, resolveStudioIntent } from '../src/core/studio-tasks';

// A named task is only a way into its owner panel. The panel itself keeps the
// form values; acting in place is covered by the Studio command-flow UI tests.
test('W31B-N01: each named people or compute entry resolves its own task with the existing owner and no game mutation', () => {
  const game = createInitialState(), before = serializeState(game);
  const entries = [
    ['hire-staff', 'people'], ['assign-staff', 'people'],
    ['allocate-compute', 'compute'], ['rent-compute', 'compute'],
  ] as const;
  for (const [task, owner] of entries) {
    assert.equal(STUDIO_TASKS[task].owner, owner);
    assert.equal(STUDIO_TASKS[task].pauseOnEntry, true);
    assert.deepEqual(resolveStudioIntent(game, { kind: 'task', task }), { ok: true, panel: owner, task });
  }
  assert.equal(serializeState(game), before, 'Opening a named choice cannot queue a command or advance the week');
});

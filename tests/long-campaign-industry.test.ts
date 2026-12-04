import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, validateState } from '../src/core/engine';
import { deserializeState, MAX_SNAPSHOT_BYTES, serializeState } from '../src/core/snapshot';
import { isActComplete } from '../src/modules/industry-acts';
import type { GameState } from '../src/contracts/types';

const cash = (state: GameState): number => Object.values(state.slices.company.companies).reduce((sum, company) => sum + company.cashCents, 0);

test('a paid Act III lab continues deterministically to Week 520 within save bounds', context => {
  const strict = process.env.FRONTIER_ENGINE_STRICT;
  process.env.FRONTIER_ENGINE_STRICT = '0';
  try {
    const text = readFileSync(join(__dirname, 'fixtures', 'act-iii-complete.json'), 'utf8');
    const loaded = deserializeState(text);
    assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
    const run = () => {
      let state = loaded.state;
      while (state.week < 520) {
        const previous = cash(state);
        const next = advanceWeek(state, CONTENT, undefined, { recover: false });
        assert.ok(next.accepted, next.reason?.message);
        state = next.state;
        assert.ok(state.lastTick);
        assert.equal(cash(state) - previous, state.lastTick.receivedCents - state.lastTick.chargedCents,
          `Cash conservation at Week ${state.week}`);
      }
      return state;
    };
    const state = run();
    assert.equal(canonicalStateHash(state), canonicalStateHash(run()));
    assert.ok(isActComplete(state, 'III'));
    assert.deepEqual(validateState(state), []);
    const save = serializeState(state);
    const bytes = Buffer.byteLength(save), industryBytes = Buffer.byteLength(JSON.stringify(state.slices.industry));
    assert.ok(bytes <= MAX_SNAPSHOT_BYTES && industryBytes <= 80_000);
    const reloaded = deserializeState(save);
    assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
    assert.equal(canonicalStateHash(reloaded.state), canonicalStateHash(state));
    context.diagnostic(`Week 520 state ${bytes} bytes, industry ${industryBytes} bytes.`);
  } finally {
    if (strict === undefined) delete process.env.FRONTIER_ENGINE_STRICT;
    else process.env.FRONTIER_ENGINE_STRICT = strict;
  }
});

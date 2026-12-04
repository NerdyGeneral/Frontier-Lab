import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { canonicalStateHash, canonicalStringify, freezeDeep, rememberFor } from '../src/core/canonical';
import { createReadSnapshot } from '../src/core/read-snapshot';
import { deserializeState, serializeState } from '../src/core/snapshot';

const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
const late = readFileSync(join(directory, 'systems-036-active-published.json'), 'utf8');

/** Run with the engine's strict flag set as given, restoring the suite's own setting. */
function inMode<T>(strict: boolean, run: () => T): T {
  const previous = process.env.FRONTIER_ENGINE_STRICT;
  process.env.FRONTIER_ENGINE_STRICT = strict ? '1' : '0';
  try { return run(); } finally { if (previous === undefined) delete process.env.FRONTIER_ENGINE_STRICT; else process.env.FRONTIER_ENGINE_STRICT = previous; }
}

/** A late campaign played for six weeks with ordinary commands, saved and reloaded midway. */
function play(strict: boolean): { hashes: string[]; saved: string } {
  return inMode(strict, () => {
    const loaded = deserializeState(late, CONTENT);
    assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
    let state: GameState = loaded.state;
    const hashes: string[] = [];
    const unevaluated = Object.values(state.slices.models.versions).filter(model => model.companyId === state.playerCompanyId
      && !Object.values(state.slices.models.reports).some(report => report.modelId === model.id && report.suiteId === 'expanded-capabilities-1')).slice(0, 3);
    const commands: CommandPayload[][] = [
      [{ kind: 'rename_company', name: 'Mode Check Lab' }, ...unevaluated.slice(0, 2).map(model => ({ kind: 'evaluate_model' as const, modelId: model.id, suiteId: 'expanded-capabilities-1' as const }))],
      [], [{ kind: 'rename_company', name: 'Mode Check Lab II' }], [], [], [],
    ];
    for (const [week, payloads] of commands.entries()) {
      for (const [index, payload] of payloads.entries()) {
        const queued = submitCommand(state, payload, CONTENT, `mode-${week}-${index}`);
        assert.ok(queued.accepted, queued.reason?.message); state = queued.state;
      }
      const tick = advanceWeek(state, CONTENT);
      assert.ok(tick.accepted, tick.reason?.message); state = tick.state;
      hashes.push(canonicalStateHash(state));
      if (week === 2) { const reloaded = deserializeState(serializeState(state, CONTENT), CONTENT); assert.ok(reloaded.ok); state = reloaded.state; }
    }
    return { hashes, saved: serializeState(state, CONTENT) };
  });
}

test('the fast path and the fully checked path play the same campaign to the same saves', () => {
  const checked = play(true), fast = play(false);
  assert.deepEqual(fast.hashes, checked.hashes);
  assert.equal(fast.saved, checked.saved);
  assert.equal(new Set(checked.hashes).size, checked.hashes.length, 'each week must actually change the state');
});

test('skipping repeat validation never trusts a state the engine did not produce', () => {
  inMode(false, () => {
    const valid = createInitialState();
    const queued = submitCommand(valid, { kind: 'rename_company', name: 'Trusted' });
    assert.ok(queued.accepted, queued.reason?.message);
    // A copy is a different object, so nothing is remembered about it.
    const forged = structuredClone(queued.state);
    forged.slices.company.companies[forged.playerCompanyId].cashCents = -1;
    assert.ok(validateState(forged, CONTENT).length > 0);
    assert.equal(advanceWeek(forged, CONTENT).accepted, false);
    assert.equal(submitCommand(forged, { kind: 'rename_company', name: 'Forged' }).accepted, false);
    assert.throws(() => serializeState(forged, CONTENT));
    // The public validator is never skipped, even for a remembered object edited in place.
    queued.state.slices.company.companies[queued.state.playerCompanyId].cashCents = -1;
    assert.ok(validateState(queued.state, CONTENT).length > 0);
  });
});

test('a malformed command is refused at submission on the fast path too', () => {
  inMode(false, () => {
    const first = submitCommand(createInitialState(), { kind: 'rename_company', name: 'Known valid' });
    assert.ok(first.accepted, first.reason?.message);
    const state = first.state; // produced by the engine, so its repeat validation is skipped
    for (const payload of [
      { kind: 'hire_staff', role: 'wizard' }, { kind: 'set_cloud_capacity', cu: Number.NaN }, { kind: 'rename_company', name: '' },
      { kind: 'take_emergency_loan', extra: true }, { kind: 'prepare_data' }, { kind: 'allocate_compute', serving: 1.5, development: 0, research: 0 },
    ]) {
      const result = submitCommand(state, payload as never, CONTENT);
      assert.equal(result.accepted, false, JSON.stringify(payload) + ' must be refused');
      assert.equal(result.state, state);
    }
    assert.equal(submitCommand(state, { kind: 'rename_company', name: 'Fine' }, CONTENT, '__proto__').accepted, false);
  });
});

test('canonical text is remembered only for records frozen all the way down', () => {
  const record = { b: [1, 2, { c: 'x' }], a: { d: null, e: true } };
  const plain = canonicalStringify(record);
  assert.equal(plain, '{"a":{"d":null,"e":true},"b":[1,2,{"c":"x"}]}');
  const frozen = freezeDeep(structuredClone(record));
  assert.equal(canonicalStringify(frozen), plain);
  assert.equal(canonicalStringify(frozen), plain, 'a remembered text must equal a fresh one');

  // A mutable record is recomputed every time.
  const live = structuredClone(record);
  assert.equal(canonicalStringify(live), plain);
  live.a.e = false;
  assert.notEqual(canonicalStringify(live), plain);

  // Frozen only at the top: a child can still change, so nothing may be remembered.
  const shallowChild = { n: 1 }, shallow = Object.freeze({ child: shallowChild });
  const wrapper = freezeDeep({ shallow });
  assert.equal(canonicalStringify(wrapper), '{"shallow":{"child":{"n":1}}}');
  shallowChild.n = 2;
  assert.equal(canonicalStringify(wrapper), '{"shallow":{"child":{"n":2}}}');
});

test('weekly read snapshots preserve aliases and isolate mutable collection internals', () => {
  const state = createInitialState();
  const alias = { value: 3 };
  const compute = Object.assign(state.slices.compute, { fixture: [alias, alias] });
  const data = Object.assign(state.slices.data, { fixture: new Map([['key', 4]]) });
  const read = createReadSnapshot();
  const first = read(state);
  const copiedCompute = first.slices.compute as typeof compute;
  const copiedData = first.slices.data as typeof data;
  assert.notEqual(copiedCompute, compute);
  assert.equal(copiedCompute.fixture[0], copiedCompute.fixture[1]);
  assert.notEqual(copiedCompute.fixture[0], alias);
  assert.ok(Object.isFrozen(copiedCompute.fixture[0]));
  assert.equal(rememberFor(copiedCompute.fixture[0], 'memo', () => true), true);
  assert.equal(rememberFor(copiedCompute.fixture[0], 'memo', () => false), true);
  copiedData.fixture.set('key', 8);
  const second = read(state);
  assert.equal(second.slices.compute, first.slices.compute, 'a stable plain slice can share its immutable view');
  assert.equal((second.slices.data as typeof data).fixture.get('key'), 4);
  assert.equal(data.fixture.get('key'), 4);
});

test('results are remembered per frozen record and key, and never for a mutable record', () => {
  let calls = 0;
  const compute = () => ({ value: ++calls });
  const frozen = freezeDeep({ id: 'slice' }), live = { id: 'slice' };
  assert.equal(rememberFor(frozen, 'k', compute).value, 1);
  assert.equal(rememberFor(frozen, 'k', compute).value, 1, 'the same record and key reuse the result');
  assert.equal(rememberFor(frozen, 'other', compute).value, 2);
  assert.equal(rememberFor(freezeDeep({ id: 'slice' }), 'k', compute).value, 3, 'an equal but different record is not the same record');
  assert.equal(rememberFor(live, 'k', compute).value, 4);
  assert.equal(rememberFor(live, 'k', compute).value, 5, 'a mutable record is always recomputed');
  assert.ok(Object.isFrozen(rememberFor(frozen, 'k', compute)), 'a shared result cannot be edited by one caller');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CANARY_RULES } from '../src/content/wave27-canary';
import { PREPARED_RELEASE_RULES } from '../src/content/wave9-releases';
import { RELEASE_REHEARSAL_RULES } from '../src/content/wave9-rehearsals';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import type { CanaryObservation, CanaryRelease } from '../src/contracts/wave27-canary';
import type { ReleasePreparationWork } from '../src/contracts/wave9-releases';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { ALPHA_5_BACKFILLS } from '../src/core/migrations-alpha5';
import { backfillAlpha5Releases } from '../src/core/migrations-alpha5-releases';
import { deserializeState } from '../src/core/snapshot';
import { canaryThresholds } from '../src/modules/release-canary';
import { getCanaryFixture } from './fixtures/wave27-canary';

// A prepared release keeps the caps it started with, and a release canary keeps the meter,
// prices and thresholds it started with and the decision it recorded on each observation. These
// tests change the live tables (and a stored message's wording) for one test and check that late
// saves still validate, that a stopped canary stays stopped for its recorded reason, that a
// running canary finishes under its own thresholds, and that a new canary uses the new ones.

const ALPHA_4 = '1.0.0-alpha.4';
function load(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : name + ': ' + loaded.error);
  return loaded.state;
}
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
const step = (state: GameState) => { const result = advanceWeek(state); assert.equal(result.accepted, true, result.reason?.message); return result.state; };
const queue = (state: GameState, payload: CommandPayload) => { const result = submitCommand(state, payload); assert.equal(result.accepted, true, result.reason?.message); return result.state; };
const canaries = (state: GameState) => Object.values(state.slices.products.canaryReleases ?? {});

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
/** Run `body` with the canary, prepared-release and rehearsal rules changed, then put every number back. */
function withChangedReleaseRules<T>(body: () => T): T {
  const saved = structuredClone({ canary: CANARY_RULES, release: PREPARED_RELEASE_RULES, rehearsal: RELEASE_REHEARSAL_RULES });
  try {
    // Any difference at all now counts as a regression, and the floors and limits all move.
    Object.assign(CANARY_RULES as Mutable<typeof CANARY_RULES>, { regressionBps: 0, maximumCostRatioBps: 10001, minimumFulfillmentBps: 9000,
      severeConfidentErrorBps: 4000, severeMinimumSamples: 50, maximumObservations: 5, minimumSample: 200, maximumBudgetCUw: 16 * U });
    Object.assign(PREPARED_RELEASE_RULES as Mutable<typeof PREPARED_RELEASE_RULES>, { weeklyWork: U / 2, weeklyStaff: U / 2, forwardWork: 3 * U, forwardStaff: 3 * U,
      rollbackWork: 2 * U, rollbackStaff: 2 * U, rollbackWeeks: 9, normalSessionMemory: 30_000_000, longSessionMemory: 90_000_000 });
    Object.assign(RELEASE_REHEARSAL_RULES, { cases: 60, exchangesPerCase: 50, reviewStaff: 2 * U });
    return body();
  } finally {
    Object.assign(CANARY_RULES as Mutable<typeof CANARY_RULES>, saved.canary);
    Object.assign(PREPARED_RELEASE_RULES as Mutable<typeof PREPARED_RELEASE_RULES>, saved.release);
    Object.assign(RELEASE_REHEARSAL_RULES, saved.rehearsal);
  }
}

test('a late save keeps its stopped canary, prepared releases and rehearsals when the release rules and stop wording change', () => {
  const state = load('wave27-canary-published.json'), [stopped] = canaries(state);
  assert.equal(stopped.status, 'stopped'); assert.equal(stopped.stopCode, 'regression');
  const decision = stopped.observations.at(-1)!.decision;
  assert.deepEqual([decision.status, decision.code], ['stopped', 'regression'], 'the stop is a recorded decision with its reason code');
  assert.ok(Object.values(state.slices.products.preparedReleases ?? {}).length > 0 && Object.values(state.slices.products.releaseRehearsals ?? {}).length > 0);
  // The save's stop message was written with older wording.
  const reworded = structuredClone(state), record = canaries(reworded)[0];
  record.lastMessage = record.incident!.message = 'Canary halted: the candidate answered worse than the incumbent.';
  withChangedReleaseRules(() => {
    for (const save of [state, reworded]) assert.deepEqual(validateState(save), [], 'stored thresholds, caps and wording are history, not today\'s rules');
    let current = reworded;
    for (let week = 0; week < 3; week++) current = step(current);
    const after = canaries(current)[0];
    assert.equal(after.status, 'stopped'); assert.equal(after.stopCode, 'regression');
    assert.deepEqual(after.observations, record.observations);
    assert.equal(after.incident!.message, record.incident!.message);
    assert.deepEqual(validateState(current), []);
  });
});

test('a running canary finishes under the thresholds it started with, and a new canary uses the new ones', () => {
  const f = getCanaryFixture('qualifying'), id = f.canaryId;
  const expected = f.observed.slices.products.canaryReleases![id];
  assert.equal(expected.status, 'qualified');
  assert.deepEqual(f.scheduled.slices.products.canaryReleases![id].qualificationThresholds, canaryThresholds());
  withChangedReleaseRules(() => {
    assert.deepEqual(validateState(f.scheduled), []);
    // Under today's rules this candidate would regress; under its own it qualifies exactly as before.
    let running = f.scheduled;
    for (let week = 0; week < 10 && !['stopped', 'qualified'].includes(running.slices.products.canaryReleases![id].status); week++) running = step(running);
    const finished = running.slices.products.canaryReleases![id];
    assert.equal(finished.status, 'qualified');
    assert.deepEqual(finished, expected);
    assert.deepEqual(validateState(running), []);
    // A canary started now stores today's changed thresholds and is judged by them.
    let fresh = step(queue(f.beforeCanary, { kind: 'start_release_canary', ...f.options, sampleFloor: Math.max(f.options.sampleFloor, CANARY_RULES.minimumSample) }));
    const started = canaries(fresh).find(item => item.status === 'scheduled')!;
    assert.deepEqual(started.qualificationThresholds, canaryThresholds());
    assert.equal(started.qualificationThresholds.regressionBps, 0);
    for (let week = 0; week < 10 && ['scheduled', 'collecting'].includes(fresh.slices.products.canaryReleases![started.id].status); week++) fresh = step(fresh);
    const judged = fresh.slices.products.canaryReleases![started.id];
    assert.equal(judged.status, 'stopped'); assert.equal(judged.stopCode, 'regression');
    assert.deepEqual(validateState(fresh), []);
  });
});

test('recorded canary decisions and stored terms still refuse edits that break their consistency', () => {
  const f = getCanaryFixture(), id = f.canaryId;
  const corruptions: Array<(row: CanaryRelease) => void> = [
    row => { row.observations.at(-1)!.decision.code = 'headroom'; },
    row => { row.observations.at(-1)!.decision.status = 'qualified'; row.observations.at(-1)!.decision.code = null; },
    row => { row.observations.at(-1)!.decision.assessment.candidateSamples++; },
    row => { row.observations.at(-1)!.decision.remainingBudgetCUw++; },
    row => { row.observations.at(-1)!.decision.severity = 'severe'; },
    row => { row.qualificationThresholds.regressionBps = 10001; },
    row => { row.meter.candidate.work++; },
    row => { row.prices.inputCentsPerMillion++; },
    row => { delete (row.observations.at(-1) as Partial<CanaryObservation>).decision; },
  ];
  for (const corrupt of corruptions) {
    const bad = structuredClone(f.observed); corrupt(bad.slices.products.canaryReleases![id]);
    assert.ok(validateState(bad).length > 0, corrupt.toString());
  }
  // Raising the stored regression threshold so far that nothing regressed contradicts the recorded stop.
  const lenient = structuredClone(f.observed); lenient.slices.products.canaryReleases![id].qualificationThresholds.regressionBps = 10000;
  assert.ok(validateState(lenient).some(issue => /stop does not follow/.test(issue.message)));
});

/** Remove what the alpha.4 to alpha.5 step adds for releases and canaries, as an alpha.4 build wrote the save. */
function asAlpha4(state: GameState): GameState {
  const old = structuredClone(state);
  for (const release of Object.values(old.slices.products.preparedReleases ?? {})) {
    for (const work of [release, release.rollback] as (Partial<ReleasePreparationWork> | undefined)[]) if (work) { delete work.weeklyWorkCap; delete work.weeklyStaffCap; }
  }
  for (const canary of canaries(old) as Partial<CanaryRelease>[]) {
    delete canary.meter; delete canary.prices; delete canary.qualificationThresholds;
    for (const observation of canary.observations! as Partial<CanaryObservation>[]) delete observation.decision;
  }
  old.contentVersion = ALPHA_4; old.buildVersion = ALPHA_4;
  return old;
}

test('an alpha.4 save is backfilled with the caps, meters, prices, thresholds and decisions its releases and canaries had', () => {
  assert.ok(ALPHA_5_BACKFILLS.includes(backfillAlpha5Releases));
  // The backfill rebuilds exactly what the live game writes, from the canary's own records.
  for (const kind of ['regression', 'qualifying', 'api'] as const) {
    const live = getCanaryFixture(kind).observed, old = asAlpha4(live);
    backfillAlpha5Releases(old);
    assert.deepEqual(old.slices.products.canaryReleases, live.slices.products.canaryReleases, kind);
    assert.deepEqual(old.slices.products.preparedReleases, live.slices.products.preparedReleases, kind);
  }
  const current = load('wave27-canary-published.json'), old = asAlpha4(current);
  const first = deserializeState(envelope(old)), second = deserializeState(envelope(old));
  assert.ok(first.ok, first.ok ? '' : first.error);
  assert.equal(first.migratedFrom, ALPHA_4);
  assert.deepEqual(first.state.slices.products, current.slices.products);
  assert.deepEqual(validateState(first.state), []);
  assert.deepEqual(second, first);
  // Frozen alpha.4 values, whatever the live rules say.
  withChangedReleaseRules(() => {
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    const [canary] = canaries(loaded.state);
    assert.deepEqual(canary.qualificationThresholds, { regressionBps: 500, maximumCostRatioBps: 15000, minimumFulfillmentBps: 9800, severeConfidentErrorBps: 2500, severeMinimumSamples: 20, maximumObservations: 8 });
    assert.ok(Object.values(loaded.state.slices.products.preparedReleases!).every(release => release.weeklyWorkCap === U && release.weeklyStaffCap === U));
  });
});

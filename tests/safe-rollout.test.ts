import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { GameState } from '../src/contracts/types';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { activeSafeRollout, getSafeRolloutStatus } from '../src/core/safe-rollout';
import { backfillSafeRolloutChoice } from '../src/core/migrations-alpha16-safe-rollout';
import { getCanaryCandidateFixture } from './fixtures/wave27-canary';
import { withoutAlpha16Fields } from './fixtures/alpha16-fields';

const rehearsalsOf = (state: GameState, productId: string) => Object.values(state.slices.products.releaseRehearsals ?? {}).filter(item => item.productId === productId);
const journalSince = (state: GameState, week: number) => state.journal.filter(entry => entry.week >= week).map(entry => entry.message);

type Stage = NonNullable<ReturnType<typeof getSafeRolloutStatus>>['stage'];

function startRollout(kind: 'regression' | 'qualifying') {
  const { run, productId, candidateModelId } = getCanaryCandidateFixture(kind);
  const startWeek = run.state.week, sourceModelId = run.state.slices.products.deployments[run.state.slices.products.offers[productId].deploymentId].modelId;
  const manualCommands = run.commands.length;
  run.queue({ kind: 'start_release_rehearsal', productId, candidateModelId, autoAdvance: true });
  run.step();
  const rehearsalId = rehearsalsOf(run.state, productId).find(item => item.candidateModelId === candidateModelId)!.id;
  assert.equal(run.state.slices.products.releaseRehearsals![rehearsalId].autoAdvance, true, 'Choosing Safe rollout is stored on the comparison it starts.');
  const status = () => getSafeRolloutStatus(run.state, run.state.slices.products.releaseRehearsals![rehearsalId])!;
  const runUntil = (stages: Stage[], label: string) => {
    run.until(state => stages.includes(getSafeRolloutStatus(state, state.slices.products.releaseRehearsals![rehearsalId])!.stage), 40, label);
    return status();
  };
  return { run, status, runUntil, productId, candidateModelId, sourceModelId, startWeek, playerCommands: () => run.commands.length - manualCommands };
}

test('a safe rollout carries a passing candidate from rehearsal through the live test to the switch with no further clicks', () => {
  const { run, runUntil, productId, candidateModelId, startWeek, playerCommands } = startRollout('qualifying');
  const status = runUntil(['switched', 'stopped'], 'Safe rollout outcome');
  assert.equal(playerCommands(), 1, 'The player chose Safe rollout once; every later step was queued by the rollout.');
  assert.equal(status.stage, 'switched', status.note);
  const offer = run.state.slices.products.offers[productId];
  assert.equal(run.state.slices.products.deployments[offer.deploymentId].modelId, candidateModelId);
  assert.ok(status.canary, 'The live test ran on paid requests before the switch.');
  assert.equal(status.canary!.status, 'promoted');
  assert.equal(status.release?.status, 'released');
  // Each step was an ordinary admitted command, so its receipt exists.
  const steps = Object.keys(run.state.commandReceipts).filter(id => id.startsWith('safe-rollout-'));
  assert.equal(steps.length, 3, 'preparation, live test and switch were queued');
  assert.ok(steps.every(id => run.state.commandReceipts[id].status === 'accepted'));
  const results = journalSince(run.state, startWeek);
  assert.ok(results.some(message => message.startsWith('Safe rollout complete:') && message.includes(offer.name)), 'Results report the switch.');
  assert.equal(activeSafeRollout(run.state, productId), null);
});

test('a live test that fails stops the rollout, rolls traffic back, discards the prepared switch and reports why', () => {
  const { run, runUntil, status, productId, sourceModelId, startWeek } = startRollout('qualifying');
  const live = runUntil(['live-test', 'switched', 'stopped'], 'Live test');
  assert.equal(live.stage, 'live-test', live.note);
  run.until(() => status().canary?.status === 'scheduled', 4, 'Live test scheduled');
  // Serving capacity collapses during the live test: the live test's own stop rule ends it.
  run.queue({ kind: 'allocate_compute', serving: 1, development: run.fleet.allocation.development, research: run.fleet.allocation.research });
  const stopped = runUntil(['stopped', 'switched'], 'Live test outcome');
  assert.equal(stopped.stage, 'stopped', stopped.note);
  assert.equal(stopped.canary?.status, 'stopped', 'Every request went back to the current model.');
  run.step(2);
  const after = status();
  assert.equal(after.release?.status, 'discarded', 'The prepared switch was rolled back.');
  const offer = run.state.slices.products.offers[productId];
  assert.equal(run.state.slices.products.deployments[offer.deploymentId].modelId, sourceModelId, 'The current model kept serving.');
  const results = journalSince(run.state, startWeek);
  assert.ok(results.some(message => message.startsWith('Safe rollout of') && message.includes('stopped during the live test')), results.join(' | '));
  assert.equal(activeSafeRollout(run.state, productId), null);
  assert.ok(!run.state.queuedCommands.some(command => command.id.startsWith('safe-rollout-')), 'Nothing more is queued.');
});

test('a rehearsal that fails stops the rollout before anything is prepared', () => {
  const { run, runUntil, productId, sourceModelId, startWeek } = startRollout('regression');
  const status = runUntil(['switched', 'stopped'], 'Safe rollout outcome');
  assert.equal(status.stage, 'stopped', status.note);
  assert.equal(status.release, null, 'A failed rehearsal prepares nothing.');
  assert.match(status.note, /useful answers|confident errors/);
  const offer = run.state.slices.products.offers[productId];
  assert.equal(run.state.slices.products.deployments[offer.deploymentId].modelId, sourceModelId, 'The current model kept serving.');
  run.step(2);
  assert.ok(!run.state.queuedCommands.some(command => command.id.startsWith('safe-rollout-')));
  const results = journalSince(run.state, startWeek).filter(message => message.startsWith('Safe rollout of'));
  assert.equal(results.length, 1, 'One Results entry, not one a week.');
  assert.match(results[0], /stopped after the rehearsal/);
});

test('a comparison started on its own never advances by itself, and rivals keep their own commands', () => {
  const { run, productId, candidateModelId } = getCanaryCandidateFixture('qualifying');
  run.queue({ kind: 'start_release_rehearsal', productId, candidateModelId });
  run.until(state => rehearsalsOf(state, productId).some(item => item.status === 'complete'), 20, 'Comparison result');
  run.step(3);
  const rehearsal = rehearsalsOf(run.state, productId)[0];
  assert.equal(rehearsal.autoAdvance, false);
  assert.equal(Object.values(run.state.slices.products.preparedReleases ?? {}).filter(item => item.rehearsalId === rehearsal.id).length, 0);
  assert.ok(!run.state.queuedCommands.some(command => command.id.startsWith('safe-rollout-')));
  assert.ok(Object.values(run.state.slices.products.releaseRehearsals ?? {}).every(item => item.companyId === run.state.playerCompanyId || !item.autoAdvance));
});

test('old saves load unchanged apart from the comparison choice, which is false', () => {
  const text = readFileSync(join(__dirname, 'fixtures', 'alpha15-paid-canary-scheduled.json'), 'utf8');
  const original = JSON.parse(gunzipSync(Buffer.from(JSON.parse(text).payload, 'base64')).toString('utf8')).state as GameState;
  const loaded = deserializePortableSave(text);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.equal(loaded.migratedFrom, '1.0.0-alpha.15');
  // Apart from the new choice, every saved comparison is exactly as the old release wrote it.
  assert.deepEqual(withoutAlpha16Fields(loaded.state).slices.products.releaseRehearsals, original.slices.products.releaseRehearsals);
  const before = Object.values(original.slices.products.releaseRehearsals ?? {});
  const after = loaded.state.slices.products.releaseRehearsals ?? {};
  assert.ok(before.length > 0, 'This save holds release comparisons.');
  for (const rehearsal of before) {
    assert.equal((rehearsal as { autoAdvance?: boolean }).autoAdvance, undefined);
    assert.deepEqual(after[rehearsal.id], { ...rehearsal, autoAdvance: false });
  }
  // The backfill is idempotent and safe on a state with no comparisons.
  const again = structuredClone(loaded.state); backfillSafeRolloutChoice(again); assert.deepEqual(again, loaded.state);
  const empty = structuredClone(loaded.state); delete empty.slices.products.releaseRehearsals; backfillSafeRolloutChoice(empty);
  assert.equal(empty.slices.products.releaseRehearsals, undefined);
});

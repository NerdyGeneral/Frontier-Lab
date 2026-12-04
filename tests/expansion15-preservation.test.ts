import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, previewCommand } from '../src/core/engine';
import { deserializePortableSave, serializePortableSave } from '../src/persistence/portable-save';

const fixtureDirectory = typeof __dirname === 'string'
  ? join(__dirname, 'fixtures')
  : join(process.cwd(), 'tests', 'fixtures');

function loadPredecessor(name: string) {
  const raw = readFileSync(join(fixtureDirectory, name), 'utf8');
  const loaded = deserializePortableSave(raw);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.equal(loaded.migratedFrom, '1.0.0-alpha.14.3');
  assert.ok(loaded.workspace);
  assert.equal(canonicalStateHash(loaded.workspace), 'c5e991ce');
  assert.equal(loaded.state.contentVersion, CONTENT.version);
  assert.equal(loaded.state.slices.compute.modelServingCosts, undefined);
  return { state: loaded.state, workspace: loaded.workspace };
}

// Released alpha.14.3 produced these checksums immediately before and after
// one ordinary week. Compare those fields after accounting for the changed wear rule.
function predecessorDigest(state: GameState, wearChanges: readonly { assetKey: string; previousWear: number; currentWear: number }[] = []) {
  const game = Object.fromEntries(Object.entries(state).filter(([key]) => key !== 'contentVersion' && key !== 'buildVersion'));
  const industry = { ...state.slices.industry, condition: { ...state.slices.industry.condition } };
  delete industry.supply;
  for (const { assetKey, previousWear, currentWear } of wearChanges) {
    const row = industry.condition[assetKey];
    assert.equal(row.lastWearBps, currentWear, assetKey);
    industry.condition[assetKey] = { ...row, lastWearBps: previousWear, conditionBps: row.conditionBps + currentWear - previousWear };
  }
  const { modelServingCosts: _costs, ...compute } = state.slices.compute;
  return canonicalStateHash({ ...game, slices: { ...state.slices, industry, compute } });
}

function advance(state: GameState) {
  const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  assert.equal(tick.recovered, undefined, tick.recovered?.cause.message);
  assert.equal(tick.state.slices.compute.modelServingCosts?.week, tick.state.week);
  return tick.state;
}

function assertRoundtrip(state: GameState, workspace: ReturnType<typeof loadPredecessor>['workspace']) {
  const reloaded = deserializePortableSave(serializePortableSave(state, workspace));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  assert.deepEqual(reloaded.state, state);
  assert.deepEqual(reloaded.workspace, workspace);
}

const buy = { kind: 'buy_materials', region: 'africa', commodity: 'kits', quantity: 1, useContract: false } as const;

test('the old rack purchase and an early portable lab keep the same cash and queue', () => {
  const predecessor = loadPredecessor('expansion15-alpha143-rack-queued.json');
  assert.equal(predecessor.state.week, 10);
  assert.equal(predecessorDigest(predecessor.state), 'c62b913f');
  const order = predecessor.state.queuedCommands.find(command => command.id === 'command-80');
  assert.equal(order?.payload.kind, 'order_rack');
  assert.equal(order?.reservedCents, 2_720_000);
  assert.equal(previewCommand(predecessor.state, buy).accepted, false);
  assertRoundtrip(predecessor.state, predecessor.workspace);

  const next = advance(predecessor.state);
  assert.equal(predecessorDigest(next), '0d5ee1a9');
  assert.equal(next.commandReceipts['command-80']?.status, 'accepted');
  assert.equal(next.slices.company.companies[next.playerCompanyId].cashCents, 971_600);
  assert.equal(previewCommand(next, buy).accepted, false);
});

test('old Act IV completion does not change a reserved fab order or activate supply', () => {
  const predecessor = loadPredecessor('expansion15-alpha143-act-iv-fab-queued.json');
  const orderId = 'alpha143-after-act-iv-fab-order';
  const batchId = 'chip-batch-' + orderId;
  assert.equal(predecessorDigest(predecessor.state), 'be461621');
  assert.equal(predecessor.state.slices.world.actIV.completedWeek, 462);
  assert.equal(predecessor.state.queuedCommands.find(command => command.id === orderId)?.reservedCents, 448_000);
  assert.equal(previewCommand(predecessor.state, buy).accepted, false);

  const next = advance(predecessor.state);
  assert.equal(predecessorDigest(next, [
    { assetKey: 'fab:fab-expansion13-factory-command-52', previousWear: 200, currentWear: 137 },
  ]), '309cdcc3');
  assert.equal(next.commandReceipts[orderId]?.status, 'accepted');
  const batch = next.slices.industry.fabBatches[batchId];
  assert.equal(batch.paidCents, 448_000);
  assert.equal(batch.status, 'complete');
  assert.equal(canonicalStateHash(batch), '3b5a2bce');
  assert.equal(next.slices.company.postedFacts[batch.paymentFactId], true);
  assert.equal(next.slices.world.actIV.completedWeek, 462);
  assert.equal(next.slices.industry.supply?.openedWeek ?? null, null);
  assert.equal(previewCommand(next, buy).accepted, false);
  assertRoundtrip(next, predecessor.workspace);
});

test('an archived model keeps serving while a genuine grouped evaluation settles', () => {
  const predecessor = loadPredecessor('expansion15-alpha143-archived-live-and-evaluation-queued.json');
  const archiveId = 'model-wave11-natural-command-3';
  const productId = 'product:natural-business-command-67';
  const batchId = 'alpha143-eval-with-live-archive';
  assert.equal(predecessorDigest(predecessor.state), 'db201cee');
  const previousModel = predecessor.state.slices.models.versions[archiveId];
  assert.equal(previousModel.archived, true);
  assert.equal(predecessor.state.slices.products.offers[productId].publicModelId, archiveId);
  assertRoundtrip(predecessor.state, predecessor.workspace);

  const next = advance(predecessor.state);
  assert.equal(predecessorDigest(next, [
    ...Array.from({ length: 7 }, (_, index) => ({ assetKey: `rack:rack-wave8-scale-command-${index + 4}`, previousWear: 100, currentWear: 44 })),
    { assetKey: 'rack:rack-wave8-scale-command-11', previousWear: 100, currentWear: 42 },
    { assetKey: 'rack:rack-command-3396-1', previousWear: 100, currentWear: 0 },
    { assetKey: 'rack:rack-paid-industrial-browser-path-command-5-1', previousWear: 100, currentWear: 17 },
  ]), 'be835c29');
  assert.deepEqual(next.slices.models.versions[archiveId], previousModel);
  assert.equal(next.slices.products.offers[productId].publicModelId, archiveId);
  assert.equal(next.slices.products.offers[productId].status, 'active');
  assert.equal(next.commandReceipts[batchId]?.status, 'accepted');
  for (const member of ['0', '1']) {
    assert.equal(next.commandReceipts[batchId + ':evaluation:' + member]?.status, 'accepted');
  }
});

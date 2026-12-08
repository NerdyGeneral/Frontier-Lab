import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameState } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { createInitialState } from '../src/core/engine';
import { canonicalStringify, freezeDeep } from '../src/core/canonical';
import { getStudioJourney } from '../src/core/studio-journey';
import { resolveStudioIntent } from '../src/core/studio-tasks';
import { fixtureState } from './fixtures/wave25-studio';

let published: GameState | undefined;
function multipleCandidates(): GameState {
  published ??= fixtureState('wave16-snapshot.json');
  return structuredClone(published);
}

function olderResult(game: GameState) {
  const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === game.playerCompanyId && run.status === 'complete')
    .sort((a, b) => (a.completedWeek ?? a.startedWeek) - (b.completedWeek ?? b.startedWeek));
  assert.ok(runs.length > 1);
  const run = runs[0];
  assert.notEqual(run.outputModelId, runs.at(-1)!.outputModelId);
  const report = Object.values(game.slices.models.reports).find(item => item.companyId === game.playerCompanyId && item.modelId === run.outputModelId);
  assert.ok(report);
  return { run, report };
}

test('W30B-T01: preparation and training-data intents resolve the exact owned dataset without selecting another packet', () => {
  const game = createInitialState();
  game.slices.data.packets['packet-b'] = { ...structuredClone(CONTENT.starterData), id: 'packet-b', name: 'Selected dataset B', companyId: game.playerCompanyId };
  const before = canonicalStringify(game);
  freezeDeep(game);
  for (const kind of ['data', 'training-data'] as const) {
    assert.deepEqual(resolveStudioIntent(game, { kind, packetId: 'packet-b' }), {
      ok: true, panel: kind === 'data' ? 'data' : 'lab-projects', task: kind === 'data' ? 'prepare-data' : 'train-model',
      target: { kind, packetId: 'packet-b' },
    });
    assert.equal(resolveStudioIntent(game, { kind, packetId: 'missing' }).ok, false);
  }
  assert.equal(canonicalStringify(game), before);
});

test('W30B-T02: data intents reject foreign and unowned nonstarter packets, retaining the authored starter exception', () => {
  for (const kind of ['data', 'training-data'] as const) {
    for (const disposition of ['foreign', 'unowned'] as const) {
      const game = createInitialState();
      const packet = { ...structuredClone(CONTENT.starterData), id: 'packet-b', companyId: disposition === 'foreign' ? 'another-company' : undefined };
      game.slices.data.packets[packet.id] = packet;
      const result = resolveStudioIntent(game, { kind, packetId: packet.id });
      assert.equal(result.ok, false);
      if (!result.ok) assert.match(result.reason, /Choose another dataset/);
    }
    const game = createInitialState();
    delete game.slices.data.packets[CONTENT.starterData.id].companyId;
    assert.equal(resolveStudioIntent(game, { kind, packetId: CONTENT.starterData.id }).ok, true);
    game.slices.data.packets[CONTENT.starterData.id].companyId = 'another-company';
    assert.equal(resolveStudioIntent(game, { kind, packetId: CONTENT.starterData.id }).ok, false);
  }
});

test('an archived exact dataset remains inspectable and refuses a new training intent', () => {
  const game = createInitialState();
  const packet = game.slices.data.packets[CONTENT.starterData.id];
  packet.archived = true;
  assert.equal(resolveStudioIntent(game, { kind: 'data', packetId: packet.id }).ok, true);
  const training = resolveStudioIntent(game, { kind: 'training-data', packetId: packet.id });
  assert.equal(training.ok, false);
  if (!training.ok) assert.match(training.reason, /is archived/);
  const journey = getStudioJourney(game, { packetId: packet.id }, []);
  assert.match(journey.title, /is archived/);
  assert.deepEqual(journey.primary.action, { kind: 'train' });
});

test('W30B-T03: the older training output and its report remain the exact first-launch target', () => {
  const game = multipleCandidates(), { run, report } = olderResult(game);
  for (const product of Object.values(game.slices.products.offers)) if (product.companyId === game.playerCompanyId && product.kind === 'basic-chat') delete game.slices.products.offers[product.id];
  const before = canonicalStringify(game);
  freezeDeep(game);
  assert.deepEqual(resolveStudioIntent(game, { kind: 'first-launch', candidateId: run.outputModelId, reportId: report.id }), {
    ok: true, panel: 'product', task: 'launch-basic-chat', target: { kind: 'first-launch', modelId: run.outputModelId, reportId: report.id },
  });
  assert.equal(canonicalStringify(game), before);
});

test('W30B-T04: missing or foreign candidates and missing, foreign or mismatched launch reports are explicit failures', () => {
  const base = multipleCandidates(), { run, report } = olderResult(base);
  for (const disposition of ['missing-model', 'foreign-model', 'missing-report', 'foreign-report', 'mismatched-report']) {
    const game = structuredClone(base);
    if (disposition === 'missing-model') delete game.slices.models.versions[run.outputModelId];
    if (disposition === 'foreign-model') game.slices.models.versions[run.outputModelId].companyId = 'another-company';
    if (disposition === 'missing-report') delete game.slices.models.reports[report.id];
    if (disposition === 'foreign-report') game.slices.models.reports[report.id].companyId = 'another-company';
    if (disposition === 'mismatched-report') game.slices.models.reports[report.id].modelId = CONTENT.seedModel.id;
    const result = resolveStudioIntent(game, { kind: 'first-launch', candidateId: run.outputModelId, reportId: report.id });
    assert.equal(result.ok, false, disposition);
    if (!result.ok) assert.match(result.reason, /unavailable/);
  }
});

test('W30B-T05: an existing Basic Chat returns its product identity while retaining the intended candidate and report', () => {
  const game = multipleCandidates(), { run, report } = olderResult(game);
  const product = Object.values(game.slices.products.offers).find(item => item.companyId === game.playerCompanyId && item.kind === 'basic-chat');
  assert.ok(product);
  assert.deepEqual(resolveStudioIntent(game, { kind: 'first-launch', candidateId: run.outputModelId, reportId: report.id }), {
    ok: true, panel: 'product', task: 'launch-basic-chat', target: { kind: 'first-launch', modelId: run.outputModelId, reportId: report.id, existingProductId: product.id },
  });
});

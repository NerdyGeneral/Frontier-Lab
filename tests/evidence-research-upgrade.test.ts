import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { canonicalStateHash } from '../src/core/canonical';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { containsEvidenceResearchFeatures } from '../src/core/evidence-research-version';

// A published, paid Week 771 campaign captured before either new discovery.
// The engine runner transpiles suites to CommonJS, where import.meta is unavailable.
const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
const published = readFileSync(join(directory, 'connected-037-paid-published.json'), 'utf8');

function restoredCampaign(): GameState {
  const restored = deserializeState(published);
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  return restored.state;
}

function ownedModelRecords(game: GameState) {
  const owned = <T extends { companyId: string }>(items: Record<string, T>) => Object.fromEntries(Object.entries(items).filter(([, value]) => value.companyId === game.playerCompanyId));
  return { versions: owned(game.slices.models.versions), reports: owned(game.slices.models.reports),
    trainingRuns: owned(game.slices.models.trainingRuns), evaluationRuns: owned(game.slices.models.evaluationRuns) };
}

test('a progressed campaign earns the new branch without rewriting earlier models, evidence or installations', () => {
  let game = restoredCampaign();
  const previousModels = structuredClone(ownedModelRecords(game));
  const previousInstalls = structuredClone(game.slices.products.efficiencyInstalls);
  const previousKnowledge = [...game.slices.research.completed];
  assert.equal(containsEvidenceResearchFeatures(game), false);
  assert.equal(previewCommand(game, { kind: 'start_research', researchId: 'R8B' }, CONTENT).accepted, false);
  const queued = submitCommand(game, { kind: 'start_research', researchId: 'R1B' }, CONTENT, 'upgrade-workload-research');
  assert.ok(queued.accepted, queued.reason?.message);
  game = queued.state;
  for (let weeks = 0; !game.slices.research.completed.includes('R1B') && weeks < 20; weeks++) {
    const advanced = advanceWeek(game, CONTENT);
    assert.ok(advanced.accepted, advanced.reason?.message);
    game = advanced.state;
  }
  assert.ok(game.slices.research.completed.includes('R1B'));
  assert.deepEqual(ownedModelRecords(game), previousModels, 'Discovery measures no model and grants no new weights or reports.');
  assert.deepEqual(game.slices.products.efficiencyInstalls, previousInstalls, 'Existing installations keep their paid protocol.');
  assert.deepEqual(game.slices.research.completed, [...previousKnowledge, 'R1B'].sort());
  const project = Object.values(game.slices.research.projects).find(item => item.researchId === 'R1B' && item.companyId === game.playerCompanyId)!;
  assert.equal(game.slices.company.ledger.filter(entry => entry.id === project.id + ':fee').length, 1);
  assert.equal(previewCommand(game, { kind: 'start_research', researchId: 'R8B' }, CONTENT).accepted, true);
  const reloaded = deserializeState(serializeState(game, CONTENT, { compress: true }));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  assert.deepEqual(reloaded.state, game);
  assert.deepEqual(validateState(reloaded.state, CONTENT), []);
  const next = advanceWeek(game, CONTENT), replay = advanceWeek(reloaded.state, CONTENT);
  assert.ok(next.accepted, next.reason?.message);
  assert.ok(replay.accepted, replay.reason?.message);
  assert.deepEqual(next.state, replay.state, 'The expanded branch remains deterministic after a save round-trip.');
});

test('new research, evaluation and calibration cannot be imported under an older content header', () => {
  const mutations: Array<(game: GameState) => void> = [
    game => { game.slices.research.completedByCompany[game.playerCompanyId].push('R1B'); },
    game => { game.queuedCommands.push({ id: 'future-workload-test', companyId: game.playerCompanyId, issuedForWeek: game.week + 1,
      payload: { kind: 'evaluate_model', modelId: 'seed-0', suiteId: 'workload-slices-1' } }); },
    game => { game.queuedCommands.push({ id: 'future-calibrated-route', companyId: game.playerCompanyId, issuedForWeek: game.week + 1,
      payload: { kind: 'install_product_efficiency', productId: 'product:natural-business-command-163', method: 'routing', secondaryModelId: 'seed-0',
        calibration: { primaryReportId: 'unearned-primary', secondaryReportId: 'unearned-secondary', qualityFloorBps: 7500 } } }); },
  ];
  for (const mutate of mutations) {
    const game = restoredCampaign();
    game.contentVersion = '0.37.0';
    mutate(game);
    assert.equal(containsEvidenceResearchFeatures(game), true);
    const envelope = JSON.stringify({ format: 'frontier-lab', schemaVersion: game.schemaVersion, contentVersion: game.contentVersion,
      checksum: canonicalStateHash(game), state: game });
    const result = deserializeState(envelope);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /Workload evaluation and calibrated routing/);
  }
});

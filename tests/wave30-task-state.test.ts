import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { createInitialState } from '../src/core/engine';
import { serializeState } from '../src/core/snapshot';
import { freezeDeep } from '../src/core/canonical';
import {
  STUDIO_PANEL_TITLES, STUDIO_TASKS, getStudioTaskForPanel, isStudioPanelId, isStudioTaskId, resolveStudioIntent,
} from '../src/core/studio-tasks';
import type { StudioIntent } from '../src/core/studio-tasks';
import { fixtureState } from './fixtures/wave25-studio';

let published: GameState | undefined;
function multipleCandidates(): GameState {
  published ??= fixtureState('wave16-snapshot.json');
  return structuredClone(published);
}

test('W30-T01: named task registry maps each task to one retained owner and rejects unknown anchors', () => {
  assert.equal(Object.keys(STUDIO_TASKS).length, 49);
  assert.equal(new Set(Object.values(STUDIO_TASKS).map(task => task.owner)).size, 40);
  assert.equal(getStudioTaskForPanel('supply-chain'), 'supply-chain');
  assert.equal(getStudioTaskForPanel('customer-briefs'), 'customer-brief');
  assert.deepEqual(Object.entries(STUDIO_TASKS).filter(([, task]) => task.owner === 'product').map(([id]) => id), ['launch-basic-chat', 'manage-basic-chat']);
  assert.deepEqual(Object.entries(STUDIO_TASKS).filter(([, task]) => task.owner === 'models').map(([id]) => id), ['evaluate-model', 'manage-model-library']);
  assert.deepEqual(Object.entries(STUDIO_TASKS).filter(([, task]) => task.owner === 'research').map(([id]) => id), ['research-method']);
  assert.deepEqual(Object.entries(STUDIO_TASKS).filter(([, task]) => task.owner === 'research-programs').map(([id]) => id), ['architecture-research']);
  assert.deepEqual(Object.entries(STUDIO_TASKS).filter(([, task]) => task.owner === 'accreditation').map(([id]) => id), ['research-program']);
  assert.deepEqual(Object.entries(STUDIO_TASKS).filter(([, task]) => task.owner === 'business').map(([id]) => id), ['company-decision', 'raise-capital']);
  assert.deepEqual(Object.entries(STUDIO_TASKS).filter(([, task]) => task.owner === 'patents-licensing').map(([id]) => id), ['file-patent', 'license-patent']);
  const defaults: Partial<Record<(typeof STUDIO_TASKS)[keyof typeof STUDIO_TASKS]['owner'], keyof typeof STUDIO_TASKS>> = {
    product: 'launch-basic-chat', models: 'evaluate-model', people: 'staffing', compute: 'compute-decision', research: 'research-method',
    business: 'company-decision', 'patents-licensing': 'file-patent', fleet: 'fill-slot',
    'world-governments': 'world-certification', 'world-containment': 'world-safety', 'contracts-tenders': 'procurement-bid',
    consortiums: 'research-consortium', market: 'commission-intelligence',
  };
  assert.deepEqual(STUDIO_TASKS['architecture-research'], { owner: 'research-programs', title: 'Architecture research', pauseOnEntry: true });
  assert.deepEqual(STUDIO_TASKS['development-plan'], { owner: 'development-plans', title: 'Develop a model · delegated', pauseOnEntry: true });
  assert.deepEqual(STUDIO_TASKS['model-challenge'], { owner: 'model-challenges', title: 'Run a research challenge', pauseOnEntry: true });
  for (const [id, task] of Object.entries(STUDIO_TASKS)) {
    assert.ok(task.title.trim());
    assert.equal(task.pauseOnEntry, true);
    assert.equal(getStudioTaskForPanel(task.owner), defaults[task.owner] ?? id);
    assert.equal(isStudioTaskId(id), true);
  }
  for (const panel of Object.keys(STUDIO_PANEL_TITLES)) assert.equal(isStudioPanelId(panel), true);
  for (const value of ['constructor', '__proto__', 'toString', 'unknown', '']) {
    assert.equal(isStudioPanelId(value), false);
    assert.equal(isStudioTaskId(value), false);
    assert.equal(getStudioTaskForPanel(value), null);
  }
  assert.equal(getStudioTaskForPanel('product'), 'launch-basic-chat', '30B registers the ordinary first Basic Chat launch form');
  const game = createInitialState(CONTENT);
  for (const [task, panel] of [['fill-slot', 'fleet'], ['respond-incident', 'public-trust'], ['raise-capital', 'business'],
    ['technology-trial', 'sandboxes-trials'], ['file-patent', 'patents-licensing'], ['license-patent', 'patents-licensing'],
    ['energy-decision', 'energy'], ['reliability-decision', 'reliability'], ['site-decision', 'sites'],
    ['fab-decision', 'fabs'], ['cloud-sale', 'cloud-sales'], ['sandbox-run', 'fleet']] as const) {
    assert.deepEqual(resolveStudioIntent(game, { kind: 'task', task }), { ok: true, panel, task });
  }
  assert.deepEqual(resolveStudioIntent(game, { kind: 'task', task: 'architecture-research' }), {
    ok: true, panel: 'research-programs', task: 'architecture-research',
  });
  for (const [task, owner] of [['development-plan', 'development-plans'], ['model-challenge', 'model-challenges']] as const) {
    assert.deepEqual(resolveStudioIntent(game, { kind: 'task', task }), { ok: true, panel: owner, task });
  }
});

test('W30-T02: an older training result resolves its exact output while newer candidates exist', () => {
  const game = multipleCandidates();
  const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === game.playerCompanyId && run.status === 'complete')
    .sort((a, b) => a.completedWeek! - b.completedWeek!);
  assert.ok(runs.length > 1);
  assert.notEqual(runs[0].outputModelId, runs.at(-1)!.outputModelId);
  const before = serializeState(game);
  freezeDeep(game);
  assert.deepEqual(resolveStudioIntent(game, { kind: 'training-result', runId: runs[0].id }), {
    ok: true, panel: 'models', target: { kind: 'training-result', runId: runs[0].id, modelId: runs[0].outputModelId },
  });
  assert.equal(serializeState(game), before, 'resolving a result must not advance or rewrite the lab');
});

test('W30-T03: reports carry their actual model and suite; releases carry both selected entities', () => {
  const game = multipleCandidates();
  const report = Object.values(game.slices.models.reports).find(item => item.companyId === game.playerCompanyId && item.suiteId === 'expanded-capabilities-1')!;
  const product = Object.values(game.slices.products.offers).find(item => item.companyId === game.playerCompanyId)!;
  assert.ok(report);
  assert.ok(product);
  assert.deepEqual(resolveStudioIntent(game, { kind: 'report', reportId: report.id }), {
    ok: true, panel: 'models', target: { kind: 'report', reportId: report.id, modelId: report.modelId, suiteId: report.suiteId },
  });
  assert.deepEqual(resolveStudioIntent(game, { kind: 'product-candidate', productId: product.id, candidateId: report.modelId }), {
    ok: true, panel: 'release-desk', target: { kind: 'product-candidate', productId: product.id, candidateId: report.modelId },
  });
  assert.deepEqual(resolveStudioIntent(game, { kind: 'task', task: 'plan-week' }), { ok: true, panel: 'planner', task: 'plan-week' });
  assert.deepEqual(resolveStudioIntent(game, { kind: 'panel', panel: 'models' }), { ok: true, panel: 'models' });
});

test('W30-T04: missing, foreign and unfinished result targets never fall back to another model', () => {
  const base = multipleCandidates();
  const run = Object.values(base.slices.models.trainingRuns).find(item => item.companyId === base.playerCompanyId && item.status === 'complete')!;
  const report = Object.values(base.slices.models.reports).find(item => item.companyId === base.playerCompanyId && item.modelId === run.outputModelId)!;
  const product = Object.values(base.slices.products.offers).find(item => item.companyId === base.playerCompanyId)!;
  const intents: StudioIntent[] = [
    { kind: 'model', modelId: run.outputModelId }, { kind: 'report', reportId: report.id },
    { kind: 'training-result', runId: run.id },
    { kind: 'product-candidate', productId: product.id, candidateId: run.outputModelId },
  ];
  for (const disposition of ['missing', 'foreign'] as const) {
    const game = structuredClone(base);
    if (disposition === 'missing') delete game.slices.models.versions[run.outputModelId];
    else game.slices.models.versions[run.outputModelId].companyId = 'another-company';
    for (const intent of intents) {
      const resolved = resolveStudioIntent(game, intent);
      assert.equal(resolved.ok, false, disposition + ': ' + intent.kind);
      if (!resolved.ok) assert.match(resolved.reason, /unavailable/);
    }
  }
  const unfinished = structuredClone(base);
  unfinished.slices.models.trainingRuns[run.id].status = 'running';
  assert.deepEqual(resolveStudioIntent(unfinished, { kind: 'training-result', runId: run.id }), {
    ok: false, reason: 'This training run has not produced a completed output yet.',
  });
  const foreign = structuredClone(base);
  foreign.slices.models.trainingRuns[run.id].companyId = 'another-company';
  foreign.slices.models.reports[report.id].companyId = 'another-company';
  foreign.slices.products.offers[product.id].companyId = 'another-company';
  for (const intent of intents.slice(1)) assert.equal(resolveStudioIntent(foreign, intent).ok, false);
  for (const intent of [
    { kind: 'model', modelId: 'missing' }, { kind: 'report', reportId: 'missing' },
    { kind: 'training-result', runId: 'missing' }, { kind: 'product-candidate', productId: 'missing', candidateId: run.outputModelId },
  ] as StudioIntent[]) assert.equal(resolveStudioIntent(base, intent).ok, false);
});

test('W30-T15: navigation intents leave authoritative state byte-for-byte unchanged', () => {
  const game = createInitialState(CONTENT), saved = serializeState(game);
  freezeDeep(game);
  for (const intent of [{ kind: 'panel', panel: 'data' }, { kind: 'task', task: 'train-model' },
    { kind: 'model', modelId: CONTENT.seedModel.id }] as const) assert.equal(resolveStudioIntent(game, intent).ok, true);
  assert.equal(serializeState(game), saved);
});


test('continuing from an older saved version opens that exact training draft without scheduling it', () => {
  const game = multipleCandidates();
  const completed = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === game.playerCompanyId && run.status === 'complete')
    .sort((a, b) => a.startedWeek - b.startedWeek);
  const older = completed[0].outputModelId, newer = completed.at(-1)!.outputModelId;
  assert.notEqual(older, newer);
  const intent = { kind: 'training-base', baseModelId: older } as const;
  const specialOutputs = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId
    && (model.runtimeVariant || model.trainingRunId && game.slices.models.trainingRuns[model.trainingRunId]?.plan?.adapter));
  assert.ok(specialOutputs.some(model => model.runtimeVariant));
  assert.ok(specialOutputs.some(model => model.trainingRunId && game.slices.models.trainingRuns[model.trainingRunId]?.plan?.adapter));
  for (const model of specialOutputs) {
    assert.equal(resolveStudioIntent(game, { kind: 'training-base', baseModelId: model.id }).ok, false);
  }
  const saved = serializeState(game);
  assert.deepEqual(resolveStudioIntent(game, intent), { ok: true, panel: 'lab-projects', task: 'train-model', target: intent });
  assert.equal(serializeState(game), saved);
  delete game.slices.models.versions[older];
  assert.equal(resolveStudioIntent(game, intent).ok, false);
  assert.ok(game.slices.models.versions[newer]);
  game.slices.models.versions[newer].companyId = 'other';
  assert.equal(resolveStudioIntent(game, { kind: 'training-base', baseModelId: newer }).ok, false);
});

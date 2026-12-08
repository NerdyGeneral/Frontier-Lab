import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CONTENT } from '../src/content/catalog';
import type { GameState, ModelVersion } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { getAISystemMetrics } from '../src/modules/ai-systems';
import { commercialReleaseRejection } from '../src/modules/commercial-models';
import { getTrainingPreview } from '../src/modules/lab-planner';
import { getTrueCharacterProfile } from '../src/modules/studio-quirks';
import { getTrainingRunProgress } from '../src/modules/training-insights';
import { workloadModelFingerprint } from '../src/modules/workload-evaluation';
import { deserializePortableSave, serializePortableSave } from '../src/persistence/portable-save';
import { assertOnlyOwnedElectricityBillingDiffers, researchWithoutEmptyLegacyAssistants, withoutExpansionIncidentDraws, withoutExpansionIndustryActivation } from './fixtures/research-assistant-preservation';

const fixtures = join(__dirname, 'fixtures');
const cases = [
  { name: 'proved-deployed', modelId: 'model-stage6-admission-command-4', runId: null, weeks: 12 },
  { name: 'abandoned-bet', modelId: 'model-stage6-admission-command-4', runId: 'training-stage6-alpha8-proof-command-9', weeks: 16 },
  { name: 'experimental-training', modelId: 'model-command-4132', runId: 'training-stage7-saved-state-space-command-1', weeks: 5 },
] as const;
type Scenario = typeof cases[number];

// Preserve pending commands and the real economy. Only new rival choices depend on Stage 7 policy.
const currentRules = withoutExpansionIncidentDraws(createDefaultModules(CONTENT)).map(module => module.id === 'markets'
  ? { ...module, handlers: { ...module.handlers, plan: () => ({}) } } : module);
// Expansion 1.3 bills owned electricity separately once an upgraded lab reaches Industry: a future weekly bill,
// checked against the same weeks without it. The alpha.9 oracles are compared without that activation.
const withoutNewRivalPlans = withoutExpansionIndustryActivation(currentRules);

function oldFields(current: unknown, original: unknown): unknown {
  if (Array.isArray(current) && Array.isArray(original)) return current.map((item, index) => oldFields(item, original[index]));
  if (current === null || original === null || typeof current !== 'object' || typeof original !== 'object'
    || Array.isArray(current) || Array.isArray(original)) return current;
  const record = current as Record<string, unknown>;
  return Object.fromEntries(Object.entries(original).map(([key, item]) => [key, oldFields(record[key], item)]));
}

function modelNumbers(model: ModelVersion) {
  const studio = model.modelDesign?.studio;
  return {
    id: model.id, identity: model.identityFingerprint, workload: workloadModelFingerprint(model), status: model.status,
    skills: model.capabilityBps, advanced: model.advancedCapabilities ?? null, reliability: model.reliabilityBps,
    behavior: model.behavior ?? null, policy: model.policy ?? null, metrics: getAISystemMetrics(model),
    charter: studio?.charter ?? null, character: getTrueCharacterProfile(model), quirk: model.studioQuirk,
    runVersion: model.modelDesign?.spec.run.version ?? null,
    experimental: studio?.experimental ?? [], transfer: studio?.transfer ?? null,
    overTraining: studio?.overTraining ?? null, retrieval: studio?.retrievalNative ?? null,
  };
}

/** The alpha.9 preview fields; `placement` (84076ef, alpha.13) only describes where the queued run would fit. */
function previewFromAlpha9(preview: ReturnType<typeof getTrainingPreview>) {
  const { placement, ...alpha9 } = preview;
  assert.ok(placement.trainingWorkCUw > 0);
  return alpha9;
}

function weekNumbers(state: GameState, { modelId, runId }: Scenario) {
  const owner = state.playerCompanyId, { models, research, products, data, company } = state.slices;
  const player = <T extends { companyId?: string }>(rows: Record<string, T>) => Object.values(rows).filter(row => row.companyId === owner);
  const run = runId ? models.trainingRuns[runId] : undefined;
  const pending = runId ? state.queuedCommands.find(command => 'training-' + command.id === runId)?.payload : undefined;
  const completed = run && run.status === 'complete';
  const { cashCents, arrearsCents } = company.companies[owner];
  return {
    week: state.week, cashCents, arrearsCents,
    model: canonicalStateHash(modelNumbers(models.versions[modelId])),
    modelEvidence: canonicalStateHash(player(models.reports).filter(report => report.modelId === modelId)),
    experiments: canonicalStateHash(player(research.experiments)),
    trials: canonicalStateHash(player(research.trials)),
    trialLogs: canonicalStateHash(player(data.packets).filter(packet => packet.catalogId === 'studio-trial-logs')),
    nativeUpkeep: canonicalStateHash(player(products.studioNativeStores)),
    business: canonicalStateHash(player(products.commercialContracts)),
    assurance: canonicalStateHash(player(products.assuranceContracts ?? {})),
    pending: pending?.kind === 'start_training' ? canonicalStateHash(previewFromAlpha9(getTrainingPreview(state, owner, pending, CONTENT))) : null,
    work: run ? { status: run.status, completedWork: run.completedWork, requiredWork: run.requiredWork, completedWeek: run.completedWeek ?? null,
      plannedIdentity: run.plan?.identity ?? null,
      forecast: completed ? null : canonicalStateHash(getTrainingRunProgress(state, run.id, CONTENT)),
      result: completed ? canonicalStateHash(modelNumbers(models.versions[run.outputModelId])) : null,
      checkpoints: (run.checkpointModelIds ?? []).map(id => canonicalStateHash(modelNumbers(models.versions[id]))),
    } : null,
  };
}

test('real alpha.9 saves keep paid experiments, contracts, retrieval upkeep and unfinished results after upgrading', async (context) => {
  // Standalone alpha.9 play produced these saves. Its original engine at 9a993cc
  // also queued the State-space order and independently produced the weekly fixtures.
  const expected = JSON.parse(readFileSync(join(fixtures, 'training-studio-alpha9-expected.json'), 'utf8')) as
    Record<Scenario['name'], ReturnType<typeof weekNumbers>[]>;
  for (const scenario of cases) await context.test(scenario.name, () => {
    const text = readFileSync(join(fixtures, `training-studio-alpha9-${scenario.name}.json`), 'utf8');
    const envelope = JSON.parse(text);
    const original = JSON.parse(gunzipSync(Buffer.from(envelope.snapshot.payload, 'base64')).toString('utf8')).state as GameState;
    const loaded = deserializePortableSave(text);
    assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
    assert.equal(loaded.migratedFrom, '1.0.0-alpha.9');
    assert.deepEqual(oldFields(loaded.workspace, envelope.workspace), envelope.workspace);
    let state = loaded.state;
    const priorResearch = researchWithoutEmptyLegacyAssistants(original, state);
    for (const key of Object.keys(original.slices) as (keyof GameState['slices'])[]) {
      const prior = key === 'research' ? priorResearch : original.slices[key];
      assert.deepEqual(oldFields(state.slices[key], prior), prior, key);
    }
    for (const key of ['queuedCommands', 'commandReceipts', 'scheduled'] as const) {
      assert.deepEqual(oldFields(state[key], original[key]), original[key], key);
    }

    const model = state.slices.models.versions[scenario.modelId];
    const studio = model.modelDesign?.studio;
    if (scenario.name === 'proved-deployed') {
      assert.equal(commercialReleaseRejection(state, model.id), undefined);
      assert.ok(Object.values(state.slices.research.trials).some(trial => trial.modelId === model.id && trial.result?.accepted));
      assert.ok(Object.values(state.slices.products.studioNativeStores).some(store => store.modelId === model.id && store.grantedStaff === store.requiredStaff));
    } else if (scenario.name === 'abandoned-bet') {
      assert.match(commercialReleaseRejection(state, model.id)?.message ?? '', /prove this design in a trial/i);
      assert.ok(Object.values(state.slices.data.packets).some(packet => packet.companyId === state.playerCompanyId && packet.catalogId === 'studio-trial-logs'));
      assert.equal(state.slices.models.trainingRuns[scenario.runId].status, 'running');
    } else {
      assert.deepEqual(studio?.experimental.map(use => use.researchId).sort(), ['T16', 'T5']);
      assert.ok(studio?.transfer && studio.overTraining?.resultBps);
      const pending = state.queuedCommands.find(command => 'training-' + command.id === scenario.runId)?.payload;
      assert.ok(pending?.kind === 'start_training' && pending.modelDesign);
      assert.equal(pending.modelDesign.architecture.backbone, 'state-space');
      assert.equal(pending.modelDesign.run.version, 1);
    }

    const [saved, ...remaining] = expected[scenario.name];
    assert.equal(remaining.length, scenario.weeks);
    assertOnlyOwnedElectricityBillingDiffers(state, withoutNewRivalPlans, currentRules, scenario.weeks);
    assert.deepEqual(weekNumbers(state, scenario), saved);
    for (const week of remaining) {
      const tick = advanceWeek(state, CONTENT, withoutNewRivalPlans, { recover: false });
      assert.ok(tick.accepted, tick.reason?.message);
      state = tick.state;
      assert.deepEqual(weekNumbers(state, scenario), week, `Week ${state.week}`);
    }
    if (scenario.runId) {
      const run = state.slices.models.trainingRuns[scenario.runId];
      assert.equal(run.status, 'complete');
      assert.equal(run.plan?.modelDesign?.spec.run.version, 1);
    }
    assert.deepEqual(validateState(state), []);
    const reloaded = deserializePortableSave(serializePortableSave(state, loaded.workspace!, CONTENT));
    assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
    assert.deepEqual(reloaded.state, state);
  });
});

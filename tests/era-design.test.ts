import assert from 'node:assert/strict';
import test from 'node:test';
import { AI_SYSTEM_DEFAULTS } from '../src/content/ai-systems';
import { CONTENT } from '../src/content/catalog';
import { ERA_DATA_CATALOG } from '../src/content/era-data';
import { IMPLEMENTED_ERA_TECHNOLOGIES } from '../src/content/research-era-technologies';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { aiSystemShapeRejection, getAISystemEffects, getAISystemResearchIds } from '../src/modules/ai-systems';
import { createEraDesignReceipt } from '../src/modules/era-design';
import { eraPreparationStaff, eraPurchaseQualityBps } from '../src/modules/data-quality';
import { DEFAULT_MODEL_DESIGN, familyMaxMillions, getAISystemForecastModel, getModelDesignForecast } from '../src/modules/model-design';
import { buildCustomTrainingPlan } from '../src/modules/model-design-training';
import { withContextK } from '../src/modules/studio-architecture';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

function foundation(): ModelDesignSpec {
  return { ...structuredClone(DEFAULT_MODEL_DESIGN), mode: 'foundation' };
}

test('era systems use the authored logarithmic work terms and linear account memory', () => {
  const stateful = { ...AI_SYSTEM_DEFAULTS.stateful, stateSlots: 1024 } as const;
  const adaptive = { ...AI_SYSTEM_DEFAULTS.adaptive, maxPasses: 32 } as const;
  const memory = getAISystemEffects(stateful), reasoning = getAISystemEffects(adaptive);
  assert.equal(aiSystemShapeRejection(stateful), undefined);
  assert.equal(aiSystemShapeRejection(adaptive), undefined);
  assert.deepEqual(getAISystemResearchIds(stateful), ['A5', 'A6', 'memory2']);
  assert.deepEqual(getAISystemResearchIds(adaptive), ['A9', 'A10', 'reason3']);
  assert.equal(memory.workspaceMemoryBps, 11304);
  assert.equal(memory.servingWorkBps, 12340);
  assert.equal(memory.evidenceBps, 14840);
  assert.equal(memory.setupFeeBps, 17760);
  assert.equal(memory.latencyBps, 9336);
  assert.equal(memory.sessionMemoryMU, 1_024_000_000);
  assert.equal(getAISystemEffects({ ...stateful, stateSlots: 4096 }).sessionMemoryMU, 4_096_000_000);
  assert.equal(reasoning.computeIntensityBps, 22_600);
  assert.equal(reasoning.sessionMemoryMU, 80_000_000);
  assert.equal(getAISystemEffects({ ...adaptive, maxPasses: 8 }).computeIntensityBps, 17_800);
  assert.equal(withContextK(foundation(), 2048).architecture.contextK, 2048);
});

test('era modifiers stack in research order while new adaptations retain their base operating costs', () => {
  const state = createInitialState(), companyId = state.playerCompanyId, seed = CONTENT.seedModel.id;
  const spec = { ...foundation(), system: { ...AI_SYSTEM_DEFAULTS.stateful } };
  const before = getModelDesignForecast(state, companyId, seed, [], spec);
  assert.equal(before.era, undefined);
  assert.equal(familyMaxMillions(state, companyId, 'frontier'), 500_000);
  state.slices.research.completedByCompany[companyId] = IMPLEMENTED_ERA_TECHNOLOGIES.map(row => row.id);
  const after = getModelDesignForecast(state, companyId, seed, [], spec);
  const era = after.era!;
  assert.equal(familyMaxMillions(state, companyId, 'frontier'), 1_024_000);
  assert.equal(familyMaxMillions(state, companyId, 'large'), 100_000);
  assert.equal(era.servingWorkBps, 8058);
  assert.equal(era.residentMemoryBps, 9700);
  assert.equal(era.computeEfficiencyBps, 16200);
  assert.equal(era.reliabilityFailureBps, 6993);
  assert.equal(era.capacityBonusBps, 400);
  assert.equal(era.sessionMemoryBps, 9200);
  assert.equal(era.retentionDeltaBps, 800);
  assert.equal(era.verifiedDeltaBps, 0);
  assert.equal(era.controlDeltaBps, 600);
  assert.equal(era.methodBonusBps, 0);
  assert.equal(after.workCUw, before.workCUw);
  assert.ok(after.targets.conversation > before.targets.conversation);
  assert.ok(after.residentMU < before.residentMU && after.servingWorkBps < before.servingWorkBps);
  const model = getAISystemForecastModel(spec, after);
  state.slices.models.versions[model.id] = model;
  const continued = getModelDesignForecast(state, companyId, model.id, [], { ...spec, mode: 'adaptation' });
  assert.equal(continued.era!.methodBonusBps, 700);
  assert.equal(continued.residentMU, after.residentMU);
  assert.equal(continued.servingWorkBps, after.servingWorkBps);
  assert.equal(continued.system?.effects.sessionMemoryMU, after.system?.effects.sessionMemoryMU);
  const training = buildCustomTrainingPlan(state, companyId, {
    baseModelId: seed, packetId: CONTENT.starterData.id, modelDesign: { ...spec, run: { ...spec.run, checkpoints: 'every-10' } },
  }, CONTENT);
  assert.ok(training.plan.checkpoints.some(point => point.overheadWork > 0));
  assert.equal(training.plan.checkpointOverheadRequired, 1_700_000_000);
  assert.equal(training.plan.modelDesign!.era!.checkpointOverheadBps, 8500);
  const adaptive = createEraDesignReceipt(state, companyId, { ...spec, system: { ...AI_SYSTEM_DEFAULTS.adaptive } })!;
  assert.equal(adaptive.verifiedDeltaBps, 700);
  assert.equal(adaptive.retentionDeltaBps, 0);
});

test('era data respects its paid research gate and retains the purchased edition through preparation and save', () => {
  const [industrial, world] = ERA_DATA_CATALOG;
  const blocked = submitCommand(createInitialState(), { kind: 'buy_data', catalogId: industrial.id });
  assert.equal(blocked.accepted, false);
  assert.match(blocked.reason?.message ?? '', /Industrial multimodal corpora/);
  const fixture = getCustomizationReadyFixture(['vision2']);
  let { state } = fixture;
  assert.equal(eraPurchaseQualityBps(state, state.playerCompanyId, industrial), 9600);
  const queued = submitCommand(state, { kind: 'buy_data', catalogId: industrial.id });
  assert.equal(queued.accepted, true, queued.reason?.message);
  const purchased = advanceWeek(queued.state);
  assert.equal(purchased.accepted, true, purchased.reason?.message);
  state = purchased.state;
  const packet = state.slices.data.packets[`data-${state.playerCompanyId}-${industrial.id}`];
  assert.equal(packet?.qualityBps, 9600);
  assert.equal(packet?.rawUnits, 1200);
  assert.equal(packet?.advancedCoverageBps?.multimodal, 10000);
  assert.equal(state.slices.company.ledger.some(row => row.sourceId === packet.id && row.amountCents === 4_800_000), true);

  const preparation = submitCommand(state, { kind: 'prepare_data', packetId: packet.id });
  assert.equal(preparation.accepted, true, preparation.reason?.message);
  const started = advanceWeek(preparation.state);
  assert.equal(started.accepted, true, started.reason?.message);
  const decoded = deserializeState(serializeState(started.state));
  assert.ok(decoded.ok, decoded.ok ? undefined : decoded.error);
  assert.equal(decoded.state.slices.data.preparationJobs['preparation-' + preparation.commandId].requiredStaff, industrial.preparationStaff);
  assert.equal(decoded.state.slices.data.packets[packet.id].qualityBps, 9600);
  assert.equal(submitCommand(state, { kind: 'buy_data', catalogId: world.id }).accepted, false);

  const revised = structuredClone(state);
  revised.slices.research.completedByCompany[state.playerCompanyId].push('trial-vision2', 'trial-vision3');
  assert.equal(eraPurchaseQualityBps(revised, state.playerCompanyId, world), 9800);
  assert.equal(eraPurchaseQualityBps(revised, state.playerCompanyId, industrial), 9800);
  assert.equal(eraPreparationStaff(revised, state.playerCompanyId, 5 * U), 4_545_500_000);
  assert.equal(revised.slices.data.packets[packet.id].qualityBps, 9600);

  const run = new NaturalBusinessCampaign(decoded.state, 'era-design-original');
  const modelDesign = { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Industrial language and image model',
    dataMix: { conversation: 0, documents: 60, coding: 0, tools: 0, reasoning: 0, longContext: 0, multimodal: 40 } };
  const modelId = run.train({ baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, recipeId: 'custom-model-adaptation', modelDesign });
  const model = run.state.slices.models.versions[modelId];
  const admitted = run.state.slices.models.trainingRuns[model.trainingRunId!];
  assert.deepEqual(model.modelDesign?.era?.researchIds, ['vision2']);
  assert.equal(model.modelDesign!.era!.capacityBonusBps, 200);
  // Saved receipts are not re-derived from today's era tables (validator rule), so a changed
  // number is caught by the run's own stored copies disagreeing, not by a catalogue lookup.
  const forged = structuredClone(run.state);
  forged.slices.models.trainingRuns[admitted.id].plan!.modelDesign!.era!.capacityBonusBps = 201;
  assert.match(validateState(forged)[0]?.message ?? '', /changed its engineering design/);
  // Crediting research the company never completed contradicts the save's own research record.
  const unearned = structuredClone(run.state);
  assert.equal(unearned.slices.research.completedByCompany[unearned.playerCompanyId].includes('vision3'), false);
  unearned.slices.models.trainingRuns[admitted.id].plan!.modelDesign!.era!.researchIds = ['vision2', 'vision3'];
  assert.ok(validateState(unearned).some(error => /admitted era technologies/.test(error.message)));
});

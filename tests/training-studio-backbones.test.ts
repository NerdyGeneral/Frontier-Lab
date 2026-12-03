import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type GameState, type ModelVersion } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { BACKBONES, CONTEXT_STEPS, HYBRID_RULES } from '../src/content/training-studio-architecture';
import { STUDIO_TEMPLATES } from '../src/content/training-studio-templates';
import { STUDIO_RESEARCH_EVIDENCE } from '../src/content/training-studio-research';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { ALPHA_6_BACKFILLS } from '../src/core/migrations-alpha6';
import { backfillStudioStage3 } from '../src/core/migrations-alpha6-studio';
import { deserializeState } from '../src/core/snapshot';
import { DEFAULT_MODEL_DESIGN, getAISystemForecastModel, getModelDesignForecast, modelDesignRejection, modelDesignShapeRejection, studioResearchIds } from '../src/modules/model-design';
import { buildCustomTrainingPlan, customDesignIdentity } from '../src/modules/model-design-training';
import { BASE_BEHAVIOR, expectedTrainingOutcome } from '../src/modules/lab-planner';
import { getAISystemMetrics } from '../src/modules/ai-systems';
import { researchEvidenceGate } from '../src/modules/research';
import { extendedContextRejection, taskScore } from '../src/modules/product-models';
import { SEGMENT_BY_ID } from '../src/content/wave2-market';
import { backboneRow, getStudioEffects, withBackbone, withContextK } from '../src/modules/studio-architecture';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { getBackboneReadyFixture } from './fixtures/studio-backbones';
import { ARCHETYPES, archetypeNumbers, DESIGN_TABLE, researchLevelTwoState, type ArchetypeId } from './fixtures/studio-archetypes';

const fixtures = join(__dirname, 'fixtures');
const load = (name: string): GameState => { const loaded = deserializeState(readFileSync(join(fixtures, name), 'utf8')); assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); return loaded.state; };
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
const design = (patch: Partial<ModelDesignSpec> = {}): ModelDesignSpec => ({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Backbone test', mode: 'foundation', ...patch });
const template = (id: string): ModelDesignSpec => ({ ...structuredClone(STUDIO_TEMPLATES.find(item => item.id === id)!.design), name: id, mode: 'foundation' });
const customRuns = (state: GameState) => Object.values(state.slices.models.trainingRuns).filter(run => run.plan?.modelDesign);

/** Remove what stage 3 adds, as an alpha.5 build wrote the save. */
function asAlpha5(state: GameState): { old: GameState; specs: number; receipts: number } {
  const old = structuredClone(state); let specs = 0, receipts = 0;
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const bag = node as Record<string, unknown>;
    for (const child of Object.values(bag)) visit(child);
    if (Object.hasOwn(bag, 'computeBudgetCUw') && Object.hasOwn(bag, 'dataMix') && bag.architecture && typeof bag.architecture === 'object') {
      assert.equal((bag.architecture as Record<string, unknown>).backbone, 'transformer'); delete (bag.architecture as Record<string, unknown>).attentionShareBps; specs++;
    }
    if (Object.hasOwn(bag, 'spec') && Object.hasOwn(bag, 'advancedCeilings') && bag.studio && typeof bag.studio === 'object') { delete (bag.studio as Record<string, unknown>).architecture; receipts++; }
  };
  visit(old.slices); visit(old.queuedCommands); visit(old.commandReceipts); visit(old.scheduled);
  old.contentVersion = '1.0.0-alpha.5'; old.buildVersion = '1.0.0-alpha.5';
  return { old, specs, receipts };
}

test('a hybrid at full attention is a transformer and at none is state-space, except its build premium', () => {
  const transformer = getStudioEffects(design()), stateSpace = getStudioEffects(withBackbone(design(), 'state-space'));
  const hybrid = (share: number) => getStudioEffects({ ...design(), architecture: { ...design().architecture, backbone: 'hybrid', attentionShareBps: share } });
  const premium = (effects: ReturnType<typeof getStudioEffects>) => ({ ...effects, setupFeeBps: mulDiv(effects.setupFeeBps, HYBRID_RULES.setupFeePremiumBps, 10000, 'nearest') });
  assert.deepEqual(hybrid(10000), premium(transformer)); assert.deepEqual(hybrid(0), premium(stateSpace));
  assert.equal(backboneRow({ backbone: 'hybrid', attentionShareBps: 10000 }).confidentErrorBps, 10000);
  assert.equal(backboneRow({ backbone: 'hybrid', attentionShareBps: 0 }).confidentErrorBps, backboneRow({ backbone: 'state-space', attentionShareBps: 0 }).confidentErrorBps);
  // The same holds with every context step and head count: the context price and heads scale by the share.
  for (const step of CONTEXT_STEPS) {
    const base = withContextK(design({ architecture: { ...design().architecture, heads: 32 } }), step.tokensK);
    assert.deepEqual(getStudioEffects({ ...base, architecture: { ...base.architecture, backbone: 'hybrid', attentionShareBps: 10000 } }), premium(getStudioEffects(base)), step.name);
    const ss = withBackbone(base, 'state-space');
    assert.deepEqual(getStudioEffects({ ...ss, architecture: { ...ss.architecture, backbone: 'hybrid', attentionShareBps: 0 } }), premium(getStudioEffects(ss)), step.name);
  }
  // Along the dial: more attention costs more compute and serving and never loses documents.
  let previous: ReturnType<typeof getStudioEffects> | undefined;
  for (let share = HYBRID_RULES.minAttentionShareBps; share <= HYBRID_RULES.maxAttentionShareBps; share += HYBRID_RULES.stepBps) {
    const current = hybrid(share);
    assert.equal(modelDesignShapeRejection({ ...design(), architecture: { ...design().architecture, backbone: 'hybrid', attentionShareBps: share } }), undefined, String(share));
    if (previous) {
      assert.ok(current.computeIntensityBps > previous.computeIntensityBps && current.hardwareServingBps > previous.hardwareServingBps && current.residentMemoryBps > previous.residentMemoryBps);
      assert.ok(current.skillBps.documents >= previous.skillBps.documents && current.skillBps.longContext <= previous.skillBps.longContext);
    }
    previous = current;
  }
  assert.equal(hybrid(2500).skillBps.documents, 10000, 'exact recall is back at 25% attention');
  assert.equal(backboneRow({ backbone: 'hybrid', attentionShareBps: 2500 }).confidentErrorBps, 10000);
});

test('the design worked numbers: half-price context, the Enterprise documents composition and the session memory multiplier', () => {
  const million = CONTEXT_STEPS.find(step => step.tokensK === 1024)!;
  const transformer = getStudioEffects(withContextK(design(), 1024)), stateSpace = getStudioEffects(withBackbone(withContextK(design(), 1024), 'state-space'));
  assert.equal(transformer.computeIntensityBps, million.effects.computeIntensityBps);
  // State-space pays half of the window's cost change, then its own 22% saving.
  assert.equal(stateSpace.computeIntensityBps, mulDiv(10000 + (million.effects.computeIntensityBps! - 10000) / 2, 7800, 10000, 'nearest'));
  // Section 4.0: grouped-query, 128K at hybrid price 11125, grounded, hybrid 50% 8900, 32 layers, 32 heads at 10200, charter 10800 = 13662.
  const enterprise = getStudioEffects(template('enterprise'));
  assert.ok(Math.abs(mulDiv(enterprise.computeIntensityBps, 10800, 10000, 'nearest') - 13662) <= 1, String(enterprise.computeIntensityBps));
  // Section 4.6: 256 selective slots cost 0.154 MU per account on a state-space model instead of 0.199.
  const state = createInitialState(), analyst = template('analyst'), slots = (spec: ModelDesignSpec) => getModelDesignForecast(state, 'player', CONTENT.seedModel.id, [], spec).systemMetrics!.sessionMemoryMU;
  assert.equal(slots(analyst), 154_400_000);
  assert.equal(slots(withBackbone(analyst, 'transformer')), 199_200_000);
  assert.equal(slots({ ...analyst, architecture: { ...analyst.architecture, backbone: 'hybrid', attentionShareBps: 5000 } }), 20_000_000 + Math.ceil(179_200_000 * 0.85));
});

test('backbones have their rules: attention, heads, experts and the share each allows', () => {
  const ss = withBackbone(design(), 'state-space'), recurrent = withBackbone(design(), 'recurrent');
  assert.equal(modelDesignShapeRejection(ss), undefined); assert.equal(modelDesignShapeRejection(recurrent), undefined);
  const bad: ModelDesignSpec[] = [
    { ...ss, architecture: { ...ss.architecture, attentionShareBps: 10000 } }, { ...ss, architecture: { ...ss.architecture, heads: 32 } },
    { ...ss, customization: { version: 1, attention: 'grouped-query', contextWindow: 'standard', precision: 'full', objective: 'generalist', behavior: 'balanced' } },
    { ...recurrent, system: { version: 1, kind: 'experts', experts: 4, activeExperts: 1, routing: 'learned', specialization: 'coding' } },
    { ...design(), architecture: { ...design().architecture, attentionShareBps: 5000 } },
    ...[0, 500, 9500, 10000, 2750].map(share => ({ ...design(), architecture: { ...design().architecture, backbone: 'hybrid' as const, attentionShareBps: share } })),
    { ...design(), architecture: { ...design().architecture, backbone: 'neuro-symbolic' as 'hybrid' } },
  ];
  for (const spec of bad) assert.ok(modelDesignShapeRejection(spec), JSON.stringify(spec.architecture) + JSON.stringify(spec.system ?? null));
  const hybridExperts = { ...design(), architecture: { ...design().architecture, backbone: 'hybrid' as const, attentionShareBps: 2500 }, system: { version: 1 as const, kind: 'experts' as const, experts: 4 as const, activeExperts: 1 as const, routing: 'learned' as const, specialization: 'coding' as const } };
  assert.equal(modelDesignShapeRejection(hybridExperts), undefined, 'a hybrid can carry an expert network');
  // Switching backbone resets what the new one cannot use.
  const wide = withBackbone({ ...design({ customization: { version: 1, attention: 'grouped-query', contextWindow: 'standard', precision: 'full', objective: 'generalist', behavior: 'balanced' } }), architecture: { ...design().architecture, heads: 32 } }, 'recurrent');
  assert.deepEqual([wide.architecture.heads, wide.architecture.attentionShareBps, wide.customization!.attention], [16, 0, 'standard']);
  // An experimental entry would be listed with its research; none can be built in this stage.
  assert.ok(BACKBONES.every(item => typeof item.experimental === 'boolean' && item.identity.goodFor && item.identity.costs && item.identity.cannot && item.identity.onlyIt && item.identity.suits));
});

test('a new lab sees every backbone and the 1M window locked behind research, and T2 asks for a measured long-context result', () => {
  const state = createInitialState(), reject = (spec: ModelDesignSpec) => modelDesignRejection(state, state.playerCompanyId, CONTENT.seedModel.id, spec)?.message ?? '';
  assert.match(reject(withBackbone(design(), 'state-space')), /T2/);
  assert.match(reject(withBackbone(design(), 'recurrent')), /T3/);
  assert.match(reject(withBackbone(design(), 'hybrid')), /T4/);
  assert.match(reject(withContextK(design(), 1024)), /M5/, 'the 1M window is in the ultra tier');
  assert.ok(studioResearchIds(withContextK(design(), 1024)).includes('T15'), 'and needs its own research');
  assert.equal(researchEvidenceGate(state, state.playerCompanyId, 'T2'), STUDIO_RESEARCH_EVIDENCE.T2.message);
  const research = (id: string) => CONTENT.research.find(item => item.id === id)!;
  assert.deepEqual([research('T2').requires, research('T3').requires, research('T4').requires, research('T15').requires], [['M2', 'A5'], ['T2', 'A6'], ['T2', 'M3'], ['M5', 'A6']]);
  assert.match(submitCommand(state, { kind: 'start_research', researchId: 'T2' }).reason?.message ?? '', /./, 'T2 cannot start in a new lab');
});

test('a state-space model is trained, tested and deployed, with its serving cost, and a recurrent run is held to 16 CUw a week', () => {
  const fixture = getBackboneReadyFixture(), run = new NaturalBusinessCampaign(fixture.state, 'backbone-flow'), owner = run.state.playerCompanyId;
  assert.equal(researchEvidenceGate(run.state, owner, 'T2'), null, 'the tested long reader meets the T2 evidence');
  const chat = withBackbone(design({ name: 'Summary chat', family: 'compact', parameterMillions: 4000, computeBudgetCUw: 60 * U,
    dataMix: { conversation: 60, documents: 20, coding: 0, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 } }), 'state-space');
  const options = { baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: chat };
  const plan = buildCustomTrainingPlan(run.state, owner, options, CONTENT).plan;
  assert.equal(plan.behaviorTarget.confidentErrorBps, mulDiv(BASE_BEHAVIOR.confidentErrorBps, 11500, 10000, 'nearest'), 'it starts with 15% more confident errors');
  assert.deepEqual([plan.modelDesign!.studio.architecture.responseTimeBps, plan.modelDesign!.studio.architecture.weeklyTrainingCapCUw, plan.modelDesign!.studio.architecture.contextK], [8500, null, 32]);
  const modelId = run.train(options), model = run.state.slices.models.versions[modelId];
  assert.equal(model.modelDesign!.spec.architecture.backbone, 'state-space'); assert.equal(model.behavior!.confidentErrorBps, 1150);
  const transformerForecast = getModelDesignForecast(run.state, owner, CONTENT.seedModel.id, options.packetIds, withBackbone(chat, 'transformer'));
  const metrics = getAISystemMetrics(model), transformer = getAISystemMetrics(getAISystemForecastModel(withBackbone(chat, 'transformer'), transformerForecast));
  assert.ok(metrics.servingCUwPer1000 < transformer.servingCUwPer1000 * 0.75, `serving ${metrics.servingCUwPer1000} against ${transformer.servingCUwPer1000}`);
  assert.equal(metrics.latencyBps, 8500, 'its stored response time reaches the workload fits');
  run.evaluate(modelId);
  // Extended context needs a 128K window: refused for this 32K model, fine without the feature.
  assert.match(extendedContextRejection(model) ?? '', /128K/);
  const product = run.offers().find(offer => offer.kind === 'basic-chat' && offer.status !== 'deploying')!;
  assert.ok(product, 'the business has a basic chat product');
  const withFeature = { ...structuredClone(run.state) };
  withFeature.slices.products.offers[product.id].features = { memory: false, extendedContext: true, deepReasoning: false };
  assert.match(submitCommand(withFeature, { kind: 'upgrade_product', productId: product.id, modelId, priceCents: 0, allowance: 0 } as never).reason?.message ?? '', /128K/);
  run.state.slices.products.offers[product.id].features = { memory: false, extendedContext: false, deepReasoning: false };
  run.queue({ kind: 'upgrade_product', productId: product.id, modelId } as never); run.step(2);
  const deployment = run.state.slices.products.deployments[run.state.slices.products.offers[product.id].deploymentId];
  assert.equal(deployment.modelId, modelId, 'the state-space model serves the product');
  assert.match(submitCommand(run.state, { kind: 'set_product_features', productId: product.id, features: { memory: false, extendedContext: true, deepReasoning: false } }).reason?.message ?? '', /128K/);
  assert.deepEqual(validateState(run.state), []);

  // Recurrent: a 48 CUw run cannot take more than 16 CUw in any week, whatever the fleet.
  const recurrent = withBackbone(design({ name: 'Small talker', family: 'compact', parameterMillions: 2000, computeBudgetCUw: 48 * U,
    dataMix: { conversation: 70, documents: 30, coding: 0, tools: 0, reasoning: 0, longContext: 0, multimodal: 0 } }), 'recurrent');
  const startWeek = run.week, runId = 'training-' + run.queue({ kind: 'start_training', ...options, modelDesign: recurrent });
  run.budgets(96 * U, 16 * U);
  let previous = run.state.slices.models.trainingRuns[runId].completedWork, weeks = 0;
  assert.ok(previous <= 2 * 16 * U, 'two weeks of setup hold at most 32 CUw');
  while (run.state.slices.models.trainingRuns[runId].status !== 'complete' && weeks < 40) {
    run.step(); weeks++;
    const completed = run.state.slices.models.trainingRuns[runId].completedWork;
    assert.ok(completed - previous <= 16 * U, `week ${weeks}: ${(completed - previous) / U} CUw`); previous = completed;
  }
  assert.equal(run.state.slices.models.trainingRuns[runId].status, 'complete');
  assert.ok(run.week - startWeek >= 3, 'a 48 CUw recurrent run takes at least three weeks');
  assert.deepEqual(validateState(run.state), []);
});

test('a 1M window stores the larger Extended context bonus; older models keep the one they had', () => {
  const state = createInitialState(), analyst = template('analyst'), forecast = getModelDesignForecast(state, 'player', CONTENT.seedModel.id, [], analyst);
  const model = getAISystemForecastModel(analyst, forecast), features = { memory: false, extendedContext: true, deepReasoning: false };
  assert.equal(forecast.studio.architecture.contextFeatureBonusBps, 1500);
  const smaller = structuredClone(model); smaller.modelDesign!.studio.architecture.contextFeatureBonusBps = 1000;
  const professional = SEGMENT_BY_ID.professional;
  assert.equal(taskScore(model, professional, features) - taskScore(smaller, professional, features), mulDiv(model.advancedCapabilities!.longContext, 1500, 10000) - mulDiv(model.advancedCapabilities!.longContext, 1000, 10000));
  assert.equal(extendedContextRejection(model), undefined);
});

test('the stage 3 backfill is registered for alpha.6 and is safe on any state', () => {
  assert.ok(ALPHA_6_BACKFILLS.includes(backfillStudioStage3));
  const state = load('wave0-snapshot.json'), before = canonicalStateHash(state);
  backfillStudioStage3(state); assert.equal(canonicalStateHash(state), before);
  const current = load('systems-036-active-published.json'), hash = canonicalStateHash(current);
  backfillStudioStage3(current); assert.equal(canonicalStateHash(current), hash, 'a save with every field already present is unchanged');
});

test('an alpha.5 save loads, is backfilled as transformers, validates and keeps every model, plan and forecast', () => {
  for (const name of ['connected-037-paid-published.json', 'customization-034-active-published.json', 'systems-036-active-published.json']) {
    const current = load(name), { old, specs, receipts } = asAlpha5(current);
    assert.ok(specs > 0 && receipts > 0, name + ' holds saved custom designs');
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    assert.equal(loaded.migratedFrom, '1.0.0-alpha.5');
    assert.deepEqual(loaded.state.slices, current.slices, name);
    assert.deepEqual(validateState(loaded.state), [], name);
    for (const run of customRuns(loaded.state)) {
      const plan = run.plan!, receipt = plan.modelDesign!, spec = receipt.spec;
      assert.deepEqual([spec.architecture.backbone, spec.architecture.attentionShareBps], ['transformer', 10000]);
      assert.deepEqual(receipt.studio.architecture, { weeklyTrainingCapCUw: null, sessionMemoryBps: 10000, responseTimeBps: 10000, confidentErrorBps: 10000, contextK: spec.architecture.contextK, contextFeatureBonusBps: 1000 });
      const base: ModelVersion = loaded.state.slices.models.versions[run.baseModelId];
      assert.equal(plan.identity, customDesignIdentity(loaded.state, run.companyId, base, spec, plan.foundationRights === 'independent', receipt.researchLevel, receipt.researchFocus, plan.corpus.fingerprint, plan.advanced!.corpus.fingerprint));
      const forecast = getModelDesignForecast(loaded.state, run.companyId, run.baseModelId, plan.corpus.packetIds, spec, run.startedWeek);
      assert.deepEqual([forecast.targets, forecast.ceilings, forecast.advancedTargets, forecast.feeCents, forecast.servingWorkBps, forecast.residentMU, forecast.requiredMemory, forecast.workCUw],
        [plan.targets, plan.ceilings, plan.advanced!.targets, plan.feeCents, receipt.servingWorkBps, plan.residentMU, run.requiredMemory, run.requiredWork], name);
      assert.deepEqual(forecast.studio, receipt.studio, name);
      const model: ModelVersion | undefined = loaded.state.slices.models.versions[run.outputModelId];
      if (run.status === 'complete' && model) {
        const outcome = expectedTrainingOutcome(run, run.requiredWork, CONTENT);
        assert.deepEqual([model.capabilityBps, model.reliabilityBps, model.behavior], [outcome.capabilityBps, outcome.reliabilityBps, outcome.behavior]);
      }
    }
    // A run in progress finishes on the plan it was admitted with.
    let state = loaded.state;
    const running = customRuns(state).filter(run => run.status === 'running');
    const expected = new Map(running.map(run => [run.id, expectedTrainingOutcome(run, run.requiredWork, CONTENT)]));
    for (let week = 0; week < 60 && running.some(run => state.slices.models.trainingRuns[run.id].status === 'running'); week++) {
      const result = advanceWeek(state); assert.ok(result.accepted, result.reason?.message); state = result.state;
    }
    for (const run of running) {
      const model = state.slices.models.versions[state.slices.models.trainingRuns[run.id].outputModelId];
      assert.deepEqual([model.capabilityBps, model.reliabilityBps], [expected.get(run.id)!.capabilityBps, expected.get(run.id)!.reliabilityBps], name);
    }
  }
});

test('an alpha.5 design with a deeper network keeps the response time it served with; the same design trained now pays its layers', () => {
  const fixture = getBackboneReadyFixture(), run = new NaturalBusinessCampaign(fixture.state, 'backbone-latency');
  const spec = design({ name: 'Deep chat', computeBudgetCUw: 24 * U, architecture: { ...design().architecture, layers: 32 } });
  const modelId = run.train({ baseModelId: CONTENT.seedModel.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: 'custom-model-foundation', modelDesign: spec });
  assert.equal(getAISystemMetrics(run.state.slices.models.versions[modelId]).latencyBps, 10249, 'trained now, 32 layers answer 2.5% slower');
  const { old } = asAlpha5(run.state), loaded = deserializeState(envelope(old));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  const model = loaded.state.slices.models.versions[modelId];
  assert.equal(model.modelDesign!.studio.effects.latencyBps, 10249, 'the receipt still names the layers\' response time');
  assert.equal(getAISystemMetrics(model).latencyBps, 10000, 'an older save keeps serving at the response time it had');
  assert.deepEqual([model.capabilityBps, model.reliabilityBps], [run.state.slices.models.versions[modelId].capabilityBps, run.state.slices.models.versions[modelId].reliabilityBps]);
  assert.deepEqual(validateState(loaded.state), []);
});

test('the archetypes that stages 1 to 3 build come out of the engine as the design table prints them', () => {
  const state = researchLevelTwoState(), near = (actual: number, printed: number, unit: number, label: string) => assert.ok(Math.abs(actual - printed) <= unit / 2 + 1e-9, `${label}: ${actual} against ${printed}`);
  for (const [id, row] of Object.entries(DESIGN_TABLE) as [ArchetypeId, NonNullable<typeof DESIGN_TABLE[ArchetypeId]>][]) {
    const numbers = archetypeNumbers(state, ARCHETYPES[id]);
    row.skills.forEach((value, index) => { if (value !== null) near(numbers.skills[index] / 100, value, 1, id + ' skill ' + index); });
    if (row.reliability !== null) near(numbers.reliabilityBps / 100, row.reliability, 0.1, id + ' reliability');
    if (row.confidentErrors !== null) near(numbers.confidentErrorBps / 100, row.confidentErrors, 0.1, id + ' confident errors');
    if (row.refusals !== null) near(numbers.falseRefusalBps / 100, row.refusals, 0.1, id + ' refusals');
    if (row.fee !== null) assert.equal(numbers.feeCents, Math.round(row.fee * 100), id + ' fee');
    // A charter (stage 5) adds 4% runtime serving work: the table's serving is this build's times 1.04.
    near(row.charter ? numbers.serveCUwPer1000 * 1.04 : numbers.serveCUwPer1000, row.serve!, 0.001, id + ' serving');
    near(numbers.residentMU, row.resident, 0.01, id + ' resident memory'); near(numbers.sessionMU, row.session, 0.001, id + ' session memory');
    near(numbers.latencyBps / 10000, row.latency, 0.01, id + ' response time');
  }
});

test('no backbone dominates: each is the best choice for one archetype goal and worse on another measure', () => {
  const state = researchLevelTwoState();
  const on = (spec: ModelDesignSpec, backbone: ModelDesignSpec['architecture']['backbone'], share?: number) => archetypeNumbers(state, withBackbone(spec, backbone, share));
  const backbones = [['transformer'], ['state-space'], ['recurrent'], ['hybrid', 2500], ['hybrid', 5000]] as const;
  const measures = (spec: ModelDesignSpec) => backbones.map(([backbone, share]) => ({ id: backbone + (share ? ' ' + share : ''), n: on(spec, backbone, share) }));
  const best = (rows: ReturnType<typeof measures>, read: (n: ReturnType<typeof archetypeNumbers>) => number, lowest = false) =>
    rows.reduce((a, b) => (lowest ? read(b.n) < read(a.n) : read(b.n) > read(a.n)) ? b : a).id;
  const enterprise = measures(ARCHETYPES.enterprise), coder = measures(ARCHETYPES.coder), support = measures(ARCHETYPES.support), frontier = measures(ARCHETYPES.frontier);
  const goals = {
    transformer: best(frontier, n => n.skills[2]),                           // Frontier generalist: coding once compute is plentiful
    'hybrid 2500': best(enterprise, n => n.skills[1]),                       // Enterprise documents: documents
    'state-space': best(enterprise, n => n.skills[5]),                       // Long documents: long context
    recurrent: best(support, n => n.serveCUwPer1000, true),                  // Support desk: cheapest serving
  };
  for (const [backbone, winner] of Object.entries(goals)) assert.equal(winner, backbone, `${backbone} wins its goal`);
  assert.equal(best(support, n => n.residentMU, true), 'recurrent', 'and the least memory');
  assert.equal(best(frontier, n => n.skills[6]), 'transformer', 'and images');
  // Every backbone loses at least one measure to another on the same build.
  const loses = (rows: ReturnType<typeof measures>, id: string) => {
    const mine = rows.find(row => row.id === id)!.n;
    return rows.some(other => other.id !== id && (other.n.skills.some((value, index) => value > mine.skills[index]) || other.n.serveCUwPer1000 < mine.serveCUwPer1000
      || other.n.residentMU < mine.residentMU || other.n.feeCents < mine.feeCents || other.n.confidentErrorBps < mine.confidentErrorBps));
  };
  for (const row of enterprise) assert.ok(loses(enterprise, row.id), row.id + ' loses a measure');
  // The specific prices the design names.
  const of = (rows: ReturnType<typeof measures>, id: string) => rows.find(row => row.id === id)!.n;
  assert.ok(of(enterprise, 'state-space').confidentErrorBps > of(enterprise, 'transformer').confidentErrorBps, 'state-space misremembers: more confident errors');
  assert.ok(of(enterprise, 'hybrid 2500').feeCents > of(enterprise, 'transformer').feeCents, 'a hybrid costs more to set up');
  assert.ok(of(coder, 'recurrent').skills[2] < of(coder, 'transformer').skills[2], 'recurrent is weaker at code');
  assert.ok(of(enterprise, 'transformer').serveCUwPer1000 > of(enterprise, 'state-space').serveCUwPer1000, 'the transformer serves at the full price');
});

test('every template is a valid design with its research named; Enterprise documents is a half-attention hybrid', () => {
  for (const item of STUDIO_TEMPLATES) assert.equal(modelDesignShapeRejection({ ...item.design, name: item.name, mode: 'foundation' }), undefined, item.name);
  const ids = STUDIO_TEMPLATES.map(item => item.id);
  for (const id of ['support', 'analyst', 'edge', 'volume-chat'] as const) assert.ok(ids.includes(id), id);
  const enterprise = template('enterprise').architecture;
  assert.deepEqual([enterprise.backbone, enterprise.attentionShareBps], ['hybrid', 5000]);
  const state = createInitialState(), reject = (id: string) => modelDesignRejection(state, state.playerCompanyId, CONTENT.seedModel.id, template(id))?.message ?? '';
  assert.match(reject('analyst'), /Complete/); assert.match(reject('support'), /Complete/);
});

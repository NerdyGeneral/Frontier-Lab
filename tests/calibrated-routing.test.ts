import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { SEGMENT_BY_ID } from '../src/content/wave2-market';
import { EFFICIENCY_RULES, PREFIX_CACHE, ROUTING } from '../src/content/wave4-research';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import type { RoutingCalibrationConfig } from '../src/contracts/calibrated-routing';
import { canonicalStateHash } from '../src/core/canonical';
import { previewCommand, validateState } from '../src/core/engine';
import { assertCalibratedRoutingState } from '../src/core/calibrated-routing-validation';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { mulDiv } from '../src/core/math';
import { activeEfficiency, efficiencyCacheKey, getProductEfficiencyView, productEfficiencyMemory, productRoutingStateMemory, routedModel } from '../src/modules/product-efficiency';
import { createCalibratedRoutingBinding, installedRoutingMode, measureCapturedCalibration, previewCalibratedRouting, resolveProductRouting } from '../src/modules/calibrated-routing';
import { behaviorMeter, executionErrorBps, requestMeter, taskScore } from '../src/modules/product-models';
import { productDemand, getProductView, productRequestMeter } from '../src/modules/products';
import { releaseConfiguration, releaseConfigurationFingerprint } from '../src/modules/release-rehearsals';
import { activeRuntimeGuardrail, runtimeGuardrailAudit, runtimeGuardrailBinding, runtimeGuardrailBindingFingerprint } from '../src/modules/runtime-guardrails';
import { assuranceMeter } from '../src/modules/assured-api';
import { paidWorkloadScenario, type PaidWorkloadScenario } from './fixtures/workload-evaluation';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

let scenario: PaidWorkloadScenario | undefined;
const installedStates = new Map<string, GameState>();
function fixture() { scenario ??= paidWorkloadScenario(); return structuredClone(scenario); }
function config(floor: number): RoutingCalibrationConfig { const f = fixture(); return { primaryReportId: f.primaryReportId!, secondaryReportId: f.secondaryReportId!, qualityFloorBps: floor }; }
function installed(floor?: number) {
  const key = String(floor);
  if (!installedStates.has(key)) {
    const f = fixture(), run = new NaturalBusinessCampaign(f.state, 'calibration-' + key);
    run.queue({ kind: 'install_product_efficiency', productId: f.productId, method: 'routing', secondaryModelId: f.secondaryModelId,
      ...(floor !== undefined ? { calibration: config(floor) } : {}) });
    run.until(state => !!activeEfficiency(state, f.productId, 'routing'), 12, 'paid calibrated route');
    assert.deepEqual(validateState(run.state), []);
    installedStates.set(key, run.state);
  }
  return structuredClone(installedStates.get(key)!);
}
function offer(state: GameState) { return state.slices.products.offers[fixture().productId]; }
function saveRoundTrip(state: GameState) {
  assert.deepEqual(validateState(state), []);
  const loaded = deserializeState(serializeState(state));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  assert.equal(canonicalStateHash(loaded.state), canonicalStateHash(state));
  return loaded.state;
}

test('calibration requires exact paid evidence and its own implementation work before it changes service', () => {
  const f = fixture(), run = new NaturalBusinessCampaign(f.state, 'calibration-admission');
  const payload = { kind: 'install_product_efficiency' as const, productId: f.productId, method: 'routing' as const,
    secondaryModelId: f.secondaryModelId, calibration: config(4000) };
  assert.equal(previewCommand(run.state, payload).accepted, true);
  for (const calibration of [
    { ...config(4000), primaryReportId: f.primaryBaselineReportId },
    { ...config(4000), primaryReportId: f.secondaryReportId! },
    { ...config(4000), secondaryReportId: f.primaryReportId! },
    { ...config(4000), qualityFloorBps: -1 },
    { ...config(4000), qualityFloorBps: 10001 },
  ]) assert.equal(previewCommand(run.state, { ...payload, calibration }).accepted, false);
  assert.equal(previewCommand(run.state, { ...payload, method: 'prefix-cache' }).accepted, false);
  const unresearched = structuredClone(run.state);
  unresearched.slices.research.completedByCompany[run.state.playerCompanyId] = unresearched.slices.research.completedByCompany[run.state.playerCompanyId].filter(id => id !== 'R8B');
  assert.equal(previewCommand(unresearched, payload).accepted, false);

  run.queue({ kind: 'allocate_compute', serving: 4 * U, development: 0, research: 4 * U }); run.step();
  const id = 'efficiency:' + run.queue(payload); run.step();
  const pending = run.state.slices.products.efficiencyInstalls[f.productId + ':routing'];
  assert.equal(pending.id, id);
  assert.equal(pending.requiredWork, EFFICIENCY_RULES.routing.work);
  assert.equal(pending.requiredStaff, EFFICIENCY_RULES.routing.staff);
  assert.equal(pending.completedWork, 0);
  assert.equal(resolveProductRouting(run.state, offer(run.state)).status, 'none');
  run.queue({ kind: 'allocate_compute', serving: 4 * U, development: 8 * U, research: 4 * U });
  run.until(state => !!activeEfficiency(state, f.productId, 'routing'), 12, 'paid routing activation');
  const active = activeEfficiency(run.state, f.productId, 'routing')!;
  assert.equal(active.completedWork, active.requiredWork); assert.equal(active.completedStaff, active.requiredStaff);
  assert.ok(active.readyWeek! > active.startedWeek);
  assert.equal(active.calibrationFingerprint, canonicalStateHash(active.calibration));
  assert.equal(previewCommand(run.state, payload).reason?.code, 'ALREADY_ACTIVE');
  assert.equal(previewCommand(run.state, { ...payload, calibration: config(6000) }).accepted, true, 'A changed floor requires a new paid rollout');
  saveRoundTrip(run.state);
});

test('the quality floor changes genuine measured slice routes, and router overhead can outweigh the saving', () => {
  const f = fixture(), low = previewCalibratedRouting(f.state, f.productId, f.secondaryModelId, config(4000));
  const mid = previewCalibratedRouting(f.state, f.productId, f.secondaryModelId, config(5500));
  const high = previewCalibratedRouting(f.state, f.productId, f.secondaryModelId, config(6000));
  assert.ok(low.valid && mid.valid && high.valid);
  assert.deepEqual([low.secondaryShareBps, mid.secondaryShareBps, high.secondaryShareBps], [6000, 4800, 4200]);
  assert.deepEqual(low.slices.filter(row => row.route === 'secondary').map(row => row.sliceId), ['conversation-routine', 'documents-routine', 'tools-routine']);
  assert.deepEqual(high.slices.filter(row => row.route === 'secondary').map(row => row.sliceId), ['conversation-routine']);
  assert.ok(low.workPerRequest! < low.primaryWorkPerRequest!, 'Broad enough secondary use repays actual router overhead');
  assert.ok(high.workPerRequest! > high.primaryWorkPerRequest!, 'Conservative routing honestly costs more than primary-only when savings do not repay overhead');
  assert.notEqual(low.projectedService!.usefulAnswerBps, high.projectedService!.usefulAnswerBps);
  assert.ok(high.unmetFloorShareBps > 0, 'Primary fallback is not a guarantee that the primary meets the requested floor');
  assert.equal(high.residentMemoryMU, f.state.slices.models.versions[f.primaryModelId].residentMU + f.state.slices.models.versions[f.secondaryModelId].residentMU);
});

test('all-primary calibration preserves original live quality, behavior and tokens, adding only router overhead', () => {
  const state = installed(7000), product = offer(state), primary = state.slices.models.versions[fixture().primaryModelId];
  const resolution = resolveProductRouting(state, product), demand = productDemand(state, product, CONTENT, state.week);
  assert.equal(resolution.secondaryShareBps, 0);
  const plain = requestMeter(primary, product.features!);
  assert.equal(demand.meter.work, plain.work + ROUTING.overheadPerRequest);
  assert.equal(demand.meter.inputTokens, plain.inputTokens); assert.equal(demand.meter.outputTokens, plain.outputTokens); assert.equal(demand.meter.internalTokens, plain.internalTokens);
  for (const segment of demand.segments) {
    const baseError = executionErrorBps(primary, SEGMENT_BY_ID[segment.segmentId], product.features);
    assert.equal(segment.errorBps, baseError);
    assert.deepEqual(behaviorMeter(demand.model, baseError), behaviorMeter(primary, baseError));
    assert.equal(taskScore(demand.model, SEGMENT_BY_ID[segment.segmentId], product.features!), taskScore(primary, SEGMENT_BY_ID[segment.segmentId], product.features!));
  }
  assert.equal(productEfficiencyMemory(state, product, 1), state.slices.models.versions[fixture().secondaryModelId].residentMU);
});

test('preview, actual paid service, selectors and save reload use the same calibrated quality, behavior and work without mutating models', () => {
  const state = installed(4000), product = offer(state), f = fixture(), before = canonicalStateHash(state.slices.models.versions);
  const preview = previewCalibratedRouting(state, product.id, f.secondaryModelId, config(4000));
  const demand = productDemand(state, product, CONTENT, state.week);
  assert.equal(demand.meter.work, preview.workPerRequest);
  assert.equal(demand.segments.find(row => row.segmentId === 'regular')!.errorBps, preview.projectedService!.technicalErrorBps);
  assert.equal(behaviorMeter(demand.model, preview.projectedService!.technicalErrorBps).falseRefusalBps, preview.projectedService!.falseRefusalBps);
  assert.equal(getProductView(state, product.id, CONTENT).meter.work, preview.workPerRequest);
  assert.equal(getProductEfficiencyView(state, product.id).easyShareBps, preview.secondaryShareBps);
  assert.equal(canonicalStateHash(state.slices.models.versions), before);
  const clonedService = structuredClone(demand.model), primary = state.slices.models.versions[f.primaryModelId];
  assert.equal(executionErrorBps(clonedService), executionErrorBps(primary), 'Transient measurement cannot become a persistent model bonus');
  const restored = saveRoundTrip(state), restoredDemand = productDemand(restored, offer(restored), CONTENT, restored.week);
  assert.deepEqual(restoredDemand.segments, demand.segments); assert.deepEqual(restoredDemand.meter, demand.meter);
  const usage = state.slices.products.lastUsage[product.id];
  assert.ok(usage.executedWork > 0 && usage.billedCents > 0);
  assert.deepEqual(usage.behavior, behaviorMeter(demand.model, usage.errorBps));
  assert.ok(usage.segments!.some(row => row.requestedExchanges > 0));
  for (const row of usage.segments!) assert.equal(row.requestedWork, row.requestedExchanges * preview.workPerRequest!, 'Actual paid service uses the calibrated request meter');
  assert.equal(usage.paidRequestedWork, usage.segments!.reduce((sum, row) => sum + row.requestedWork, 0));
});

test('audience edits preserve calibration; explicit same-preset exit and restoration are reversible and invalidate evidence identity', () => {
  const state = installed(4000), run = new NaturalBusinessCampaign(state, 'calibration-strategy'), productId = offer(state).id;
  const key = efficiencyCacheKey(state, offer(state)), release = releaseConfigurationFingerprint(state, productId);
  run.queue({ kind: 'set_product_strategy', productId, audience: 'value', routingPolicy: 'balanced' }); run.step();
  assert.equal(installedRoutingMode(activeEfficiency(run.state, productId, 'routing')), 'calibrated');
  run.queue({ kind: 'set_product_strategy', productId, audience: 'value', routingPolicy: 'balanced', routingMode: 'preset' }); run.step();
  assert.equal(resolveProductRouting(run.state, offer(run.state)).status, 'preset');
  assert.notEqual(efficiencyCacheKey(run.state, offer(run.state)), key);
  assert.notEqual(releaseConfigurationFingerprint(run.state, productId), release);
  assert.equal(releaseConfiguration(run.state, productId).efficiency.find(item => item.kind === 'routing')!.routingMode, 'preset');
  run.queue({ kind: 'set_product_strategy', productId, audience: 'value', routingPolicy: 'balanced', routingMode: 'calibrated' }); run.step();
  assert.equal(resolveProductRouting(run.state, offer(run.state)).status, 'calibrated');
  run.queue({ kind: 'set_product_strategy', productId, audience: 'broad', routingPolicy: 'quality' }); run.step();
  assert.equal(resolveProductRouting(run.state, offer(run.state)).status, 'preset', 'An omitted mode plus a deliberately changed preset exits calibration');
  saveRoundTrip(run.state);
});

test('unsupported context and material changes explicitly fall back, and stale calibration cannot be reactivated', () => {
  const state = installed(4000), run = new NaturalBusinessCampaign(state, 'calibration-context'), productId = offer(state).id;
  const originalKey = efficiencyCacheKey(state, offer(state));
  run.queue({ kind: 'set_product_features', productId, features: { memory: true, extendedContext: false, deepReasoning: false } }); run.step();
  let product = offer(run.state), resolution = resolveProductRouting(run.state, product);
  assert.equal(resolution.status, 'fallback'); assert.equal(resolution.secondaryShareBps, 0); assert.match(resolution.fallbackReason!, /does not measure/);
  const primary = run.state.slices.models.versions[fixture().primaryModelId];
  assert.strictEqual(routedModel(run.state, product, primary), primary);
  assert.equal(productRequestMeter(run.state, product, primary).work, requestMeter(primary, product.features!).work + ROUTING.overheadPerRequest);
  assert.ok(productEfficiencyMemory(run.state, product, 1) > 0);
  assert.notEqual(efficiencyCacheKey(run.state, product), originalKey);
  saveRoundTrip(run.state);
  run.queue({ kind: 'set_product_strategy', productId, audience: 'broad', routingPolicy: 'balanced', routingMode: 'preset' }); run.step();
  assert.equal(previewCommand(run.state, { kind: 'set_product_strategy', productId, audience: 'broad', routingPolicy: 'balanced', routingMode: 'calibrated' }).accepted, false);
  const changed = installed(4000); product = offer(changed);
  changed.slices.models.versions[fixture().secondaryModelId].reliabilityBps--;
  resolution = resolveProductRouting(changed, product);
  assert.equal(resolution.status, 'fallback'); assert.equal(resolution.secondaryShareBps, 0); assert.match(resolution.fallbackReason!, /no longer matches/);
  assert.equal(executionErrorBps(routedModel(changed, product, changed.slices.models.versions[fixture().primaryModelId])), executionErrorBps(changed.slices.models.versions[fixture().primaryModelId]));
});

test('primary replacement by the captured secondary uses one exact resident model and cannot inherit old routing evidence', () => {
  const state = installed(4000), run = new NaturalBusinessCampaign(state, 'calibration-replacement'), productId = offer(state).id;
  run.queue({ kind: 'upgrade_product', productId, modelId: fixture().secondaryModelId });
  run.until(next => offer(next).status === 'active' && next.slices.products.deployments[offer(next).deploymentId].modelId === fixture().secondaryModelId, 12, 'model replacement');
  const product = offer(run.state), route = resolveProductRouting(run.state, product);
  assert.equal(route.status, 'fallback'); assert.match(route.fallbackReason!, /primary model changed/);
  assert.equal(productEfficiencyMemory(run.state, product, 1), 0);
  assert.equal(productRoutingStateMemory(run.state, product, 1), 0);
  const primary = run.state.slices.models.versions[fixture().secondaryModelId];
  assert.equal(productRequestMeter(run.state, product, primary).work, requestMeter(primary, product.features!).work + ROUTING.overheadPerRequest);
  saveRoundTrip(run.state);
});

test('legacy Economy, Balanced and Quality preserve their exact existing arithmetic', () => {
  const baseline = installed(), f = fixture();
  for (const [policy, share] of [['economy', 8000], ['balanced', 6000], ['quality', 2000]] as const) {
    const run = new NaturalBusinessCampaign(structuredClone(baseline), 'legacy-policy-' + policy), productId = f.productId;
    run.queue({ kind: 'set_product_strategy', productId, audience: 'broad', routingPolicy: policy }); run.step();
    const product = offer(run.state), first = run.state.slices.models.versions[f.primaryModelId], second = run.state.slices.models.versions[f.secondaryModelId];
    const synthetic = routedModel(run.state, product, first), meter = productRequestMeter(run.state, product, synthetic);
    assert.equal(resolveProductRouting(run.state, product).secondaryShareBps, share);
    for (const domain of ['conversation', 'documents', 'coding', 'tools'] as const) assert.equal(synthetic.capabilityBps[domain], mulDiv(first.capabilityBps[domain], 10000 - share, 10000) + mulDiv(second.capabilityBps[domain], share, 10000));
    assert.equal(meter.work, mulDiv(requestMeter(first, product.features!).work, 10000 - share, 10000) + mulDiv(requestMeter(second, product.features!).work, share, 10000) + ROUTING.overheadPerRequest);
    assert.equal(activeEfficiency(run.state, productId, 'routing')!.calibration, undefined);
    saveRoundTrip(run.state);
  }
});

test('calibration, cache and release identities reject edited evidence even when the aggregate route share is unchanged', () => {
  const state = installed(7000), product = offer(state), f = fixture();
  const key = efficiencyCacheKey(state, product), release = releaseConfigurationFingerprint(state, product.id);
  const changed = structuredClone(state), installation = activeEfficiency(changed, product.id, 'routing')!;
  installation.calibration = createCalibratedRoutingBinding(changed, offer(changed), f.secondaryModelId, config(7500))!;
  assert.equal(resolveProductRouting(changed, offer(changed)).secondaryShareBps, 0);
  assert.notEqual(efficiencyCacheKey(changed, offer(changed)), key);
  assert.notEqual(releaseConfigurationFingerprint(changed, product.id), release);
  assert.throws(() => assertCalibratedRoutingState(changed), /frozen evidence/);
  const corrupted = structuredClone(state), binding = activeEfficiency(corrupted, product.id, 'routing')!.calibration!;
  binding.slices[0].route = 'secondary';
  activeEfficiency(corrupted, product.id, 'routing')!.calibrationFingerprint = canonicalStateHash(binding);
  assert.throws(() => assertCalibratedRoutingState(corrupted), /slice choices/);
  const cacheState = installed(4000), baseProduct = offer(cacheState);
  const route = activeEfficiency(cacheState, baseProduct.id, 'routing')!;
  cacheState.slices.products.efficiencyInstalls[baseProduct.id + ':prefix-cache'] = { ...structuredClone(route), kind: 'prefix-cache', id: 'test-cache',
    cacheKey: efficiencyCacheKey(cacheState, baseProduct), warmedWeek: cacheState.week - 1, lastServedWeek: cacheState.week - 1 };
  const measured = resolveProductRouting(cacheState, baseProduct).measurements!;
  const expected = measured.modelWorkPerRequest + ROUTING.overheadPerRequest - mulDiv(mulDiv(measured.inputWorkPerRequest, PREFIX_CACHE.reusedInputShareBps, 10000), 10000 - PREFIX_CACHE.hitWorkBps, 10000);
  assert.equal(productRequestMeter(cacheState, baseProduct, cacheState.slices.models.versions[f.primaryModelId]).work, expected, 'Only the selected routes’ eligible input work receives cache savings');
});

test('runtime guardrail audit and assurance capture exact calibrated slice decisions and invalidate on a same-share mode switch', () => {
  const f = fixture(), run = new NaturalBusinessCampaign(installed(4000), 'calibration-guardrail');
  run.discover('R5');
  run.evaluate(f.primaryModelId, 'policy-boundaries-1').evaluate(f.secondaryModelId, 'policy-boundaries-1');
  const binding = runtimeGuardrailBinding(run.state, f.productId);
  assert.ok(binding?.calibratedRouting);
  assert.equal(binding.secondaryShareBps, 6000);
  const captured = measureCapturedCalibration(run.state, binding.calibratedRouting);
  const assurance = assuranceMeter(run.state, binding, 'balanced');
  assert.equal(assurance.workPerRequestCUw, captured.measurements.modelWorkPerRequest + ROUTING.overheadPerRequest + assurance.guardrailWorkPerRequestCUw);
  run.queue({ kind: 'install_runtime_guardrail', productId: f.productId, profile: 'balanced' });
  run.until(state => !!activeRuntimeGuardrail(state, f.productId), 15, 'paid guardrail audit');
  const checker = activeRuntimeGuardrail(run.state, f.productId)!;
  const audit = runtimeGuardrailAudit(run.state, checker);
  assert.equal(audit.secondaryCases, 60);
  assert.ok(audit.cases.every(row => row.workloadSliceId));
  assert.equal(audit.baselineStandardWorkCUw, 100 * (captured.measurements.modelWorkPerRequest + ROUTING.overheadPerRequest));
  assert.deepEqual(audit, checker.audit);
  const fingerprint = runtimeGuardrailBindingFingerprint(binding);
  run.queue({ kind: 'set_product_strategy', productId: f.productId, audience: 'broad', routingPolicy: 'balanced', routingMode: 'preset' }); run.step();
  const preset = runtimeGuardrailBinding(run.state, f.productId)!;
  assert.equal(preset.secondaryShareBps, binding.secondaryShareBps);
  assert.notEqual(runtimeGuardrailBindingFingerprint(preset), fingerprint, 'An equal aggregate share cannot hide a different slice policy');
  assert.equal(activeRuntimeGuardrail(run.state, f.productId), null);
  saveRoundTrip(run.state);
});

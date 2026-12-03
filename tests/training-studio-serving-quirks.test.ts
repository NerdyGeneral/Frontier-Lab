import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { NEUTRAL_QUIRK_EFFECTS, QUIRKS } from '../src/content/training-studio-quirks';
import { DEFAULT_FEATURES, SEGMENT_BY_ID } from '../src/content/wave2-market';
import type { DesignDomain } from '../src/contracts/model-design';
import type { StudioQuirkId } from '../src/contracts/studio-quirks';
import type { ModelVersion } from '../src/contracts/types';
import { createInitialState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { getAISystemMetrics } from '../src/modules/ai-systems';
import { observedCanaryOutcomes } from '../src/modules/canary-traffic';
import { offerEligible } from '../src/modules/markets';
import { behaviorMeter, bindRoutedCharacterBehavior, taskScore } from '../src/modules/product-models';
import { createProductWorkloadReceipt, getProductWorkloadMeasure, workloadErrorBps } from '../src/modules/product-workloads';
import { getRevealedStudioQuirk } from '../src/modules/studio-quirks';

/** A pure consumer of frozen quirk effects can be tested without rolling a campaign. */
function withQuirk(model: ModelVersion, id: StudioQuirkId, skill: DesignDomain | null = null): ModelVersion {
  const definition = QUIRKS.find(item => item.id === id)!;
  return { ...model, studioQuirk: { id, skill, originModelId: model.id, originFingerprint: model.identityFingerprint,
    chanceBps: 10000, effects: { ...NEUTRAL_QUIRK_EFFECTS, ...definition.effects }, revealSources: ['probe'], customerDiscovery: null, reveal: null } };
}

test('Agrees too readily changes professional and business outcomes, including routed traffic', () => {
  const state = createInitialState(), model = state.slices.models.versions[CONTENT.seedModel.id];
  const hidden = withQuirk(model, 'sycophancy'), effects = hidden.studioQuirk!.effects;
  const base = behaviorMeter(model, 10000);
  assert.equal(getRevealedStudioQuirk(hidden), null);
  assert.deepEqual(behaviorMeter(hidden, 10000), base);
  assert.deepEqual(behaviorMeter(hidden, 10000, 10000), {
    confidentErrorBps: mulDiv(base.confidentErrorBps, effects.confidentErrorBps, 10000),
    falseRefusalBps: mulDiv(base.falseRefusalBps, effects.falseRefusalBps, 10000),
  });
  const share = 5000, routed = bindRoutedCharacterBehavior({ ...model }, model, hidden, share);
  assert.deepEqual(behaviorMeter(routed, 10000, 10000), behaviorMeter(hidden, 10000, share));
  const outcomes = (candidate: ModelVersion, segment: 'regular' | 'professional' | 'business') =>
    observedCanaryOutcomes(candidate, DEFAULT_FEATURES, segment, 10000, 'fictional-holdout').outcomes;
  assert.deepEqual(outcomes(hidden, 'regular'), outcomes(model, 'regular'));
  for (const segment of ['professional', 'business'] as const) {
    assert.ok(outcomes(hidden, segment).confidentError > outcomes(model, segment).confidentError);
    assert.ok(outcomes(hidden, segment).falseRefusal < outcomes(model, segment).falseRefusal);
  }
});

test('retention and Verified adjustments act in the workload without rewriting the raw model forecast', () => {
  const state = createInitialState();
  const model = { ...state.slices.models.versions[CONTENT.seedModel.id], advancedCapabilities: { reasoning: 6000, longContext: 6000, multimodal: 0 } };
  const continuity = createProductWorkloadReceipt('continuity', state.week), verified = createProductWorkloadReceipt('verified', state.week);
  const retained = getProductWorkloadMeasure(model, continuity)!, verifiedBase = getProductWorkloadMeasure(model, verified)!;
  const drift = withQuirk(model, 'context-drift'), lessRetained = getProductWorkloadMeasure(drift, continuity)!;
  const shortcut = withQuirk(model, 'reward-shortcut'), fewerVerified = getProductWorkloadMeasure(shortcut, verified)!;

  assert.equal(lessRetained.retentionBps, mulDiv(retained.retentionBps, drift.studioQuirk!.effects.retentionBps, 10000));
  assert.ok(workloadErrorBps(1000, lessRetained) > workloadErrorBps(1000, retained));
  assert.equal(fewerVerified.verifiedCompletionBps - verifiedBase.verifiedCompletionBps, shortcut.studioQuirk!.effects.verifiedDeltaBps);
  assert.ok(workloadErrorBps(1000, fewerVerified) > workloadErrorBps(1000, verifiedBase));
  assert.deepEqual(getProductWorkloadMeasure(shortcut, continuity), retained);
  for (const quirked of [drift, shortcut]) assert.deepEqual(getAISystemMetrics(quirked), getAISystemMetrics(model));

  const contextTalent = withQuirk(model, 'hidden-talent', 'longContext');
  const toolTalent = withQuirk(model, 'hidden-talent', 'tools');
  assert.ok(getProductWorkloadMeasure(contextTalent, continuity)!.retentionBps > retained.retentionBps);
  assert.ok(getProductWorkloadMeasure(toolTalent, verified)!.verifiedCompletionBps > verifiedBase.verifiedCompletionBps);
  for (const quirked of [contextTalent, toolTalent]) assert.deepEqual(getAISystemMetrics(quirked), getAISystemMetrics(model));
});

test('a hidden coding talent counts for customer skill fit before it is revealed', () => {
  const state = createInitialState();
  const offer = Object.values(state.slices.products.offers).find(product => product.kind === 'developer-api')!;
  const model = state.slices.models.versions[state.slices.products.deployments[offer.deploymentId].modelId];
  const talent = withQuirk(model, 'hidden-talent', 'coding');
  const segment = { ...SEGMENT_BY_ID.developers, minCodingBps: model.capabilityBps.coding + talent.studioQuirk!.effects.skillDeltaBps };
  assert.equal(offerEligible(state, offer, segment, CONTENT), false);
  const active = { ...state, slices: { ...state.slices, models: { ...state.slices.models, versions: { ...state.slices.models.versions, [model.id]: talent } } } };
  assert.equal(offerEligible(active, offer, segment, CONTENT), true);
  assert.ok(taskScore(talent, segment, DEFAULT_FEATURES) > taskScore(model, segment, DEFAULT_FEATURES));
  assert.equal(getRevealedStudioQuirk(talent), null);
});

import { FAMILY_SERVING_MULTIPLIER } from './model-design';
import type { GameState, ModelVersion, ProductFeatures, ProductKind, SegmentDefinition } from '../contracts/types';
import { DEFAULT_FEATURES, MARKET_SEGMENTS, SEGMENT_BY_ID } from '../content/wave2-market';
import { mulDiv } from '../core/math';
import { BASE_BEHAVIOR } from './lab-planner';
import { modelWorkBps } from './model-runtime';
import { isCapabilitySuite } from './evaluation-classification';
import { commercialReleaseRejection } from './commercial-models';
import { aiSystemSessionMemory } from './ai-systems';
import { calibratedServiceMeasurement } from './calibrated-service';
import { CONTEXT_FEATURE_RULES } from '../content/training-studio-architecture';
import { effectiveStudioQuirk, effectiveStudioSkill } from './studio-quirks';

/** Shared public-model eligibility and standard request measurements. */
export function familyMultiplier(model: ModelVersion): number { return FAMILY_SERVING_MULTIPLIER[model.family]; }
export function requestMeter(model: ModelVersion, features: ProductFeatures) {
  const inputTokens = (500 + (features.memory ? 100 : 0)) * (features.extendedContext ? 2 : 1);
  const outputTokens = 100, internalTokens = features.deepReasoning ? 200 : 0;
  // 0.0002 CUw/1K input and 0.001/1K output/internal; apply family scaling once.
  return { inputTokens, outputTokens, internalTokens, work: mulDiv((inputTokens * 200 + (outputTokens + internalTokens) * 1000) * familyMultiplier(model), modelWorkBps(model), 10000), sessionMemory: (features.extendedContext ? 80_000_000 : 20_000_000) + aiSystemSessionMemory(model) };
}

function primaryTaskScore(model: ModelVersion, segment: SegmentDefinition, features: ProductFeatures, documentBonusBps = 0): number {
  const conversation = effectiveStudioSkill(model, 'conversation');
  const base = segment.market === 'developer' ? mulDiv(effectiveStudioSkill(model, 'coding'), 8000, 10000) + mulDiv(effectiveStudioSkill(model, 'tools'), 2000, 10000)
    : segment.market === 'business' ? mulDiv(effectiveStudioSkill(model, 'documents'), 8000, 10000) + mulDiv(conversation, 2000, 10000) : conversation;
  const advanced = model.advancedCapabilities;
  const reasoning = features.deepReasoning ? (advanced ? mulDiv(effectiveStudioSkill(model, 'reasoning'), 1600, 10000) : 1000) : 0;
  // A 1M window stores a larger long-context bonus on the model when it is trained.
  const context = features.extendedContext && (segment.market !== 'consumer' || segment.id === 'professional') ? (advanced ? mulDiv(effectiveStudioSkill(model, 'longContext'), model.modelDesign?.studio?.architecture?.contextFeatureBonusBps ?? 1000, 10000) : 500) : 0;
  const multimodal = advanced && segment.market === 'business' ? mulDiv(effectiveStudioSkill(model, 'multimodal'), 600, 10000) : 0;
  return Math.min(advanced ? 9900 : 9500, base + reasoning + context + multimodal + (segment.market === 'business' ? documentBonusBps : 0));
}
export function taskScore(model: ModelVersion, segment: SegmentDefinition, features: ProductFeatures, documentBonusBps = 0): number {
  const base = primaryTaskScore(model, segment, features, documentBonusBps), calibrated = calibratedServiceMeasurement(model);
  return calibrated ? Math.max(0, Math.min(10000, base + calibrated.selected.usefulAnswerBps - calibrated.primary.usefulAnswerBps)) : base;
}
export function executionErrorBps(model: ModelVersion, segment: SegmentDefinition = SEGMENT_BY_ID.regular, features: ProductFeatures = { ...DEFAULT_FEATURES }, documentBonusBps = 0): number {
  const calibrated = calibratedServiceMeasurement(model);
  const quality = primaryTaskScore(model, segment, features, documentBonusBps);
  const probability = (difficulty: number) => mulDiv(Math.max(500, Math.min(9800, 5000 + quality - difficulty)), model.reliabilityBps, 10000);
  const success = segment.market === 'developer' ? mulDiv(probability(1000), 7000, 10000) + mulDiv(probability(3000), 3000, 10000)
    : segment.market === 'business' ? mulDiv(probability(0), 7000, 10000) + mulDiv(probability(2000), 3000, 10000) : probability(segment.difficultyBps);
  return calibrated ? Math.max(0, Math.min(10000, 10000 - success + calibrated.selected.technicalErrorBps - calibrated.primary.technicalErrorBps)) : 10000 - success;
}
export function segmentForProduct(kind: ProductKind): SegmentDefinition[] {
  return MARKET_SEGMENTS.filter(s => s.market === (kind === 'developer-api' ? 'developer' : kind === 'business-docs' ? 'business' : 'consumer'));
}

/** The Extended context feature needs a window of at least 128K on a model trained since the
 * window was stored (stage 3). Checked when a product is deployed, given a new model or has the
 * feature turned on; a deployment already serving keeps working. */
export function extendedContextRejection(model: ModelVersion | undefined): string | undefined {
  const contextK = model?.modelDesign?.studio?.architecture?.contextK;
  if (contextK !== null && contextK !== undefined && contextK < CONTEXT_FEATURE_RULES.extendedContextMinimumK)
    return `Extended context needs a model with a ${CONTEXT_FEATURE_RULES.extendedContextMinimumK}K window or more; ${model!.name} reads ${contextK}K. Turn the feature off or choose another model.`;
}

export function sensitiveCharacterTraffic(segment: SegmentDefinition): boolean {
  return segment.id === 'professional' || segment.market === 'business';
}
type Behavior = NonNullable<ModelVersion['behavior']>;
const routedCharacterDeltas = new WeakMap<ModelVersion, Behavior>();
const NO_CHARACTER_DELTAS: Behavior = { confidentErrorBps: 0, falseRefusalBps: 0 };
function characterDeltas(model: ModelVersion): Behavior {
  const routed = routedCharacterDeltas.get(model); if (routed) return routed;
  const effects = effectiveStudioQuirk(model)?.effects, base = model.behavior ?? BASE_BEHAVIOR;
  return effects ? { confidentErrorBps: mulDiv(base.confidentErrorBps, effects.confidentErrorBps, 10000) - base.confidentErrorBps,
    falseRefusalBps: mulDiv(base.falseRefusalBps, effects.falseRefusalBps, 10000) - base.falseRefusalBps } : NO_CHARACTER_DELTAS;
}
export function bindRoutedCharacterBehavior(model: ModelVersion, primary: ModelVersion, secondary: ModelVersion, secondaryShareBps: number): ModelVersion {
  const first = characterDeltas(primary), second = characterDeltas(secondary);
  const blend = (a: number, b: number) => Math.trunc((a * (10000 - secondaryShareBps) + b * secondaryShareBps) / 10000);
  routedCharacterDeltas.set(model, { confidentErrorBps: blend(first.confidentErrorBps, second.confidentErrorBps), falseRefusalBps: blend(first.falseRefusalBps, second.falseRefusalBps) });
  return model;
}
export function hasSensitiveCharacterBehavior(model: ModelVersion): boolean {
  const delta = characterDeltas(model);
  return delta.confidentErrorBps !== 0 || delta.falseRefusalBps !== 0;
}

export function behaviorMeter(model: ModelVersion, technicalErrorBps: number, sensitiveShareBps = 0) {
  const calibrated = calibratedServiceMeasurement(model);
  const behavior = model.behavior ?? BASE_BEHAVIOR, delta = sensitiveShareBps ? characterDeltas(model) : null;
  const confident = behavior.confidentErrorBps + (calibrated ? calibrated.selected.confidentErrorBps - calibrated.primary.confidentErrorBps : 0)
    + (delta ? Math.trunc(delta.confidentErrorBps * sensitiveShareBps / 10000) : 0);
  const refused = behavior.falseRefusalBps + (calibrated ? calibrated.selected.falseRefusalBps - calibrated.primary.falseRefusalBps : 0)
    + (delta ? Math.trunc(delta.falseRefusalBps * sensitiveShareBps / 10000) : 0);
  return { confidentErrorBps: Math.max(0, Math.min(technicalErrorBps, confident)), falseRefusalBps: Math.max(0, Math.min(10000, refused)) };
}

export function eligibleModel(state: Readonly<GameState>, modelId: string, companyId: string, kind: ProductKind) {
  const model = state.slices.models.versions[modelId];
  if (!model || model.companyId !== companyId || commercialReleaseRejection(state, model.id)) return false;
  const reports = Object.values(state.slices.models.reports).filter(r => r.modelId === model.id && r.companyId === companyId && isCapabilitySuite(r.suiteId));
  if (!reports.length) return false;
  if (kind === 'developer-api') return effectiveStudioSkill(model, 'coding') >= 5000 && model.reliabilityBps >= 8000;
  if (kind === 'business-docs') return effectiveStudioSkill(model, 'documents') >= 5500 && model.reliabilityBps >= 9000 && (state.slices.research.completedByCompany[companyId] ?? []).some(id => id === 'R6' || id === 'R12');
  return reports.some(r => r.basicChatEligible);
}

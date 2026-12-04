import { charterShapeProblem } from './studio-character';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { ModelCustomization } from '../contracts/model-customization';
import type { StudioArchitectureReceipt, StudioArchitectureSpec, StudioBackbone, StudioCharacterSpec, StudioEffects } from '../contracts/training-studio';
import { DEFAULT_MODEL_CUSTOMIZATION, MODEL_CUSTOMIZATION_OPTIONS } from '../content/model-customization';
import { BACKBONES, CONTEXT_COST_KEYS, CONTEXT_FEATURE_RULES, CONTEXT_STEPS, DEFAULT_STUDIO_ARCHITECTURE, HEAD_STEPS, HYBRID_RULES, LAYER_STEPS, LEGACY_CONTEXT_K,
  STATE_SPACE_CODING_FIT, type BackboneDefinition, type StudioEffectRow } from '../content/training-studio-architecture';
import { CAUTION_RULES, LEGACY_CAUTION_BPS } from '../content/training-studio-curriculum';
import { RETRIEVAL_NATIVE, TRANSFER_RULES } from '../content/training-studio-experimental-design';
import { mulDiv } from '../core/math';
import { scaleStudioEffect, type StudioExperimentScales } from './studio-experimental-design';

/* Layer 1 of the training studio: the architecture effects of a design, and the agreement
 * between the studio's exact context and caution values and the research tiers kept in the
 * customization record (`contextWindow`, `behavior`). Pure functions of the design. */

const DOMAINS = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'] as const;
const KEYS = ['computeIntensityBps', 'residentMemoryBps', 'workspaceMemoryBps', 'hardwareServingBps', 'runtimeServingBps', 'evidenceBps', 'setupFeeBps', 'latencyBps'] as const;

export const contextStep = (contextK: number) => CONTEXT_STEPS.find(step => step.tokensK === contextK);
export const layerStep = (layers: number) => LAYER_STEPS.find(step => step.value === layers);
export const headStep = (heads: number) => HEAD_STEPS.find(step => step.value === heads);
export const backboneDefinition = (backbone: string): BackboneDefinition | undefined => BACKBONES.find(item => item.id === backbone);

/** The attention share a backbone takes when chosen: all, none, or the hybrid's default. */
export function defaultAttentionShare(backbone: StudioBackbone): number {
  return backbone === 'hybrid' ? HYBRID_RULES.defaultAttentionShareBps : backboneDefinition(backbone)?.usesAttention ? 10000 : 0;
}
/** Hybrid interpolation of one bps value from 10000 toward the state-space value. */
const toward = (target: number, fractionBps: number): number => 10000 + Math.round((target - 10000) * fractionBps / 10000);
/** The backbone's own row, with a hybrid interpolated by its attention share. At 10000 a hybrid's
 * row equals a transformer's, at 0 a state-space's, except the hybrid's setup fee premium. */
export function backboneRow(architecture: Pick<StudioArchitectureSpec, 'backbone' | 'attentionShareBps'>): { effects: StudioEffectRow; confidentErrorBps: number } {
  const definition = backboneDefinition(architecture.backbone);
  if (!definition) return { effects: {}, confidentErrorBps: 10000 };
  if (architecture.backbone !== 'hybrid') return { effects: definition.effects, confidentErrorBps: definition.confidentErrorBps };
  const end = backboneDefinition(HYBRID_RULES.interpolatesTo)!, share = Math.max(0, Math.min(10000, architecture.attentionShareBps));
  const away = 10000 - share, recall = Math.max(0, HYBRID_RULES.recallRecoveredAtBps - share) * 10000 / HYBRID_RULES.recallRecoveredAtBps;
  const skillBps: NonNullable<StudioEffectRow['skillBps']> = {};
  for (const domain of DOMAINS) {
    const value = end.effects.skillBps?.[domain]; if (value === undefined) continue;
    skillBps[domain] = toward(value, domain === 'documents' ? recall : away);
  }
  const effects: StudioEffectRow = { skillBps };
  for (const key of KEYS) { const value = end.effects[key]; if (value !== undefined) effects[key] = toward(value, away); }
  effects.setupFeeBps = mulDiv(effects.setupFeeBps ?? 10000, HYBRID_RULES.setupFeePremiumBps, 10000, 'nearest');
  return { effects, confidentErrorBps: toward(end.confidentErrorBps, recall) };
}
/** Share of a context step's cost change the backbone pays: all of it with attention, half
 * without, and between the two for a hybrid by its attention share. */
export function contextCostScaleBps(architecture: Pick<StudioArchitectureSpec, 'backbone' | 'attentionShareBps'>): number {
  if (architecture.backbone === 'hybrid') return 10000 + Math.max(0, Math.min(10000, architecture.attentionShareBps));
  return backboneDefinition(architecture.backbone)?.contextCostScaleBps ?? 20000;
}
function scaledContextRow(row: StudioEffectRow, scaleBps: number): StudioEffectRow {
  if (scaleBps === 20000) return row;
  const result: StudioEffectRow = { ...row };
  for (const key of CONTEXT_COST_KEYS) { const value = row[key]; if (value !== undefined) result[key] = 10000 + Math.trunc((value - 10000) * scaleBps / 20000); }
  return result;
}
/** Heads count in proportion to the attention share (a hybrid's state-space layers have none). */
function scaledHeadRow(row: StudioEffectRow, shareBps: number): StudioEffectRow {
  if (shareBps >= 10000) return row;
  const scale = (value: number) => 10000 + Math.round((value - 10000) * shareBps / 10000);
  const result: StudioEffectRow = { skillBps: {} };
  for (const key of KEYS) { const value = row[key]; if (value !== undefined) result[key] = scale(value); }
  for (const domain of DOMAINS) { const value = row.skillBps?.[domain]; if (value !== undefined) result.skillBps![domain] = scale(value); }
  return result;
}
const contextRow = (architecture: Pick<StudioArchitectureSpec, 'backbone' | 'attentionShareBps' | 'contextK'>): StudioEffectRow =>
  scaledContextRow(contextStep(architecture.contextK)?.effects ?? {}, contextCostScaleBps(architecture));

/** The caution tier a value belongs to: the research it needs is the tier's. */
export function cautionTier(cautionBps: number): ModelCustomization['behavior'] {
  return cautionBps > 0 ? 'careful' : cautionBps < 0 ? 'expressive' : 'balanced';
}
/** The studio fields an older design had, read from its saved customization tiers. Every value
 * is the neutral one, so the design keeps exactly the numbers it had before the studio. */
export function legacyStudioFields(customization?: ModelCustomization): { architecture: StudioArchitectureSpec; character: StudioCharacterSpec } {
  return { architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, contextK: LEGACY_CONTEXT_K[customization?.contextWindow ?? 'standard'] },
    character: { version: 2, cautionBps: LEGACY_CAUTION_BPS[customization?.behavior ?? 'balanced'], charter: null } };
}
/** A design whose context and caution follow its customization tiers' older values. */
export function withLegacyStudioFields<T extends ModelDesignSpec>(spec: T): T {
  const legacy = legacyStudioFields(spec.customization);
  return { ...spec, architecture: { ...spec.architecture, contextK: legacy.architecture.contextK }, character: { ...spec.character, cautionBps: legacy.character.cautionBps } };
}
/** Set the exact context window and keep its research tier in the customization record. */
export function withContextK<T extends ModelDesignSpec>(spec: T, contextK: number): T {
  const step = contextStep(contextK); if (!step) return spec;
  const customization = spec.customization ?? (step.tier === 'standard' ? undefined : { ...DEFAULT_MODEL_CUSTOMIZATION });
  return { ...spec, architecture: { ...spec.architecture, contextK }, ...(customization ? { customization: { ...customization, contextWindow: step.tier } } : {}) };
}
/** Set the caution dial and keep its research tier in the customization record. */
export function withCaution<T extends ModelDesignSpec>(spec: T, cautionBps: number): T {
  const tier = cautionTier(cautionBps);
  const customization = spec.customization ?? (tier === 'balanced' ? undefined : { ...DEFAULT_MODEL_CUSTOMIZATION });
  return { ...spec, character: { ...spec.character, cautionBps }, ...(customization ? { customization: { ...customization, behavior: tier } } : {}) };
}

/** Shape and tier agreement of the studio's architecture and character fields. */
export function studioArchitectureProblem(spec: Pick<ModelDesignSpec, 'architecture' | 'character' | 'customization' | 'system'>): string | undefined {
  const a = spec.architecture, c = spec.character;
  if (!a || typeof a !== 'object' || Array.isArray(a) || Object.keys(a).sort().join() !== 'attentionShareBps,backbone,contextK,heads,layers,retrievalNative,transferFromModelId,version' || a.version !== 1 || !backboneDefinition(a.backbone))
    return 'Choose a supported architecture.';
  if (typeof a.retrievalNative !== 'boolean' || a.retrievalNative && a.backbone === 'recurrent') return 'Retrieval-native designs need a backbone other than Recurrent.';
  if (a.transferFromModelId !== null && (typeof a.transferFromModelId !== 'string' || !a.transferFromModelId || a.transferFromModelId.length > 160))
    return 'Choose one saved model as the transfer source.';
  if (!layerStep(a.layers) || !headStep(a.heads) || !contextStep(a.contextK)) return 'Choose a supported number of layers, attention heads and context window.';
  const backbone = backboneDefinition(a.backbone)!;
  if (!Number.isSafeInteger(a.attentionShareBps) || (a.backbone === 'hybrid'
    ? a.attentionShareBps < HYBRID_RULES.minAttentionShareBps || a.attentionShareBps > HYBRID_RULES.maxAttentionShareBps || a.attentionShareBps % HYBRID_RULES.stepBps !== 0
    : a.attentionShareBps !== (backbone.usesAttention ? 10000 : 0))) return 'Set the attention share the backbone allows: all for a transformer, none for state-space and recurrent, 10% to 90% for a hybrid.';
  if (!backbone.usesAttention && (a.heads !== 16 || (spec.customization?.attention ?? 'standard') !== 'standard'))
    return `A ${backbone.name.toLowerCase()} backbone has no attention: keep standard attention and 16 heads.`;
  if (!backbone.allowsExperts && spec.system?.kind === 'experts') return `A ${backbone.name.toLowerCase()} backbone cannot carry an expert network.`;
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).sort().join() !== 'cautionBps,charter,version' || (c.version !== 1 && c.version !== 2)
    || !Number.isSafeInteger(c.cautionBps) || Math.abs(c.cautionBps) > CAUTION_RULES.maxBps || c.cautionBps % CAUTION_RULES.stepBps !== 0)
    return 'Set caution from −100% to +100% in 10% steps.';
  if (c.charter !== null) {
    if (c.version === 1) return 'Choose the current charter controls to add a charter.';
    const problem = charterShapeProblem(c.charter); if (problem) return problem;
  }
  const customization = spec.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
  if (contextStep(a.contextK)!.tier !== customization.contextWindow) return 'The context window does not match its saved context capacity.';
  if (cautionTier(c.cautionBps) !== customization.behavior) return 'The caution setting does not match its saved response style.';
}

function compose(rows: readonly StudioEffectRow[]): StudioEffects {
  const result: StudioEffects = { skillBps: Object.fromEntries(DOMAINS.map(domain => [domain, 10000])) as StudioEffects['skillBps'],
    computeIntensityBps: 10000, residentMemoryBps: 10000, workspaceMemoryBps: 10000, hardwareServingBps: 10000, runtimeServingBps: 10000,
    evidenceBps: 10000, setupFeeBps: 10000, reliabilityDeltaBps: 0, latencyBps: 10000 };
  for (const row of rows) {
    for (const domain of DOMAINS) result.skillBps[domain] = mulDiv(result.skillBps[domain], row.skillBps?.[domain] ?? 10000, 10000, 'nearest');
    for (const key of KEYS) result[key] = mulDiv(result[key], row[key] ?? 10000, 10000, 'nearest');
    result.reliabilityDeltaBps += row.reliabilityDeltaBps ?? 0;
  }
  return result;
}
const option = <F extends 'attention' | 'precision' | 'objective'>(field: F, value: ModelCustomization[F]): StudioEffectRow =>
  MODEL_CUSTOMIZATION_OPTIONS[field].find(item => item.value === value)?.effects ?? {};

/** The customization rows with the exact context step in place of the context tier's row, in the
 * customization order (attention, context, precision, objective). For the tiers' own windows this
 * equals `getCustomizationEffects` exactly. */
export function getStudioCustomizationEffects(spec: Pick<ModelDesignSpec, 'architecture' | 'customization'>): StudioEffects {
  const choices = spec.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
  return compose([option('attention', choices.attention), contextRow(spec.architecture), option('precision', choices.precision), option('objective', choices.objective)]);
}
/** Every architecture effect of a design: the customization rows with the exact context (at the
 * backbone's context price), then the backbone, then the layer step, then the head step (in
 * proportion to the attention share). Neutral for a design that keeps every neutral value. */
export function getStudioEffects(spec: Pick<ModelDesignSpec, 'architecture' | 'customization'>, scales: StudioExperimentScales = {}): StudioEffects {
  const choices = spec.customization ?? DEFAULT_MODEL_CUSTOMIZATION, a = spec.architecture;
  const backbone = backboneRow(a), rows = [a.backbone === 'neuro-symbolic' ? scaledExperimentalRow(backbone.effects, scales.T5) : backbone.effects,
    layerStep(a.layers)?.effects ?? {}, scaledHeadRow(headStep(a.heads)?.effects ?? {}, a.attentionShareBps)];
  if (a.retrievalNative) rows.push(scaledExperimentalRow(RETRIEVAL_NATIVE.effects, scales.T16));
  return compose([option('attention', choices.attention), contextRow(a), option('precision', choices.precision),
    option('objective', choices.objective), ...rows]);
}

function scaledExperimentalRow(row: StudioEffectRow, scaleBps = 10000): StudioEffectRow {
  if (scaleBps === 10000) return row;
  const result: StudioEffectRow = {};
  for (const key of KEYS) {
    const effect = row[key];
    if (effect !== undefined) result[key] = scaleStudioEffect(effect, scaleBps);
  }
  result.skillBps = Object.fromEntries(Object.entries(row.skillBps ?? {}).map(([domain, effect]) => [domain, scaleStudioEffect(effect, scaleBps)]));
  return result;
}
/** True when the design uses none of the studio's architecture rows beyond its customization. */
export function isNeutralStudioArchitecture(architecture: StudioArchitectureSpec, customization?: ModelCustomization): boolean {
  return architecture.backbone === 'transformer' && architecture.layers === 24 && architecture.heads === 16 && !architecture.retrievalNative
    && !architecture.transferFromModelId && architecture.contextK === LEGACY_CONTEXT_K[customization?.contextWindow ?? 'standard'];
}
/** The architecture as it joins a design's identity. A transformer's attention share is always
 * all of it, so it is left out and every identity admitted before stage 3 is unchanged. */
export function architectureIdentity(architecture: StudioArchitectureSpec): Partial<StudioArchitectureSpec> {
  const { retrievalNative, transferFromModelId, ...rest } = architecture;
  const identity: Partial<StudioArchitectureSpec> = { ...rest, ...(retrievalNative ? { retrievalNative } : {}), ...(transferFromModelId ? { transferFromModelId } : {}) };
  if (architecture.backbone === 'transformer') delete identity.attentionShareBps;
  return identity;
}
/** Research the backbone, the network shape and the largest windows need (other context and caution
 * research come from their tiers). */
export function studioArchitectureResearchIds(architecture: StudioArchitectureSpec): string[] {
  return [...new Set([backboneDefinition(architecture.backbone)?.researchId, layerStep(architecture.layers)?.researchId, headStep(architecture.heads)?.researchId,
    contextStep(architecture.contextK)?.researchId, architecture.retrievalNative ? RETRIEVAL_NATIVE.researchId : null,
    architecture.transferFromModelId ? TRANSFER_RULES.researchId : null].filter((id): id is string => !!id))].sort();
}
/** What the backbone fixes on the model at admission: its training limit, memory per account,
 * response time, confident-error change and the window products read. */
export function studioArchitectureReceipt(spec: Pick<ModelDesignSpec, 'architecture'>, effects: StudioEffects, scales: StudioExperimentScales = {}): StudioArchitectureReceipt {
  const definition = backboneDefinition(spec.architecture.backbone) ?? backboneDefinition('transformer')!;
  const baseError = scaleStudioEffect(backboneRow(spec.architecture).confidentErrorBps, spec.architecture.backbone === 'neuro-symbolic' ? scales.T5 : 10000);
  const confidentErrorBps = spec.architecture.retrievalNative ? mulDiv(baseError, scaleStudioEffect(RETRIEVAL_NATIVE.confidentErrorBps, scales.T16), 10000, 'nearest') : baseError;
  return { weeklyTrainingCapCUw: definition.weeklyTrainingCapCUw, sessionMemoryBps: definition.stateSessionMemoryBps, responseTimeBps: effects.latencyBps,
    confidentErrorBps, contextK: spec.architecture.contextK,
    contextFeatureBonusBps: spec.architecture.contextK >= CONTEXT_FEATURE_RULES.millionK ? CONTEXT_FEATURE_RULES.millionBonusBps : CONTEXT_FEATURE_RULES.bonusBps };
}
/** Behaviour with the backbone's confident-error multiplier applied (unchanged at 10000). */
export function withBackboneConfidentErrors<T extends { confidentErrorBps: number }>(behavior: T, confidentErrorBps: number): T {
  return confidentErrorBps === 10000 ? structuredClone(behavior) : { ...structuredClone(behavior), confidentErrorBps: Math.min(10000, mulDiv(behavior.confidentErrorBps, confidentErrorBps, 10000, 'nearest')) };
}
/** A design switched to another backbone: the attention share, heads and attention option follow it. */
export function withBackbone<T extends ModelDesignSpec>(spec: T, backbone: StudioBackbone, attentionShareBps = defaultAttentionShare(backbone)): T {
  const definition = backboneDefinition(backbone); if (!definition) return spec;
  const next: T = { ...spec, architecture: { ...spec.architecture, backbone, attentionShareBps, ...(definition.usesAttention ? {} : { heads: 16 }) } };
  if (!definition.usesAttention && next.customization && next.customization.attention !== 'standard') next.customization = { ...next.customization, attention: 'standard' };
  if (!definition.allowsExperts && next.system?.kind === 'experts') delete next.system;
  if (backbone === 'recurrent') next.architecture.retrievalNative = false;
  return withCurrentStudioTrainingDesign(next);
}

/** A fresh draft uses current scoring. Saved plans and pending orders keep their recorded version. */
export function withCurrentStudioTrainingDesign<T extends ModelDesignSpec>(spec: T): T {
  if (spec.architecture?.backbone !== STATE_SPACE_CODING_FIT.backbone || spec.run?.version !== 1) return spec;
  return { ...spec, run: { ...spec.run, version: STATE_SPACE_CODING_FIT.runVersion } };
}
/** Multipliers the caution dial applies to the lineage's behaviour anchor. */
export function cautionMultipliers(cautionBps: number): { confidentErrorBps: number; falseRefusalBps: number } {
  const row = cautionBps >= 0 ? CAUTION_RULES.careful : CAUTION_RULES.expressive, size = Math.abs(cautionBps);
  return { confidentErrorBps: 10000 + row.confidentErrorBps * size / CAUTION_RULES.maxBps, falseRefusalBps: 10000 + row.falseRefusalBps * size / CAUTION_RULES.maxBps };
}

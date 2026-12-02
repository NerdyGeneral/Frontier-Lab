import type { ModelDesignSpec } from '../contracts/model-design';
import type { ModelCustomization } from '../contracts/model-customization';
import type { StudioArchitectureSpec, StudioCharacterSpec, StudioEffects } from '../contracts/training-studio';
import { DEFAULT_MODEL_CUSTOMIZATION, MODEL_CUSTOMIZATION_OPTIONS } from '../content/model-customization';
import { CONTEXT_STEPS, DEFAULT_STUDIO_ARCHITECTURE, HEAD_STEPS, LAYER_STEPS, LEGACY_CONTEXT_K, type StudioEffectRow } from '../content/training-studio-architecture';
import { CAUTION_RULES, LEGACY_CAUTION_BPS } from '../content/training-studio-curriculum';
import { mulDiv } from '../core/math';

/* Layer 1 of the training studio: the architecture effects of a design, and the agreement
 * between the studio's exact context and caution values and the research tiers kept in the
 * customization record (`contextWindow`, `behavior`). Pure functions of the design. */

const DOMAINS = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'] as const;
const KEYS = ['computeIntensityBps', 'residentMemoryBps', 'workspaceMemoryBps', 'hardwareServingBps', 'runtimeServingBps', 'evidenceBps', 'setupFeeBps', 'latencyBps'] as const;

export const contextStep = (contextK: number) => CONTEXT_STEPS.find(step => step.tokensK === contextK);
export const layerStep = (layers: number) => LAYER_STEPS.find(step => step.value === layers);
export const headStep = (heads: number) => HEAD_STEPS.find(step => step.value === heads);

/** The caution tier a value belongs to: the research it needs is the tier's. */
export function cautionTier(cautionBps: number): ModelCustomization['behavior'] {
  return cautionBps > 0 ? 'careful' : cautionBps < 0 ? 'expressive' : 'balanced';
}
/** The studio fields an older design had, read from its saved customization tiers. Every value
 * is the neutral one, so the design keeps exactly the numbers it had before the studio. */
export function legacyStudioFields(customization?: ModelCustomization): { architecture: StudioArchitectureSpec; character: StudioCharacterSpec } {
  return { architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, contextK: LEGACY_CONTEXT_K[customization?.contextWindow ?? 'standard'] },
    character: { version: 1, cautionBps: LEGACY_CAUTION_BPS[customization?.behavior ?? 'balanced'] } };
}
/** A design whose context and caution follow its customization tiers' older values. */
export function withLegacyStudioFields<T extends ModelDesignSpec>(spec: T): T {
  const legacy = legacyStudioFields(spec.customization);
  return { ...spec, architecture: { ...spec.architecture, contextK: legacy.architecture.contextK }, character: legacy.character };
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
export function studioArchitectureProblem(spec: Pick<ModelDesignSpec, 'architecture' | 'character' | 'customization'>): string | undefined {
  const a = spec.architecture, c = spec.character;
  if (!a || typeof a !== 'object' || Array.isArray(a) || Object.keys(a).sort().join() !== 'backbone,contextK,heads,layers,version' || a.version !== 1 || a.backbone !== 'transformer')
    return 'Choose a supported architecture.';
  if (!layerStep(a.layers) || !headStep(a.heads) || !contextStep(a.contextK)) return 'Choose a supported number of layers, attention heads and context window.';
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).sort().join() !== 'cautionBps,version' || c.version !== 1
    || !Number.isSafeInteger(c.cautionBps) || Math.abs(c.cautionBps) > CAUTION_RULES.maxBps || c.cautionBps % CAUTION_RULES.stepBps !== 0)
    return 'Set caution from −100% to +100% in 10% steps.';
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
  return compose([option('attention', choices.attention), contextStep(spec.architecture.contextK)?.effects ?? {}, option('precision', choices.precision), option('objective', choices.objective)]);
}
/** Every architecture effect of a design: the customization rows with the exact context, then
 * the layer step, then the head step. Neutral for a design that keeps every neutral value. */
export function getStudioEffects(spec: Pick<ModelDesignSpec, 'architecture' | 'customization'>): StudioEffects {
  const choices = spec.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
  return compose([option('attention', choices.attention), contextStep(spec.architecture.contextK)?.effects ?? {}, option('precision', choices.precision),
    option('objective', choices.objective), layerStep(spec.architecture.layers)?.effects ?? {}, headStep(spec.architecture.heads)?.effects ?? {}]);
}
/** True when the design uses none of the studio's architecture rows beyond its customization. */
export function isNeutralStudioArchitecture(architecture: StudioArchitectureSpec, customization?: ModelCustomization): boolean {
  return architecture.layers === 24 && architecture.heads === 16 && architecture.contextK === LEGACY_CONTEXT_K[customization?.contextWindow ?? 'standard'];
}
/** Research the network shape needs (context and caution research come from their tiers). */
export function studioArchitectureResearchIds(architecture: StudioArchitectureSpec): string[] {
  return [...new Set([layerStep(architecture.layers)?.researchId, headStep(architecture.heads)?.researchId].filter((id): id is string => !!id))].sort();
}
/** Multipliers the caution dial applies to the lineage's behaviour anchor. */
export function cautionMultipliers(cautionBps: number): { confidentErrorBps: number; falseRefusalBps: number } {
  const row = cautionBps >= 0 ? CAUTION_RULES.careful : CAUTION_RULES.expressive, size = Math.abs(cautionBps);
  return { confidentErrorBps: 10000 + row.confidentErrorBps * size / CAUTION_RULES.maxBps, falseRefusalBps: 10000 + row.falseRefusalBps * size / CAUTION_RULES.maxBps };
}

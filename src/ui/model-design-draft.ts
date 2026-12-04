import { RESOURCE_SCALE as U, type ModelVersion } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { ModelCustomization } from '../contracts/model-customization';
import { DEFAULT_MODEL_CUSTOMIZATION, MODEL_CUSTOMIZATION_OPTIONS } from '../content/model-customization';
import { CONTENT } from '../content/catalog';
import { AI_SYSTEM_DEFAULTS } from '../content/ai-systems';
import { DEFAULT_MODEL_DESIGN, MODEL_DESIGN_FAMILIES, getModelDesignForBase } from '../modules/model-design';
import { stageName } from '../modules/studio-curriculum';
import { backboneDefinition, withBackbone, withCaution, withContextK, withCurrentStudioTrainingDesign, withLegacyStudioFields } from '../modules/studio-architecture';
import { LEGACY_CONTEXT_K } from '../content/training-studio-architecture';
import { LEGACY_CAUTION_BPS } from '../content/training-studio-curriculum';
import { STUDIO_TEMPLATES, type StudioTemplate } from '../content/training-studio-templates';
import { STAGE_KINDS, STAGE_RULES } from '../content/training-studio-curriculum';
import { LEARNING_SCHEDULES } from '../content/training-studio-schedule';
import { CHARTER_RULES, PRINCIPLES } from '../content/training-studio-character';
import { branchSource } from '../modules/studio-run';
import { charterName } from '../modules/studio-character';
import type { GameState } from '../contracts/types';
import type { StudioStageSpec } from '../contracts/training-studio';
import { DESIGN_SKILL_NAMES } from './model-design-insights';

export const MODEL_CUSTOMIZATION_KEYS = ['attention', 'contextWindow', 'precision', 'objective', 'behavior'] as const;
export type ModelCustomizationKey = typeof MODEL_CUSTOMIZATION_KEYS[number];
export const MODEL_HARDWARE_KEYS = ['attention', 'contextWindow', 'precision'] as const;

export function newFoundationDraft(): ModelDesignSpec {
  return withCurrentStudioTrainingDesign({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'New foundation', mode: 'foundation' });
}

/** The command records a comparison reference even though the model starts a new lineage. */
export function foundationTrainingReference(game: GameState, retainedId: string | null) {
  const references = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && !model.runtimeVariant);
  return references.find(model => model.id === retainedId) ?? references.find(model => model.id === CONTENT.seedModel.id)
    ?? references.find(model => !model.trainingRunId) ?? references[0];
}

export interface ModelDesignPurpose {
  id: 'balanced' | 'support' | 'coding' | 'analyst' | 'visual';
  name: string;
  description: string;
  dataMix: ModelDesignSpec['dataMix'];
  customization: ModelCustomization;
  budgetMultiplier: number;
}

/** Editable starting points. The ordinary planner calculates every outcome. */
export const MODEL_DESIGN_PURPOSES: readonly ModelDesignPurpose[] = [
  { id: 'balanced', name: 'Balanced', description: 'Everyday dialogue and useful all-round skills.',
    dataMix: { conversation: 30, documents: 25, coding: 20, tools: 15, reasoning: 5, longContext: 5, multimodal: 0 },
    customization: { ...DEFAULT_MODEL_CUSTOMIZATION }, budgetMultiplier: 1 },
  { id: 'support', name: 'Customer support', description: 'Grounded answers and cautious responses to customer questions.',
    dataMix: { conversation: 40, documents: 30, coding: 0, tools: 15, reasoning: 5, longContext: 10, multimodal: 0 },
    customization: { version: 1, attention: 'grouped-query', contextWindow: 'standard', precision: 'int8', objective: 'grounded', behavior: 'careful' }, budgetMultiplier: 1 },
  { id: 'coding', name: 'Coding partner', description: 'Code and tools for practical workflows.',
    dataMix: { conversation: 10, documents: 10, coding: 35, tools: 25, reasoning: 15, longContext: 5, multimodal: 0 },
    customization: { version: 1, attention: 'grouped-query', contextWindow: 'extended', precision: 'full', objective: 'agentic', behavior: 'balanced' }, budgetMultiplier: 1.5 },
  { id: 'analyst', name: 'Research analyst', description: 'Reasoning over long documents, with cautious answers.',
    dataMix: { conversation: 10, documents: 25, coding: 5, tools: 5, reasoning: 35, longContext: 20, multimodal: 0 },
    customization: { version: 1, attention: 'hybrid', contextWindow: 'ultra', precision: 'full', objective: 'reasoning', behavior: 'careful' }, budgetMultiplier: 2 },
  { id: 'visual', name: 'Visual assistant', description: 'Image understanding alongside text and documents.',
    dataMix: { conversation: 15, documents: 10, coding: 0, tools: 5, reasoning: 15, longContext: 15, multimodal: 40 },
    customization: { version: 1, attention: 'standard', contextWindow: 'extended', precision: 'full', objective: 'multimodal', behavior: 'balanced' }, budgetMultiplier: 1.5 },
];

/** Rebase only the immutable architecture, keeping the player's paid-training
 * choices, name, priorities and budget. A new foundation is independent. */
export function inheritModelDesignDraft(draft: ModelDesignSpec, base: ModelVersion): ModelDesignSpec {
  const result = structuredClone(draft);
  if (draft.mode === 'foundation') return result;
  const inherited = getModelDesignForBase(base);
  result.family = inherited.family;
  result.parameterMillions = inherited.parameterMillions;
  result.sparsityBps = inherited.sparsityBps;
  if (inherited.system) result.system = structuredClone(inherited.system);
  else delete result.system;
  result.architecture = structuredClone(inherited.architecture);
  if (draft.customization || inherited.customization) {
    const hardware = inherited.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
    result.customization = { ...(draft.customization ?? hardware),
      attention: hardware.attention, contextWindow: hardware.contextWindow, precision: hardware.precision };
  }
  return result;
}

export function applyModelDesignPurpose(draft: ModelDesignSpec, purpose: ModelDesignPurpose, base?: ModelVersion): ModelDesignSpec {
  // A purpose sets the customization tiers; the exact window and caution are those tiers' own values.
  const next: ModelDesignSpec = withLegacyStudioFields({ ...structuredClone(draft), dataMix: { ...purpose.dataMix }, customization: { ...purpose.customization },
    computeBudgetCUw: Math.min(50000 * U, Math.max(U, Math.round(MODEL_DESIGN_FAMILIES[draft.family].defaultComputeCUw / U * purpose.budgetMultiplier) * U)) });
  return base ? inheritModelDesignDraft(next, base) : next;
}

/** Research navigation changes the retained draft, never an existing model.
 * An architecture invention starts a foundation; training choices can adapt. */
export function applyModelDesignResearch(draft: ModelDesignSpec, researchId: string): ModelDesignSpec | null {
  const number = /^A([1-9]|1[0-2])$/.exec(researchId)?.[1];
  if (number) {
    const level = Number(number);
    const system = structuredClone(level <= 4 ? AI_SYSTEM_DEFAULTS.experts : level <= 8 ? AI_SYSTEM_DEFAULTS.stateful : AI_SYSTEM_DEFAULTS.adaptive);
    if (system.kind === 'experts') {
      if (level >= 2) system.routing = 'learned';
      if (level >= 3) system.routing = 'balanced';
      if (level >= 4) system.experts = 8;
    } else if (system.kind === 'stateful') {
      if (level >= 6) { system.memory = 'compressed'; system.stateSlots = 64; }
      if (level >= 7) { system.memory = 'selective'; system.stateSlots = 256; }
      if (level >= 8) system.repair = true;
    } else {
      if (level >= 10) { system.maxPasses = 4; system.search = 'branching'; }
      if (level >= 11) system.verifier = 'independent';
      if (level >= 12) system.stopping = 'confidence';
    }
    return { ...structuredClone(draft), mode: 'foundation', system, ...(system.kind === 'experts' ? { sparsityBps: 0 } : {}) };
  }
  for (const key of MODEL_CUSTOMIZATION_KEYS) {
    const option = MODEL_CUSTOMIZATION_OPTIONS[key].find(item => item.requiredResearch === researchId);
    if (!option) continue;
    const customization = { ...DEFAULT_MODEL_CUSTOMIZATION, ...draft.customization, [key]: option.value };
    const next = { ...structuredClone(draft), mode: (MODEL_HARDWARE_KEYS as readonly string[]).includes(key) ? 'foundation' as const : draft.mode, customization };
    return key === 'contextWindow' ? withContextK(next, LEGACY_CONTEXT_K[customization.contextWindow])
      : key === 'behavior' ? withCaution(next, LEGACY_CAUTION_BPS[customization.behavior]) : next;
  }
  if (researchId === 'T1') return { ...structuredClone(draft), curriculum: { ...draft.curriculum, stages: [
    { kind: 'broad', shareBps: 7000, focus: null, strengthBps: 0, teacherModelId: null },
    { kind: 'align', shareBps: 3000, focus: null, strengthBps: 0, teacherModelId: null }] }, run: { ...draft.run, checkpoints: 'stage-ends' } };
  if (researchId === 'T6') return { ...structuredClone(draft), mode: 'foundation', architecture: { ...draft.architecture, layers: 64 } };
  if (researchId === 'T5') return withBackbone({ ...structuredClone(draft), mode: 'foundation' }, 'neuro-symbolic');
  if (researchId === 'T13') return { ...structuredClone(draft), mode: 'foundation' };
  if (researchId === 'T14') return structuredClone(draft);
  if (researchId === 'T16') {
    const foundation = { ...structuredClone(draft), mode: 'foundation' as const };
    const design = foundation.architecture.backbone === 'recurrent' ? withBackbone(foundation, 'transformer') : foundation;
    return { ...design, architecture: { ...design.architecture, retrievalNative: true } };
  }
  if (researchId === CHARTER_RULES.researchId) return { ...structuredClone(draft), character: { ...draft.character, version: 2 } };
  return null;
}

export function customizationOptionName(key: ModelCustomizationKey, value: string): string {
  return MODEL_CUSTOMIZATION_OPTIONS[key].find(option => option.value === value)?.name ?? value;
}

/** Fill every setting from a complete build. An adaptation keeps its starting model's architecture,
 * and its first stage is continued training of that model. */
export function applyStudioTemplate(draft: ModelDesignSpec, template: StudioTemplate, base?: ModelVersion): ModelDesignSpec {
  const next: ModelDesignSpec = { ...structuredClone(template.design), name: draft.name, mode: draft.mode };
  if (!template.design.customization) delete next.customization;
  // An adaptation keeps the starting model's saved profile; the response style follows the template's caution.
  return base && draft.mode === 'adaptation' ? withCaution(inheritModelDesignDraft(next, base), next.character.cautionBps) : next;
}
export { STUDIO_TEMPLATES };

/** A branch from the saved checkpoint `baseModelId`: the stages left after it (with continued
 * training first, as every adaptation starts) and the budget left, rounded to whole CUw. */
export function branchDraft(game: GameState, draft: ModelDesignSpec, baseModelId: string): ModelDesignSpec {
  const source = branchSource(game, baseModelId);
  if (!source) return { ...draft, run: { ...draft.run, branch: true } };
  const sourceSpec = source.run.plan!.modelDesign!.spec, remaining = 10000 - source.atBps;
  const left = sourceSpec.curriculum.stages.reduce<{ end: number; stages: StudioStageSpec[] }>((acc, item) => {
    const end = acc.end + item.shareBps; if (end > source.atBps && item.kind !== 'broad') acc.stages.push({ ...item, shareBps: Math.min(item.shareBps, end - source.atBps) }); acc.end = end; return acc;
  }, { end: 0, stages: [] }).stages.filter(item => STAGE_KINDS.find(kind => kind.id === item.kind)!.modes.includes('adaptation'));
  const step = STAGE_RULES.shareStepBps;
  const stages = left.map(item => { const kind = STAGE_KINDS.find(definition => definition.id === item.kind)!;
    return { ...item, shareBps: Math.max(kind.minShareBps, Math.min(kind.maxShareBps, Math.round(item.shareBps * 10000 / remaining / step) * step)) }; });
  let rest = 10000 - stages.reduce((sum, item) => sum + item.shareBps, 0);
  while (rest < STAGE_RULES.minShareBps && stages.length) { const largest = stages.reduce((a, b) => b.shareBps > a.shareBps ? b : a); largest.shareBps -= step; rest += step; }
  return { ...draft, computeBudgetCUw: Math.max(U, Math.round(sourceSpec.computeBudgetCUw * remaining / 10000 / U) * U),
    curriculum: { ...draft.curriculum, stages: [{ kind: 'broad', shareBps: rest, focus: null, strengthBps: 0, teacherModelId: null }, ...stages] },
    run: { ...draft.run, branch: true, checkpoints: stages.length ? draft.run.checkpoints : draft.run.checkpoints === 'stage-ends' ? 'midpoint' : draft.run.checkpoints } };
}

const contextLabel = (contextK: number) => contextK + 'K';
const cautionLabel = (cautionBps: number) => cautionBps === 0 ? '0%' : (cautionBps > 0 ? '+' : '−') + Math.abs(cautionBps) / 100 + '%';
const stagesLabel = (spec: ModelDesignSpec) => spec.curriculum.stages.map(item => stageName(item.kind, spec.mode) + ' ' + item.shareBps / 100 + '%'
  + (item.kind === 'specialise' && item.focus ? ` (${item.focus === 'longContext' ? 'long context' : item.focus === 'tools' ? 'tool use' : item.focus}, ${item.strengthBps / 100}%)` : '')).join(', ');
/** One edit to a draft in words, for example "Layers 24 → 48". Several settings changed by one
 * action (a template) are named together. */
export function describeDesignEdit(before: ModelDesignSpec, after: ModelDesignSpec, teacherName?: (id: string) => string | undefined): string[] {
  const labels: string[] = [];
  const pair = (label: string, from: string, to: string) => { if (from !== to) labels.push(`${label} ${from} → ${to}`); };
  pair('Mode', before.mode === 'foundation' ? 'new foundation' : 'improve', after.mode === 'foundation' ? 'new foundation' : 'improve');
  pair('Size class', MODEL_DESIGN_FAMILIES[before.family].name, MODEL_DESIGN_FAMILIES[after.family].name);
  pair('Parameters', before.parameterMillions / 1000 + 'B', after.parameterMillions / 1000 + 'B');
  pair('Sparsity', before.sparsityBps / 100 + '%', after.sparsityBps / 100 + '%');
  const backbone = (spec: ModelDesignSpec) => (backboneDefinition(spec.architecture.backbone)?.name ?? spec.architecture.backbone) + (spec.architecture.backbone === 'hybrid' ? ` ${spec.architecture.attentionShareBps / 100}% attention` : '');
  pair('Backbone', backbone(before), backbone(after));
  pair('Retrieval-native design', before.architecture.retrievalNative ? 'on' : 'off', after.architecture.retrievalNative ? 'on' : 'off');
  const modelName = (id: string | null) => id ? teacherName?.(id) ?? 'selected model' : 'none';
  pair('Transfer source', modelName(before.architecture.transferFromModelId), modelName(after.architecture.transferFromModelId));
  pair('Over-training', before.run.overTraining ? 'on' : 'off', after.run.overTraining ? 'on' : 'off');
  pair('Layers', String(before.architecture.layers), String(after.architecture.layers));
  pair('Attention heads', String(before.architecture.heads), String(after.architecture.heads));
  pair('Context window', contextLabel(before.architecture.contextK), contextLabel(after.architecture.contextK));
  for (const key of ['attention', 'precision', 'objective'] as const) pair(key === 'attention' ? 'Attention' : key === 'precision' ? 'Precision' : 'Training focus',
    customizationOptionName(key, (before.customization ?? DEFAULT_MODEL_CUSTOMIZATION)[key]), customizationOptionName(key, (after.customization ?? DEFAULT_MODEL_CUSTOMIZATION)[key]));
  pair('Caution', cautionLabel(before.character.cautionBps), cautionLabel(after.character.cautionBps));
  const beforeCharter = before.character.charter, afterCharter = after.character.charter;
  pair('Charter', charterName(beforeCharter), charterName(afterCharter));
  if (beforeCharter && afterCharter && charterName(beforeCharter) === charterName(afterCharter)) {
    for (const { id, name } of PRINCIPLES) pair(name, `${beforeCharter[id]}%`, `${afterCharter[id]}%`);
  }
  if (JSON.stringify(before.curriculum.stages) !== JSON.stringify(after.curriculum.stages)) pair('Stages:', stagesLabel(before), stagesLabel(after));
  pair('Learning schedule', LEARNING_SCHEDULES[before.curriculum.schedule].name, LEARNING_SCHEDULES[after.curriculum.schedule].name);
  const teacher = (spec: ModelDesignSpec) => spec.curriculum.stages.find(item => item.teacherModelId);
  const previousTeacher = teacher(before), nextTeacher = teacher(after);
  if (previousTeacher?.teacherModelId !== nextTeacher?.teacherModelId) {
    const name = (id: string | null | undefined) => id ? teacherName?.(id) ?? 'selected model' : 'none';
    pair('Teacher model', name(previousTeacher?.teacherModelId), name(nextTeacher?.teacherModelId));
  }
  if (previousTeacher?.focus !== nextTeacher?.focus) pair('Teacher skill', previousTeacher?.focus ? DESIGN_SKILL_NAMES[previousTeacher.focus] : 'none', nextTeacher?.focus ? DESIGN_SKILL_NAMES[nextTeacher.focus] : 'none');
  const checkpoints = (spec: ModelDesignSpec) => spec.run.checkpoints === 'midpoint' ? 'at 50%' : spec.run.checkpoints === 'every-10' ? 'every 10%' : 'at stage ends';
  pair('Checkpoints', checkpoints(before), checkpoints(after));
  pair('Risk profile', before.run.profile, after.run.profile);
  pair('Workspace', before.run.workspace, after.run.workspace);
  pair('Priority', before.run.priority, after.run.priority);
  pair('Branch', before.run.branch ? 'yes' : 'no', after.run.branch ? 'yes' : 'no');
  pair('Budget', before.computeBudgetCUw / U + ' CUw', after.computeBudgetCUw / U + ' CUw');
  if (JSON.stringify(before.dataMix) !== JSON.stringify(after.dataMix)) labels.push('Data mix changed');
  if (JSON.stringify(before.system ?? null) !== JSON.stringify(after.system ?? null)) labels.push('AI system changed');
  if (before.name !== after.name && !labels.length) labels.push('Renamed');
  return labels.length > 3 ? [...labels.slice(0, 3), `and ${labels.length - 3} more`] : labels;
}

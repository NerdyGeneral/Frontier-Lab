'use client';

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Brain, Layers, LockKeyhole } from 'lucide-react';
import { RESOURCE_SCALE as U, type GameState, type ModelVersion } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { ModelCustomization } from '../contracts/model-customization';
import { DEFAULT_MODEL_CUSTOMIZATION, MODEL_CUSTOMIZATION_OPTIONS } from '../content/model-customization';
import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS } from '../content/wave11-policy';
import { CONTENT } from '../content/catalog';
import { MODEL_DESIGN_FAMILIES, familyMaxMillions, getModelDesignForecast, getAISystemForecastModel } from '../modules/model-design';
import { BASE_BEHAVIOR, buildTrainingPlan, getTrainingPreview } from '../modules/lab-planner';
import { customSystemEvidenceRejection } from '../modules/model-design-training';
import { getAISystemMetrics } from '../modules/ai-systems';
import { hasResearch } from '../modules/research';
import { formatMoney, formatUnits } from '../core/math';
import { formatWorkPoints } from '../modules/workforce-points';
import { MODEL_CUSTOMIZATION_KEYS, MODEL_DESIGN_PURPOSES, STUDIO_TEMPLATES, applyModelDesignPurpose, applyStudioTemplate, customizationOptionName, inheritModelDesignDraft, newFoundationDraft, type ModelCustomizationKey } from './model-design-draft';
import { CautionDial, ContextWindowChoices, NetworkShapeChoices, RunChoices, StagePlanEditor, runSummary } from './studio-design-controls';
import { CharterChoices } from './studio-character-controls';
import { CharacterScores } from './studio-character-views';
import { charterName } from '../modules/studio-character';
import { BackboneChoices } from './studio-backbone-controls';
import { ExperimentalArchitectureChoices, OverTrainingChoice } from './studio-experimental-design-controls';
import { studioExperimentStatus } from '../modules/experimental-models';
import { RETRIEVAL_NATIVE } from '../content/training-studio-experimental-design';
import { studioRunWork } from '../modules/studio-run';
import { runProfile } from '../content/training-studio-run';
import { LEARNING_SCHEDULES } from '../content/training-studio-schedule';
import { DEFAULT_STUDIO_RUN } from '../content/training-studio-curriculum';
import { mulDiv } from '../core/math';
import { StudioStageStrip, WhatChanged, type DesignEdit } from './studio-stage-strip';
import { backboneName, cautionText, contextName } from './training-insight-views';
import { studioResearchIds } from '../modules/model-design';
import { stageName } from '../modules/studio-curriculum';
import { canonicalStateHash, canonicalEqual } from '../core/canonical';
import { useStudioTaskActions, useStudioTrainingSelection } from './studio-interaction-context';
import { DESIGN_SKILL_NAMES, forecastSkill, getComputeBenefitHint, getDesignCandidateForecast, humanizeDesignRequirement, rememberModelDesign } from './model-design-insights';
import { TrainingBudgetExplorer } from './training-budget-explorer';
import { useModelWorkspace } from './model-workspace-context';
import { developmentGoalChecks, developmentGoalName } from './development-goals';
import { DevelopmentGoalSummary } from './development-workspace';
import { AISystemDesigner, AISystemMetricsView, aiSystemName } from './ai-system-designer';
import { getDatasetContributions, getDesignChoiceContributions, getRivalBenchmarks, getSkillLimits, getStageForecast, getTrainingCurve, getTrainingRunChecks, getTrainingTime, getTrainingValue } from '../modules/training-insights';
import { CheckpointProgressView, DatasetContributionsView, DesignChoicesView, ForecastSkills, RivalComparisonView, RunChecksView, SkillLimitsView, TrainingValueView } from './training-insight-views';
import type { TrainingReadiness } from '../modules/training-readiness';
import { DetailLevelSwitch, DevelopFormSection, DevelopLayout, DevelopSectionTabs, Disclosure, SummaryGroup, SummaryTabs, useDevelopSection, type DevelopFocus, type DevelopSection } from './develop-page';

type DesignDomain = keyof ModelDesignSpec['dataMix'];
type Family = ModelDesignSpec['family'];
const DOMAINS: readonly { id: DesignDomain; label: string; description: string; color: string }[] = [
  { id: 'conversation', label: 'Conversation', description: 'Helpful, natural dialogue.', color: '#79c9ac' },
  { id: 'documents', label: 'Documents', description: 'Read and extract information.', color: '#7fbfdf' },
  { id: 'coding', label: 'Coding', description: 'Write and understand code.', color: '#9dacf3' },
  { id: 'tools', label: 'Tool use', description: 'Choose and use functions.', color: '#c2a1df' },
  { id: 'reasoning', label: 'Reasoning', description: 'Solve problems over multiple steps.', color: '#e3bd7e' },
  { id: 'longContext', label: 'Long context', description: 'Connect information across long inputs.', color: '#db9eaa' },
  { id: 'multimodal', label: 'Multimodal', description: 'Understand images alongside text.', color: '#a9c88b' },
];
const CORE_DOMAINS = ['conversation', 'documents', 'coding', 'tools'] as const;
const isCore = (id: DesignDomain): id is typeof CORE_DOMAINS[number] => (CORE_DOMAINS as readonly string[]).includes(id);
const score = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
/** A change too small to show at one decimal place reads as no change, not as "−0". */
const signedScore = (bps: number) => Math.round(Math.abs(bps) / 10) === 0 ? '0' : (bps > 0 ? '+' : '−') + score(Math.abs(bps));
const operatingWork = (work: number) => work.toLocaleString('en-US', { maximumFractionDigits: 4 });
const workMultiple = (bps: number) => (bps / 10000).toFixed(2);
const forecastSpan = (minimum: number, maximum: number, format: (value: number) => string) => {
  const low = format(minimum), high = format(maximum);
  return low === high ? low : `${low}–${high}`;
};
const billions = (millions: number) => (millions / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 });
const prettyFamily = (family: Family) => MODEL_DESIGN_FAMILIES[family].name;
const mixTotal = (spec: ModelDesignSpec) => DOMAINS.reduce((sum, domain) => sum + spec.dataMix[domain.id], 0);
const mixShare = (spec: ModelDesignSpec, domain: DesignDomain) => mixTotal(spec) > 0 ? spec.dataMix[domain] / mixTotal(spec) : 0;
const weeksText = (weeks: number) => `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;

/** Round the visible shares together, so their labels still total 100%. */
function displayedShares(spec: ModelDesignSpec): Record<DesignDomain, number> {
  const exact = DOMAINS.map(({ id }) => ({ id, percent: mixShare(spec, id) * 100 }));
  const values = Object.fromEntries(exact.map(item => [item.id, Math.floor(item.percent)])) as Record<DesignDomain, number>;
  if (mixTotal(spec) === 0) return values;
  let remainder = 100 - Object.values(values).reduce((sum, value) => sum + value, 0);
  for (const item of [...exact].sort((a, b) => (b.percent % 1) - (a.percent % 1))) {
    if (remainder-- <= 0) break;
    values[item.id]++;
  }
  return values;
}

function selectedPackets(game: GameState, packetIds: readonly string[]) {
  return [...new Set(packetIds)].map(id => game.slices.data.packets[id])
    .filter(packet => packet && packet.prepared && (packet.companyId ?? game.playerCompanyId) === game.playerCompanyId);
}

function hasExamples(game: GameState, packetIds: readonly string[], domain: DesignDomain) {
  return selectedPackets(game, packetIds).some(packet => packet.readyUnits > 0 &&
    (isCore(domain) ? packet.coverageBps[domain] : packet.advancedCoverageBps?.[domain] ?? 0) > 0);
}

function startingScore(base: ModelVersion | undefined, domain: DesignDomain) {
  return base ? isCore(domain) ? base.capabilityBps[domain] : base.advancedCapabilities?.[domain] ?? 0 : 0;
}

const CUSTOMIZATION_LABELS: Record<ModelCustomizationKey, string> = {
  attention: 'Attention design', contextWindow: 'Context capacity', precision: 'Weight precision',
  objective: 'Training focus', behavior: 'Response style',
};
const researchName = (id: string) => CONTENT.research.find(item => item.id === id)?.name ?? id;

function lockedCustomizationResearch(game: GameState, choices: ModelCustomization) {
  return MODEL_CUSTOMIZATION_KEYS.flatMap(key => {
    const selected = MODEL_CUSTOMIZATION_OPTIONS[key].find(option => option.value === choices[key]);
    return selected?.requiredResearch && !hasResearch(game, game.playerCompanyId, selected.requiredResearch) ? [selected.requiredResearch] : [];
  });
}
/** Research a whole design still needs: its customization tiers and its studio choices. */
function lockedDesignResearch(game: GameState, spec: ModelDesignSpec) {
  return [...new Set([...lockedCustomizationResearch(game, spec.customization ?? DEFAULT_MODEL_CUSTOMIZATION),
    ...studioResearchIds(spec).filter(id => !hasResearch(game, game.playerCompanyId, id))])];
}
/** Whether the advanced rows are shown, remembered in this browser only (not in the game).
 * The designer is loaded on demand in the browser, so the saved choice is read when it first renders. */
const DESIGNER_VIEW_KEY = 'frontier-lab:designer-view';
function readDesignerView(): boolean {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(DESIGNER_VIEW_KEY) === 'advanced'; } catch { return false; }
}
export function useDesignerDetailLevel(): [boolean, (advanced: boolean) => void] {
  const [advanced, setAdvanced] = useState<boolean>(readDesignerView);
  return [advanced, next => { setAdvanced(next); try { window.localStorage.setItem(DESIGNER_VIEW_KEY, next ? 'advanced' : 'simple'); } catch { /* storage unavailable: kept for this page only */ } }];
}

export function ModelDesignResearchRequirement({ game, id, onOpenResearch }: { game: GameState; id: string; onOpenResearch?: (id: string) => void }) {
  const definition = CONTENT.research.find(item => item.id === id);
  const prerequisites = (definition?.requires ?? []).filter(required => !hasResearch(game, game.playerCompanyId, required));
  return <li><a href={onOpenResearch ? '#research-method-' + id : '#research'} onClick={event => {
    if (onOpenResearch) { event.preventDefault(); onOpenResearch(id); }
  }}>{researchName(id)}</a>{prerequisites.length > 0 && <small>First: {prerequisites.map(researchName).join(', ')}.</small>}</li>;
}

function DesignResearchRequirements({ game, ids }: { game: GameState; ids: readonly string[] }) {
  const actions = useStudioTaskActions();
  return <ul className="model-design-requirement-links">{[...new Set(ids)].map(id => <ModelDesignResearchRequirement key={id} game={game} id={id} onOpenResearch={actions?.openResearch} />)}</ul>;
}

function CustomizationChoices({ game, field, value, inherited = false, onChange }: {
  game: GameState; field: ModelCustomizationKey; value: ModelCustomization; inherited?: boolean;
  onChange: (key: ModelCustomizationKey, value: string) => void;
}) {
  const id = useId();
  const options = MODEL_CUSTOMIZATION_OPTIONS[field];
  const selected = options.find(option => option.value === value[field]);
  const required = selected?.requiredResearch;
  const needsResearch = required && !hasResearch(game, game.playerCompanyId, required);
  return <div className="model-customization-group" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`}>
    <div className="model-customization-label"><h5 id={`${id}-label`}>{CUSTOMIZATION_LABELS[field]}</h5>{inherited && <span>Inherited from starting model</span>}</div>
    <div className="model-customization-options">
      {options.map(option => {
        const locked = !!option.requiredResearch && !hasResearch(game, game.playerCompanyId, option.requiredResearch);
        return <button key={option.value} type="button" disabled={inherited} aria-pressed={value[field] === option.value}
          data-locked={locked} onClick={() => onChange(field, option.value)}
          aria-label={option.name + (locked ? ' · Requires ' + researchName(option.requiredResearch!) : '')} title={locked ? 'Research needed: ' + researchName(option.requiredResearch!) : undefined}>
          <span>{option.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span>
          {locked && <small className="model-customization-lock-note">Research needed</small>}
        </button>;
      })}
    </div>
    <p id={`${id}-help`} className="model-design-help">{selected?.description}</p>
    {needsResearch && <div className="model-customization-unlock"><span>Research needed</span><DesignResearchRequirements game={game} ids={[required]} /></div>}
  </div>;
}

/** Rows that replace the custom design's rows when a standard recipe is chosen. */
export type RecipeSections = Record<Exclude<DevelopSection, 'plan'>, ReactNode>;

export interface ModelDesignerProps {
  game: GameState;
  baseModelId: string;
  packetIds: string[];
  value: ModelDesignSpec;
  onChange: (spec: ModelDesignSpec) => void;
  canAct: boolean;
  /** Show the forecast beside the form (a standalone designer). */
  showForecast?: boolean;
  /** Offer the improve / new foundation choice inside the form. The Develop page has its own starting-point picker. */
  showModeChoice?: boolean;
  /** Kept for callers of the earlier designer; the form has one layout. */
  compactHeader?: boolean;
  /** The dataset choice, shown at the top of Data mix. */
  dataChoices?: ReactNode;
  /** A standard recipe is active: its rows stand in each section instead of the custom rows. */
  recipe?: RecipeSections | null;
  /** Extra cards at the end of the template strip. */
  extraTemplates?: ReactNode;
  /** Called when a design template is applied, so the page can leave a standard recipe. */
  onUseDesign?: () => void;
  /** Open one section. */
  focus?: DevelopFocus | null;
  /** Rows at the top of the Plan tab, above the templates. */
  planLead?: ReactNode;
}

/** Inputs are a draft owned by the training task. Nothing here changes campaign state. */
export function ModelDesigner({ game, baseModelId, packetIds, value, onChange, canAct, showForecast = true, showModeChoice = true, dataChoices, recipe = null, extraTemplates, onUseDesign, focus, planLead }: ModelDesignerProps) {
  const id = useId();
  const [section, setSection] = useDevelopSection(id, focus);
  const base = game.slices.models.versions[baseModelId];
  const family = MODEL_DESIGN_FAMILIES[value.family];
  const sizeMaximum = familyMaxMillions(game, game.playerCompanyId, value.family);
  const foundations = value.mode === 'foundation';
  const dataTotal = mixTotal(value);
  const visibleShares = displayedShares(value);
  const prepared = selectedPackets(game, packetIds);
  const [allBuilds,showBuilds]=useState(false);
  const [undo, setUndo] = useState<ModelDesignSpec[]>([]);
  const [advanced, setAdvanced] = useDesignerDetailLevel();
  const stagesRef = useRef<HTMLDivElement>(null);
  const expectedValue = useRef(canonicalStateHash(value)), editGroup = useRef<string | null>(null);
  const applyChange = (next: ModelDesignSpec, group?: string) => {
    if (canonicalEqual(next, value)) return;
    if (!group || editGroup.current !== group) setUndo(history => rememberModelDesign(history, value));
    editGroup.current = group ?? null; expectedValue.current = canonicalStateHash(next); onChange(next);
  };
  const changed = (patch: Partial<ModelDesignSpec>, group?: string) => applyChange({ ...value, ...patch }, group);
  const choice = getModelDesignForecast(game, game.playerCompanyId, baseModelId, packetIds, value);
  const researchLevel = choice.researchLevel;
  const customization = value.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
  const focusSummary = DOMAINS.filter(domain => visibleShares[domain.id] > 0).sort((a, b) => visibleShares[b.id] - visibleShares[a.id])
    .slice(0, 3).map(domain => `${domain.label} ${visibleShares[domain.id]}%`).join(' · ');
  const missingData = DOMAINS.filter(domain => value.dataMix[domain.id] > 0 && !hasExamples(game, packetIds, domain.id));
  useEffect(() => {
    const key = canonicalStateHash(value);
    if (key !== expectedValue.current) { setUndo([]); editGroup.current = null; expectedValue.current = key; }
  }, [value]);
  const undoChange = () => {
    const previous = undo.at(-1); if (!previous) return;
    expectedValue.current = canonicalStateHash(previous); editGroup.current = null;
    setUndo(history => history.slice(0, -1)); onChange(structuredClone(previous));
  };

  // Changing the selected starting model must also change an adaptation's
  // inherited hardware design, rather than silently train with a stale family.
  useEffect(() => {
    if (value.mode !== 'adaptation' || !base) return;
    const inherited = inheritModelDesignDraft(value, base);
    if (value.family !== inherited.family || value.parameterMillions !== inherited.parameterMillions || value.sparsityBps !== inherited.sparsityBps
      || JSON.stringify(value.customization) !== JSON.stringify(inherited.customization)
      || JSON.stringify(value.architecture) !== JSON.stringify(inherited.architecture)
      || JSON.stringify(value.system) !== JSON.stringify(inherited.system)) onChange(inherited);
  }, [base, value, onChange]);

  const setMode = (mode: ModelDesignSpec['mode']) => {
    if (mode === value.mode) return;
    const next = { ...value, mode };
    applyChange(mode === 'foundation' ? newFoundationDraft() : base ? inheritModelDesignDraft(next, base) : next);
  };
  const selectFamily = (next: Family) => {
    const config = MODEL_DESIGN_FAMILIES[next];
    changed({ family: next, parameterMillions: config.defaultMillions, computeBudgetCUw: config.defaultComputeCUw });
  };
  const setSize = (next: number) => {
    if (!Number.isFinite(next)) return;
    changed({ parameterMillions: Math.max(family.minMillions, Math.min(sizeMaximum, Math.round(next / 250) * 250)) }, 'size');
  };
  const setBudget = (next: number) => {
    if (!Number.isFinite(next)) return;
    changed({ computeBudgetCUw: Math.max(U, Math.min(50000 * U, Math.round(next) * U)) }, 'budget');
  };
  const setCustomization = (key: ModelCustomizationKey, next: string) => changed({ customization: { ...customization, [key]: next } });
  const applyTemplate = (next: ModelDesignSpec) => { applyChange(next); onUseDesign?.(); };
  const draftResearch = lockedDesignResearch(game, value);
  const custom = !recipe;
  const endEdit = () => { editGroup.current = null; };

  const templates = <section className="develop-templates" aria-labelledby={`${id}-templates`}>
    <h3 id={`${id}-templates`} className="develop-templates-title">Templates <button type="button" aria-pressed={allBuilds} onClick={()=>showBuilds(v=>!v)}>{allBuilds?'Available now':'Full catalog'}</button></h3>
    <p id={`${id}-build-help`} className="model-design-help">A complete build fills every setting, stages included. A quick preset sets the mix, budget, focus and response style.{foundations ? ' It also sets attention, context and precision.' : ' Architecture stays inherited.'} Undo restores the earlier draft.</p>
    <div className="develop-template-strip">
      <div className="model-design-purpose-presets studio-templates" role="group" aria-label="Complete model builds" aria-describedby={`${id}-build-help`}>
        {STUDIO_TEMPLATES.map(template => {
          const next = applyStudioTemplate(value, template, base), locked = lockedDesignResearch(game, next);
          const selected = custom && canonicalEqual({ ...next, name: value.name }, value);
          const stages = next.curriculum.stages.map(item => stageName(item.kind, next.mode) + ' ' + item.shareBps / 100 + '%').join(' · ');
          const researchNeeded = locked.length ? humanizeDesignRequirement(`Complete ${locked.join(', ')} to train this build.`) : undefined;
          return <button hidden={!allBuilds&&!!locked.length&&!selected} type="button" key={template.id} title={[template.note, researchNeeded].filter(Boolean).join('\n')} aria-pressed={selected} disabled={!canAct} onClick={() => applyTemplate(next)}
            aria-describedby={researchNeeded ? `${id}-build-${template.id}` : undefined}
            aria-label={'Apply ' + template.name + ' build' + (locked.length ? ' · ' + locked.length + ' research ' + (locked.length === 1 ? 'unlock' : 'unlocks') + ' needed' : '')}>
            <strong>{template.name}</strong><span>{stages}</span>
            {next.architecture.backbone === 'neuro-symbolic' && studioExperimentStatus(game, game.playerCompanyId, 'T5') !== 'proven' && <span>Prototype · trial required</span>}
            {locked.length > 0 && <small><LockKeyhole size={12} aria-hidden="true" />{locked.length} to research</small>}
            {next.curriculum.schedule !== 'even' && <small>{LEARNING_SCHEDULES[next.curriculum.schedule].name} learning schedule</small>}
            {researchNeeded && <span id={`${id}-build-${template.id}`} className="visually-hidden">{researchNeeded}</span>}
          </button>;
        })}
      </div>
      <div className="model-design-purpose-presets develop-quick-presets" role="group" aria-label="Quick presets" aria-describedby={`${id}-build-help`}>
        {MODEL_DESIGN_PURPOSES.map(purpose => {
          const next = applyModelDesignPurpose(value, purpose, base);
          const locked = lockedCustomizationResearch(game, next.customization!);
          const selected = custom && value.computeBudgetCUw === next.computeBudgetCUw && DOMAINS.every(domain => value.dataMix[domain.id] === next.dataMix[domain.id])
            && MODEL_CUSTOMIZATION_KEYS.every(key => customization[key] === next.customization![key]);
          return <button type="button" key={purpose.id} title={purpose.description} disabled={!canAct} aria-label={'Apply ' + purpose.name + ' starting design' + (locked.length ? ' · ' + locked.length + ' research ' + (locked.length === 1 ? 'unlock' : 'unlocks') + ' needed' : '')} aria-pressed={selected} onClick={() => applyTemplate(next)}>
            <strong>{purpose.name}</strong><span>Quick preset</span>
            {locked.length > 0 && <small><LockKeyhole size={12} aria-hidden="true" />{locked.length} to research</small>}
          </button>;
        })}
        {extraTemplates}
      </div>
    </div>
    {custom && draftResearch.length > 0 && <p className="model-design-help">{humanizeDesignRequirement(`Complete ${draftResearch.join(', ')} to train this draft.`)}</p>}
  </section>;

  const learning = recipe ? recipe.learning : <>
    <div ref={stagesRef} className="develop-row"><StagePlanEditor game={game} value={value} advanced={advanced} onChange={next => applyChange(next)} />
      {!advanced && value.curriculum.stages.length > 1 && <p className="model-design-help">Show advanced settings to change the share of each stage, the specialize focus and strength, and when checkpoints are saved.</p>}
      {!advanced && value.curriculum.stages.some(stage => stage.kind === 'compress') && <p className="model-design-help">Show advanced settings to choose a teacher for Distil and compress.</p>}
    </div>
    <div className="develop-row model-design-learning-choices">
      <CustomizationChoices game={game} field="objective" value={customization} onChange={setCustomization} />
      <CautionDial game={game} value={value} onChange={next => applyChange(next, 'caution')} />
      <CharterChoices game={game} value={value} charter={choice.studio.charter} advanced={advanced}
        onChange={next => applyChange(next)} onOpenStages={() => { stagesRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); stagesRef.current?.querySelector<HTMLElement>('button, input, select')?.focus({ preventScroll: true }); }} />
    </div>
  </>;

  const architecture = recipe ? recipe.architecture : foundations ? <>
    <div className="develop-row">
      <div className="model-design-families" role="group" aria-label="Model family">
        {(Object.keys(MODEL_DESIGN_FAMILIES) as Family[]).map(key => {
          const config = MODEL_DESIGN_FAMILIES[key];
          const unlockLevel = key === 'edge' ? 1 : key === 'frontier' ? 3 : 0;
          const locked = researchLevel < unlockLevel;
          return <button type="button" key={key} aria-pressed={value.family === key} title={config.description}
            onClick={() => selectFamily(key)} data-locked={locked}>
            <strong>{config.name}{locked && <LockKeyhole size={13} aria-hidden="true" />}</strong>
            <span>{billions(config.minMillions)}–{billions(familyMaxMillions(game, game.playerCompanyId, key))}B</span>
            <small>{locked ? `Research level ${unlockLevel}` : key === 'edge' ? 'Low memory' : key === 'frontier' ? 'Highest capacity' : key === 'compact' ? 'Focused skills' : 'Broad skills'}</small>
          </button>;
        })}
      </div>
      <p className="model-design-help">{family.description}</p>
    </div>
    <div className="model-design-knobs develop-row">
      <div className="model-design-control">
        <div className="model-design-control-heading"><label htmlFor={`${id}-size`}>Model size</label><span><input id={`${id}-size-number`} aria-label="Model size in billions of parameters" type="number" min={family.minMillions / 1000} max={sizeMaximum / 1000} step={0.25} value={value.parameterMillions / 1000} onChange={event => setSize(event.target.valueAsNumber * 1000)} /> B</span></div>
        <input id={`${id}-size`} type="range" min={family.minMillions} max={sizeMaximum} step={250} value={value.parameterMillions} aria-valuetext={`${billions(value.parameterMillions)} billion parameters`} onChange={event => setSize(event.target.valueAsNumber)} />
        <p className="model-design-help">More parameters raise potential and memory needs. They also need more training work.</p>
      </div>
      <div className="model-design-control">
        <div className="model-design-control-heading"><label htmlFor={`${id}-sparsity`}>Sparsity</label><output htmlFor={`${id}-sparsity`}>{value.sparsityBps / 100}% skipped per token</output></div>
        {value.system?.kind === 'experts' && <p className="model-design-help">Expert routing chooses the active parameter share. Use the experts-per-request control under AI system. Expert networks also need fast fabric and at least 16 CU in one compatible pool.</p>}
        <input id={`${id}-sparsity`} type="range" min={0} max={8000} step={500} value={value.sparsityBps} disabled={value.system?.kind === 'experts'} aria-valuetext={`${value.sparsityBps / 100}% of parameters inactive per token`} onChange={event => changed({ sparsityBps: event.target.valueAsNumber }, 'sparsity')} />
        <p className="model-design-help">Sparsity can help a limited training budget; with enough training its score penalty can dominate. It adds memory and needs fast fabric.</p>
      </div>
    </div>
    <div className="develop-row"><BackboneChoices game={game} value={value} advanced={advanced} baseModelId={baseModelId} packetIds={packetIds} onChange={next => applyChange(next, 'backbone')} />
      <ExperimentalArchitectureChoices game={game} value={value} advanced={advanced} onChange={applyChange} /></div>
    {advanced && <div className="develop-row"><NetworkShapeChoices game={game} value={value} onChange={next => applyChange(next)} /></div>}
    <div className="develop-row"><CustomizationChoices game={game} field="attention" value={customization} onChange={setCustomization} /></div>
    <div className="develop-row"><ContextWindowChoices game={game} value={value} onChange={next => applyChange(next)} /></div>
    <div className="develop-row"><CustomizationChoices game={game} field="precision" value={customization} onChange={setCustomization} /></div>
    <p className="model-design-help">Locked choices remain visible for planning. Select one to preview its tradeoffs; complete the named research before starting the run.</p>
  </> : <div className="model-design-inherited-profile">
    <p>{base?.name ?? 'Selected model'} keeps its {prettyFamily(value.family).toLowerCase()} architecture.</p>
    <dl><div><dt>Size</dt><dd>{billions(value.parameterMillions)}B · {value.sparsityBps / 100}% sparse</dd></div>
      {(['attention', 'contextWindow', 'precision'] as const).map(field => <div key={field}><dt>{CUSTOMIZATION_LABELS[field]}</dt><dd>{customizationOptionName(field, customization[field])}{field === 'contextWindow' && ` · ${contextName(value.architecture.contextK)}`}</dd></div>)}
      <div><dt>Backbone</dt><dd>{backboneName(value.architecture)}</dd></div>
      <div><dt>Network</dt><dd>{value.architecture.layers} layers · {value.architecture.heads} attention heads</dd></div></dl>
    <p className="model-design-help">Start a new foundation to change size, attention, context capacity, or precision.</p>
  </div>;

  const system = recipe ? recipe.system : <AISystemDesigner game={game} value={value.system} inherited={!foundations} trainingBudgetCUw={value.computeBudgetCUw}
    onChange={next => { const spec = { ...value }; if (next) spec.system = next; else delete spec.system; if (next?.kind === 'experts') spec.sparsityBps = 0; applyChange(spec); }}
    onNewFoundation={() => setMode('foundation')} />;

  const mix = <>
    {dataChoices}
    {recipe ? recipe.mix : <>
      <h4 className="develop-subheading">Training priorities</h4>
      <p className="model-design-help">{focusSummary || 'Choose at least one priority'} · {prepared.length} prepared {prepared.length === 1 ? 'dataset' : 'datasets'}.</p>
      {missingData.length > 0 && <p className="model-design-warning">Missing examples: {missingData.map(domain => domain.label).join(', ')}.</p>}
      <p className="model-design-help">Set relative priorities. Their shares always add up to 100% when at least one is above zero. A priority needs matching prepared examples to improve.</p>
      <div className="model-design-mix-bar" aria-hidden="true">{DOMAINS.map(domain => <span key={domain.id} style={{ width: `${mixShare(value, domain.id) * 100}%`, background: domain.color }} />)}</div>
      <div className="model-design-mix-controls">
        {DOMAINS.map(domain => {
          const covered = hasExamples(game, packetIds, domain.id), share = mixShare(value, domain.id);
          return <div key={domain.id} className="model-design-mix-row" data-advanced-skill={!isCore(domain.id) || undefined} style={{ '--skill-color': domain.color } as CSSProperties}>
            <div className="model-design-mix-label"><label htmlFor={`${id}-mix-${domain.id}`}><i aria-hidden="true" />{domain.label}</label>
              <output htmlFor={`${id}-mix-${domain.id}`}>{visibleShares[domain.id]}% <span>of mix</span></output></div>
            <input id={`${id}-mix-${domain.id}`} type="range" min={0} max={100} step={1} value={value.dataMix[domain.id]} aria-label={`${domain.label} priority`} aria-valuetext={`${value.dataMix[domain.id]} priority, ${visibleShares[domain.id]}% of training mix`} aria-describedby={`${id}-help-${domain.id}`} onChange={event => changed({ dataMix: { ...value.dataMix, [domain.id]: event.target.valueAsNumber } }, 'mix-' + domain.id)} />
            <p id={`${id}-help-${domain.id}`} className="model-design-data-status" data-missing={!covered && share > 0}>{share === 0 ? 'Not targeted in this run' : covered ? domain.description : 'No matching prepared data selected'}</p>
          </div>;
        })}
      </div>
      {dataTotal === 0 && <p className="model-design-warning" role="status">Choose at least one training priority.</p>}
      {!dataChoices && <p className="model-design-selection"><strong>{prepared.length} prepared {prepared.length === 1 ? 'dataset' : 'datasets'} selected</strong>{prepared.length ? <span>{prepared.map(packet => packet.name).join(' · ')}</span> : <span>Choose prepared training data, or acquire and prepare a specialist pack.</span>}</p>}
    </>}
  </>;

  const budget = recipe ? recipe.budget : <>
    <div className="develop-row training-budget-controls">
      <label className="model-design-budget" htmlFor={`${id}-budget`}>Training compute budget <span><input id={`${id}-budget`} type="number" min={1} max={50000} step={1} inputMode="numeric" value={value.computeBudgetCUw / U} onChange={event => setBudget(event.target.valueAsNumber)} /> CUw</span></label>
      <div className="model-design-presets" role="group" aria-label="Training budget starting points">
        {([{ label: 'Short run', multiplier: .5 }, { label: 'Standard run', multiplier: 1 }, { label: 'Long run', multiplier: 2 }] as const).map(preset => {
          const amount = Math.max(1, Math.round(family.defaultComputeCUw * preset.multiplier / U));
          return <button key={preset.label} type="button" onClick={() => setBudget(amount)}>{preset.label}<span>{amount.toLocaleString()} CUw</span></button>;
        })}
      </div>
      <p className="model-design-help">This is work the run must actually complete. Larger budgets can improve learning, with diminishing returns. More work takes more time and operating cash.</p>
    </div>
    <Disclosure title="Compare training budgets" hint="Skill, cost and time at smaller and larger budgets">
      {() => <TrainingBudgetExplorer game={game} baseModelId={baseModelId} packetIds={packetIds} value={value} canAct={canAct} onApply={computeBudgetCUw => changed({ computeBudgetCUw })} />}
    </Disclosure>
    <div className="develop-row"><h4 className="develop-subheading">Run choices</h4>
      <RunChoices game={game} value={value} baseModelId={baseModelId} advanced={advanced} onChange={next => applyChange(next)} />
      <OverTrainingChoice game={game} value={value} onChange={applyChange} /></div>
  </>;

  const controls = <section className="model-designer develop-design" data-develop-route={recipe ? 'recipe' : 'custom'} aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`} className="visually-hidden">{recipe ? 'Standard recipe settings' : foundations ? 'New foundation design' : 'Next version settings'}</h3>
    {showModeChoice && <div className="model-design-mode" role="group" aria-label="Starting point">
      <button type="button" aria-pressed={!foundations} disabled={!canAct} onClick={() => setMode('adaptation')}><Brain size={18} aria-hidden="true" /><span>Improve this model<small>Keep its size and architecture</small></span></button>
      <button type="button" aria-pressed={foundations} disabled={!canAct} onClick={() => setMode('foundation')}><Layers size={18} aria-hidden="true" /><span>Start from scratch<small>Choose a new size and architecture</small></span></button>
    </div>}
    <DevelopSectionTabs formId={id} value={section} onChange={setSection}
      notes={{ learning: recipe ? 'Standard recipe' : undefined, architecture: !recipe && !foundations ? 'Inherited from the starting model' : undefined, system: !recipe && !foundations ? 'Inherited from the starting model' : undefined }}>
      <DetailLevelSwitch advanced={advanced} onChange={setAdvanced} />
    </DevelopSectionTabs>
    <fieldset className="model-design-fieldset develop-sections" disabled={!canAct} onBlur={endEdit}>
      <legend className="visually-hidden">Model settings</legend>
      <DevelopFormSection formId={id} section="plan" active={section === 'plan'}>
        {planLead}
        {custom && <div className="develop-name-row">
          <label className="model-design-name" htmlFor={`${id}-name`}>New version name
            <input id={`${id}-name`} value={value.name} disabled={!canAct} onChange={event => changed({ name: event.target.value }, 'name')} onBlur={endEdit} maxLength={48} autoComplete="off" placeholder="Name your model" />
          </label>
          <button type="button" disabled={!canAct || !undo.length} onClick={undoChange}>Undo last change</button>
        </div>}
        {templates}
      </DevelopFormSection>
      <DevelopFormSection formId={id} section="learning" active={section === 'learning'} note={recipe ? 'Standard recipe' : undefined}>{learning}</DevelopFormSection>
      <DevelopFormSection formId={id} section="architecture" active={section === 'architecture'} note={!recipe && !foundations ? 'Inherited from the starting model' : undefined}>{architecture}</DevelopFormSection>
      <DevelopFormSection formId={id} section="system" active={section === 'system'} note={!recipe && !foundations ? 'Inherited from the starting model' : undefined}>{system}</DevelopFormSection>
      <DevelopFormSection formId={id} section="mix" active={section === 'mix'}>{mix}</DevelopFormSection>
      <DevelopFormSection formId={id} section="budget" active={section === 'budget'}>{budget}</DevelopFormSection>
    </fieldset>
  </section>;
  return showForecast ? <DevelopLayout form={controls} bar={<ModelDesignDecisionSummary game={game} baseModelId={baseModelId} packetIds={packetIds} value={value} />}
    summaryLabel="Custom model forecast" summary={<ModelDesignForecast game={game} baseModelId={baseModelId} packetIds={packetIds} value={value} />} /> : controls;
}

export function ModelDesignDecisionSummary({ game, baseModelId, packetIds, value }: Pick<ModelDesignerProps, 'game' | 'baseModelId' | 'packetIds' | 'value'>) {
  const forecast = useMemo(() => getDesignCandidateForecast(game, { spec: value, baseModelId, packetIds }), [game, baseModelId, packetIds, value]);
  const focused = DOMAINS.filter(domain => value.dataMix[domain.id] > 0).sort((a, b) => value.dataMix[b.id] - value.dataMix[a.id]).slice(0, 2);
  const goal = useModelWorkspace()?.developmentGoal;
  const goalModel = forecast.hasPrepared && forecast.preview ? getAISystemForecastModel(value, forecast.design, { capabilityBps: forecast.preview.capabilityRange.minimum, advancedCapabilities: forecast.preview.advancedCapabilityRange?.minimum, reliabilityBps: forecast.preview.reliabilityRange.minimum }) : undefined;
  const checks = goal && goalModel ? developmentGoalChecks(game, goal, goalModel).checks : [];
  const allocated = game.slices.compute.fleets[game.playerCompanyId]?.allocation.development ?? 0;
  // A recurrent run cannot use more than its weekly cap, whatever the fleet.
  const cap = forecast.design.studio.architecture.weeklyTrainingCapCUw, weeks = allocated > 0 ? Math.max(1, Math.ceil(forecast.design.workCUw / (cap === null ? allocated : Math.min(allocated, cap)))) : null;
  return <span className="model-design-decision-reading">
    {goal && <span className="model-design-goal-reading">{developmentGoalName(goal)}{checks.length > 0 ? ` · ${checks.filter(check => check.passed).length}/${checks.length} challenge workloads forecast to pass` : ''}</span>}
    <strong>{forecast.hasPrepared && forecast.preview ? focused.map(domain => `${domain.label} ${score(forecastSkill(forecast.preview!, domain.id))}`).join(' · ') : 'Choose prepared data for the skill forecast'}</strong>
    <span>{value.curriculum.stages.length > 1 ? `${value.curriculum.stages.length} stages · ` : ''}{value.character.charter && `${charterName(value.character.charter)} charter · `}{canonicalEqual(value.run, { ...DEFAULT_STUDIO_RUN, checkpoints: value.run.checkpoints }) ? '' : `${runSummary(value).split(' · ').filter((_, index) => [value.run.profile !== 'balanced', value.run.workspace !== 'standard', false, value.run.priority !== 'normal', true][index]).join(' · ')} · `}{formatMoney(forecast.design.feeCents)} setup · {formatUnits(forecast.design.workCUw)} CUw · {formatUnits(forecast.design.requiredMemory)} MU training memory · {weeks === null ? 'assign development compute' : `${weeks} nominal GPU ${weeks === 1 ? 'week' : 'weeks'}`}</span>
    {forecast.reason && <small title={humanizeDesignRequirement(forecast.reason.message)}>{humanizeDesignRequirement(forecast.reason.message)}</small>}
  </span>;
}

/* Kept beside the forecast so it uses the same React instance as the component. */
/** The last five changes to a draft, recorded as the forecast sees them (an undo is a change too). */
function useDesignEdits(value: ModelDesignSpec): readonly DesignEdit[] {
  const [history, setHistory] = useState<{ last: ModelDesignSpec; edits: DesignEdit[] }>(() => ({ last: value, edits: [] }));
  if (history.last !== value && !canonicalEqual(history.last, value)) {
    const next = { last: value, edits: [...history.edits, { before: history.last, after: value }].slice(-5) };
    setHistory(next); return next.edits;
  }
  return history.edits;
}

type ForecastProps = Pick<ModelDesignerProps, 'game' | 'baseModelId' | 'packetIds' | 'value'> & { showAdmissionReason?: boolean; readiness?: TrainingReadiness | null;
  /** Shown at the top of the Cost and time tab, for example the training memory check. */
  costLead?: ReactNode };

/** The custom design's forecast on one page: skills with what limits them and the
 * rival to beat, one reading each for cost and time and for behaviour, and every
 * explanation as an expandable row underneath. The forecast follows the form a
 * moment behind while the player is still changing it, so typing never waits. */
export function ModelDesignForecast(props: ForecastProps) {
  const value = useDeferredValue(props.value), packetIds = useDeferredValue(props.packetIds);
  return <ModelDesignForecastBody {...props} value={value} packetIds={packetIds} />;
}

function ModelDesignForecastBody({ game, baseModelId, packetIds, value, showAdmissionReason = true, readiness, costLead }: ForecastProps) {
  const edits = useDesignEdits(value);
  const selection = useStudioTrainingSelection();
  const lawTarget = selection && 'governanceTarget' in selection ? selection.governanceTarget : undefined;
  const goal = useModelWorkspace()?.developmentGoal;
  const design = useMemo(() => getModelDesignForecast(game, game.playerCompanyId, baseModelId, packetIds, value), [game, baseModelId, packetIds, value]);
  const base = game.slices.models.versions[baseModelId];
  const foundation = value.mode === 'foundation';
  const options = useMemo(() => ({ baseModelId, packetId: packetIds[0], packetIds, modelDesign: value, recipeId: `custom-model-${value.mode}` }), [baseModelId, packetIds, value]);
  const preview = useMemo(() => base && packetIds.length ? getTrainingPreview(game, game.playerCompanyId, options) : null, [game, base, packetIds.length, options]);
  const allocation = game.slices.compute.fleets[game.playerCompanyId]?.allocation.development ?? 0;
  const nominalWeeks = allocation > 0 ? Math.max(1, Math.ceil(design.workCUw / allocation)) : null;
  const reason = design.reason ?? preview?.reason;
  const varianceBps = preview?.varianceBps ?? (runProfile(value.run.profile).varianceBps + LEARNING_SCHEDULES[value.curriculum.schedule].extraVarianceBps);
  const anyPrepared = selectedPackets(game, packetIds).length > 0;
  const visiblePreview = !!preview && anyPrepared;
  const customization = value.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
  const requiredResearch = lockedDesignResearch(game, value);
  const prototypes = design.studio.experimental.filter(item => !item.proven);
  const skillRows = DOMAINS.map(domain => {
    const start = startingScore(base, domain.id), skill = domain.id;
    const minBps = isCore(skill) ? preview?.capabilityRange.minimum[skill] : preview?.advancedCapabilityRange?.minimum[skill];
    const maxBps = isCore(skill) ? preview?.capabilityRange.maximum[skill] : preview?.advancedCapabilityRange?.maximum[skill];
    return { id: skill, label: domain.label, currentBps: start, minBps: minBps ?? start, maxBps: maxBps ?? start };
  });
  const behaviorRange = preview?.prototypeBehaviorRange, servingRange = preview?.prototypeServingRange;
  const servingMultiple = servingRange ? forecastSpan(servingRange.minimum, servingRange.maximum, workMultiple) : workMultiple(design.servingWorkBps);
  const responseTimeRange = preview?.prototypeResponseTimeRange, trainingMemoryRange = preview?.prototypeMemoryRange;
  const overTraining = design.studio.overTraining;
  const jumpOdds = overTraining ? `${overTraining.jumpChanceBps / 100}%: up to +${overTraining.jumpBps / 100} points on ${DESIGN_SKILL_NAMES[overTraining.skill].toLowerCase()}. ${100 - overTraining.jumpChanceBps / 100}%: no jump.` : null;
  const behaviorRows = [
    { label: 'Reliability', current: base?.reliabilityBps, minimum: preview?.reliabilityRange.minimum, maximum: preview?.reliabilityRange.maximum, lower: false },
    { label: 'Confident errors', current: base?.behavior?.confidentErrorBps ?? BASE_BEHAVIOR.confidentErrorBps,
      minimum: behaviorRange?.minimum.confidentErrorBps ?? preview?.behavior?.confidentErrorBps, maximum: behaviorRange?.maximum.confidentErrorBps ?? preview?.behavior?.confidentErrorBps, lower: true },
    { label: 'Unnecessary refusals', current: base?.behavior?.falseRefusalBps ?? BASE_BEHAVIOR.falseRefusalBps,
      minimum: behaviorRange?.minimum.falseRefusalBps ?? preview?.behavior?.falseRefusalBps, maximum: behaviorRange?.maximum.falseRefusalBps ?? preview?.behavior?.falseRefusalBps, lower: true },
    // Unsafe answers are shown when the run trains or keeps a policy (a red-team stage, or a policy-trained starting model).
    ...(preview?.unsafeComplianceBps !== undefined || base?.policy ? [{ label: 'Unsafe answers', current: value.mode === 'adaptation' ? base?.policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS : POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS,
      minimum: preview?.unsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, maximum: preview?.unsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, lower: true }] : []),
  ];
  const operatingEvidenceReason = useMemo(() => base && packetIds.length && value.system ? customSystemEvidenceRejection(value,
    buildTrainingPlan(game, game.playerCompanyId, options, CONTENT, true, 'forecast').plan) : undefined, [game, base, packetIds.length, options, value]);
  const earnedOperating = visiblePreview && !operatingEvidenceReason ? {
    minimum: getAISystemMetrics(getAISystemForecastModel(value, design, { capabilityBps: preview.capabilityRange.minimum, advancedCapabilities: preview.advancedCapabilityRange?.minimum, reliabilityBps: preview.reliabilityRange.minimum })),
    maximum: getAISystemMetrics(getAISystemForecastModel(value, design, { capabilityBps: preview.capabilityRange.maximum, advancedCapabilities: preview.advancedCapabilityRange?.maximum, reliabilityBps: preview.reliabilityRange.maximum })),
  } : null;
  const operating = earnedOperating?.minimum ?? design.systemMetrics ?? getAISystemMetrics(getAISystemForecastModel(value, design));
  const operatingBenefit = value.system?.kind === 'stateful' ? { label: 'Case retention · 128 facts', key: 'retentionBps' as const }
    : value.system?.kind === 'adaptive' ? { label: 'Verified-workload completion', key: 'verifiedCompletionBps' as const } : null;
  const operatingRange = operatingBenefit && earnedOperating ? earnedOperating.minimum[operatingBenefit.key] === earnedOperating.maximum[operatingBenefit.key]
    ? score(earnedOperating.minimum[operatingBenefit.key]) + '%'
    : score(earnedOperating.minimum[operatingBenefit.key]) + '–' + score(earnedOperating.maximum[operatingBenefit.key]) + '%' : null;
  // The limit of each skill and the rival to beat are part of the table itself.
  const limits = useMemo(() => visiblePreview ? getSkillLimits(game, game.playerCompanyId, options) : null, [game, options, visiblePreview]);
  const rivals = useMemo(() => getRivalBenchmarks(game), [game]);
  const startScores = Object.fromEntries(DOMAINS.map(domain => [domain.id, startingScore(base, domain.id)])) as Record<DesignDomain, number>;
  const expectedScores = preview ? Object.fromEntries(skillRows.map(row => [row.id, row.minBps])) as Partial<Record<DesignDomain, number>> : {};
  const learning = visiblePreview ? getTrainingValue(startScores, expectedScores, design.feeCents, design.workCUw) : null;
  // The run's work part by part: the budget, the risk profile's extra work, the workspace's change and checkpoint overhead.
  const profiledWork = mulDiv(value.computeBudgetCUw, design.studio.run.profileWorkBps, 10000, 'ceil');
  const workspaceWork = studioRunWork(value.computeBudgetCUw, design.studio.run);
  const transferWork = design.studio.transfer ? mulDiv(workspaceWork, design.studio.transfer.workBps, 10000, 'ceil') : workspaceWork;
  const workParts = { budget: value.computeBudgetCUw, profile: profiledWork - value.computeBudgetCUw, workspace: workspaceWork - profiledWork,
    transfer: transferWork - workspaceWork, overTraining: design.workCUw - transferWork, checkpoints: preview?.checkpointOverheadWork ?? 0 };
  const activeMillions = value.system?.kind === 'experts' ? operating.activeParameterMillions : Math.round(value.parameterMillions * (10000 - value.sparsityBps) / 10000);
  const totalWork = design.workCUw + (preview?.checkpointOverheadWork ?? 0);
  const time = getTrainingTime(game, game.playerCompanyId, totalWork, design.studio.architecture.weeklyTrainingCapCUw);
  const behaviorText = (row: typeof behaviorRows[number]) => visiblePreview && row.minimum !== undefined && row.maximum !== undefined
    ? forecastSpan(row.minimum, row.maximum, score) + (row.label === 'Reliability' ? '' : '%') + (row.current !== undefined ? ` (${signedScore(row.minimum - row.current)})` : '')
    : row.current !== undefined ? score(row.current) + (row.label === 'Reliability' ? '' : '%') + ' now' : '—';
  const projectedModel = visiblePreview ? getAISystemForecastModel(value, design, { capabilityBps: preview.capabilityRange.minimum, advancedCapabilities: preview.advancedCapabilityRange?.minimum, reliabilityBps: preview.reliabilityRange.minimum }) : undefined;

  return <section className="model-design-forecast develop-forecast" aria-label="Live forecast">
    {lawTarget && <div className="model-design-help" aria-label="Pinned law targets">
      <strong>{lawTarget.jurisdiction} · Tier {lawTarget.tier}</strong>
      <p>Targets are {score(lawTarget.alignmentBps)}% effective alignment and {score(lawTarget.robustnessBps)}% effective robustness.</p>
      {visiblePreview && preview.characterForecast && <p>Forecast alignment {score(preview.characterForecast.profile.alignment)}% and robustness {score(preview.characterForecast.profile.robustness)}%. Certification reads the paid Character audit and runtime condition.</p>}
    </div>}
    {requiredResearch.length > 0 && <div className="model-design-research-needed"><LockKeyhole size={14} aria-hidden="true" /><div><strong>Research needed for this design</strong><DesignResearchRequirements game={game} ids={requiredResearch} /></div></div>}
    {showAdmissionReason && reason && <p className="model-design-warning" role="status"><strong>Before this run can start</strong>{humanizeDesignRequirement(reason.message)}</p>}
    {prototypes.length > 0 && <p className="model-design-help"><span className="studio-tag">Prototype</span> {behaviorRange ? 'The ranges include uncertainty about the experimental design.' : 'This design still needs an accepted trial.'} Prove it before customers use it.</p>}
    {jumpOdds && <p className="model-design-help"><strong>Over-training gamble.</strong> {jumpOdds}</p>}

    <SummaryTabs label="Forecast">
    <SummaryGroup title="Skills" line={learning ? <><strong>{learning.gainedBps ? `+${score(learning.gainedBps)} points` : 'No skill gains'}</strong> {learning.skillsGained ? `across ${learning.skillsGained} ${learning.skillsGained === 1 ? 'skill' : 'skills'}` : ''}{learning.lostBps ? ` · −${score(learning.lostBps)} across ${learning.skillsLost} that fall` : ' · no skill falls'}</>
      : 'Choose prepared data to calculate expected skills.'}>
      {foundation && value.architecture.transferFromModelId && <p className="model-design-forecast-caption">Transfer source <strong>{game.slices.models.versions[value.architecture.transferFromModelId]?.name ?? 'Unavailable model'}</strong></p>}
      <ForecastSkills rows={skillRows} pending={!visiblePreview} baselineLabel={foundation ? 'Comparison' : 'Start'} limits={limits} rivals={rivals} />
      <p className="model-design-comparison-context">{foundation ? <>Scores compared with <strong>{base?.name ?? 'the saved reference'}</strong>. The foundation starts a separate lineage.</> : 'Change is against the saved starting model, not the last edit.'}</p>
      {operatingBenefit && <p className="model-design-operating-payoff"><span>{operatingBenefit.label}</span><strong data-operating-benefit={operatingBenefit.key} title={operatingEvidenceReason?.message}>{operatingRange ?? (visiblePreview ? 'Check Data mix' : 'Needs prepared data')}</strong></p>}
      {goal && <DevelopmentGoalSummary game={game} projected model={projectedModel} compact />}
      {visiblePreview && <WhatChanged game={game} baseModelId={baseModelId} packetIds={packetIds} edits={edits} domains={DOMAINS.map(domain => domain.id)} />}
      {visiblePreview ? <>
        <Disclosure title="What limits each skill" hint="Examples, data quality and the model ceiling">{() => limits && <SkillLimitsView rows={limits} custom />}</Disclosure>
        <Disclosure title="What each dataset adds" hint="Each dataset against the others">{() => <DatasetContributionsView rows={getDatasetContributions(game, game.playerCompanyId, options)} domains={getTrainingCurve(game, game.playerCompanyId, options, CONTENT, 1).domains} />}</Disclosure>
        <Disclosure title="What each design choice changes" hint="Each choice against its default">{() => <DesignChoicesView rows={getDesignChoiceContributions(game, game.playerCompanyId, baseModelId, packetIds, value)} spec={value} domains={DOMAINS.map(domain => domain.id)} />}</Disclosure>
        <Disclosure title="Progress by checkpoint" hint="Scores a checkpoint would save along the run">{() => <CheckpointProgressView curve={getTrainingCurve(game, game.playerCompanyId, options)} />}</Disclosure>
        <Disclosure title="Skills after each training stage">{() => { const stages = getStageForecast(game, game.playerCompanyId, options); return stages && <StudioStageStrip forecast={stages} mode={value.mode} prototype={prototypes.length > 0} estimated={!!behaviorRange} />; }}</Disclosure>
        <Disclosure title="Against rival models" hint="The best released rival in each skill">{() => <RivalComparisonView benchmarks={rivals} expected={expectedScores} reliabilityBps={preview.reliabilityRange.minimum} />}</Disclosure>
      </> : <p className="model-design-help">Choose prepared data to see what limits each skill, what each dataset and design choice adds, and progress by checkpoint.</p>}
    </SummaryGroup>

    <SummaryGroup title="Cost and time" line={<><strong>{formatMoney(design.feeCents)}</strong> setup · {formatUnits(totalWork)} CUw · {trainingMemoryRange ? forecastSpan(trainingMemoryRange.minimum, trainingMemoryRange.maximum, formatUnits) : formatUnits(design.requiredMemory)} MU training memory · {time.weeksNow === null ? 'assign development compute' : `about ${weeksText(time.weeksNow)}`}</>}>
      {costLead}
      <p className="model-design-operating-costs" aria-label="Serving costs after training"><span><strong>{operatingWork(operating.servingCUwPer1000)}</strong> CUw / 1,000 <abbr title="Standard request: 500 input tokens and 100 output tokens">standard requests</abbr></span><span><strong>{formatUnits(value.system ? operating.sessionMemoryMU : operating.residentMU)}</strong> MU {value.system ? '/ account' : 'model memory'}</span>
        <span><strong>{billions(activeMillions)}B</strong> active of {billions(value.parameterMillions)}B</span>{(operating.latencyBps !== 10000 || responseTimeRange) && <span><strong>{responseTimeRange ? forecastSpan(responseTimeRange.minimum, responseTimeRange.maximum, workMultiple) : workMultiple(operating.latencyBps)}×</strong> response time</span>}</p>
      <Disclosure title="Resources" hint="Fees, compute, memory and staff work">{() => <>
        <dl className="model-design-costs">
          <div><dt>Setup fee</dt><dd>{formatMoney(design.feeCents)}</dd></div>
          <div><dt>Training compute</dt><dd>{formatUnits(design.workCUw)} <span>CUw</span></dd></div>
          <div><dt>Training memory</dt><dd>{trainingMemoryRange ? forecastSpan(trainingMemoryRange.minimum, trainingMemoryRange.maximum, formatUnits) : formatUnits(design.requiredMemory)} <span>MU</span></dd></div>
          <div><dt>Deployed model memory</dt><dd>{formatUnits(design.residentMU)} <span>MU</span></dd></div>
          {design.studio.retrievalNative && <div><dt>Reference store upkeep</dt><dd>{formatWorkPoints(RETRIEVAL_NATIVE.upkeepStaff)} <span>Data points / week</span></dd></div>}
          <div><dt>Architecture design</dt><dd>{formatWorkPoints(design.preparationStaff)} <span>Research points</span></dd></div>
          <div><dt>Serving vs family reference</dt><dd>{servingMultiple}<span>× compute</span></dd></div>
          <div><dt>Evidence target / skill</dt><dd>{formatUnits(design.requiredEvidence)} <span>matching units</span></dd></div>
          <div><dt>Distinct prepared data</dt><dd>{visiblePreview ? preview.corpus.distinctUnits.toLocaleString() : '—'} <span>units</span></dd></div>
          <div><dt>Nominal GPU training</dt><dd>{nominalWeeks === null ? 'No compute assigned' : weeksText(nominalWeeks)}</dd></div>
          <div><dt>Run choices</dt><dd className="studio-run-dd">{runSummary(value)}</dd></div>
          {value.curriculum.schedule !== 'even' && <div><dt>Learning schedule</dt><dd>{LEARNING_SCHEDULES[value.curriculum.schedule].name}</dd></div>}
          {preview?.teacher && <>
            <div><dt>Teacher generation</dt><dd>{formatUnits(preview.teacher.requiredWork)} <span>serving CUw</span></dd></div>
            <div><dt>Teacher memory</dt><dd>{formatUnits(preview.teacher.residentMU)} <span>MU</span></dd></div>
          </>}
        </dl>
        {!readiness && <p className="model-design-help">The full training MU must fit in one compatible GPU pool. CUw measures work spread over weeks. Check Hardware groups in Compute for pool sizes.</p>}
        <p className="model-design-help">Evidence demand affects how much potential each skill earns. Sources count once. GPU time uses the current development allocation; staff, hardware and other jobs also affect completion.</p>
        <ComputeBenefitHint game={game} baseModelId={baseModelId} packetIds={packetIds} value={value} />
        <div className="model-design-research-summary"><span>Architecture research <strong>Level {design.researchLevel}</strong></span><span>Design frontier rating <strong>{design.frontierRating.toLocaleString('en-US', { maximumFractionDigits: 1 })}</strong></span></div>
      </>}</Disclosure>
      <Disclosure title="Value and time" hint="Cost per point gained and weeks to finish">{() => visiblePreview
        ? <TrainingValueView start={startScores} expected={expectedScores} feeCents={design.feeCents} workCUw={totalWork} time={time} workParts={workParts} />
        : <p className="model-design-forecast-caption">Choose prepared data to compare cost with expected gains.</p>}</Disclosure>
      <Disclosure title="Run checks" hint="What could hold the run back">{() => <RunChecksView checks={getTrainingRunChecks(game, game.playerCompanyId, { reason: reason ? { message: humanizeDesignRequirement(reason.message) } : undefined,
        requiredMemory: design.requiredMemory, feeCents: design.feeCents, preparationStaff: design.preparationStaff, fixedResult: varianceBps === 0,
        varianceBps, design: value, workCUw: totalWork, teacher: preview?.teacher, readiness: readiness ?? undefined,
        resultNote: [behaviorRange && 'Prototype effects are uncertain until a paid trial reveals the outcome.', jumpOdds].filter(Boolean).join(' ') || undefined })} />}</Disclosure>
      <Disclosure title="Stages and assumptions" hint="Design, train, evaluate">{() => <section className="model-design-plan" aria-label="Training plan and tradeoffs">
        <ol className="model-design-timeline">
          <li><strong>Design</strong><span>{design.preparationStaff ? `${formatWorkPoints(design.preparationStaff)} Research points before GPU training.` : 'No architecture design work for this adaptation.'}</span></li>
          <li><strong>Train</strong><span>{nominalWeeks === null ? 'Assign development compute to begin GPU work.' : `${weeksText(nominalWeeks)} nominal at ${formatUnits(allocation)} assigned development CU. Actual progress also depends on hardware, staff and other projects.`}</span></li>
          {preview?.teacher && <li><strong>Generate teaching examples</strong><span>Before the final stage, the teacher needs {formatUnits(preview.teacher.requiredWork)} serving CUw and {formatUnits(preview.teacher.residentMU)} MU.</span></li>}
          <li><strong>Evaluate</strong><span>Pay for capability and advanced skill tests on the completed version before judging its results.</span></li>
        </ol>
        {design.notes.length > 0 && <ul className="model-design-notes">{design.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
      </section>}</Disclosure>
    </SummaryGroup>

    <SummaryGroup title="Behaviour" line={<>{behaviorRows.map(row => <span key={row.label} className="develop-behaviour-item">{row.label} <strong>{behaviorText(row)}</strong></span>)}</>}>
      <p className="model-design-forecast-profile">{aiSystemName(value.system)} · {customizationOptionName('objective', customization.objective)} · Caution {cautionText(value.character.cautionBps)}</p>
      <Disclosure title="Reliability and responses" hint="Start and expected, lower is better for errors">{() => <section className="model-design-behavior">
        <table className="model-design-skill-table"><caption className="visually-hidden">Reliability and response tendencies after training, on a 0–100 scale</caption>
          <thead><tr><th scope="col">Measure</th><th scope="col">{foundation ? 'Comparison' : 'Start'}</th><th scope="col">Expected</th></tr></thead>
          <tbody>{behaviorRows.map(row => <tr key={row.label}><th scope="row">{row.label}{row.lower && <small> · lower is better</small>}</th>
            <td>{row.current !== undefined ? score(row.current) + '%' : '—'}</td>
            <td><strong>{visiblePreview && row.minimum !== undefined && row.maximum !== undefined ? forecastSpan(row.minimum, row.maximum, score) + '%' : '—'}</strong></td></tr>)}</tbody>
        </table>
        <p className="model-design-help">Projected tendencies after the paid run. Response training needs suitable behavior examples; a paid behavior test measures unfamiliar cases.</p>
      </section>}</Disclosure>
      {design.systemMetrics && <Disclosure title="Operating performance" hint={aiSystemName(value.system)}>{() => <AISystemMetricsView metrics={projectedModel ? getAISystemMetrics(projectedModel) : design.systemMetrics!} label={visiblePreview ? 'Expected operating performance' : 'Operating potential · data needed'} />}</Disclosure>}
      <Disclosure title="Character forecast" hint="Alignment, robustness and the other traits">{() => visiblePreview && preview.characterForecast ? <CharacterScores heading="Character forecast" forecast={preview.characterForecast.profile} rangeBps={preview.characterForecast.rangeBps}
        prototype={prototypes.length > 0} prototypeRange={preview.prototypeCharacterRange} />
        : <p className="model-design-help">{value.character.version < 2 ? 'Choose a charter or a current build to preview character for this older draft.' : 'Choose prepared data to see the character forecast.'}</p>}</Disclosure>
    </SummaryGroup>
    </SummaryTabs>
  </section>;
}

/** Whether a larger paid run would still help; it runs two forecasts, so it is worked out on demand. */
function ComputeBenefitHint({ game, baseModelId, packetIds, value }: Pick<ModelDesignerProps, 'game' | 'baseModelId' | 'packetIds' | 'value'>) {
  const hint = useMemo(() => getComputeBenefitHint(game, { spec: value, baseModelId, packetIds }), [game, value, baseModelId, packetIds]);
  return hint ? <p className="model-design-compute-hint" role="status"><strong>Compute benefit check</strong>{hint}</p> : null;
}

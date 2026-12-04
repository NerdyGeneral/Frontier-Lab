'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { Brain, Cpu, Database, FlaskConical, Layers, LockKeyhole } from 'lucide-react';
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
import { copyModelDesignCandidate, DESIGN_SKILL_NAMES, forecastSkill, getComputeBenefitHint, getDesignCandidateForecast, humanizeDesignRequirement, rememberModelDesign, type ModelDesignCandidate } from './model-design-insights';
import { SkillBars, SkillViewSwitch } from './model-development-charts';
import { ModelDesignComparison } from './model-design-comparison';
import { TrainingBudgetExplorer } from './training-budget-explorer';
import { StudioDecisionLayout } from './studio-decision-layout';
import { useModelWorkspace } from './model-workspace-context';
import { developmentGoalChecks, developmentGoalName } from './development-goals';
import { DevelopmentGoalSummary } from './development-workspace';
import { AISystemDesigner, AISystemMetricsView, aiSystemName } from './ai-system-designer';
import { getDatasetContributions, getDesignChoiceContributions, getRivalBenchmarks, getSkillLimits, getStageForecast, getTrainingCurve, getTrainingRunChecks, getTrainingTime, getTrainingValue } from '../modules/training-insights';
import { DatasetContributionsView, DesignChoicesView, RivalComparisonView, RunChecksView, SkillLimitsView, TrainingCurveView, TrainingValueView } from './training-insight-views';
import type { TrainingReadiness } from '../modules/training-readiness';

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
type DesignSection = 'learning' | 'architecture' | 'system' | 'mix' | 'budget' | 'compare';
const DESIGN_SECTIONS: readonly { id: DesignSection; label: string }[] = [
  { id: 'learning', label: 'Learning' }, { id: 'architecture', label: 'Architecture' },
  { id: 'system', label: 'AI system' }, { id: 'mix', label: 'Data mix' }, { id: 'budget', label: 'Budget' },
];
type ForecastSection = 'skills' | 'costs' | 'behavior';
type SkillView = 'skills' | 'goal' | 'limits' | 'data' | 'choices' | 'progress' | 'rivals';
type CostView = 'resources' | 'value' | 'checks' | 'plan';
const FORECAST_SECTIONS: readonly { id: ForecastSection; label: string }[] = [
  { id: 'skills', label: 'Skills' }, { id: 'costs', label: 'Costs & time' }, { id: 'behavior', label: 'Behavior & system' },
];

/** A single visible workspace with automatic keyboard activation. Panels stay
 * mounted so switching sections never drops a draft, comparison, or undo step. */
function DesignTabs<T extends string>({ id, label, tabs, value, onChange }: {
  id: string; label: string; tabs: readonly { id: T; label: string }[]; value: T; onChange: (value: T) => void;
}) {
  const buttons = useRef(new Map<T, HTMLButtonElement>());
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length
      : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
    if (next === null) return;
    event.preventDefault(); onChange(tabs[next].id); buttons.current.get(tabs[next].id)?.focus();
  };
  return <div className="model-design-tabs" role="tablist" aria-label={label}>
    {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab" id={`${id}-tab-${tab.id}`}
      ref={button => { if (button) buttons.current.set(tab.id, button); else buttons.current.delete(tab.id); }}
      aria-selected={value === tab.id} aria-controls={`${id}-panel-${tab.id}`} tabIndex={value === tab.id ? 0 : -1}
      onKeyDown={event => onKeyDown(event, index)} onClick={() => onChange(tab.id)}>{tab.label}</button>)}
  </div>;
}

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
/** The designer's simple or advanced view, remembered in this browser only (not in the game).
 * The designer is loaded on demand in the browser, so the saved view is read when it first renders. */
const DESIGNER_VIEW_KEY = 'frontier-lab:designer-view';
function readDesignerView(): 'simple' | 'advanced' {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(DESIGNER_VIEW_KEY) === 'advanced' ? 'advanced' : 'simple'; } catch { return 'simple'; }
}
function useDesignerView(): ['simple' | 'advanced', (view: 'simple' | 'advanced') => void] {
  const [view, setView] = useState<'simple' | 'advanced'>(readDesignerView);
  return [view, next => { setView(next); try { window.localStorage.setItem(DESIGNER_VIEW_KEY, next); } catch { /* storage unavailable: kept for this page only */ } }];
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
          aria-label={option.name + (locked ? ' · Requires ' + researchName(option.requiredResearch!) : '')}>
          <span>{option.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span>
          {locked && <small>Research needed</small>}
        </button>;
      })}
    </div>
    <p id={`${id}-help`} className="model-design-help">{selected?.description}</p>
    {needsResearch && <div className="model-customization-unlock"><span>Research needed</span><DesignResearchRequirements game={game} ids={[required]} /></div>}
  </div>;
}

export interface ModelDesignerProps {
  game: GameState;
  baseModelId: string;
  packetIds: string[];
  value: ModelDesignSpec;
  onChange: (spec: ModelDesignSpec) => void;
  canAct: boolean;
  showForecast?: boolean;
  /** The containing training flow may already provide this operation choice. */
  showModeChoice?: boolean;
  /** The containing workbench already identifies this draft and its operation. */
  compactHeader?: boolean;
}

/** Inputs are a draft owned by the training task. Nothing here changes campaign state. */
export function ModelDesigner({ game, baseModelId, packetIds, value, onChange, canAct, showForecast = true, showModeChoice = true, compactHeader = false }: ModelDesignerProps) {
  const id = useId();
  const base = game.slices.models.versions[baseModelId];
  const family = MODEL_DESIGN_FAMILIES[value.family];
  const sizeMaximum = familyMaxMillions(game, game.playerCompanyId, value.family);
  const foundations = value.mode === 'foundation';
  const dataTotal = mixTotal(value);
  const visibleShares = displayedShares(value);
  const prepared = selectedPackets(game, packetIds);
  const [activeSection, setActiveSection] = useState<DesignSection>(value.mode === 'foundation' ? 'architecture' : 'learning');
  const [detailViews, setDetailViews] = useState<Record<string, string>>({});
  const detailViewControl = useRef<HTMLSelectElement>(null);
  const [undo, setUndo] = useState<ModelDesignSpec[]>([]);
  const [comparison, setComparison] = useState<ModelDesignCandidate | null>(null);
  const [designerView, setDesignerView] = useDesignerView(), advanced = designerView === 'advanced';
  const expectedValue = useRef(canonicalStateHash(value)), editGroup = useRef<string | null>(null);
  const applyChange = (next: ModelDesignSpec, group?: string) => {
    if (canonicalEqual(next, value)) return;
    if (!group || editGroup.current !== group) setUndo(history => rememberModelDesign(history, value));
    editGroup.current = group ?? null; expectedValue.current = canonicalStateHash(next); onChange(next);
  };
  const changed = (patch: Partial<ModelDesignSpec>, group?: string) => applyChange({ ...value, ...patch }, group);
  const candidate = useMemo(() => ({ spec: value, baseModelId, packetIds }), [value, baseModelId, packetIds]);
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
  useEffect(() => { setActiveSection(value.mode === 'foundation' ? 'architecture' : 'learning'); }, [value.mode]);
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

  const detailOptions = activeSection === 'learning' ? [{ id: 'templates', label: 'Starting templates' }, { id: 'stages', label: 'Training stages' }, { id: 'responses', label: 'Learning & response style' }]
    : activeSection === 'architecture' && foundations ? [{ id: 'backbone', label: 'Backbone' }, { id: 'shape', label: 'Size & shape' }, ...(advanced ? [{ id: 'network', label: 'Layers & attention heads' }] : []), { id: 'attention', label: 'Attention design' }, { id: 'contextWindow', label: 'Context window' }, { id: 'precision', label: 'Weight precision' }]
      : activeSection === 'mix' ? [{ id: 'core', label: 'Core skills' }, { id: 'advanced', label: 'Advanced skills' }]
        : activeSection === 'budget' ? [{ id: 'budget', label: 'Training budget' }, { id: 'run', label: 'Run choices' }] : [];
  const chosenDetail = detailViews[activeSection], detailView = detailOptions.some(option => option.id === chosenDetail) ? chosenDetail : detailOptions[0]?.id;
  const draftResearch = lockedDesignResearch(game, value);
  const controls = <section className="model-designer" aria-labelledby={`${id}-title`}>
    <header className={'model-designer-heading' + (compactHeader ? ' model-designer-compact-heading' : '')}>
      <h3 id={`${id}-title`} className={compactHeader ? 'visually-hidden' : undefined}>{foundations ? 'New foundation design' : 'Next version settings'}</h3>
      {compactHeader && <label className="model-design-name" htmlFor={`${id}-name`} hidden={activeSection === 'compare'}>New version name
        <input id={`${id}-name`} value={value.name} disabled={!canAct} onChange={event => changed({ name: event.target.value }, 'name')} onBlur={() => { editGroup.current = null; }} maxLength={48} autoComplete="off" placeholder="Name your model" />
      </label>}
    <div className="model-design-draft-tools"><button type="button" aria-label={compactHeader ? 'Undo last change' : undefined} disabled={!canAct || !undo.length} onClick={undoChange}>{compactHeader ? 'Undo' : 'Undo last change'}</button>
      <button type="button" onClick={() => setComparison(copyModelDesignCandidate(candidate))}>{comparison ? 'Replace comparison' : compactHeader ? 'Keep comparison' : 'Keep for comparison'}</button>
      {comparison && <span>Comparison kept: {comparison.spec.name}</span>}
    </div>
    </header>

    {(showModeChoice || !compactHeader) && <fieldset className="model-design-fieldset" hidden={activeSection === 'compare'} disabled={!canAct} onBlur={() => { editGroup.current = null; }}>
      <legend className="visually-hidden">Model design controls</legend>
      {showModeChoice && <div className="model-design-mode" role="group" aria-label="Custom training approach">
        <button type="button" aria-pressed={!foundations} onClick={() => setMode('adaptation')}><Brain size={18} aria-hidden="true" /><span>Improve this model<small>Keep its size and architecture</small></span></button>
        <button type="button" aria-pressed={foundations} onClick={() => setMode('foundation')}><Layers size={18} aria-hidden="true" /><span>Build a new foundation<small>Choose a new size and architecture</small></span></button>
      </div>}
      {!compactHeader && <label className="model-design-name" htmlFor={`${id}-name`}>New version name
        <input id={`${id}-name`} value={value.name} onChange={event => changed({ name: event.target.value }, 'name')} maxLength={48} autoComplete="off" placeholder="Name your model" />
      </label>}
    </fieldset>}
    <DesignTabs id={id} label="Model design sections" tabs={comparison ? [...DESIGN_SECTIONS, { id: 'compare', label: 'Compare' }] : DESIGN_SECTIONS} value={activeSection} onChange={setActiveSection} />
    {detailOptions.length > 0 && <div className="studio-view-row"><label className="model-design-detail-choice" htmlFor={id + '-detail-view'}>{activeSection === 'mix' ? 'Training priorities' : activeSection === 'architecture' ? 'Architecture view' : activeSection === 'budget' ? 'Run view' : 'Learning view'}<select ref={detailViewControl} id={id + '-detail-view'} value={detailView} onChange={event => setDetailViews(previous => ({ ...previous, [activeSection]: event.target.value }))}>{detailOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
      {activeSection !== 'mix' && <div className="studio-view-switch" role="group" aria-label="Designer view">
        <button type="button" aria-pressed={!advanced} onClick={() => setDesignerView('simple')}>Simple</button>
        <button type="button" aria-pressed={advanced} onClick={() => setDesignerView('advanced')}>Advanced</button></div>}</div>}
    {comparison && <div className="model-design-tabpanel" id={`${id}-panel-compare`} role="tabpanel" aria-labelledby={`${id}-tab-compare`} hidden={activeSection !== 'compare'}><ModelDesignComparison game={game} saved={comparison} current={candidate} canAct={canAct} onClear={() => { setComparison(null); if (activeSection === 'compare') setActiveSection(foundations ? 'architecture' : 'learning'); }} onRestore={() => applyChange(structuredClone(comparison.spec))} /></div>}
    <fieldset className="model-design-fieldset model-design-settings" disabled={!canAct} onBlur={() => { editGroup.current = null; }}>
      <legend className="visually-hidden">Detailed model settings</legend>
      <section className="model-design-section model-design-tabpanel" id={`${id}-panel-learning`} role="tabpanel" aria-labelledby={`${id}-tab-learning`} tabIndex={0} hidden={activeSection !== 'learning'}>
        <div className="model-design-subpage" hidden={detailView !== 'templates' || activeSection !== 'learning'}>
        <h5 className="studio-template-heading">Complete builds</h5>
        <p id={`${id}-build-help`} className="model-design-help">A build fills every setting, stages included. Pick one and start, or change anything first.</p>
        <div className="model-design-purpose-presets studio-templates" role="group" aria-label="Complete model builds" aria-describedby={`${id}-build-help`}>
          {STUDIO_TEMPLATES.map(template => {
            const next = applyStudioTemplate(value, template, base), locked = lockedDesignResearch(game, next);
            const selected = canonicalEqual({ ...next, name: value.name }, value);
            const stages = next.curriculum.stages.map(item => stageName(item.kind, next.mode) + ' ' + item.shareBps / 100 + '%').join(' · ');
            const researchNeeded = locked.length ? humanizeDesignRequirement(`Complete ${locked.join(', ')} to train this build.`) : undefined;
            return <button type="button" key={template.id} title={[template.note, researchNeeded].filter(Boolean).join('\n')} aria-pressed={selected} onClick={() => applyChange(next)}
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
        {draftResearch.length > 0 && <p className="model-design-help">{humanizeDesignRequirement(`Complete ${draftResearch.join(', ')} to train this draft.`)}</p>}
        <h5 className="studio-template-heading">Starting points</h5>
        <p id={`${id}-template-help`} className="model-design-help">Templates set mix, budget, focus and response style.{foundations ? ' They also set attention, context and precision.' : ' Architecture stays inherited.'} Undo restores this draft.</p>
        <div className="model-design-purpose-presets" role="group" aria-label="Starting design templates" aria-describedby={`${id}-template-help`}>
          {MODEL_DESIGN_PURPOSES.map(purpose => {
            const next = applyModelDesignPurpose(value, purpose, base);
            const locked = lockedCustomizationResearch(game, next.customization!);
            const selected = value.computeBudgetCUw === next.computeBudgetCUw && DOMAINS.every(domain => value.dataMix[domain.id] === next.dataMix[domain.id])
              && MODEL_CUSTOMIZATION_KEYS.every(key => customization[key] === next.customization![key]);
            return <button type="button" key={purpose.id} title={purpose.description} aria-label={'Apply ' + purpose.name + ' starting design' + (locked.length ? ' · ' + locked.length + ' research ' + (locked.length === 1 ? 'unlock' : 'unlocks') + ' needed' : '')} aria-pressed={selected} onClick={() => applyChange(next)}>
              <strong>{purpose.name}</strong>
              {locked.length > 0 && <small><LockKeyhole size={12} aria-hidden="true" />{locked.length} to research</small>}
            </button>;
          })}
        </div>
        </div><div className="model-design-subpage" hidden={detailView !== 'stages' || activeSection !== 'learning'}>
          <StagePlanEditor game={game} value={value} advanced={advanced} onChange={next => applyChange(next)} />
          {!advanced && value.curriculum.stages.length > 1 && <p className="model-design-help">Switch to Advanced to change the share of each stage, the specialize focus and strength, and when checkpoints are saved.</p>}
          {!advanced && value.curriculum.stages.some(stage => stage.kind === 'compress') && <p className="model-design-help">Switch to Advanced to choose a teacher for Distil and compress.</p>}
        </div><div className="model-design-learning-choices model-design-subpage" aria-label="Learning and responses" hidden={detailView !== 'responses' || activeSection !== 'learning'}>
          <CustomizationChoices game={game} field="objective" value={customization} onChange={setCustomization} />
          <CautionDial game={game} value={value} onChange={next => applyChange(next, 'caution')} />
          <CharterChoices game={game} value={value} charter={choice.studio.charter} advanced={advanced}
            onChange={next => applyChange(next)} onOpenStages={() => { setDetailViews(views => ({ ...views, learning: 'stages' })); detailViewControl.current?.focus(); }} />
        </div>
      </section>

      <div className="model-design-tabpanel" id={`${id}-panel-system`} role="tabpanel" aria-labelledby={`${id}-tab-system`} tabIndex={0} hidden={activeSection !== 'system'}><AISystemDesigner game={game} value={value.system} inherited={!foundations} trainingBudgetCUw={value.computeBudgetCUw}
        onChange={system => { const next = { ...value }; if (system) next.system = system; else delete next.system; if (system?.kind === 'experts') next.sparsityBps = 0; applyChange(next); }}
        onNewFoundation={() => setMode('foundation')} /></div>

      <section className="model-design-section model-design-tabpanel" id={`${id}-panel-architecture`} role="tabpanel" aria-labelledby={`${id}-tab-architecture`} tabIndex={0} hidden={activeSection !== 'architecture'}>
        <header><Cpu size={18} aria-hidden="true" /><h4 id={`${id}-architecture`}>Architecture{!foundations && <small> · inherited</small>}</h4></header>
        {foundations ? <div className="model-design-architecture-controls"><div className="model-design-subpage" hidden={detailView !== 'shape' || activeSection !== 'architecture'}>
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
        <div className="model-design-knobs">
          <div className="model-design-control">
            <div className="model-design-control-heading"><label htmlFor={`${id}-size`}>Model size</label><span><input id={`${id}-size-number`} aria-label="Model size in billions of parameters" type="number" min={family.minMillions / 1000} max={sizeMaximum / 1000} step={0.25} value={value.parameterMillions / 1000} disabled={!foundations} onChange={event => setSize(event.target.valueAsNumber * 1000)} /> B</span></div>
            <input id={`${id}-size`} type="range" min={family.minMillions} max={sizeMaximum} step={250} value={value.parameterMillions} disabled={!foundations} aria-valuetext={`${billions(value.parameterMillions)} billion parameters`} onChange={event => setSize(event.target.valueAsNumber)} />
            <p className="model-design-help">More parameters raise potential and memory needs. They also need more training work.</p>
          </div>
          <div className="model-design-control">
            <div className="model-design-control-heading"><label htmlFor={`${id}-sparsity`}>Sparsity</label><output htmlFor={`${id}-sparsity`}>{value.sparsityBps / 100}% skipped per token</output></div>
            {value.system?.kind === 'experts' && <p className="model-design-help">Expert routing chooses the active parameter share. Use the experts-per-request control above. Expert networks also need fast fabric and at least 16 CU in one compatible pool.</p>}
            <input id={`${id}-sparsity`} type="range" min={0} max={8000} step={500} value={value.sparsityBps} disabled={!foundations || value.system?.kind === 'experts'} aria-valuetext={`${value.sparsityBps / 100}% of parameters inactive per token`} onChange={event => changed({ sparsityBps: event.target.valueAsNumber }, 'sparsity')} />
            <p className="model-design-help">Sparsity can help a limited training budget; with enough training its score penalty can dominate. It adds memory and needs fast fabric.</p>
          </div>
        </div>
        </div><div className="model-design-subpage" hidden={detailView === 'shape' || activeSection !== 'architecture'}>
        <div className="model-design-subpage" hidden={detailView !== 'backbone'}><BackboneChoices game={game} value={value} advanced={advanced} compare={detailView === 'backbone' && activeSection === 'architecture'} baseModelId={baseModelId} packetIds={packetIds} onChange={next => applyChange(next, 'backbone')} />
          <ExperimentalArchitectureChoices game={game} value={value} advanced={advanced} onChange={applyChange} />
        </div>
        <div className="model-design-subpage" hidden={detailView !== 'network'}><NetworkShapeChoices game={game} value={value} onChange={next => applyChange(next)} /></div>
        {(['attention', 'precision'] as const).map(field => <div key={field} className="model-design-subpage" hidden={detailView !== field}><CustomizationChoices game={game} field={field} value={customization} inherited={!foundations} onChange={setCustomization} /></div>)}
        <div className="model-design-subpage" hidden={detailView !== 'contextWindow'}><ContextWindowChoices game={game} value={value} onChange={next => applyChange(next)} /></div>
        <p className="model-design-help">Locked choices remain visible for planning. Select one to preview its tradeoffs; complete the named research before starting the run.</p></div>
        </div> : <div className="model-design-inherited-profile">
          <p>{base?.name ?? 'Selected model'} keeps its {prettyFamily(value.family).toLowerCase()} architecture.</p>
          <dl><div><dt>Size</dt><dd>{billions(value.parameterMillions)}B · {value.sparsityBps / 100}% sparse</dd></div>
            {(['attention', 'contextWindow', 'precision'] as const).map(field => <div key={field}><dt>{CUSTOMIZATION_LABELS[field]}</dt><dd>{customizationOptionName(field, customization[field])}{field === 'contextWindow' && ` · ${contextName(value.architecture.contextK)}`}</dd></div>)}
            <div><dt>Backbone</dt><dd>{backboneName(value.architecture)}</dd></div>
            <div><dt>Network</dt><dd>{value.architecture.layers} layers · {value.architecture.heads} attention heads</dd></div></dl>
          <p className="model-design-help">Start a new foundation to change size, attention, context capacity, or precision.</p>
        </div>}
      </section>

      <section className="model-design-section model-design-tabpanel" id={`${id}-panel-mix`} role="tabpanel" aria-labelledby={`${id}-tab-mix`} tabIndex={0} hidden={activeSection !== 'mix'}>
        <header><Database size={18} aria-hidden="true" /><h4>Training mix</h4></header>
        <p className="model-design-help">{focusSummary || 'Choose at least one priority'} · {prepared.length} prepared datasets.</p>
        {missingData.length > 0 && <p className="model-design-warning">Missing examples: {missingData.map(domain => domain.label).join(', ')}.</p>}
        <p className="model-design-help">Set relative priorities. Their shares always add up to 100% when at least one is above zero. A priority needs matching prepared examples to improve.</p>
        <div className="model-design-mix-bar" aria-hidden="true">{DOMAINS.map(domain => <span key={domain.id} style={{ width: `${mixShare(value, domain.id) * 100}%`, background: domain.color }} />)}</div>
        <div className="model-design-mix-controls">
          {DOMAINS.map(domain => {
            const covered = hasExamples(game, packetIds, domain.id), share = mixShare(value, domain.id);
            return <div key={domain.id} className="model-design-mix-row model-design-subpage" hidden={isCore(domain.id) !== ((detailViews.mix ?? 'core') === 'core')} style={{ '--skill-color': domain.color } as CSSProperties}>
              <div className="model-design-mix-label"><label htmlFor={`${id}-mix-${domain.id}`}><i aria-hidden="true" />{domain.label}</label>
                <output htmlFor={`${id}-mix-${domain.id}`}>{visibleShares[domain.id]}% <span>of mix</span></output></div>
              <input id={`${id}-mix-${domain.id}`} type="range" min={0} max={100} step={1} value={value.dataMix[domain.id]} aria-label={`${domain.label} priority`} aria-valuetext={`${value.dataMix[domain.id]} priority, ${visibleShares[domain.id]}% of training mix`} aria-describedby={`${id}-help-${domain.id}`} onChange={event => changed({ dataMix: { ...value.dataMix, [domain.id]: event.target.valueAsNumber } }, 'mix-' + domain.id)} />
              <p id={`${id}-help-${domain.id}`} className="model-design-data-status" data-missing={!covered && share > 0}>{share === 0 ? 'Not targeted in this run' : covered ? domain.description : 'No matching prepared data selected'}</p>
            </div>;
          })}
        </div>
        {dataTotal === 0 && <p className="model-design-warning" role="status">Choose at least one training priority.</p>}
        <p className="model-design-selection"><strong>{prepared.length} prepared {prepared.length === 1 ? 'dataset' : 'datasets'} selected</strong>{prepared.length ? <span>{prepared.map(packet => packet.name).join(' · ')}</span> : <span>Choose prepared training data above, or acquire and prepare a specialist pack.</span>}</p>
      </section>

    </fieldset>
    <section className="model-design-section model-design-tabpanel" id={`${id}-panel-budget`} role="tabpanel" aria-labelledby={`${id}-tab-budget`} tabIndex={0} hidden={activeSection !== 'budget'}>
      <header><FlaskConical size={18} aria-hidden="true" /><h4 id={`${id}-budget-heading`}>{detailView === 'run' && activeSection === 'budget' ? 'Run choices' : 'Training budget'}</h4></header>
      <fieldset className="model-design-fieldset model-design-subpage" hidden={detailView !== 'run' || activeSection !== 'budget'} disabled={!canAct} onBlur={() => { editGroup.current = null; }}>
        <legend className="visually-hidden">Run choices</legend>
        <RunChoices game={game} value={value} baseModelId={baseModelId} advanced={advanced} onChange={next => applyChange(next)} />
        <OverTrainingChoice game={game} value={value} onChange={applyChange} />
      </fieldset>
      <div className="model-design-subpage" hidden={detailView === 'run' && activeSection === 'budget'}>
      <fieldset className="model-design-fieldset training-budget-controls" disabled={!canAct} aria-labelledby={`${id}-budget-heading`} onBlur={() => { editGroup.current = null; }}>
        <label className="model-design-budget" htmlFor={`${id}-budget`}>Training compute budget <span><input id={`${id}-budget`} type="number" min={1} max={50000} step={1} inputMode="numeric" value={value.computeBudgetCUw / U} onChange={event => setBudget(event.target.valueAsNumber)} /> CUw</span></label>
        <div className="model-design-presets" role="group" aria-label="Training budget starting points">
          {([{ label: 'Short run', multiplier: .5 }, { label: 'Standard run', multiplier: 1 }, { label: 'Long run', multiplier: 2 }] as const).map(preset => {
            const budget = Math.max(1, Math.round(family.defaultComputeCUw * preset.multiplier / U));
            return <button key={preset.label} type="button" onClick={() => setBudget(budget)}>{preset.label}<span>{budget.toLocaleString()} CUw</span></button>;
          })}
        </div>
        <p className="model-design-help">This is work the run must actually complete. Larger budgets can improve learning, with diminishing returns. More work takes more time and operating cash.</p>
      </fieldset>
      {activeSection === 'budget' && detailView !== 'run' && <TrainingBudgetExplorer game={game} baseModelId={baseModelId} packetIds={packetIds} value={value}
        canAct={canAct} onApply={computeBudgetCUw => changed({ computeBudgetCUw })} />}
      </div>
    </section>
  </section>;
  return showForecast ? <StudioDecisionLayout className="model-design-workspace" decisionSummary={<ModelDesignDecisionSummary game={game} baseModelId={baseModelId} packetIds={packetIds} value={value} />}
    summaryLabel="Custom model forecast" summary={<ModelDesignForecast game={game} baseModelId={baseModelId} packetIds={packetIds} value={value} />}>{controls}</StudioDecisionLayout> : controls;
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
  return <div className="model-design-decision-reading">
    {goal && <span className="model-design-goal-reading">{developmentGoalName(goal)}{checks.length > 0 ? ` · ${checks.filter(check => check.passed).length}/${checks.length} challenge workloads forecast to pass` : ''}</span>}
    <strong>{forecast.hasPrepared && forecast.preview ? focused.map(domain => `${domain.label} ${score(forecastSkill(forecast.preview!, domain.id))}`).join(' · ') : 'Choose prepared data for the skill forecast'}</strong>
    <span>{value.curriculum.stages.length > 1 ? `${value.curriculum.stages.length} stages · ` : ''}{value.character.charter && `${charterName(value.character.charter)} charter · `}{canonicalEqual(value.run, { ...DEFAULT_STUDIO_RUN, checkpoints: value.run.checkpoints }) ? '' : `${runSummary(value).split(' · ').filter((_, index) => [value.run.profile !== 'balanced', value.run.workspace !== 'standard', false, value.run.priority !== 'normal', true][index]).join(' · ')} · `}{formatMoney(forecast.design.feeCents)} setup · {formatUnits(forecast.design.workCUw)} CUw · {formatUnits(forecast.design.requiredMemory)} MU training memory · {weeks === null ? 'assign development compute' : `${weeks} nominal GPU ${weeks === 1 ? 'week' : 'weeks'}`}</span>
    {forecast.reason && <small title={humanizeDesignRequirement(forecast.reason.message)}>{humanizeDesignRequirement(forecast.reason.message)}</small>}
  </div>;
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

export function ModelDesignForecast({ game, baseModelId, packetIds, value, showAdmissionReason = true, readiness }: Pick<ModelDesignerProps, 'game' | 'baseModelId' | 'packetIds' | 'value'> & { showAdmissionReason?: boolean; readiness?: TrainingReadiness | null }) {
  const edits = useDesignEdits(value);
  const selection = useStudioTrainingSelection();
  const lawTarget = selection && 'governanceTarget' in selection ? selection.governanceTarget : undefined;
  const id = useId();
  const [activeSection, setActiveSection] = useState<ForecastSection>('skills');
  const [chosenSkillView, setSkillView] = useState<SkillView>('skills');
  const [skillDisplay, setSkillDisplay] = useState<'bars' | 'table'>('bars');
  const [behaviorDisplay, setBehaviorDisplay] = useState<'bars' | 'table'>('bars');
  const [costView, setCostView] = useState<CostView>('resources');
  const [behaviorView, setBehaviorView] = useState<'responses' | 'system' | 'character'>('responses');
  const goal = useModelWorkspace()?.developmentGoal;
  const design = getModelDesignForecast(game, game.playerCompanyId, baseModelId, packetIds, value);
  const base = game.slices.models.versions[baseModelId];
  const foundation = value.mode === 'foundation';
  const preview = useMemo(() => base && packetIds.length ? getTrainingPreview(game, game.playerCompanyId, {
    baseModelId, packetId: packetIds[0], packetIds, modelDesign: value,
    recipeId: value.mode === 'foundation' ? 'custom-model-foundation' : 'custom-model-adaptation',
  }) : null, [game, base, baseModelId, packetIds, value]);
  const allocation = game.slices.compute.fleets[game.playerCompanyId]?.allocation.development ?? 0;
  const nominalWeeks = allocation > 0 ? Math.max(1, Math.ceil(design.workCUw / allocation)) : null;
  const reason = design.reason ?? preview?.reason;
  const varianceBps = preview?.varianceBps ?? (runProfile(value.run.profile).varianceBps + LEARNING_SCHEDULES[value.curriculum.schedule].extraVarianceBps);
  const anyPrepared = selectedPackets(game, packetIds).length > 0;
  const visiblePreview = !!preview && anyPrepared;
  const customization = value.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
  const requiredResearch = lockedDesignResearch(game, value);
  const prototypes = design.studio.experimental.filter(item => !item.proven);
  const options = useMemo(() => ({ baseModelId, packetId: packetIds[0], packetIds, modelDesign: value, recipeId: `custom-model-${value.mode}` }), [baseModelId, packetIds, value]);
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
  const computeHint = useMemo(() => getComputeBenefitHint(game, { spec: value, baseModelId, packetIds }), [game, value, baseModelId, packetIds]);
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
    buildTrainingPlan(game, game.playerCompanyId, { baseModelId, packetId: packetIds[0], packetIds, modelDesign: value,
      recipeId: value.mode === 'foundation' ? 'custom-model-foundation' : 'custom-model-adaptation' }, CONTENT, true, 'forecast').plan) : undefined,
  [game, base, baseModelId, packetIds, value]);
  const earnedOperating = visiblePreview && !operatingEvidenceReason ? {
    minimum: getAISystemMetrics(getAISystemForecastModel(value, design, { capabilityBps: preview.capabilityRange.minimum, advancedCapabilities: preview.advancedCapabilityRange?.minimum, reliabilityBps: preview.reliabilityRange.minimum })),
    maximum: getAISystemMetrics(getAISystemForecastModel(value, design, { capabilityBps: preview.capabilityRange.maximum, advancedCapabilities: preview.advancedCapabilityRange?.maximum, reliabilityBps: preview.reliabilityRange.maximum })),
  } : null;
  const operating = earnedOperating?.minimum ?? design.systemMetrics ?? getAISystemMetrics(getAISystemForecastModel(value, design));
  const responseView = behaviorView === 'system' && !design.systemMetrics ? 'responses' : behaviorView;
  const operatingBenefit = value.system?.kind === 'stateful' ? { label: 'Case retention · 128 facts', key: 'retentionBps' as const }
    : value.system?.kind === 'adaptive' ? { label: 'Verified-workload completion', key: 'verifiedCompletionBps' as const } : null;
  const operatingRange = operatingBenefit && earnedOperating ? earnedOperating.minimum[operatingBenefit.key] === earnedOperating.maximum[operatingBenefit.key]
    ? score(earnedOperating.minimum[operatingBenefit.key]) + '%'
    : score(earnedOperating.minimum[operatingBenefit.key]) + '–' + score(earnedOperating.maximum[operatingBenefit.key]) + '%' : null;
  const skillViews: readonly { id: SkillView; label: string }[] = [{ id: 'skills', label: 'Expected skills' }, ...(goal ? [{ id: 'goal' as const, label: 'Project target' }] : []),
    { id: 'limits', label: 'What limits each skill' }, { id: 'data', label: 'What each dataset adds' }, { id: 'choices', label: 'What each design choice changes' },
    { id: 'progress', label: 'Progress by checkpoint' }, { id: 'rivals', label: 'Against rival models' }];
  const skillView = skillViews.some(view => view.id === chosenSkillView) ? chosenSkillView : 'skills';
  // Explanations are calculated only for the view on screen.
  const insight = useMemo(() => !visiblePreview || activeSection !== 'skills' ? null
    : skillView === 'limits' ? { limits: getSkillLimits(game, game.playerCompanyId, options) }
      : skillView === 'data' ? { data: getDatasetContributions(game, game.playerCompanyId, options), domains: getTrainingCurve(game, game.playerCompanyId, options, CONTENT, 1).domains }
        : skillView === 'choices' ? { choices: getDesignChoiceContributions(game, game.playerCompanyId, baseModelId, packetIds, value) }
          : skillView === 'progress' ? { curve: getTrainingCurve(game, game.playerCompanyId, options) }
            : skillView === 'rivals' ? { rivals: getRivalBenchmarks(game) } : null, [game, options, visiblePreview, activeSection, skillView, baseModelId, packetIds, value]);
  const stageForecast = useMemo(() => visiblePreview && activeSection === 'skills' && skillView === 'skills' ? getStageForecast(game, game.playerCompanyId, options) : null, [game, options, visiblePreview, activeSection, skillView]);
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

  return <section className="model-design-forecast" aria-label="Live forecast">
    {lawTarget && <div className="model-design-help" aria-label="Pinned law targets">
      <strong>{lawTarget.jurisdiction} · Tier {lawTarget.tier}</strong>
      <p>Targets are {score(lawTarget.alignmentBps)}% effective alignment and {score(lawTarget.robustnessBps)}% effective robustness.</p>
      {visiblePreview && preview.characterForecast && <p>Forecast alignment {score(preview.characterForecast.profile.alignment)}% and robustness {score(preview.characterForecast.profile.robustness)}%. Certification reads the paid Character audit and runtime condition.</p>}
    </div>}
    {requiredResearch.length > 0 && <div className="model-design-research-needed"><LockKeyhole size={14} aria-hidden="true" /><div><strong>Research needed for this design</strong><DesignResearchRequirements game={game} ids={requiredResearch} /></div></div>}
    {showAdmissionReason && reason && <p className="model-design-warning" role="status"><strong>Before this run can start</strong>{humanizeDesignRequirement(reason.message)}</p>}
    {prototypes.length > 0 && <p className="model-design-help"><span className="studio-tag">Prototype</span> {behaviorRange ? 'The ranges include uncertainty about the experimental design.' : 'This design still needs an accepted trial.'} Prove it before customers use it.</p>}
    {jumpOdds && <p className="model-design-help"><strong>Over-training gamble.</strong> {jumpOdds}</p>}
    <DesignTabs id={id} label="Model forecast sections" tabs={FORECAST_SECTIONS} value={activeSection} onChange={setActiveSection} />
    <div className="model-design-tabpanel" id={`${id}-panel-skills`} role="tabpanel" aria-labelledby={`${id}-tab-skills`} tabIndex={0} hidden={activeSection !== 'skills'}>
    <label className="model-design-detail-choice" htmlFor={id + '-skill-view'}>Skill forecast<select id={id + '-skill-view'} value={skillView} onChange={event => setSkillView(event.target.value as SkillView)}>{skillViews.map(view => <option key={view.id} value={view.id}>{view.label}</option>)}</select></label>
    <div className="model-design-subpage" hidden={skillView !== 'skills'}>
    {!visiblePreview && <p className="model-design-forecast-caption">Choose prepared data to calculate expected skills.</p>}
    {foundation && value.architecture.transferFromModelId && <p className="model-design-forecast-caption">Transfer source <strong>{game.slices.models.versions[value.architecture.transferFromModelId]?.name ?? 'Unavailable model'}</strong></p>}
    {learning && <p className="tiv-lead"><strong>{learning.gainedBps ? `+${score(learning.gainedBps)} points` : 'No skill gains'}</strong><span>{learning.skillsGained ? `across ${learning.skillsGained} ${learning.skillsGained === 1 ? 'skill' : 'skills'}` : ''}{learning.lostBps ? ` · −${score(learning.lostBps)} across ${learning.skillsLost} that fall` : ' · no skill falls'}</span></p>}
    <div className="model-design-skill-display"><span>Skills · 0–100</span><SkillViewSwitch value={skillDisplay} onChange={setSkillDisplay} /></div>
    <div hidden={skillDisplay !== 'bars'}><SkillBars pending={!visiblePreview} baselineLabel={foundation ? 'Comparison' : 'Start'}
      label={visiblePreview ? 'Expected skills after training, on a 0–100 scale' : 'Skills of the comparison model, on a 0–100 scale'}
      rows={skillRows} /></div>
    <div className="model-design-skill-table-scroll" hidden={skillDisplay !== 'table'}><table className="model-design-skill-table">
      <caption className="visually-hidden">Learned skills after training on a 0–100 scale. {foundation ? 'Comparison shows the existing model’s scores alongside the new foundation.' : 'Start shows the saved model before training.'} Evaluate the finished model to measure results.</caption>
      <thead><tr><th scope="col">Skill</th><th scope="col">{foundation ? 'Comparison' : 'Start'}</th><th scope="col">Expected</th><th scope="col">{foundation ? 'vs Comparison' : 'vs Start'}</th></tr></thead>
      <tbody>
      {skillRows.map(({ id, label, minBps: min, maxBps: max, currentBps: start }) => {
        const low = min - start, high = max - start;
        const signed = (amount: number) => amount === 0 ? '0' : (amount > 0 ? '+' : '−') + score(Math.abs(amount));
        const change = low === 0 && high === 0 ? 'No change' : low === high ? signed(low) : signed(low) + ' to ' + signed(high);
        const tone = !visiblePreview ? undefined : low === 0 && high === 0 ? 'flat' : low >= 0 ? 'gain' : high <= 0 ? 'loss' : 'mixed';
        return <tr key={id} data-skill={id} data-change={tone}>
          <th scope="row">{label}</th><td>{score(start)}</td><td><strong>{visiblePreview ? min === max ? score(min) : `${score(min)}–${score(max)}` : '—'}</strong></td><td className="model-design-skill-change">{visiblePreview ? change : '—'}</td>
        </tr>;
      })}
      </tbody>
    </table></div>
    <div className="model-design-operating-reading" aria-label="Operating forecast beside learned skills">
      {operatingBenefit && <p className="model-design-operating-payoff"><span>{operatingBenefit.label}</span><strong data-operating-benefit={operatingBenefit.key} title={operatingEvidenceReason?.message}>{operatingRange ?? (visiblePreview ? 'Check Data mix' : 'Needs prepared data')}</strong></p>}
      <p className="model-design-operating-costs"><span><strong>{operatingWork(operating.servingCUwPer1000)}</strong> CUw / 1,000 <abbr title="Standard request: 500 input tokens and 100 output tokens">standard requests</abbr></span><span><strong>{formatUnits(value.system ? operating.sessionMemoryMU : operating.residentMU)}</strong> MU {value.system ? '/ account' : 'model memory'}</span>
        <span><strong>{billions(activeMillions)}B</strong> active of {billions(value.parameterMillions)}B</span>{(operating.latencyBps !== 10000 || responseTimeRange) && <span><strong>{responseTimeRange ? forecastSpan(responseTimeRange.minimum, responseTimeRange.maximum, workMultiple) : workMultiple(operating.latencyBps)}×</strong> response time</span>}</p>
      <p className="model-design-comparison-context">{foundation ? <>Scores compared with <strong>{base?.name ?? 'the saved reference'}</strong>. The foundation starts a separate lineage.</> : 'Change is vs the saved model, not the last edit.'}</p>
    </div>
    {stageForecast && <StudioStageStrip forecast={stageForecast} mode={value.mode} prototype={prototypes.length > 0} estimated={!!behaviorRange} />}
    {visiblePreview && <WhatChanged game={game} baseModelId={baseModelId} packetIds={packetIds} edits={edits} domains={DOMAINS.map(domain => domain.id)} />}
    </div><div className="model-design-subpage" hidden={!goal || skillView !== 'goal'}><DevelopmentGoalSummary game={game} projected model={visiblePreview ? getAISystemForecastModel(value, design, {
      capabilityBps: preview!.capabilityRange.minimum, advancedCapabilities: preview!.advancedCapabilityRange?.minimum, reliabilityBps: preview!.reliabilityRange.minimum,
    }) : undefined} /></div>
    {skillView !== 'skills' && skillView !== 'goal' && <div className="model-design-subpage">
      {!visiblePreview ? <p className="model-design-forecast-caption">Choose prepared data to see this explanation.</p>
        : insight?.limits ? <SkillLimitsView rows={insight.limits} custom />
          : insight?.data ? <DatasetContributionsView rows={insight.data} domains={insight.domains} />
            : insight?.choices ? <DesignChoicesView rows={insight.choices} spec={value} domains={DOMAINS.map(domain => domain.id)} />
              : insight?.curve ? <TrainingCurveView curve={insight.curve} />
                : insight?.rivals ? <RivalComparisonView benchmarks={insight.rivals} expected={expectedScores} reliabilityBps={preview!.reliabilityRange.minimum} /> : null}
    </div>}
    </div>

    <div className="model-design-tabpanel" id={`${id}-panel-behavior`} role="tabpanel" aria-labelledby={`${id}-tab-behavior`} tabIndex={0} hidden={activeSection !== 'behavior'}>
    <p className="model-design-forecast-profile">{aiSystemName(value.system)} · {customizationOptionName('objective', customization.objective)} · Caution {cautionText(value.character.cautionBps)}</p>
    <label className="model-design-detail-choice studio-character-forecast-choice" htmlFor={id + '-behavior-view'}>Response forecast<select id={id + '-behavior-view'} value={responseView} onChange={event => setBehaviorView(event.target.value as typeof behaviorView)}><option value="responses">Reliability & responses</option>{design.systemMetrics && <option value="system">Operating performance</option>}<option value="character">Character forecast</option></select></label>
    <div className="model-design-subpage" hidden={responseView !== 'responses'}><section className="model-design-behavior" aria-labelledby={`${id}-behavior`}>
      <div className="model-design-skill-display"><h4 id={`${id}-behavior`}>Reliability and responses</h4><SkillViewSwitch value={behaviorDisplay} onChange={setBehaviorDisplay} /></div>
      <div hidden={behaviorDisplay !== 'bars'}><SkillBars pending={!visiblePreview} baselineLabel={foundation ? 'Comparison' : 'Start'}
        label="Reliability and response tendencies after training, on a 0–100 scale"
        rows={behaviorRows.map(row => ({ id: row.label, label: row.label, lowerIsBetter: row.lower, currentBps: row.current ?? 0,
          minBps: visiblePreview && row.minimum !== undefined ? row.minimum : row.current ?? 0, maxBps: visiblePreview && row.maximum !== undefined ? row.maximum : row.current ?? 0 }))} /></div>
      <dl hidden={behaviorDisplay !== 'table'}>{behaviorRows.map(row => <div key={row.label}>
        <dt>{row.label}{row.lower && <small>Lower is better</small>}</dt>
        <dd>{row.current !== undefined && <span>{score(row.current)}% <span aria-hidden="true">→</span><span className="visually-hidden"> to </span></span>}
          <b>{visiblePreview && row.minimum !== undefined && row.maximum !== undefined ? (row.minimum === row.maximum ? score(row.minimum) : `${score(row.minimum)}–${score(row.maximum)}`) + '%' : '—'}</b>
        </dd>
      </div>)}</dl>
      <p className="model-design-help">Projected tendencies after the paid run. Response training needs suitable behavior examples; a paid behavior test measures unfamiliar cases.</p>
    </section></div>

    {design.systemMetrics && <div className="model-design-subpage" hidden={behaviorView !== 'system'}><AISystemMetricsView metrics={visiblePreview ? getAISystemMetrics(getAISystemForecastModel(value, design, {
      capabilityBps: preview!.capabilityRange.minimum, advancedCapabilities: preview!.advancedCapabilityRange?.minimum, reliabilityBps: preview!.reliabilityRange.minimum,
    })) : design.systemMetrics} label={visiblePreview ? 'Expected operating performance' : 'Operating potential · data needed'} /></div>}
    <div className="model-design-subpage" hidden={responseView !== 'character'}>
      {visiblePreview && preview.characterForecast ? <CharacterScores heading="Character forecast" forecast={preview.characterForecast.profile} rangeBps={preview.characterForecast.rangeBps}
        prototype={prototypes.length > 0} prototypeRange={preview.prototypeCharacterRange} />
        : <p className="model-design-help">{value.character.version < 2 ? 'Choose a charter or a current build to preview character for this older draft.' : 'Choose prepared data to see the character forecast.'}</p>}
    </div>
    </div>

    <div className="model-design-tabpanel" id={`${id}-panel-costs`} role="tabpanel" aria-labelledby={`${id}-tab-costs`} tabIndex={0} hidden={activeSection !== 'costs'}>
    <label className="model-design-detail-choice" htmlFor={id + '-cost-view'}>Cost forecast<select id={id + '-cost-view'} value={costView} onChange={event => setCostView(event.target.value as CostView)}><option value="resources">Resource requirements</option><option value="value">Value & time</option><option value="checks">Run checks</option><option value="plan">Stages & assumptions</option></select></label>
    {costView === 'value' && <div className="model-design-subpage">{visiblePreview
      ? <TrainingValueView start={startScores} expected={expectedScores} feeCents={design.feeCents} workCUw={design.workCUw + preview.checkpointOverheadWork}
        time={getTrainingTime(game, game.playerCompanyId, design.workCUw + preview.checkpointOverheadWork, design.studio.architecture.weeklyTrainingCapCUw)} workParts={workParts} />
      : <p className="model-design-forecast-caption">Choose prepared data to compare cost with expected gains.</p>}</div>}
    {costView === 'checks' && <div className="model-design-subpage"><RunChecksView checks={getTrainingRunChecks(game, game.playerCompanyId, { reason: reason ? { message: humanizeDesignRequirement(reason.message) } : undefined,
      requiredMemory: design.requiredMemory, feeCents: design.feeCents, preparationStaff: design.preparationStaff, fixedResult: varianceBps === 0,
      varianceBps, design: value, workCUw: design.workCUw + (preview?.checkpointOverheadWork ?? 0), teacher: preview?.teacher, readiness: readiness ?? undefined,
      resultNote: [behaviorRange && 'Prototype effects are uncertain until a paid trial reveals the outcome.', jumpOdds].filter(Boolean).join(' ') || undefined })} /></div>}
    <div className="model-design-subpage" hidden={costView !== 'resources'}><dl className="model-design-costs">
      <div><dt>Setup fee</dt><dd>{formatMoney(design.feeCents)}</dd></div>
      <div><dt>Training compute</dt><dd>{formatUnits(design.workCUw)} <span>CUw</span></dd></div>
      <div><dt>Training memory</dt><dd>{trainingMemoryRange ? forecastSpan(trainingMemoryRange.minimum, trainingMemoryRange.maximum, formatUnits) : formatUnits(design.requiredMemory)} <span>MU</span></dd></div>
      <div><dt>Deployed model memory</dt><dd>{formatUnits(design.residentMU)} <span>MU</span></dd></div>
      {design.studio.retrievalNative && <div><dt>Reference store upkeep</dt><dd>{formatWorkPoints(RETRIEVAL_NATIVE.upkeepStaff)} <span>Data points / week</span></dd></div>}
      <div><dt>Architecture design</dt><dd>{formatWorkPoints(design.preparationStaff)} <span>Research points</span></dd></div>
      <div><dt>Serving vs family reference</dt><dd>{servingMultiple}<span>× compute</span></dd></div>
      <div><dt>Evidence target / skill</dt><dd>{formatUnits(design.requiredEvidence)} <span>matching units</span></dd></div>
      <div><dt>Distinct prepared data</dt><dd>{visiblePreview ? preview.corpus.distinctUnits.toLocaleString() : '—'} <span>units</span></dd></div>
      <div><dt>Nominal GPU training</dt><dd>{nominalWeeks === null ? 'No compute assigned' : `${nominalWeeks} ${nominalWeeks === 1 ? 'week' : 'weeks'}`}</dd></div>
      <div><dt>Run choices</dt><dd className="studio-run-dd">{runSummary(value)}</dd></div>
      {value.curriculum.schedule !== 'even' && <div><dt>Learning schedule</dt><dd>{LEARNING_SCHEDULES[value.curriculum.schedule].name}</dd></div>}
      {preview?.teacher && <>
        <div><dt>Teacher generation</dt><dd>{formatUnits(preview.teacher.requiredWork)} <span>serving CUw</span></dd></div>
        <div><dt>Teacher memory</dt><dd>{formatUnits(preview.teacher.residentMU)} <span>MU</span></dd></div>
      </>}
    </dl>
    {!readiness && <p className="model-design-help">The full training MU must fit in one compatible GPU pool. CUw measures work spread over weeks. Check Hardware groups in Compute for pool sizes.</p>}
    <p className="model-design-help">Evidence demand affects how much potential each skill earns. Sources count once. GPU time uses the current development allocation; staff, hardware and other jobs also affect completion.</p>
    {computeHint && <p className="model-design-compute-hint" role="status"><strong>Compute benefit check</strong>{computeHint}</p>}
    <div className="model-design-research-summary"><span>Architecture research <strong>Level {design.researchLevel}</strong></span><span>Design frontier rating <strong>{design.frontierRating.toLocaleString('en-US', { maximumFractionDigits: 1 })}</strong></span></div>
    </div><section className="model-design-plan model-design-subpage" hidden={costView !== 'plan'} aria-label="Training plan and tradeoffs"><h4>Training plan and tradeoffs</h4>
      <ol className="model-design-timeline">
        <li><strong>Design</strong><span>{design.preparationStaff ? `${formatWorkPoints(design.preparationStaff)} Research points before GPU training.` : 'No architecture design work for this adaptation.'}</span></li>
        <li><strong>Train</strong><span>{nominalWeeks === null ? 'Assign development compute to begin GPU work.' : `${nominalWeeks} nominal ${nominalWeeks === 1 ? 'week' : 'weeks'} at ${formatUnits(allocation)} assigned development CU. Actual progress also depends on hardware, staff and other projects.`}</span></li>
        {preview?.teacher && <li><strong>Generate teaching examples</strong><span>Before the final stage, the teacher needs {formatUnits(preview.teacher.requiredWork)} serving CUw and {formatUnits(preview.teacher.residentMU)} MU.</span></li>}
        <li><strong>Evaluate</strong><span>Pay for capability and advanced skill tests on the completed version before judging its results.</span></li>
      </ol>
      {design.notes.length > 0 && <ul className="model-design-notes">{design.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
    </section>
    </div>
  </section>;
}

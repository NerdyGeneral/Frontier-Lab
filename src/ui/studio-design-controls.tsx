'use client';

import { useId } from 'react';
import { LockKeyhole, Minus, Plus } from 'lucide-react';
import type { GameState } from '../contracts/types';
import type { DesignDomain, ModelDesignSpec } from '../contracts/model-design';
import type { StudioStageSpec } from '../contracts/training-studio';
import { CONTENT } from '../content/catalog';
import { MODEL_CUSTOMIZATION_OPTIONS } from '../content/model-customization';
import { CONTEXT_STEPS, HEAD_STEPS, LAYER_STEPS } from '../content/training-studio-architecture';
import { CAUTION_RULES, SPECIALISE_RULES, STAGE_KINDS } from '../content/training-studio-curriculum';
import { hasResearch } from '../modules/research';
import { stageName, topWeightedSkill } from '../modules/studio-curriculum';
import { withCaution, withContextK } from '../modules/studio-architecture';
import { DESIGN_SKILL_NAMES } from './model-design-insights';
import { cautionText } from './training-insight-views';

/* The training studio's controls in the designer (docs/MODEL_AND_AI_DESIGN.md section 14): the
 * stepped context window, the caution dial, the network shape and the stage plan. They edit the
 * draft only; the forecast beside them reads the same draft. */

const researchName = (id: string) => CONTENT.research.find(item => item.id === id)?.name ?? id;
const known = (game: GameState, id: string | null | undefined) => !id || hasResearch(game, game.playerCompanyId, id);
const stage = (kind: StudioStageSpec['kind'], shareBps: number, focus: DesignDomain | null = null, strengthBps = 0): StudioStageSpec => ({ kind, shareBps, focus, strengthBps });

/** Context window in steps. The legacy windows keep their names (Standard, Extended, Ultra). */
export function ContextWindowChoices({ game, value, inherited = false, onChange }: { game: GameState; value: ModelDesignSpec; inherited?: boolean; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), selected = CONTEXT_STEPS.find(step => step.tokensK === value.architecture.contextK);
  const legacyName = (tokensK: number) => tokensK === 32 ? MODEL_CUSTOMIZATION_OPTIONS.contextWindow[0].name : tokensK === 128 ? MODEL_CUSTOMIZATION_OPTIONS.contextWindow[1].name : tokensK === 512 ? MODEL_CUSTOMIZATION_OPTIONS.contextWindow[2].name : null;
  const research = (tier: string) => MODEL_CUSTOMIZATION_OPTIONS.contextWindow.find(option => option.value === tier)?.requiredResearch;
  return <div className="model-customization-group" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`}>
    <div className="model-customization-label"><h5 id={`${id}-label`}>Context window</h5>{inherited && <span>Inherited from starting model</span>}</div>
    <div className="model-customization-options studio-context-steps">
      {CONTEXT_STEPS.map(step => {
        const required = research(step.tier), locked = !known(game, required), legacy = legacyName(step.tokensK);
        return <button key={step.tokensK} type="button" disabled={inherited} aria-pressed={value.architecture.contextK === step.tokensK} data-locked={locked}
          aria-label={(legacy ? legacy + ', ' : '') + step.name + ' tokens' + (locked ? ' · Requires ' + researchName(required!) : '')} onClick={() => onChange(withContextK(value, step.tokensK))}>
          <span>{step.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span>
          {locked ? <small>Research needed</small> : legacy && <small>{legacy.replace(' context', '')}</small>}
        </button>;
      })}
    </div>
    <p id={`${id}-help`} className="model-design-help">{selected?.tokensK && selected.tokensK < 32 ? 'A shorter window: cheaper training and serving, weaker long-context and document skills.'
      : selected?.tokensK === 32 ? MODEL_CUSTOMIZATION_OPTIONS.contextWindow[0].description
        : 'A longer window raises long-context and document capacity, and costs evidence, compute, memory and serving.'} 64K and 128K need Extended context; 256K and 512K need Ultra-long context.</p>
  </div>;
}

/** Response style as a dial from expressive to careful, with the old styles as its ends. */
export function CautionDial({ game, value, onChange }: { game: GameState; value: ModelDesignSpec; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), caution = value.character.cautionBps;
  const options = MODEL_CUSTOMIZATION_OPTIONS.behavior, presets = [[options[2], -CAUTION_RULES.maxBps], [options[0], 0], [options[1], CAUTION_RULES.maxBps]] as const;
  const needed = caution > 0 ? options[1].requiredResearch : caution < 0 ? options[2].requiredResearch : undefined;
  return <div className="model-customization-group studio-caution" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`}>
    <div className="model-customization-label"><h5 id={`${id}-label`}>Response style</h5><span>Caution {cautionText(caution)}</span></div>
    <div className="model-customization-options">
      {presets.map(([option, bps]) => {
        const locked = !known(game, option.requiredResearch);
        return <button key={option.value} type="button" aria-pressed={caution === bps} data-locked={locked}
          aria-label={option.name + (locked ? ' · Requires ' + researchName(option.requiredResearch!) : '')} onClick={() => onChange(withCaution(value, bps))}>
          <span>{option.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span>
          {locked ? <small>Research needed</small> : <small>{bps === 0 ? 'Caution 0%' : (bps > 0 ? '+' : '−') + '100%'}</small>}
        </button>;
      })}
    </div>
    <label className="studio-dial" htmlFor={`${id}-caution`}><span>Expressive</span>
      <input id={`${id}-caution`} type="range" min={-100} max={100} step={10} value={caution / 100} aria-valuetext={'Caution ' + cautionText(caution)}
        onChange={event => onChange(withCaution(value, Math.round(event.target.valueAsNumber / 10) * 1000))} /><span>Careful</span></label>
    <p id={`${id}-help`} className="model-design-help">More caution means fewer confident errors and more unnecessary refusals; less means the reverse. The change is earned with 100 reviewed behavior cases{value.curriculum.stages.some(item => item.kind === 'align') ? ', during the Align stage' : ', as the run progresses'}.</p>
    {needed && !known(game, needed) && <p className="model-customization-unlock">Research needed: {researchName(needed)}.</p>}
  </div>;
}

/** Network depth and width. Up to 48 layers and 32 heads are open to everyone. */
export function NetworkShapeChoices({ game, value, inherited = false, onChange }: { game: GameState; value: ModelDesignSpec; inherited?: boolean; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId();
  const group = (label: string, help: string, steps: typeof LAYER_STEPS, current: number, key: 'layers' | 'heads') => <div className="model-customization-group" role="group" aria-labelledby={`${id}-${key}`}>
    <div className="model-customization-label"><h5 id={`${id}-${key}`}>{label}</h5><span>{current} {key === 'layers' ? 'layers' : 'heads'}</span></div>
    <div className="model-customization-options studio-shape-steps">{steps.map(step => {
      const locked = !known(game, step.researchId);
      return <button key={step.value} type="button" disabled={inherited} aria-pressed={current === step.value} data-locked={locked}
        aria-label={step.value + ' ' + key + (locked ? ' · Requires ' + researchName(step.researchId!) : '')} onClick={() => onChange({ ...value, architecture: { ...value.architecture, [key]: step.value } })}>
        <span>{step.value}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span>{locked && <small>Research needed</small>}
      </button>;
    })}</div>
    <p className="model-design-help">{help}</p>
  </div>;
  return <div className="studio-network-shape">
    {group('Layers', 'Depth adds reasoning and coding once compute is plentiful, and costs training compute, serving and response time. 24 is the standard.', LAYER_STEPS, value.architecture.layers, 'layers')}
    {group('Attention heads', 'Width adds documents and long context, and costs compute and training memory. 16 is the standard.', HEAD_STEPS, value.architecture.heads, 'heads')}
  </div>;
}

type Recipe = 'one' | 'specialise' | 'align' | 'both';
function recipeStages(recipe: Recipe, focus: DesignDomain): StudioStageSpec[] {
  return recipe === 'one' ? [stage('broad', 10000)] : recipe === 'specialise' ? [stage('broad', 7500), stage('specialise', 2500, focus, 5000)]
    : recipe === 'align' ? [stage('broad', 7000), stage('align', 3000)] : [stage('broad', 5500), stage('specialise', 1500, focus, 5000), stage('align', 3000)];
}
const recipeOf = (stages: readonly StudioStageSpec[]): Recipe => {
  const kinds = stages.map(item => item.kind).filter(kind => kind !== 'broad');
  return !kinds.length ? 'one' : kinds.length === 2 ? 'both' : kinds[0] === 'specialise' ? 'specialise' : 'align';
};

/** The stage plan: a recipe in the simple view; every share, focus and strength in the advanced view. */
export function StagePlanEditor({ game, value, advanced, onChange }: { game: GameState; value: ModelDesignSpec; advanced: boolean; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), stages = value.curriculum.stages, staged = known(game, 'T1');
  const weighted = (Object.keys(value.dataMix) as DesignDomain[]).filter(domain => value.dataMix[domain] > 0);
  const setStages = (next: StudioStageSpec[]) => onChange({ ...value, curriculum: { version: 1, stages: next },
    run: next.length === 1 && value.run.checkpoints === 'stage-ends' ? { ...value.run, checkpoints: 'midpoint' } : value.run.checkpoints === 'midpoint' && stages.length === 1 && next.length > 1 ? { ...value.run, checkpoints: 'stage-ends' } : value.run });
  const recipes: readonly { id: Recipe; name: string; note: string }[] = [
    { id: 'one', name: 'One stage', note: `${stageName('broad', value.mode)} only` },
    { id: 'specialise', name: 'Specialize', note: 'Push the top skill' },
    { id: 'align', name: 'Align', note: 'Finish reliability and style' },
    { id: 'both', name: 'Specialize and align', note: 'Three stages' },
  ];
  const current = recipeOf(stages);
  const share = (index: number, delta: number) => {
    const next = stages.map(item => ({ ...item })), kind = STAGE_KINDS.find(item => item.id === next[index].kind)!;
    const target = Math.max(kind.minShareBps, Math.min(kind.maxShareBps, next[index].shareBps + delta)), moved = target - next[index].shareBps;
    if (!moved || next[0].shareBps - moved < STAGE_KINDS[0].minShareBps) return;
    next[index].shareBps = target; next[0].shareBps -= moved; setStages(next);
  };
  return <div className="studio-stage-editor" aria-labelledby={`${id}-title`}>
    <h5 id={`${id}-title`} className="visually-hidden">Training stages</h5>
    <div className="model-customization-options studio-recipes" role="group" aria-label="Training stage plans">
      {recipes.map(recipe => {
        const locked = recipe.id !== 'one' && !staged;
        return <button key={recipe.id} type="button" aria-pressed={current === recipe.id} data-locked={locked}
          aria-label={recipe.name + ' stage plan' + (locked ? ' · Requires ' + researchName('T1') : '')} onClick={() => setStages(recipeStages(recipe.id, topWeightedSkill(value.dataMix)))}>
          <span>{recipe.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span><small>{locked ? 'Research needed' : recipe.note}</small>
        </button>;
      })}
    </div>
    <p className="model-design-help">Specialize spends part of the budget pushing one skill past the mix; the other skills fall a little. Align finishes the model: reliability and its top skill rise, and its response style is earned there, but only 35% of its compute builds skills. Each extra stage adds 5% to the setup fee.</p>
    {!staged && <p className="model-customization-unlock">Research needed for more than one stage: {researchName('T1')}.</p>}
    {advanced && <ol className="studio-stage-rows" aria-label="Stage settings">{stages.map((item, index) => {
      const kind = STAGE_KINDS.find(definition => definition.id === item.kind)!;
      return <li key={item.kind}>
        <div className="studio-stage-row-head"><strong>{index + 1}. {stageName(item.kind, value.mode)}</strong>
          {index > 0 ? <span className="studio-stepper"><button type="button" aria-label={'Five points less for ' + kind.name} onClick={() => share(index, -500)} disabled={item.shareBps <= kind.minShareBps}><Minus size={14} aria-hidden="true" /></button>
            <output aria-live="polite">{item.shareBps / 100}%</output>
            <button type="button" aria-label={'Five points more for ' + kind.name} onClick={() => share(index, 500)} disabled={item.shareBps >= kind.maxShareBps}><Plus size={14} aria-hidden="true" /></button></span>
            : <span>{item.shareBps / 100}% · the rest of the budget</span>}</div>
        {item.kind === 'specialise' && <div className="studio-stage-fields">
          <label htmlFor={`${id}-focus`}>Focus skill<select id={`${id}-focus`} value={item.focus ?? ''} onChange={event => setStages(stages.map(other => other === item ? { ...other, focus: event.target.value as DesignDomain } : other))}>
            {weighted.map(domain => <option key={domain} value={domain}>{DESIGN_SKILL_NAMES[domain]}</option>)}</select></label>
          <label htmlFor={`${id}-strength`}>Strength <output>{item.strengthBps / 100}%</output>
            <input id={`${id}-strength`} type="range" min={0} max={100} step={SPECIALISE_RULES.stepBps / 100} value={item.strengthBps / 100} aria-valuetext={item.strengthBps / 100 + '% strength'}
              onChange={event => setStages(stages.map(other => other === item ? { ...other, strengthBps: Math.round(event.target.valueAsNumber / 5) * 500 } : other))} /></label>
          <p className="model-design-help">Full effect from a 20% share. At full strength the focus gains 5% and needs 15% more examples; other weighted skills lose 2.5%.</p>
        </div>}
        {item.kind === 'align' && <p className="model-design-help">Full effect from a 30% share. Needs 100 reviewed behavior cases.</p>}
      </li>;
    })}</ol>}
    {advanced && stages.length > 1 && <div className="model-customization-options studio-checkpoint-choice" role="group" aria-label="Saved checkpoints">
      <button type="button" aria-pressed={value.run.checkpoints === 'stage-ends'} onClick={() => onChange({ ...value, run: { ...value.run, checkpoints: 'stage-ends' } })}><span>At every stage end</span><small>0.25 CUw for each after the first</small></button>
      <button type="button" aria-pressed={value.run.checkpoints === 'midpoint'} onClick={() => onChange({ ...value, run: { ...value.run, checkpoints: 'midpoint' } })}><span>At 50% and the end</span><small>No extra work</small></button>
    </div>}
  </div>;
}

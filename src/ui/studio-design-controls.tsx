'use client';

import { useId, useMemo } from 'react';
import { LockKeyhole, Minus, Plus } from 'lucide-react';
import type { GameState } from '../contracts/types';
import type { DesignDomain, ModelDesignSpec } from '../contracts/model-design';
import type { StudioStageSpec } from '../contracts/training-studio';
import { CONTENT } from '../content/catalog';
import { MODEL_CUSTOMIZATION_OPTIONS } from '../content/model-customization';
import { CONTEXT_STEPS, HEAD_STEPS, LAYER_STEPS } from '../content/training-studio-architecture';
import { CAUTION_RULES, REINFORCE_RULES, REPLAY_STAGE_RULES, SPECIALISE_RULES, STAGE_KINDS, STAGE_RULES } from '../content/training-studio-curriculum';
import { STAGE_FOUR_RECIPES } from '../content/training-studio-recipes';
import { BRANCH_RULES, CHECKPOINT_SCHEDULES, RUN_PRIORITIES, RUN_PROFILES, RUN_WORKSPACES, runPriority, runProfile, runWorkspace } from '../content/training-studio-run';
import { LEARNING_SCHEDULES } from '../content/training-studio-schedule';
import { branchSource, branchesFrom, branchFeeShareBps, rushRejection } from '../modules/studio-run';
import { branchDraft } from './model-design-draft';
import { hasResearch } from '../modules/research';
import { stageLearnWeight, stageName, topWeightedSkill } from '../modules/studio-curriculum';
import { studioTeacherOptions } from '../modules/studio-teacher';
import { archivedModelReason, modelAvailableForNewWork } from '../modules/model-library';
import { withCaution, withContextK } from '../modules/studio-architecture';
import { DESIGN_SKILL_NAMES } from './model-design-insights';
import { cautionText } from './training-insight-views';

/* The training studio's controls in the designer (docs/MODEL_AND_AI_DESIGN.md section 14): the
 * stepped context window, the caution dial, the network shape and the stage plan. They edit the
 * draft only; the forecast beside them reads the same draft. */

const researchName = (id: string) => CONTENT.research.find(item => item.id === id)?.name ?? id;
const known = (game: GameState, id: string | null | undefined) => !id || hasResearch(game, game.playerCompanyId, id);
const stage = (kind: StudioStageSpec['kind'], shareBps: number, focus: DesignDomain | null = null, strengthBps = 0): StudioStageSpec => ({ kind, shareBps, focus, strengthBps, teacherModelId: null });

/** Context window in steps. The legacy windows keep their names (Standard, Extended, Ultra). */
export function ContextWindowChoices({ game, value, inherited = false, onChange }: { game: GameState; value: ModelDesignSpec; inherited?: boolean; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), selected = CONTEXT_STEPS.find(step => step.tokensK === value.architecture.contextK);
  const legacyName = (tokensK: number) => tokensK === 32 ? MODEL_CUSTOMIZATION_OPTIONS.contextWindow[0].name : tokensK === 128 ? MODEL_CUSTOMIZATION_OPTIONS.contextWindow[1].name : tokensK === 512 ? MODEL_CUSTOMIZATION_OPTIONS.contextWindow[2].name : null;
  const research = (tier: string) => MODEL_CUSTOMIZATION_OPTIONS.contextWindow.find(option => option.value === tier)?.requiredResearch;
  return <div className="model-customization-group" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`}>
    <div className="model-customization-label"><h5 id={`${id}-label`}>Context window</h5>{inherited && <span>Inherited from starting model</span>}</div>
    <div className="model-customization-options studio-context-steps">
      {CONTEXT_STEPS.map(step => {
        // The million-token steps need their own research on top of the ultra tier's.
        const tier = research(step.tier), required = known(game, tier) && step.researchId ? step.researchId : tier, locked = !known(game, required), legacy = legacyName(step.tokensK);
        return <button key={step.tokensK} type="button" disabled={inherited} aria-pressed={value.architecture.contextK === step.tokensK} data-locked={locked}
          aria-label={(legacy ? legacy + ', ' : '') + step.name + ' tokens' + (locked ? ' · Requires ' + researchName(required!) : '')} title={locked ? 'Research needed: ' + researchName(required!) : undefined} onClick={() => onChange(withContextK(value, step.tokensK))}>
          <span>{step.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span>
          {locked ? <small className="model-customization-lock-note">Research needed</small> : legacy && <small>{legacy.replace(' context', '')}</small>}
        </button>;
      })}
    </div>
    <p id={`${id}-help`} className="model-design-help">{selected?.tokensK && selected.tokensK < 32 ? 'A shorter window: cheaper training and serving, weaker long-context and document skills.'
      : selected?.tokensK === 32 ? MODEL_CUSTOMIZATION_OPTIONS.contextWindow[0].description
        : 'A longer window raises long-context and document capacity, and costs evidence, compute, memory and serving.'} 64K and 128K need Extended context. The longer steps need Ultra-long context. The 1M and 2M steps also need their own research.
      {value.architecture.backbone === 'transformer' ? ' A state-space or recurrent backbone pays half of a window\u2019s compute, memory and serving cost.' : value.architecture.backbone === 'hybrid' ? ` This hybrid pays ${(10000 + value.architecture.attentionShareBps) / 200}% of a window\u2019s compute, memory and serving cost.` : ' This backbone pays half of a window\u2019s compute, memory and serving cost.'}
      {' '}Products with Extended context need a 128K window or more{value.architecture.contextK >= 1024 ? '; at 1M they earn a larger long-context bonus.' : '.'}</p>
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
          aria-label={option.name + (locked ? ' · Requires ' + researchName(option.requiredResearch!) : '')} title={locked ? 'Research needed: ' + researchName(option.requiredResearch!) : undefined} onClick={() => onChange(withCaution(value, bps))}>
          <span>{option.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span>
          {locked ? <small className="model-customization-lock-note">Research needed</small> : <small>{bps === 0 ? 'Caution 0%' : (bps > 0 ? '+' : '−') + '100%'}</small>}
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
        aria-label={step.value + ' ' + key + (locked ? ' · Requires ' + researchName(step.researchId!) : '')} title={locked ? 'Research needed: ' + researchName(step.researchId!) : undefined} onClick={() => onChange({ ...value, architecture: { ...value.architecture, [key]: step.value } })}>
        <span>{step.value}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span>{locked && <small className="model-customization-lock-note">Research needed</small>}
      </button>;
    })}</div>
    <p className="model-design-help">{help}</p>
  </div>;
  return <div className="studio-network-shape">
    {group('Layers', 'Depth adds reasoning and coding once compute is plentiful, and costs training compute, serving and response time. 24 is the standard.', LAYER_STEPS, value.architecture.layers, 'layers')}
    {group('Attention heads', 'Width adds documents and long context, and costs compute and training memory. 16 is the standard.', HEAD_STEPS, value.architecture.heads, 'heads')}
  </div>;
}

type Recipe = 'one' | 'specialise' | 'align' | 'both' | 'red-team' | 'replay' | keyof typeof STAGE_FOUR_RECIPES | 'efficient';
function recipeStages(recipe: Recipe, value: ModelDesignSpec): StudioStageSpec[] {
  if (recipe === 'distillation' || recipe === 'reinforced') return STAGE_FOUR_RECIPES[recipe][value.mode].map(item => stage(item.kind, item.shareBps));
  const focus = topWeightedSkill(value.dataMix);
  return recipe === 'one' || recipe === 'efficient' ? [stage('broad', 10000)] : recipe === 'specialise' ? [stage('broad', 7500), stage('specialise', 2500, focus, 5000)]
    : recipe === 'align' ? [stage('broad', 7000), stage('align', 3000)] : recipe === 'red-team' ? [stage('broad', 6500), stage('align', 2500), stage('red-team', 1000)]
      : recipe === 'replay' ? [stage('broad', 7000), stage('replay', 3000, null, 2500)] : [stage('broad', 5500), stage('specialise', 1500, focus, 5000), stage('align', 3000)];
}
const RECIPE_KINDS: Readonly<Record<Exclude<Recipe, 'efficient'>, string>> = { one: '', specialise: 'specialise', align: 'align', both: 'align,specialise', 'red-team': 'align,red-team', replay: 'replay', distillation: 'compress', reinforced: 'red-team,reinforce' };
/** The recipe a stage plan matches by its kinds, or null for a plan edited beyond the recipes. */
const recipeOf = ({ stages, schedule }: ModelDesignSpec['curriculum']): Recipe | null => {
  const kinds = stages.map(item => item.kind).filter(kind => kind !== 'broad').sort().join();
  if (kinds === '' && schedule === 'efficient') return 'efficient';
  return (Object.keys(RECIPE_KINDS) as (keyof typeof RECIPE_KINDS)[]).find(recipe => RECIPE_KINDS[recipe] === kinds) ?? null;
};

function LearningScheduleChoice({ game, value, onChange }: { game: GameState; value: ModelDesignSpec; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), selected = LEARNING_SCHEDULES[value.curriculum.schedule];
  return <div>
    <label className="model-design-detail-choice" htmlFor={`${id}-schedule`}>Learning schedule<select id={`${id}-schedule`} value={selected.id}
      aria-describedby={`${id}-schedule-help`} onChange={event => onChange({ ...value, curriculum: { ...value.curriculum, schedule: event.target.value as ModelDesignSpec['curriculum']['schedule'] } })}>
      {Object.values(LEARNING_SCHEDULES).map(item => <option key={item.id} value={item.id}>{item.name}{item.researchId && !known(game, item.researchId) ? ` · Complete ${researchName(item.researchId)}` : ''}</option>)}
    </select></label>
    <p id={`${id}-schedule-help`} className="model-design-help">{selected.description} {selected.researchId && !known(game, selected.researchId) && `Complete ${researchName(selected.researchId)} to start a run with this schedule.`}</p>
  </div>;
}

function CompressionTeacherChoices({ game, item, onChange }: { game: GameState; item: StudioStageSpec; onChange: (next: StudioStageSpec) => void }) {
  const id = useId(), owner = game.playerCompanyId;
  const options = useMemo(() => studioTeacherOptions(game, owner, CONTENT)
    .filter(teacher => teacher.id === item.teacherModelId || modelAvailableForNewWork(game, owner, teacher.id))
    .map(teacher => ({ ...teacher, reason: archivedModelReason(game, owner, teacher.id) ?? teacher.reason })), [game, owner, item.teacherModelId]);
  const selected = options.find(teacher => teacher.id === item.teacherModelId);
  const research = known(game, 'R13');
  function chooseTeacher(teacherId: string) {
    const teacher = options.find(option => option.id === teacherId);
    const skill = teacher?.skills.find(option => option.domain === item.focus && !option.reason) ?? teacher?.skills.find(option => !option.reason);
    onChange({ ...item, teacherModelId: teacher?.id ?? null, focus: skill?.domain ?? null });
  }
  return <div className="studio-stage-fields studio-compression-teacher">
    <label htmlFor={`${id}-teacher`}>Teacher model<select id={`${id}-teacher`} value={item.teacherModelId ?? ''} onChange={event => chooseTeacher(event.target.value)} aria-describedby={`${id}-teacher-help`}>
      <option value="">No teacher</option>
      {item.teacherModelId && !selected && <option value={item.teacherModelId} disabled>Unavailable model</option>}
      {options.map(teacher => <option key={teacher.id} value={teacher.id} disabled={!research || !!teacher.reason}>{teacher.name}{teacher.reason ? ` · ${teacher.reason}` : ''}</option>)}
    </select></label>
    {selected && <label htmlFor={`${id}-teacher-skill`}>Teacher skill<select id={`${id}-teacher-skill`} value={item.focus ?? ''} disabled={!!selected.reason} onChange={event => onChange({ ...item, focus: event.target.value as DesignDomain })}>
      {!item.focus && <option value="" disabled>Choose a skill</option>}
      {selected.skills.map(skill => <option key={skill.domain} value={skill.domain} disabled={!!skill.reason}>{DESIGN_SKILL_NAMES[skill.domain]} · {skill.reason ?? skill.scoreBps / 100}</option>)}
    </select></label>}
    <p id={`${id}-teacher-help`} className="model-design-help">{!research ? `Complete ${researchName('R13')} to use a teacher.` : selected?.reason ?? (options.some(teacher => !teacher.reason)
      ? 'A teacher uses serving compute just before compression and can improve the chosen skill.'
      : 'Evaluate one of your models whose weights you can redistribute to use it as a teacher.')}</p>
  </div>;
}

/** When the run saves model versions: at 50% and the end, at every stage end, or every 10%. */
export function CheckpointChoices({ game, value, onChange }: { game: GameState; value: ModelDesignSpec; onChange: (next: ModelDesignSpec) => void }) {
  const staged = value.curriculum.stages.length > 1;
  return <div className="model-customization-options studio-checkpoint-choice" role="group" aria-label="Saved checkpoints">
    {CHECKPOINT_SCHEDULES.filter(item => staged || item.id !== 'stage-ends').map(item => {
      const locked = !known(game, item.researchId);
      return <button key={item.id} type="button" aria-pressed={value.run.checkpoints === item.id} data-locked={locked}
        aria-label={item.name + (locked ? ' · Requires ' + researchName(item.researchId!) : '')} onClick={() => onChange({ ...value, run: { ...value.run, checkpoints: item.id } })}>
        <span>{item.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span><small>{locked ? 'Research needed' : item.description}</small>
      </button>;
    })}
  </div>;
}

/** The stage plan: a recipe in the simple view; every share, focus and strength in the advanced view. */
export function StagePlanEditor({ game, value, advanced, onChange }: { game: GameState; value: ModelDesignSpec; advanced: boolean; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), stages = value.curriculum.stages, staged = known(game, 'T1');
  const weighted = (Object.keys(value.dataMix) as DesignDomain[]).filter(domain => value.dataMix[domain] > 0);
  const setStages = (next: StudioStageSpec[], schedule = value.curriculum.schedule) => onChange({ ...value, curriculum: { ...value.curriculum, stages: next, schedule },
    run: next.length === 1 && value.run.checkpoints === 'stage-ends' ? { ...value.run, checkpoints: 'midpoint' } : value.run.checkpoints === 'midpoint' && stages.length === 1 && next.length > 1 ? { ...value.run, checkpoints: 'stage-ends' } : value.run });
  const recipes: readonly { id: Recipe; name: string; note: string; research: string }[] = [
    { id: 'one', name: 'One stage', note: `${stageName('broad', value.mode)} only`, research: '' },
    { id: 'specialise', name: 'Specialize', note: 'Push the top skill', research: 'T1' },
    { id: 'align', name: 'Align', note: 'Finish reliability and style', research: 'T1' },
    { id: 'both', name: 'Specialize and align', note: 'Three stages', research: 'T1' },
    { id: 'red-team', name: 'Align and red-team', note: 'Fewer unsafe answers', research: 'T10' },
    ...(value.mode === 'adaptation' ? [{ id: 'replay' as const, name: 'Replay', note: 'Keep old skills', research: 'T9' }] : []),
    { id: 'distillation', name: 'Distillation', note: 'Smaller, cheaper model', research: 'T8' },
    { id: 'reinforced', name: 'Reinforced', note: 'Reward completed tasks and red-team', research: 'T7' },
    { id: 'efficient', name: 'Efficient', note: 'More learning from the budget', research: 'T14' },
  ];
  const current = recipeOf(value.curriculum);
  const availableStages = STAGE_KINDS.filter(kind => kind.id !== 'broad' && kind.modes.includes(value.mode) && !stages.some(item => item.kind === kind.id));
  const addStage = (kind: typeof STAGE_KINDS[number]) => {
    const next = [{ ...stages[0], shareBps: stages[0].shareBps - kind.minShareBps }, ...stages.slice(1)];
    const compress = next.findIndex(item => item.kind === 'compress');
    const initial = recipeStages(kind.id === 'specialise' || kind.id === 'replay' ? kind.id : 'one', value).find(item => item.kind === kind.id);
    next.splice(compress < 0 ? next.length : compress, 0, stage(kind.id, kind.minShareBps, initial?.focus, initial?.strengthBps));
    setStages(next);
  };
  const removeStage = (item: StudioStageSpec) => setStages([{ ...stages[0], shareBps: stages[0].shareBps + item.shareBps }, ...stages.slice(1).filter(other => other !== item)]);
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
        const candidate = recipeStages(recipe.id, value);
        const missing = [...new Set([...(candidate.length > 1 ? ['T1'] : []), recipe.research,
          ...candidate.map(item => STAGE_KINDS.find(kind => kind.id === item.kind)?.researchId ?? '')])].filter(item => !known(game, item)), locked = missing.length > 0;
        const added = recipe.id === 'distillation' || recipe.id === 'reinforced' || recipe.id === 'efficient';
        const schedule = recipe.id === 'efficient' ? 'efficient' : recipe.id === 'one' && current === 'efficient' ? 'even' : value.curriculum.schedule;
        return <button key={recipe.id} type="button" aria-pressed={current === recipe.id} data-locked={locked}
          aria-label={recipe.name + ' stage plan' + (locked ? ' · Requires ' + missing.map(researchName).join(' and ') : '')} onClick={() => setStages(candidate, schedule)}>
          <span>{recipe.name}{locked && <LockKeyhole size={12} aria-hidden="true" />}</span><small>{locked ? added ? `Complete ${missing.map(researchName).join(' and ')}` : 'Research needed' : recipe.note}</small>
        </button>;
      })}
    </div>
    <p className="model-design-help">Specialize spends part of the budget pushing one skill past the mix; the other skills fall a little. Align finishes the model: reliability and its top skill rise, and its response style is earned there, but only 35% of its compute builds skills. Red-team attacks the model: fewer unsafe answers, a few more unnecessary refusals.{value.mode === 'adaptation' ? ' Replay rehearses old skills so a new focus wears them down less.' : ''} Each extra stage adds 5% to the setup fee.</p>
    {!staged && <p className="model-customization-unlock">Research needed for more than one stage: {researchName('T1')}.</p>}
    {advanced && <ol className="studio-stage-rows" aria-label="Stage settings">{stages.map((item, index) => {
      const kind = STAGE_KINDS.find(definition => definition.id === item.kind)!;
      return <li key={item.kind}>
        <div className="studio-stage-row-head"><strong>{index + 1}. {stageName(item.kind, value.mode)}</strong>
          {index > 0 ? <span className="studio-stepper"><button type="button" aria-label={'Five points less for ' + kind.name} onClick={() => share(index, -500)} disabled={item.shareBps <= kind.minShareBps}><Minus size={14} aria-hidden="true" /></button>
            <output aria-live="polite">{item.shareBps / 100}%</output>
            <button type="button" aria-label={'Five points more for ' + kind.name} onClick={() => share(index, 500)} disabled={item.shareBps >= kind.maxShareBps || stages[0].shareBps <= STAGE_RULES.minShareBps}><Plus size={14} aria-hidden="true" /></button></span>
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
        {item.kind === 'red-team' && <p className="model-design-help">Full effect from a 15% share: unsafe answers fall by 40% and unnecessary refusals rise by 15%. Only 30% of its compute builds skills. Needs a paid policy boundary report on one of your models and 100 policy contrast pairs; the finished model needs its own passing policy report before customers use it.</p>}
        {item.kind === 'replay' && <div className="studio-stage-fields">
          <label htmlFor={`${id}-replay`}>Replay strength <output>{item.strengthBps / 100}%</output>
            <input id={`${id}-replay`} type="range" min={0} max={REPLAY_STAGE_RULES.maxStrengthBps / 100} step={REPLAY_STAGE_RULES.stepBps / 100} value={item.strengthBps / 100} aria-valuetext={item.strengthBps / 100 + '% replay'}
              onChange={event => setStages(stages.map(other => other === item ? { ...other, strengthBps: Math.round(event.target.valueAsNumber / 5) * 500 } : other))} /></label>
          <p className="model-design-help">At 25% a falling skill loses an eighth of the gap instead of a quarter; at 50% it keeps its score. Only {stageLearnWeight(item) / 100}% of this stage’s compute builds skills. Needs a paid Expanded capabilities report on the starting model.</p>
        </div>}
        {item.kind === 'reinforce' && <p className="model-design-help">{kind.description} Prepare reasoning or tool-use examples with a positive training weight for that skill, along with {REINFORCE_RULES.requiredBehaviorUnits} reviewed behavior cases.</p>}
        {item.kind === 'compress' && <><p className="model-design-help">{kind.description}</p><CompressionTeacherChoices game={game} item={item}
          onChange={next => setStages(stages.map(other => other === item ? next : other))} /></>}
        {index > 0 && <div className="model-design-draft-tools"><button type="button" aria-label={`Remove ${kind.name} stage`} onClick={() => removeStage(item)}>Remove stage</button></div>}
      </li>;
    })}</ol>}
    {advanced && <label className="model-design-detail-choice" htmlFor={`${id}-add-stage`}>Add stage<select id={`${id}-add-stage`} value="" onChange={event => {
      const kind = availableStages.find(option => option.id === event.target.value); if (kind) addStage(kind);
    }}>
      <option value="">{stages.length >= STAGE_RULES.maxStages ? 'Maximum stages reached' : 'Choose a stage'}</option>
      {availableStages.map(kind => {
        const missing = [!staged ? 'T1' : null, known(game, kind.researchId) ? null : kind.researchId].filter((item): item is string => !!item);
        return <option key={kind.id} value={kind.id} disabled={stages.length >= STAGE_RULES.maxStages || stages[0].shareBps < STAGE_RULES.minShareBps + kind.minShareBps}>{kind.name}{missing.length ? ` · Complete ${[...new Set(missing)].map(researchName).join(' and ')}` : ''}</option>;
      })}
    </select></label>}
    {advanced && stages.length > 1 && <CheckpointChoices game={game} value={value} onChange={onChange} />}
    <LearningScheduleChoice game={game} value={value} onChange={onChange} />
  </div>;
}

/** The run choices in words, for the simple view and summaries. */
export function runSummary(spec: ModelDesignSpec): string {
  return [`${runProfile(spec.run.profile).name} profile`, `${runWorkspace(spec.run.workspace).name.toLowerCase()} workspace`,
    `checkpoints ${CHECKPOINT_SCHEDULES.find(item => item.id === spec.run.checkpoints)!.name.toLowerCase()}`, `${runPriority(spec.run.priority).name.toLowerCase()} priority`,
    ...(spec.run.branch ? ['branch from this checkpoint'] : [])].join(' · ');
}

/** Layer 4, Run (docs/MODEL_AND_AI_DESIGN.md sections 7 and 14.3): the risk profile, the training
 * workspace, when versions are saved, the priority, and a branch from a saved checkpoint. The simple
 * view shows the template's choices in one line; the advanced view every control. */
export function RunChoices({ game, value, baseModelId, advanced, onChange }: { game: GameState; value: ModelDesignSpec; baseModelId: string; advanced: boolean; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), setRun = (patch: Partial<ModelDesignSpec['run']>) => onChange({ ...value, run: { ...value.run, ...patch } });
  const source = value.mode === 'adaptation' ? branchSource(game, baseModelId) : undefined;
  const branchUses = source ? branchesFrom(game, baseModelId, game.playerCompanyId) : 0;
  const rushProblem = rushRejection(game, game.playerCompanyId);
  const group = <T extends string>(key: string, label: string, help: string, items: readonly { id: T; name: string; description: string; researchId?: string | null }[], current: T, choose: (item: T) => void, blocked?: (item: T) => string | undefined) =>
    <div className="model-customization-group" role="group" aria-labelledby={`${id}-${key}`}>
      <div className="model-customization-label"><h5 id={`${id}-${key}`}>{label}</h5></div>
      <div className="model-customization-options studio-run-options">{items.map(item => {
        const locked = !known(game, item.researchId), reason = item.id !== current ? blocked?.(item.id) : undefined;
        return <button key={item.id} type="button" aria-pressed={current === item.id} data-locked={locked || !!reason}
          aria-label={item.name + (locked ? ' · Requires ' + researchName(item.researchId!) : reason ? ' · ' + reason : '')} onClick={() => choose(item.id)}>
          <span>{item.name}{(locked || reason) && <LockKeyhole size={12} aria-hidden="true" />}</span><small>{locked ? 'Research needed' : reason ? reason.split(/[.:]/)[0] : item.description}</small>
        </button>;
      })}</div>
      <p className="model-design-help">{help}</p>
    </div>;
  return <section className="studio-run-choices" aria-labelledby={`${id}-title`}>
    <h5 id={`${id}-title`} className="visually-hidden">Run choices</h5>
    <p className="studio-run-summary"><strong>{runSummary(value)}</strong></p>
    {!advanced ? <p className="model-design-help">Templates use the balanced profile, the standard workspace and normal priority. Switch to Advanced to take a chance on a higher result, trade memory for time, save more checkpoints, rush the run{source ? ' or branch from this checkpoint' : ''}.</p> : <>
      {group('profile', 'Risk profile', 'Ambitious aims higher for more weeks; stable pays a little more work for a predictable result. The result is fixed when the run starts: renaming or re-queuing cannot change it.',
        RUN_PROFILES, value.run.profile, profile => setRun({ profile }))}
      {group('workspace', 'Training workspace', 'Memory against time. Scores do not change.', RUN_WORKSPACES, value.run.workspace, workspace => setRun({ workspace }))}
      <div className="model-customization-group" role="group" aria-labelledby={`${id}-checkpoints`}>
        <div className="model-customization-label"><h5 id={`${id}-checkpoints`}>Saved checkpoints</h5></div>
        <CheckpointChoices game={game} value={value} onChange={onChange} />
        <p className="model-design-help">More saved versions let you test, release or branch sooner, for a little extra work.</p>
      </div>
      {group('priority', 'Priority', 'Rush goes ahead of your evaluations, data preparation and other runs. Customers and deployments are still served first. One rushed run at a time.',
        RUN_PRIORITIES, value.run.priority, priority => setRun({ priority }), priority => priority === 'rush' ? rushProblem : undefined)}
      {value.run.priority === 'rush' && rushProblem && <p className="model-customization-unlock">{rushProblem}</p>}
      {source && <div className="model-customization-group" role="group" aria-labelledby={`${id}-branch`}>
        <div className="model-customization-label"><h5 id={`${id}-branch`}>Branch</h5><span>{branchUses} of {BRANCH_RULES.maxBranchesPerCheckpoint} discounted branches used</span></div>
        <div className="model-customization-options studio-run-options">
          <button type="button" aria-pressed={!value.run.branch} onClick={() => setRun({ branch: false })}><span>Improve as usual</span><small>Full setup fee</small></button>
          <button type="button" aria-pressed={value.run.branch} data-locked={branchUses >= BRANCH_RULES.maxBranchesPerCheckpoint}
            onClick={() => onChange(value.run.branch ? value : branchDraft(game, value, baseModelId))}>
            <span>Branch from this checkpoint</span><small>{branchFeeShareBps(10000 - source.atBps) / 100}% of the setup fee</small></button>
        </div>
        <p className="model-design-help">This version was saved at {source.atBps / 100}% of its run. A branch starts with the stages and budget that were left, which you can change, and pays that share of the setup fee (at least {BRANCH_RULES.minimumFeeShareBps / 100}%). It keeps the run’s datasets.</p>
      </div>}
    </>}
  </section>;
}

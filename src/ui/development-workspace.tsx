'use client';

import { useEffect, useId } from 'react';
import { Check, Compass, GitBranch, Route } from 'lucide-react';
import type { GameState, ModelVersion } from '../contracts/types';
import type { DevelopmentGoal } from '../persistence/model-workspace';
import { isDevelopmentGoal } from '../persistence/model-workspace';
import { CONTENT } from '../content/catalog';
import { hasResearch } from '../modules/research';
import { pinDevelopmentGoal } from '../modules/development-projects';
import { useModelWorkspace } from './model-workspace-context';
import { useStudioTaskActions } from './studio-interaction-context';
import { MODEL_DESIGN_PURPOSES } from './model-design-draft';
import { BRIEF_GOAL_NAMES, SYSTEMS_GOAL_NAMES, developmentGoalChecks, developmentGoalName, developmentGoalResearch } from './development-goals';
import { SLOT_DEFINITIONS, SLOT_IDS } from '../content/slots';
import { isRetiredSlot } from '../contracts/fleet';

export function DevelopmentWorkspaceHeader({ game, mode, canAct, onManual, onDelegate }: {
  game: GameState; mode: 'manual' | 'delegated'; canAct: boolean; onManual?: () => void; onDelegate?: () => void;
}) {
  return <section className="development-workspace-header" aria-label="Develop a model">
    <div className="development-workspace-heading"><h3>Project setup</h3>
      <div className="development-workspace-mode" role="group" aria-label="Development workflow">
        <button type="button" aria-pressed={mode === 'manual'} disabled={!canAct || mode !== 'manual' && !onManual} onClick={onManual}><GitBranch size={16} aria-hidden="true" />Manual</button>
        <button type="button" aria-pressed={mode === 'delegated'} disabled={!canAct || mode !== 'delegated' && !onDelegate} onClick={onDelegate}><Route size={16} aria-hidden="true" />Delegated</button>
      </div>
    </div>
    <p className="small-note">{mode === 'manual' ? 'Choose each step, or delegate this project to your team.' : 'Your team prepares, trains and evaluates within your budget and deadline.'}</p>
    <DevelopmentObjectiveChoice game={game} canAct={canAct} />
  </section>;
}

/** The project objective: what the model is for. It guides research suggestions and success
 * checks; it does not change model settings. */
export function DevelopmentObjectiveChoice({ game, canAct, showSummary = true }: { game: GameState; canAct: boolean; showSummary?: boolean }) {
  const id = useId(), workspace = useModelWorkspace();
  const goal = workspace?.developmentGoal;
  useEffect(() => {
    if (workspace?.ready && goal?.kind === 'renewable-brief' && !goal.terms) {
      const pinned = pinDevelopmentGoal(game, goal); if (pinned) workspace.setDevelopmentGoal(pinned);
    }
  }, [game, goal, workspace?.ready, workspace?.setDevelopmentGoal]);
  return <div className="development-objective-choice">
    <label className="development-goal-selector" htmlFor={id + '-goal'}><span><Compass size={16} aria-hidden="true" />Project objective</span><select id={id + '-goal'} aria-label="Project objective" aria-describedby={id + '-goal-help'} value={goal ? goal.kind + ':' + goal.id : ''} disabled={!canAct || !workspace?.ready} onChange={event => {
      if (!event.target.value) { workspace?.setDevelopmentGoal(null); return; }
      const [kind, goalId] = event.target.value.split(':'); const next = { kind, id: goalId };
      if (isDevelopmentGoal(next)) workspace?.setDevelopmentGoal(pinDevelopmentGoal(game, next) ?? next);
    }}><option value="">Open exploration</option>
      <optgroup label="General objectives">{MODEL_DESIGN_PURPOSES.map(item => <option key={item.id} value={'purpose:' + item.id}>{item.name}</option>)}</optgroup>
      <optgroup label="Systems challenges">{Object.entries(SYSTEMS_GOAL_NAMES).map(([key, name]) => <option key={key} value={'system-challenge:' + key}>{name}</option>)}</optgroup>
      <optgroup label="Renewable customer briefs">{Object.entries(BRIEF_GOAL_NAMES).map(([key, name]) => <option key={key} value={'renewable-brief:' + key}>{name}</option>)}</optgroup>
      {goal?.kind === 'slot-fit' && isRetiredSlot(goal.id) && <option value={'slot-fit:' + goal.id} disabled>Retired objective · {SLOT_DEFINITIONS[goal.id].name}</option>}
      <optgroup label="Model slots">{SLOT_IDS.filter(slotId => !isRetiredSlot(slotId)).map(slotId => <option key={slotId} value={'slot-fit:' + slotId}>Fit for {SLOT_DEFINITIONS[slotId].name.toLowerCase()}</option>)}</optgroup>
    </select></label>
    <p id={id + '-goal-help'} className="small-note development-objective-help">Guides research suggestions and success checks. Apply a template separately to change model settings.</p>
    {showSummary && goal && <DevelopmentGoalSummary game={game} goal={goal} compact />}
  </div>;
}

export function DevelopmentGoalSummary({ game, goal, model, projected = false, compact = false }: {
  game: GameState; goal?: DevelopmentGoal | null; model?: ModelVersion; projected?: boolean; compact?: boolean;
}) {
  const workspace = useModelWorkspace(), actions = useStudioTaskActions();
  const current = goal === undefined ? workspace?.developmentGoal : goal;
  if (!current) return null;
  const view = developmentGoalChecks(game, current, model);
  const missingResearch = developmentGoalResearch(current).filter(id => !hasResearch(game, game.playerCompanyId, id));
  const checks = view.checks;
  return <section className={'development-goal-summary' + (compact ? ' is-compact' : '')} aria-label="Development objective and requirements">
    <header><strong>{developmentGoalName(current)}</strong>{checks.length > 0 && <span>{checks.filter(item => item.passed).length} / {checks.length} challenge workloads {projected ? 'forecast to pass' : 'met by this model'}</span>}</header>
    {!compact && <p>{view.description}</p>}
    {current.kind === 'renewable-brief' && current.terms && <p className="small-note"><strong>Pinned customer: {current.terms.client}</strong> · Offer Week {current.terms.opensWeek}–{current.terms.acceptUntilWeek}.{game.week + 1 > current.terms.acceptUntilWeek ? ' This offer has closed; the saved project keeps its original requirements.' : ' These requirements stay with this project.'}</p>}
    {checks.length > 0 ? <ul className="development-goal-checks">{checks.map((check, index) => <li key={index} data-met={check.passed}><span aria-hidden="true">{check.passed ? '✓' : '○'}</span><div><strong>{check.title}</strong><span>{check.requirementText}</span><small>{check.measurementText}</small></div></li>)}</ul>
      : !compact && view.requirements.length > 0 && <p className="small-note">{view.requirements.join(' · ')}</p>}
    {!compact && current.kind === 'renewable-brief' && checks.length > 0 && <div className="development-customer-requirements"><p className="small-note"><strong>{current.terms ? 'Pinned customer terms:' : 'Current customer terms:'}</strong> {view.requirements.join(' · ')}.</p><p className="small-note">{view.customerMissing.length ? 'Still needed for this customer: ' + view.customerMissing.join(', ') + '.' : 'The model meets this customer’s operating thresholds. A passing paid challenge, rights and serving capacity are also required.'}</p></div>}
    {projected && checks.length > 0 && <p className="small-note">Forecast only. A paid test on the completed model is still required; customer delivery also needs capacity and valid model rights.</p>}
    <div className="development-goal-links"><a href={view.destination}>{view.destinationLabel}</a>{missingResearch.length > 0 && actions?.openResearch
      ? <button type="button" className="training-text-action" onClick={() => actions.openResearch?.(missingResearch[0])}>Explore {CONTENT.research.find(item => item.id === missingResearch[0])?.name ?? missingResearch[0]}</button>
      : missingResearch.length === 0 && <span><Check size={14} aria-hidden="true" />Suggested research path complete</span>}</div>
  </section>;
}

export function DevelopForGoalButton({ goal, label = 'Develop for this target', canAct = true }: { goal: DevelopmentGoal; label?: string; canAct?: boolean }) {
  const workspace = useModelWorkspace(), actions = useStudioTaskActions();
  const select = () => { workspace?.setDevelopmentGoal(goal); actions?.openModelDesigner?.(); };
  return actions?.openModelDesigner ? <button type="button" className="training-text-action" disabled={!canAct || !!workspace && !workspace.ready} onClick={select}>{label}</button>
    : <a href="#lab-projects" onClick={() => workspace?.setDevelopmentGoal(goal)}>{label}</a>;
}

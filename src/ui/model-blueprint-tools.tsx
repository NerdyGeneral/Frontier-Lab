'use client';

import { useState } from 'react';
import type { EvaluationSuiteId } from '../contracts/types';
import type { DevelopmentTrainingOrder } from '../contracts/development-plans';
import type { ModelBlueprint } from '../persistence/model-workspace';
import { useModelWorkspace } from './model-workspace-context';

/** Saved plans as one small menu: save the current plan, then load or delete any saved one.
 * Loading only changes the draft; nothing is spent. */
export function SavedPlansMenu({ training, suiteId, canAct, onLoad }: {
  training: DevelopmentTrainingOrder | null; suiteId?: EvaluationSuiteId; canAct: boolean; onLoad: (blueprint: ModelBlueprint) => void;
}) {
  const workspace = useModelWorkspace();
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  if (!workspace) return null;
  const ready = canAct && workspace.ready;
  return <details className="develop-plans-menu">
    <summary>Saved plans{workspace.blueprints.length ? ` (${workspace.blueprints.length})` : ''}</summary>
    <div className="develop-plans-menu-body">
      <p className="small-note">{!workspace.ready ? 'Opening model drafts…' : workspace.notice || (workspace.persistent ? 'Your draft is saved in this browser for this lab.' : 'Your draft is kept in this tab.')} Saving an existing name updates that plan.</p>
      <div className="develop-plans-save"><label>Plan name<input value={name} maxLength={48} disabled={!ready} placeholder={training?.modelDesign?.name || 'Name this plan'} onChange={event => setName(event.target.value)} /></label>
        <button type="button" disabled={!ready || !training} onClick={() => { if (!training) return; const title = name.trim() || training.modelDesign?.name || ''; const error = workspace.saveBlueprint(title, training, suiteId); setMessage(error || `Saved “${title}”.`); }}>Save current plan</button></div>
      {workspace.blueprints.length > 0 ? <ul className="develop-plans-list" aria-label="Saved plans">{workspace.blueprints.map(blueprint => <li key={blueprint.id}>
        <span>{blueprint.name}</span>
        <button type="button" disabled={!ready} onClick={event => { workspace.setDevelopmentGoal(blueprint.objective ?? null); onLoad(structuredClone(blueprint)); setName(blueprint.name); setMessage(`Loaded “${blueprint.name}” with its saved objective. Review current requirements before starting.`); event.currentTarget.closest('details')?.removeAttribute('open'); }}>Load</button>
        {workspace.deleteBlueprint && <button type="button" disabled={!ready} aria-label={`Delete ${blueprint.name}`} onClick={() => { const error = workspace.deleteBlueprint!(blueprint.id); setMessage(error || `Deleted “${blueprint.name}”.`); }}>Delete</button>}
      </li>)}</ul> : <p className="small-note">No saved plans yet.</p>}
      {message && <p className="small-note" role="status">{message}</p>}
    </div>
  </details>;
}

export function ModelBlueprintTools({ training, suiteId, canAct, onLoad, onDelegate, onEdit }: {
  training: DevelopmentTrainingOrder | null; suiteId?: EvaluationSuiteId; canAct: boolean;
  onLoad: (blueprint: ModelBlueprint) => void; onDelegate?: () => void; onEdit?: () => void;
}) {
  const workspace = useModelWorkspace();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState('');
  const [message, setMessage] = useState('');
  if (!workspace) return null;
  const selectedBlueprint = workspace.blueprints.find(b => b.id === selected);
  return <section className="model-blueprint-tools" aria-label="Model drafts and blueprints">
    <div className="model-blueprint-status"><p className="small-note" role="status">{!workspace.ready ? 'Opening model drafts…' : workspace.notice || (workspace.persistent ? 'Draft saved in this browser for this lab.' : 'Draft kept in this tab.')}</p>
      {onDelegate && <button type="button" className="training-text-action" onClick={onDelegate} disabled={!canAct || !training}>Delegate this design</button>}
      {onEdit && <button type="button" className="training-text-action" onClick={onEdit} disabled={!canAct || !training}>Edit in training workbench</button>}
    </div>
    <section className="model-blueprint-library" aria-label="Named blueprints"><h3>Named blueprints{workspace.blueprints.length ? ` (${workspace.blueprints.length})` : ''}</h3>
      <p className="small-note">Keep alternative plans in this lab. Saving an existing name updates that blueprint. Loading only changes your draft; it spends nothing.</p>
      <div className="model-blueprint-row"><label>Blueprint name<input value={name} maxLength={48} disabled={!canAct || !workspace.ready} placeholder={training?.modelDesign?.name || 'Name this plan'} onChange={e => setName(e.target.value)} /></label>
        <button type="button" disabled={!canAct || !workspace.ready || !training} onClick={() => { if (!training) return; const title = name.trim() || training.modelDesign?.name || ''; const error = workspace.saveBlueprint(title, training, suiteId); setMessage(error || `Saved “${title}”.`); }}>Save blueprint</button></div>
      {workspace.blueprints.length > 0 && <div className="model-blueprint-row"><label>Saved blueprint<select value={selected} onChange={e => setSelected(e.target.value)}><option value="">Choose a blueprint</option>{workspace.blueprints.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <button type="button" disabled={!canAct || !selectedBlueprint} onClick={() => { if (!selectedBlueprint) return; workspace.setDevelopmentGoal(selectedBlueprint.objective ?? null); onLoad(structuredClone(selectedBlueprint)); setName(selectedBlueprint.name); setMessage(`Loaded “${selectedBlueprint.name}” with its saved objective. Review current requirements before starting.`); }}>Load blueprint</button></div>}
      {message && <p className="small-note" role="status">{message}</p>}
    </section>
  </section>;
}

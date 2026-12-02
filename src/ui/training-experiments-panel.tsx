'use client';

import { formatWorkPoints } from '../modules/workforce-points';
import { useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CONTENT } from '../content/catalog';
import { TRAINING_PROFILES, TRAINING_RECIPES } from '../content/wave2-lab';
import type { CapabilityDomain, GameState } from '../contracts/types';
import { canonicalStateHash } from '../core/canonical';
import { formatMoney, formatUnits, previewCommand } from '../core/index';
import { getCorpusEvidence, getTrainingPreview } from '../modules/lab-planner';
import type { TrainingOptions, TrainingPreview } from '../modules/lab-planner';
import { inheritedModelRights } from '../modules/model-runtime';
import { Metric, Metrics } from './components';
import { ReplayReceiptDetails } from './replay-training-controls';
import { TrainingCurriculumDetails } from './training-curriculum-controls';
import { TrainingTaskViews } from './training-task-views';

const LABELS: Record<CapabilityDomain, string> = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use' };
const range = (low: number, high: number) => low === high ? String(low / 100) : `${low / 100}–${high / 100}`;
interface Draft { id: number; key: string; options: TrainingOptions }
interface ComparedDraft extends Draft {
  preview: TrainingPreview | null;
  reason: string | null;
  rights: { hosted: boolean; weights: boolean } | null;
  available: boolean;
}

function retentionLabel(options: TrainingOptions): string {
  if (options.curriculum) return `${options.curriculum.tracks.map(track => LABELS[track.domain]).join(' + ')} · ${options.curriculum.shareBps / 100}% replay`;
  if (options.replay) return `${LABELS[options.replay.domain]} · ${options.replay.shareBps / 100}% replay`;
  return 'Ordinary updates';
}

function compareDraft(game: GameState, draft: Draft): ComparedDraft {
  const { options } = draft;
  const packetIds = options.packetIds?.length ? options.packetIds : [options.packetId];
  const retainedCorpora = options.curriculum?.tracks.map(track => track.packetIds) ?? (options.replay ? [options.replay.packetIds] : []);
  const allIds = [...packetIds, ...retainedCorpora.flat()];
  const base = game.slices.models.versions[options.baseModelId];
  const teacher = options.teacherModelId ? game.slices.models.versions[options.teacherModelId] : undefined;
  const available = !!base && base.companyId === game.playerCompanyId
    && allIds.every(id => !!game.slices.data.packets[id]) && (!options.teacherModelId || !!teacher);
  if (!available) return { ...draft, preview: null, reason: 'This plan uses a model or dataset that is no longer available.', rights: null, available: false };
  const preview = getTrainingPreview(game, game.playerCompanyId, options, CONTENT);
  const admission = previewCommand(game, { kind: 'start_training', ...options }, CONTENT);
  const rights = [inheritedModelRights(game, base.id, CONTENT), preview.corpus.rights,
    ...retainedCorpora.map(ids => getCorpusEvidence(game, game.playerCompanyId, ids).rights),
    ...(teacher ? [inheritedModelRights(game, teacher.id, CONTENT)] : [])];
  const retentionReady = (!options.replay || !!preview.replay) && (!options.curriculum || !!preview.curriculum);
  return { ...draft, preview: retentionReady ? preview : null, available: true, reason: admission.reason?.message ?? preview.reason?.message ?? null,
    rights: retainedCorpora.some(ids => !ids.length) ? null : { hosted: rights.every(item => item.hosted), weights: rights.every(item => item.weights) } };
}

export function TrainingExperimentsPanel({ game, choices, canAct, onUse }: {
  game: GameState;
  choices: TrainingOptions | null;
  canAct: boolean;
  onUse: (options: TrainingOptions) => void;
}) {
  const id = useId(), [selectedId, setSelectedId] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const nextId = useRef(1);
  const currentKey = choices ? canonicalStateHash(choices) : null;
  const alreadyCaptured = drafts.some(draft => draft.key === currentKey);
  const comparisons = useMemo(() => drafts.map(draft => compareDraft(game, draft)), [game, drafts]);
  const selected = comparisons.find(draft => draft.id === selectedId) ?? comparisons[0];
  const capture = () => {
    if (!choices || drafts.length >= 3 || alreadyCaptured) return;
    const capturedId = nextId.current++;
    setDrafts([...drafts, { id: capturedId, key: canonicalStateHash(choices), options: structuredClone(choices) }]);
    setSelectedId(capturedId);
  };
  const row = (label: string, value: (draft: ComparedDraft) => ReactNode) => <tr key={label}><th scope="row">{label}</th>{comparisons.map(draft => <td key={draft.id}>{value(draft)}</td>)}</tr>;
  const table = (caption: string, rows: ReactNode) => <div className="table-scroll"><table className="compact-table"><caption>{caption}</caption><thead><tr><th>Training choice</th>{comparisons.map(draft => <th key={draft.id}>Design {draft.id}</th>)}</tr></thead><tbody>{rows}</tbody></table></div>;
  return <section className="training-experiment-workspace" aria-label="Compare training experiments">
      <p className="small-note">Compare up to three plans without spending resources. Change the draft to add another; captured plans stay until this lab is closed or reloaded.</p>
      <button type="button" onClick={capture} disabled={!choices || drafts.length >= 3 || alreadyCaptured}>Add current plan</button>
      {alreadyCaptured && <p className="small-note">This plan is already in the comparison. Change a training choice to add another.</p>}
      {drafts.length >= 3 && <p className="small-note">Remove a design below to make room for another.</p>}
      {selected && <>
        <div className="training-experiment-selector"><label htmlFor={id + '-design'}>Inspect saved plan<select id={id + '-design'} value={selected.id} onChange={event => setSelectedId(Number(event.target.value))}>{comparisons.map(draft => <option key={draft.id} value={draft.id}>Design {draft.id} · {TRAINING_RECIPES.find(recipe => recipe.id === (draft.options.recipeId ?? CONTENT.firstTraining.id))?.name ?? 'Training'}</option>)}</select></label>
          <div className="guide-actions"><button type="button" disabled={!canAct || !selected.available} onClick={() => onUse(structuredClone(selected.options))}>Use design {selected.id}</button><button type="button" onClick={() => setDrafts(current => current.filter(item => item.id !== selected.id))}>Remove design {selected.id}</button></div>
        </div>
        {selected.reason && <p className="bottleneck" role="status">{selected.reason}</p>}
        <TrainingTaskViews label="Training comparison views" items={[
          { id: 'skills', label: 'Skills', content: <>{table('Compared training designs · current estimates', <>
            {(Object.keys(LABELS) as CapabilityDomain[]).map(domain => row(LABELS[domain], draft => draft.preview ? range(draft.preview.capabilityRange.minimum[domain], draft.preview.capabilityRange.maximum[domain]) : '—'))}
            {row('Reliability', draft => draft.preview ? range(draft.preview.reliabilityRange.minimum, draft.preview.reliabilityRange.maximum) : '—')}
            {row('Ready to start', draft => draft.reason ? 'Blocked · inspect plan' : 'Ready')}
          </>)}<p className="small-note">Forecast only. Test each completed model before release; evaluation is a separate paid project.</p></> },
          { id: 'resources', label: 'Resources', content: <>{table('Resources and rights by saved design', <>
          {row('Update work', draft => draft.preview ? `${formatUnits(draft.preview.workCUw)} CUw` : '—')}
          {row('Checkpoint work', draft => draft.preview ? `${formatUnits(draft.preview.checkpointOverheadWork)} CUw` : '—')}
          {row('Connected memory needed', draft => draft.preview ? `${formatUnits(draft.preview.memoryMU)} MU` : '—')}
          {row('Research preparation', draft => draft.preview ? `${formatWorkPoints(draft.preview.preparationStaff)} points` : '—')}
          {row('Recipe fee', draft => draft.preview ? formatMoney(draft.preview.feeCents) : '—')}
          {row('Hosted use', draft => draft.rights ? draft.rights.hosted ? 'Allowed' : 'Unavailable' : '—')}
          {row('Weight distribution', draft => draft.rights ? draft.rights.weights ? 'Allowed' : 'Unavailable' : '—')}
          </>)}<p className="small-note">Work measures training progress. Physical GPU use depends on hardware; rent, salaries, facilities, teacher generation and later tests cost extra. Other projects share capacity.</p></> },
          { id: 'plan', label: 'Plan details', content: <>
            <h4>Design {selected.id} · {retentionLabel(selected.options)}</h4>
            <p className="small-note">Base: {game.slices.models.versions[selected.options.baseModelId]?.name ?? 'Unavailable model'}. Primary data: {(selected.options.packetIds?.length ? selected.options.packetIds : [selected.options.packetId]).map(packetId => game.slices.data.packets[packetId]?.name ?? 'Unavailable dataset').join('; ')}.</p>
            <p className="small-note">Profile: {selected.options.profile ? TRAINING_PROFILES[selected.options.profile].name : 'Reference opening'}. {selected.options.architecture ? `${selected.options.architecture === 'sparse' ? 'Sparse' : 'Dense'} foundation. ` : ''}{selected.options.asAdapter ? 'Adapter training. ' : ''}{selected.options.automatedCheckpoints ? 'Automated checkpoints included.' : 'Ordinary checkpoint schedule.'}</p>
            {selected.options.teacherModelId && <p className="small-note">Teacher: {game.slices.models.versions[selected.options.teacherModelId]?.name ?? 'Unavailable model'} · {selected.options.teacherDomain ? LABELS[selected.options.teacherDomain] : 'Choose a transfer domain'}.</p>}
            {selected.preview && <Metrics><Metric label="Distinct primary data">{selected.preview.corpus.distinctUnits} units</Metric><Metric label="Broad primary data">{selected.preview.corpus.broadUnits} units</Metric></Metrics>}
            <p className="small-note">Use design copies these choices into your draft. It does not start training.</p>
          </> },
          { id: 'evidence', label: 'Evidence', content: selected.preview ? <>
            {selected.preview.replay && <ReplayReceiptDetails replay={selected.preview.replay} title={`Design ${selected.id} replay`} embedded />}
            {selected.preview.curriculum && <TrainingCurriculumDetails curriculum={selected.preview.curriculum} title={`Design ${selected.id} curriculum`} embedded />}
            {selected.preview.notes.map((note, index) => <p className="small-note" key={index}>{note}</p>)}
          </> : <p className="small-note">Resolve this plan’s missing model, data or evidence requirements to inspect its forecast.</p> },
        ]} />
      </>}
  </section>;
}

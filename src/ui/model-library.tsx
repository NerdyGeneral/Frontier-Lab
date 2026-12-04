'use client';

import { useState } from 'react';
import { MAX_MODEL_DISPLAY_NAME_LENGTH, MODEL_ARCHIVE_SELECTION_LIMIT } from '../contracts/model-library';
import type { CommandPayload, GameState, ModelVersion } from '../contracts/types';
import { isIntermediateModelCheckpoint, validateModelLibraryCommand } from '../modules/model-library';
import { getUiCommandPreview } from './command-preview';
import { ActionControl } from './components';
import type { PanelProps } from './panels';
import { WorkspacePager } from './workspace-views';

const PAGE_SIZE = 8;
const MODEL_STATES = { checkpoint: 'Unevaluated', evaluated: 'Evaluated', released: 'Released' } as const;
type Collection = 'active' | 'archived';
type Filter = 'all' | 'intermediate' | ModelVersion['status'];
type BrowseDraft = { search: string; filter: Filter; page: number };
const emptyBrowse = (): BrowseDraft => ({ search: '', filter: 'all', page: 0 });
type ArchiveChange = { archived: boolean; week: number };

export function modelArchiveChanges(game: GameState) {
  const changes = new Map<string, ArchiveChange>();
  for (const { companyId, payload, issuedForWeek } of game.queuedCommands) {
    if (companyId !== game.playerCompanyId) continue;
    if (payload.kind === 'set_model_archived') changes.set(payload.modelId, { archived: payload.archived, week: issuedForWeek });
    if (payload.kind === 'set_models_archived') for (const id of payload.modelIds) changes.set(id, { archived: payload.archived, week: issuedForWeek });
  }
  return changes;
}

export function modelArchiveStatus(model: ModelVersion, change?: ArchiveChange) {
  if (change) return (change.archived ? 'Archive' : 'Restore') + ' scheduled for Week ' + change.week;
  return model.archived ? 'Archived' : null;
}

const collectionOf = (model: ModelVersion): Collection => model.archived ? 'archived' : 'active';
const modelStatus = (game: GameState, model: ModelVersion) => (isIntermediateModelCheckpoint(game, model.id) ? 'Training checkpoint · ' : '') + MODEL_STATES[model.status];
const matches = (game: GameState, model: ModelVersion, draft: BrowseDraft, pageCollection: Collection) => collectionOf(model) === pageCollection
  && (draft.filter === 'all' || (draft.filter === 'intermediate' ? isIntermediateModelCheckpoint(game, model.id)
    : model.status === draft.filter && (draft.filter !== 'checkpoint' || !isIntermediateModelCheckpoint(game, model.id))))
  && draft.search.trim().toLocaleLowerCase().split(/\s+/).every(term => [model.name, model.id, model.status, model.family, model.architecture,
    model.createdWeek === undefined ? '' : 'week ' + model.createdWeek].join(' ').toLocaleLowerCase().includes(term));

type ManagementProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;

function ModelManagement({ game, canAct, onQueue, model, change, onInspect, onEvaluate }: ManagementProps & {
  model: ModelVersion; change?: ArchiveChange; onInspect: () => void; onEvaluate: () => void;
}) {
  const [draftName, setDraftName] = useState<string>();
  const name = draftName ?? model.name;
  const rename: CommandPayload | null = name.trim() && model.name !== name.trim() ? { kind: 'rename_model', modelId: model.id, name: name.trim() } : null;
  const queuedName = game.queuedCommands.find(command => command.companyId === game.playerCompanyId && command.payload.kind === 'rename_model' && command.payload.modelId === model.id);
  const archiveStatus = modelArchiveStatus(model, change);
  return <section className="model-library-detail" aria-label="Selected model management" data-library-selected-model={model.id}>
    <h3>{model.name}</h3>
    <p className="small-note">{[modelStatus(game, model), model.family, model.architecture, model.createdWeek === undefined ? '' : 'Week ' + model.createdWeek].filter(Boolean).join(' · ')}</p>
    <p className="small-note">Model ID <code>{model.id}</code></p>
    {archiveStatus && <p className="small-note" role="status">{archiveStatus}</p>}
    <div className="model-library-inspect"><button type="button" className="studio-surface-button" onClick={onInspect}>Inspect model</button>
      {!model.archived && !change?.archived && <button type="button" className="studio-surface-button" onClick={onEvaluate}>Plan evaluations</button>}</div>
    <label className="line-control">Model name<input type="text" value={name} maxLength={MAX_MODEL_DISPLAY_NAME_LENGTH} onChange={event => setDraftName(event.target.value)} disabled={!canAct} /></label>
    {queuedName?.payload.kind === 'rename_model' && <p className="small-note" role="status">Rename to {queuedName.payload.name} scheduled for Week {queuedName.issuedForWeek}.</p>}
    <ActionControl game={game} payload={rename} label="Rename model" canAct={canAct} onQueue={onQueue} emptyReason="Enter a different name." compact />
    <ActionControl game={game} payload={{ kind: 'set_model_archived', modelId: model.id, archived: !model.archived }}
      label={model.archived ? 'Restore model' : 'Archive model'} canAct={canAct} onQueue={onQueue} compact />
  </section>;
}

export function ModelLibrary({ game, models, selected, changes, canAct, onQueue, onSelect, onInspect, onEvaluate }: ManagementProps & {
  models: readonly ModelVersion[]; selected?: ModelVersion; changes: ReadonlyMap<string, ArchiveChange>; onSelect: (id: string) => void; onInspect: () => void; onEvaluate: () => void;
}) {
  const [collection, setCollection] = useState<Collection>(selected?.archived ? 'archived' : 'active');
  const [browse, setBrowse] = useState<Record<Collection, BrowseDraft>>({ active: emptyBrowse(), archived: emptyBrowse() });
  const [selection, setSelection] = useState<Record<Collection, string[]>>({ active: [], archived: [] });
  const exactKey = selected ? selected.id + ':' + collectionOf(selected) : '';
  const [seen, setSeen] = useState<string>();
  if (exactKey !== seen) {
    setSeen(exactKey);
    if (selected) {
      const exactCollection = collectionOf(selected), draft = browse[exactCollection];
      const index = models.filter(model => matches(game, model, draft, exactCollection)).findIndex(model => model.id === selected.id);
      setCollection(exactCollection);
      if (index >= 0) setBrowse(previous => ({ ...previous, [exactCollection]: { ...draft, page: Math.floor(index / PAGE_SIZE) } }));
    }
  }
  const byId = new Map(models.map(model => [model.id, model]));
  const liveSelections = {
    active: selection.active.filter(id => byId.has(id) && !byId.get(id)!.archived),
    archived: selection.archived.filter(id => byId.get(id)?.archived),
  };
  if (liveSelections.active.length !== selection.active.length || liveSelections.archived.length !== selection.archived.length) setSelection(liveSelections);
  const chosen = liveSelections[collection];
  const archived = collection === 'archived';
  const draft = browse[collection];
  const matching = models.filter(model => matches(game, model, draft, collection));
  const page = Math.min(draft.page, Math.max(0, Math.ceil(matching.length / PAGE_SIZE) - 1));
  const rows = matching.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(model => ({ model, change: changes.get(model.id),
    quote: getUiCommandPreview(game, { kind: 'set_model_archived', modelId: model.id, archived: !archived }) }));
  const eligible = rows.filter(row => row.quote.accepted && !chosen.includes(row.model.id));
  const archivedCount = models.filter(model => model.archived).length;
  const updateBrowse = (patch: Partial<BrowseDraft>) => setBrowse(previous => ({ ...previous, [collection]: { ...previous[collection], ...patch } }));
  const updateSelection = (ids: string[]) => setSelection(previous => ({ ...previous, [collection]: ids }));
  const selectMatching = () => {
    const next = new Set(chosen);
    for (const model of matching) {
      if (next.size >= MODEL_ARCHIVE_SELECTION_LIMIT) break;
      if (next.has(model.id)) continue;
      const payload = { kind: 'set_model_archived', modelId: model.id, archived: !archived } as const;
      if (!validateModelLibraryCommand(game, { id: 'preview', companyId: game.playerCompanyId, issuedForWeek: game.week + 1, payload })) next.add(model.id);
    }
    updateSelection([...next]);
  };
  const bulk: CommandPayload | null = chosen.length ? { kind: 'set_models_archived', modelIds: chosen, archived: !archived } : null;
  const exactOnPage = rows.some(row => row.model.id === selected?.id);

  return <div className="model-library" aria-label="Model library">
    <section className="model-library-browser" aria-label="Saved model versions">
      <div className="model-library-collections" role="group" aria-label="Model collections">
        <button type="button" aria-label="Active models" aria-pressed={!archived} onClick={() => setCollection('active')}>Active · {models.length - archivedCount}</button>
        <button type="button" aria-label="Archived models" aria-pressed={archived} onClick={() => setCollection('archived')}>Archived · {archivedCount}</button>
      </div>
      <div className="model-library-filters">
        <label>Search models<input type="search" value={draft.search} placeholder="Name, ID, or family" onChange={event => updateBrowse({ search: event.target.value, page: 0 })} /></label>
        <label>Version status<select value={draft.filter} onChange={event => updateBrowse({ filter: event.target.value as Filter, page: 0 })}>
          <option value="all">All statuses</option><option value="intermediate">Training checkpoints</option><option value="checkpoint">Unevaluated</option><option value="evaluated">Evaluated</option><option value="released">Released</option>
        </select></label>
      </div>
      <div className="model-library-selection">
        <button type="button" className="studio-surface-button" disabled={!canAct || !eligible.length || chosen.length >= MODEL_ARCHIVE_SELECTION_LIMIT}
          onClick={() => updateSelection([...chosen, ...eligible.slice(0, MODEL_ARCHIVE_SELECTION_LIMIT - chosen.length).map(row => row.model.id)])}>Select eligible on this page</button>
        {matching.length > PAGE_SIZE && <button type="button" className="studio-surface-button" disabled={!canAct || chosen.length >= MODEL_ARCHIVE_SELECTION_LIMIT}
          onClick={selectMatching}>Select up to {MODEL_ARCHIVE_SELECTION_LIMIT} matching models</button>}
        {chosen.length > 0 && <button type="button" className="studio-surface-button" onClick={() => updateSelection([])}>Clear selection</button>}
        <span className="small-note" aria-live="polite">{chosen.length} of {MODEL_ARCHIVE_SELECTION_LIMIT} selected</span>
      </div>
      {rows.length ? <ul className="model-library-list">{rows.map(({ model, quote, change }) => {
        const checked = chosen.includes(model.id), archiveStatus = modelArchiveStatus(model, change);
        const reason = change ? archiveStatus : !quote.accepted ? quote.reason?.message : null;
        const run = model.trainingRunId ? game.slices.models.trainingRuns[model.trainingRunId] : undefined;
        const reference = run?.plan?.foundationRights === 'independent' ? 'Compared with ' : 'From ';
        const transfer = model.modelDesign?.studio?.transfer;
        return <li key={model.id} data-model-library-row={model.id}>
          <label className="model-library-checkbox"><input type="checkbox" aria-label={'Select ' + model.name + (model.createdWeek === undefined ? '' : ' from Week ' + model.createdWeek)}
            checked={checked} disabled={!canAct || (!checked && (!quote.accepted || chosen.length >= MODEL_ARCHIVE_SELECTION_LIMIT))}
            onChange={() => updateSelection(checked ? chosen.filter(id => id !== model.id) : [...chosen, model.id])} /></label>
          <button type="button" aria-pressed={selected?.id === model.id} onClick={() => onSelect(model.id)}>
            <strong>{model.name}</strong><small>{modelStatus(game, model)}{model.createdWeek === undefined ? '' : ' · Week ' + model.createdWeek}
              {model.parentModelId ? ' · ' + reference + (byId.get(model.parentModelId)?.name ?? 'saved model') : ''}
              {transfer && ' · Transferred from ' + (byId.get(transfer.sourceModelId)?.name ?? 'saved model')}</small>
            <code className="small-note">{model.id}</code>
          </button>
          {reason && <p className="small-note">{reason}</p>}
        </li>;
      })}</ul> : <p className="small-note" role="status">No {collection} models match this view.</p>}
      <WorkspacePager label={archived ? 'Archived models' : 'Active models'} page={page} count={matching.length} size={PAGE_SIZE} onChange={page => updateBrowse({ page })} />
      {selected && !exactOnPage && <p className="small-note">The selected model stays open while you browse.</p>}
      {bulk && <ActionControl game={game} payload={bulk} label={(archived ? 'Restore ' : 'Archive ') + chosen.length + ' selected ' + (chosen.length === 1 ? 'model' : 'models')}
        canAct={canAct} onQueue={onQueue} compact />}
    </section>
    {selected ? <ModelManagement key={selected.id} game={game} canAct={canAct} onQueue={onQueue} model={selected} change={changes.get(selected.id)} onInspect={onInspect} onEvaluate={onEvaluate} />
      : <p className="small-note">Choose a model to inspect its options.</p>}
  </div>;
}

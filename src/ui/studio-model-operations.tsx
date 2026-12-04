'use client';

import { useId, useMemo, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { EDIT_RULES, MERGE_RULES } from '../content/studio-model-experiments';
import type { ModelVersion } from '../contracts/types';
import { formatUnits } from '../core/math';
import { getStudioModelExperimentView } from '../modules/studio-model-experiments';
import { archivedModelReason, modelAvailableForNewWork } from '../modules/model-library';
import { getRevealedStudioQuirk } from '../modules/studio-quirks';
import { hasResearch } from '../modules/research';
import { ActionControl, Metric, Metrics } from './components';
import { humanizeDesignRequirement } from './model-design-insights';
import type { PanelProps } from './panels';
import { WorkspacePager } from './workspace-views';

const operation = { merge: 'Model merge', edit: 'Model edit' } as const;

export function StudioModelOperations({ model, onInspect, ...props }: PanelProps & { model: ModelVersion; onInspect: (modelId: string) => void }) {
  const { game, canAct, onQueue } = props;
  const id = useId(), companyId = game.playerCompanyId;
  const view = useMemo(() => getStudioModelExperimentView(game, companyId, model.id, CONTENT), [game, companyId, model.id]);
  const [otherId, setOtherId] = useState('');
  const [name, setName] = useState(model.name.slice(0, 38) + ' merged');
  const [page, setPage] = useState(0);
  const archiveReason = archivedModelReason(game, companyId, model.id);
  const candidates = view.mergeCandidates.filter(candidate => candidate.id === otherId || modelAvailableForNewWork(game, companyId, candidate.id));
  const other = candidates.find(candidate => candidate.id === otherId);
  const otherArchiveReason = otherId ? archivedModelReason(game, companyId, otherId) : undefined;
  const merge = !archiveReason && !otherArchiveReason && other && name.trim() ? { kind: 'merge_models' as const, modelIdA: model.id, modelIdB: other.id, name: name.trim() } : null;
  const quirk = getRevealedStudioQuirk(model);
  const edit = !archiveReason && view.edit ? { kind: 'edit_model' as const, modelId: model.id, quirkId: view.edit.quirkId } : null;
  const newest = [...view.jobs].reverse();
  const selectedPage = Math.min(page, Math.max(0, newest.length - 1));
  const job = newest[selectedPage];
  const known = (researchId: string) => hasResearch(game, companyId, researchId);
  return <section className="models-profile-record" aria-label="Model operations">
    <h3>Merge or edit this model</h3>
    <p className="small-note">Working on {model.name}. Each operation creates a separate version to test.</p>
    <section aria-label="Merge model versions">
      <h4>Merge related models</h4>
      <p className="small-note">Combine two evaluated versions from the same lineage and architecture. Some skill gains can be lost through interference.</p>
      {!known(MERGE_RULES.researchId) && <p className="small-note">Complete {humanizeDesignRequirement(MERGE_RULES.researchId)} to merge models.</p>}
      <label className="line-control wide-select" htmlFor={`${id}-partner`}>Second model<select id={`${id}-partner`} value={otherId} onChange={event => setOtherId(event.target.value)} disabled={!canAct || !!archiveReason || !candidates.length}>
        <option value="">{candidates.length ? 'Choose a related model' : 'No other models available'}</option>
        {otherId && !other && <option disabled value={otherId}>{game.slices.models.versions[otherId]?.name ?? 'Selected model unavailable'}{otherArchiveReason ? ' · Archived or scheduled for archive' : ''}</option>}
        {candidates.map(candidate => {
          const reason = candidate.id === otherId && otherArchiveReason ? otherArchiveReason : candidate.reason;
          return <option key={candidate.id} value={candidate.id} disabled={!!reason}>{candidate.name}{reason ? ` · ${humanizeDesignRequirement(reason)}` : ''}</option>;
        })}
      </select></label>
      <label className="line-control wide-select" htmlFor={`${id}-name`}>Merged version name<input id={`${id}-name`} disabled={!canAct || !!archiveReason} maxLength={48} value={name} onChange={event => setName(event.target.value)} /></label>
      <ActionControl game={game} payload={merge} label="Merge model versions" canAct={canAct} onQueue={onQueue} emptyReason={archiveReason ?? otherArchiveReason ?? 'Choose a related evaluated model and name the merged version.'} />
    </section>
    <section aria-label="Edit model quirk">
      <h4>Edit a discovered quirk</h4>
      {!known(EDIT_RULES.researchId) && <p className="small-note">Complete {humanizeDesignRequirement(EDIT_RULES.researchId)} to edit a model.</p>}
      {quirk && <p className="small-note"><strong>{quirk.name}</strong> · {quirk.effect}</p>}
      <ActionControl game={game} payload={edit} label="Edit model quirk" canAct={canAct} onQueue={onQueue}
        emptyReason={archiveReason ?? 'Discover a quirk on this model first.'} />
    </section>
    {job && <section aria-label="Model operation history">
      <h4>Model operation records</h4>
      <WorkspacePager label="Model operation records" page={selectedPage} count={newest.length} size={1} onChange={setPage} />
      <p className="small-note">{operation[job.kind]} · {job.name}</p>
      <Metrics><Metric label="Compute work">{formatUnits(job.completedWork)} / {formatUnits(job.requiredWork)} CUw</Metric>
        <Metric label="Operation status">{job.status === 'complete' ? 'Ready to evaluate' : job.status === 'paused' ? 'Paused' : 'In progress'}</Metric></Metrics>
      {job.lastBottleneck && <p className="bottleneck">{job.lastBottleneck}</p>}
      {job.status === 'complete' && game.slices.models.versions[job.outputModelId] && <button type="button" className="studio-surface-button" onClick={() => onInspect(job.outputModelId)}>Evaluate the new version</button>}
    </section>}
  </section>;
}

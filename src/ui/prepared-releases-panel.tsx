'use client';

import { modelAvailableForNewWork } from '../modules/model-library';
import { ProductControlHistory, ProductControlSection } from './product-control-section';

import { formatWorkPoints } from '../modules/workforce-points';
import { useId, useState } from 'react';
import type { PreparedRelease, ReleasePreparationWork } from '../contracts/wave9-releases';
import { PREPARED_RELEASE_RULES as RULES } from '../content/wave9-releases';
import { formatUnits } from '../core/math';
import { previewCommand } from '../core/engine';
import { getPreparedReleaseView, releaseRollbackReason } from '../modules/prepared-releases';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';
import { WorkspacePager } from './workspace-views';

function PaidWork({ work, label }: { work: ReleasePreparationWork; label: string }) {
  return <>
    <progress value={Math.min(work.completedWork / work.requiredWork, work.completedStaff / work.requiredStaff) * 10000} max={10000} aria-label={label + ' progress'} />
    <Metrics>
      <Metric label="Development work">{formatUnits(work.completedWork)} / {formatUnits(work.requiredWork)} CUw</Metric>
      <Metric label="Design preparation">{formatWorkPoints(work.completedStaff)} / {formatWorkPoints(work.requiredStaff)} points</Metric>
      <Metric label="GPU work used">{formatUnits(work.physicalWork)} CUw</Metric>
      <Metric label="Memory needed while working">{formatUnits(work.requiredMemory)} MU</Metric>
    </Metrics>
    {work.lastBottleneck && <p className="bottleneck">{work.lastBottleneck}</p>}
  </>;
}

function ReleaseHistory({ release, props }: { release: PreparedRelease; props: PanelProps }) {
  const name = (id: string) => props.game.slices.models.versions[id]?.name ?? id;
  return <div className="receipt-row" data-prepared-release-record={release.id}>
    <p className="small-heading">{name(release.sourceModelId)} → {name(release.candidateModelId)} · {release.status}</p>
    <p className="small-note">Started Week {release.startedWeek}; {formatUnits(release.completedWork)} development CUw and {formatWorkPoints(release.completedStaff)} Design points spent.
      {release.releasedWeek !== null && <> Handover Week {release.releasedWeek}; rollback is available until Week {release.rollbackExpiresWeek}.</>}
    </p>
    {release.rollback && <p className="small-note">Rollback {release.rollback.status}: {formatUnits(release.rollback.completedWork)} / {formatUnits(release.rollback.requiredWork)} CUw and {formatWorkPoints(release.rollback.completedStaff)} / {formatWorkPoints(release.rollback.requiredStaff)} Design points.
      {release.rollback.restoredWeek !== null && <> Restored Week {release.rollback.restoredWeek}.</>}
    </p>}
    <p className="small-note prepared-release-record-id">Record {release.id}</p>
  </div>;
}

/** One exact paid record, with bounded navigation through every retained receipt. */
export function PreparedReleaseHistory({ releases, productId, ...props }: PanelProps & { releases: PreparedRelease[]; productId: string }) {
  const id = useId();
  const [selections, setSelections] = useState<Record<string, string>>({});
  const selectedId = selections[productId] ?? releases[0]?.id;
  const index = releases.findIndex(release => release.id === selectedId), selected = index < 0 ? undefined : releases[index];
  const select = (recordId: string) => setSelections(current => ({ ...current, [productId]: recordId }));
  return <section className="prepared-release-history" aria-label="Saved release history"><h4>Saved release history · {releases.length} / {RULES.maximumRecordsPerProduct}</h4>
    {releases.length || selectedId ? <><label className="line-control wide-select" htmlFor={id}>Inspect saved release<select id={id} value={selectedId ?? ''} onChange={event => select(event.target.value)}>
      {!selected && <option value={selectedId ?? ''}>Selected release unavailable</option>}
      {releases.map(release => <option key={release.id} value={release.id}>{props.game.slices.models.versions[release.candidateModelId]?.name ?? 'Model'} · Week {release.startedWeek} · {release.status}</option>)}
    </select></label>
      {selected ? <><ReleaseHistory release={selected} props={props} /><WorkspacePager label="Saved releases" page={index} count={releases.length} size={1} onChange={page => select(releases[page].id)} /></>
        : <p className="small-note" role="status">This exact paid release record is unavailable. Select a retained release to inspect its dates and paid work.</p>}
    </> : <p className="small-note">No release preparations have been recorded for this product.</p>}
  </section>;
}

export type PreparedReleaseSection = 'prepare' | 'history' | 'guide';

/** The hosted parent selects a view while keeping the exact candidate draft and
 * all command owners mounted. Standalone Classic keeps its combined layout. */
export function PreparedReleasesPanel(props: PanelProps & { productId: string; section?: PreparedReleaseSection; regionId?: string }) {
  const { game, productId, canAct, section, regionId } = props, view = getPreparedReleaseView(game, productId);
  const localId = useId(), id = regionId ?? localId;
  const [selections, setSelections] = useState<Record<string, string>>({});
  const selected = selections[productId];
  const candidates = view.candidates.filter(model => modelAvailableForNewWork(game, game.playerCompanyId, model.id));
  const candidate = selected === undefined ? candidates[0] : candidates.find(model => model.id === selected);
  const candidateUnavailable = selected !== undefined && !candidate;
  const release = view.current, work = view.work, rollback = !!release && work !== release;
  const latestReleased = view.releases.find(item => item.status === 'released');
  const handover = release && work?.status === 'ready' ? previewCommand(game, { kind: 'promote_prepared_release', releaseId: release.id }) : null;
  const current = (part: PreparedReleaseSection) => ({ id: id + '-' + part, hidden: section !== undefined && section !== part,
    role: section ? 'region' : undefined, 'aria-labelledby': regionId ? id + '-choice-' + part : undefined, tabIndex: section ? 0 : undefined });
  const name = (modelId: string) => game.slices.models.versions[modelId]?.name ?? modelId;
  return <div className="release-preparation" data-focused={section !== undefined || undefined}>
    {section === undefined && <><p className="small-heading">Prepared handover</p><p className="small-note">Keep the current model serving customers while ML staff and development GPUs prepare its replacement. Once preparation is complete, you choose when to switch.</p></>}
    <div {...current('prepare')} className="prepared-release-current">
      {!view.researched ? <p className="planned-note">Research Enterprise operations (R12) to prepare a replacement model and keep a limited-time option to switch back.</p>
        : release && work ? <div className="project-row prepared-current-grid">
          <div className="prepared-current-work"><div className="project-heading"><strong>{rollback ? 'Prepare the previous model' : 'Prepare the new model'}</strong><span>{work.paused ? 'Paused' : work.status === 'scheduled' ? 'Handover scheduled' : work.status === 'ready' ? handover?.accepted ? 'Ready to switch' : 'Preparation complete · handover blocked' : 'Preparing'}</span></div>
            <p className="small-note">{name(rollback ? release.candidateModelId : release.sourceModelId)} → {name(rollback ? release.sourceModelId : release.candidateModelId)}. The current offer, customer accounts, and billing contract stay in place.</p>
            <PaidWork work={work} label={rollback ? 'Rollback preparation' : 'Release preparation'} />
          </div>
          <div className="prepared-current-actions">
            {work.status === 'preparing' && <ActionControl {...props} payload={{ kind: 'set_prepared_release_paused', releaseId: release.id, paused: !work.paused }} label={work.paused ? 'Resume preparation' : 'Pause preparation'} compact />}
            {work.status === 'ready' && <>
              <p className="small-note">Available from Week {work.availableWeek}. {work.availableWeek !== null && work.availableWeek > game.week ? 'Wait until that week to choose the handover.' : handover?.accepted ? <>Choosing handover now schedules the model switch for Week {game.week + 2}.</> : 'Handover is currently blocked. Review its exact requirement below.'}</p>
              <ActionControl {...props} payload={{ kind: 'promote_prepared_release', releaseId: release.id }} label={rollback ? 'Schedule return to previous model' : 'Schedule model switch'} />
            </>}
            {work.status === 'scheduled' && <p className="small-heading">Handover at Week {work.cutoverWeek}. The product will stay live or paused, as it is now.</p>}
            {['preparing', 'ready'].includes(work.status) && <ActionControl {...props} payload={{ kind: 'discard_prepared_release', releaseId: release.id }} label="Discard this preparation" compact />}
            {rollback && <p className="small-note">The option to restore the previous model ends in Week {release.rollbackExpiresWeek}. Pausing and preparation never extend this deadline.</p>}
          </div>
        </div> : <div className="prepared-new-grid"><div>
          {candidate || candidateUnavailable ? <>
            <label className="line-control wide-select" htmlFor={'prepared-candidate-' + productId}>Model tested in a rehearsal<select id={'prepared-candidate-' + productId} value={candidate?.id ?? selected ?? ''} onChange={event => setSelections(values => ({ ...values, [productId]: event.target.value }))} disabled={!canAct}>{candidateUnavailable && <option value={selected}>Selected candidate unavailable</option>}{candidates.map(model => <option key={model.id} value={model.id}>{model.name} · {model.family}</option>)}</select></label>
            <p className="small-note">Preparation needs 2 development CUw and 40 Design points, using up to 1 CUw and 20 Design points per week. It also needs its own memory, shared with the lab’s other work.</p>
            <ActionControl {...props} payload={candidate ? { kind: 'start_prepared_release', productId, candidateModelId: candidate.id } : null} label="Prepare rehearsed release" emptyReason={candidateUnavailable ? 'This exact rehearsed candidate is unavailable. Choose an eligible tested model explicitly.' : undefined} />
          </> : <p className="small-note">Use Compare models before preparing a release. Changing either model or the product settings requires a new comparison.</p>}
        </div><div>
          {view.retained ? <div className="receipt-row">
            <p className="small-heading">Previous model: {name(view.retained.sourceModelId)}</p>
            <p className="small-note">You can switch back once, through Week {view.retained.rollbackExpiresWeek}. This needs 1 development CUw and 20 Design points. Once ready, wait for the next week, then schedule the switch.</p>
            <ActionControl {...props} payload={{ kind: 'start_release_rollback', releaseId: view.retained.id }} label="Prepare to switch back" />
          </div> : latestReleased && <p className="small-note">Rollback: {latestReleased.rollback ? latestReleased.rollback.status === 'complete' ? 'the previous model was restored; the one-use option has been used.' : 'the one-use rollback preparation has already been used.' : releaseRollbackReason(game, latestReleased)?.message}</p>}
        </div></div>}
    </div>
    <section {...current('guide')} className="prepared-release-guide"><h4>How prepared handover works</h4><div>
      {section !== undefined && <p className="small-note">Keep the current model serving customers while ML staff and development GPUs prepare its replacement. Once preparation is complete, you choose when to switch.</p>}
      <p className="small-note">Ready means preparation is complete. Make sure a compatible GPU pool has enough serving compute and memory when you switch. Routing and evidence-checking setups belong to each model, and prefix caches start empty.</p>
      <p className="small-note">Preparation and rehearsals cost work points and compute. They test and prepare the release; you still need to switch models to put it live.</p>
    </div></section>
    <div {...current('history')} className="prepared-release-records">{section !== undefined ? <PreparedReleaseHistory {...props} releases={view.releases} /> : view.releases.length > 0 && <ProductControlSection className="inline-details" title={<>Saved release history · {view.releases.length} / {RULES.maximumRecordsPerProduct}</>}>
      <ProductControlHistory label="Inspect saved release" records={view.releases.map(item => ({ id: item.id,
        label: `${game.slices.models.versions[item.candidateModelId]?.name ?? 'Model'} · Week ${item.startedWeek} · ${item.status}`,
        content: <ReleaseHistory release={item} props={props} />,
      }))} />
    </ProductControlSection>}</div>
  </div>;
}

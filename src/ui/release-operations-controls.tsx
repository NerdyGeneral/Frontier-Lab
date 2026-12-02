'use client';

import { useId, useState } from 'react';
import { ProductControlSection, useProductControlSections } from './product-control-section';

import type { PanelProps } from './panels';
import { ReleaseRehearsalPanel } from './release-rehearsal-panel';
import { PreparedReleasesPanel } from './prepared-releases-panel';
import { getPreparedReleaseView } from '../modules/prepared-releases';
import { previewCommand } from '../core/engine';

/** Release choices stay beside their product in the active model workspace. */
export function ReleaseOperationsControls(props: PanelProps & { productId: string }) {
  const { game, productId } = props;
  const flat = useProductControlSections();
  const id = useId();
  const view = getPreparedReleaseView(game, productId);
  const [section, setSection] = useState<'compare' | 'prepare' | 'history' | 'guide'>(() => view.current || view.candidates.length ? 'prepare' : 'compare');
  const researched = (game.slices.research.completedByCompany[game.playerCompanyId] ?? []).includes('R12');
  const used = Object.values(game.slices.products.releaseRehearsals ?? {}).some(item => item.productId === productId)
    || Object.values(game.slices.products.preparedReleases ?? {}).some(item => item.productId === productId);
  if (!researched && !used) return null;
  if (!flat) return <ProductControlSection className="inline-details release-operations" id={'release-operations-' + productId} title="Manage model releases">
    <ReleaseRehearsalPanel {...props} />
    <PreparedReleasesPanel {...props} />
  </ProductControlSection>;
  const release = view.current, work = view.work, rollback = !!release && work !== release;
  const latest = view.releases[0];
  const modelName = (modelId: string) => game.slices.models.versions[modelId]?.name ?? 'Selected model';
  const workLabel = rollback ? 'Return preparation' : 'Release preparation';
  const handover = release && work?.status === 'ready' ? previewCommand(game, { kind: 'promote_prepared_release', releaseId: release.id }) : null;
  const handoverBlock = handover && !handover.accepted ? handover.reason?.message ?? handover.summary : null;
  const canary = release && handoverBlock ? Object.values(game.slices.products.canaryReleases ?? {}).find(item => item.releaseId === release.id) : undefined;
  const status = handoverBlock
    ? canary?.status === 'stopped' ? 'Canary stopped · handover blocked'
      : canary?.status === 'collecting' || canary?.status === 'scheduled' ? 'Canary review pending · handover on hold' : 'Model handover blocked'
    : work && release
    ? work.status === 'scheduled' ? `Model switch scheduled for Week ${work.cutoverWeek}`
      : work.paused ? `${workLabel} paused`
        : work.status === 'ready' ? (work.availableWeek !== null && work.availableWeek > game.week ? `${workLabel} complete · available Week ${work.availableWeek}` : `${workLabel} ready to switch`)
          : `${workLabel} in progress`
    : latest?.rollback?.status === 'discarded' ? 'Return preparation stopped'
      : latest?.status === 'discarded' ? 'Last release preparation stopped'
        : view.retained ? `Previous model available through Week ${view.retained.rollbackExpiresWeek}`
          : latest?.rollback?.status === 'complete' ? `Previous model restored Week ${latest.rollback.restoredWeek}`
            : latest?.status === 'released' ? `Latest model switch completed Week ${latest.releasedWeek}` : null;
  const sections = [{ id: 'compare', label: 'Compare models' }, { id: 'prepare', label: 'Prepare release' }, { id: 'history', label: 'History' }, { id: 'guide', label: 'How it works' }] as const;
  const statusModelId = release ? rollback ? release.sourceModelId : release.candidateModelId
    : latest?.rollback?.status === 'complete' ? latest.sourceModelId
      : view.retained && latest?.status !== 'discarded' && latest?.rollback?.status !== 'discarded' ? view.retained.sourceModelId : latest?.candidateModelId;
  return <ProductControlSection className="inline-details release-operations" id={'release-operations-' + productId} title={<>Manage model releases</>}>
    {status && <div className="product-release-status" role="status">
      <strong>{status}</strong>
      <p className="small-note">{statusModelId ? modelName(statusModelId) : ''}.{handoverBlock ? ' ' + handoverBlock
        : work?.paused ? ' Resume preparation when you are ready. Your current model stays selected.'
        : work?.status === 'ready' ? ' Open Prepare release to review the handover.'
          : latest?.status === 'discarded' || latest?.rollback?.status === 'discarded' ? ' Completed work stays recorded; no handover is pending.' : ''}</p>
      {work?.lastBottleneck && !work.paused && !handoverBlock && <p className="bottleneck">{work.lastBottleneck}</p>}
    </div>}
    <div className="product-service-choices" role="group" aria-label="Release workflow">{sections.map((item, index) => <button type="button" key={item.id}
      id={id + '-choice-' + item.id} aria-pressed={section === item.id} aria-controls={id + '-' + item.id} onClick={() => setSection(item.id)} onKeyDown={event => {
        const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (index + 1) % sections.length
          : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (index + sections.length - 1) % sections.length : event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault(); setSection(sections[next].id); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
      }}>{item.label}</button>)}</div>
    <div id={id + '-compare'} className="product-release-panel" role="region" aria-labelledby={id + '-choice-compare'} hidden={section !== 'compare'} tabIndex={0}>
      <ReleaseRehearsalPanel {...props} />
    </div>
    <div className="product-release-panel" hidden={section === 'compare'}>
      <PreparedReleasesPanel {...props} section={section === 'compare' ? 'prepare' : section} regionId={id} />
    </div>
  </ProductControlSection>;
}

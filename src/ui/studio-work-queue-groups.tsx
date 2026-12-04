'use client';

import { useState, type ReactNode } from 'react';
import type { StudioQueueRow } from '../core/studio-work-queue';
import { WorkspacePager } from './workspace-views';

const PAGE_SIZE = 4;

function QueueGroup({ title, rows, empty, renderRow }: {
  title: string; rows: readonly StudioQueueRow[]; empty: string; renderRow: (row: StudioQueueRow) => ReactNode;
}) {
  const [selectedPage, setPage] = useState(0);
  const page = Math.min(selectedPage, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
  return <section className="studio-queue-group" aria-label={title}>
    <h3>{title} <small>{rows.length}</small></h3>
    {rows.length === 0 && <p className="small-note">{empty}</p>}
    <div className="studio-queue-group-rows">{rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE).map(renderRow)}</div>
    <WorkspacePager label={`${title} jobs`} page={page} count={rows.length} size={PAGE_SIZE} onChange={setPage} />
  </section>;
}

export function StudioWorkQueueGroups({ blocked, ready, waiting, renderRow }: {
  blocked: readonly StudioQueueRow[]; ready: readonly StudioQueueRow[]; waiting: readonly StudioQueueRow[];
  renderRow: (row: StudioQueueRow) => ReactNode;
}) {
  return <div className="studio-queue-groups">
    <QueueGroup title="Blocked" rows={blocked} empty="No blocked individual jobs." renderRow={renderRow} />
    <QueueGroup title="Ready or running" rows={ready} empty="No individual jobs are ready or running." renderRow={renderRow} />
    {waiting.length > 0 && <div className="studio-queue-waiting"><QueueGroup title="Waiting or paused" rows={waiting} empty="" renderRow={renderRow} /></div>}
  </div>;
}

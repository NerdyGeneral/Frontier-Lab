'use client';

import { useState, type ReactNode } from 'react';
import { CONTENT } from '../content/catalog';
import type { CommandPayload, GameState } from '../contracts/types';
import { formatMoney } from '../core/math';
import { getStudioQueuedChanges } from '../core/studio-work-queue';
import type { StudioQueueRow } from '../core/studio-work-queue';
import { commandLabel } from './components';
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

function queuedTarget(game: GameState, payload: CommandPayload): string {
  const model = 'modelId' in payload && typeof payload.modelId === 'string' ? game.slices.models.versions[payload.modelId]?.name : undefined;
  const packet = 'packetId' in payload && typeof payload.packetId === 'string' ? game.slices.data.packets[payload.packetId]?.name : undefined;
  const product = 'productId' in payload && typeof payload.productId === 'string' ? game.slices.products.offers[payload.productId]?.name : undefined;
  const research = 'researchId' in payload ? CONTENT.research.find(item => item.id === payload.researchId)?.name : undefined;
  return [model, packet, product, research].filter(Boolean).join(' · ');
}

export function StudioQueuedChanges({ game, canAct, onWithdraw, onViewPlan, page: selectedPage, onPage }: {
  game: GameState; canAct: boolean; onWithdraw?: (commandId: string) => void; onViewPlan: () => void;
  page: number; onPage: (page: number) => void;
}) {
  const { rows, nextWeek, due, reservedCents } = getStudioQueuedChanges(game);
  const pageSize = 5, page = Math.min(selectedPage, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  if (!rows.length) return <p className="small-note">No changes are queued for next week.</p>;
  return <section id="studio-work-queue" className="studio-command-queue" tabIndex={-1} aria-label="Queued changes">
    <div className="studio-block-title"><h2>{due ? <>Scheduled for Week {nextWeek}<small>{due} {due === 1 ? 'change' : 'changes'}</small></> : `No changes scheduled for Week ${nextWeek}`}</h2>
      {due > 0 && <span>{formatMoney(reservedCents)} reserved for Week {nextWeek}</span>}
    </div>
    {onWithdraw && rows.some(row => !row.plan) && <p className="small-note">Withdrawing a queued change releases its reserved cash.</p>}
    <WorkspacePager label="Queued changes" page={page} count={rows.length} size={pageSize} onChange={onPage} />
    <ol start={page * pageSize + 1}>{rows.slice(page * pageSize, (page + 1) * pageSize).map(({ command, plan }) => {
      const label = commandLabel(command.payload), target = queuedTarget(game, command.payload);
      const detail = command.payload.kind === 'apply_studio_plan'
        ? `${command.payload.commands.length} ${command.payload.commands.length === 1 ? 'change' : 'changes'} · applied together`
        : 'Checked at the start of the scheduled week';
      return <li key={command.id}>
        <span className="studio-queue-number">W{command.issuedForWeek}</span>
        <div><strong>{label}</strong><small>{target ? target + ' · ' + detail : detail}</small>{plan && <small>Managed by {plan.name}</small>}</div>
        <span className="studio-queue-fee">{command.reservedCents === undefined ? 'No reservation recorded'
          : command.reservedCents ? formatMoney(command.reservedCents) : 'No upfront fee'}</span>
        {plan ? <button type="button" className="studio-queue-withdraw" onClick={onViewPlan}>View development plans</button>
          : onWithdraw && <button type="button" className="studio-queue-withdraw" disabled={!canAct}
            aria-label={`Withdraw ${label}${target ? ' · ' + target : ''} · Week ${command.issuedForWeek}`} onClick={() => onWithdraw(command.id)}>Withdraw change</button>}
      </li>;
    })}</ol>
  </section>;
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertDialog } from 'radix-ui';
import { CONTENT } from '../content/catalog';
import type { CommandPayload, GameState } from '../contracts/types';
import type { StudioQueueCancellation } from '../core/studio-work-queue';
import { formatMoney } from '../core/math';
import { getUiCommandPreview } from './command-preview';
import { isQueued } from './components';

export function StudioQueueCancel({ game, payload, title, paidCents, canAct, onPause, onQueue }: {
  game: GameState; payload: StudioQueueCancellation; title: string; paidCents?: number; canAct: boolean;
  onPause: () => void; onQueue: (payload: CommandPayload) => void;
}) {
  const [open, setOpen] = useState(false);
  const sendFocus = useRef(false), pendingNotice = useRef<HTMLParagraphElement>(null);
  const pending = isQueued(game, payload);
  useEffect(() => {
    if (!pending || !sendFocus.current) return;
    pendingNotice.current?.focus();
    sendFocus.current = false;
  }, [pending]);
  if (pending) return <p className="studio-queue-cancel-pending" role="status" tabIndex={-1} ref={pendingNotice}>Cancellation scheduled for Week {game.week + 1}.</p>;
  const preview = open ? getUiCommandPreview(game, payload, CONTENT) : null;
  return <AlertDialog.Root open={open} onOpenChange={next => { if (next) onPause(); setOpen(next); }}>
    <AlertDialog.Trigger asChild><button type="button" className="studio-queue-job-action studio-queue-cancel" aria-label={'Cancel job: ' + title} disabled={!canAct}>Cancel job</button></AlertDialog.Trigger>
    <AlertDialog.Portal>
      <AlertDialog.Overlay className="studio-queue-cancel-overlay" />
      <AlertDialog.Content className="studio-queue-cancel-dialog">
        <AlertDialog.Title>Cancel {title}?</AlertDialog.Title>
        <AlertDialog.Description>{preview?.accepted ? `The job will stop when Week ${game.week + 1} starts.` : 'Review whether this job can still be cancelled.'}</AlertDialog.Description>
        {preview && <p>{preview.summary}</p>}
        {paidCents !== undefined && <p className="small-note">Already paid {formatMoney(paidCents)}.</p>}
        <div className="studio-queue-cancel-buttons">
          <AlertDialog.Cancel asChild><button type="button">Keep job</button></AlertDialog.Cancel>
          <AlertDialog.Action asChild><button type="button" disabled={!canAct || !preview?.accepted} onClick={() => {
            sendFocus.current = true;
            onQueue(payload);
          }}>Schedule cancellation</button></AlertDialog.Action>
        </div>
      </AlertDialog.Content>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
}

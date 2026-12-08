'use client';

import { useEffect, useRef } from 'react';
import { JournalTimeline } from './journal-panel';
import { TrustAndIncidents } from './public-trust-panel';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { useStudioEntryTask } from './studio-interaction-context';
import { afterNavigation } from './scroll-after-navigation';

const REPUTATION_PARTS = [['trust', 'Trust'], ['incidents', 'Open incidents'], ['history', 'Incident history'], ['journal', 'Journal']] as const;

/** The part of the Reputation screen a request opens: the journal for `company-log`, open incidents for the
 * respond-incident task, and the top (trust) otherwise. */
export function reputationPartFor(requestedPanel: string | null, task: string | null): 'trust' | 'incidents' | 'journal' {
  if (requestedPanel === 'company-log') return 'journal';
  if (task === 'respond-incident') return 'incidents';
  return 'trust';
}

/** Company → Reputation: public trust, open incidents with their response options, incident history, and the
 * company journal as one scrolling page. */
export function ReputationScreen({ game, canAct, onQueue, onWithdraw, requestedPanel, intent, requestId }: StudioSectionScreenProps) {
  const entryTask = useStudioEntryTask();
  const rootRef = useRef<HTMLDivElement>(null);
  const part = reputationPartFor(requestedPanel, intent?.kind === 'task' ? intent.task : entryTask);
  const incidentLink = intent?.kind === 'incident';

  useEffect(() => {
    // An incident link scrolls to its incident instead (see TrustAndIncidents).
    // Plain navigation keeps the shell's scroll to the top; a journal or incidents link opens its part.
    if (incidentLink || part === 'trust') return;
    return afterNavigation(() => {
      const target = rootRef.current?.querySelector<HTMLElement>('#reputation-' + part);
      target?.scrollIntoView({ block: 'start', behavior: 'auto' });
      target?.focus({ preventScroll: true });
    });
  }, [part, requestId, incidentLink]);

  const jump = (id: string) => {
    const target = rootRef.current?.querySelector<HTMLElement>('#reputation-' + id);
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    target?.focus({ preventScroll: true });
  };

  return <div className="reputation-screen" ref={rootRef}>
    <header className="reputation-heading"><h2>Reputation</h2>
      <nav aria-label="Reputation on this page" className="finance-jump">
        {REPUTATION_PARTS.map(([id, title]) => <button type="button" key={id} onClick={() => jump(id)}>{title}</button>)}
      </nav>
    </header>
    <TrustAndIncidents game={game} canAct={canAct} onQueue={onQueue} idPrefix="reputation" />
    <section className="reputation-part" id="reputation-journal" tabIndex={-1} aria-labelledby="reputation-journal-title">
      <h3 id="reputation-journal-title">Company journal</h3>
      <JournalTimeline game={game} canAct={canAct} onWithdraw={onWithdraw} idPrefix="reputation-journal" />
    </section>
  </div>;
}

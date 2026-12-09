'use client';

import { useEffect, useRef } from 'react';
import { JournalTimeline } from './journal-panel';
import { TrustAndIncidents, incidentPartFor, openIncidentCount } from './public-trust-panel';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { useStudioEntryTask, useStudioIncidentSelection } from './studio-interaction-context';
import { afterNavigation } from './scroll-after-navigation';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';

type ReputationTab = 'incidents' | 'history' | 'journal';

/** The part of the Reputation screen a request opens: the journal for `company-log`, open incidents for the
 * respond-incident task, and the top (trust) otherwise. */
export function reputationPartFor(requestedPanel: string | null, task: string | null): 'trust' | 'incidents' | 'journal' {
  if (requestedPanel === 'company-log') return 'journal';
  if (task === 'respond-incident') return 'incidents';
  return 'trust';
}

/** Company → Reputation: public trust stays on top; open incidents with their response options, incident
 * history and the company journal are the tabs below it. */
export function ReputationScreen({ game, canAct, onQueue, onWithdraw, requestedPanel, intent, requestId }: StudioSectionScreenProps) {
  const entryTask = useStudioEntryTask();
  const selection = useStudioIncidentSelection();
  const rootRef = useRef<HTMLDivElement>(null);
  const part = reputationPartFor(requestedPanel, intent?.kind === 'task' ? intent.task : entryTask);
  const incidentLink = intent?.kind === 'incident';
  // An incident link opens the tab that holds its incident; a journal or incidents link opens its tab.
  const requested: ReputationTab = incidentLink ? incidentPartFor(game, selection?.incidentId) : part === 'journal' ? 'journal' : 'incidents';
  const [tab, setTab] = useScreenTab<ReputationTab>(requested, `${requestId}:${selection?.intentId ?? ''}:${part}`);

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

  const open = openIncidentCount(game);
  return <div className="reputation-screen" ref={rootRef}>
    <header className="reputation-heading visually-hidden"><h2>Reputation</h2></header>
    <TrustAndIncidents game={game} canAct={canAct} onQueue={onQueue} idPrefix="reputation" activePart={tab}>
      <ScreenTabs label="Reputation" value={tab} onChange={setTab} panelId={id => 'reputation-' + id}
        tabs={[{ id: 'incidents', label: open ? `Open incidents · ${open}` : 'Open incidents' }, { id: 'history', label: 'Incident history' }, { id: 'journal', label: 'Company journal' }]} />
    </TrustAndIncidents>
    <section className="reputation-part" {...screenPanel('reputation-journal', tab === 'journal')} tabIndex={-1}>
      <h3 id="reputation-journal-title" className="visually-hidden">Company journal</h3>
      <JournalTimeline game={game} canAct={canAct} onWithdraw={onWithdraw} idPrefix="reputation-journal" />
    </section>
  </div>;
}

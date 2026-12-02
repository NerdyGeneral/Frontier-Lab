'use client';

import { useId, useState } from 'react';
import type { GameState, JournalEntry } from '../contracts/types';
import { formatMoney } from '../core/math';
import { developmentPlanForCommand } from '../modules/development-plans';
import { commandLabel, Metric, Metrics, Section } from './components';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const JOURNAL_PAGE_SIZE = 3;
/** An older page is anchored to its first immutable entry, so newly added events
 * cannot silently replace the records a player is currently reading. */
export function getJournalPage(entries: readonly JournalEntry[], anchor: string | undefined, size = JOURNAL_PAGE_SIZE) {
  const start = anchor === undefined ? 0 : entries.findIndex(entry => entry.id === anchor);
  return { start, entries: start < 0 ? [] : entries.slice(start, start + size), missing: start < 0 };
}

type JournalView = 'events' | 'queued' | 'week';
export function JournalPanel({ game, canAct = false, onWithdraw }: { game: GameState; canAct?: boolean; onWithdraw?: (commandId: string) => void }) {
  const id = useId(), [view, setView] = useState<JournalView>('events');
  const [week, setWeek] = useState('all');
  const [anchor, setAnchor] = useState<string>();
  const [queuePage, setQueuePage] = useState(0);
  const [tickWeek, setTickWeek] = useState<number | null>();
  const [phasePages, setPhasePages] = useState<Record<number, number>>({});
  const allEntries = game.journal.slice().reverse();
  const weeks = [...new Set(allEntries.map(entry => entry.week))].sort((a, b) => b - a);
  const entries = week === 'all' ? allEntries : allEntries.filter(entry => String(entry.week) === week);
  const page = getJournalPage(entries, anchor);
  const queued = game.queuedCommands.filter(command => command.companyId === game.playerCompanyId);
  const currentQueuePage = Math.min(queuePage, Math.max(0, Math.ceil(queued.length / 3) - 1));
  const selectedTickWeek = tickWeek === undefined ? game.lastTick?.week ?? null : tickWeek;
  const tick = game.lastTick?.week === selectedTickWeek ? game.lastTick : null;
  const phasePage = tick ? Math.min(phasePages[tick.week] ?? 0, Math.max(0, Math.ceil(tick.phases.length / 4) - 1)) : 0;
  const showView = (next: JournalView) => { setView(next); if (next === 'week' && tickWeek === undefined) setTickWeek(game.lastTick?.week ?? null); };
  return <Section title="Company log" id="company-log" className="log-section journal-workspace">
    <div className="journal-workspace-toolbar"><WorkspaceTabs id={id} label="Company log views" items={[{ id: 'events', label: 'Events' }, { id: 'queued', label: 'Queued · ' + queued.length }, { id: 'week', label: 'Week details' }]} value={view} onChange={showView} />
      {queued.length > 0 && <button type="button" className="journal-queue-status" onClick={() => setView('queued')}>{queued.length} action{queued.length === 1 ? '' : 's'} queued for Week {game.week + 1}</button>}
    </div>
    <div id={id + '-panel-events'} role="tabpanel" aria-labelledby={id + '-tab-events'} tabIndex={0} hidden={view !== 'events'}>
      <div className="journal-filter-row"><label className="line-control" htmlFor={id + '-week'}>Recorded week<select id={id + '-week'} value={week} onChange={event => { setWeek(event.target.value); setAnchor(undefined); }}><option value="all">All recorded weeks</option>{week !== 'all' && !weeks.some(value => String(value) === week) && <option value={week}>Week {week} · Unavailable</option>}{weeks.map(value => <option key={value} value={value}>Week {value}</option>)}</select></label><span className="small-note">{entries.length} recorded events · newest first</span></div>
      {page.missing ? <p className="small-note" role="status">The exact event that anchored this page is no longer in the saved log. <button type="button" onClick={() => setAnchor(undefined)}>Show latest recorded events</button></p>
        : page.entries.length ? <ol className="journal journal-page" start={page.start + 1}>{page.entries.map(entry => <li key={entry.id} data-journal-id={entry.id}><div className="journal-entry-meta"><strong>Week {entry.week}</strong><span>{entry.category}</span></div><div className="journal-entry-message"><p>{entry.message}</p><span className="journal-entry-id">Record {entry.id}</span></div></li>)}</ol>
          : <p className="small-note">{week === 'all' ? 'No events have been recorded yet.' : `No recorded events remain for Week ${week}. Choose another recorded week.`}</p>}
      {!page.missing && entries.length > JOURNAL_PAGE_SIZE && <nav className="focused-view-pager" aria-label="Company event pages"><button type="button" disabled={page.start === 0} onClick={() => setAnchor(entries[Math.max(0, page.start - JOURNAL_PAGE_SIZE)]?.id)}>Newer</button><span aria-live="polite">{page.start + 1}–{Math.min(entries.length, page.start + JOURNAL_PAGE_SIZE)} of {entries.length}</span><button type="button" disabled={page.start + JOURNAL_PAGE_SIZE >= entries.length} onClick={() => setAnchor(entries[page.start + JOURNAL_PAGE_SIZE]?.id)}>Older</button></nav>}
    </div>
    <div id={id + '-panel-queued'} role="tabpanel" aria-labelledby={id + '-tab-queued'} tabIndex={0} hidden={view !== 'queued'}>
      <h3>Queued for Week {game.week + 1}</h3>
      {queued.length ? <><ol className="journal journal-queue-page">{queued.slice(currentQueuePage * 3, (currentQueuePage + 1) * 3).map(command => <li key={command.id} data-command-id={command.id}><div className="journal-entry-meta"><strong>Week {game.week + 1}</strong><span>Planned action</span></div><div className="journal-entry-message"><p>{commandLabel(command.payload)}{(command.reservedCents ?? 0) > 0 ? ' · ' + formatMoney(command.reservedCents!) + ' reserved' : ''}</p><span className="journal-entry-id">Command {command.id}</span>{onWithdraw && !developmentPlanForCommand(game, command.id) && <button type="button" disabled={!canAct} aria-label={'Withdraw ' + commandLabel(command.payload)} onClick={() => onWithdraw(command.id)}>Withdraw</button>}</div></li>)}</ol><WorkspacePager label="Queued actions" page={currentQueuePage} count={queued.length} size={3} onChange={setQueuePage} /></> : <p className="small-note">No player actions are queued.</p>}
    </div>
    <div id={id + '-panel-week'} role="tabpanel" aria-labelledby={id + '-tab-week'} tabIndex={0} hidden={view !== 'week'}>
      <label className="line-control journal-tick-selector" htmlFor={id + '-tick'}>Detailed week<select id={id + '-tick'} value={selectedTickWeek === null ? '' : String(selectedTickWeek)} onChange={event => setTickWeek(event.target.value === '' ? null : Number(event.target.value))}>
        {selectedTickWeek === null && <option value="">{game.lastTick ? 'Select the latest completed week' : 'No completed week'}</option>}
        {selectedTickWeek !== null && selectedTickWeek !== game.lastTick?.week && <option value={selectedTickWeek}>Week {selectedTickWeek} · Detail no longer stored</option>}
        {game.lastTick && <option value={game.lastTick.week}>Week {game.lastTick.week} · Latest completed week</option>}
      </select></label>
      {tick ? <div className="journal-week-detail" data-tick-week={tick.week}><div><h3>Week {tick.week} simulation settlement</h3><Metrics><Metric label="Recorded expenses">{formatMoney(tick.chargedCents)}</Metric><Metric label="Recorded receipts">{formatMoney(tick.receivedCents)}</Metric><Metric label="Scheduled items remaining">{tick.scheduledCount}</Metric></Metrics><p className="small-note">These totals and phase counts cover the whole simulation, including rivals. This report is retained for the latest completed week; older recorded messages remain in Events.</p></div><div><h4>Settlement phases</h4><table className="journal-phase-table"><thead><tr><th scope="col">Phase</th><th scope="col">Facts</th><th scope="col">Events</th></tr></thead><tbody>{tick.phases.slice(phasePage * 4, (phasePage + 1) * 4).map((phase, index) => <tr key={phasePage * 4 + index}><th scope="row">{phasePage * 4 + index + 1}. {phase.phase}</th><td>{phase.facts}</td><td>{phase.events}</td></tr>)}</tbody></table><WorkspacePager label={'Week ' + tick.week + ' settlement phases'} page={phasePage} count={tick.phases.length} size={4} onChange={next => setPhasePages(current => ({ ...current, [tick.week]: next }))} /></div></div>
        : <p className="small-note" role="status">{game.lastTick ? selectedTickWeek === null ? 'Select the latest completed week to inspect its exact settlement report.' : `The detailed phase report for Week ${selectedTickWeek} is no longer stored. Select Week ${game.lastTick.week} to inspect the latest completed week; older event messages remain in Events.` : 'Your first week has not started yet.'}</p>}
    </div>
  </Section>;
}

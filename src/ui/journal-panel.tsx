'use client';

import { useState } from 'react';
import type { GameState, JournalEntry } from '../contracts/types';
import { formatMoney } from '../core/math';
import { developmentPlanForCommand } from '../modules/development-plans';
import { commandLabel, Metric, Metrics, Section } from './components';

const JOURNAL_PAGE_SIZE = 20;
export const JOURNAL_CATEGORIES: readonly { id: JournalEntry['category']; label: string }[] = [
  { id: 'command', label: 'Your decisions' }, { id: 'project', label: 'Work' }, { id: 'delivery', label: 'Customers' },
  { id: 'finance', label: 'Money' }, { id: 'market', label: 'Market' }, { id: 'system', label: 'Lab' },
];
const CATEGORY_LABEL = Object.fromEntries(JOURNAL_CATEGORIES.map(item => [item.id, item.label])) as Record<JournalEntry['category'], string>;

/** The journal entries a filter shows, newest first. */
export function filterJournal(entries: readonly JournalEntry[], { category, week, query }: { category: JournalEntry['category'] | 'all'; week: number | 'all'; query: string }) {
  const text = query.trim().toLocaleLowerCase('en-US');
  return entries.slice().reverse().filter(entry => (category === 'all' || entry.category === category) && (week === 'all' || entry.week === week)
    && (!text || entry.message.toLocaleLowerCase('en-US').includes(text)));
}

/** The company journal as one filterable timeline, with this week's queued changes and the
 * latest settlement report folded below it. */
export function JournalTimeline({ game, canAct = false, onWithdraw, idPrefix = 'journal' }: { game: GameState; canAct?: boolean; onWithdraw?: (commandId: string) => void; idPrefix?: string }) {
  const [category, setCategory] = useState<JournalEntry['category'] | 'all'>('all');
  const [week, setWeek] = useState<number | 'all'>('all');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(JOURNAL_PAGE_SIZE);
  const weeks = [...new Set(game.journal.map(entry => entry.week))].sort((a, b) => b - a);
  const entries = filterJournal(game.journal, { category, week, query });
  const queued = game.queuedCommands.filter(command => command.companyId === game.playerCompanyId);
  const tick = game.lastTick;
  const reset = () => setShown(JOURNAL_PAGE_SIZE);
  return <div className="journal-timeline">
    {queued.length > 0 && <details className="inline-details journal-queued" open>
      <summary>Queued for Week {game.week + 1} · {queued.length} {queued.length === 1 ? 'change' : 'changes'}</summary>
      <ol className="journal journal-queue-page">{queued.map(command => <li key={command.id} data-command-id={command.id}>
        <div className="journal-entry-meta"><strong>Week {game.week + 1}</strong><span>Planned</span></div>
        <div className="journal-entry-message"><p>{commandLabel(command.payload)}{(command.reservedCents ?? 0) > 0 ? ' · ' + formatMoney(command.reservedCents!) + ' reserved' : ''}</p>
          {onWithdraw && !developmentPlanForCommand(game, command.id) && <button type="button" disabled={!canAct} aria-label={'Withdraw ' + commandLabel(command.payload)} onClick={() => onWithdraw(command.id)}>Withdraw</button>}</div>
      </li>)}</ol>
    </details>}
    <div className="journal-filter-row">
      <div className="journal-category-filter" role="group" aria-label="Show events about">
        <button type="button" aria-pressed={category === 'all'} onClick={() => { setCategory('all'); reset(); }}>Everything</button>
        {JOURNAL_CATEGORIES.map(item => <button type="button" key={item.id} aria-pressed={category === item.id} onClick={() => { setCategory(item.id); reset(); }}>{item.label}</button>)}
      </div>
      <label className="line-control" htmlFor={idPrefix + '-week'}>Week<select id={idPrefix + '-week'} value={String(week)} onChange={event => { setWeek(event.target.value === 'all' ? 'all' : Number(event.target.value)); reset(); }}>
        <option value="all">All recorded weeks</option>{weeks.map(value => <option key={value} value={value}>Week {value}</option>)}
      </select></label>
      <label className="line-control" htmlFor={idPrefix + '-search'}>Search<input id={idPrefix + '-search'} type="search" value={query} onChange={event => { setQuery(event.target.value); reset(); }} /></label>
    </div>
    <p className="small-note" role="status">{entries.length} of {game.journal.length} recorded events · newest first</p>
    {entries.length ? <ol className="journal journal-page">{entries.slice(0, shown).map(entry => <li key={entry.id} data-journal-id={entry.id}>
      <div className="journal-entry-meta"><strong>Week {entry.week}</strong><span>{CATEGORY_LABEL[entry.category]}</span></div>
      <div className="journal-entry-message"><p>{entry.message}</p></div>
    </li>)}</ol> : <p className="small-note">{game.journal.length ? 'No recorded events match these filters.' : 'No events have been recorded yet.'}</p>}
    {entries.length > shown && <button type="button" className="journal-more" onClick={() => setShown(value => value + JOURNAL_PAGE_SIZE)}>Show {Math.min(JOURNAL_PAGE_SIZE, entries.length - shown)} older events</button>}
    {tick && <details className="inline-details journal-week-detail" data-tick-week={tick.week}>
      <summary>Week {tick.week} settlement report</summary>
      <Metrics><Metric label="Recorded expenses">{formatMoney(tick.chargedCents)}</Metric><Metric label="Recorded receipts">{formatMoney(tick.receivedCents)}</Metric><Metric label="Scheduled items remaining">{tick.scheduledCount}</Metric></Metrics>
      <p className="small-note">These totals cover the whole simulation, including rivals. Only the latest completed week is kept.</p>
      <div className="table-scroll"><table className="journal-phase-table"><thead><tr><th scope="col">Phase</th><th scope="col">Facts</th><th scope="col">Events</th></tr></thead>
        <tbody>{tick.phases.map((phase, index) => <tr key={index}><th scope="row">{index + 1}. {phase.phase}</th><td>{phase.facts}</td><td>{phase.events}</td></tr>)}</tbody></table></div>
    </details>}
  </div>;
}

/** Classic layout: the journal in its own section. Studio shows it inside Company → Reputation. */
export function JournalPanel({ game, canAct = false, onWithdraw }: { game: GameState; canAct?: boolean; onWithdraw?: (commandId: string) => void }) {
  return <Section title="Company log" id="company-log" className="log-section journal-workspace"><JournalTimeline game={game} canAct={canAct} onWithdraw={onWithdraw} idPrefix="company-log" /></Section>;
}

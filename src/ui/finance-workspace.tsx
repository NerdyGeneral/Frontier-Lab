'use client';

import {CompanyRequest} from './headquarters';
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CompanyReport } from './company-report';
import { formatMoney } from '../core/index';
import type { GameState } from '../contracts/types';
import { ActionControl, Metric, Metrics, Section } from './components';
import { CompanyDividends, CompanyEquity, CompanyLoans } from './finance-capital';
import { selectOwnershipSummary, selectValuation, selectWeeklyCostLines } from './finance-position';
import type { PanelProps } from './panels';
import { CashRecoveryPanel } from './cash-crisis';
import { useStudioEntryTask } from './studio-interaction-context';
import { afterNavigation } from './scroll-after-navigation';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';
import { useFitRows } from './fit-rows';
import { WorkspacePager } from './workspace-views';

/** Company → Finances: one row of tabs. Position first, then the ledger, loans,
 * equity (with buyback) and dividends. Every action is configured and confirmed in place. */
export const FINANCE_PARTS = [
  { id: 'position', title: 'Position at a glance' }, { id: 'ledger', title: 'Ledger' }, { id: 'loans', title: 'Loans' },
  { id: 'equity', title: 'Equity' }, { id: 'dividends', title: 'Dividends' }, { id:'strategy', title:'Strategy & reports' }, { id: 'company', title: 'Company name' },
] as const;
export type FinancePart = (typeof FINANCE_PARTS)[number]['id'];
export const financePartId = (part: FinancePart) => 'finances-' + part;
/** The company name is one field, so it sits under Position instead of taking a tab of its own. */
export type FinanceTab = Exclude<FinancePart, 'company'>;
export const FINANCE_TABS = FINANCE_PARTS.filter((part): part is Extract<(typeof FINANCE_PARTS)[number], { id: FinanceTab }> => part.id !== 'company');
export const financeTabFor = (part: FinancePart): FinanceTab => part === 'company' ? 'position' : part;

/** Rows on a ledger page where the window is not measured (a phone). On a desktop the page is as long as the window. */
const LEDGER_PAGE = 15;
const LEDGER_ROW_PX = 31;
type LedgerKind = 'all' | 'receipt' | 'expense';

function scrollToPart(root: HTMLElement | null, part: FinancePart) {
  const target = root?.querySelector<HTMLElement>('#' + financePartId(part));
  target?.scrollIntoView({ block: 'start', behavior: 'auto' });
  target?.focus({ preventScroll: true });
}

/** The company's ledger for the weeks the save keeps, newest first, with week, direction and text filters.
 * The list shows one screenful with a pager; each recorded week's totals sit beside it. */
export function FinanceLedger({ game }: Pick<PanelProps, 'game'>) {
  const owner = game.playerCompanyId;
  const all = useMemo(() => game.slices.company.ledger.filter(entry => entry.companyId === owner).slice().reverse(), [game, owner]);
  const weeks = [...new Set(all.map(entry => entry.week))];
  const [week, setWeek] = useState<'all' | number>('all');
  const [kind, setKind] = useState<LedgerKind>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [weekPage, setWeekPage] = useState(0);
  // Under the rows: the column headings above them count too, and the pager.
  const [listRef, size] = useFitRows<HTMLDivElement>({ rowPx: LEDGER_ROW_PX, reservePx: 78, fallback: LEDGER_PAGE, min: 5 });
  const text = query.trim().toLocaleLowerCase('en-US');
  const rows = all.filter(entry => (week === 'all' || entry.week === week) && (kind === 'all' || entry.kind === kind)
    && (!text || entry.label.toLocaleLowerCase('en-US').includes(text)));
  const total = (items: typeof rows, which: 'receipt' | 'expense') => items.filter(entry => entry.kind === which).reduce((sum, entry) => sum + entry.amountCents, 0);
  const reset = () => setPage(0);
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  // The card beside the list has a heading above its rows, so it holds one row fewer.
  const weekSize = Math.max(4, size - 1), weekCurrent = Math.min(weekPage, Math.max(0, Math.ceil(weeks.length / weekSize) - 1));
  const signed = (cents: number) => (cents < 0 ? '−' : '') + formatMoney(Math.abs(cents));
  if (all.length === 0) return <div className="finance-ledger" data-finance-ledger="">
    <p className="small-note">{game.week === 0 ? 'Your first week has not started yet. Purchases and weekly bills appear here when it does.' : 'No company transactions are recorded.'}</p>
  </div>;
  return <div className="finance-ledger" data-finance-ledger="">
    <div className="finance-ledger-list">
      <div className="finance-ledger-filters">
        <label className="line-control" htmlFor="finance-ledger-week">Week<select id="finance-ledger-week" value={String(week)} onChange={event => { setWeek(event.target.value === 'all' ? 'all' : Number(event.target.value)); reset(); }}>
          <option value="all">All {weeks.length} recorded weeks</option>{weeks.map(value => <option key={value} value={value}>Week {value}</option>)}
        </select></label>
        <div className="capital-term-choices" role="group" aria-label="Money in or out">
          {([['all', 'All'], ['receipt', 'Money in'], ['expense', 'Money out']] as const).map(([id, label]) =>
            <button type="button" key={id} aria-pressed={kind === id} onClick={() => { setKind(id); reset(); }}>{label}</button>)}
        </div>
        <label className="line-control" htmlFor="finance-ledger-search">Search<input id="finance-ledger-search" type="search" value={query} onChange={event => { setQuery(event.target.value); reset(); }} /></label>
        <p className="small-note" role="status">{rows.length} records · {formatMoney(total(rows, 'receipt'))} in · {formatMoney(total(rows, 'expense'))} out</p>
      </div>
      <div className="finance-ledger-rows" ref={listRef}>
        {rows.length ? <div className="table-scroll"><table className="compact-table finance-transactions finance-ledger-table">
          <thead><tr><th scope="col">Transaction</th><th scope="col">Direction</th><th scope="col">Week</th><th scope="col">Amount</th><th scope="col">Unpaid</th></tr></thead>
          <tbody>{rows.slice(current * size, (current + 1) * size).map(entry => <tr key={entry.id}>
            <th scope="row" title={entry.label}>{entry.label}</th><td>{entry.kind === 'receipt' ? 'Money in' : 'Money out'}</td>
            <td>{entry.week}</td><td>{entry.kind === 'receipt' ? '+' : '−'}{formatMoney(entry.amountCents)}</td><td>{entry.unpaidCents ? formatMoney(entry.unpaidCents) : '—'}</td>
          </tr>)}</tbody>
        </table></div> : <p className="small-note">No transactions match these filters.</p>}
        <WorkspacePager label="Transactions" page={current} count={rows.length} size={size} onChange={setPage} />
      </div>
    </div>
    <aside className="finance-card finance-ledger-weeks" aria-label="Totals by week">
      <h3>Week by week <span>{all.length} records over {weeks.length} {weeks.length === 1 ? 'week' : 'weeks'}</span></h3>
      <div className="table-scroll"><table className="compact-table finance-transactions">
        <thead><tr><th scope="col">Week</th><th scope="col">Money in</th><th scope="col">Money out</th><th scope="col">Net</th></tr></thead>
        <tbody>{weeks.slice(weekCurrent * weekSize, (weekCurrent + 1) * weekSize).map(value => {
          const entries = all.filter(entry => entry.week === value), received = total(entries, 'receipt'), paid = total(entries, 'expense');
          return <tr key={value} data-current={week === value || undefined}>
            <th scope="row">Week {value}</th><td>{formatMoney(received)}</td><td>{formatMoney(paid)}</td><td>{signed(received - paid)}</td>
          </tr>;
        })}</tbody>
      </table></div>
      <WorkspacePager label="Weeks" page={weekCurrent} count={weeks.length} size={weekSize} onChange={setWeekPage} />
    </aside>
  </div>;
}

function FinancePosition({ game, view, onJump }: Pick<PanelProps, 'game' | 'view'> & { onJump: (part: FinancePart) => void }) {
  const company = game.slices.company.companies[game.playerCompanyId];
  const costs = selectWeeklyCostLines(game), valuation = selectValuation(game), ownership = selectOwnershipSummary(game);
  return <div className="finance-position">
    <Metrics>
      <Metric label="Cash" className="funds">{formatMoney(company.cashCents)}</Metric>
      {view.reservedCashCents > 0 && <Metric label="Reserved for queued actions">{formatMoney(view.reservedCashCents)}</Metric>}
      <Metric label="Known costs per week">{formatMoney(costs.totalCents)}</Metric>
      <Metric label="Runway">{view.runwayWeeks === null ? 'Income covers costs' : view.runwayWeeks + ' weeks'}</Metric>
      <Metric label="Valuation">{valuation.currentCents !== null ? formatMoney(valuation.currentCents)
        : valuation.nextRoundCents !== null ? `${formatMoney(valuation.nextRoundCents)} at the ${valuation.nextRoundName}` : 'Not valued'}</Metric>
      <Metric label="You own">{(ownership.founderBps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%</Metric>
    </Metrics>
    <div className="finance-overview-grid">
      <section className="finance-card" aria-label="Known weekly costs">
        <h3>Known weekly costs <span>{formatMoney(costs.totalCents)} next week</span></h3>
        <dl className="capital-terms-list finance-cost-lines">{costs.lines.map(line => <div key={line.id} data-cost-line={line.id}><dt>{line.label}</dt><dd>{formatMoney(line.cents)}</dd></div>)}</dl>
        <p className="small-note">Bills you will pay whatever you do. Owned GPU work, its electricity and incident costs come on top and depend on the week’s work.</p>
      </section>
      <section className="finance-card" aria-label="Last week’s results">
        <h3>Last week</h3>
        <Metrics>
          <Metric label="Revenue">{formatMoney(company.lastWeek.revenueCents)}</Metric>
          <Metric label="Operating costs">{formatMoney(company.lastWeek.operatingExpenseCents)}</Metric>
          <Metric label="Operating surplus">{formatMoney(view.operatingSurplusCents)}</Metric>
          <Metric label="Cash change">{formatMoney(company.lastWeek.cashChangeCents)}</Metric>
        </Metrics>
        <p className="small-note">Runway uses last week’s recurring revenue; one-time payments add cash but not ongoing income.</p>
      </section>
    </div>
    <p className="finance-ownership-sentence">{ownership.sentence} <button type="button" className="link-button" onClick={() => onJump('equity')}>Equity and buyback</button></p>
  </div>;
}

/** One tab of the page. Its heading repeats the tab, so only screen readers get it. */
function Part({ id, title, active, children }: { id: FinanceTab; title: string; active: boolean; children: ReactNode }) {
  return <section className="finance-part" {...screenPanel(financePartId(id), active)} tabIndex={-1} data-finance-part={id}>
    <h3 className="finance-part-title visually-hidden" id={financePartId(id) + '-title'}>{title}</h3>{children}
  </section>;
}

function RenameCompany({ game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { game: GameState }) {
  const company = game.slices.company.companies[game.playerCompanyId];
  const [name, setName] = useState(company.name);
  return <div className="simple-form finance-name-form">
    <label htmlFor="company-name">Name</label>
    <input id="company-name" value={name} maxLength={48} onChange={event => setName(event.target.value)} disabled={!canAct} autoComplete="off" />
    <ActionControl game={game} payload={{ kind: 'rename_company', name }} label="Rename company" canAct={canAct} onQueue={onQueue} extraDisabled={name.trim() === company.name} />
  </div>;
}

export function CompanyFinanceWorkspace({ game, view, canAct, onQueue }: PanelProps) {
  const capitalTask = useStudioEntryTask() === 'raise-capital';
  const rootRef = useRef<HTMLDivElement>(null);
  // `#business/loans`, the cash-crisis banner and "Raise capital" open the page at Loans.
  const request=useContext(CompanyRequest);
  const reports=request?.key==='business/strategy'&&request.week===game.week;
  const [tab, setTab] = useScreenTab<FinanceTab>(capitalTask ? 'loans' : reports?'strategy':'position', capitalTask||request);
  const jump = (part: FinancePart) => { setTab(financeTabFor(part)); afterNavigation(() => scrollToPart(rootRef.current, part)); };
  useEffect(() => {
    if (!capitalTask) return;
    return afterNavigation(() => scrollToPart(rootRef.current, 'loans'));
  }, [capitalTask]);
  const part = (id: FinanceTab, children: ReactNode) => <Part id={id} title={FINANCE_TABS.find(item => item.id === id)!.title} active={tab === id}>{children}</Part>;
  return <Section title="Company finances" id="business" className="finance-page">
    <div className="finance-workspace" ref={rootRef}>
      <CashRecoveryPanel game={game} canAct={canAct} onQueue={onQueue} onOpenLoans={() => jump('loans')} />
      <ScreenTabs label="Finances" tabs={FINANCE_TABS.map(item => ({ id: item.id, label: item.id === 'position' ? 'Position' : item.title }))} value={tab} onChange={setTab} panelId={financePartId} />
      {part('position', <>
        <FinancePosition game={game} view={view} onJump={jump} />
        <section className="finance-card finance-name" id={financePartId('company')} aria-labelledby={financePartId('company') + '-title'} tabIndex={-1} data-finance-part="company">
          <h3 id={financePartId('company') + '-title'}>Company name</h3><RenameCompany game={game} canAct={canAct} onQueue={onQueue} />
        </section>
      </>)}
      {part('strategy',tab==='strategy' && <CompanyReport game={game} canAct={canAct} onQueue={onQueue} />)}
      {part('ledger', <FinanceLedger game={game} />)}
      {part('loans', <CompanyLoans game={game} canAct={canAct} onQueue={onQueue} />)}
      {part('equity', <CompanyEquity game={game} canAct={canAct} onQueue={onQueue} />)}
      {part('dividends', <CompanyDividends game={game} canAct={canAct} onQueue={onQueue} />)}
    </div>
  </Section>;
}

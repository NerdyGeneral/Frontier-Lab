'use client';

import { useState } from 'react';
import { CONTENT } from '../content/catalog';
import { formatMoney } from '../core/index';
import { getDebtServiceCents } from '../core/finance';
import { getInfrastructureBaseCost } from '../modules/compute-pools';
import { ActionControl, Metric, Metrics, Section } from './components';
import { CompanyEquity, CompanyLoans } from './finance-capital';
import type { PanelProps } from './panels';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';
import { CashRecoveryPanel } from './cash-crisis';
import { useStudioEntryTask } from './studio-interaction-context';

const FINANCE_VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'loans', label: 'Loans' },
  { id: 'equity', label: 'Equity & dividends' },
  { id: 'company', label: 'Company name' },
] as const;
type FinanceView = (typeof FINANCE_VIEWS)[number]['id'];
const TRANSACTIONS_PER_PAGE = 8;

export function CompanyFinanceWorkspace({ game, view, canAct, onQueue }: PanelProps) {
  const company = game.slices.company.companies[game.playerCompanyId];
  const capitalTask = useStudioEntryTask() === 'raise-capital';
  const [name, setName] = useState(company.name);
  const [selectedView, setSelectedView] = useState<FinanceView>(capitalTask ? 'loans' : 'overview');
  const [lastCapitalTask, setLastCapitalTask] = useState(capitalTask);
  if (capitalTask !== lastCapitalTask) {
    setLastCapitalTask(capitalTask);
    if (capitalTask) setSelectedView('loans');
  }
  const [transactionPage, setTransactionPage] = useState({ week: game.week, page: 0 });
  const entries = game.slices.company.ledger.filter(entry => entry.companyId === company.id && entry.week === game.week);
  const page = transactionPage.week === game.week
    ? Math.min(transactionPage.page, Math.max(0, Math.ceil(entries.length / TRANSACTIONS_PER_PAGE) - 1)) : 0;
  const ownedBaseCost = getInfrastructureBaseCost(game, game.playerCompanyId, CONTENT);
  const debtService = getDebtServiceCents(game);
  function openLoans() {
    setSelectedView('loans');
    requestAnimationFrame(() => {
      const tab = document.getElementById('company-finances-tab-loans');
      tab?.scrollIntoView({ block: 'center' });
      tab?.focus({ preventScroll: true });
    });
  }
  return <Section title="Company finances" id="business">
    <CashRecoveryPanel game={game} canAct={canAct} onQueue={onQueue} onOpenLoans={openLoans} />
    <div className="finance-workspace">
      <header className="finance-summary">
        <p className="company-name">{company.name}</p>
        <Metrics>
          <Metric label="Cash balance" className="funds">{formatMoney(company.cashCents)}</Metric>
          {view.reservedCashCents > 0 && <>
            <Metric label="Reserved for queued actions">{formatMoney(view.reservedCashCents)}</Metric>
            <Metric label="Cash left to spend">{formatMoney(view.availableCashCents)}</Metric>
          </>}
        </Metrics>
      </header>
      <WorkspaceTabs id="company-finances" label="Company finance views" items={FINANCE_VIEWS} value={selectedView} onChange={setSelectedView} />

      <div id="company-finances-panel-overview" role="tabpanel" aria-labelledby="company-finances-tab-overview" hidden={selectedView !== 'overview'}>
        <div className="finance-overview-grid">
          <section className="finance-card" aria-label="Last week’s results">
            <h3>Last week’s results</h3>
            <Metrics>
              <Metric label="Revenue">{formatMoney(company.lastWeek.revenueCents)}</Metric>
              <Metric label="Operating costs">{formatMoney(company.lastWeek.operatingExpenseCents)}</Metric>
              <Metric label="Operating surplus">{formatMoney(view.operatingSurplusCents)}</Metric>
              <Metric label="Cash change">{formatMoney(company.lastWeek.cashChangeCents)}</Metric>
            </Metrics>
          </section>
          <section className="finance-card" aria-label="Weekly base costs">
            <h3>Base costs <span>{formatMoney(view.weeklyBaseCostCents)} / week</span></h3>
            <Metrics>
              <Metric label="Reserved cloud">{formatMoney(view.cloudRentCents)}</Metric>
              <Metric label="Employee payroll">{formatMoney(view.payrollCents)}</Metric>
              {ownedBaseCost > 0 && <Metric label="Owned hardware and facilities">{formatMoney(ownedBaseCost)}</Metric>}
              <Metric label="Founder and overhead">{formatMoney(CONTENT.opening.overheadCentsPerWeek)}</Metric>
              {debtService > 0 && <Metric label="Debt service">{formatMoney(debtService)}</Metric>}
            </Metrics>
          </section>
        </div>
        <p className="finance-runway"><strong>Runway: {view.runwayWeeks === null ? 'Recurring income covers current costs' : view.runwayWeeks.toFixed(1) + ' weeks'}</strong><br />Uses last week’s recurring service revenue. One-time payments increase cash but do not count as ongoing income. New projects and hires change this forecast.</p>
        <p className="small-note">Cloud rent includes energy and is paid even when idle. Payroll includes onboarding and idle weeks. Owned GPU work adds variable operating costs to these fixed bills.</p>
      </div>

      <div id="company-finances-panel-transactions" role="tabpanel" aria-labelledby="company-finances-tab-transactions" hidden={selectedView !== 'transactions'}>
        <div className="finance-transactions-heading"><h3>Transactions · Week {game.week}</h3><span>{entries.length} records</span></div>
        <WorkspacePager label="Company transactions" page={page} count={entries.length} size={TRANSACTIONS_PER_PAGE} onChange={next => setTransactionPage({ week: game.week, page: next })} />
        {entries.length > 0 ? <div className="table-scroll"><table className="compact-table finance-transactions">
          <thead><tr><th scope="col">Transaction</th><th scope="col">Amount</th><th scope="col">Unpaid</th></tr></thead>
          <tbody>{entries.slice(page * TRANSACTIONS_PER_PAGE, (page + 1) * TRANSACTIONS_PER_PAGE).map(entry => <tr key={entry.id}>
            <th scope="row">{entry.label}<span className="table-subline">{entry.kind === 'receipt' ? 'Receipt' : 'Expense'}</span></th>
            <td>{formatMoney(entry.amountCents)}</td><td>{formatMoney(entry.unpaidCents)}</td>
          </tr>)}</tbody>
        </table></div> : <p className="small-note">{game.week === 0 ? 'Your first week has not started yet. Purchase costs and weekly bills will appear here when it does.' : `No company transactions were recorded in Week ${game.week}.`}</p>}
      </div>

      <div id="company-finances-panel-loans" role="tabpanel" aria-labelledby="company-finances-tab-loans" hidden={selectedView !== 'loans'}>
        <CompanyLoans game={game} canAct={canAct} onQueue={onQueue} active={selectedView === 'loans'} />
      </div>
      <div id="company-finances-panel-equity" role="tabpanel" aria-labelledby="company-finances-tab-equity" hidden={selectedView !== 'equity'}>
        <CompanyEquity game={game} canAct={canAct} onQueue={onQueue} active={selectedView === 'equity'} />
      </div>

      <div id="company-finances-panel-company" role="tabpanel" aria-labelledby="company-finances-tab-company" hidden={selectedView !== 'company'}>
        <h3>Company name</h3>
        <div className="simple-form finance-name-form">
          <label htmlFor="company-name">Name</label>
          <input id="company-name" value={name} maxLength={48} onChange={event => setName(event.target.value)} disabled={!canAct} autoComplete="off" />
          <ActionControl game={game} payload={{ kind: 'rename_company', name }} label="Rename company" canAct={canAct} onQueue={onQueue} extraDisabled={name.trim() === company.name} />
        </div>
      </div>
    </div>
  </Section>;
}

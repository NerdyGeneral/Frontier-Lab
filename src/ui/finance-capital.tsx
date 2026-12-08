'use client';

import { useState, type CSSProperties } from 'react';
import { DIVIDEND_RULES, EQUITY_BUYBACK_RULES, EQUITY_ROUNDS, INVESTOR_PRESSURE_RULES, TERM_LOAN_COVENANTS, TERM_LOAN_OPTIONS, TERM_LOAN_RULES } from '../content/finance';
import { dividendCapacity, equityBuybackQuote, investorPressure, nextEquityRoundQuote, termLoanQuote } from '../core/finance';
import { getFounderStanding } from '../modules/founder-standing';
import { emergencyLoanBlocker, inCashCrisis } from '../core/cash-crisis';
import { formatMoney, mulDiv } from '../core/math';
import { ActionControl, Metric, Metrics, parseFixed } from './components';
import type { PanelProps } from './panels';

type CapitalProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;
type Term = (typeof TERM_LOAN_OPTIONS)[number]['termWeeks'];
type Adjustment = ReturnType<typeof termLoanQuote>['adjustments'][number];

const APR_REASON: Record<Adjustment['reason'], string> = {
  'low-trust': 'Low public trust', 'high-trust': 'Strong public trust', 'recent-unsafe-answer': 'Recent harmful answer',
  'investor-confidence': 'Investor confidence (dividends)', 'investor-pressure': 'Investor pressure (dividends expected)',
};
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const signedPoints = (bps: number) => (bps > 0 ? '+' : '') + (bps / 100).toLocaleString('en-US') + ' pp';

function LoanPricing({ baseAprBps, adjustments }: { baseAprBps: number; adjustments: readonly Adjustment[] }) {
  return <dl className="capital-terms-list" aria-label="APR breakdown">
    <div><dt>Term base APR</dt><dd>{percent(baseAprBps)}</dd></div>
    {adjustments.map(({ reason, deltaBps }) => <div key={reason}><dt>{APR_REASON[reason]}</dt><dd>{signedPoints(deltaBps)}</dd></div>)}
  </dl>;
}

function LoanCovenant({ strikes = 0, rateIncrease }: { strikes?: number; rateIncrease?: number }) {
  const covenant = TERM_LOAN_COVENANTS;
  return <section className="finance-card" aria-label="Trust covenant">
    <h3>Trust covenant</h3>
    {rateIncrease !== undefined ? <p>The trust covenant has applied a {rateIncrease / 100} percentage-point increase.</p>
      : <p>After {covenant.strikeWeeks} consecutive settlements below {percent(covenant.trustFloorBps)} public trust, the APR rises by {covenant.stepUpBps / 100} percentage points once.</p>}
    {strikes > 0 && rateIncrease === undefined && <p className="capital-warning">{strikes} of {covenant.strikeWeeks} consecutive settlements below the trust floor.</p>}
    <p>Dividends are unavailable while a loan is outstanding.</p>
    <a href="#public-trust">View Public trust</a>
  </section>;
}

export function CompanyLoans({ game, canAct, onQueue, active = true }: CapitalProps & { active?: boolean }) {
  const [termWeeks, setTermWeeks] = useState<Term>(TERM_LOAN_OPTIONS[0].termWeeks);
  const [amount, setAmount] = useState<string | null>(null);
  if (!active) return null;
  const company = game.slices.company.companies[game.playerCompanyId];
  const { termLoan: loan, closedLoans } = company.finance;
  const distressed = inCashCrisis(game);
  const minimum = TERM_LOAN_RULES.minimumCents;
  const parsed = amount === null ? minimum : parseFixed(amount, 2);
  const quote = termLoanQuote(game, termWeeks, parsed ?? minimum);
  const hasAmountRange = quote.limitCents >= minimum;
  const sliderAmount = Math.min(Math.max(parsed ?? minimum, minimum), quote.limitCents);
  const payload = parsed === null ? null : { kind: 'take_term_loan' as const, amountCents: parsed, termWeeks };

  return <div className="capital-workspace">
    <div className="capital-columns">
      {loan ? <section className="finance-card" aria-label="Active term loan">
        <h3>Active term loan</h3>
        <Metrics>
          <Metric label="Remaining balance">{formatMoney(loan.balanceCents)}</Metric>
          <Metric label="Weekly payment">{formatMoney(loan.weeklyPaymentCents)}</Metric>
          <Metric label="Current APR">{percent(loan.aprBps)}</Metric>
          <Metric label="Weeks remaining">{loan.termWeeks - loan.elapsedWeeks}</Metric>
          <Metric label="Original principal">{formatMoney(loan.principalCents)}</Metric>
          <Metric label="Interest paid">{formatMoney(loan.interestPaidCents)}</Metric>
        </Metrics>
        <LoanPricing baseAprBps={loan.pricing.optionAprBps} adjustments={loan.pricing.adjustments} />
        {loan.steppedUp && <p className="small-note">The APR when you borrowed was {percent(loan.baseAprBps)}.</p>}
        <ActionControl game={game} payload={{ kind: 'repay_term_loan' }} label="Repay term loan early" canAct={canAct} onQueue={onQueue} />
      </section> : <section className="finance-card" aria-label="Term loan quote">
        <h3>Term loan quote</h3>
        {distressed && <p>{formatMoney(company.arrearsCents)} of bills are unpaid. A funded loan contributes cash at the next settlement.</p>}
        <div className="capital-form-row">
          <span id="term-loan-term">Loan term</span>
          <div className="capital-term-choices" role="group" aria-labelledby="term-loan-term">
            {TERM_LOAN_OPTIONS.map(option => <button type="button" key={option.termWeeks} aria-pressed={termWeeks === option.termWeeks}
              onClick={() => setTermWeeks(option.termWeeks)}>{option.termWeeks} weeks</button>)}
          </div>
          <label htmlFor="term-loan-amount">Amount in dollars</label>
          <input id="term-loan-amount" type="number" inputMode="decimal" min={minimum / 100} max={hasAmountRange ? quote.limitCents / 100 : undefined}
            step={TERM_LOAN_RULES.stepCents / 100} value={amount ?? String(minimum / 100)} onChange={event => setAmount(event.target.value)} />
        </div>
        {hasAmountRange && <input className="capital-slider" type="range" aria-label="Term loan amount" min={minimum / 100} max={quote.limitCents / 100}
          step={TERM_LOAN_RULES.stepCents / 100} value={sliderAmount / 100}
          aria-valuetext={formatMoney(sliderAmount)} onChange={event => setAmount(event.target.value)} />}
        <Metrics>
          <Metric label="Borrowing limit">{formatMoney(quote.limitCents)}</Metric>
          <Metric label="Available weekly margin">{formatMoney(quote.marginCents)}</Metric>
          <Metric label="Quoted APR">{percent(quote.aprBps)}</Metric>
          {quote.weeklyPaymentCents > 0 && <>
            <Metric label="Weekly payment">{formatMoney(quote.weeklyPaymentCents)}</Metric>
            <Metric label="Total interest at this rate">{formatMoney(quote.totalInterestCents)}</Metric>
          </>}
        </Metrics>
        <LoanPricing baseAprBps={quote.baseAprBps} adjustments={quote.adjustments} />
        <ActionControl game={game} payload={payload} label="Take term loan" canAct={canAct} onQueue={onQueue} taskAction="raise-capital"
          emptyReason="Enter a loan amount in dollars." />
      </section>}
      <div className="capital-side">
        <LoanCovenant strikes={loan?.covenantStrikes} rateIncrease={loan?.steppedUp ? loan.aprBps - loan.baseAprBps : undefined} />
        <section className="finance-card" aria-label="Emergency loan">
          <h3>Emergency loan</h3>
          {company.loan ? <>
            <Metrics>
              <Metric label="Left to repay">{formatMoney(company.loan.remainingCents)}</Metric>
              <Metric label="Weekly payment">{formatMoney(company.loan.weeklyPaymentCents)}</Metric>
              <Metric label="Drawn">Week {company.loan.takenWeek}</Metric>
              <Metric label="Original principal">{formatMoney(company.loan.principalCents)}</Metric>
            </Metrics>
            <ActionControl game={game} payload={{ kind: 'repay_emergency_loan' }} label="Repay emergency loan early" canAct={canAct} onQueue={onQueue} />
          </> : <p>{emergencyLoanBlocker(game, company.id) ?? 'Use the emergency loan offer in Cash recovery above.'}</p>}
        </section>
      </div>
    </div>

    <section className="finance-card" aria-label="Closed term loans">
      <h3>Closed term loans</h3>
      {closedLoans.length ? <div className="table-scroll"><table className="compact-table finance-transactions">
        <thead><tr><th scope="col">Drawn</th><th scope="col">Closed</th><th scope="col">Principal</th><th scope="col">Interest paid</th></tr></thead>
        <tbody>{[...closedLoans].reverse().map(record => <tr key={record.id}>
          <th scope="row">Week {record.takenWeek}</th><td>Week {record.closedWeek}{record.early ? ' · early repayment' : ''}</td>
          <td>{formatMoney(record.principalCents)}</td><td>{formatMoney(record.interestPaidCents)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="small-note">No closed term loans.</p>}
    </section>
  </div>;
}

const FINANCE_GATE_LINKS = {
  accounts: '#market', revenue: '#business', research: '#research', evidence: '#models', trust: '#public-trust',
};

export function CompanyEquity({ game, canAct, onQueue, active = true }: CapitalProps & { active?: boolean }) {
  const [dividend, setDividend] = useState('');
  const [tranches, setTranches] = useState(1);
  if (!active) return null;
  const company = game.slices.company.companies[game.playerCompanyId];
  const { rounds, dividends, founderProceedsCents, investorProceedsCents, termLoan } = company.finance;
  const next = nextEquityRoundQuote(game);
  const nextDefinition = EQUITY_ROUNDS.find(round => round.id === next?.roundId);
  const gates = next && nextDefinition ? next.gates.filter(gate => {
    switch (gate.kind) {
      case 'order': return !gate.met;
      case 'accounts': return nextDefinition.minPaidAccounts > 0;
      case 'revenue': return nextDefinition.minWeeklyRecurringRevenueCents > 0;
      case 'trust': return nextDefinition.minTrustBps > 0;
      default: return true;
    }
  }) : [];
  const capacity = dividendCapacity(game);
  const amountCents = parseFixed(dividend, 2);
  const payload = amountCents === null ? null : { kind: 'pay_dividend' as const, amountCents };
  const founder = company.founderOwnershipBps;
  const ownershipStyle = { '--founder-share': `${founder / 100}%` } as CSSProperties;
  const standing = getFounderStanding(game), pressure = investorPressure(game);
  const buyback = founder < 10_000 && rounds.length ? equityBuybackQuote(game, tranches) : null;

  return <div className="capital-workspace">
    <div className="capital-columns">
      <section className="finance-card" aria-label="Equity rounds">
        <h3>Equity rounds</h3>
        <div className="table-scroll"><table className="compact-table finance-transactions">
          <thead><tr><th scope="col">Round</th><th scope="col">Investment</th><th scope="col">Stake sold</th><th scope="col">Status</th></tr></thead>
          <tbody>{EQUITY_ROUNDS.map(round => {
            const record = rounds.find(entry => entry.roundId === round.id);
            const current = next?.roundId === round.id ? next : null;
            const stake = record?.stakeBps ?? current?.stakeBps;
            return <tr key={round.id}>
              <th scope="row">{round.name}</th><td>{formatMoney(record?.amountCents ?? round.amountCents)}</td>
              <td>{stake === undefined ? '—' : percent(stake)}</td>
              <td>{record ? 'Raised · Week ' + record.week : current ? 'Next' : 'Later round'}</td>
            </tr>;
          })}</tbody>
        </table></div>
        {next && nextDefinition && <div className="capital-round-detail">
          <h4>{nextDefinition.name} requirements</h4>
          <ul className="capital-gates">{gates.map(gate => <li key={gate.kind} data-met={gate.met}>
            <span>{gate.met ? 'Met' : 'Needed'}</span>
            {gate.kind === 'order' ? gate.detail : <a href={FINANCE_GATE_LINKS[gate.kind]}>{gate.detail}</a>}
          </li>)}</ul>
          <Metrics>
            <Metric label="Model evidence score">{next.bestScoreBps ? percent(next.bestScoreBps) : 'Awaiting evidence'}</Metric>
            <Metric label="Public trust">{percent(next.trustBps)}</Metric>
            <Metric label="Valuation multiplier">{(next.valuationMultiplierBps / 10_000).toLocaleString('en-US', { maximumFractionDigits: 4 })}×</Metric>
            <Metric label="Investor confidence (dividends)">{next.investorConfidenceBps ? '+' + percent(next.investorConfidenceBps) : 'None'}</Metric>
            <Metric label="Founder ownership after round">{percent(next.founderAfterBps)}</Metric>
          </Metrics>
          {next.distressed && <p className="capital-warning">Distressed terms sell a larger stake while the company is in cash recovery.</p>}
          <ActionControl game={game} payload={{ kind: 'raise_equity_round', roundId: next.roundId }} label={`Raise ${nextDefinition.name.toLowerCase()}`}
            canAct={canAct} onQueue={onQueue} taskAction="raise-capital" />
        </div>}
      </section>
      <div className="capital-side">
        <section className="finance-card" aria-label="Ownership and proceeds">
          <h3>Ownership and proceeds</h3>
          <div className="capital-ownership">
            <div className="capital-ownership-chart" style={ownershipStyle} aria-hidden="true" />
            <Metrics>
              <Metric label="Founder ownership">{percent(founder)}</Metric>
              <Metric label="Investor ownership">{percent(10_000 - founder)}</Metric>
              <Metric label="Founder proceeds">{formatMoney(founderProceedsCents)}</Metric>
              <Metric label="Investor proceeds">{formatMoney(investorProceedsCents)}</Metric>
            </Metrics>
          </div>
          <p className="small-note">Ownership weights endings and ambitions at {percent(standing.weightBps)} (standing {standing.standingPoints} of {standing.fullOwnershipPoints} points){pressure.active
            ? `; investors expect ${formatMoney(pressure.expectedDividendsCents)} of dividends a year, ${formatMoney(pressure.paidDividendsCents)} paid, which lowers the next valuation by ${percent(pressure.valuationPenaltyBps)} and raises the next loan by ${percent(pressure.aprPenaltyBps)}`
            : `; below ${percent(INVESTOR_PRESSURE_RULES.founderBelowBps)} ownership, a profitable company that pays too little in dividends gets costlier capital`}.</p>
          {buyback && <div className="capital-form-row">
            <label htmlFor="equity-buyback-steps">Buy back steps of {percent(EQUITY_BUYBACK_RULES.stepBps)}</label>
            <input id="equity-buyback-steps" type="number" min={1} max={EQUITY_BUYBACK_RULES.maxTranchesPerCommand} step={1} value={tranches}
              onChange={event => setTranches(Math.max(1, Math.floor(Number(event.target.value) || 1)))} />
          </div>}
          {buyback && <Metrics>
            <Metric label="Buyback price">{formatMoney(buyback.priceCents)}</Metric>
            <Metric label="Ownership after">{percent(buyback.founderBeforeBps)} → {percent(buyback.founderAfterBps)}</Metric>
            <Metric label="Standing weight after">{percent(buyback.standingWeightAfterBps)}</Metric>
            <Metric label="Investor pressure after">{buyback.pressureAfter.active ? '−' + percent(buyback.pressureAfter.valuationPenaltyBps) + ' valuation' : 'None'}</Metric>
          </Metrics>}
          {buyback && <ActionControl game={game} payload={{ kind: 'buy_back_equity', tranches }} label="Buy back equity" canAct={canAct} onQueue={onQueue} />}
        </section>
        <section className="finance-card" aria-label="Dividend">
          <h3>Dividend</h3>
          <Metrics><Metric label="Available to distribute">{formatMoney(capacity)}</Metric></Metrics>
          {termLoan || company.loan ? <p>Repay your outstanding loan before paying a dividend.</p>
            : <p className="small-note">Distribution keeps {DIVIDEND_RULES.reserveWeeks} weeks of known costs in reserve.</p>}
          <div className="capital-form-row">
            <label htmlFor="dividend-amount">Dividend in dollars</label>
            <input id="dividend-amount" type="number" inputMode="decimal" min={DIVIDEND_RULES.minimumCents / 100}
              max={capacity >= DIVIDEND_RULES.minimumCents ? capacity / 100 : undefined} step="0.01" value={dividend}
              onChange={event => setDividend(event.target.value)} />
          </div>
          {amountCents !== null && <p className="small-note">Founder share: {formatMoney(mulDiv(amountCents, founder, 10_000))}.</p>}
          <ActionControl game={game} payload={payload} label="Pay dividend" canAct={canAct} onQueue={onQueue} emptyReason="Enter a dividend amount in dollars." />
        </section>
      </div>
    </div>

    {dividends.length > 0 && <section className="finance-card" aria-label="Dividend history">
      <h3>Dividend history</h3>
      <div className="table-scroll"><table className="compact-table finance-transactions">
        <thead><tr><th scope="col">Week</th><th scope="col">Total paid</th><th scope="col">Founder share</th></tr></thead>
        <tbody>{[...dividends].reverse().map(entry => <tr key={entry.commandId}>
          <th scope="row">{entry.week}</th><td>{formatMoney(entry.amountCents)}</td><td>{formatMoney(entry.founderCents)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </div>;
}

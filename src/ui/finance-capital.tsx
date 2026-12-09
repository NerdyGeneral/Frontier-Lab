'use client';

import { useState, type CSSProperties } from 'react';
import { DIVIDEND_RULES, EQUITY_BUYBACK_RULES, EQUITY_ROUNDS, INVESTOR_PRESSURE_RULES, TERM_LOAN_COVENANTS, TERM_LOAN_OPTIONS, TERM_LOAN_RULES } from '../content/finance';
import { dividendCapacity, equityBuybackQuote, nextEquityRoundQuote, termLoanQuote } from '../core/finance';
import { emergencyLoanBlocker, emergencyLoanTerms, inCashCrisis } from '../core/cash-crisis';
import { CONTENT } from '../content/catalog';
import { formatMoney, mulDiv } from '../core/math';
import { ActionControl, Metric, Metrics, parseFixed } from './components';
import { selectDividendEffect, selectOwnershipSummary } from './finance-position';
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
const pp = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' pp';

function LoanPricing({ baseAprBps, adjustments }: { baseAprBps: number; adjustments: readonly Adjustment[] }) {
  return <dl className="capital-terms-list" aria-label="APR breakdown">
    <div><dt>Term base APR</dt><dd>{percent(baseAprBps)}</dd></div>
    {adjustments.map(({ reason, deltaBps }) => <div key={reason}><dt>{APR_REASON[reason]}</dt><dd>{signedPoints(deltaBps)}</dd></div>)}
  </dl>;
}

/** Term loan, emergency loan and closed loans: what each costs, taken and repaid inline. */
export function CompanyLoans({ game, canAct, onQueue }: CapitalProps) {
  const [termWeeks, setTermWeeks] = useState<Term>(TERM_LOAN_OPTIONS[0].termWeeks);
  const [amount, setAmount] = useState<string | null>(null);
  const company = game.slices.company.companies[game.playerCompanyId];
  const { termLoan: loan, closedLoans } = company.finance;
  const distressed = inCashCrisis(game);
  const minimum = TERM_LOAN_RULES.minimumCents;
  const parsed = amount === null ? minimum : parseFixed(amount, 2);
  const quote = termLoanQuote(game, termWeeks, parsed ?? minimum);
  const hasAmountRange = quote.limitCents >= minimum;
  const sliderAmount = Math.min(Math.max(parsed ?? minimum, minimum), quote.limitCents);
  const payload = parsed === null ? null : { kind: 'take_term_loan' as const, amountCents: parsed, termWeeks };
  const covenant = TERM_LOAN_COVENANTS;
  const emergencyBlocker = emergencyLoanBlocker(game, company.id);
  const emergency = emergencyLoanTerms(game, CONTENT, company.id);

  return <div className="capital-workspace">
    <div className="capital-columns">
      {loan ? <section className="finance-card" aria-label="Active term loan">
        <h3>Term loan</h3>
        <p>{formatMoney(loan.balanceCents)} left to repay at {formatMoney(loan.weeklyPaymentCents)} a week for {loan.termWeeks - loan.elapsedWeeks} more weeks.</p>
        <Metrics>
          <Metric label="Current APR">{percent(loan.aprBps)}</Metric>
          <Metric label="Original principal">{formatMoney(loan.principalCents)}</Metric>
          <Metric label="Interest paid so far">{formatMoney(loan.interestPaidCents)}</Metric>
        </Metrics>
        <LoanPricing baseAprBps={loan.pricing.optionAprBps} adjustments={loan.pricing.adjustments} />
        {loan.steppedUp && <p className="small-note">The trust covenant raised the APR from {percent(loan.baseAprBps)}.</p>}
        {!loan.steppedUp && loan.covenantStrikes > 0 && <p className="capital-warning">{loan.covenantStrikes} of {covenant.strikeWeeks} consecutive settlements below the trust floor.</p>}
        <p className="small-note">Repaying early pays the remaining balance at the next weekly boundary, if cash remains after that week’s bills.</p>
        <ActionControl game={game} payload={{ kind: 'repay_term_loan' }} label="Repay term loan early" canAct={canAct} onQueue={onQueue} />
      </section> : <section className="finance-card" aria-label="Term loan quote">
        <h3>Term loan</h3>
        <p>Borrow against your recurring revenue and operating margin, repaid weekly over 52 or 104 weeks.</p>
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
        <section className="finance-card" aria-label="Emergency loan">
          <h3>Emergency loan</h3>
          {company.loan ? <>
            <p>{formatMoney(company.loan.remainingCents)} left to repay at {formatMoney(company.loan.weeklyPaymentCents)} a week. Drawn in Week {company.loan.takenWeek} for {formatMoney(company.loan.principalCents)}.</p>
            <ActionControl game={game} payload={{ kind: 'repay_emergency_loan' }} label="Repay emergency loan early" canAct={canAct} onQueue={onQueue} />
          </> : <p>{emergencyBlocker ?? `Available now: ${formatMoney(emergency.principalCents)}, repaid at ${formatMoney(emergency.weeklyPaymentCents)} a week for ${emergency.termWeeks} weeks. Take it under Cash crisis at the top of this page.`}</p>}
        </section>
        <section className="finance-card" aria-label="Trust covenant">
          <h3>What a loan costs besides interest</h3>
          <p>After {covenant.strikeWeeks} consecutive settlements below {percent(covenant.trustFloorBps)} public trust, a term loan’s APR rises by {covenant.stepUpBps / 100} percentage points once.</p>
          <p>While any loan is outstanding you cannot pay dividends or buy back equity.</p>
          <a href="#public-trust">View public trust</a>
        </section>
      </div>
    </div>
    {closedLoans.length > 0 && <details className="inline-details finance-closed-loans">
      <summary>Closed term loans · {closedLoans.length}</summary>
      <div className="table-scroll"><table className="compact-table finance-transactions">
        <thead><tr><th scope="col">Drawn</th><th scope="col">Closed</th><th scope="col">Principal</th><th scope="col">Interest paid</th></tr></thead>
        <tbody>{[...closedLoans].reverse().map(record => <tr key={record.id}>
          <th scope="row">Week {record.takenWeek}</th><td>Week {record.closedWeek}{record.early ? ' · early repayment' : ''}</td>
          <td>{formatMoney(record.principalCents)}</td><td>{formatMoney(record.interestPaidCents)}</td>
        </tr>)}</tbody>
      </table></div>
    </details>}
  </div>;
}

const FINANCE_GATE_LINKS = {
  accounts: '#market', revenue: '#business', research: '#research', evidence: '#models', trust: '#public-trust',
};

/** Equity rounds, ownership in plain words and the buyback with its before/after preview. */
export function CompanyEquity({ game, canAct, onQueue }: CapitalProps) {
  const [tranches, setTranches] = useState(1);
  const company = game.slices.company.companies[game.playerCompanyId];
  const { rounds, founderProceedsCents, investorProceedsCents } = company.finance;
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
  const founder = company.founderOwnershipBps;
  const ownershipStyle = { '--founder-share': `${founder / 100}%` } as CSSProperties;
  const ownership = selectOwnershipSummary(game);
  const maxTranches = Math.max(1, Math.min(EQUITY_BUYBACK_RULES.maxTranchesPerCommand, Math.ceil((10_000 - founder) / EQUITY_BUYBACK_RULES.stepBps)));
  const steps = Math.min(tranches, maxTranches);
  const buyback = founder < 10_000 && rounds.length ? equityBuybackQuote(game, steps) : null;
  const pressureLine = (active: boolean, valuationBps: number, aprBps: number) => active ? `next round −${percent(valuationBps)}, next loan +${pp(aprBps)}` : 'none';

  return <div className="capital-workspace capital-equity">
    <section className="finance-card capital-ownership-card" aria-label="Ownership">
      <h3>Ownership</h3>
      <div className="capital-ownership">
        <div className="capital-ownership-chart" style={ownershipStyle} aria-hidden="true" />
        <Metrics>
          <Metric label="You own">{percent(founder)}</Metric>
          <Metric label="Investors own">{percent(10_000 - founder)}</Metric>
          <Metric label="Paid to you so far">{formatMoney(founderProceedsCents)}</Metric>
          <Metric label="Paid to investors so far">{formatMoney(investorProceedsCents)}</Metric>
        </Metrics>
      </div>
      <p className="finance-ownership-sentence">{ownership.sentence}</p>
    </section>
    <div className="capital-columns">
      <section className="finance-card capital-rounds-card" aria-label="Equity rounds">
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
          <h4>{nextDefinition.name}: what it needs</h4>
          <ul className="capital-gates">{gates.map(gate => <li key={gate.kind} data-met={gate.met}>
            <span>{gate.met ? 'Met' : 'Needed'}</span>
            {gate.kind === 'order' ? gate.detail : <a href={FINANCE_GATE_LINKS[gate.kind]}>{gate.detail}</a>}
          </li>)}</ul>
          <Metrics>
            <Metric label="Model evidence score">{next.bestScoreBps ? percent(next.bestScoreBps) : 'Awaiting evidence'}</Metric>
            <Metric label="Public trust">{percent(next.trustBps)}</Metric>
            <Metric label="Valuation multiplier">{(next.valuationMultiplierBps / 10_000).toLocaleString('en-US', { maximumFractionDigits: 4 })}×</Metric>
            <Metric label="Dividend confidence">{next.investorConfidenceBps ? (next.investorConfidenceBps > 0 ? '+' : '−') + percent(Math.abs(next.investorConfidenceBps)) : 'None'}</Metric>
            <Metric label="You would own after">{percent(next.founderAfterBps)}</Metric>
          </Metrics>
          {next.founderAfterBps < INVESTOR_PRESSURE_RULES.founderBelowBps && founder >= INVESTOR_PRESSURE_RULES.founderBelowBps
            && <p className="capital-warning">This round takes you below {percent(INVESTOR_PRESSURE_RULES.founderBelowBps)}: investors will then expect dividends.</p>}
          {next.distressed && <p className="capital-warning">Distressed terms sell a larger stake while the company is in cash recovery.</p>}
          <ActionControl game={game} payload={{ kind: 'raise_equity_round', roundId: next.roundId }} label={`Raise ${nextDefinition.name.toLowerCase()}`}
            canAct={canAct} onQueue={onQueue} taskAction="raise-capital" />
        </div>}
      </section>
      <section className="finance-card" aria-label="Buy back equity" id="finances-buyback">
        <h3>Buy back equity</h3>
        {!rounds.length ? <p>After your first equity round you can buy investors’ shares back here, {percent(EQUITY_BUYBACK_RULES.stepBps)} at a time.</p>
          : founder >= 10_000 ? <p>You own the whole company. There is nothing to buy back.</p>
            : buyback && <>
              <p>Buy shares back from investors at today’s valuation plus a {percent(EQUITY_BUYBACK_RULES.premiumBps)} premium, {percent(EQUITY_BUYBACK_RULES.stepBps)} of the company per step. The shares are cancelled.</p>
              <div className="capital-form-row">
                <span id="equity-buyback-steps-label">Steps</span>
                <div className="capital-stepper" role="group" aria-labelledby="equity-buyback-steps-label">
                  <button type="button" aria-label="One step fewer" disabled={steps <= 1} onClick={() => setTranches(Math.max(1, steps - 1))}>−</button>
                  <output aria-live="polite">{steps} × {percent(EQUITY_BUYBACK_RULES.stepBps)}</output>
                  <button type="button" aria-label="One step more" disabled={steps >= maxTranches} onClick={() => setTranches(Math.min(maxTranches, steps + 1))}>+</button>
                </div>
              </div>
              <dl className="capital-terms-list finance-buyback-preview" aria-label="Buyback preview">
                <div><dt>Price</dt><dd>{formatMoney(buyback.priceCents)}</dd></div>
                <div><dt>At valuation / premium</dt><dd>{formatMoney(buyback.baseCents)} + {formatMoney(buyback.premiumCents)}</dd></div>
                <div><dt>You own</dt><dd>{percent(buyback.founderBeforeBps)} → {percent(buyback.founderAfterBps)}</dd></div>
                <div><dt>Standing weight</dt><dd>{percent(buyback.standingWeightBeforeBps)} → {percent(buyback.standingWeightAfterBps)}</dd></div>
                <div><dt>Investor pressure</dt><dd>{pressureLine(buyback.pressureBefore.active, buyback.pressureBefore.valuationPenaltyBps, buyback.pressureBefore.aprPenaltyBps)} → {pressureLine(buyback.pressureAfter.active, buyback.pressureAfter.valuationPenaltyBps, buyback.pressureAfter.aprPenaltyBps)}</dd></div>
                <div><dt>Cash you can spend</dt><dd>{formatMoney(buyback.capacityCents)}</dd></div>
              </dl>
              {buyback.reason && <p className="capital-warning" role="status">{buyback.reason}</p>}
              <ActionControl game={game} payload={{ kind: 'buy_back_equity', tranches: steps }} label="Buy back equity" canAct={canAct} onQueue={onQueue} />
            </>}
      </section>
    </div>
  </div>;
}

/** Dividends: what one buys (confidence on the next financing), with the engine's numbers. */
export function CompanyDividends({ game, canAct, onQueue }: CapitalProps) {
  const [dividend, setDividend] = useState('');
  const company = game.slices.company.companies[game.playerCompanyId];
  const { dividends, termLoan } = company.finance;
  const capacity = dividendCapacity(game);
  const amountCents = parseFixed(dividend, 2);
  const payload = amountCents === null ? null : { kind: 'pay_dividend' as const, amountCents };
  const sampleCents = amountCents ?? Math.max(DIVIDEND_RULES.minimumCents, capacity);
  const effect = selectDividendEffect(game, sampleCents);
  const bonus = (bps: number) => bps ? '+' + percent(bps) : 'none';
  const discount = (bps: number) => bps ? '−' + pp(bps) : 'none';
  const founder = company.founderOwnershipBps;
  const blocked = !!(termLoan || company.loan);
  return <div className="capital-workspace">
    <div className="capital-columns">
      <section className="finance-card" aria-label="Pay a dividend">
        <h3>Pay a dividend</h3>
        <p>A dividend pays cash to the owners: {percent(founder)} to you, the rest to investors. In return, investors give you better terms on your next equity round or term loan, for 52 weeks.</p>
        <Metrics><Metric label="Available to pay">{formatMoney(capacity)}</Metric></Metrics>
        {blocked ? <p className="capital-warning">Repay your outstanding loan before paying a dividend.</p>
          : <p className="small-note">You keep {DIVIDEND_RULES.reserveWeeks} weeks of known costs in reserve. The minimum is {formatMoney(DIVIDEND_RULES.minimumCents)}.</p>}
        <div className="capital-form-row">
          <label htmlFor="dividend-amount">Dividend in dollars</label>
          <input id="dividend-amount" type="number" inputMode="decimal" min={DIVIDEND_RULES.minimumCents / 100}
            max={capacity >= DIVIDEND_RULES.minimumCents ? capacity / 100 : undefined} step="0.01" value={dividend}
            onChange={event => setDividend(event.target.value)} />
        </div>
        {amountCents !== null && <p className="small-note">You receive {formatMoney(mulDiv(amountCents, founder, 10_000))}.</p>}
        <ActionControl game={game} payload={payload} label="Pay dividend" canAct={canAct} onQueue={onQueue} emptyReason="Enter a dividend amount in dollars." />
      </section>
      <section className="finance-card" aria-label="What a dividend buys">
        <h3>What {formatMoney(sampleCents)} in dividends buys</h3>
        <p className="small-note">{effect.countedCents > 0 ? `${formatMoney(effect.countedCents)} of earlier dividends already count toward your next financing.` : 'No dividend counts toward your next financing yet.'} A dividend backs only the next round or loan after it.</p>
        <dl className="capital-terms-list finance-dividend-effect" aria-label="Dividend effect">
          {effect.round && <div><dt>{effect.round.name} valuation</dt><dd>{bonus(effect.round.beforeBps)} → {bonus(effect.round.afterBps)}</dd></div>}
          {effect.loan && <div><dt>{formatMoney(effect.loan.amountCents)} · {effect.loan.termWeeks}-week loan APR</dt><dd>{discount(effect.loan.beforeBps)} → {discount(effect.loan.afterBps)}</dd></div>}
          {effect.pressure && <div><dt>Investors expect this year</dt><dd>{formatMoney(effect.pressure.paidCents + sampleCents)} of {formatMoney(effect.pressure.expectedCents)}</dd></div>}
        </dl>
        <p className="small-note">The bonus is at most +{percent(effect.maxValuationBonusBps)} on a valuation and −{pp(effect.maxAprDiscountBps)} on a loan: always worth less than the cash paid.</p>
      </section>
    </div>
    {dividends.length > 0 && <details className="inline-details">
      <summary>Dividend history · {dividends.length}</summary>
      <div className="table-scroll"><table className="compact-table finance-transactions">
        <thead><tr><th scope="col">Week</th><th scope="col">Total paid</th><th scope="col">Your share</th></tr></thead>
        <tbody>{[...dividends].reverse().map(entry => <tr key={entry.commandId}>
          <th scope="row">{entry.week}</th><td>{formatMoney(entry.amountCents)}</td><td>{formatMoney(entry.founderCents)}</td>
        </tr>)}</tbody>
      </table></div>
    </details>}
  </div>;
}

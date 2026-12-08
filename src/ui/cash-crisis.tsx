'use client';

import { CONTENT } from '../content/catalog';
import type { CommandPayload, GameState } from '../contracts/types';
import { CRISIS_WEEKS, emergencyLoanBlocker, emergencyLoanTerms, isBankrupt } from '../core/cash-crisis';
import { nextEquityRoundQuote } from '../core/finance';
import { formatMoney } from '../core/math';
import { RESOURCE_SCALE } from '../contracts/types';
import { getPayrollCents } from '../modules/company';
import { ActionControl } from './components';

const LOAN: CommandPayload = { kind: 'take_emergency_loan' };
const weeks = (count: number) => count + (count === 1 ? ' week' : ' weeks');

/** How long the player has, counted in settlements still to come. */
export function crisisWeeksLeft(game: GameState): number | null {
  const company = game.slices.company.companies[game.playerCompanyId];
  return company.crisis && !isBankrupt(company) ? Math.max(0, company.crisis.deadlineWeek - game.week) : null;
}

/** A one-line strip shown on every screen while bills are unpaid. */
export function CashCrisisBanner({ game, onOpen }: { game: GameState; onOpen: () => void }) {
  const company = game.slices.company.companies[game.playerCompanyId];
  if (isBankrupt(company)) return <div className="cash-crisis-banner ended" role="status">
    <p><strong>This run has ended.</strong> {formatMoney(company.arrearsCents)} of bills were still unpaid when the recovery window closed in Week {company.bankruptWeek}. You can review the company, download its save, or start a new lab.</p>
  </div>;
  const left = crisisWeeksLeft(game);
  if (left === null || company.arrearsCents <= 0) return null;
  return <div className="cash-crisis-banner" role="status">
    <p><strong>Cash crisis.</strong> {formatMoney(company.arrearsCents)} of bills are unpaid. {left > 0 ? `${weeks(left)} left to clear them` : 'This is the last week to clear them'}, or the run ends. Only cost-cutting and financing are available until then.</p>
    <button type="button" onClick={onOpen}>Open recovery</button>
  </div>;
}

/** The recovery options at the top of Company finances during a crisis. */
export function CashRecoveryPanel({ game, canAct, onQueue, onOpenLoans }: {
  game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void; onOpenLoans: () => void;
}) {
  const owner = game.playerCompanyId, company = game.slices.company.companies[owner];
  const left = crisisWeeksLeft(game);
  if (left === null) return null;
  const payroll = getPayrollCents(game, owner, CONTENT), staffCount = Object.values(game.slices.company.staff).filter(member => member.companyId === owner).length;
  const fleet = game.slices.compute.fleets[owner], allocated = fleet.allocation.serving + fleet.allocation.development + fleet.allocation.research;
  const spareCU = Math.max(0, fleet.cloudCU - allocated), rentPerCU = CONTENT.opening.rentCentsPerCUWeek;
  const terms = emergencyLoanTerms(game, CONTENT, owner), blocker = emergencyLoanBlocker(game, owner);
  const equity = nextEquityRoundQuote(game);
  return <section className="cash-recovery" aria-labelledby="cash-recovery-title">
    <h3 id="cash-recovery-title">Cash crisis: {formatMoney(company.arrearsCents)} unpaid</h3>
    <p>{left > 0 ? `You have ${weeks(left)} to clear the unpaid bills.` : 'This is the last week to clear the unpaid bills.'} The lab keeps working and billing customers during these {CRISIS_WEEKS} weeks, and any cash left after a week’s bills pays the old ones down. If bills are still unpaid when the window closes, the run ends.</p>
    <ul className="cash-recovery-levers">
      <li><div><strong>Reduce payroll</strong><span>{staffCount ? `${staffCount} employee${staffCount === 1 ? '' : 's'} cost ${formatMoney(payroll)} a week. Dismissing someone adds two weeks of severance to the unpaid bills, then saves their salary every week.` : 'You have no employees to dismiss.'}</span></div><a href="#people">Review team</a></li>
      <li><div><strong>Release cloud compute</strong><span>{spareCU > 0 ? `${spareCU / RESOURCE_SCALE} CU is rented but not allocated. Releasing it saves ${formatMoney(Math.floor(spareCU * rentPerCU / RESOURCE_SCALE))} a week.` : 'All rented compute is allocated. Lowering the rent in Capacity shrinks allocations to fit, so you can release it in one step.'}</span></div><a href="#capacity">Review capacity</a></li>
      <li><div><strong>Pause or cancel work</strong><span>Pausing jobs, stopping a canary, retiring a product or cancelling a plan stops their future costs. Starting anything new waits until the bills are cleared.</span></div><a href="#studio-project-board">Open work queue</a></li>
    </ul>
    <div className="cash-recovery-loan">
      <h4>Term loans and early repayment</h4>
      <p>{company.loan || company.finance.termLoan
        ? 'You can request an early payoff. The full balance is paid only if cash remains after this week’s bills and all arrears.'
        : 'A term loan uses your recurring revenue and operating margin. Compare its weekly payment with emergency borrowing.'}</p>
      <button type="button" className="cash-recovery-loan-jump" aria-controls="company-finances-panel-loans" onClick={onOpenLoans}>Open Loans</button>
    </div>
    <div className="cash-recovery-loan">
      <h4>Emergency loan</h4>
      {blocker ? <p className="small-note">{blocker}</p> : <>
        <p>Borrow <strong>{formatMoney(terms.principalCents)}</strong>: the unpaid bills plus about four weeks of costs. Repay {formatMoney(terms.weeklyPaymentCents)} a week for {terms.termWeeks} weeks, {formatMoney(terms.totalRepaidCents)} in total. One loan at a time.</p>
        <ActionControl game={game} payload={LOAN} label="Take the emergency loan" canAct={canAct} onQueue={onQueue} />
      </>}
    </div>
    {equity && !equity.reason && <div className="cash-recovery-loan">
      <h4>Distressed equity</h4>
      <p>Raise {formatMoney(equity.amountCents)} and sell a {(equity.stakeBps / 100).toLocaleString('en-US')}% stake at current terms.</p>
      <ActionControl game={game} payload={{ kind: 'raise_equity_round', roundId: equity.roundId }} label="Raise the next equity round" canAct={canAct} onQueue={onQueue} />
    </div>}
  </section>;
}

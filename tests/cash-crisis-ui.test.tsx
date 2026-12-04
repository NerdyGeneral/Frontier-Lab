import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { CRISIS_WEEKS, emergencyLoanTerms } from '../src/core/cash-crisis';
import { advanceWeek, createInitialState, previewCommand, submitCommand } from '../src/core/index';
import { formatMoney } from '../src/core/math';
import { CashCrisisBanner, CashRecoveryPanel, crisisWeeksLeft } from '../src/ui/cash-crisis';
import { Quote } from '../src/ui/components';
import { CompanyLoans } from '../src/ui/finance-capital';

const noAction = () => assert.fail('Rendering must not queue anything.');
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const player = (state: GameState) => state.slices.company.companies[state.playerCompanyId];

function overHired(): GameState {
  let state = createInitialState();
  for (const role of ['research', 'ml', 'data', 'infrastructure', 'commercial', 'research', 'ml', 'data'] as const) {
    const queued = submitCommand(state, { kind: 'hire_staff', role }, CONTENT); assert.ok(queued.accepted, queued.reason?.message); state = queued.state;
  }
  for (let week = 0; week < 40 && !player(state).crisis; week++) { const tick = advanceWeek(state, CONTENT); assert.ok(tick.accepted, tick.reason?.message); state = tick.state; }
  assert.ok(player(state).crisis);
  return state;
}

test('a healthy lab shows no crisis banner or recovery panel', () => {
  const game = createInitialState();
  assert.equal(renderToStaticMarkup(<CashCrisisBanner game={game} onOpen={noAction} />), '');
  assert.equal(renderToStaticMarkup(<CashRecoveryPanel game={game} canAct onQueue={noAction} onOpenLoans={noAction} />), '');
  assert.equal(crisisWeeksLeft(game), null);
});

test('during a crisis the banner counts down and the recovery panel offers the levers and the loan', () => {
  const game = overHired(), unpaid = formatMoney(player(game).arrearsCents);
  assert.equal(crisisWeeksLeft(game), CRISIS_WEEKS);
  const banner = text(renderToStaticMarkup(<CashCrisisBanner game={game} onOpen={noAction} />));
  assert.match(banner, new RegExp(`Cash crisis\\. \\${unpaid} of bills are unpaid\\. ${CRISIS_WEEKS} weeks left to clear them`));
  assert.match(banner, /Open recovery$/);

  const html = renderToStaticMarkup(<CashRecoveryPanel game={game} canAct onQueue={noAction} onOpenLoans={noAction} />), panel = text(html);
  assert.match(panel, new RegExp(`Cash crisis: \\${unpaid} unpaid`));
  for (const lever of ['Reduce payroll', 'Release cloud compute', 'Pause or cancel work', 'Emergency loan']) assert.ok(panel.includes(lever), lever);
  for (const link of ['#people', '#capacity', '#studio-project-board']) assert.ok(html.includes(`href="${link}"`), link);
  assert.match(html, /<button[^>]+aria-controls="company-finances-panel-loans">Open Loans/);
  const terms = emergencyLoanTerms(game, CONTENT);
  assert.ok(panel.includes(`Borrow ${formatMoney(terms.principalCents)}`));
  assert.ok(panel.includes(`Repay ${formatMoney(terms.weeklyPaymentCents)} a week for ${terms.termWeeks} weeks`));
  assert.match(html, /<button[^>]*>[\s\S]*?Take the emergency loan/);
  assert.doesNotMatch(html.match(/<button[^>]*>[\s\S]*?Take the emergency loan/)![0], /\bdisabled=/);

  // The last week reads differently from "0 weeks left".
  const last = structuredClone(game); last.week = player(last).crisis!.deadlineWeek;
  assert.match(text(renderToStaticMarkup(<CashCrisisBanner game={last} onOpen={noAction} />)), /This is the last week to clear them/);
});

test('after the window closes the banner says the run has ended and offers no recovery', () => {
  let game = overHired();
  while (!player(game).bankruptWeek) { const tick = advanceWeek(game, CONTENT); assert.ok(tick.accepted, tick.reason?.message); game = tick.state; }
  const banner = renderToStaticMarkup(<CashCrisisBanner game={game} onOpen={noAction} />);
  assert.match(text(banner), /^This run has ended\./);
  assert.doesNotMatch(banner, /<button/);
  assert.equal(renderToStaticMarkup(<CashRecoveryPanel game={game} canAct onQueue={noAction} onOpenLoans={noAction} />), '');
});

test('once the bills are cleared the emergency loan appears in Loans', () => {
  let game = overHired();
  const loan = submitCommand(game, { kind: 'take_emergency_loan' }, CONTENT); assert.ok(loan.accepted, loan.reason?.message); game = loan.state;
  for (const member of Object.values(game.slices.company.staff).filter(item => item.companyId === game.playerCompanyId)) {
    const dismissed = submitCommand(game, { kind: 'dismiss_staff', staffId: member.id }, CONTENT); assert.ok(dismissed.accepted, dismissed.reason?.message); game = dismissed.state;
  }
  const tick = advanceWeek(game, CONTENT); assert.ok(tick.accepted, tick.reason?.message); game = tick.state;
  assert.equal(renderToStaticMarkup(<CashCrisisBanner game={game} onOpen={noAction} />), '');
  assert.equal(renderToStaticMarkup(<CashRecoveryPanel game={game} canAct onQueue={noAction} onOpenLoans={noAction} />), '');
  const panel = text(renderToStaticMarkup(<CompanyLoans game={game} canAct onQueue={noAction} />));
  assert.match(panel, /Emergency loan Left to repay/);
  assert.ok(panel.includes('Left to repay ' + formatMoney(player(game).loan!.remainingCents)));
  assert.match(panel, /Repay emergency loan early/);
  assert.match(panel, /after this week’s bills and all arrears/);
  assert.doesNotMatch(panel, /Take the emergency loan/);
});

test('the cost box warns when an allowed action would leave next week\'s bills unpaid', () => {
  const healthy = previewCommand(createInitialState(), { kind: 'hire_staff', role: 'ml' }, CONTENT);
  assert.doesNotMatch(renderToStaticMarkup(<Quote preview={healthy} />), /quote-shortfall/);
  const warned = renderToStaticMarkup(<Quote preview={{ ...healthy, leavesBillsUnpaid: true }} />);
  assert.match(warned, /class="action-explanation quote-shortfall"/);
  assert.match(text(warned), /your cash would not cover next week’s known bills/);
});

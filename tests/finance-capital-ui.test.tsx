import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../src/core/index';
import { CompanyEquity, CompanyLoans } from '../src/ui/finance-capital';

const noAction = () => assert.fail('Rendering must not queue financing.');

test('a new lab can inspect both term lengths and sees the reason it cannot borrow yet', () => {
  const html = renderToStaticMarkup(<CompanyLoans game={createInitialState()} canAct onQueue={noAction} />);
  assert.match(html, /aria-pressed="true"[^>]*>52 weeks/);
  assert.match(html, /aria-pressed="false"[^>]*>104 weeks/);
  assert.match(html, /data-studio-review="take_term_loan"[^>]*disabled=""/);
  assert.match(html, /Build more recurring revenue and operating margin before borrowing/);
  assert.match(html, /Trust covenant/);
});

test('an outstanding term loan shows its saved pricing, covenant strikes and exact early repayment', () => {
  const game = structuredClone(createInitialState());
  const company = game.slices.company.companies[game.playerCompanyId];
  company.finance.termLoan = {
    id: 'term-loan:example', takenWeek: 0, termWeeks: 52, principalCents: 900_000, balanceCents: 820_109,
    baseAprBps: 1200, aprBps: 1200, pricing: { optionAprBps: 900, adjustments: [{ reason: 'low-trust', deltaBps: 300 }] },
    weeklyPaymentCents: 28_000, elapsedWeeks: 4, interestPaidCents: 3000, covenantStrikes: 2, steppedUp: false,
  };
  const html = renderToStaticMarkup(<CompanyLoans game={game} canAct onQueue={noAction} />);
  assert.match(html, /Remaining balance<\/dt><dd>\$8,201\.09/);
  assert.match(html, /Low public trust<\/dt><dd>\+3 pp/);
  assert.match(html, /2 of 4 consecutive settlements below the trust floor/);
  assert.match(html, /data-studio-review="repay_term_loan"[^>]*>Repay term loan early/);
  assert.doesNotMatch(html, /data-studio-review="take_term_loan"/);
  const equity = renderToStaticMarkup(<CompanyEquity game={game} canAct onQueue={noAction} />);
  assert.match(equity, /Repay your outstanding loan before paying a dividend/);
});

test('equity publishes ownership, all four ordered rounds, and the unmet paid evidence gates', () => {
  const html = renderToStaticMarkup(<CompanyEquity game={createInitialState()} canAct onQueue={noAction} />);
  for (const label of ['Seed round', 'Series A', 'Growth round', 'Industrial expansion', 'Founder proceeds', 'Investor proceeds']) assert.ok(html.includes(label), label);
  assert.match(html, /Founder ownership<\/dt><dd>100%/);
  assert.match(html, /data-met="false"[^>]*><span>Needed<\/span><a href="#models">Release a model/);
  assert.match(html, /data-studio-review="raise_equity_round"[^>]*disabled=""/);
});

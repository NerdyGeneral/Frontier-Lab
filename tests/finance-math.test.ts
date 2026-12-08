import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { createInitialState } from '../src/core/engine';
import { dividendCapacity, equityRoundQuote, getDebtServiceCents, termLoanInstallment, termLoanPaymentCents, termLoanQuote } from '../src/core/finance';

test('the exact weekly annuity and per-week lender rounding reproduce the worked loans', () => {
  const principal = 2_000_000;
  assert.equal(termLoanPaymentCents(principal, 900, 52), 40_252);
  assert.equal(termLoanPaymentCents(principal, 1200, 104), 21_653);
  const loan = { balanceCents: principal, aprBps: 900, weeklyPaymentCents: 40_252, termWeeks: 52 as const, elapsedWeeks: 0 };
  let interest = 0;
  while (loan.elapsedWeeks < 52) {
    const due = termLoanInstallment(loan);
    if (!loan.elapsedWeeks) assert.deepEqual(due, { interestCents: 3462, principalCents: 36_790 });
    if (loan.elapsedWeeks === 51) assert.deepEqual(due, { interestCents: 70, principalCents: 40_184 });
    loan.balanceCents -= due.principalCents;
    loan.elapsedWeeks++;
    interest += due.interestCents;
  }
  assert.equal(loan.balanceCents, 0);
  assert.equal(interest, 93_106);
});

test('quoted margin includes the revenue window and costs, and APR counts recent unsafe incidents', () => {
  const content = structuredClone(CONTENT);
  content.opening.overheadCentsPerWeek = 700_000;
  const game = createInitialState(content), owner = game.playerCompanyId;
  game.slices.compute.fleets[owner].cloudCU = 0;
  game.week = 9;
  const company = game.slices.company.companies[owner];
  company.finance.revenueWindow = Array.from({ length: 8 }, (_, index) => ({ week: index + 2, recurringCents: 1_200_000, incidentCostCents: 20_000 }));
  game.slices.markets.companyTrustBps[owner] = 5600;
  const quote = termLoanQuote(game, 52, 2_000_000, owner, content);
  assert.deepEqual([quote.avgRecurringCents, quote.avgIncidentCents, quote.marginCents, quote.limitCents], [1_200_000, 20_000, 480_000, 17_470_000]);
  assert.deepEqual([quote.aprBps, quote.weeklyPaymentCents, quote.totalInterestCents, quote.reason], [900, 40_252, 93_106, null]);
  const id = 'test-unsafe';
  game.slices.fleet.incidents[id] = { id, companyId: owner, week: 2, type: 'unsafe-answer', source: { kind: 'product', productId: 'product-test', modelId: CONTENT.seedModel.id }, responseCostCents: 20_000,
    trustLossBps: 0, status: 'closed', respondByWeek: 6, investigation: null, compensation: null, resolvedWeek: 6, trustRecoveredBps: 0, caseUnits: 0,
    promptUntilWeek: 4, trustCharge: { week: 5, bps: 0, prompt: false } };
  game.slices.markets.companyTrustBps[owner] = 7500;
  const higherTrust = termLoanQuote(game, 52, 2_000_000, owner, content);
  assert.deepEqual(higherTrust.adjustments, [{ reason: 'high-trust', deltaBps: -100 }, { reason: 'recent-unsafe-answer', deltaBps: 200 }]);
  assert.equal(higherTrust.aprBps, 1000);
  game.slices.fleet.incidents[id].week = 1;
  assert.equal(termLoanQuote(game, 52, 2_000_000, owner, content).aprBps, 800);
  assert.equal(getDebtServiceCents(game), 0);
  content.opening.overheadCentsPerWeek = 900_000;
  company.cashCents = 30_000_000;
  assert.equal(dividendCapacity(game, owner, content), 26_320_000);
});

test('the seed valuation uses exact published capability evidence and discounts distressed rounds', () => {
  const game = createInitialState(), owner = game.playerCompanyId, model = game.slices.models.versions[CONTENT.seedModel.id];
  game.week = 10;
  model.status = 'released';
  model.capabilityBps = { conversation: 7200, documents: 6000, coding: 4500, tools: 6500 };
  const productId = 'test-public-product', deploymentId = 'test-deployment', contractId = 'test-contract', reportId = 'test-report';
  game.slices.products.offers[productId] = { id: productId, name: 'Published model', companyId: owner, kind: 'basic-chat', deploymentId, contractId, status: 'active', createdWeek: 4 };
  game.slices.products.deployments[deploymentId] = { id: deploymentId, companyId: owner, productId, modelId: model.id, status: 'active', startedWeek: 4,
    readyWeek: 5, requiredStaff: 1, completedStaff: 1, lastBottleneck: '' };
  game.slices.models.reports[reportId] = { id: reportId, companyId: owner, modelId: model.id, week: 4, suiteId: 'expanded-capabilities-1', heldOut: true,
    capabilityBps: model.capabilityBps, reliabilityBps: model.reliabilityBps, cases: [], passedCases: 0, basicChatEligible: true };
  const invoices = game.slices.products.invoices;
  for (let week = 7; week <= 10; week++) invoices.push({ id: `test-invoice:${week}`, companyId: owner, productId, contractId, week, accounts: 100, grossCents: 10_000, creditsCents: 0, amountCents: 10_000 });
  game.slices.markets.companyTrustBps[owner] = 5600;
  const q = equityRoundQuote(game, 'seed');
  assert.deepEqual([q.bestScoreBps, q.valuationMultiplierBps, q.stakeBps, q.founderAfterBps, q.reason], [6050, 10_270, 1461, 8539, null]);
  game.slices.company.companies[owner].arrearsCents = 1;
  assert.equal(equityRoundQuote(game, 'seed').stakeBps, 1814);
  game.slices.products.deployments[deploymentId].readyWeek = 8;
  assert.match(equityRoundQuote(game, 'seed').reason ?? '', /4 consecutive weeks/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import type { EquityRoundId } from '../src/contracts/finance';
import { canonicalStateHash } from '../src/core/canonical';
import { crisisAllows, emergencyLoanBlocker, emergencyLoanTerms, LOAN_RULES } from '../src/core/cash-crisis';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { dividendCapacity, equityRoundQuote, getDebtServiceCents, investorConfidenceAprDiscountBps, investorConfidenceValuationBonusBps, termLoanInstallment,
  termLoanPaymentCents, termLoanQuote, trailingDividendsCents } from '../src/core/finance';
import { EQUITY_RULES, INVESTOR_CONFIDENCE_RULES } from '../src/content/finance';
import { mulDiv } from '../src/core/math';
import { getKnownWeeklyBaseCost, getWeeklyBaseCost, reservedCash } from '../src/core/selectors';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { calculateComputeCostReport } from '../src/modules/compute-costs';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

let paidFixture: GameState | undefined;
function profitableLab(prefix: string) {
  if (!paidFixture) {
    const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
    const imported = deserializeState(readFileSync(join(directory, 'wave26-published.json'), 'utf8'));
    assert.ok(imported.ok, imported.ok ? undefined : imported.error);
    const migrated = new NaturalBusinessCampaign(imported.state, 'finance-migration');
    assert.deepEqual(migrated.company.finance.revenueWindow, []);
    migrated.step(8);
    assert.equal(migrated.company.finance.revenueWindow.length, 8);
    paidFixture = migrated.state;
  }
  return new NaturalBusinessCampaign(structuredClone(paidFixture), prefix);
}

function roundTrip(state: GameState): GameState {
  const decoded = deserializeState(serializeState(state));
  assert.ok(decoded.ok, decoded.ok ? undefined : decoded.error);
  return decoded.state;
}

test('an ordinarily funded term loan settles 52 principal and interest charges and closes', () => {
  const lab = profitableLab('term-loan-amortization'), owner = lab.state.playerCompanyId;
  const amountCents = 2_000_000, payload = { kind: 'take_term_loan', amountCents, termWeeks: 52 } as const;
  const hash = canonicalStateHash(lab.state), plan = termLoanQuote(lab.state, 52, amountCents), preview = previewCommand(lab.state, payload);
  assert.ok(preview.accepted, preview.reason?.message);
  assert.equal(preview.weeklyCostDeltaCents, plan.weeklyPaymentCents);
  assert.equal(canonicalStateHash(lab.state), hash);
  const id = 'term-loan:' + lab.queue(payload);
  lab.step();
  assert.equal(lab.company.finance.termLoan?.balanceCents, amountCents);
  assert.equal(lab.state.slices.company.ledger.find(fact => fact.id === id)?.amountCents, amountCents);
  const firstWeek = lab.week + 1, nextDebt = getDebtServiceCents(lab.state);
  assert.equal(nextDebt, plan.weeklyPaymentCents);
  assert.equal(getKnownWeeklyBaseCost(lab.state), getWeeklyBaseCost(lab.state));
  assert.equal(getWeeklyBaseCost(lab.state) - getWeeklyBaseCost(lab.state, CONTENT, owner, lab.week), nextDebt);
  assert.match(previewCommand(lab.state, { kind: 'pay_dividend', amountCents: 10_000 }).reason?.message ?? '', /borrowing/);

  let principal = 0, interest = 0;
  for (let payment = 0; payment < 52; payment++) {
    const outstanding = lab.company.finance.termLoan;
    assert.ok(outstanding);
    const due = termLoanInstallment(outstanding);
    lab.step();
    const ledger = lab.state.slices.company.ledger;
    const installment = ledger.find(fact => fact.id === `${owner}:term-loan-principal:${lab.week}`);
    const charge = ledger.find(fact => fact.id === `${owner}:term-loan-interest:${lab.week}`);
    assert.equal(installment?.paidCents, due.principalCents);
    assert.equal(charge?.paidCents, due.interestCents);
    if (payment === 0) {
      const report = lab.state.slices.compute.costReports![owner].at(-1)!;
      assert.equal(report.protocol, 'compute-costs-3');
      assert.equal(report.ownedWorkNonEnergyShareBps, 4000);
      assert.equal(report.totals.companyOperatingCents, lab.company.lastWeek.operatingExpenseCents);
      const legacy = calculateComputeCostReport({ ...report, protocol: 'compute-costs-1' });
      assert.equal(legacy.totals.companyOperatingCents - report.totals.companyOperatingCents, due.principalCents + due.interestCents);
    }
    principal += due.principalCents; interest += due.interestCents;
  }
  assert.equal(principal, amountCents);
  assert.deepEqual(lab.company.finance.closedLoans.at(-1), { id, takenWeek: firstWeek - 1, closedWeek: lab.week, principalCents: amountCents, interestPaidCents: interest, early: false });
  assert.equal(lab.company.finance.termLoan, null);
  assert.equal(lab.state.slices.company.postedFacts[`${owner}:term-loan-principal:${firstWeek}`], undefined);
  assert.deepEqual(roundTrip(lab.state), lab.state);
});

test('a low-trust covenant reprices once, and an early payoff prevents borrowing on the same boundary', () => {
  const lab = profitableLab('term-loan-covenant'), owner = lab.state.playerCompanyId;
  lab.queue({ kind: 'take_term_loan', amountCents: 2_000_000, termWeeks: 104 });
  lab.step();
  const original = lab.company.finance.termLoan!;
  for (let index = 1; index <= 4; index++) {
    // Hold the market-side trust input below the covenant floor for this settlement.
    lab.state.slices.markets.companyTrustBps[owner] = lab.state.slices.markets.trustBps = 3499;
    lab.step();
    assert.equal(lab.company.finance.termLoan?.covenantStrikes, index);
  }
  const repriced = lab.company.finance.termLoan!;
  assert.equal(repriced.aprBps, original.aprBps + 400);
  assert.equal(repriced.weeklyPaymentCents, termLoanPaymentCents(repriced.balanceCents, repriced.aprBps, 100));
  assert.ok(repriced.steppedUp);
  lab.state.slices.markets.companyTrustBps[owner] = lab.state.slices.markets.trustBps = 3499;
  lab.step();
  assert.equal(lab.company.finance.termLoan?.aprBps, repriced.aprBps);
  const balance = lab.company.finance.termLoan!.balanceCents;
  const repay = { kind: 'repay_term_loan' } as const;
  assert.equal(previewCommand(lab.state, repay).upfrontCostCents, balance);
  const commandId = lab.queue(repay);
  assert.equal(submitCommand(lab.state, { kind: 'take_term_loan', amountCents: 2_000_000, termWeeks: 104 }).reason?.code, 'ALREADY_ACTIVE');
  lab.step();
  assert.equal(lab.company.finance.closedLoans.at(-1)?.early, true);
  assert.equal(lab.state.slices.company.ledger.find(fact => fact.id === 'term-loan-repay:' + commandId)?.amountCents, balance);
  assert.equal(lab.state.slices.company.postedFacts[`${owner}:term-loan-principal:${lab.week}`], undefined);
  assert.equal(getDebtServiceCents(lab.state), 0);
  assert.deepEqual(validateState(lab.state), []);
});

test('all four equity rounds preserve paid evidence at commit, and dividends preserve ownership shares and recovery cooldown', () => {
  const lab = profitableLab('equity-dividends'), owner = lab.state.playerCompanyId;
  assert.match(previewCommand(lab.state, { kind: 'raise_equity_round', roundId: 'series-a' }).reason?.message ?? '', /earlier rounds/);
  const raise = (roundId: EquityRoundId) => {
    const before = equityRoundQuote(lab.state, roundId, owner), previousFounder = lab.company.founderOwnershipBps;
    assert.equal(before.reason, null);
    const commandId = lab.queue({ kind: 'raise_equity_round', roundId });
    lab.step();
    const round = lab.company.finance.rounds.at(-1)!;
    assert.equal(round.roundId, roundId);
    assert.equal(round.stakeBps, before.stakeBps);
    assert.equal(lab.company.founderOwnershipBps, before.founderAfterBps);
    assert.ok(lab.company.founderOwnershipBps < previousFounder);
    assert.equal(lab.state.slices.company.ledger.find(fact => fact.id === 'equity:' + commandId)?.amountCents, before.amountCents);
  };
  raise('seed');
  raise('series-a');
  assert.match(equityRoundQuote(lab.state, 'growth').reason ?? '', /Advanced capabilities/);
  const modelId = lab.offers().find(offer => offer.kind === 'business-docs')!.publicModelId!;
  const serving = Math.min(lab.fleet.allocation.serving, lab.fleet.ownedCU + lab.fleet.cloudCU - 16 * U);
  lab.queue({ kind: 'allocate_compute', serving, development: 8 * U, research: 8 * U });
  lab.step();
  lab.evaluate(modelId, 'advanced-capabilities-1');
  raise('growth');
  assert.match(equityRoundQuote(lab.state, 'industrial').reason ?? '', /Chip feasibility/);
  lab.queue({ kind: 'start_research', researchId: 'R16' });
  lab.step().hire('hardware');
  lab.until(() => lab.research.includes('R16'), 20, 'paid chip feasibility research');
  raise('industrial');
  const ownerShare = lab.company.founderOwnershipBps, amountCents = 1_000_000;
  assert.ok(dividendCapacity(lab.state) > amountCents);
  lab.queue({ kind: 'pay_dividend', amountCents });
  lab.step();
  const dividend = lab.company.finance.dividends.at(-1)!;
  assert.equal(dividend.founderCents, ownerShare * 100);
  assert.equal(lab.company.finance.founderProceedsCents, dividend.founderCents);
  assert.equal(lab.company.finance.investorProceedsCents, amountCents - dividend.founderCents);
  const crisis = structuredClone(lab.state), company = crisis.slices.company.companies[owner];
  company.cashCents = 0; company.arrearsCents = 1_000_000;
  company.crisis = { sinceWeek: crisis.week, deadlineWeek: crisis.week + 4 };
  assert.match(previewCommand(crisis, { kind: 'take_emergency_loan' }).reason?.message ?? '', /dividend cooldown/);
  assert.notEqual(emergencyLoanBlocker(crisis, owner, dividend.week + 7), null);
  assert.equal(emergencyLoanBlocker(crisis, owner, dividend.week + 8), null);
  assert.deepEqual(roundTrip(lab.state), lab.state);
});

test('a cash crisis permits underwritten term borrowing, early payoff and distressed equity, and still refuses dividends', () => {
  const lab = profitableLab('distressed-equity'), owner = lab.state.playerCompanyId;
  const company = lab.company;
  company.cashCents = 0; company.arrearsCents = 1_000_000;
  company.crisis = { sinceWeek: lab.week, deadlineWeek: lab.week + 4 };
  const equity = { kind: 'raise_equity_round', roundId: 'seed' } as const;
  const term = { kind: 'take_term_loan', amountCents: 1_000_000, termWeeks: 52 } as const;
  const allowed: CommandPayload[] = [equity, term, { kind: 'repay_term_loan' }, { kind: 'repay_emergency_loan' }];
  for (const companyId of [owner, 'rival-atlas']) {
    for (const payload of allowed) assert.equal(crisisAllows(payload, lab.state, companyId), true);
    assert.equal(crisisAllows({ kind: 'pay_dividend', amountCents: 10_000 }, lab.state, companyId), false);
  }
  const borrowing = new NaturalBusinessCampaign(structuredClone(lab.state), 'distressed-term-loan');
  const borrowedId = 'term-loan:' + borrowing.queue(term);
  assert.equal(previewCommand(borrowing.state, { kind: 'take_emergency_loan' }).reason?.code, 'ALREADY_ACTIVE');
  borrowing.step();
  assert.equal(borrowing.company.arrearsCents, 0);
  assert.equal(borrowing.company.finance.termLoan?.balanceCents, term.amountCents);
  assert.equal(borrowing.state.slices.company.ledger.find(entry => entry.id === borrowedId)?.paidCents, term.amountCents);
  const quote = equityRoundQuote(lab.state, 'seed');
  assert.ok(quote.distressed);
  assert.ok(previewCommand(lab.state, equity).accepted);
  lab.queue(equity);
  lab.step();
  assert.equal(lab.company.arrearsCents, 0);
  assert.deepEqual(lab.company.finance.rounds.map(round => round.stakeBps), [quote.stakeBps]);
});

for (const loan of ['term', 'emergency'] as const) {
  test(`an early ${loan} payoff uses actual cash after bills and replaces only a fully funded instalment`, () => {
    const lab = profitableLab(`${loan}-conditional-payoff`), companyId = lab.state.playerCompanyId;
    const makeDistressed = (state: GameState, arrearsCents: number) => {
      const company = state.slices.company.companies[companyId];
      company.cashCents = 0;
      company.arrearsCents = arrearsCents;
      company.crisis = { sinceWeek: state.week, deadlineWeek: state.week + 4 };
    };
    if (loan === 'emergency') {
      lab.queue({ kind: 'raise_equity_round', roundId: 'seed' });
      lab.step();
      makeDistressed(lab.state, 100_000);
    }
    lab.queue(loan === 'emergency' ? { kind: 'take_emergency_loan' } : { kind: 'take_term_loan', amountCents: 2_000_000, termWeeks: 52 });
    lab.step();
    const balance = loan === 'emergency' ? lab.company.loan!.remainingCents : lab.company.finance.termLoan!.balanceCents;
    const repay = { kind: loan === 'emergency' ? 'repay_emergency_loan' : 'repay_term_loan' } as const;
    const payoff = `${loan}-loan-repay:`;
    const scheduled = loan === 'emergency' ? 'loan-repayment' : 'term-loan-principal';
    const short = structuredClone(lab.state);
    makeDistressed(short, 25_000_000);
    const request = submitCommand(short, repay);
    assert.ok(request.accepted && request.commandId, request.reason?.message);
    const withheld = advanceWeek(request.state, CONTENT, undefined, { recover: false });
    assert.ok(withheld.accepted, withheld.reason?.message);
    assert.equal(withheld.state.slices.company.postedFacts[payoff + request.commandId], undefined);
    assert.equal(withheld.state.slices.company.postedFacts[`${companyId}:${scheduled}:${withheld.state.week}`], true);
    assert.ok(withheld.state.journal.some(entry => /Early loan repayment was skipped/.test(entry.message)));
    assert.ok(withheld.state.slices.company.companies[companyId].arrearsCents > 0);

    makeDistressed(lab.state, 150_000);
    const quote = previewCommand(lab.state, repay);
    assert.equal(quote.payoffAfterBills, true);
    assert.equal(quote.upfrontCostCents, balance);
    const id = payoff + lab.queue(repay);
    assert.equal(reservedCash(lab.state), 0);
    assert.equal(previewCommand(lab.state, repay).reason?.code, 'ALREADY_ACTIVE');
    lab.queue({ kind: 'raise_equity_round', roundId: loan === 'emergency' ? 'series-a' : 'seed' });
    lab.state = roundTrip(lab.state);
    lab.step();
    assert.equal(lab.company.arrearsCents, 0);
    assert.equal(lab.company.loan, undefined);
    assert.equal(lab.company.finance.termLoan, null);
    const paid = lab.state.slices.company.ledger.find(entry => entry.id === id);
    assert.equal(paid?.paidCents, balance);
    assert.equal(paid?.unpaidCents, 0);
    assert.equal(lab.state.slices.company.postedFacts[`${companyId}:${scheduled}:${lab.week}`], undefined);
    const report = lab.state.slices.compute.costReports?.[companyId]?.at(-1);
    assert.equal(report?.ledgerFacts.find(entry => entry.id === id)?.amountCents, balance);
    assert.ok(!report?.ledgerFacts.some(entry => entry.id === `${companyId}:${scheduled}:${lab.week}`));
  });
}

test('a term loan in arrears can still draw the emergency loan, sized to cover its instalments, and the reverse stays blocked', () => {
  const lab = profitableLab('term-then-emergency'), owner = lab.state.playerCompanyId;
  lab.queue({ kind: 'take_term_loan', amountCents: 2_000_000, termWeeks: 52 });
  lab.step();
  const term = lab.company.finance.termLoan!;
  assert.ok(term);
  const company = lab.company;
  company.cashCents = 0; company.arrearsCents = 500_000;
  company.crisis = { sinceWeek: lab.week, deadlineWeek: lab.week + 4 };
  assert.equal(emergencyLoanBlocker(lab.state, owner), null);
  const due = termLoanInstallment(term), instalment = due.interestCents + due.principalCents;
  assert.ok(getDebtServiceCents(lab.state, owner) >= instalment);
  const weekly = getKnownWeeklyBaseCost(lab.state);
  const terms = emergencyLoanTerms(lab.state, CONTENT);
  assert.equal(terms.principalCents, company.arrearsCents + LOAN_RULES.runwayWeeks * weekly);
  assert.ok(weekly >= instalment, 'The weekly cost the rescue covers includes the term-loan instalment.');
  const preview = previewCommand(lab.state, { kind: 'take_emergency_loan' });
  assert.ok(preview.accepted, preview.reason?.message);
  lab.queue({ kind: 'take_emergency_loan' });
  lab.step();
  assert.equal(lab.company.arrearsCents, 0);
  assert.equal(lab.company.loan?.principalCents, terms.principalCents);
  assert.equal(lab.company.finance.termLoan?.id, term.id);
  assert.deepEqual(validateState(lab.state), []);
  const restored = roundTrip(lab.state);
  assert.deepEqual(restored.slices.company.companies[owner].loan, lab.company.loan);
  // Both loans now repay side by side.
  lab.step();
  assert.equal(lab.state.slices.company.postedFacts[`${owner}:loan-repayment:${lab.week}`], true);
  assert.equal(lab.state.slices.company.postedFacts[`${owner}:term-loan-principal:${lab.week}`], true);
  // A term loan can never be opened while an emergency loan is open.
  const forged = structuredClone(lab.state), forgedCompany = forged.slices.company.companies[owner];
  forgedCompany.loan!.takenWeek = forgedCompany.finance.termLoan!.takenWeek - 1;
  assert.ok(validateState(forged).some(reason => /emergency loan is open/.test(reason.message)));
});

test('an open emergency loan still refuses a new term loan, for the player and rivals alike', () => {
  const lab = profitableLab('emergency-then-term'), owner = lab.state.playerCompanyId;
  lab.queue({ kind: 'raise_equity_round', roundId: 'seed' });
  lab.step();
  const company = lab.company;
  company.cashCents = 0; company.arrearsCents = 100_000;
  company.crisis = { sinceWeek: lab.week, deadlineWeek: lab.week + 4 };
  lab.queue({ kind: 'take_emergency_loan' });
  lab.step();
  assert.ok(lab.company.loan);
  const term = { kind: 'take_term_loan', amountCents: 1_000_000, termWeeks: 52 } as const;
  assert.equal(previewCommand(lab.state, term).reason?.code, 'ALREADY_ACTIVE');
  assert.match(termLoanQuote(lab.state, 52, 1_000_000, owner).reason ?? '', /outstanding loan/);
  // Rivals use the same blocker: with no loan of either kind the rescue depends only on arrears.
  assert.equal(emergencyLoanBlocker(lab.state, 'rival-atlas'), 'An emergency loan is offered only while bills are unpaid.');
});

test('investor confidence from dividends is capped and always worth less than the cash paid out', () => {
  const rules = INVESTOR_CONFIDENCE_RULES;
  // The pure formulas: capped, and the interest or stake value saved never reaches the dividend.
  for (const dividendCents of [10_000, 250_000, 1_000_000, 5_000_000, 50_000_000, 2_000_000_000]) {
    for (const [amountCents, termWeeks] of [[1_000_000, 52], [5_000_000, 104], [25_000_000, 52]] as const) {
      const bps = investorConfidenceAprDiscountBps(dividendCents, amountCents, termWeeks, 50_000);
      assert.ok(bps >= 0 && bps <= rules.maxAprDiscountBps);
      // Interest accrues on at most amount x term / 52 principal-years.
      assert.ok(mulDiv(amountCents * termWeeks, bps, 10000 * 52, 'ceil') < dividendCents);
    }
    for (const roundCents of [12_500_000, 75_000_000, 500_000_000]) {
      const bonus = investorConfidenceValuationBonusBps(dividendCents, roundCents, 50_000);
      assert.ok(bonus >= 0 && bonus <= rules.maxValuationBonusBps);
      // The stake given up shrinks most at the lowest multiplier; the stake saved is still worth less.
      assert.ok(mulDiv(roundCents, bonus, EQUITY_RULES.minMultiplierBps, 'ceil') < dividendCents);
    }
  }
  assert.equal(investorConfidenceAprDiscountBps(2_000_000_000, 1_000_000, 52, 0), rules.maxAprDiscountBps);
  assert.equal(investorConfidenceValuationBonusBps(2_000_000_000, 12_500_000, 0), rules.maxValuationBonusBps);

  // In play: a dividend improves the next term loan and equity round, by less than it cost.
  const lab = profitableLab('investor-confidence'), owner = lab.state.playerCompanyId;
  const dividendCents = Math.min(1_000_000, Math.floor(dividendCapacity(lab.state) / 10_000) * 10_000);
  assert.ok(dividendCents > 0);
  lab.queue({ kind: 'pay_dividend', amountCents: dividendCents });
  lab.step();
  assert.equal(trailingDividendsCents(lab.state, owner), dividendCents);
  const before = structuredClone(lab.state);
  before.slices.company.companies[owner].finance.dividends = [];
  const plain = termLoanQuote(before, 52, 1_000_000, owner), boosted = termLoanQuote(lab.state, 52, 1_000_000, owner);
  const discount = boosted.adjustments.find(item => item.reason === 'investor-confidence');
  assert.ok(discount && discount.deltaBps < 0 && -discount.deltaBps <= rules.maxAprDiscountBps);
  assert.ok(boosted.aprBps < plain.aprBps);
  assert.ok(plain.totalInterestCents - boosted.totalInterestCents < dividendCents);
  const seedPlain = equityRoundQuote(before, 'seed', owner), seedBoosted = equityRoundQuote(lab.state, 'seed', owner);
  assert.ok(seedBoosted.investorConfidenceBps > 0 && seedBoosted.investorConfidenceBps <= rules.maxValuationBonusBps);
  assert.ok(seedBoosted.stakeBps < seedPlain.stakeBps);
  // Stake value saved, at the investors' price: amount x (plain stake - boosted stake) / boosted stake.
  assert.ok(mulDiv(seedBoosted.amountCents, seedPlain.stakeBps - seedBoosted.stakeBps, seedBoosted.stakeBps, 'ceil') < dividendCents);

  // Each dividend backs one financing: after the seed round the same dividend no longer counts.
  lab.queue({ kind: 'raise_equity_round', roundId: 'seed' });
  lab.step();
  assert.equal(lab.company.finance.rounds.at(-1)!.stakeBps, seedBoosted.stakeBps);
  assert.equal(trailingDividendsCents(lab.state, owner), 0);
  assert.equal(termLoanQuote(lab.state, 52, 1_000_000, owner).adjustments.some(item => item.reason === 'investor-confidence'), false);
  assert.deepEqual(roundTrip(lab.state), lab.state);
});

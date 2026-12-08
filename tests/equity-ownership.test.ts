import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { EQUITY_BUYBACK_RULES, EQUITY_ROUNDS, FOUNDER_STANDING_RULES, INVESTOR_CONFIDENCE_RULES, INVESTOR_PRESSURE_RULES } from '../src/content/finance';
import type { GameState } from '../src/contracts/types';
import { crisisAllows } from '../src/core/cash-crisis';
import { previewCommand, validateState } from '../src/core/engine';
import { dividendCapacity, equityBuybackPriceCents, equityBuybackQuote, equityRoundQuote, founderAfterBuyback, founderStandingWeightBps,
  investorPressure, termLoanQuote } from '../src/core/finance';
import { mulDiv } from '../src/core/math';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { backfillEquityBuybacks } from '../src/core/migrations-alpha16-equity-buybacks';
import { getFounderStanding } from '../src/modules/founder-standing';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

let fixture: GameState | undefined;
function fixtureDirectory() {
  return typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
}
function profitableLab(prefix: string) {
  if (!fixture) {
    const imported = deserializeState(readFileSync(join(fixtureDirectory(), 'wave26-published.json'), 'utf8'));
    assert.ok(imported.ok, imported.ok ? undefined : imported.error);
    const migrated = new NaturalBusinessCampaign(imported.state, 'equity-migration');
    migrated.step(8);
    fixture = migrated.state;
  }
  return new NaturalBusinessCampaign(structuredClone(fixture), prefix);
}
const roundTrip = (state: GameState) => {
  const decoded = deserializeState(serializeState(state));
  assert.ok(decoded.ok, decoded.ok ? undefined : decoded.error);
  return decoded.state;
};

test('an old save loads with an empty buyback history for every company, and the backfill is idempotent', () => {
  const imported = deserializeState(readFileSync(join(fixtureDirectory(), 'wave26-published.json'), 'utf8'));
  assert.ok(imported.ok, imported.ok ? undefined : imported.error);
  for (const company of Object.values(imported.state.slices.company.companies)) assert.deepEqual(company.finance.buybacks, []);
  const again = structuredClone(imported.state);
  backfillEquityBuybacks(again);
  assert.deepEqual(again, imported.state);
  const empty = structuredClone(imported.state);
  empty.slices.company.companies = {};
  backfillEquityBuybacks(empty);
  validateState(imported.state);
});

test('a founder who never sold equity has no buyback, no investor pressure and full standing weight', () => {
  const lab = profitableLab('never-sold'), owner = lab.state.playerCompanyId;
  assert.equal(lab.company.founderOwnershipBps, 10000);
  assert.match(previewCommand(lab.state, { kind: 'buy_back_equity', tranches: 1 }).reason?.message ?? '', /whole company/);
  assert.equal(investorPressure(lab.state, owner).active, false);
  assert.equal(founderStandingWeightBps(10000), 10000);
  const standing = getFounderStanding(lab.state);
  assert.equal(standing.weightBps, 10000);
  assert.equal(standing.standingPoints, standing.achievementPoints);
});

test('selling a round and buying it straight back always loses money, even with dividend confidence', () => {
  const lab = profitableLab('round-trip'), owner = lab.state.playerCompanyId;
  // A dividend first, so the round carries the largest valuation bonus the dividend can earn.
  const dividendCents = Math.min(1_000_000, Math.floor(dividendCapacity(lab.state) / 10_000) * 10_000);
  lab.queue({ kind: 'pay_dividend', amountCents: dividendCents });
  lab.step();
  const round = equityRoundQuote(lab.state, 'seed', owner);
  assert.equal(round.reason, null);
  const roundId = lab.queue({ kind: 'raise_equity_round', roundId: 'seed' });
  lab.step();
  const raised = lab.state.slices.company.ledger.find(fact => fact.id === 'equity:' + roundId)!;
  const diluted = lab.company.founderOwnershipBps;
  assert.ok(diluted < 10000);
  const tranches = Math.ceil((10000 - diluted) / EQUITY_BUYBACK_RULES.stepBps);
  const quote = equityBuybackQuote(lab.state, tranches, owner);
  assert.equal(quote.reason, null, quote.reason ?? undefined);
  assert.equal(quote.founderAfterBps, 10000);
  const preview = previewCommand(lab.state, { kind: 'buy_back_equity', tranches });
  assert.ok(preview.accepted, preview.reason?.message);
  assert.equal(preview.upfrontCostCents, quote.priceCents);
  const buybackId = lab.queue({ kind: 'buy_back_equity', tranches });
  lab.step();
  const paid = lab.state.slices.company.ledger.find(fact => fact.id === 'equity-buyback:' + buybackId)!;
  assert.equal(paid.amountCents, quote.priceCents);
  assert.equal(paid.kind, 'expense');
  assert.equal(lab.company.founderOwnershipBps, 10000);
  assert.ok(paid.amountCents > raised.amountCents, `buyback ${paid.amountCents} should exceed the round ${raised.amountCents}`);
  // The loss is at least the premium on the stake value, less the largest confidence bonus.
  assert.ok(paid.amountCents - raised.amountCents >= mulDiv(raised.amountCents, EQUITY_BUYBACK_RULES.premiumBps - INVESTOR_CONFIDENCE_RULES.maxValuationBonusBps * 2, 10000));
  assert.deepEqual(lab.company.finance.buybacks.at(-1), { week: lab.week, commandId: buybackId, priceCents: quote.priceCents,
    valuationCents: quote.valuationCents, founderBeforeBps: diluted, founderAfterBps: 10000 });
  validateState(lab.state);
  assert.deepEqual(roundTrip(lab.state), lab.state);
});

test('the price formula makes every round trip a loss for any stake, multiplier and step size', () => {
  for (const round of EQUITY_ROUNDS) for (const multiplierBps of [7_000, 10_000, 13_000]) for (const founder of [10_000, 8_000, 5_500, 3_200]) {
    for (const bonusBps of [0, INVESTOR_CONFIDENCE_RULES.maxValuationBonusBps]) {
      const sold = Math.min(13_000, multiplierBps + bonusBps);
      const stakeBps = mulDiv(round.baseStakeBps, 10000, sold, 'ceil'), after = mulDiv(founder, 10000 - stakeBps, 10000);
      const valuationCents = mulDiv(mulDiv(round.amountCents, 10000, round.baseStakeBps), multiplierBps, 10000);
      // One step at a time costs at least as much as one large step.
      let price = 0, current = after;
      while (current < founder) {
        const next = founderAfterBuyback(current, 1);
        price += equityBuybackPriceCents(valuationCents, current, next).priceCents;
        current = next;
      }
      assert.ok(price > round.amountCents, `${round.id} at ${multiplierBps}+${bonusBps}, founder ${founder}`);
      assert.ok(equityBuybackPriceCents(valuationCents, after, founder).priceCents > round.amountCents);
    }
  }
});

test('buyback steps raise ownership with integer arithmetic, stop at 100%, and preview their effect on standing and pressure', () => {
  const lab = profitableLab('buyback-steps'), owner = lab.state.playerCompanyId;
  lab.queue({ kind: 'raise_equity_round', roundId: 'seed' });
  lab.step();
  const diluted = lab.company.founderOwnershipBps;
  const one = equityBuybackQuote(lab.state, 1, owner);
  assert.equal(one.founderAfterBps, diluted + EQUITY_BUYBACK_RULES.stepBps);
  assert.ok(Number.isSafeInteger(one.priceCents) && one.priceCents === one.baseCents + one.premiumCents);
  assert.equal(one.premiumCents, mulDiv(one.baseCents, 10000 + EQUITY_BUYBACK_RULES.premiumBps, 10000, 'ceil') - one.baseCents);
  assert.ok(one.standingWeightAfterBps > one.standingWeightBeforeBps);
  assert.equal(equityBuybackQuote(lab.state, EQUITY_BUYBACK_RULES.maxTranchesPerCommand, owner).founderAfterBps, 10000);
  assert.match(previewCommand(lab.state, { kind: 'buy_back_equity', tranches: EQUITY_BUYBACK_RULES.maxTranchesPerCommand + 1 }).reason?.message ?? '', /Choose 1 to/);
  assert.match(previewCommand(lab.state, { kind: 'buy_back_equity', tranches: 0 }).reason?.message ?? '', /Choose 1 to/);
  const id = lab.queue({ kind: 'buy_back_equity', tranches: 1 });
  assert.equal(previewCommand(lab.state, { kind: 'raise_equity_round', roundId: 'series-a' }).reason?.code, 'ALREADY_ACTIVE');
  lab.step();
  assert.equal(lab.company.founderOwnershipBps, one.founderAfterBps);
  assert.equal(lab.state.slices.company.ledger.find(fact => fact.id === 'equity-buyback:' + id)?.amountCents, one.priceCents);
  const standing = getFounderStanding(lab.state);
  assert.equal(standing.weightBps, founderStandingWeightBps(one.founderAfterBps));
  assert.equal(standing.standingPoints, mulDiv(standing.achievementPoints, standing.weightBps, 10000));
  assert.equal(founderStandingWeightBps(0), FOUNDER_STANDING_RULES.floorBps);
  validateState(lab.state);
});

test('buybacks are refused in a cash crisis and while a loan covenant forbids distributions', () => {
  const lab = profitableLab('buyback-blocked'), owner = lab.state.playerCompanyId;
  lab.queue({ kind: 'raise_equity_round', roundId: 'seed' });
  lab.step();
  const payload = { kind: 'buy_back_equity', tranches: 1 } as const;
  assert.ok(previewCommand(lab.state, payload).accepted);
  for (const companyId of [owner, 'rival-atlas']) assert.equal(crisisAllows(payload, lab.state, companyId), false);
  const crisis = structuredClone(lab.state), company = crisis.slices.company.companies[owner];
  company.cashCents = 0; company.arrearsCents = 1_000_000;
  company.crisis = { sinceWeek: crisis.week, deadlineWeek: crisis.week + 4 };
  assert.match(previewCommand(crisis, payload).reason?.message ?? '', /unpaid|crisis|recovery/i);
  assert.equal(investorPressure(crisis, owner, undefined, 3000).active, false);
  const borrowing = new NaturalBusinessCampaign(structuredClone(lab.state), 'buyback-loan');
  const limit = termLoanQuote(borrowing.state, 52, 500_000).limitCents;
  assert.ok(limit >= 500_000);
  borrowing.queue({ kind: 'take_term_loan', amountCents: 500_000, termWeeks: 52 });
  borrowing.step();
  assert.match(previewCommand(borrowing.state, payload).reason?.message ?? '', /loan/);
  // Shortfall: a price above the reserve-protected cash is refused with the shortfall warning.
  const poor = structuredClone(lab.state);
  poor.slices.company.companies[owner].cashCents = 1;
  const refused = previewCommand(poor, payload);
  assert.equal(refused.reason?.code, 'INSUFFICIENT_FUNDS');
});

test('investor pressure applies only below half ownership while profitable, within the confidence caps, and dividends lift it', () => {
  const lab = profitableLab('investor-pressure'), owner = lab.state.playerCompanyId;
  const rules = INVESTOR_PRESSURE_RULES, caps = INVESTOR_CONFIDENCE_RULES;
  const controlled = investorPressure(lab.state, owner, undefined, rules.founderBelowBps);
  assert.equal(controlled.active, false);
  const minority = investorPressure(lab.state, owner, undefined, rules.founderBelowBps - 1);
  assert.equal(minority.active, true, 'the profitable lab should face pressure as a minority owner');
  assert.equal(minority.shortfallBps, 10000);
  assert.equal(minority.valuationPenaltyBps, caps.maxValuationBonusBps);
  assert.equal(minority.aprPenaltyBps, caps.maxAprDiscountBps);
  assert.equal(minority.expectedDividendsCents, mulDiv(minority.trailingProfitCents, rules.expectedPayoutShareBps, 10000));

  // A minority founder's next financing is priced with the pressure, never beyond the caps.
  const sold = structuredClone(lab.state);
  sold.slices.company.companies[owner].founderOwnershipBps = rules.founderBelowBps - 1;
  const loan = termLoanQuote(sold, 52, 500_000, owner), plainLoan = termLoanQuote(lab.state, 52, 500_000, owner);
  assert.deepEqual(loan.adjustments.find(item => item.reason === 'investor-pressure'), { reason: 'investor-pressure', deltaBps: caps.maxAprDiscountBps });
  assert.ok(loan.aprBps >= plainLoan.aprBps && loan.aprBps - plainLoan.aprBps <= caps.maxAprDiscountBps);
  const round = equityRoundQuote(sold, 'seed', owner), plainRound = equityRoundQuote(lab.state, 'seed', owner);
  assert.ok(round.investorConfidenceBps < 0 && round.investorConfidenceBps >= -caps.maxValuationBonusBps);
  assert.ok(round.stakeBps >= plainRound.stakeBps);

  // An unprofitable company feels no pressure.
  const losing = structuredClone(sold);
  losing.slices.company.companies[owner].finance.revenueWindow = [];
  assert.equal(investorPressure(losing, owner).active, false);

  // Paying the expected dividend removes the pressure.
  const paying = new NaturalBusinessCampaign(structuredClone(lab.state), 'pressure-dividend');
  const amountCents = Math.ceil(minority.expectedDividendsCents / 100) * 100;
  if (amountCents <= dividendCapacity(paying.state)) {
    paying.queue({ kind: 'pay_dividend', amountCents });
    paying.step();
    const after = investorPressure(paying.state, owner, undefined, rules.founderBelowBps - 1);
    assert.ok(after.shortfallBps < minority.shortfallBps);
  }
});

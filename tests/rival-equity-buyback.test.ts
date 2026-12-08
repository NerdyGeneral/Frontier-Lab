import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { EQUITY_BUYBACK_RULES } from '../src/content/finance';
import { RIVAL_FINANCE_RULES } from '../src/content/rival-parity';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { advanceWeek } from '../src/core/engine';
import { equityBuybackQuote, founderAfterBuyback } from '../src/core/finance';
import { deserializeState } from '../src/core/snapshot';
import { proposeRivalFinanceAndResponse } from '../src/modules/rival-fleet';

const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');

/** A late lab with one rival that sold control (40% founder ownership), owes nothing and has no open incident. */
function rivalBelowControl(cashCents: number) {
  const loaded = deserializeState(readFileSync(join(directory, 'wave26-published.json'), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  const state = loaded.state;
  const rivalId = Object.keys(state.slices.markets.rivals).sort()[0];
  assert.ok(rivalId, 'the fixture has a rival');
  const company = state.slices.company.companies[rivalId];
  // It raised a large Series A earlier (an accepted command with its posted receipt); the buyback is priced from that round.
  const roundWeek = Math.max(1, state.week - 10);
  company.finance.rounds = [{ roundId: 'series-a', week: roundWeek, commandId: 'rival-series-a', amountCents: 75_000_000,
    stakeBps: 6_000, valuationMultiplierBps: 10_000, founderAfterBps: 4_000 }];
  state.commandReceipts['rival-series-a'] = { id: 'rival-series-a', week: roundWeek, status: 'accepted' };
  state.slices.company.postedFacts['equity:rival-series-a'] = true;
  company.finance.buybacks = [];
  company.founderOwnershipBps = 4_000;
  company.cashCents = cashCents;
  company.arrearsCents = 0;
  delete company.loan;
  company.finance.termLoan = null;
  for (const incident of Object.values(state.slices.fleet.incidents)) if (incident.companyId === rivalId) incident.status = 'closed';
  return { state, rivalId };
}

function decide(state: GameState, rivalId: string, budget: number) {
  const proposed: CommandPayload[] = [];
  proposeRivalFinanceAndResponse(state, rivalId, CONTENT, { budget, base: 1 }, false, payload => { proposed.push(payload); return true; });
  return proposed;
}

test('a rival below control with ample spare cash buys back one step, through the player\'s command', () => {
  const { state, rivalId } = rivalBelowControl(5_000_000_000);
  const quote = equityBuybackQuote(state, 1, rivalId, CONTENT);
  assert.equal(quote.reason, null, 'the rival can afford a one-step buyback');
  assert.ok(quote.priceCents > 0);
  const proposed = decide(state, rivalId, quote.priceCents * RIVAL_FINANCE_RULES.buybackBudgetMultiple);
  assert.deepEqual(proposed, [{ kind: 'buy_back_equity', tranches: 1 }]);

  // The proposal is the ordinary command: queued for the rival, it applies at the weekly boundary.
  const queued = structuredClone(state);
  queued.queuedCommands.push({ id: 'rival-buyback-test', companyId: rivalId, issuedForWeek: state.week + 1, payload: proposed[0] });
  const next = advanceWeek(queued, undefined, undefined, { recover: false });
  assert.ok(next.accepted, next.reason?.message);
  const after = next.state.slices.company.companies[rivalId];
  assert.equal(after.founderOwnershipBps, founderAfterBuyback(4_000, 1));
  assert.equal(after.founderOwnershipBps - 4_000, EQUITY_BUYBACK_RULES.stepBps);
  assert.equal(after.finance.buybacks.at(-1)?.priceCents, quote.priceCents);
});

test('a rival without the spare cash, or already in control, does not buy back', () => {
  const { state, rivalId } = rivalBelowControl(5_000_000_000);
  const price = equityBuybackQuote(state, 1, rivalId, CONTENT).priceCents;
  assert.deepEqual(decide(state, rivalId, price * RIVAL_FINANCE_RULES.buybackBudgetMultiple - 1), [], 'a budget under four times the price is not enough');

  const poor = rivalBelowControl(0);
  const short = equityBuybackQuote(poor.state, 1, poor.rivalId, CONTENT);
  assert.ok(short.reason, 'with no spare cash the buyback quote is refused');
  assert.deepEqual(decide(poor.state, poor.rivalId, Number.MAX_SAFE_INTEGER), []);

  const controlling = structuredClone(state);
  controlling.slices.company.companies[rivalId].founderOwnershipBps = RIVAL_FINANCE_RULES.buybackBelowFounderBps;
  assert.deepEqual(decide(controlling, rivalId, Number.MAX_SAFE_INTEGER), []);
});

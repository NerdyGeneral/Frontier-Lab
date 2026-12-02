import test from 'node:test';
import { getKnownWeeklyBaseCost } from '../src/core/selectors';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { CRISIS_COMMAND_MESSAGE, CRISIS_WEEKS, emergencyLoanTerms, inCashCrisis, LOAN_TERM_WEEKS, operationsSuspended } from '../src/core/cash-crisis';
import { deserializeState, serializeState } from '../src/core/snapshot';

const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
const player = (state: GameState) => state.slices.company.companies[state.playerCompanyId];
const staff = (state: GameState) => Object.values(state.slices.company.staff).filter(member => member.companyId === state.playerCompanyId);
let ids = 0;
function queue(state: GameState, payload: CommandPayload): GameState {
  const result = submitCommand(state, payload, CONTENT, 'crisis-' + ids++);
  assert.ok(result.accepted, `${payload.kind}: ${result.reason?.message}`);
  return result.state;
}
function step(state: GameState): GameState {
  const tick = advanceWeek(state, CONTENT);
  assert.ok(tick.accepted, tick.reason?.message);
  return tick.state;
}
/** A new lab that hires ten people it cannot afford and plays until the first unpaid bill. */
function overHired(): GameState {
  let state = createInitialState();
  for (const role of ['research', 'ml', 'data', 'infrastructure', 'commercial', 'research', 'ml', 'data', 'infrastructure', 'commercial'] as const) state = queue(state, { kind: 'hire_staff', role });
  for (let week = 0; week < 30 && !player(state).crisis; week++) state = step(state);
  assert.ok(player(state).crisis, 'the lab must run out of cash');
  return state;
}

test('unpaid bills open a four-week recovery window instead of stopping the lab', () => {
  const state = overHired(), company = player(state);
  assert.ok(company.arrearsCents > 0);
  assert.equal(company.cashCents, 0);
  assert.deepEqual(company.crisis, { sinceWeek: state.week, deadlineWeek: state.week + CRISIS_WEEKS });
  assert.equal(company.bankruptWeek, undefined);
  assert.equal(inCashCrisis(state), true);
  assert.equal(operationsSuspended(state, state.playerCompanyId), false, 'the player keeps operating during the window');
  assert.ok(state.journal.some(entry => /^Cash crisis: .* went unpaid\. You have until the end of Week/.test(entry.message)));
  assert.deepEqual(validateState(state, CONTENT), []);

  // Time keeps moving, and the team keeps producing work points.
  const next = step(state);
  assert.equal(next.week, state.week + 1);
  assert.ok(Object.values(next.slices.company.lastStaff[next.playerCompanyId].capacity).some(points => points > 0), 'staff still supply work during the window');
  assert.ok(player(next).arrearsCents > company.arrearsCents, 'another unaffordable week adds to the unpaid bills');
  assert.deepEqual(player(next).crisis, company.crisis, 'the deadline does not move');
});

test('a crisis allows cost-cutting and financing only, and lets them through with no cash', () => {
  const state = overHired();
  for (const payload of [{ kind: 'hire_staff', role: 'ml' }, { kind: 'prepare_data', packetId: CONTENT.starterData.id },
    { kind: 'set_cloud_capacity', cu: state.slices.compute.fleets[state.playerCompanyId].cloudCU + 1_000_000_000 }] as CommandPayload[]) {
    const preview = previewCommand(state, payload, CONTENT);
    assert.equal(preview.accepted, false, payload.kind + ' must be refused');
    assert.equal(preview.reason?.code, 'ARREARS');
    assert.equal(preview.reason?.message, CRISIS_COMMAND_MESSAGE);
  }
  // Dismissal costs two weeks of severance, which the lab cannot pay. It is still allowed.
  const member = staff(state)[0];
  const dismissal = previewCommand(state, { kind: 'dismiss_staff', staffId: member.id }, CONTENT);
  assert.equal(dismissal.accepted, true, dismissal.reason?.message);
  assert.ok(dismissal.upfrontCostCents > player(state).cashCents);
  // Releasing the unallocated part of the cloud reservation is a cut.
  const fleet = state.slices.compute.fleets[state.playerCompanyId], allocated = fleet.allocation.serving + fleet.allocation.development + fleet.allocation.research;
  assert.ok(allocated < fleet.cloudCU, 'the opening lab leaves some cloud compute unallocated');
  const lower = previewCommand(state, { kind: 'set_cloud_capacity', cu: allocated }, CONTENT);
  assert.equal(lower.accepted, true, 'lowering cloud capacity is a cut: ' + lower.reason?.message);
  assert.equal(previewCommand(state, { kind: 'take_emergency_loan' }, CONTENT).accepted, true);

  const before = player(state).arrearsCents;
  const after = step(queue(state, { kind: 'dismiss_staff', staffId: member.id }));
  assert.equal(staff(after).some(item => item.id === member.id), false);
  assert.ok(player(after).arrearsCents > before + dismissal.upfrontCostCents - 1, 'severance joins the unpaid bills');
  assert.deepEqual(validateState(after, CONTENT), []);
});

test('doing nothing ends the run when the window closes', () => {
  let state = overHired();
  const deadline = player(state).crisis!.deadlineWeek;
  while (state.week < deadline) { assert.equal(player(state).bankruptWeek, undefined); state = step(state); }
  assert.equal(player(state).bankruptWeek, deadline);
  assert.equal(operationsSuspended(state, state.playerCompanyId), true);
  assert.deepEqual(validateState(state, CONTENT), []);
  const tick = advanceWeek(state, CONTENT);
  assert.equal(tick.accepted, false); assert.equal(tick.reason?.code, 'BANKRUPT');
  for (const payload of [{ kind: 'take_emergency_loan' }, { kind: 'dismiss_staff', staffId: staff(state)[0].id }, { kind: 'rename_company', name: 'Too late' }] as CommandPayload[])
    assert.equal(submitCommand(state, payload, CONTENT).reason?.code, 'BANKRUPT', payload.kind);
  const reloaded = deserializeState(serializeState(state, CONTENT), CONTENT);
  assert.ok(reloaded.ok); assert.equal(player(reloaded.state).bankruptWeek, deadline);
});

test('an emergency loan plus cuts clears the crisis; the loan is repaid weekly and only one can be open', () => {
  let state = overHired();
  const terms = emergencyLoanTerms(state, CONTENT), owed = player(state).arrearsCents;
  assert.ok(terms.principalCents > owed, 'the loan covers the bills plus a few weeks of costs');
  assert.equal(terms.weeklyPaymentCents, Math.ceil(terms.totalRepaidCents / LOAN_TERM_WEEKS));
  // Borrow, and let go of everyone who was hired.
  state = queue(state, { kind: 'take_emergency_loan' });
  for (const member of staff(state)) state = queue(state, { kind: 'dismiss_staff', staffId: member.id });
  const expenseBefore = player(state).totalOperatingExpenseCents;
  state = step(state);
  const company = player(state);
  assert.equal(company.arrearsCents, 0, 'the loan and remaining cash settle the unpaid bills');
  assert.equal(company.crisis, undefined);
  assert.ok(company.cashCents > 0);
  assert.equal(company.loan?.principalCents, terms.principalCents);
  assert.equal(company.loan?.remainingCents, terms.totalRepaidCents);
  assert.equal(company.loan?.totalRepayableCents, terms.totalRepaidCents, 'the loan keeps the total it was drawn at');
  assert.ok(state.slices.company.ledger.some(entry => entry.label === 'Emergency loan' && entry.kind === 'receipt' && entry.category === 'financing' && entry.amountCents === terms.principalCents));
  assert.ok(state.journal.some(entry => / of earlier unpaid bills paid\.$/.test(entry.message)));
  assert.equal(company.earnedRevenueCents, 0, 'borrowed money is not revenue');
  assert.ok(state.journal.some(entry => entry.message === 'The unpaid bills are cleared and the cash crisis is over.'));
  assert.deepEqual(validateState(state, CONTENT), []);
  assert.equal(inCashCrisis(state), false);

  // No second loan while this one is open, and none without unpaid bills.
  const second = previewCommand(state, { kind: 'take_emergency_loan' }, CONTENT);
  assert.equal(second.accepted, false); assert.match(second.reason!.message, /still being repaid/);

  // Ordinary play resumes, and repayments start the week after the loan arrived.
  assert.equal(previewCommand(state, { kind: 'hire_staff', role: 'ml' }, CONTENT).accepted, true);
  const operatingBefore = player(state).totalOperatingExpenseCents;
  const week2 = step(state);
  assert.equal(player(week2).loan?.remainingCents, terms.totalRepaidCents - terms.weeklyPaymentCents);
  assert.equal(player(week2).loan?.totalRepayableCents, terms.totalRepaidCents);
  const repayment = week2.slices.company.ledger.find(entry => entry.id === `${week2.playerCompanyId}:loan-repayment:${week2.week}`);
  assert.equal(repayment?.amountCents, terms.weeklyPaymentCents); assert.equal(repayment?.category, 'financing');
  const weeklyOperating = player(week2).totalOperatingExpenseCents - operatingBefore;
  assert.equal(weeklyOperating, player(week2).lastWeek.operatingExpenseCents);
  assert.ok(!week2.slices.company.ledger.some(entry => entry.week === week2.week && entry.category === 'financing' && entry.kind === 'expense' && entry.amountCents === weeklyOperating), 'repayments are not operating expenses');
  assert.ok(expenseBefore <= operatingBefore);
});

test('a lab with paying customers keeps serving them through a crisis and its revenue pays the bills down', () => {
  const loaded = deserializeState(readFileSync(join(directory, 'polish-035-active-published.json'), 'utf8'), CONTENT);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  // Take away the cash cushion and add more unpaid bills than a week of revenue covers.
  const broke = structuredClone(loaded.state), owner = broke.playerCompanyId;
  const revenue = broke.slices.company.companies[owner].lastWeek.revenueCents;
  assert.ok(revenue > 0, 'the fixture needs a revenue-earning lab');
  broke.slices.company.companies[owner].cashCents = 0;
  broke.slices.company.companies[owner].arrearsCents = revenue * 3;
  broke.slices.company.companies[owner].crisis = { sinceWeek: broke.week, deadlineWeek: broke.week + CRISIS_WEEKS };
  assert.deepEqual(validateState(broke, CONTENT), []);
  const served = (state: GameState) => state.slices.company.companies[owner].lastWeek.revenueCents;
  const first = step(broke);
  assert.ok(served(first) > 0, 'customers are still served and billed during the window');
  assert.ok(first.slices.company.companies[owner].arrearsCents < revenue * 3, 'revenue pays the unpaid bills down');
  assert.equal(operationsSuspended(first, owner), false);
});

test('a rival with unpaid bills is in the same recovery window as the player and keeps operating', () => {
  const state = createInitialState(), rival = Object.keys(state.slices.company.companies).find(id => id !== state.playerCompanyId)!;
  const forged = structuredClone(state);
  forged.slices.company.companies[rival].arrearsCents = 500;
  assert.equal(operationsSuspended(forged, rival), false);
  assert.equal(inCashCrisis(forged, rival), true);
  assert.equal(inCashCrisis(forged), false, 'the player is not in a crisis');
  assert.equal(operationsSuspended(forged, forged.playerCompanyId), false);
});

test('an action that would leave next week\'s bills unpaid is flagged before it is confirmed', () => {
  let state = createInitialState();
  assert.equal(previewCommand(state, { kind: 'hire_staff', role: 'ml' }, CONTENT).leavesBillsUnpaid, undefined, 'a healthy lab is not warned');
  for (const role of ['research', 'ml', 'data', 'infrastructure', 'commercial', 'research', 'ml', 'data', 'infrastructure', 'commercial'] as const) state = queue(state, { kind: 'hire_staff', role });
  while (player(state).cashCents > 4 * 2_000_00 && !player(state).crisis) state = step(state);
  let warned = false;
  for (let week = 0; week < 12 && !player(state).crisis && !warned; week++) {
    const preview = previewCommand(state, { kind: 'hire_staff', role: 'ml' }, CONTENT);
    warned = preview.accepted && preview.leavesBillsUnpaid === true;
    if (!warned) state = step(state);
  }
  assert.ok(warned, 'the hire that the lab cannot carry is flagged while it is still allowed');
});

test('forged crisis, bankruptcy and loan records are rejected', () => {
  const crisis = overHired();
  const mutations: ((state: GameState) => void)[] = [
    state => { player(state).crisis!.deadlineWeek = player(state).crisis!.sinceWeek; },
    state => { player(state).crisis!.deadlineWeek += 500; },
    state => { player(state).crisis!.sinceWeek = state.week + 1; player(state).crisis!.deadlineWeek = state.week + 1 + CRISIS_WEEKS; },
    state => { player(state).arrearsCents = 0; },
    state => { player(state).bankruptWeek = state.week; },
    state => { delete player(state).crisis; player(state).bankruptWeek = state.week; },
    state => { player(state).loan = { takenWeek: state.week, principalCents: 100, weeklyPaymentCents: 10, remainingCents: 5_000, totalRepayableCents: 5_000 }; },
    state => { player(state).loan = { takenWeek: state.week, principalCents: 100, weeklyPaymentCents: 10, remainingCents: 131, totalRepayableCents: 130 }; },
    state => { player(state).loan = { takenWeek: state.week + 1, principalCents: 100, weeklyPaymentCents: 10, remainingCents: 100, totalRepayableCents: 130 }; },
    // Rivals may now hold crisis records, but within the same bounds as the player's.
    state => { const rival = Object.keys(state.slices.company.companies).find(id => id !== state.playerCompanyId)!; state.slices.company.companies[rival].crisis = { sinceWeek: state.week, deadlineWeek: state.week + CRISIS_WEEKS }; },
  ];
  for (const [index, mutate] of mutations.entries()) {
    const forged = structuredClone(crisis); mutate(forged);
    assert.ok(validateState(forged, CONTENT).length > 0, 'forgery ' + index + ' must be rejected');
  }
});

// A saved crisis or loan keeps the terms it was given. Changing the window length or the
// loan price in a later version must not turn an existing save invalid.
test('a crisis or loan granted on other terms is still a valid save', () => {
  const longer = overHired();
  player(longer).crisis!.deadlineWeek = player(longer).crisis!.sinceWeek + CRISIS_WEEKS + 2;
  assert.deepEqual(validateState(longer, CONTENT), []);
  const dearer = overHired();
  player(dearer).loan = { takenWeek: dearer.week, principalCents: 1_000_000, weeklyPaymentCents: 80_000, remainingCents: 1_900_000, totalRepayableCents: 2_000_000 };
  assert.deepEqual(validateState(dearer, CONTENT), []);
});

test('an outstanding loan repayment counts as a known weekly bill', () => {
  const state = overHired(), before = getKnownWeeklyBaseCost(state, CONTENT);
  player(state).loan = { takenWeek: state.week, principalCents: 1_000_000, weeklyPaymentCents: 50_000, remainingCents: 30_000, totalRepayableCents: 1_300_000 };
  assert.equal(getKnownWeeklyBaseCost(state, CONTENT), before + 30_000, 'the last payment is only what remains');
  player(state).loan!.remainingCents = 900_000;
  assert.equal(getKnownWeeklyBaseCost(state, CONTENT), before + 50_000);
});

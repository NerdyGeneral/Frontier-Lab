import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { MARKET_SEGMENTS } from '../src/content/wave2-market';
import { RIVAL_FINANCE_RULES } from '../src/content/rival-parity';
import type { GameCommand, GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, validateState } from '../src/core/engine';
import { canonicalStateHash } from '../src/core/canonical';
import { CRISIS_COMMAND_MESSAGE, CRISIS_WEEKS, crisisAllows, inCashCrisis, operationsSuspended } from '../src/core/cash-crisis';
import { deserializeState, serializeState } from '../src/core/snapshot';

const SWIFT = 'rival-swift', ATLAS = 'rival-atlas';
const company = (state: GameState, id: string) => state.slices.company.companies[id];
const accounts = (state: GameState, id: string) => state.slices.markets.cohorts.filter(cohort => cohort.companyId === id).reduce((sum, cohort) => sum + cohort.count, 0);
const rivalStaff = (state: GameState, id: string) => Object.values(state.slices.company.staff).filter(member => member.companyId === id);

function step(state: GameState): GameState {
  const tick = advanceWeek(state, CONTENT);
  assert.ok(tick.accepted, tick.reason?.message);
  assert.deepEqual(validateState(tick.state, CONTENT), []);
  return tick.state;
}
/** A new game in which the player has cash to spare, so only the rival's finances matter. */
function game(): GameState {
  const state = createInitialState();
  company(state, state.playerCompanyId).cashCents = 10_000_000_000;
  return state;
}
/** Every rival command queued while the rival is in a crisis is on the allow-list. */
function assertCrisisCommands(state: GameState, id: string, seen: GameCommand[]): void {
  for (const command of state.queuedCommands.filter(item => item.companyId === id)) {
    if (seen.some(item => item.id === command.id)) continue;
    seen.push(command);
    if (inCashCrisis(state, id)) {
      assert.ok(crisisAllows(command.payload, state, id), command.payload.kind + ' is not a crisis command');
      assert.ok((RIVAL_FINANCE_RULES.crisisOrder as readonly string[]).includes(command.payload.kind), command.payload.kind + ' is not in the crisis order');
    }
  }
}
function assertPopulation(state: GameState): void {
  for (const segment of MARKET_SEGMENTS) {
    const used = state.slices.markets.cohorts.filter(c => (c.segmentId ?? 'regular') === segment.id).reduce((sum, c) => sum + c.count, 0)
      + state.slices.markets.trials.filter(t => (t.segmentId ?? 'regular') === segment.id).reduce((sum, t) => sum + t.count, 0)
      + (state.slices.markets.returnedNextWeek[segment.id] ?? 0);
    assert.ok(used <= segment.population, segment.name + ' must remain finite.');
  }
  for (const cohort of state.slices.markets.cohorts) assert.ok(cohort.count >= 0);
}

test('a rival that runs out of cash enters the recovery window and keeps operating', () => {
  let state = game();
  company(state, SWIFT).cashCents = 0;
  state = step(state);
  const swift = company(state, SWIFT);
  assert.ok(swift.arrearsCents > 0);
  assert.equal(swift.cashCents, 0);
  assert.deepEqual(swift.crisis, { sinceWeek: state.week, deadlineWeek: state.week + CRISIS_WEEKS });
  assert.equal(inCashCrisis(state, SWIFT), true);
  assert.equal(operationsSuspended(state, SWIFT), false);
  assert.equal(state.slices.markets.rivals[SWIFT].withdrawn, false);
  assert.ok(state.journal.some(entry => entry.message.startsWith('Swiftworks has unpaid bills') && entry.message.includes(`Week ${swift.crisis!.deadlineWeek}`)),
    'the player sees the rival\'s crisis');
  assert.equal(inCashCrisis(state), false, 'the player is not in a crisis');

  const next = step(state);
  assert.ok(next.slices.products.lastUsage[`${SWIFT}-product`].executedWork > 0, 'customers are still served');
  assert.ok(next.slices.compute.fleets[SWIFT].lastWork.serving > 0);
  assert.ok(Object.values(next.slices.company.lastStaff[SWIFT].capacity).some(points => points > 0), 'staff still work');
});

test('a rival in a crisis borrows, cuts costs and recovers', () => {
  let state = game();
  company(state, SWIFT).cashCents = 0;
  const seen: GameCommand[] = [];
  state = step(state);
  const deadline = company(state, SWIFT).crisis!.deadlineWeek;
  while (state.week < deadline && company(state, SWIFT).crisis) { assertCrisisCommands(state, SWIFT, seen); state = step(state); }
  assert.equal(company(state, SWIFT).crisis, undefined, 'the rival cleared its bills before the deadline');
  assert.equal(company(state, SWIFT).arrearsCents, 0);
  assert.equal(company(state, SWIFT).bankruptWeek, undefined);
  assert.ok(seen.some(command => command.payload.kind === 'take_emergency_loan'), 'the emergency loan comes first');
  assert.equal(state.commandReceipts[seen.find(command => command.payload.kind === 'take_emergency_loan')!.id]?.status, 'accepted');
  assert.ok(state.slices.company.ledger.some(entry => entry.companyId === SWIFT && entry.label === 'Emergency loan' && entry.kind === 'receipt' && entry.category === 'financing'));
  assert.ok(company(state, SWIFT).loan, 'the loan is being repaid');
  assert.equal(company(state, SWIFT).earnedRevenueCents >= 0, true);
  assert.ok(state.journal.some(entry => entry.message === 'Swiftworks paid its unpaid bills and has recovered.'));
  assert.equal(state.slices.markets.rivals[SWIFT].withdrawn, false);

  // The loan is repaid each week like the player's.
  const remaining = company(state, SWIFT).loan!.remainingCents;
  state = step(state);
  assert.ok((company(state, SWIFT).loan?.remainingCents ?? 0) < remaining);
});

test('a rival that cannot borrow cuts its costs instead', () => {
  let state = game();
  // An open loan rules out a second one, so only cost-cutting is left.
  company(state, SWIFT).cashCents = 0;
  company(state, SWIFT).loan = { takenWeek: 0, principalCents: 100_000, weeklyPaymentCents: 1_000, remainingCents: 100_000, totalRepayableCents: 100_000 };
  const fleetBefore = structuredClone(state.slices.compute.fleets[SWIFT]), staffBefore = rivalStaff(state, SWIFT).length;
  const seen: GameCommand[] = [];
  state = step(state);
  assert.ok(inCashCrisis(state, SWIFT));
  for (let week = 0; week < CRISIS_WEEKS && inCashCrisis(state, SWIFT); week++) { assertCrisisCommands(state, SWIFT, seen); state = step(state); }
  assert.ok(seen.length >= 2, 'the rival acts every week of its crisis');
  assert.equal(seen.some(command => command.payload.kind === 'take_emergency_loan'), false);
  assert.ok(seen.every(command => state.commandReceipts[command.id]?.status === 'accepted' || state.queuedCommands.includes(command)), 'every crisis command was admitted');
  const fleet = state.slices.compute.fleets[SWIFT];
  assert.equal(fleet.allocation.development + fleet.allocation.research, 0, 'development and research compute released');
  assert.ok(fleet.allocation.serving >= fleetBefore.allocation.serving, 'serving is kept');
  assert.ok(fleet.cloudCU < fleetBefore.cloudCU || rivalStaff(state, SWIFT).length < staffBefore, 'rent or payroll was cut');
  assert.ok(fleet.cloudCU >= RIVAL_FINANCE_RULES.crisisMinCloudCU);
});

function bankruptScenario(weeksAfter: number): { state: GameState; bankruptWeek: number; atBankruptcy: GameState } {
  let state = game();
  // Far more unpaid bills than a few weeks of cuts can clear, and no second loan.
  const atlas = company(state, ATLAS);
  atlas.cashCents = 0; atlas.arrearsCents = 5_000_000_000;
  atlas.loan = { takenWeek: 0, principalCents: 1_000_000, weeklyPaymentCents: 50_000, remainingCents: 1_000_000, totalRepayableCents: 1_000_000 };
  state = step(state);
  const deadline = company(state, ATLAS).crisis!.deadlineWeek;
  assert.equal(deadline, state.week + CRISIS_WEEKS);
  while (state.week < deadline) {
    assert.equal(company(state, ATLAS).bankruptWeek, undefined);
    assert.equal(operationsSuspended(state, ATLAS), false, 'operating until the deadline');
    state = step(state);
  }
  const atBankruptcy = state;
  for (let week = 0; week < weeksAfter; week++) state = step(state);
  return { state, bankruptWeek: deadline, atBankruptcy };
}

test('a rival that cannot recover goes bankrupt at the deadline, stops, and the market carries on', () => {
  const { bankruptWeek, atBankruptcy } = bankruptScenario(0);
  const before = company(atBankruptcy, ATLAS);
  assert.equal(before.bankruptWeek, bankruptWeek);
  assert.equal(atBankruptcy.slices.markets.rivals[ATLAS].withdrawn, true);
  assert.equal(operationsSuspended(atBankruptcy, ATLAS), true);
  assert.equal(inCashCrisis(atBankruptcy, ATLAS), false);
  assert.ok(atBankruptcy.journal.some(entry => entry.message.startsWith('Atlas Systems went bankrupt')), 'the player sees the bankruptcy');
  const reloaded = deserializeState(serializeState(atBankruptcy, CONTENT), CONTENT);
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);

  let state = atBankruptcy, previousAccounts = accounts(state, ATLAS);
  const otherAccounts = accounts(state, SWIFT) + accounts(state, 'rival-harbor');
  for (let week = 0; week < 32; week++) {
    state = step(state);
    const atlas = company(state, ATLAS);
    if (week < 12) assert.equal(company(state,'rival-summit'),undefined);
    if (week===12) {
      assert.equal(company(state,'rival-summit').name,'Summit Labs');
      assert.equal(accounts(state,'rival-summit'),0,'No inherited customers');
      assert.ok(deserializeState(serializeState(state)).ok);
    }
    assert.equal(atlas.arrearsCents, before.arrearsCents, 'no new unpaid bills');
    assert.equal(atlas.totalOperatingExpenseCents, before.totalOperatingExpenseCents, 'no new costs');
    assert.equal(atlas.bankruptWeek, bankruptWeek);
    assert.ok(!state.slices.company.ledger.some(entry => entry.companyId === ATLAS && entry.kind === 'expense' && entry.week > bankruptWeek), 'no bills after bankruptcy');
    assert.equal(state.queuedCommands.some(command => command.companyId === ATLAS), false, 'a bankrupt rival plans nothing');
    assert.deepEqual(state.slices.compute.fleets[ATLAS].lastWork, { serving: 0, development: 0, research: 0 });
    assert.ok(Object.values(state.slices.company.lastStaff[ATLAS].capacity).every(points => points === 0));
    assert.equal(state.slices.markets.rivals[ATLAS].withdrawn, true);
    assert.ok(accounts(state, ATLAS) <= previousAccounts, 'a bankrupt rival gains no customers');
    previousAccounts = accounts(state, ATLAS);
    assertPopulation(state);
  }
  assert.equal(state.week, bankruptWeek + 32);
  assert.ok(accounts(state,'rival-summit')>0,'The new lab competes for subscriptions.');
  assert.ok(previousAccounts < accounts(atBankruptcy, ATLAS) || accounts(atBankruptcy, ATLAS) === 0, 'its customers leave');
  assert.ok(accounts(state, SWIFT) + accounts(state, 'rival-harbor') > 0 && otherAccounts > 0, 'the other rivals carry on');
  assert.equal(company(state, SWIFT).bankruptWeek, undefined);
});

test('the same seed gives the same rival crisis twice', () => {
  const first = bankruptScenario(4), second = bankruptScenario(4);
  assert.equal(canonicalStateHash(first.state), canonicalStateHash(second.state));
});

test('rival commands outside the crisis allow-list are refused; allowed ones apply with no cash', () => {
  let state = game();
  company(state, SWIFT).cashCents = 0;
  state = step(state);
  assert.ok(inCashCrisis(state, SWIFT));
  const commercial = rivalStaff(state, SWIFT).find(member => member.role === 'commercial')!;
  const forged = structuredClone(state);
  forged.queuedCommands.push(
    { id: 'rival-test-hire', companyId: SWIFT, issuedForWeek: forged.week + 1, payload: { kind: 'hire_staff', role: 'ml' } },
    { id: 'rival-test-cloud', companyId: SWIFT, issuedForWeek: forged.week + 1, payload: { kind: 'set_cloud_capacity', cu: forged.slices.compute.fleets[SWIFT].cloudCU + 1_000_000_000 } },
    { id: 'rival-test-dismiss', companyId: SWIFT, issuedForWeek: forged.week + 1, payload: { kind: 'dismiss_staff', staffId: commercial.id } },
  );
  assert.deepEqual(validateState(forged, CONTENT), []);
  const next = step(forged);
  for (const id of ['rival-test-hire', 'rival-test-cloud']) {
    assert.equal(next.commandReceipts[id]?.status, 'rejected', id);
    assert.equal(next.commandReceipts[id]?.reason?.code, 'ARREARS');
    assert.equal(next.commandReceipts[id]?.reason?.message, CRISIS_COMMAND_MESSAGE);
  }
  assert.equal(next.commandReceipts['rival-test-dismiss']?.status, 'accepted', 'severance is allowed with no cash');
  assert.equal(rivalStaff(next, SWIFT).some(member => member.id === commercial.id), false);
});

test('forged rival crisis, bankruptcy and loan records out of bounds are rejected', () => {
  let state = game();
  company(state, SWIFT).cashCents = 0;
  state = step(state);
  assert.ok(company(state, SWIFT).crisis);
  const swift = (forged: GameState) => company(forged, SWIFT);
  const mutations: ((forged: GameState) => void)[] = [
    forged => { swift(forged).crisis!.deadlineWeek = swift(forged).crisis!.sinceWeek; },
    forged => { swift(forged).crisis!.deadlineWeek += 500; },
    forged => { swift(forged).crisis!.sinceWeek = forged.week + 1; swift(forged).crisis!.deadlineWeek = forged.week + 1 + CRISIS_WEEKS; },
    forged => { swift(forged).arrearsCents = 0; },
    forged => { swift(forged).bankruptWeek = forged.week; },
    forged => { delete swift(forged).crisis; swift(forged).bankruptWeek = forged.week; },
    forged => { swift(forged).bankruptWeek = swift(forged).crisis!.deadlineWeek; },
    forged => { swift(forged).loan = { takenWeek: forged.week, principalCents: 100, weeklyPaymentCents: 10, remainingCents: 5_000, totalRepayableCents: 5_000 }; },
    forged => { swift(forged).loan = { takenWeek: forged.week + 1, principalCents: 100, weeklyPaymentCents: 10, remainingCents: 100, totalRepayableCents: 130 }; },
    forged => { swift(forged).loan = { takenWeek: forged.week, principalCents: 100, weeklyPaymentCents: 0, remainingCents: 100, totalRepayableCents: 130 }; },
  ];
  for (const [index, mutate] of mutations.entries()) {
    const forged = structuredClone(state); mutate(forged);
    assert.ok(validateState(forged, CONTENT).length > 0, 'forgery ' + index + ' must be rejected');
  }
  // Records on other terms, within the bounds, remain valid for rivals as for the player.
  const longer = structuredClone(state);
  swift(longer).crisis!.deadlineWeek = swift(longer).crisis!.sinceWeek + CRISIS_WEEKS + 2;
  swift(longer).loan = { takenWeek: longer.week, principalCents: 1_000_000, weeklyPaymentCents: 80_000, remainingCents: 1_900_000, totalRepayableCents: 1_900_000 };
  assert.deepEqual(validateState(longer, CONTENT), []);
});

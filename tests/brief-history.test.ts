import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { CUSTOMER_BRIEFS } from '../src/content/customer-briefs';
import { SYSTEMS_BRIEFS } from '../src/content/systems-briefs';
import type { CustomerBrief, OptionalBriefId } from '../src/contracts/customer-briefs';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { ALPHA_5_BACKFILLS } from '../src/core/migrations-alpha5';
import { backfillAlpha5Briefs } from '../src/core/migrations-alpha5-briefs';
import { deserializeState } from '../src/core/snapshot';
import { briefPaymentId } from '../src/modules/customer-briefs';
import { createSystemsBriefTerms, getSystemsBriefOffers, getSystemsBriefOrders } from '../src/modules/systems-briefs';

// An accepted customer brief and a signed systems commission keep the terms they were accepted
// with. These tests change the live brief tables for the duration of one test and check that
// saves still validate, that what was signed is paid as signed, and that a new brief or offer
// gets the new terms.

const ALPHA_4 = '1.0.0-alpha.4';
function load(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : name + ': ' + loaded.error);
  return loaded.state;
}
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
function queue(state: GameState, payload: CommandPayload): GameState {
  const result = submitCommand(state, payload); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function step(state: GameState): GameState {
  const result = advanceWeek(state); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function until(state: GameState, done: (game: GameState) => boolean, limit: number): GameState {
  for (let i = 0; i < limit && !done(state); i++) state = step(state);
  assert.ok(done(state), 'Expected goal by Week ' + state.week); return state;
}
const brief = (state: GameState, id: OptionalBriefId) => state.slices.campaign.customerBriefs![id]!;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
/** Run `body` with every customer and systems brief fee, deadline, streak and workload changed. */
function withChangedBriefTables<T>(body: () => T): T {
  const saved = structuredClone({ customer: CUSTOMER_BRIEFS, systems: SYSTEMS_BRIEFS });
  try {
    for (const definition of Object.values(CUSTOMER_BRIEFS)) { definition.feeCents = definition.feeCents * 2 + 1; definition.qualifyingWeeks += 1; definition.weeks += 2; }
    for (const definition of SYSTEMS_BRIEFS as Mutable<typeof SYSTEMS_BRIEFS>) {
      definition.feeCents += 123_000; definition.requestsPerWeek += 1_500; definition.clients = ['Renamed ' + definition.clients[0], ...definition.clients.slice(1)];
    }
    return body();
  } finally {
    for (const [id, definition] of Object.entries(saved.customer)) Object.assign(CUSTOMER_BRIEFS[id as keyof typeof CUSTOMER_BRIEFS], definition);
    (SYSTEMS_BRIEFS as Mutable<typeof SYSTEMS_BRIEFS>).forEach((definition, index) => Object.assign(definition, saved.systems[index]));
  }
}

/** A new lab that has billed its first customer, so optional briefs open. */
function firstSale(): GameState {
  let s = createInitialState(CONTENT);
  s = queue(s, { kind: 'prepare_data', packetId: 'starter-public' });
  s = step(queue(s, { kind: 'allocate_compute', serving: 0, research: 0, development: 4 * U }));
  s = until(s, g => g.slices.data.packets['starter-public'].prepared, 3);
  s = step(queue(s, { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: 'starter-public' }));
  s = until(s, g => Object.values(g.slices.models.trainingRuns).some(run => run.status === 'complete'), 5);
  const modelId = Object.values(s.slices.models.trainingRuns).find(run => run.status === 'complete')!.outputModelId;
  s = step(queue(s, { kind: 'evaluate_model', modelId }));
  s = queue(s, { kind: 'deploy_product', modelId, priceCents: 1200, allowance: 100 });
  s = step(queue(s, { kind: 'allocate_compute', serving: 4 * U, development: 0, research: 0 }));
  return until(s, g => g.slices.company.companies[g.playerCompanyId].earnedRevenueCents > 0, 6);
}
let launched: GameState | undefined;
/** The launch brief accepted and one week delivered. */
function launchUnderway(): GameState {
  if (!launched) {
    const s = step(queue(firstSale(), { kind: 'accept_customer_brief', briefId: 'launch-window' }));
    assert.equal(brief(s, 'launch-window').qualifyingWeeks, 1);
    launched = s;
  }
  return structuredClone(launched);
}

test('an accepted customer brief is paid its signed fee after its signed streak when the brief table changes, and a new brief gets the new terms', () => {
  const state = launchUnderway(), signed = brief(state, 'launch-window');
  const original = { feeCents: CUSTOMER_BRIEFS['launch-window'].feeCents, requiredWeeks: CUSTOMER_BRIEFS['launch-window'].qualifyingWeeks, deadlineWeek: signed.deadlineWeek };
  assert.deepEqual({ feeCents: signed.feeCents, requiredWeeks: signed.requiredWeeks, deadlineWeek: signed.deadlineWeek }, original);
  withChangedBriefTables(() => {
    assert.notEqual(CUSTOMER_BRIEFS['launch-window'].feeCents, original.feeCents);
    assert.deepEqual(validateState(state), [], 'signed brief terms are history, not today\'s table');
    let current = step(state);
    const done = brief(current, 'launch-window');
    assert.equal(done.status, 'completed', 'the brief finishes after the two weeks it was signed for, not the three the table now asks');
    assert.equal(done.qualifyingWeeks, original.requiredWeeks);
    const payment = current.slices.company.ledger.find(fact => fact.id === briefPaymentId(current.playerCompanyId, 'launch-window'))!;
    assert.equal(payment.amountCents, original.feeCents);
    assert.deepEqual(validateState(current), []);
    // A brief accepted now is signed with today's changed table.
    current = step(queue(current, { kind: 'accept_customer_brief', briefId: 'model-acceptance' }));
    const fresh = brief(current, 'model-acceptance');
    assert.equal(fresh.feeCents, CUSTOMER_BRIEFS['model-acceptance'].feeCents);
    assert.equal(fresh.requiredWeeks, CUSTOMER_BRIEFS['model-acceptance'].qualifyingWeeks);
    assert.equal(fresh.deadlineWeek, fresh.startedWeek + CUSTOMER_BRIEFS['model-acceptance'].weeks - 1);
    assert.deepEqual(validateState(current), []);
  });
  // Edits that break consistency between saved records are still refused.
  for (const mutate of [
    (game: GameState) => { brief(game, 'launch-window').requiredWeeks = 0; },
    (game: GameState) => { brief(game, 'launch-window').qualifyingWeeks = brief(game, 'launch-window').requiredWeeks; },
    (game: GameState) => { brief(game, 'launch-window').deadlineWeek = brief(game, 'launch-window').startedWeek - 1; },
    (game: GameState) => { brief(game, 'launch-window').feeCents = 0; },
  ]) { const forged = structuredClone(state); mutate(forged); assert.ok(validateState(forged).length, mutate.toString()); }
  const paid = step(state);
  const overpaid = structuredClone(paid); brief(overpaid, 'launch-window').feeCents += 1;
  assert.ok(validateState(overpaid).some(issue => /delivery receipt/.test(issue.message)), 'the stored fee must match the posted payment');
});

/** Remove what the alpha.4 to alpha.5 step adds for customer briefs, as an alpha.4 build wrote the save. */
function asAlpha4(state: GameState): GameState {
  const old = structuredClone(state);
  for (const record of Object.values(old.slices.campaign.customerBriefs ?? {}) as Partial<CustomerBrief>[]) {
    delete record.feeCents; delete record.requiredWeeks;
    if (record.specialist) { const specialist = record.specialist as Partial<NonNullable<CustomerBrief['specialist']>>; delete specialist.requirements; delete specialist.proofIdentity; }
  }
  old.contentVersion = ALPHA_4; old.buildVersion = ALPHA_4;
  return old;
}

test('an alpha.4 save is backfilled with the fee and streak its briefs were accepted with, the same way every time', () => {
  assert.ok(ALPHA_5_BACKFILLS.includes(backfillAlpha5Briefs));
  const current = launchUnderway(), old = asAlpha4(current);
  assert.ok(!Object.hasOwn(old.slices.campaign.customerBriefs!['launch-window']!, 'feeCents'));
  const first = deserializeState(envelope(old)), second = deserializeState(envelope(old));
  assert.ok(first.ok, first.ok ? '' : first.error);
  assert.equal(first.migratedFrom, ALPHA_4);
  assert.deepEqual(first.state.slices.campaign.customerBriefs, current.slices.campaign.customerBriefs);
  assert.deepEqual(validateState(first.state), []);
  assert.deepEqual(second, first);
  // The backfill copies the frozen alpha.4 table, so a later table change does not reach it.
  withChangedBriefTables(() => {
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    const record = brief(loaded.state, 'launch-window');
    assert.deepEqual({ feeCents: record.feeCents, requiredWeeks: record.requiredWeeks }, { feeCents: 480_000, requiredWeeks: 2 });
  });
  // A state with no briefs is left alone.
  const empty = createInitialState(CONTENT), before = structuredClone(empty);
  backfillAlpha5Briefs(empty); assert.deepEqual(empty, before);
});

test('a late save keeps its signed systems commissions when the brief table changes, and new offers use the new table', () => {
  const state = load('connected-037-paid-published.json'), orders = getSystemsBriefOrders(state);
  assert.equal(orders.length, 4); assert.ok(orders.every(order => order.status === 'completed'));
  const before = structuredClone(state.slices.campaign.systemsBriefs), offeredBefore = getSystemsBriefOffers(state).map(offer => offer.feeCents);
  withChangedBriefTables(() => {
    // The canonical terms for these windows have changed: the stored terms are kept anyway.
    for (const order of orders) assert.notEqual(createSystemsBriefTerms(state.seed, order.briefId, order.terms.windowIndex).feeCents, order.terms.feeCents);
    assert.deepEqual(validateState(state), [], 'signed systems terms are history, not today\'s table');
    const offers = getSystemsBriefOffers(state);
    offers.forEach((offer, index) => assert.ok(offer.feeCents > offeredBefore[index], offer.id + ' is offered at the new fee'));
    let current = state;
    for (let week = 0; week < 3; week++) current = step(current);
    assert.deepEqual(current.slices.campaign.systemsBriefs, before);
    assert.deepEqual(validateState(current), []);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUSINESS_CUSTOMERS, COMMERCE_RULES } from '../src/content/wave3-commerce';
import { PRIVATE_APPLIANCE_BUYER } from '../src/content/wave27-appliance';
import type { GameState } from '../src/contracts/types';
import type { BusinessCustomerDefinition, CommercialContract } from '../src/contracts/wave3-commerce';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { ALPHA_4_BACKFILLS } from '../src/core/migrations-alpha4';
import { backfillAlpha4Contracts } from '../src/core/migrations-alpha4-contracts';
import { deserializeState } from '../src/core/snapshot';
import { COMMERCIAL_TERM_BOUNDS, assertCommercialServiceTerms } from '../src/core/wave3-commerce-validation';
import { businessCredits, commercialServiceTerms, retrievalOrganizationCount } from '../src/modules/business';
import { privateApplianceContractId } from '../src/modules/private-appliances';

// A signed contract, an installed index and a sold appliance keep the terms they were signed
// with. These tests change the live tables for the duration of one test and check that a
// late-game save still loads, keeps its terms and keeps billing by them, while a contract
// signed under the changed tables gets the new terms.

const ALPHA_3 = '1.0.0-alpha.3';
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
function load(name: string): GameState {
  const loaded = deserializeState(fixture(name));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
const step = (state: GameState) => { const result = advanceWeek(state); assert.equal(result.accepted, true, result.reason?.message); return result.state; };
const contracts = (state: GameState) => state.slices.products.commercialContracts;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
const customers = BUSINESS_CUSTOMERS as unknown as Mutable<BusinessCustomerDefinition>[];
const rules = COMMERCE_RULES as unknown as { -readonly [K in keyof typeof COMMERCE_RULES]: number };
const buyer = PRIVATE_APPLIANCE_BUYER as Mutable<typeof PRIVATE_APPLIANCE_BUYER>;

/** Every price, term, SLA, breach rule and upkeep rate a contract or index is signed with, changed. */
function withChangedTables<T>(body: () => T): T {
  const saved = { customers: customers.map(item => ({ ...item })), rules: { ...rules }, buyer: { ...buyer } };
  try {
    for (const customer of [...customers, buyer]) {
      customer.hostedWeeklyCents += 10_000; customer.licenseWeeklyCents += 5_000;
      customer.hostedSetupCents += 20_000; customer.licenseSetupCents += 20_000;
      customer.termWeeks = 6; customer.slaBps = 9950;
    }
    buyer.bundlePriceCents += 100_000;
    rules.slaPenaltyBps = 2500; rules.breachServiceBps = 9500; rules.consecutiveBreaches = 3;
    rules.retrievalDataStaffPerOrganization *= 2; rules.licenseDeliveryStaff *= 2; rules.supportStaffPerOrganization *= 2;
    return body();
  } finally {
    customers.forEach((item, index) => Object.assign(item, saved.customers[index]));
    Object.assign(rules, saved.rules); Object.assign(buyer, saved.buyer);
  }
}

const TERMS = ['termWeeks', 'slaBps', 'slaPenaltyBps', 'breachServiceBps', 'breachLimit'] as const;
const termsOf = (contract: CommercialContract) => Object.fromEntries(TERMS.map(term => [term, contract[term]])) as Pick<CommercialContract, typeof TERMS[number]>;
const signedTerms = (contract: CommercialContract) => ({ ...termsOf(contract), setupFeeCents: contract.setupFeeCents, weeklyPriceCents: contract.weeklyPriceCents,
  requiredDeliveryStaff: contract.requiredDeliveryStaff, supportStaffPerWeek: contract.supportStaffPerWeek });

test('a late save keeps its contracts and index terms, and keeps billing by them, when the commerce tables change', () => {
  const state = load('connected-037-paid-published.json');
  const license = contracts(state)['business:vector-studio'];
  assert.equal(license.status, 'active'); assert.equal(license.autoRenew, true);
  const before = Object.fromEntries(Object.values(contracts(state)).map(contract => [contract.id, signedTerms(contract)]));
  const indexes = Object.values(state.slices.products.retrievalInstalls);
  assert.ok(indexes.some(index => index.status === 'active'), 'the save holds a live retrieval index');
  const original = { license: license.weeklyPriceCents, dataStaff: rules.retrievalDataStaffPerOrganization, newcomer: customers.find(item => item.id === 'northline-operations')! };

  withChangedTables(() => {
    assert.deepEqual(validateState(state), [], 'signed terms are history, not today\'s table');
    // A contract signed now gets today's changed terms.
    const model = 'model-natural-business-command-159', signed = submitCommand(state, { kind: 'sign_business_contract', customerId: 'northline-operations', contractKind: 'customer-hosted', modelId: model });
    assert.equal(signed.accepted, true, signed.reason?.message);
    let current = step(signed.state);
    const newcomer = contracts(current)['business:northline-operations'];
    assert.deepEqual(termsOf(newcomer), { termWeeks: 6, slaBps: 9950, slaPenaltyBps: 2500, breachServiceBps: 9500, breachLimit: 3 });
    assert.equal(newcomer.weeklyPriceCents, original.newcomer.licenseWeeklyCents);
    assert.equal(newcomer.setupFeeCents, original.newcomer.licenseSetupCents);
    assert.equal(newcomer.requiredDeliveryStaff, rules.licenseDeliveryStaff);

    // The existing license reaches its term boundary and renews for its own twelve weeks,
    // billing its own price with its own SLA credits.
    const boundary = license.termEndsWeek!;
    while (current.week < boundary) current = step(current);
    const renewed = contracts(current)['business:vector-studio'];
    assert.equal(renewed.status, 'active'); assert.equal(renewed.termIndex, license.termIndex + 1);
    assert.equal(renewed.termEndsWeek! - renewed.termStartedWeek!, before[license.id].termWeeks);
    for (const contract of Object.values(contracts(current)).filter(item => before[item.id])) assert.deepEqual(signedTerms(contract), before[contract.id], contract.id);
    const invoices = current.slices.products.commercialInvoices.filter(invoice => invoice.contractId === license.id && invoice.week > state.week);
    assert.equal(invoices.length, current.week - state.week);
    for (const invoice of invoices) {
      assert.equal(invoice.grossCents, original.license);
      assert.equal(invoice.creditsCents, businessCredits(invoice.grossCents, invoice.serviceBps, license.slaBps, license.slaPenaltyBps));
    }
    // Index upkeep keeps the rate the index was installed with.
    for (const index of Object.values(current.slices.products.retrievalInstalls)) {
      assert.equal(index.dataStaffPerOrganization, original.dataStaff);
      if (index.lastUpkeepWeek === current.week && current.slices.products.offers[index.productId].status === 'active') {
        assert.equal(index.lastUpkeepRequired, retrievalOrganizationCount(current, index.productId, current.week) * original.dataStaff);
      }
    }
    assert.deepEqual(validateState(current), []);
  });
});

test('a sold appliance keeps its bundle price, setup fee and license terms when the buyer table changes', () => {
  const state = load('wave27-appliance-published.json'), contract = contracts(state)[privateApplianceContractId()];
  const order = state.slices.products.privateApplianceOrders![PRIVATE_APPLIANCE_BUYER.id]!;
  assert.ok(order.acceptedWeek !== null && contract.status === 'active', 'the save holds an accepted appliance with a live license');
  const before = { contract: signedTerms(contract), bundle: order.bundlePriceCents };
  withChangedTables(() => {
    assert.notEqual(buyer.licenseSetupCents, before.contract.setupFeeCents);
    assert.deepEqual(validateState(state), []);
    const next = step(state), after = contracts(next)[privateApplianceContractId()];
    assert.deepEqual(signedTerms(after), before.contract);
    assert.equal(next.slices.products.privateApplianceOrders![PRIVATE_APPLIANCE_BUYER.id]!.bundlePriceCents, before.bundle);
    assert.equal(after.lastUsage!.grossCents, before.contract.weeklyPriceCents);
  });
});

test('every stored service term has bounds, a value for new contracts and a backfill', () => {
  const terms = commercialServiceTerms(BUSINESS_CUSTOMERS[0]);
  assert.deepEqual(Object.keys(COMMERCIAL_TERM_BOUNDS).sort(), Object.keys(terms).sort());
  assert.doesNotThrow(() => assertCommercialServiceTerms(terms));
  for (const term of Object.keys(terms) as (keyof typeof terms)[]) {
    assert.throws(() => assertCommercialServiceTerms({ ...terms, [term]: COMMERCIAL_TERM_BOUNDS[term][1] + 1 }), new RegExp(term));
    assert.throws(() => assertCommercialServiceTerms({ ...terms, [term]: -1 }));
  }
  const state = load('connected-037-paid-published.json'), stripped = structuredClone(state);
  for (const contract of Object.values(contracts(stripped))) for (const term of Object.keys(terms)) delete (contract as unknown as Record<string, unknown>)[term];
  backfillAlpha4Contracts(stripped);
  assert.deepEqual(contracts(stripped), contracts(state));
});

/** Remove what the alpha.3 to alpha.4 step adds for contracts, indexes and licenses, as an alpha.3 build wrote the save. */
function asAlpha3(state: GameState): GameState {
  const old = structuredClone(state);
  for (const contract of Object.values(contracts(old)) as Partial<CommercialContract>[]) for (const term of TERMS) delete contract[term];
  for (const index of Object.values(old.slices.products.retrievalInstalls) as Partial<GameState['slices']['products']['retrievalInstalls'][string]>[]) delete index.dataStaffPerOrganization;
  for (const license of Object.values(old.slices.research.rivalLicenses ?? {}) as { termWeeks?: number }[]) delete license.termWeeks;
  old.contentVersion = ALPHA_3; old.buildVersion = ALPHA_3;
  return old;
}

test('an alpha.3 save is backfilled with the terms its contracts and indexes were signed with, the same way every time', () => {
  assert.ok(ALPHA_4_BACKFILLS.includes(backfillAlpha4Contracts));
  for (const name of ['connected-037-paid-published.json', 'wave27-appliance-published.json']) {
    const current = load(name), old = asAlpha3(current);
    assert.ok(Object.values(contracts(old)).every(contract => !Object.hasOwn(contract, 'termWeeks')));
    const first = deserializeState(envelope(old)), second = deserializeState(envelope(old));
    assert.ok(first.ok, first.ok ? '' : first.error);
    assert.equal(first.migratedFrom, ALPHA_3);
    assert.deepEqual(first.state.slices.products, current.slices.products, name);
    assert.deepEqual(validateState(first.state), []);
    assert.deepEqual(second, first);
  }
  // The backfill copies frozen alpha.3 terms, so a later table change does not reach it.
  const old = asAlpha3(load('connected-037-paid-published.json'));
  withChangedTables(() => {
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    assert.deepEqual(termsOf(contracts(loaded.state)['business:vector-studio']), { termWeeks: 12, slaBps: 9800, slaPenaltyBps: 1000, breachServiceBps: 9000, breachLimit: 2 });
    assert.ok(Object.values(loaded.state.slices.products.retrievalInstalls).every(index => index.dataStaffPerOrganization === 100_000_000));
  });
});

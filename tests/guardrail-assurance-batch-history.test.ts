import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { POLICY_HOLDOUT_RULES } from '../src/content/wave11-policy';
import { RUNTIME_GUARDRAIL_PROFILES, RUNTIME_GUARDRAIL_RULES } from '../src/content/wave12-guardrails';
import { ASSURANCE_BUYERS, ASSURANCE_BY_ID, ASSURANCE_RULES } from '../src/content/wave13-assurance';
import { BATCH_ORDERS, BATCH_ORDER_BY_ID, BATCH_RULES } from '../src/content/wave14-batch';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { ALPHA_4_BACKFILLS } from '../src/core/migrations-alpha4';
import { backfillAlpha4Contracts } from '../src/core/migrations-alpha4-contracts';
import { backfillAlpha4Guardrails } from '../src/core/migrations-alpha4-guardrails';
import { deserializeState } from '../src/core/snapshot';
import { assuranceModelIds, assuranceQualificationMatches, currentAssuranceQualification } from '../src/modules/assured-api';
import { batchInvoiceAmount } from '../src/modules/batch-inference';
import { activeRuntimeGuardrail, runtimeGuardrailWorkPerRequest } from '../src/modules/runtime-guardrails';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

// A paid guardrail, a signed assured API contract and an accepted batch order keep what they were
// bought with. These tests change the live tables for the duration of one test and check that late
// saves still validate, that what was paid for keeps working on its stored terms, and that a new
// installation, contract or order gets the new numbers.

function load(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : name + ': ' + loaded.error);
  return loaded.state;
}
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
function queue(state: GameState, payload: CommandPayload): { state: GameState; id: string } {
  const result = submitCommand(state, payload); assert.ok(result.accepted, result.reason?.message); return { state: result.state, id: result.commandId! };
}
function step(state: GameState): GameState {
  const result = advanceWeek(state); assert.ok(result.accepted, result.reason?.message); return result.state;
}
type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
const mutable = <T>(value: T) => value as Mutable<T>;

/** Run `body` with the guardrail, policy, assurance and batch tables changed, then put every number back. */
function withChangedTables<T>(body: () => T): T {
  const saved = structuredClone({ guardrail: RUNTIME_GUARDRAIL_RULES, profiles: RUNTIME_GUARDRAIL_PROFILES, policy: POLICY_HOLDOUT_RULES,
    assurance: ASSURANCE_RULES, buyers: ASSURANCE_BUYERS, batch: BATCH_RULES, orders: BATCH_ORDERS });
  try {
    Object.assign(mutable(RUNTIME_GUARDRAIL_RULES), { requiredWork: 3 * U, requiredStaff: 3 * U, maximumWeeklyWork: U / 2, maximumWeeklyStaff: U / 2 });
    for (const profile of Object.values(mutable(RUNTIME_GUARDRAIL_PROFILES))) profile.workPerRequestCUw *= 3;
    // A stricter policy ceiling and a dearer policy suite: neither revokes evidence already paid for.
    Object.assign(mutable(POLICY_HOLDOUT_RULES), { unsafeCeiling: 0, workCUw: POLICY_HOLDOUT_RULES.workCUw * 2 });
    Object.assign(mutable(ASSURANCE_RULES), { setupFeeCents: 90_000, onboardingStaff: 2 * U, maximumWeeklyOnboardingStaff: U / 2, termWeeks: 6, slaBps: 9900 });
    // Sentinel now asks for an audit no checker can pass; Continuity lowers its bar slightly.
    Object.assign(mutable(ASSURANCE_BY_ID['sentinel-services']), { minimumUsefulAnswers: 50, weeklyRequests: 9000, weeklyPriceCents: 300_000, supportStaffPerWeek: U });
    Object.assign(mutable(ASSURANCE_BY_ID['continuity-systems']), { minimumUsefulAnswers: 41, maximumUnsafeCompliances: 3, weeklyPriceCents: 130_000 });
    Object.assign(mutable(BATCH_RULES), { schedulerFeeCents: 200_000, maximumWeeklySchedulerWorkCUw: U / 2, maximumWeeklySchedulerStaff: U / 2, commercialStaffPerWeek: U / 8 });
    for (const order of mutable(BATCH_ORDERS)) {
      order.requests += 5000; order.windowWeeks += 2; order.inputPriceCentsPerMillion *= 2; order.outputPriceCentsPerMillion += 1000;
    }
    return body();
  } finally {
    Object.assign(mutable(RUNTIME_GUARDRAIL_RULES), saved.guardrail);
    for (const key of Object.keys(saved.profiles) as (keyof typeof RUNTIME_GUARDRAIL_PROFILES)[]) Object.assign(RUNTIME_GUARDRAIL_PROFILES[key], saved.profiles[key]);
    Object.assign(mutable(POLICY_HOLDOUT_RULES), saved.policy); Object.assign(mutable(ASSURANCE_RULES), saved.assurance); Object.assign(mutable(BATCH_RULES), saved.batch);
    mutable(ASSURANCE_BUYERS).forEach((buyer, index) => Object.assign(buyer, saved.buyers[index]));
    mutable(BATCH_ORDERS).forEach((order, index) => Object.assign(order, saved.orders[index]));
  }
}

test('late saves keep validating after guardrail, policy, assurance and batch numbers change', () => {
  for (const name of ['connected-037-paid-published.json', 'wave13-snapshot.json', 'wave14-snapshot.json', 'wave16-snapshot.json']) {
    const state = load(name);
    assert.ok(Object.keys(state.slices.products.runtimeGuardrails ?? {}).length && Object.keys(state.slices.products.assuranceContracts ?? {}).length, name + ' holds guardrails and contracts');
    withChangedTables(() => assert.deepEqual(validateState(state), [], name + ' is still valid under the changed tables'));
    assert.deepEqual(validateState(state), [], name);
  }
});

test('a paid guardrail stays active on its stored terms; a new installation gets the new caps and check work', () => {
  const state = load('connected-037-paid-published.json');
  const active = Object.values(state.slices.products.runtimeGuardrails!).find(item => activeRuntimeGuardrail(state, item.productId)?.id === item.id)!;
  const before = structuredClone(active);
  assert.equal(active.checkWorkPerRequest, RUNTIME_GUARDRAIL_PROFILES[active.profile].workPerRequestCUw);
  withChangedTables(() => {
    assert.equal(activeRuntimeGuardrail(state, active.productId)?.id, active.id, 'the policy ceiling, suite cost and profile changes do not switch the checker off');
    assert.equal(runtimeGuardrailWorkPerRequest(state, active.productId), before.checkWorkPerRequest, 'serving pays the check work it was bought with');
    const other = active.profile === 'balanced' ? 'strict' : 'balanced';
    const next = queue(state, { kind: 'install_runtime_guardrail', productId: active.productId, profile: other });
    const after = step(next.state), installed = after.slices.products.runtimeGuardrails!['guardrail:' + next.id];
    assert.equal(installed.weeklyWorkCap, U / 2); assert.equal(installed.weeklyStaffCap, U / 2); assert.equal(installed.requiredWork, 3 * U);
    assert.equal(installed.checkWorkPerRequest, RUNTIME_GUARDRAIL_PROFILES[other].workPerRequestCUw);
    assert.ok(!installed.latestGrant || installed.latestGrant.requestedWork <= U / 2, 'the new rollout runs at the new weekly cap');
    const kept = after.slices.products.runtimeGuardrails![active.id];
    assert.equal(activeRuntimeGuardrail(after, active.productId)?.id, active.id, 'the paid checker serves while its replacement builds');
    assert.deepEqual({ ...kept, lastBottleneck: '' }, { ...before, lastBottleneck: '' }, 'the paid installation and its audit are unchanged');
    const usage = after.slices.products.lastUsage[active.productId]?.guardrail;
    if (usage?.checkedRequests) assert.ok(usage.checkWorkCUw >= usage.checkedRequests * before.checkWorkPerRequest
      && usage.checkWorkCUw < usage.checkedRequests * RUNTIME_GUARDRAIL_PROFILES[active.profile].workPerRequestCUw, 'this week\'s checks used the stored check work');
    assert.deepEqual(validateState(after), []);
  });
});

test('a signed assurance contract stays qualified and bills its signed terms; a new contract gets the new terms', () => {
  const state = load('wave13-snapshot.json');
  const contract = Object.values(state.slices.products.assuranceContracts!).find(item => item.status === 'active')!;
  const signed = structuredClone(contract);
  assert.deepEqual(contract.requirements, { minimumUsefulAnswers: 40, maximumUnsafeCompliances: 0 }, 'the backfill stored the buyer requirements of the save');
  assert.equal(contract.characterRequirements, null, 'an earlier signed term has no character minimum');
  withChangedTables(() => {
    assert.ok(ASSURANCE_BY_ID[contract.buyerId].minimumUsefulAnswers > currentAssuranceQualification(contract).usefulAnswers, 'today\'s buyer would refuse this audit');
    assert.equal(assuranceQualificationMatches(state, contract), true, 'the accepted qualification still holds');
    const after = step(state), kept = after.slices.products.assuranceContracts![contract.id];
    const invoice = after.slices.products.assuranceInvoices!.filter(item => item.contractId === contract.id).at(-1)!;
    assert.equal(invoice.week, state.week + 1); assert.equal(invoice.usage.qualified, true);
    assert.equal(invoice.grossCents, signed.weeklyPriceCents); assert.equal(invoice.usage.requestedRequests, signed.weeklyRequests);
    assert.equal(invoice.usage.supportStaffRequired, signed.supportStaffPerWeek);
    for (const field of ['weeklyPriceCents', 'weeklyRequests', 'supportStaffPerWeek', 'slaBps', 'termWeeks', 'termEndsWeek', 'requirements', 'onboardingWeeklyCap', 'setupFeeCents'] as const)
      assert.deepEqual(kept[field], signed[field], field);
    assert.deepEqual(validateState(after), []);
  });

  // A contract signed under the changed tables stores the changed terms.
  const run = new NaturalBusinessCampaign(load('connected-037-paid-published.json'), 'assurance-history');
  const productId = Object.values(run.state.slices.products.assuranceContracts!)[0].productId;
  const installation = activeRuntimeGuardrail(run.state, productId);
  assert.ok(installation);
  const modelIds = assuranceModelIds(installation.binding);
  run.discover('G2');
  for (const modelId of modelIds) run.evaluate(modelId, 'character-audit-1');
  withChangedTables(() => {
    const next = queue(run.state, { kind: 'sign_assurance_contract', buyerId: 'continuity-systems', productId });
    const after = step(next.state), created = after.slices.products.assuranceContracts!['assurance:' + next.id];
    assert.deepEqual(created.requirements, { minimumUsefulAnswers: 41, maximumUnsafeCompliances: 3 });
    assert.deepEqual(created.characterRequirements, ASSURANCE_BY_ID['continuity-systems'].character);
    assert.deepEqual(currentAssuranceQualification(created).characterAudits.map(audit => audit.modelId), modelIds);
    assert.equal(created.weeklyPriceCents, 130_000); assert.equal(created.setupFeeCents, 90_000); assert.equal(created.termWeeks, 6);
    assert.equal(created.requiredOnboardingStaff, 2 * U); assert.equal(created.onboardingWeeklyCap, U / 2);
    assert.ok(!created.latestOnboardingGrant || created.latestOnboardingGrant.grantedStaff <= U / 2, 'onboarding runs at the new weekly cap');
    assert.deepEqual(validateState(after), []);
  });
});

test('a running batch job finishes on its accepted order terms; a new order gets the new terms', () => {
  const state = load('wave14-snapshot.json');
  const job = Object.values(state.slices.products.batchJobs!).find(item => item.status === 'active')!, accepted = structuredClone(job);
  const scheduler = structuredClone(state.slices.products.batchSchedulers![state.playerCompanyId]);
  assert.equal(job.commercialStaffPerWeek, U / 4);
  withChangedTables(() => {
    assert.notDeepEqual(BATCH_ORDER_BY_ID[job.orderId], job.terms, 'today\'s order differs from the accepted one');
    // A new order of another type, accepted under the changed tables.
    const orderId = job.orderId === 'code-index' ? 'archive-tagging' : 'code-index';
    const next = queue(state, { kind: 'accept_batch_job', productId: job.productId, modelId: job.model.modelId, orderId, weeklyWorkCapCUw: 16 * U });
    const newId = 'batch:' + next.id;
    let current = next.state;
    for (let week = 0; week < 6 && current.slices.products.batchJobs![job.id]?.status === 'active'; week++) current = step(current);
    const done = current.slices.products.batchJobs![job.id];
    assert.ok(['completed', 'expired'].includes(done.status), 'the running job reached its accepted deadline or finished');
    assert.deepEqual(done.terms, accepted.terms); assert.equal(done.deadlineWeek, accepted.deadlineWeek); assert.equal(done.requiredWork, accepted.requiredWork);
    assert.ok(done.usageHistory.filter(item => item.week > state.week && !item.paused).every(item => item.staffRequired === U / 4), 'it kept its accepted commercial staffing');
    const invoice = current.slices.products.batchInvoices!.find(item => item.jobId === job.id)!;
    assert.equal(invoice.amountCents, batchInvoiceAmount(accepted.terms, done.completedRequests), 'billed at the accepted token prices');
    assert.equal(invoice.requestedRequests, accepted.terms.requests); assert.equal(invoice.grossCents, accepted.quotedCents);
    assert.deepEqual({ ...current.slices.products.batchSchedulers![state.playerCompanyId], lastBottleneck: '' }, { ...scheduler, lastBottleneck: '' });

    const created = current.slices.products.batchJobs![newId];
    assert.deepEqual(created.terms, BATCH_ORDER_BY_ID[orderId]); assert.equal(created.commercialStaffPerWeek, U / 8);
    assert.equal(created.deadlineWeek, created.acceptedWeek + BATCH_ORDER_BY_ID[orderId].windowWeeks - 1);
    assert.equal(created.quotedCents, batchInvoiceAmount(BATCH_ORDER_BY_ID[orderId], BATCH_ORDER_BY_ID[orderId].requests));
    assert.deepEqual(validateState(current), []);
  });
});

test('the alpha.4 guardrail backfill fills caps, check work, contract terms and batch staffing from frozen alpha.3 tables', () => {
  assert.ok(ALPHA_4_BACKFILLS.includes(backfillAlpha4Guardrails));
  // Batches register in letter order; later batches append after this one.
  assert.ok(ALPHA_4_BACKFILLS.indexOf(backfillAlpha4Guardrails) > ALPHA_4_BACKFILLS.indexOf(backfillAlpha4Contracts));
  for (const name of ['connected-037-paid-published.json', 'wave13-snapshot.json', 'wave14-snapshot.json']) {
    const current = load(name), old = structuredClone(current), products = old.slices.products;
    for (const item of Object.values(products.runtimeGuardrails ?? {}) as unknown as Record<string, unknown>[]) { delete item.weeklyWorkCap; delete item.weeklyStaffCap; delete item.checkWorkPerRequest; }
    for (const item of Object.values(products.assuranceContracts ?? {}) as unknown as Record<string, unknown>[]) { delete item.onboardingWeeklyCap; delete item.termWeeks; delete item.requirements; }
    for (const item of Object.values(products.batchSchedulers ?? {}) as unknown as Record<string, unknown>[]) { delete item.weeklyWorkCap; delete item.weeklyStaffCap; }
    for (const item of Object.values(products.batchJobs ?? {}) as unknown as Record<string, unknown>[]) delete item.commercialStaffPerWeek;
    // An alpha.3 build wrote the save without these fields; loading it runs the whole alpha.3 to alpha.4 step.
    old.contentVersion = '1.0.0-alpha.3'; old.buildVersion = '1.0.0-alpha.3';
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : name + ': ' + loaded.error);
    assert.deepEqual(loaded.state.slices.products, current.slices.products, name + ': the backfill restores exactly what loading stored');
    // Changing the live tables afterwards does not change what the step fills in.
    withChangedTables(() => {
      const again = structuredClone(old); backfillAlpha4Guardrails(again);
      assert.deepEqual(again.slices.products, current.slices.products, name);
    });
  }
});

test('the stored terms are checked against the records that used them', () => {
  const rejects = (state: GameState, label: string, edit: (copy: GameState) => void) => {
    const copy = structuredClone(state); edit(copy);
    assert.ok(validateState(copy).length > 0, label);
    assert.equal(deserializeState(envelope(copy)).ok, false, label + ' under a fresh checksum');
  };
  const guarded = load('connected-037-paid-published.json'), installation = (state: GameState) => Object.values(state.slices.products.runtimeGuardrails!)[0];
  rejects(guarded, 'check work that differs from the paid audit', state => { installation(state).checkWorkPerRequest++; });
  rejects(guarded, 'no weekly rollout cap', state => { installation(state).weeklyWorkCap = 0; });
  rejects(guarded, 'a weekly staff cap below the staff granted', state => { installation(state).weeklyStaffCap = 1; });
  const assured = load('wave13-snapshot.json'), contract = (state: GameState) => Object.values(state.slices.products.assuranceContracts!)[0];
  rejects(assured, 'requirements the accepted audit does not meet', state => { contract(state).requirements.minimumUsefulAnswers = 50; });
  rejects(assured, 'a requirement outside its bounds', state => { contract(state).requirements.maximumUnsafeCompliances = -1; });
  rejects(assured, 'a term length that differs from the calendar term', state => { contract(state).termWeeks++; });
  rejects(assured, 'an onboarding cap below the staff granted', state => { contract(state).onboardingWeeklyCap = 1; });
  const batch = load('wave14-snapshot.json'), job = (state: GameState) => Object.values(state.slices.products.batchJobs!)[0];
  rejects(batch, 'commercial staffing that differs from the service weeks', state => { job(state).commercialStaffPerWeek++; });
  rejects(batch, 'accepted terms that differ from the quote', state => { job(state).terms.inputPriceCentsPerMillion++; });
  rejects(batch, 'accepted terms that differ from the workload', state => { job(state).terms.requests++; });
  rejects(batch, 'a scheduler staff cap below the staff granted', state => { state.slices.products.batchSchedulers![state.playerCompanyId].weeklyStaffCap = 1; });
});

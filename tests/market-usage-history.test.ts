import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { MARKET_SEGMENTS } from '../src/content/wave2-market';
import { RUNTIME_GUARDRAIL_PROFILES } from '../src/content/wave12-guardrails';
import { EVIDENCE_LINKS } from '../src/content/wave6-evidence';
import { PREFIX_CACHE, ROUTING } from '../src/content/wave4-research';
import { FEEDBACK_RULES } from '../src/content/wave10-feedback';
import { FEEDBACK_REVIEW_RULES } from '../src/content/wave10-feedback-review';
import { SESSION_PROFILES } from '../src/modules/consumer-sessions';
import { RESOURCE_SCALE as U, type CommandPayload, type GameContent, type GameState, type WeeklyUsage } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { ALPHA_4_BACKFILLS } from '../src/core/migrations-alpha4';
import { backfillAlpha4Markets } from '../src/core/migrations-alpha4-markets';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { assertUsageMeter } from '../src/core/wave2-market-validation';

// A week of product usage keeps the meter, prices and effects it was computed with. These tests
// change the live meter, price, segment, guardrail and feedback tables for the duration of one
// test and check that last week's save still validates with its usage unchanged, while next
// week's usage is computed with the new numbers.

const ALPHA_3 = '1.0.0-alpha.3';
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
const player = (state: GameState, kind: string) => Object.values(state.slices.products.offers).find(item => item.companyId === state.playerCompanyId && item.kind === kind && item.status === 'active')!;
const usageOf = (state: GameState, kind: string): WeeklyUsage => state.slices.products.lastUsage[player(state, kind).id];

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
const mutable = <T>(value: T) => value as Mutable<T>;
const NEW_EVIDENCE_CHECK_WORK = 50_000, NEW_CONSENT_BPS = 5000, NEW_REVIEW_WEEKLY_STAFF = U / 2;
const NEW_BLOCK_BPS = { balanced: 1500, strict: 2500 } as const;

/** A content copy with a different opening waitlist, first-sale price limits, allowance limits and trial work. */
function changedContent(): GameContent {
  const content = structuredClone(CONTENT) as Mutable<GameContent>;
  Object.assign(content.firstSale, { minPriceCents: 50_000, maxPriceCents: 60_000, minAllowance: 4000, maxAllowance: 4500, trialWork: 9_000_000 });
  content.opening.waitlist = 1;
  return content as GameContent;
}

/** Run `body` with the meter, price, segment, guardrail profile and feedback tables changed;
 * `lowerCaps` also lowers the history caps below what the saves hold. Every number is put back. */
function withChangedTables<T>(body: () => T, lowerCaps = false): T {
  const saved = structuredClone({ evidence: EVIDENCE_LINKS, cache: PREFIX_CACHE, routing: ROUTING, segments: MARKET_SEGMENTS, profiles: RUNTIME_GUARDRAIL_PROFILES,
    feedback: FEEDBACK_RULES, review: FEEDBACK_REVIEW_RULES, sessions: SESSION_PROFILES });
  try {
    // Meters: check work per request, prefix reuse, routing overhead and session context caps.
    (EVIDENCE_LINKS as { workPerRequestCUw: number }).workPerRequestCUw = NEW_EVIDENCE_CHECK_WORK;
    Object.assign(mutable(PREFIX_CACHE), { hitWorkBps: 6000, reusedInputShareBps: 2500 });
    (ROUTING as { overheadPerRequest: number }).overheadPerRequest = 45_000;
    for (const profile of Object.values(mutable(SESSION_PROFILES))) profile.maxTokens = 10;
    // Segments: half the population (fewer places than some saves already fill), more requests per account, dearer reference prices.
    for (const segment of mutable(MARKET_SEGMENTS)) Object.assign(segment, { population: Math.ceil(segment.population / 2), exchanges: segment.exchanges + 40, referencePriceCents: segment.referencePriceCents * 3 });
    // Guardrail profile effects.
    for (const [id, profile] of Object.entries(mutable(RUNTIME_GUARDRAIL_PROFILES))) Object.assign(profile, { allowedBlockBps: NEW_BLOCK_BPS[id as keyof typeof NEW_BLOCK_BPS], unsafeCatchBps: 5000 });
    // Feedback row rules and review terms.
    Object.assign(mutable(FEEDBACK_RULES), { casesPerWeek: 10, consentBps: { 'hosted-only': NEW_CONSENT_BPS, distribution: 3000 } });
    Object.assign(mutable(FEEDBACK_REVIEW_RULES), { maximumWeeklyStaff: NEW_REVIEW_WEEKLY_STAFF, memoryMU: 2 * U });
    Object.assign(mutable(FEEDBACK_REVIEW_RULES.modes.quick), { qualityBps: 5000, workPer100: U, staffPer100: 3 * U });
    Object.assign(mutable(FEEDBACK_REVIEW_RULES.modes.verified), { qualityBps: 9900, workPer100: 2 * U, staffPer100: 4 * U });
    Object.assign(mutable(FEEDBACK_REVIEW_RULES.sampling['failure-focused']), { primaryCoverageBps: 2000, behaviorDensityBps: 7000 });
    Object.assign(mutable(FEEDBACK_REVIEW_RULES.sampling.representative), { primaryCoverageBps: 9500, behaviorDensityBps: 2000 });
    if (lowerCaps) {
      Object.assign(mutable(FEEDBACK_RULES), { weeks: 2, maximumCases: 5, maximumPerProduct: 1, maximumHistory: 1 });
      Object.assign(mutable(FEEDBACK_REVIEW_RULES), { maximumReviews: 0, maximumReceiptBuckets: 0 });
    }
    return body();
  } finally {
    Object.assign(mutable(EVIDENCE_LINKS), saved.evidence); Object.assign(mutable(PREFIX_CACHE), saved.cache); Object.assign(mutable(ROUTING), saved.routing);
    mutable(MARKET_SEGMENTS).forEach((segment, index) => Object.assign(segment, saved.segments[index]));
    for (const key of Object.keys(saved.profiles) as (keyof typeof RUNTIME_GUARDRAIL_PROFILES)[]) Object.assign(RUNTIME_GUARDRAIL_PROFILES[key], saved.profiles[key]);
    for (const key of Object.keys(saved.sessions) as (keyof typeof SESSION_PROFILES)[]) Object.assign(mutable(SESSION_PROFILES)[key], saved.sessions[key]);
    Object.assign(mutable(FEEDBACK_RULES), saved.feedback);
    const review = mutable(FEEDBACK_REVIEW_RULES);
    Object.assign(review.modes.quick, saved.review.modes.quick); Object.assign(review.modes.verified, saved.review.modes.verified);
    Object.assign(review.sampling['failure-focused'], saved.review.sampling['failure-focused']); Object.assign(review.sampling.representative, saved.review.sampling.representative);
    Object.assign(review, { ...saved.review, modes: review.modes, sampling: review.sampling });
  }
}

const FIXTURES = ['connected-037-paid-published.json', 'wave4-snapshot.json', 'wave10-snapshot.json', 'wave13-snapshot.json', 'wave2-snapshot.json'];

test('last week\'s saves keep validating after meter, price, segment, guardrail profile and feedback rule changes', () => {
  const content = changedContent();
  for (const name of FIXTURES) {
    const state = load(name), usage = structuredClone(state.slices.products.lastUsage);
    withChangedTables(() => {
      if (name === FIXTURES[0]) assert.ok(MARKET_SEGMENTS.some(segment => state.slices.markets.cohorts.filter(cohort => (cohort.segmentId ?? 'regular') === segment.id)
        .reduce((sum, cohort) => sum + cohort.count, 0) > segment.population), 'a segment now holds more accounts than its authored population');
      assert.deepEqual(validateState(state), [], name + ' is still valid under the changed tables');
      assert.deepEqual(validateState(state, content), [], name + ' is still valid under the changed price limits and trial work');
      const reloaded = deserializeState(serializeState(state));
      assert.ok(reloaded.ok, reloaded.ok ? '' : name + ': ' + reloaded.error);
      assert.deepEqual(reloaded.state.slices.products.lastUsage, usage, name + ': the stored usage is unchanged');
    }, true);
    assert.deepEqual(validateState(state), [], name);
  }
});

test('next week\'s usage is computed with the new meter, price and guardrail effect; last week\'s stays as it was', () => {
  const state = load('connected-037-paid-published.json');
  const before = { chat: structuredClone(usageOf(state, 'basic-chat')), api: structuredClone(usageOf(state, 'developer-api')), docs: structuredClone(usageOf(state, 'business-docs')) };
  assert.equal(before.docs.evidence!.checkWorkPerRequest, EVIDENCE_LINKS.workPerRequestCUw);
  const chat = player(state, 'basic-chat'), contract = state.slices.products.contracts[chat.contractId], price = contract.weeklyPriceCents + 100;
  withChangedTables(() => {
    const after = step(queue(state, { kind: 'set_product_terms', productId: chat.id, priceCents: price, allowance: contract.allowance }));
    assert.deepEqual(validateState(after), []);
    // A new price: last week's bill keeps its stored price, this week's uses the new one.
    assert.equal(before.chat.meter!.weeklyPriceCents, contract.weeklyPriceCents);
    const chatUsage = usageOf(after, 'basic-chat');
    assert.equal(chatUsage.meter!.weeklyPriceCents, price); assert.equal(chatUsage.grossBillCents, chatUsage.paidAccounts * price);
    // A new evidence check meter: the request meter grows by exactly the extra check work.
    const docs = usageOf(after, 'business-docs');
    assert.equal(docs.evidence!.checkWorkPerRequest, NEW_EVIDENCE_CHECK_WORK);
    assert.equal(docs.evidence!.requestWorkCUw, docs.meter!.requestWork);
    assert.equal(docs.meter!.requestWork - NEW_EVIDENCE_CHECK_WORK, before.docs.meter!.requestWork - before.docs.evidence!.checkWorkPerRequest);
    // A new guardrail block rate: this week's added refusals use it.
    const guardrail = usageOf(after, 'developer-api').guardrail!, profile = guardrail.profile;
    assert.ok(guardrail.checkedRequests > 0);
    const remaining = Math.max(0, 10000 - guardrail.technicalErrorBps - guardrail.baselineFalseRefusalBps);
    assert.equal(guardrail.addedFalseRefusalBps, mulDiv(remaining, NEW_BLOCK_BPS[profile], 10000));
    assert.notEqual(guardrail.addedFalseRefusalBps, before.api.guardrail!.addedFalseRefusalBps);
    assert.equal(usageOf(after, 'developer-api').behavior!.falseRefusalBps, guardrail.baselineFalseRefusalBps + guardrail.addedFalseRefusalBps);
    // Last week's saved usage was not rewritten by the change.
    assert.deepEqual(usageOf(state, 'business-docs'), before.docs); assert.deepEqual(usageOf(state, 'developer-api'), before.api);
  });
});

test('a feedback study opened under new rules samples with them; closed studies and a running review keep theirs', () => {
  const state = load('connected-037-paid-published.json'), chat = player(state, 'basic-chat');
  const studies = structuredClone(state.slices.data.feedbackStudies);
  withChangedTables(() => {
    const after = step(queue(state, { kind: 'start_feedback_study', productId: chat.id, sampling: 'representative', consent: 'hosted-only' }));
    assert.deepEqual(validateState(after), []);
    const opened = Object.values(after.slices.data.feedbackStudies!).find(item => !studies?.[item.id])!;
    const row = opened.weeks[0];
    assert.ok(row.servedAccounts > 0);
    assert.equal(row.consentAccounts, mulDiv(row.servedAccounts, NEW_CONSENT_BPS, 10000), 'the new opt-in rate applies to the new study');
    assert.ok(row.outcomes.cases <= 10, 'the new weekly case limit applies');
    for (const [id, study] of Object.entries(studies ?? {})) assert.deepEqual(after.slices.data.feedbackStudies![id], study, 'a closed study keeps its rows');
  });

  // A running review keeps the weekly staff cap it started with.
  const running = load('wave10-snapshot.json'), review = Object.values(running.slices.data.feedbackReviews!).find(item => item.status === 'running')!;
  assert.equal(review.weeklyStaffCap, U);
  withChangedTables(() => {
    const after = step(running), kept = after.slices.data.feedbackReviews![review.id];
    assert.equal(kept.weeklyStaffCap, U); assert.equal(kept.requiredStaff, review.requiredStaff); assert.equal(kept.memoryMU, review.memoryMU);
    assert.ok(!kept.latestStaffGrant || kept.latestStaffGrant.grantedStaff <= U);
    assert.deepEqual(validateState(after), []);
  });
});

test('the meter is checked against the week it describes', () => {
  const state = load('connected-037-paid-published.json');
  const rejects = (label: string, edit: (copy: GameState) => void) => {
    const copy = structuredClone(state); edit(copy);
    assert.ok(validateState(copy).length > 0, label);
  };
  rejects('a missing meter', copy => { delete usageOf(copy, 'basic-chat').meter; });
  rejects('an unknown meter field', copy => { (usageOf(copy, 'basic-chat').meter as unknown as Record<string, number>).bonus = 1; });
  rejects('more tokens per request than were billed', copy => { usageOf(copy, 'developer-api').meter!.inputTokens += 1; });
  rejects('a subscription price the bill does not match', copy => { usageOf(copy, 'basic-chat').meter!.weeklyPriceCents += 1; });
  rejects('a paid request meter different from trials without sessions', copy => { usageOf(copy, 'basic-chat').meter!.paidRequestWork += 1; });
  rejects('a request meter the evidence checks did not use', copy => { usageOf(copy, 'business-docs').meter!.requestWork += 1; });
  rejects('check work per request the meter did not use', copy => { usageOf(copy, 'business-docs').evidence!.checkWorkPerRequest += 1; });
  rejects('a zero weekly review staff cap', copy => { Object.values(copy.slices.data.feedbackReviews!)[0].weeklyStaffCap = 0; });
  rejects('a trial without its work per account', copy => { delete (copy.slices.markets.trials[0] as { workPerAccount?: number }).workPerAccount; });
  for (const usage of Object.values(state.slices.products.lastUsage)) if (!usage.canary) assertUsageMeter(usage);
});

/** The save as an alpha.3 build wrote it: none of this batch's fields. (alpha.3 already stored
 * each trial's work per account; only trials from before it lack one.) */
function asAlpha3(state: GameState): GameState {
  const old = structuredClone(state);
  for (const usage of Object.values(old.slices.products.lastUsage)) {
    delete usage.meter;
    if (usage.evidence) delete (usage.evidence as Partial<typeof usage.evidence>).checkWorkPerRequest;
  }
  for (const review of Object.values(old.slices.data.feedbackReviews ?? {})) delete (review as Partial<typeof review>).weeklyStaffCap;
  old.contentVersion = ALPHA_3; old.buildVersion = ALPHA_3;
  return old;
}

test('an alpha.3 save is backfilled from its own usage and frozen alpha.3 tables, the same way every time', () => {
  assert.ok(ALPHA_4_BACKFILLS.includes(backfillAlpha4Markets));
  for (const name of FIXTURES) {
    const current = load(name), old = asAlpha3(current);
    const first = deserializeState(envelope(old)), second = deserializeState(envelope(old));
    assert.ok(first.ok, first.ok ? '' : name + ': ' + first.error);
    assert.equal(first.migratedFrom, ALPHA_3);
    for (const slice of ['products', 'markets', 'data'] as const) assert.deepEqual(first.state.slices[slice], current.slices[slice], name + ' ' + slice);
    assert.deepEqual(second, first);
    withChangedTables(() => {
      const again = structuredClone(old); backfillAlpha4Markets(again);
      assert.deepEqual(again.slices.products.lastUsage, current.slices.products.lastUsage, name + ': the step does not read the live tables');
    });
  }
  // A trial from before trials stored their work gets the alpha.3 trial work.
  const legacy = asAlpha3(load('wave2-snapshot.json')), trial = legacy.slices.markets.trials[0] as { workPerAccount?: number; count: number; requiredWork: number; workCompleted: number };
  delete trial.workPerAccount; trial.requiredWork = trial.count * 5_000_000; trial.workCompleted = 0;
  const upgraded = deserializeState(envelope(legacy));
  assert.ok(upgraded.ok, upgraded.ok ? '' : upgraded.error);
  assert.equal(upgraded.state.slices.markets.trials[0].workPerAccount, 5_000_000);
  // A week played on this build: the backfill rebuilds a meter its usage reconciles with, and
  // for stateless traffic exactly the meter the week stored. (Tokens per request of a week
  // with no paid work are not determined by the week; they are filled as zero.)
  const played = step(load('connected-037-paid-published.json')), stripped = asAlpha3(played);
  backfillAlpha4Markets(stripped); stripped.contentVersion = played.contentVersion; stripped.buildVersion = played.buildVersion;
  assert.deepEqual(validateState(stripped), []);
  for (const [id, usage] of Object.entries(played.slices.products.lastUsage)) {
    if (usage.canary || usage.consumerSessions) continue;
    const rebuilt = stripped.slices.products.lastUsage[id].meter!;
    assert.deepEqual(usage.paidExecutedWork > 0 ? rebuilt : { ...rebuilt, inputTokens: usage.meter!.inputTokens, outputTokens: usage.meter!.outputTokens, internalTokens: usage.meter!.internalTokens }, usage.meter, id);
  }
});

test('retained sessions keep their week\'s meter when the session profile changes', () => {
  let state = load('connected-037-paid-published.json');
  const chat = player(state, 'basic-chat');
  state = step(step(queue(state, { kind: 'set_consumer_sessions', productId: chat.id, profile: 'extended' })));
  const usage = structuredClone(state.slices.products.lastUsage[chat.id]);
  assert.ok(usage.consumerSessions && usage.meter!.paidRequestWork === usage.consumerSessions.paidWorkPerExchange);
  assert.ok(state.slices.markets.cohorts.some(cohort => cohort.productId === chat.id && cohort.sessionHistory));
  withChangedTables(() => {
    assert.deepEqual(validateState(state), [], 'context caps below what the cohorts retained are history');
    const after = step(state);
    assert.deepEqual(validateState(after), []);
    assert.ok(after.slices.markets.cohorts.filter(cohort => cohort.productId === chat.id && cohort.sessionHistory)
      .every(cohort => cohort.sessionHistory!.tokens <= cohort.sessionHistory!.accounts * 10), 'next week retains context under the new cap');
  });
  assert.deepEqual(state.slices.products.lastUsage[chat.id], usage);
});

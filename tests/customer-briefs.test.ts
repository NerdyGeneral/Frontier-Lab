import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { CUSTOMER_BRIEFS } from '../src/content/customer-briefs';
import type { BriefId, OptionalBriefId } from '../src/contracts/customer-briefs';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, previewCommand, submitCommand, validateState, withdrawQueuedCommand } from '../src/core/engine';
import { nextDecisionStop, DEFAULT_DECISION_CLOCK_POLICY } from '../src/core/decision-clock';
import { selectStudioResults } from '../src/core/studio-results';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { briefPaymentId, getCustomerBriefSpotlight } from '../src/modules/customer-briefs';
import { getMarketView } from '../src/modules/markets';
import { getOfferGrowthLimit } from '../src/modules/offer-insights';
import { productDemand } from '../src/modules/products';
import { getCanaryCandidateFixture } from './fixtures/wave27-canary';
import { compareOfferChange, servingComparisonChange } from '../src/modules/offer-comparison';
import { withPassiveWorkforce } from '../src/modules/workforce';

const accept = (briefId: OptionalBriefId): CommandPayload => ({ kind: 'accept_customer_brief', briefId });
const get = (s: GameState, id: BriefId) => s.slices.campaign.customerBriefs?.[id];
function queue(s: GameState, payload: CommandPayload, id?: string) {
  const result = submitCommand(s, payload, CONTENT, id); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function step(s: GameState) {
  const result = advanceWeek(s); assert.ok(result.accepted, result.reason?.message);
  for (const cmd of s.queuedCommands.filter(c => c.companyId === s.playerCompanyId)) {
    const receipt = result.state.commandReceipts[cmd.id]; assert.equal(receipt?.status, 'accepted', receipt?.reason?.message);
  }
  return result.state;
}
function reload(s: GameState) {
  const loaded = deserializeState(serializeState(s)); assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); return loaded.state;
}
function until(s: GameState, done: (s: GameState) => boolean, limit: number) {
  for (let i = 0; i < limit && !done(s); i++) s = step(s);
  assert.ok(done(s), 'Expected goal in Week ' + s.week + ' · ' + JSON.stringify(getCustomerBriefSpotlight(s))); return s;
}
function checkFee(s: GameState, id: BriefId) {
  const entries = s.slices.company.ledger.filter(f => f.id === briefPaymentId(s.playerCompanyId, id));
  assert.equal(entries.length, 1); assert.equal(entries[0].amountCents, CUSTOMER_BRIEFS[id].feeCents);
  assert.equal(entries[0].kind, 'receipt'); assert.equal(entries[0].category, 'revenue');
}
let paidGame: GameState;
function firstSale() {
  if (paidGame) return structuredClone(paidGame);
  let s = createInitialState(CONTENT);
  assert.equal(previewCommand(s, accept('research-sprint')).accepted, false);
  s = queue(s, {kind: 'prepare_data', packetId: 'starter-public'});
  s = step(queue(s, {kind: 'allocate_compute', serving: 0, research: 0, development: 4 * U}));
  s = until(s, g => g.slices.data.packets['starter-public'].prepared, 3);
  s = queue(s, {kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: 'starter-public'}, 'opening-train');
  s = until(s, g => g.slices.models.trainingRuns['training-opening-train']?.status === 'complete', 5);
  const modelId = s.slices.models.trainingRuns['training-opening-train'].outputModelId;
  s = step(queue(s, {kind: 'evaluate_model', modelId}));
  s = queue(s, {kind: 'deploy_product', modelId, priceCents: 1200, allowance: 100});
  s = step(queue(s, {kind: 'allocate_compute', serving: 4 * U, development: 0, research: 0}));
  s = until(s, g => g.slices.company.companies[g.playerCompanyId].earnedRevenueCents > 0, 6);
  assert.equal(s.slices.campaign.customerBriefs, undefined);
  paidGame = s; return structuredClone(s);
}

test('first-sale launch brief requires real incremental serving and paying ordinary users, settles once, and survives reload', () => {
  let s = queue(firstSale(), accept('launch-window'));
  assert.equal(previewCommand(s, accept('research-sprint')).accepted, false);
  s = step(s);
  assert.equal(get(s, 'launch-window')!.qualifyingWeeks, 1);
  assert.match(get(s, 'launch-window')!.feedback, /Burst 1\/1 CUw/);
  const resumed = step(reload(s)); s = step(s);
  assert.deepEqual(resumed, s);
  assert.equal(get(s, 'launch-window')!.status, 'completed');
  checkFee(step(s), 'launch-window');
  assert.equal(previewCommand(s, accept('launch-window')).accepted, false);
  const corrupt = structuredClone(s); delete corrupt.slices.company.postedFacts[briefPaymentId(s.playerCompanyId, 'launch-window')];
  assert.ok(validateState(corrupt).length > 0);
});

test('an underprovisioned burst expires on its inclusive deadline and can be accepted again', () => {
  let s = queue(firstSale(), accept('launch-window'));
  s = step(queue(s, {kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0}));
  const deadline = get(s, 'launch-window')!.deadlineWeek;
  s = until(s, g => g.week === deadline, 4);
  assert.equal(get(s, 'launch-window')!.status, 'expired');
  assert.ok(!s.slices.company.postedFacts[briefPaymentId(s.playerCompanyId, 'launch-window')]);
  s = step(queue(s, {kind: 'allocate_compute', serving: 4 * U, development: 0, research: 0}));
  s = until(s, g => previewCommand(g, accept('launch-window')).accepted, 4);
  assert.equal(get(step(queue(s, accept('launch-window'))), 'launch-window')!.status, 'active');
});

test('fellowship excludes prior projects and rewards a discovery started during its window', () => {
  let s = queue(firstSale(), {kind: 'start_research', researchId: 'R1'});
  s = step(queue(s, {kind: 'allocate_compute', research: 2 * U, serving: 2 * U, development: 0}));
  s = step(queue(s, accept('research-sprint')));
  assert.equal(get(s, 'research-sprint')!.qualifyingWeeks, 0);
  s = until(s, g => g.slices.research.completedByCompany[g.playerCompanyId].includes('R1'), 2);
  s = until(queue(s, {kind: 'start_research', researchId: 'R3'}), g => get(g, 'research-sprint')?.status === 'completed', 4);
  checkFee(s, 'research-sprint');
});

test('the acceptance test requires a new trained and evaluated model, even with an existing release', () => {
  let s = step(queue(firstSale(), {kind: 'buy_data', catalogId: 'specialist-conversation-1'}));
  const packet = Object.values(s.slices.data.packets).find(p => p.catalogId === 'specialist-conversation-1')!;
  s = until(queue(s, {kind: 'prepare_data', packetId: packet.id}), g => g.slices.data.packets[packet.id].prepared, 3);
  s = step(queue(s, accept('model-acceptance')));
  assert.equal(get(s, 'model-acceptance')!.status, 'active');
  s = queue(s, {kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0});
  s = queue(s, {kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: packet.id}, 'commission-model');
  s = until(s, g => g.slices.models.trainingRuns['training-commission-model']?.status === 'complete', 5);
  assert.equal(get(s, 'model-acceptance')!.status, 'active');
  s = step(queue(s, {kind: 'evaluate_model', modelId: s.slices.models.trainingRuns['training-commission-model'].outputModelId}));
  assert.equal(get(s, 'model-acceptance')!.status, 'completed'); checkFee(s, 'model-acceptance');
});

test('a private hosting client pays for a smaller compute bill only while its contracted workload is delivered', () => {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const file = readFileSync(join(directory, 'wave5-snapshot.json'), 'utf8');
  const loaded = deserializeState(file); assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  let s = withPassiveWorkforce(loaded.state);
  assert.equal(previewCommand(s, accept('lean-service')).accepted, false, 'A weight license is ineligible.');
  s = step(queue(s, {kind: 'set_cloud_capacity', cu: 118 * U}));
  s = step(queue(s, {kind: 'allocate_compute', serving: 92 * U, development: 8 * U, research: 0}));
  const model = Object.values(s.slices.models.versions).find(m => m.companyId === s.playerCompanyId && m.status === 'released' && m.capabilityBps.documents >= 5500 && m.reliabilityBps >= 9000)!;
  s = queue(s, {kind: 'sign_business_contract', customerId: 'aster-services', modelId: model.id, contractKind: 'private-hosted', packetId: 'starter-public'});
  s = until(s, g => previewCommand(g, accept('lean-service')).accepted, 8);
  s = step(queue(s, accept('lean-service')));
  const brief = get(s, 'lean-service')!;
  assert.equal(brief.qualifyingWeeks, 0);
  assert.equal(brief.targetId, 'business:aster-services');
  assert.ok(brief.baselineCostCents >= 118 * CONTENT.opening.rentCentsPerCUWeek);
  let undersupplied = queue(s, {kind: 'allocate_compute', serving: 0, development: 8 * U, research: 0});
  undersupplied = step(queue(undersupplied, {kind: 'set_cloud_capacity', cu: 103 * U}));
  assert.equal(get(undersupplied, 'lean-service')!.qualifyingWeeks, 0);
  assert.match(get(undersupplied, 'lean-service')!.feedback, /Client service 0%/);
  s = until(queue(s, {kind: 'set_cloud_capacity', cu: 103 * U}), g => get(g, 'lean-service')?.status === 'completed', 4);
  checkFee(s, 'lean-service'); assert.deepEqual(reload(s), s);
});

test('the consultancy is paid for delivered pilot work and an undelivered pilot expires without a charge', () => {
  const opening = createInitialState(CONTENT, 'consultancy');
  assert.equal(getCustomerBriefSpotlight(opening)?.deadlineWeek, 12);
  const missed = until(opening, g => g.week === 12, 12);
  assert.equal(get(missed, 'consultancy-pilot')!.status, 'expired');
  const expiry = selectStudioResults(missed).find(result => result.kind === 'brief');
  assert.equal(expiry?.week, 12);
  assert.equal(expiry?.title, 'Deliver the chat pilot');
  assert.equal(expiry?.summary, 'Missed the week 12 deadline for Alder & Finch.');
  assert.equal(missed.slices.company.companies[missed.playerCompanyId].earnedRevenueCents, 0);
  assert.equal(previewCommand(missed, {kind: 'accept_customer_brief', briefId: 'consultancy-pilot'} as unknown as CommandPayload).accepted, false);
  const earlierSave = structuredClone(opening);
  get(earlierSave, 'consultancy-pilot')!.deadlineWeek = 8;
  assert.equal(getCustomerBriefSpotlight(reload(earlierSave))?.deadlineWeek, 8);

  let s = queue(opening, {kind: 'prepare_data', packetId: 'starter-public'});
  s = until(s, g => g.slices.data.packets['starter-public'].prepared, 2);
  s = queue(s, {kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: 'starter-public'}, 'pilot-train');
  s = until(s, g => g.slices.models.trainingRuns['training-pilot-train']?.status === 'complete', 3);
  const modelId = s.slices.models.trainingRuns['training-pilot-train'].outputModelId;
  s = step(queue(s, {kind: 'evaluate_model', modelId}));
  assert.equal(get(s, 'consultancy-pilot')!.status, 'active');
  const serving = { kind: 'allocate_compute', serving: 2 * U, development: 2 * U, research: 0 } as const;
  s = queue(s, serving, 'pilot-serving');
  s = queue(s, {kind: 'deploy_product', modelId, priceCents: 1200, allowance: 100}, 'pilot-launch');
  const withdrawn = withdrawQueuedCommand(s, 'pilot-serving');
  assert.ok(withdrawn.accepted, withdrawn.reason?.message);
  s = step(withdrawn.state);
  assert.equal(get(s, 'consultancy-pilot')!.status, 'active');
  s = step(reload(s));
  assert.equal(s.week, 8);
  assert.equal(s.slices.products.offers['product:pilot-launch'].status, 'deploying');
  assert.equal(s.slices.models.versions[modelId].status, 'evaluated');
  assert.match(s.slices.products.deployments['deployment:pilot-launch'].lastBottleneck, /serving compute/);
  assert.equal(s.slices.company.companies[s.playerCompanyId].earnedRevenueCents, 0);
  assert.equal(get(s, 'consultancy-pilot')!.status, 'active');
  s = step(queue(reload(s), serving));
  assert.equal(s.slices.products.offers['product:pilot-launch'].status, 'active');
  assert.equal(get(s, 'consultancy-pilot')!.status, 'completed');
  assert.equal(s.week, 9);
  assert.equal(s.slices.products.lastUsage['product:pilot-launch'].billedCents, 0);
  checkFee(s, 'consultancy-pilot');
  const delivery = selectStudioResults(s).find(result => result.kind === 'brief');
  assert.equal(delivery?.summary, 'Alder & Finch paid $8,000.');
  assert.deepEqual(delivery?.action?.target, { kind: 'intent', intent: { kind: 'panel', panel: 'customer-briefs' } });
  s = step(queue(queue(s, { kind: 'accept_pilot_follow_on', productId: 'product:pilot-launch' }), { ...serving, serving: 4 * U, development: 0 }));
  const started = s.slices.campaign.pilotFollowOn!;
  assert.equal(started.modelId, modelId);
  assert.deepEqual(started.deliveries, [{ week: s.week, served: 250, paidCents: 35_000 }]);
  s = step(queue(reload(s), { ...serving, serving: 0 }));
  assert.deepEqual(s.slices.campaign.pilotFollowOn!.deliveries.at(-1), { week: s.week, served: 0, paidCents: 0 });
  assert.equal(previewCommand(s, { kind: 'accept_pilot_follow_on', productId: 'product:pilot-launch' }).accepted, false);
});

test('signup caps protect paid service and Starter contracts retain their own limits and billing', () => {
  let s = firstSale();
  const id = Object.values(s.slices.products.offers).find(offer => offer.companyId === s.playerCompanyId)!.id;
  const access = { kind: 'set_offer_access', productId: id, trialLimit: 3, starter: { weeklyPriceCents: 400, allowance: 30 } } as const;
  s = step(queue(s, access));
  assert.ok(s.slices.markets.trials.filter(t => t.productId === id && t.createdWeek === s.week).reduce((sum, t) => sum + t.count, 0) <= 3);
  assert.equal(s.slices.products.lastUsage[id].fulfillmentBps, 10_000);
  s = until(s, state => state.slices.markets.cohorts.some(c => c.productId === id && c.starter), 16);
  s = step(queue(s, { ...access, trialLimit: 0, starter: null }));
  const usage = s.slices.products.lastUsage[id];
  const starter = usage.starterBill!;
  assert.ok(starter.accounts > 0);
  assert.equal(starter.grossCents, starter.accounts * 400);
  assert.equal(starter.rateLimitedRequests, starter.accounts * 20);
  assert.equal(usage.grossBillCents, (usage.paidAccounts - starter.accounts) * 1200 + starter.grossCents);
  assert.equal(usage.fulfillmentBps, 10_000);
  assert.equal(s.slices.markets.trials.filter(t => t.productId === id && t.createdWeek === s.week).length, 0);
  assert.equal(s.slices.products.offers[id].status, 'active');
  assert.deepEqual(reload(s), s);
  s = step(queue(queue(s, { kind: 'set_product_terms', productId: id, priceCents: 600, allowance: 100 }),
    { kind: 'set_offer_access', productId: id, trialLimit: 0, starter: null, invite: 'pro' }));
  assert.equal(s.slices.markets.cohorts.filter(c => c.productId === id && c.starter).length, 0);
  assert.ok(s.slices.products.lastUsage[id].starterBill, 'The week of an invitation still bills the original plan.');
  assert.equal(step(s).slices.products.lastUsage[id].starterBill, undefined);
});

test('offer what-if uses the same atomic cloud and allocation plan without mutating the save', async () => {
  const initial = firstSale();
  const id = Object.values(initial.slices.products.offers).find(offer => offer.companyId === initial.playerCompanyId)!.id;
  const serialized = serializeState(initial);
  const change = servingComparisonChange(initial, true)!;
  const forecast = await compareOfferChange(initial, id, change, new AbortController().signal);
  assert.equal(forecast.alternative.serving, forecast.current.serving + U);
  assert.ok(forecast.alternative.totalTrials >= forecast.current.totalTrials);
  assert.equal(serializeState(initial), serialized);
  const applied = step(step(queue(initial, change)));
  assert.equal(applied.slices.compute.fleets[initial.playerCompanyId].allocation.serving, forecast.alternative.serving);
});

test('a capped offer shares places across customer groups and closing it releases commercial staff', () => {
  let s = firstSale();
  const productId = Object.values(s.slices.products.offers).find(p => p.companyId === s.playerCompanyId)!.id;
  const access = { kind: 'set_offer_access', productId, trialLimit: 10, starter: null } as const;
  s = queue(s, access);
  const admitted = new Map<string, number>();
  for (let i = 0; i < 6; i++) {
    s = step(s);
    const trials = s.slices.markets.trials.filter(t => t.productId === productId && t.createdWeek === s.week);
    assert.ok(trials.reduce((n, t) => n + t.count, 0) <= 10);
    for (const t of trials) admitted.set(t.segmentId!, (admitted.get(t.segmentId!) ?? 0) + t.count);
  }
  assert.ok(admitted.get('regular')! > 0 && admitted.get('casual')! > 0);
  const growth = getOfferGrowthLimit(s, productId)!;
  assert.equal(growth.limits.find(l => l.id === 'capacity')!.fix!.liftsTrialsPerWeek, null);
  s = step(queue(s, { ...access, trialLimit: 0 }));
  assert.equal(s.slices.company.lastStaff[s.playerCompanyId].granted.commercial, 0);
  assert.ok(getMarketView(s, CONTENT).segments.every(row => !row.contenders.some(c => c.companyId === s.playerCompanyId)));
  assert.ok(s.slices.products.lastUsage[productId].billedCents > 0);
});

test('each Starter cohort contributes retained input at its own signed request limit', () => {
  let s = firstSale();
  const productId = Object.values(s.slices.products.offers).find(p => p.companyId === s.playerCompanyId)!.id;
  const enroll = (allowance: number) => ({ kind: 'set_offer_access', productId, trialLimit: 10, starter: { weeklyPriceCents: 400, allowance } } as const);
  s = step(queue(queue(s, enroll(30)), { kind: 'set_consumer_sessions', productId, profile: 'extended' }));
  for (let i = 0; i < 6; i++) s = step(i === 2 ? queue(s, enroll(15)) : s);
  const d = productDemand(s, s.slices.products.offers[productId], CONTENT, s.week + 1);
  const cohorts = s.slices.markets.cohorts.filter(c => c.productId === productId);
  assert.deepEqual(new Set(cohorts.filter(c => c.starter && c.sessionHistory).map(c => c.starter!.allowance)), new Set([15, 30]));
  const expected = cohorts.reduce((n, c) => n + (c.sessionHistory?.tokens ?? 0) * (c.starter?.allowance ?? (c.segmentId === 'casual' ? 70 : 100)), 0);
  const requests = d.segments.reduce((n, row) => n + row.requestedExchanges, 0);
  assert.equal(d.retainedInput, Math.floor(expected / requests));
  assert.deepEqual(step(reload(s)), step(s));
});

test('a shared deployment falls back before throttling and protects Pro during an actual shortage', () => {
  const { run, productId, candidateModelId } = getCanaryCandidateFixture();
  const policy = { compactModelId: candidateModelId, starterOnCompact: true, fallback: true, protectPro: true, throttlePercent: 25 } as const;
  const access = { kind: 'set_offer_access', productId, trialLimit: 8, starter: { weeklyPriceCents: 350, allowance: 20, overageCents: 4 },
    tierPolicy: policy, invite: 'starter' } as const;
  assert.ok(!previewCommand(run.state, { ...access, tierPolicy: { ...policy, compactModelId: 'missing' } }).accepted);
  assert.ok(!previewCommand(run.state, { ...access, starter: { ...access.starter, overageCents: 21 } }).accepted);
  run.queue(access);
  for (let i = 0; i < 3; i++) run.step();
  const s = reload(run.state);
  const normal = s.slices.products.lastUsage[productId].plans!;
  assert.equal(normal.starter.modelId, candidateModelId);
  assert.notEqual(normal.pro.modelId, normal.starter.modelId);
  assert.ok(normal.overageRequests > 0);
  assert.equal(normal.overageCents, normal.overageRequests * 4);
  assert.equal(normal.fallback, false);
  const serve = (cu: number) => step(queue(s, { ...run.fleet.allocation, kind: 'allocate_compute', serving: cu * U }));
  const fallback = serve(120).slices.products.lastUsage[productId].plans!;
  assert.equal(fallback.pro.modelId, candidateModelId);
  assert.equal(fallback.fallback, true);
  assert.equal(fallback.throttled, 0);
  assert.equal(fallback.starter.fulfillmentBps, 10000);
  // With the new retention curve the shared deployment first misses
  // included Starter work under both throttle settings at 110 CU.
  const shortageCU = 110;
  const low = serve(shortageCU);
  const usage = low.slices.products.lastUsage[productId], limited = usage.plans!;
  assert.ok(limited.throttled > 0 && limited.satisfactionBps < 10000);
  assert.equal(limited.pro.fulfillmentBps, 10000);
  assert.ok(limited.starter.fulfillmentBps > 0 && limited.starter.fulfillmentBps < 10000);
  assert.equal(limited.overageCents, 0);
  assert.equal(limited.service!.included, limited.starter.accounts * access.starter.allowance);
  assert.equal(limited.service!.optional, limited.starter.accounts * 10);
  assert.equal(limited.satisfactionBps, Math.floor(limited.starter.served * 10000 / limited.service!.included));
  const heavierCut = step(queue(queue(s, { ...run.fleet.allocation, kind: 'allocate_compute', serving: shortageCU * U }), {
    kind: 'set_offer_access', trialLimit: access.trialLimit, productId, starter: access.starter, tierPolicy: { ...policy, throttlePercent: 50 },
  }));
  const cut = heavierCut.slices.products.lastUsage[productId].plans!;
  assert.ok(cut.starter.requests < limited.starter.requests);
  assert.equal(cut.starter.served, limited.starter.served);
  assert.equal(cut.starter.creditsCents, limited.starter.creditsCents);
  assert.equal(cut.starter.billedCents, limited.starter.billedCents);
  assert.equal(cut.satisfactionBps, limited.satisfactionBps);
  assert.ok(heavierCut.slices.products.lastUsage[productId].fulfillmentBps >= 9500);
  assert.match(nextDecisionStop(s, heavierCut, { ...DEFAULT_DECISION_CLOCK_POLICY, projects: false, research: false,
    deadlines: false, opportunities: false, incidents: false, world: false }, s.week)?.reason ?? '', /Starter.*included requests/);
  assert.ok(limited.starter.creditsCents > 0);
  assert.equal(limited.starter.billedCents + limited.pro.billedCents, usage.billedCents);
  assert.deepEqual(reload(low), low);
  const tampered = structuredClone(low);
  tampered.slices.products.lastUsage[productId].plans!.overageCents++;
  assert.ok(validateState(tampered, CONTENT).length);
});

test('longer comparisons reconcile operating profit and ending customers without changing the save', async () => {
  const initial = firstSale(), owner = initial.playerCompanyId;
  const id = Object.values(initial.slices.products.offers).find(p => p.companyId === owner)!.id;
  const change = servingComparisonChange(initial, true)!;
  const serialized = serializeState(initial);
  for (const weeks of [4, 8] as const) {
    const result = await compareOfferChange(initial, id, change, new AbortController().signal, undefined, weeks);
    let s = queue(initial, change);
    for (let i = 0; i < weeks; i++) s = step(s);
    assert.equal(result.alternative.accounts, s.slices.markets.cohorts.filter(c => c.productId === id).reduce((n, c) => n + c.count, 0));
    assert.equal(result.alternative.profit, s.slices.company.companies[owner].cashCents - initial.slices.company.companies[owner].cashCents);
    assert.equal(result.breakEvenWeek, null);
  }
  assert.equal(serializeState(initial), serialized);
});

test('limits make a Pro invitation attractive without silently changing a signed price', () => {
  let s = firstSale();
  const productId = Object.values(s.slices.products.offers).find(p => p.companyId === s.playerCompanyId)!.id;
  const access = { kind: 'set_offer_access', productId, trialLimit: 10, starter: { weeklyPriceCents: 600, allowance: 30 } } as const;
  s = until(queue(s, access), state => !!state.slices.products.lastUsage[productId].starterBill, 8);
  s = step(queue(s, { ...access, trialLimit: 0, starter: null }));
  assert.ok(s.slices.markets.cohorts.some(c => c.productId === productId && c.starter));
  s = step(queue(s, { ...access, trialLimit: 0, starter: null, invite: 'pro' }));
  const usage = s.slices.products.lastUsage[productId];
  assert.ok(usage.starterBill!.rateLimitedRequests > 0);
  assert.equal(usage.starterBill!.grossCents, usage.starterBill!.accounts * 600);
  const movement = s.slices.markets.movements![productId];
  const remaining = step(s).slices.products.lastUsage[productId].starterBill!;
  assert.ok(movement.upgraded > 0 && remaining.accounts > 0);
  assert.equal(remaining.grossCents, remaining.accounts * 600);
  assert.ok(remaining.accounts + movement.upgraded <= usage.starterBill!.accounts);
});

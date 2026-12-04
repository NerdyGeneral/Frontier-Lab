import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { advanceWeek, createInitialState } from '../src/core/engine';
import { assembleDecisionStopRules, CORE_DECISION_STOP_RULES, DECISION_STOP_RULES, DEFAULT_DECISION_CLOCK_POLICY, nextDecisionStop } from '../src/core/decision-clock';
import type { DecisionClockPolicy, DecisionStop, DecisionStopRule } from '../src/core/decision-clock';
import type { GameState } from '../src/contracts/types';
import { RESOURCE_SCALE } from '../src/contracts/types';
import { deserializeState } from '../src/core/snapshot';
import { slotAssignmentId } from '../src/contracts/fleet';
import { emptyIndustryCompany } from '../src/modules/industry-state';
import { makeBankrupt } from './fixtures/bankrupt';

/* The stop rules moved from one function into an ordered registry. These checks
 * pin that order and show each rule still produces its stop, and that the
 * evaluator returns it, in the situation the original code handled. */

const QUIET: DecisionClockPolicy = { ...DEFAULT_DECISION_CLOCK_POLICY, cashReserveCents: 0, maxWeeks: 1000, projects: false, research: false, deadlines: false, opportunities: false, service: false, incidents: false, world: false };
const only = (rule: DecisionStopRule): DecisionClockPolicy => rule.policy === 'always' ? QUIET : { ...QUIET, [rule.policy]: true };
const ruleById = (id: string) => { const rule = DECISION_STOP_RULES.find(item => item.id === id); assert.ok(rule, id); return rule; };
// Synthetic records carry only the fields the stop rules read.
const loose = (value: unknown) => value as never;

function connected(): GameState {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const restored = deserializeState(readFileSync(join(directory, 'connected-037-paid-published.json'), 'utf8'));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  if (restored.state.slices.campaign.progression) return restored.state;
  const next = advanceWeek(restored.state, CONTENT); assert.ok(next.accepted, next.reason?.message);
  return next.state;
}

/** The rule fires on its own, and the evaluator returns the same stop with only that rule's switch on. */
function assertStop(id: string, before: GameState, after: GameState, expected: Partial<DecisionStop> & { target: string }, policy?: DecisionClockPolicy, startedWeek = before.week) {
  const rule = ruleById(id), used = policy ?? only(rule);
  const stop = rule.check(after, CONTENT, used, { before, startedWeek });
  assert.ok(stop, id + ' should stop');
  assert.equal(stop.target, expected.target, id);
  if (expected.reason) assert.equal(stop.reason, expected.reason, id);
  assert.deepEqual(nextDecisionStop(before, after, used, startedWeek), stop, id + ' is the first stop');
  if (rule.policy !== 'always') assert.equal(nextDecisionStop(before, after, { ...used, [rule.policy]: false }, startedWeek), null, id + ' follows its switch');
}

test('the registry keeps the original stop order, adds Expansion stops and ends at the duration limit', () => {
  assert.deepEqual(DECISION_STOP_RULES.map(rule => [rule.id, rule.policy]), [
    ['bankrupt', 'always'], ['cash-crisis', 'always'], ['cash-reserve', 'always'], ['development-plan', 'always'],
    ['systems-brief-finished', 'always'], ['customer-brief-finished', 'always'],
    ['research-experiment', 'research'], ['architecture-research', 'research'],
    ['technology-trial-completed', 'research'], ['research-era-opened', 'research'],
    ['research-era-tier-lost', 'research'], ['patent-licence-ended', 'research'], ['discovery', 'research'],
    ['data-preparation', 'projects'], ['training-run', 'projects'], ['evaluation-run', 'projects'],
    ['deadline', 'deadlines'],
    ['product-service', 'service'], ['business-service', 'service'], ['assured-service', 'service'],
    ['achievement', 'opportunities'], ['rival-patent-filed', 'opportunities'], ['market-opportunity', 'opportunities'], ['commission-window', 'opportunities'],
    ['incident-new', 'incidents'], ['incident-deadline', 'deadlines'],
    ['slot-first-output', 'projects'], ['slot-stalled', 'projects'], ['automation-blocked', 'projects'],
    ['covenant-strike', 'always'], ['equity-open', 'opportunities'], ['rival-distress', 'opportunities'],
    ['world-opened', 'world'], ['model-rogue', 'world'], ['threat-spawned', 'world'], ['law-announced', 'world'],
    ['certificate-suspended', 'world'], ['corruption-warning', 'world'], ['tender-opened', 'world'], ['tender-decided', 'world'],
    ['accord-expiring', 'world'], ['consortium-expiring', 'world'], ['threat-contained', 'world'], ['intel-detected', 'world'], ['act-iv-complete', 'world'],
    ['industry-cloud-delivery-missed', 'service'], ['industry-site-cooling-constrained', 'service'], ['industry-condition-crossed', 'service'], ['industry-fab-queue-empty', 'projects'],
    ['industry-energy-contract-ending', 'deadlines'], ['industry-sandbox-complete', 'projects'],
    ['industry-robot-program-suspended', 'projects'], ['industry-spot-shock-ahead', 'opportunities'],
    ['run-duration', 'always'],
  ]);
  const coreIds = new Set(CORE_DECISION_STOP_RULES.map(rule => rule.id));
  assert.deepEqual(DECISION_STOP_RULES.filter(rule => coreIds.has(rule.id)).map(rule => rule.id), [...coreIds]);
  assert.ok(Object.isFrozen(DECISION_STOP_RULES));
  const orders = DECISION_STOP_RULES.map(rule => rule.order);
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b));
  assert.equal(DECISION_STOP_RULES.at(-1)!.order, Math.max(...orders));
});

test('new incidents and approaching response deadlines obey independent switches', () => {
  const before = createInitialState(), opened = structuredClone(before), owner = before.playerCompanyId;
  opened.week = 1;
  opened.slices.fleet.incidents.example = loose({
    id: 'example', companyId: owner, week: 1, status: 'open', respondByWeek: 5, type: 'unsafe-answer',
  });
  assertStop('incident-new', before, opened, { target: '#public-trust/example' });
  const prior = structuredClone(opened), due = structuredClone(opened);
  prior.week = 3;
  due.week = 4;
  assertStop('incident-deadline', prior, due, { target: '#public-trust/example' });
  assert.equal(nextDecisionStop(due, { ...due, week: 5 }, { ...QUIET, deadlines: true }, due.week), null);
});

test('industrial stops follow the recorded transition, and qualified grid automation covers renewal', () => {
  const before = createInitialState(), after = structuredClone(before), owner = before.playerCompanyId;
  before.week = 18;
  after.week = 19;
  after.slices.compute.racks['owned:example'] = loose({ id: 'owned:example', companyId: owner, status: 'installed' });
  after.slices.industry.condition['rack:owned:example'] = {
    assetKey: 'rack:owned:example', companyId: owner, conditionBps: 4950, lastWearWeek: after.week, lastWearBps: 100, lastLoadBps: 4000,
  };
  assertStop('industry-condition-crossed', before, after, { target: '#reliability/rack/owned%3Aexample' });
  assert.equal(nextDecisionStop(after, { ...after, week: after.week + 1 }, { ...QUIET, service: true }, after.week), null);

  const account = after.slices.industry.companies[owner] = emptyIndustryCompany(owner);
  account.activeSinceWeek = 10;
  account.energyContract = { signedWeek: 6, startWeek: 7, endWeek: 20, termWeeks: 13, rateBps: 9200, commandId: 'electricity' };
  assertStop('industry-energy-contract-ending', before, after, { target: '#energy' });
  const key = slotAssignmentId(owner, 'energy.grid-dispatcher');
  after.slices.fleet.assignments[key] = loose({ status: 'active', modelId: 'example-model', automation: { 'energy-contract-renewal': {} } });
  after.slices.fleet.receipts[key] = loose({ modelId: 'example-model', week: after.week, planningBps: 6000, executedCUw: 1,
    requestedCUw: 1, outputBps: 12000, outputUnits: 1 });
  assert.equal(ruleById('industry-energy-contract-ending').check(after, CONTENT, QUIET, { before, startedWeek: before.week }), null);

  account.energyContract = null;
  before.slices.industry.energy.nextSpotBps = 11900;
  after.slices.industry.energy.nextSpotBps = 13200;
  assertStop('industry-spot-shock-ahead', before, after, { target: '#energy' });
  assert.equal(nextDecisionStop(after, { ...after, week: after.week + 1 }, { ...QUIET, opportunities: true }, after.week), null);
});

test('wear only interrupts for newly urgent operating hardware until the current maintenance need is addressed', () => {
  const before = createInitialState(), owner = before.playerCompanyId;
  before.week = 21;
  const condition = (state: GameState, id: string, conditionBps: number) => {
    const assetKey = `rack:${id}`;
    state.slices.industry.condition[assetKey] = { assetKey, companyId: owner, conditionBps, lastWearWeek: state.week, lastWearBps: 50, lastLoadBps: 5000 };
  };
  for (const id of ['first', 'second', 'parked', 'scheduled']) {
    before.slices.compute.racks[id] = loose({ id, companyId: owner, status: id === 'parked' ? 'parked' : 'installed' });
    condition(before, id, id === 'first' ? 4500 : 5100);
  }
  const after = structuredClone(before);
  after.week++;
  condition(after, 'second', 4900);
  condition(after, 'parked', 1700);
  condition(after, 'scheduled', 1700);
  after.slices.industry.overhauls.approved = loose({ assetKey: 'rack:scheduled', companyId: owner, status: 'scheduled', offlineWeek: after.week + 1 });
  const services = { ...QUIET, service: true };
  assert.equal(nextDecisionStop(before, after, services, before.week), null);
  condition(after, 'second', 1950);
  assertStop('industry-condition-crossed', before, after, { target: '#reliability/rack/second' });

  const next = structuredClone(after);
  next.week++;
  next.slices.industry.overhauls.second = loose({ assetKey: 'rack:second', companyId: owner, status: 'scheduled', offlineWeek: next.week + 1 });
  condition(next, 'first', 1850);
  assertStop('industry-condition-crossed', after, next, { target: '#reliability/rack/first' });
});

test('a newly cooling-constrained site stops once and can alert again after capacity is restored', () => {
  const before = createInitialState(), owner = before.playerCompanyId, siteId = 'site:north';
  before.week = 21;
  before.slices.compute.facilities[siteId] = loose({ id: siteId, name: 'North site', companyId: owner, status: 'active' });
  before.slices.compute.racks.extra = loose({ id: 'extra', companyId: owner, status: 'parked', location: siteId, hardwareId: 'general', usableCU: 1000 * RESOURCE_SCALE });
  const after = structuredClone(before);
  after.week++;
  after.slices.compute.racks.extra.status = 'installed';
  const target = '#sites/site%3Anorth';
  assertStop('industry-site-cooling-constrained', before, after, { target });
  const ongoing = { ...after, week: after.week + 1 };
  const services = { ...QUIET, service: true };
  assert.equal(nextDecisionStop(after, ongoing, services, before.week), null);
  const resolved = structuredClone(ongoing);
  resolved.week++;
  resolved.slices.compute.racks.extra.status = 'parked';
  assert.equal(nextDecisionStop(ongoing, resolved, services, before.week), null);
  const recurred = { ...after, week: resolved.week + 1 };
  assertStop('industry-site-cooling-constrained', resolved, recurred, { target });
});

test('trial, era, lost hardware, and licence stops use newly recorded evidence and exact links', () => {
  const before = createInitialState(), after = structuredClone(before), owner = before.playerCompanyId;
  after.week = 1;
  after.slices.research.technologyTrials['trial:proof'] = loose({
    id: 'trial:proof', companyId: owner, researchId: 'trial-verify2', completedWeek: 1,
    result: { outcome: 'accepted' },
  });
  assertStop('technology-trial-completed', before, after, { target: '#trial/trial%3Aproof' });
  assert.equal(ruleById('technology-trial-completed').check({ ...after, week: 2 }, CONTENT, QUIET, { before: after, startedWeek: 1 }), null);

  delete after.slices.research.technologyTrials['trial:proof'];
  after.slices.research.completedByCompany[owner] = ['frontier2'];
  assertStop('research-era-opened', before, after, { target: '#research-era/3' });
  after.slices.research.completedByCompany[owner] = [];

  after.slices.research.projects.gate = loose({
    id: 'gate', companyId: owner, researchId: 'frontier2', status: 'running', eraGate: { tier: 'H2' },
    lastBottleneck: 'Hardware tier H2 lost. Restore the fabric site.',
  });
  assertStop('research-era-tier-lost', before, after, { target: '#technology/frontier2' });
  assert.equal(nextDecisionStop(after, { ...after, week: 2 }, { ...QUIET, research: true }, 1), null);
  delete after.slices.research.projects.gate;

  after.slices.research.patents['patent:case'] = loose({ id: 'patent:case', expiresWeek: 20 });
  after.slices.research.patentLicences.case = loose({
    patentId: 'patent:case', licenseeId: owner, status: 'defaulted', startWeek: 1, weeksElapsed: 1,
  });
  assertStop('patent-licence-ended', before, after, { target: '#patent/patent%3Acase' });
});

test('per-system rule lists join by order, and a repeated id or order is refused', () => {
  const extra: DecisionStopRule = { id: 'system-check', order: 1250, policy: 'projects', check: () => ({ reason: 'A system needs review.', target: '#fleet' }) };
  const assembled = assembleDecisionStopRules(CORE_DECISION_STOP_RULES, [extra]);
  assert.deepEqual(assembled.slice(11, 14).map(rule => rule.id), ['evaluation-run', 'system-check', 'deadline']);
  const game = createInitialState(), next = structuredClone(game); next.week++;
  assert.deepEqual(nextDecisionStop(game, next, { ...QUIET, projects: true }, game.week, CONTENT, assembled), { reason: 'A system needs review.', target: '#fleet' });
  assert.equal(nextDecisionStop(game, next, QUIET, game.week, CONTENT, assembled), null);
  assert.throws(() => assembleDecisionStopRules(CORE_DECISION_STOP_RULES, [{ ...extra, id: 'deadline' }]), /deadline/);
  assert.throws(() => assembleDecisionStopRules(CORE_DECISION_STOP_RULES, [{ ...extra, order: 1300 }]), /deadline/);
});

test('cash, plan and brief stops fire in their original situations', () => {
  const before = createInitialState(), owner = before.playerCompanyId;
  const bankrupt = structuredClone(before); makeBankrupt(bankrupt);
  assertStop('bankrupt', before, bankrupt, { target: '#save' });
  const crisis = structuredClone(before); crisis.slices.company.companies[owner].arrearsCents = 1; crisis.slices.company.companies[owner].crisis = { sinceWeek: 0, deadlineWeek: 4 };
  assertStop('cash-crisis', before, crisis, { target: '#business/loans', reason: 'Cash crisis: bills are unpaid. You have until the end of Week 4 to clear them.' });
  assertStop('cash-reserve', before, structuredClone(before), { target: '#business', reason: 'Cash reached your decision-run reserve. Review company spending.' }, { ...QUIET, cashReserveCents: before.slices.company.companies[owner].cashCents + 1 });

  const planned = structuredClone(before);
  planned.slices.models.developmentPlans = { plan: loose({ id: 'plan', companyId: owner, name: 'Support model', message: 'Ready for your review.', status: 'review', steps: [], deadlineWeek: 99 }) };
  const reviewing = structuredClone(planned); reviewing.slices.models.developmentPlans!.plan.status = 'running';
  assertStop('development-plan', reviewing, planned, { target: '#development-plans', reason: 'Support model: Ready for your review.' });

  const briefs = structuredClone(before), finished = structuredClone(before);
  briefs.slices.campaign.systemsBriefs = { brief: loose({ id: 'brief', status: 'active', deadlineWeek: 99, feedback: '', terms: { client: 'Cedar Records', windowIndex: 0 } }) };
  finished.slices.campaign.systemsBriefs = { brief: loose({ id: 'brief', status: 'complete', deadlineWeek: 99, feedback: 'Delivered.', terms: { client: 'Cedar Records', windowIndex: 0 } }) };
  assertStop('systems-brief-finished', briefs, finished, { target: '#customer-briefs', reason: 'Cedar Records: Delivered.' });
  const commission = structuredClone(before), paid = structuredClone(before);
  commission.slices.campaign.customerBriefs = loose({ brief: { id: 'brief', status: 'active', deadlineWeek: 99, feedback: '' } });
  paid.slices.campaign.customerBriefs = loose({ brief: { id: 'brief', status: 'failed', deadlineWeek: 99, feedback: 'The commission expired.' } });
  assertStop('customer-brief-finished', commission, paid, { target: '#customer-briefs', reason: 'The commission expired.' });
});

test('finished research and project work stop once, when it becomes available', () => {
  const before = connected(), owner = before.playerCompanyId, week = before.week + 1;
  const done = { companyId: owner, status: 'complete', availableWeek: week };
  const next = (edit: (state: GameState) => void) => { const after = structuredClone(before); after.week = week; edit(after); return after; };
  assertStop('research-experiment', before, next(state => { state.slices.campaign.progression!.experiments['new experiment'] = loose(done); }), { target: '#research-experiment/new%20experiment' });
  assertStop('architecture-research', before, next(state => { state.slices.research.modelResearch = { ...state.slices.research.modelResearch, fresh: loose(done) }; }), { target: '#architecture-research' });
  assertStop('discovery', before, next(state => { state.slices.research.projects.fresh = loose(done); }), { target: '#research', reason: 'Research is ready to use. Review the new design options before continuing.' });
  assertStop('data-preparation', before, next(state => { state.slices.data.preparationJobs.fresh = loose(done); }), { target: '#data', reason: 'Data preparation finished. Review the result and choose the next step.' });
  assertStop('training-run', before, next(state => { state.slices.models.trainingRuns.fresh = loose(done); }), { target: '#models', reason: 'A model training run finished. Review the result and choose the next step.' });
  assertStop('evaluation-run', before, next(state => { state.slices.models.evaluationRuns.fresh = loose(done); }), { target: '#models', reason: 'A paid evaluation finished. Review the result and choose the next step.' });
  const later = next(state => { state.slices.research.projects.fresh = loose({ ...done, availableWeek: week + 1 }); });
  assert.equal(ruleById('discovery').check(later, CONTENT, only(ruleById('discovery')), { before, startedWeek: before.week }), null, 'Work that unlocks next week waits');
  const delegated = next(state => {
    state.slices.models.trainingRuns['training-step'] = loose(done);
    state.slices.models.developmentPlans = { plan: loose({ id: 'plan', companyId: owner, name: 'Plan', message: '', status: 'running', steps: [{ commandId: 'step' }], deadlineWeek: 999 }) };
  });
  assert.equal(nextDecisionStop(before, delegated, only(ruleById('training-run')), before.week), null, 'A running delegated plan owns its internal runs');
});

test('deadline, service and opportunity stops fire in their original situations', () => {
  const before = connected(), owner = before.playerCompanyId;
  const due = structuredClone(before); due.week = before.week + 1;
  due.slices.campaign.customerBriefs = loose({ ...due.slices.campaign.customerBriefs, due: { id: 'due', status: 'active', deadlineWeek: due.week + 1, feedback: '' } });
  assertStop('deadline', before, due, { target: '#customer-briefs', reason: 'Customer commission is due in Week ' + (due.week + 1) + '. Review delivery before advancing.' });

  const productId = Object.keys(before.slices.products.offers).find(id => before.slices.products.offers[id].companyId === owner)!;
  const healthy = structuredClone(before), short = structuredClone(before); short.week = before.week + 1;
  healthy.slices.products.lastUsage[productId] = loose({ productId, week: before.week, paidAccounts: 10, fulfillmentBps: 9500 });
  short.slices.products.lastUsage[productId] = loose({ productId, week: short.week, paidAccounts: 10, fulfillmentBps: 9499 });
  assertStop('product-service', healthy, short, { target: '#capacity-forecast', reason: before.slices.products.offers[productId].name + ' delivered less than 95% of paid demand. Review capacity.' });

  const contractId = 'business:vector-studio', business = structuredClone(before);
  const usage = business.slices.products.commercialContracts[contractId].lastUsage!;
  business.slices.products.commercialContracts[contractId].lastUsage = { ...usage, week: before.week, serviceBps: 9500 };
  const shortfall = structuredClone(business); shortfall.week++;
  shortfall.slices.products.commercialContracts[contractId].lastUsage = { ...usage, week: shortfall.week, serviceBps: 9499 };
  assertStop('business-service', business, shortfall, { target: '#business-commitments' });

  const assured = structuredClone(before), contract = Object.values(assured.slices.products.assuranceContracts!)[0];
  contract.lastUsage!.serviceBps = 9500;
  const missed = structuredClone(assured); missed.week++;
  missed.slices.products.assuranceContracts![contract.id].lastUsage = { ...contract.lastUsage!, week: missed.week, serviceBps: 9000 };
  assertStop('assured-service', assured, missed, { target: '#developer-api' });

  const earned = structuredClone(before), ambitions = earned.slices.campaign.progression!.ambitions;
  const ambition = Object.keys(ambitions)[0] as keyof typeof ambitions | undefined;
  if (ambition) delete earned.slices.campaign.progression!.ambitions[ambition];
  else ambitions['first-ambition' as keyof typeof ambitions] = loose({ earnedWeek: earned.week, proof: [] });
  assertStop('achievement', ambition ? earned : before, ambition ? before : earned, { target: '#campaign' });

  const window = structuredClone(before); window.week = 12 * Math.ceil((window.week + 1) / 12);
  window.slices.company.companies[owner].earnedRevenueCents = Math.max(1, window.slices.company.companies[owner].earnedRevenueCents);
  assertStop('commission-window', window, window, { target: '#customer-briefs', reason: 'The next customer commission window is ready to plan. Review the new offers.' });

  assertStop('run-duration', before, before, { target: '#lab-projects', reason: 'Completed 3 weeks without another selected stop. Review the company before continuing.' }, { ...QUIET, maxWeeks: 3 }, before.week - 3);
});

test('a market window change found in ordinary weeks stops the run', () => {
  const rule = ruleById('market-opportunity');
  let game = createInitialState(), found = false;
  for (let week = 0; week < 60 && !found; week++) {
    const result = advanceWeek(game); assert.ok(result.accepted, result.reason?.message);
    const context = { before: game, startedWeek: 0 };
    const stop = rule.check(result.state, CONTENT, only(rule), context);
    if (stop && !ruleById('achievement').check(result.state, CONTENT, only(rule), context)) {
      found = true;
      assert.deepEqual(stop, { reason: 'A market opportunity changed. Review its timing and customer demand.', target: '#market' });
      assertStop('market-opportunity', game, result.state, stop, undefined, 0);
    }
    game = result.state;
  }
  assert.ok(found, 'An ordinary run sees at least one market window change');
});

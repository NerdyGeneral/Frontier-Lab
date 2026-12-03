import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { COMPANY_WORLDS, COMPANY_WORLD_IDS } from '../src/content/company-progression';
import { CUSTOMER_BRIEFS } from '../src/content/customer-briefs';
import { RETIRED_HARDWARE, RETIRED_IDS } from '../src/content/retired-ids';
import { ROUTING_POLICIES } from '../src/content/strategic-variety';
import { validateContent } from '../src/content/validate';
import { RUNTIME_GUARDRAIL_PROFILES, RUNTIME_GUARDRAIL_RULES } from '../src/content/wave12-guardrails';
import { ASSURANCE_BY_ID } from '../src/content/wave13-assurance';
import { BATCH_ORDERS } from '../src/content/wave14-batch';
import { EVALUATION_SUITES, TRAINING_PROFILES, TRAINING_RECIPES } from '../src/content/wave2-lab';
import { CANARY_RULES } from '../src/content/wave27-canary';
import { AGENT_ORDERS } from '../src/content/wave3-agents';
import { BUSINESS_CUSTOMERS } from '../src/content/wave3-commerce';
import { ENDING_RULES } from '../src/content/wave4-campaign';
import { PREFIX_CACHE, ROUTING } from '../src/content/wave4-research';
import { FACILITY_RETROFITS } from '../src/content/wave8-retrofits';
import { RACK_RELOCATION_RULES } from '../src/content/wave8-relocation';
import { MARKET_SEGMENTS } from '../src/content/wave2-market';
import { ASSURANCE_RULES } from '../src/content/wave13-assurance';
import { BATCH_RULES } from '../src/content/wave14-batch';
import { CHIP_FOUNDRIES, HARDWARE_BUYERS } from '../src/content/silicon-market';
import { SYSTEMS_BRIEFS } from '../src/content/systems-briefs';
import { POLICY_HOLDOUT_RULES } from '../src/content/wave11-policy';
import { EVIDENCE_LINKS } from '../src/content/wave6-evidence';
import type { CommandPayload, GameContent, GameState, HardwareDefinition } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { LOAN_RULES, emergencyLoanTerms } from '../src/core/cash-crisis';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { deserializeState } from '../src/core/snapshot';
import { resolveProductRouting } from '../src/modules/calibrated-routing';
import { getActiveFacilityRetrofitEffects } from '../src/modules/facility-retrofits';
import { activeRuntimeGuardrail } from '../src/modules/runtime-guardrails';

// One balance patch, as a designer would ship it: many tables change at once, a research
// program and a world are added and a hardware kind is retired. Late-game saves made under the
// original tables must load, validate and play on under the patch; what they already bought
// keeps its stored terms, and what is bought after the patch gets the new numbers.

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
const mutable = <T>(value: T) => value as Mutable<T>;

const SAVES = ['connected-037-paid-published.json', 'customization-034-active-published.json', 'systems-036-active-published.json',
  'wave27-canary-published.json', 'wave27-appliance-published.json', 'earned-wave17-progression.json'];
/** The largest late save, used for the new-record checks. */
const LARGEST = 'connected-037-paid-published.json';
const RETIRED_HARDWARE_ID = 'training';
const ADDED_RESEARCH = 'X1';
const ADDED_WORLD = 'patch-world';
const WEEKS = 8;

function load(name: string, content: GameContent = CONTENT): GameState {
  const loaded = deserializeState(readFileSync(join(__dirname, 'fixtures', name), 'utf8'), content);
  assert.ok(loaded.ok, loaded.ok ? '' : name + ': ' + loaded.error);
  return loaded.state;
}

/** Put every value of `saved` back into `target` in place, keeping object identity so that
 * lookup tables built from the same objects (such as ..._BY_ID maps) are restored too. */
function restore(target: Record<string, unknown> | unknown[], saved: Record<string, unknown> | unknown[]): void {
  if (Array.isArray(target)) {
    const source = saved as unknown[];
    target.length = Math.min(target.length, source.length);
    source.forEach((value, index) => {
      const current = target[index];
      if (current && value && typeof current === 'object' && typeof value === 'object') restore(current as Record<string, unknown>, value as Record<string, unknown>);
      else target[index] = value;
    });
    return;
  }
  const source = saved as Record<string, unknown>;
  for (const key of Object.keys(target)) if (!Object.hasOwn(source, key)) delete target[key];
  for (const [key, value] of Object.entries(source)) {
    const current = target[key];
    if (current && value && typeof current === 'object' && typeof value === 'object') restore(current as Record<string, unknown>, value as Record<string, unknown>);
    else target[key] = value;
  }
}

/** The module tables the patch edits in place. */
const TABLES = { EVALUATION_SUITES, TRAINING_RECIPES, TRAINING_PROFILES, FACILITY_RETROFITS, BUSINESS_CUSTOMERS, ASSURANCE_BY_ID, BATCH_ORDERS,
  RUNTIME_GUARDRAIL_PROFILES, RUNTIME_GUARDRAIL_RULES, ROUTING, PREFIX_CACHE, CANARY_RULES, AGENT_ORDERS, CUSTOMER_BRIEFS, ENDING_RULES, LOAN_RULES,
  ROUTING_POLICIES, COMPANY_WORLDS, COMPANY_WORLD_IDS, RETIRED_IDS, RETIRED_HARDWARE, RACK_RELOCATION_RULES, MARKET_SEGMENTS, ASSURANCE_RULES, BATCH_RULES,
  CHIP_FOUNDRIES, HARDWARE_BUYERS, SYSTEMS_BRIEFS, POLICY_HOLDOUT_RULES, EVIDENCE_LINKS } as const;

/** The new values, kept so the checks below can name them. */
const PATCH = {
  suiteId: 'expanded-capabilities-1', suiteWorkCUw: 6 * U, suiteCases: 120,
  recipeId: 'document-adaptation', recipeWorkCUw: 30 * U, recipeFeeCents: 777_000, ambitiousWorkBps: 15000,
  researchFee: (fee: number) => fee * 3 + 7, addedResearchFeeCents: 123_457,
  rackCU: 4 * U, generalPricePerCU: 260_000, firstStageCostCents: 650_000,
  retrofitPurchaseCents: 2_500_000, retrofitEnvelopeUnits: 150 * U, retrofitWeeklyCents: 9_000,
  hostedWeeklyCents: (cents: number) => cents + 15_000, slaBps: 9950,
  sentinelUseful: 46, batchExtraRequests: 5000, batchExtraWeeks: 2,
  guardrailWork: 3, guardrailBlockBps: { balanced: 350, strict: 1200 }, guardrailWeeklyWork: U / 2,
  routingOverhead: 45_000, cacheHitBps: 6000, minPriceCents: 50_000, maxPriceCents: 60_000,
  canaryRegressionBps: 300, canaryFulfillmentBps: 9900,
  agentSetupCents: (cents: number) => cents * 2 + 1, briefFee: (cents: number) => cents * 2 + 1, endingWeeks: (weeks: number) => weeks + 4,
  loan: { runwayWeeks: 6, termWeeks: 20, repaymentPercent: 125 },
  routingShares: { economy: 7000, balanced: 5000, quality: 2500 },
} as const;

/** The patched copy of `GameContent`. */
function patchedContent(): GameContent {
  const content = structuredClone(CONTENT) as Mutable<GameContent>;
  for (const research of content.research) { research.feeCents = PATCH.researchFee(research.feeCents); research.workCUw *= 2; research.staffWeeks += 1; }
  for (const stage of content.infrastructure.stages) stage.elapsedWeeks += 1;
  content.evaluation = { ...content.evaluation, workCUw: content.evaluation.workCUw * 2, cases: 24 };
  Object.assign(content.firstTraining, { workCUw: content.firstTraining.workCUw * 2 });
  content.research.push({ id: ADDED_RESEARCH, name: 'Added program', description: 'A research program added by the patch.', requires: ['R1'],
    feeCents: PATCH.addedResearchFeeCents, role: 'research', staffWeeks: 1, workCUw: U, implemented: true });
  content.infrastructure.rackCU = PATCH.rackCU;
  content.infrastructure.stages[0].costCents = PATCH.firstStageCostCents;
  content.hardware.find(item => item.id === 'general')!.purchaseCentsPerCU = PATCH.generalPricePerCU;
  content.hardware = content.hardware.filter(item => item.id !== RETIRED_HARDWARE_ID);
  Object.assign(content.firstSale, { minPriceCents: PATCH.minPriceCents, maxPriceCents: PATCH.maxPriceCents, defaultPriceCents: PATCH.minPriceCents });
  return content as GameContent;
}

/** Apply the module-table side of the patch, run `body`, and put every table back. */
function withBalancePatch<T>(body: (content: GameContent) => T): T {
  const saved = structuredClone(TABLES) as unknown as Record<string, Record<string, unknown>>;
  try {
    const suite = mutable(EVALUATION_SUITES).find(item => item.id === PATCH.suiteId)!;
    suite.workCUw = PATCH.suiteWorkCUw; suite.cases = PATCH.suiteCases;
    Object.assign(mutable(TRAINING_RECIPES).find(item => item.id === PATCH.recipeId)!, { workCUw: PATCH.recipeWorkCUw, feeCents: PATCH.recipeFeeCents });
    mutable(TRAINING_PROFILES).ambitious.workMultiplierBps = PATCH.ambitiousWorkBps;
    for (const retrofit of mutable(FACILITY_RETROFITS)) Object.assign(retrofit, { purchaseCents: PATCH.retrofitPurchaseCents, envelopeUnits: PATCH.retrofitEnvelopeUnits, weeklyCents: PATCH.retrofitWeeklyCents });
    for (const customer of mutable(BUSINESS_CUSTOMERS)) Object.assign(customer, { hostedWeeklyCents: PATCH.hostedWeeklyCents(customer.hostedWeeklyCents), slaBps: PATCH.slaBps });
    mutable(ASSURANCE_BY_ID['sentinel-services']).minimumUsefulAnswers = PATCH.sentinelUseful;
    for (const order of mutable(BATCH_ORDERS)) { order.requests += PATCH.batchExtraRequests; order.windowWeeks += PATCH.batchExtraWeeks; order.inputPriceCentsPerMillion *= 2; }
    for (const [id, profile] of Object.entries(mutable(RUNTIME_GUARDRAIL_PROFILES))) {
      profile.workPerRequestCUw *= PATCH.guardrailWork; profile.allowedBlockBps = PATCH.guardrailBlockBps[id as keyof typeof PATCH.guardrailBlockBps];
    }
    Object.assign(mutable(RUNTIME_GUARDRAIL_RULES), { maximumWeeklyWork: PATCH.guardrailWeeklyWork });
    (ROUTING as { overheadPerRequest: number }).overheadPerRequest = PATCH.routingOverhead;
    (PREFIX_CACHE as { hitWorkBps: number }).hitWorkBps = PATCH.cacheHitBps;
    Object.assign(mutable(CANARY_RULES), { regressionBps: PATCH.canaryRegressionBps, minimumFulfillmentBps: PATCH.canaryFulfillmentBps });
    for (const order of mutable(AGENT_ORDERS)) order.setupCents = PATCH.agentSetupCents(order.setupCents);
    for (const brief of Object.values(mutable(CUSTOMER_BRIEFS))) brief.feeCents = PATCH.briefFee(brief.feeCents);
    for (const ending of Object.values(mutable(ENDING_RULES))) ending.weeks = PATCH.endingWeeks(ending.weeks);
    Object.assign(LOAN_RULES, PATCH.loan);
    // Further numbers a balance pass would touch: moves, market segments, assurance and batch
    // rules, silicon prices and foundry lines, systems briefs, policy suite and evidence checks.
    Object.assign(mutable(RACK_RELOCATION_RULES), { feeCents: 210_000 });
    for (const stage of mutable(RACK_RELOCATION_RULES).stages) stage.elapsedWeeks += 1;
    for (const segment of mutable(MARKET_SEGMENTS)) Object.assign(segment, { population: Math.ceil(segment.population / 2), exchanges: segment.exchanges + 40, referencePriceCents: segment.referencePriceCents * 3 });
    Object.assign(mutable(ASSURANCE_RULES), { setupFeeCents: 90_000, termWeeks: 6, slaBps: 9900 });
    Object.assign(mutable(BATCH_RULES), { schedulerFeeCents: 200_000, commercialStaffPerWeek: U / 8 });
    for (const buyer of Object.values(mutable(HARDWARE_BUYERS))) buyer.priceCents += 250_000;
    for (const foundry of Object.values(mutable(CHIP_FOUNDRIES))) if (foundry.rackSlots !== null) foundry.rackSlots = 1;
    for (const brief of mutable(SYSTEMS_BRIEFS)) { brief.feeCents += 123_000; brief.requestsPerWeek += 1_500; }
    Object.assign(mutable(POLICY_HOLDOUT_RULES), { workCUw: POLICY_HOLDOUT_RULES.workCUw * 2 });
    (EVIDENCE_LINKS as { workPerRequestCUw: number }).workPerRequestCUw *= 2;
    for (const order of mutable(AGENT_ORDERS)) { order.draftFeeCents += 5_000; order.outcomeFeeCents += 10_000; order.failurePenaltyCents *= 2; }
    for (const [id, share] of Object.entries(PATCH.routingShares)) mutable(ROUTING_POLICIES)[id as keyof typeof ROUTING_POLICIES].secondaryShareBps = share;
    const world = { ...structuredClone(COMPANY_WORLDS['responsive-market']), id: ADDED_WORLD, name: 'Added world' };
    (COMPANY_WORLDS as Record<string, typeof world>)[ADDED_WORLD] = world as never;
    (COMPANY_WORLD_IDS as string[]).push(ADDED_WORLD);
    const retired = CONTENT.hardware.find(item => item.id === RETIRED_HARDWARE_ID)!;
    (RETIRED_IDS.hardware as string[]).push(RETIRED_HARDWARE_ID);
    (RETIRED_HARDWARE as HardwareDefinition[]).push(structuredClone(retired));
    return body(patchedContent());
  } finally {
    for (const [name, table] of Object.entries(TABLES)) restore(table as Record<string, unknown>, saved[name]);
  }
}

const step = (state: GameState, content: GameContent, label: string): GameState => {
  const result = advanceWeek(state, content);
  assert.ok(result.accepted, label + ': ' + result.reason?.message + ' ' + JSON.stringify(result.failedIn));
  assert.equal(result.recovered, undefined, label + ': the week finished without cancelling commands');
  return result.state;
};
function queue(state: GameState, payload: CommandPayload, content: GameContent): GameState {
  const result = submitCommand(state, payload, content); assert.ok(result.accepted, payload.kind + ': ' + result.reason?.message); return result.state;
}

/** What each record that existed before the patch stored as its terms. */
function storedTerms(state: GameState) {
  const { compute, products, company } = state.slices;
  return {
    racks: Object.fromEntries(Object.values(compute.racks).map(rack => [rack.id, { usableCU: rack.usableCU, purchaseCents: rack.purchaseCents, hardwareId: rack.hardwareId }])),
    retrofits: Object.fromEntries(Object.values(compute.facilityRetrofits ?? {}).map(item => [item.id, { purchaseCents: item.purchaseCents, envelopeUnits: item.envelopeUnits, weeklyCents: item.weeklyCents }])),
    sites: Object.fromEntries(Object.values(compute.facilities).map(site => [site.id, site.slotsCU])),
    contracts: Object.fromEntries(Object.values(products.commercialContracts ?? {}).map(item => [item.id, { weeklyPriceCents: item.weeklyPriceCents, slaBps: item.slaBps }])),
    assurance: Object.fromEntries(Object.values(products.assuranceContracts ?? {}).map(item => [item.id, structuredClone(item.requirements)])),
    batch: Object.fromEntries(Object.values(products.batchJobs ?? {}).map(job => [job.id, structuredClone(job.terms)])),
    guardrails: Object.fromEntries(Object.values(products.runtimeGuardrails ?? {}).map(item => [item.id, item.checkWorkPerRequest])),
    agents: Object.fromEntries(Object.values(state.slices.agents.jobs ?? {}).map(job => [job.id, job.terms.setupCents])),
    loans: Object.fromEntries(Object.values(company.companies).filter(item => item.loan).map(item => [item.id, structuredClone(item.loan)])),
    projects: Object.fromEntries(Object.values(state.slices.research.projects).map(project => [project.id, project.feeCents])),
  };
}
/** Every record in `after` that was in `before` kept the terms it had. */
function assertKeptTerms(before: ReturnType<typeof storedTerms>, after: ReturnType<typeof storedTerms>, label: string): void {
  for (const [group, records] of Object.entries(before) as [keyof typeof before, Record<string, unknown>][]) {
    for (const [id, terms] of Object.entries(records)) {
      if (!Object.hasOwn(after[group], id)) continue;
      if (group === 'loans') {
        const loan = terms as NonNullable<GameState['slices']['company']['companies'][string]['loan']>, now = after.loans[id]!;
        assert.equal(now.totalRepayableCents, loan.totalRepayableCents, `${label}: loan ${id} keeps its total`);
        assert.equal(now.weeklyPaymentCents, loan.weeklyPaymentCents, `${label}: loan ${id} keeps its instalment`);
      } else assert.deepEqual(after[group][id], terms, `${label}: ${group} ${id} keeps its stored terms`);
    }
  }
}

test('the patched content is itself valid content', () => {
  withBalancePatch(content => assert.deepEqual(validateContent(content), []));
});

test('late saves made before a broad balance patch validate under it and play eight weeks on their stored terms', () => {
  for (const name of SAVES) {
    const state = load(name);
    const before = storedTerms(state), effects = getActiveFacilityRetrofitEffects(state, state.playerCompanyId);
    if (name === LARGEST) for (const group of ['racks', 'retrofits', 'sites', 'contracts', 'assurance', 'batch', 'guardrails', 'agents', 'projects'] as const)
      assert.ok(Object.keys(before[group]).length > 0, `${name} holds ${group} bought before the patch`);
    assert.ok(Object.values(before.racks).some(rack => rack.hardwareId === RETIRED_HARDWARE_ID), name + ' has racks of the hardware the patch retires');
    const guardrails = Object.values(state.slices.products.runtimeGuardrails ?? {}).filter(item => activeRuntimeGuardrail(state, item.productId)?.id === item.id).map(item => item.id);
    withBalancePatch(content => {
      assert.deepEqual(validateState(state, content), [], name + ' validates under the patch');
      // Paid effects still follow what was bought.
      assert.deepEqual(getActiveFacilityRetrofitEffects(state, state.playerCompanyId), effects, name + ': retrofits deliver what was bought');
      for (const id of guardrails) assert.equal(activeRuntimeGuardrail(state, state.slices.products.runtimeGuardrails![id].productId)?.id, id, name + ': a paid guardrail stays active');
      let current = state;
      for (let week = 0; week < WEEKS; week++) current = step(current, content, `${name} week ${current.week + 1}`);
      assertKeptTerms(before, storedTerms(current), name);
    });
    assert.deepEqual(validateState(state), [], name + ' still validates once the tables are back');
  }
});

test('records created after the patch use the patched numbers', () => {
  const state = load(LARGEST);
  withBalancePatch(content => {
    const siteId = Object.values(state.slices.compute.facilities).find(site => site.companyId === state.playerCompanyId && site.status === 'active')?.id ?? 'colocation';
    let next = queue(state, { kind: 'start_research', researchId: ADDED_RESEARCH }, content);
    next = queue(next, { kind: 'order_rack', hardwareId: 'general', location: siteId }, content);
    next = queue(next, { kind: 'accept_customer_brief', briefId: 'compact-efficiency' }, content);
    const racksBefore = new Set(Object.keys(state.slices.compute.racks));
    next = step(next, content, 'new records');
    const project = Object.values(next.slices.research.projects).find(item => item.researchId === ADDED_RESEARCH)!;
    assert.equal(project.feeCents, PATCH.addedResearchFeeCents, 'a new research project pays the patched fee');
    const rack = Object.values(next.slices.compute.racks).find(item => !racksBefore.has(item.id))!;
    assert.equal(rack.usableCU, PATCH.rackCU, 'a new rack has the patched capacity');
    assert.equal(rack.purchaseCents, PATCH.rackCU / U * PATCH.generalPricePerCU, 'a new rack pays the patched hardware price');
    const brief = next.slices.campaign.customerBriefs!['compact-efficiency']!;
    assert.equal(brief.feeCents, PATCH.briefFee(900_000), 'a new brief carries the patched fee');
    for (let week = 0; week < WEEKS; week++) next = step(next, content, `new records week ${next.week + 1}`);
    assert.deepEqual(validateState(next, content), []);
    // A loan offered now uses the patched terms.
    const terms = emergencyLoanTerms(next, content);
    assert.equal(terms.termWeeks, PATCH.loan.termWeeks);
  });
});

test('a routing installation keeps its preset share when the routing policy table changes', () => {
  const state = load('wave4-snapshot.json');
  const route = Object.values(state.slices.products.efficiencyInstalls).find(item => item.kind === 'routing')!;
  const product = state.slices.products.offers[route.productId];
  const before = resolveProductRouting(state, product).secondaryShareBps;
  withBalancePatch(content => {
    assert.deepEqual(validateState(state, content), []);
    assert.equal(resolveProductRouting(state, product).secondaryShareBps, before, 'the installed preset keeps its stored share');
    assert.notEqual(ROUTING_POLICIES.balanced.secondaryShareBps, before, 'the table did change');
  });
});

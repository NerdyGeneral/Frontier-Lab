import { CHALLENGE_SKILLS } from '../content/model-challenges';
import { isModelChallengeSuite } from '../modules/model-challenges';
import { CAMPAIGN_ORIGINS, originStaffId } from '../content/campaign-origins';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { TRAINING_RECIPES } from '../content/wave2-lab';
import { isKnownOrRetired } from '../content/retired-ids';
import { MARKET_SEGMENTS, SEGMENT_BY_ID } from '../content/wave2-market';
import type { DataPacket, GameContent, GameState, RoleAllocation } from '../contracts/types';
import type { LabCancellation, LabJobStatus } from '../contracts/wave1';
import { RESOURCE_SCALE } from '../contracts/types';
import { STAFF_ROLES } from './command-shape';
import { checkedAdd, checkedInteger } from './math';
import { commercialOrganizationCount } from '../modules/business';
import { ADVANCED_DOMAINS, ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { FRONTIER_EVALUATION_SUITE } from '../content/frontier-evaluation';
import { MARKET_HARD_LIMITS } from './wave2-market-validation';
import { assertLabCancellation } from './lab-cancellation-validation';

/** Hard bounds, not balance numbers: the longest onboarding a hire may have, and the most
 * held-out cases one report may hold. */
const ONBOARDING_WEEK_LIMIT = 52;
const REPORT_CASE_LIMIT = 1000;
const fail = (message: string): never => { throw new Error(message); };
const check = (condition: unknown, message: string): void => { if (!condition) fail(message); };
function record(v: unknown, label: string): void { check(!!v && typeof v === 'object' && !Array.isArray(v), label + ' must be a record.'); }
function list(v: unknown, label: string, max = 10000): void { check(Array.isArray(v) && v.length <= max, label + ' is missing or too large.'); }
function note(v: unknown): void { check(typeof v === 'string' && v.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(v), 'Project explanation is invalid.'); }
function id(v: unknown): void { check(typeof v === 'string' && v.length > 0 && v.length <= 160 && !['__proto__', 'prototype', 'constructor'].includes(v), 'Record identifier is invalid.'); }
function bps(v: number): void { checkedInteger(v); check(v <= 10000, 'A score exceeds 100%.'); }
function roleAllocation(v: RoleAllocation, quarter = false): void {
  record(v, 'Role allocation');
  check(Object.keys(v).sort().join() === [...STAFF_ROLES].sort().join(), 'All workforce roles must be present.');
  for (const role of STAFF_ROLES) { checkedInteger(v[role]); if (quarter) check(v[role] % (RESOURCE_SCALE / 4) === 0, 'Staff allocations use quarter FTE increments.'); }
}
function packet(v: DataPacket): void {
  record(v, 'Training evidence'); id(v.id); note(v.name);
  checkedInteger(v.rawUnits); checkedInteger(v.readyUnits); bps(v.qualityBps);
  check(typeof v.prepared === 'boolean' && v.readyUnits <= v.rawUnits && (v.prepared || v.readyUnits === 0), 'Training evidence readiness is inconsistent.');
  record(v.coverageBps, 'Evidence coverage'); for (const k of ['conversation', 'documents', 'coding', 'tools'] as const) bps(v.coverageBps[k]);
  record(v.rights, 'Evidence rights'); for (const k of ['hosted', 'weights', 'feedback'] as const) check(typeof v.rights[k] === 'boolean', 'Evidence rights must be explicit.');
}

/** Cross-slice persistence invariants, checked before and after every transaction. */
export function assertWave1State(state: GameState, content: GameContent): void {
  const { company, compute, models, data, products, markets } = state.slices;
  const ownCompany = (companyId: string) => check(Object.hasOwn(company.companies, companyId), 'Record has an unknown company.');
  const pastWeek = (week: number) => { checkedInteger(week); check(week <= state.week, 'Completed work is from a future week.'); };
  const job = (key: string, value: { id: string; companyId: string; startedWeek: number; status: LabJobStatus; lastProgress: number; lastBottleneck: string;
    completedWeek?: number; cancellation?: LabCancellation }) => {
    check(key === value.id, 'Project identity mismatch.'); ownCompany(value.companyId); pastWeek(value.startedWeek);
    check(['running', 'paused', 'complete', 'cancelled'].includes(value.status), 'Unknown project status.'); checkedInteger(value.lastProgress); note(value.lastBottleneck);
    if (value.status === 'complete') { check(value.completedWeek !== undefined, 'Completed project has no completion week.'); pastWeek(value.completedWeek!); check(value.completedWeek! >= value.startedWeek, 'Project completed before it began.'); }
    else check(value.completedWeek === undefined, 'Unfinished project has a completion week.');
    assertLabCancellation(state, value);
  };
  const meter = (completed: number, required: number) => { checkedInteger(completed); checkedInteger(required); check(required > 0 && completed <= required, 'Project work is outside its required range.'); };
  check(!Object.hasOwn(company, 'passiveWorkforce') || (company.passiveWorkforce === true), 'These workforce campaign rules do not belong to this build.');
  const origin = state.slices.campaign.origin;
  if (origin !== undefined) {
    check(isKnownOrRetired('origins', origin, Object.keys(CAMPAIGN_ORIGINS)), 'Campaign origin is invalid.');
    // The saved seed drives replay; the content default is only one possible
    // opening. New labs also use randomized or caller-supplied base seeds.
    // Retain the origin suffix and the same base-seed bounds as validateContent.
    const suffix = ':' + origin;
    const baseSeed = origin === 'garage' ? state.seed : state.seed.endsWith(suffix) ? state.seed.slice(0, -suffix.length) : '';
    check(baseSeed.trim().length > 0 && baseSeed.length <= 128, 'Campaign origin seed is invalid.');
  }
  // The research the origin granted when the lab was founded; it must still be held.
  const founding = state.slices.campaign.foundingKnowledge;
  list(founding, 'Founding research', 1000); founding.forEach(id);
  check(new Set(founding).size === founding.length && founding.every(researchId => state.slices.research.completedByCompany[state.playerCompanyId]?.includes(researchId)), 'Founding research is missing.');
  record(company.staff, 'Staff'); record(company.founderAssignments, 'Founder assignments'); record(company.lastStaff, 'Staff grants');
  if (company.teamCareers !== undefined) {
    record(company.teamCareers, 'Team experience');
    check(company.passiveWorkforce === true, 'Team experience requires current workforce rules.');
    for (const [role, team] of Object.entries(company.teamCareers)) {
      check(STAFF_ROLES.some(item => item === role), 'Team experience belongs to an unknown role.');
      record(team, 'Team experience');
      checkedInteger(team.productiveWeeks); pastWeek(team.lastProductiveWeek);
      check(team.productiveWeeks >= 1 && team.productiveWeeks <= team.lastProductiveWeek, 'Invalid productive week count.');
      if (team.specialty !== undefined) {
        record(team.specialty, 'Team specialization');
        check(Object.keys(team.specialty).sort().join() === 'path,thresholdWeeks,week', 'Invalid team specialization.');
        pastWeek(team.specialty.week); checkedInteger(team.specialty.thresholdWeeks);
        // The threshold the team met when it chose; counting stops once it has chosen.
        check(team.specialty.thresholdWeeks >= 1 && team.productiveWeeks >= team.specialty.thresholdWeeks && team.specialty.week > team.lastProductiveWeek
          && ['specialist', 'efficient'].includes(team.specialty.path), 'Invalid team specialization.');
      }
    }
  }
  check(Object.keys(company.founderAssignments).sort().join() === Object.keys(company.companies).sort().join(), 'Each company needs founder assignments.');
  for (const [companyId, allocation] of Object.entries(company.founderAssignments)) {
    roleAllocation(allocation, true);
    check(STAFF_ROLES.reduce((s, role) => checkedAdd(s, allocation[role]), 0) <= company.companies[companyId].founderFte && allocation.hardware === 0, 'Founder time is over-allocated.');
  }
  for (const [key, s] of Object.entries(company.staff)) {
    check(key === s.id, 'Employee identity mismatch.'); ownCompany(s.companyId);
    // Research gates are admission rules for a hire; a saved hire is not re-judged.
    check(STAFF_ROLES.includes(s.role), 'Employee role is not available.');
    pastWeek(s.hiredWeek); checkedInteger(s.readyWeek); checkedInteger(s.assignedFte);
    if (s.scenarioStart === true) {
      // Founding employees: the player's are the origin's crew, hired before week 1.
      const foundingEmployee = origin !== undefined && s.id === originStaffId(origin, s.role) && s.hiredWeek === 0;
      check((s.companyId === state.playerCompanyId ? foundingEmployee : Boolean(markets.rivals[s.companyId])) && s.readyWeek === s.hiredWeek, 'Employee onboarding boundary is invalid.');
    } else check(s.readyWeek >= s.hiredWeek && s.readyWeek <= s.hiredWeek + ONBOARDING_WEEK_LIMIT, 'Employee onboarding boundary is invalid.');
    if (s.career !== undefined) {
      const career = s.career;
      check(company.passiveWorkforce === true && s.companyId === state.playerCompanyId && career !== null && typeof career === 'object', 'Invalid employee career record.');
      checkedInteger(career.experience); checkedInteger(career.lastEarned); pastWeek(career.earnedWeek);
      // Experience is earned history: bounded by itself and the weeks worked, not today's rates or ranks.
      check(career.earnedWeek >= Math.max(1, s.readyWeek) && career.lastEarned > 0 && career.lastEarned <= career.experience
        && (career.specialty === undefined || ['depth', 'breadth'].includes(career.specialty)), 'Invalid employee career progression.');
    }
    check(s.assignedFte <= RESOURCE_SCALE && s.assignedFte % (RESOURCE_SCALE / 4) === 0, 'Employee allocation must be 0–1 in quarter FTE increments.');
  }
  for (const [companyId, s] of Object.entries(company.lastStaff)) {
    ownCompany(companyId); roleAllocation(s.capacity); roleAllocation(s.granted);
    if (s.founderOutput !== undefined) {
      check(company.passiveWorkforce && companyId === state.playerCompanyId, 'Automatic founder output requires a passive player company.');
      roleAllocation(s.founderOutput);
      const founder = s.founderOutput;
      check(founder.hardware === 0 && STAFF_ROLES.every(role => founder[role] <= s.granted[role])
        && STAFF_ROLES.reduce((total, role) => checkedAdd(total, founder[role]), 0) <= company.companies[companyId].founderFte,
        'Automatic founder contributions exceed granted work or the weekly budget.');
    }
    for (const role of STAFF_ROLES) check(s.granted[role] <= s.capacity[role], 'Granted staff exceeds shared capacity.');
  }
  for (const f of Object.values(compute.fleets)) {
    note(f.lastBottleneck); checkedInteger(f.lastReservedMemoryMU); list(f.lastGrants, 'Compute grants');
    check(f.lastReservedMemoryMU === f.occupiedMemoryMU, 'Reserved and occupied memory do not reconcile.');
    const ids = new Set<string>();
    for (const g of f.lastGrants) { id(g.requestId); checkedInteger(g.requestedWork); checkedInteger(g.grantedWork); note(g.reason); check(!ids.has(g.requestId) && g.grantedWork <= g.requestedWork, 'Compute grant is duplicated or excessive.'); ids.add(g.requestId); }
  }
  record(data.preparationJobs, 'Preparation jobs');
  for (const [key, p] of Object.entries(data.preparationJobs)) {
    job(key, p); meter(p.completedStaff, p.requiredStaff);
    check(Object.hasOwn(data.packets, p.packetId), 'Preparation has no data packet.');
    if (p.status === 'complete') check(p.completedStaff === p.requiredStaff && data.packets[p.packetId].prepared, 'Completed preparation is missing ready data.');
    if (p.status === 'cancelled') check(p.completedStaff < p.requiredStaff && (!p.sourcePacketId || !data.packets[p.packetId].prepared), 'Cancelled data work cannot produce a ready revision.');
  }
  record(models.trainingRuns, 'Training runs'); record(models.evaluationRuns, 'Evaluation runs'); record(models.reports, 'Evaluation reports');
  for (const [key, r] of Object.entries(models.trainingRuns)) {
    job(key, r); meter(r.completedWork, r.requiredWork); checkedInteger(r.physicalWork); checkedInteger(r.requiredMemory); checkedInteger(r.checkpointWork); id(r.outputModelId);
    check(r.checkpointWork <= r.completedWork && isKnownOrRetired('recipes', r.recipeId, TRAINING_RECIPES.map(recipe => recipe.id)), 'Training checkpoint or recipe is invalid.');
    check(models.versions[r.baseModelId]?.companyId === r.companyId && Object.hasOwn(data.packets, r.packetId), 'Training inputs are missing.');
    packet(r.evidence); check(r.evidence.prepared && r.evidence.readyUnits > 0, 'Training needs prepared evidence.');
    record(r.anchorScores, 'Training anchors'); for (const domain of ['conversation', 'documents', 'coding', 'tools'] as const) bps(r.anchorScores[domain]); bps(r.anchorReliabilityBps);
    if (r.checkpointModelId !== null) check(models.versions[r.checkpointModelId]?.trainingRunId === r.id, 'Training checkpoint belongs to another run.');
    if (r.status === 'complete') check(r.completedWork === r.requiredWork && models.versions[r.outputModelId]?.trainingRunId === r.id, 'Completed training has no output model.');
    if (r.status === 'cancelled') check(!Object.hasOwn(models.versions, r.outputModelId), 'Cancelled training cannot produce a finished model.');
  }
  for (const [key, r] of Object.entries(models.evaluationRuns)) {
    job(key, r); meter(r.completedWork, r.requiredWork); meter(r.completedStaff, r.requiredStaff);
    check(models.versions[r.modelId]?.companyId === r.companyId, 'Evaluation model is missing or belongs to another company.');
    if (r.status === 'complete') check(r.completedWork === r.requiredWork && r.completedStaff === r.requiredStaff && r.reportId !== null && models.reports[r.reportId]?.modelId === r.modelId, 'Completed evaluation has no matching report.');
    else check(r.reportId === null, 'Unfinished evaluation has a report.');
  }
  for (const [key, r] of Object.entries(models.reports)) {
    check(key === r.id && r.heldOut === true, 'Held-out report identity is invalid.'); ownCompany(r.companyId); pastWeek(r.week);
    const m = models.versions[r.modelId]; check(m && m.companyId === r.companyId, 'Evaluation report has no matching model.');
    record(r.capabilityBps, 'Report scores'); for (const domain of ['conversation', 'documents', 'coding', 'tools'] as const) { bps(r.capabilityBps[domain]); check(r.capabilityBps[domain] === m.capabilityBps[domain], 'Evaluation changed a trained score.'); }
    bps(r.reliabilityBps); check(r.reliabilityBps === m.reliabilityBps, 'Report reliability differs from the tested model.');
    // The cases the report was run with; their count is the suite's at that time, bounded here.
    list(r.cases, 'Held-out cases', REPORT_CASE_LIMIT); check(r.cases.length >= 1, 'Evaluation suite is incomplete.');
    const caseIds = new Set<string>();
    const allowedDomains: readonly string[] = isModelChallengeSuite(r.suiteId) || r.suiteId === FRONTIER_EVALUATION_SUITE.id ? CHALLENGE_SKILLS
      : r.suiteId === ADVANCED_EVALUATION_SUITE.id ? ADVANCED_DOMAINS : ['conversation', 'documents', 'coding', 'tools'];
    for (const c of r.cases) { id(c.id); bps(c.difficultyBps); check(!caseIds.has(c.id) && allowedDomains.includes(c.domain) && typeof c.passed === 'boolean', 'Evaluation case is invalid.'); caseIds.add(c.id); }
    check(r.passedCases === r.cases.filter(c => c.passed).length, 'Evaluation case count does not reconcile.');
    // Judged against the Basic Chat gates when the report was written; only capability suites can grant it.
    check(typeof r.basicChatEligible === 'boolean' && (!r.basicChatEligible || isCapabilitySuite(r.suiteId)), 'Basic Chat eligibility does not match its model gates.');
  }
  for (const m of Object.values(models.versions)) {
    if (m.createdWeek !== undefined) pastWeek(m.createdWeek);
    if (m.parentModelId !== undefined) {
      const seen = new Set([m.id]); let next = m.parentModelId;
      while (next) { check(!seen.has(next) && models.versions[next]?.companyId === m.companyId, 'Model lineage has a cycle or missing parent.'); seen.add(next); next = models.versions[next].parentModelId ?? ''; }
    }
    if (m.trainingRunId !== undefined) check(models.trainingRuns[m.trainingRunId]?.companyId === m.companyId, 'Model has no matching training run.');
    if (m.trainingEvidenceId !== undefined) id(m.trainingEvidenceId);
    if (m.evaluationReportId !== undefined) check(models.reports[m.evaluationReportId]?.modelId === m.id, 'Model report is missing.');
  }
  for (const k of ['offers', 'deployments', 'contracts', 'lastUsage'] as const) record(products[k], 'Product ' + k);
  list(products.invoices, 'Invoices', 100);
  for (const [key, p] of Object.entries(products.offers)) {
    check(key === p.id && ['basic-chat','developer-api','business-docs'].includes(p.kind) && ['deploying', 'active', 'paused'].includes(p.status), 'Product identity or status is invalid.'); ownCompany(p.companyId); pastWeek(p.createdWeek); note(p.name);
    check(products.deployments[p.deploymentId]?.productId === p.id && products.contracts[p.contractId]?.productId === p.id, 'Product deployment or contract is missing.');
  }
  check(products.activeIds.slice().sort().join() === Object.values(products.offers).filter(p => p.status === 'active').map(p => p.id).sort().join(), 'Active products do not reconcile.');
  for (const [key, d] of Object.entries(products.deployments)) {
    check(key === d.id && ['building', 'ready', 'active'].includes(d.status), 'Deployment identity or status is invalid.'); ownCompany(d.companyId); pastWeek(d.startedWeek); note(d.lastBottleneck);
    check(products.offers[d.productId]?.deploymentId === d.id && products.offers[d.productId].companyId === d.companyId && models.versions[d.modelId]?.companyId === d.companyId, 'Deployment references are invalid.');
    meter(d.completedStaff, d.requiredStaff);
    if (d.status === 'building') check(d.readyWeek === null && products.offers[d.productId].status === 'deploying', 'Unfinished deployment is already available.');
    else { checkedInteger(d.readyWeek!); check(d.completedStaff === d.requiredStaff && (d.scenarioStart === true ? d.companyId !== state.playerCompanyId && Boolean(markets.rivals[d.companyId]) && d.readyWeek === d.startedWeek : d.readyWeek! > d.startedWeek), 'Deployment completion is invalid.'); check(d.status === 'ready' ? d.readyWeek! > state.week : d.readyWeek! <= state.week, 'Deployment activates at the wrong boundary.'); }
  }
  for (const [key, c] of Object.entries(products.contracts)) {
    check(key === c.id && products.offers[c.productId]?.contractId === c.id && products.offers[c.productId].companyId === c.companyId, 'Contract references are invalid.'); ownCompany(c.companyId); pastWeek(c.effectiveWeek);
    checkedInteger(c.weeklyPriceCents); checkedInteger(c.allowance); bps(c.creditBps);
    // Price and allowance limits are command rules; a saved contract keeps the terms it was set with.
    check(c.weeklyPriceCents >= 1 && c.allowance >= 1, 'Contract terms are outside this build’s limits.');
  }
  for (const [key, u] of Object.entries(products.lastUsage)) {
    check(key === u.productId && Object.hasOwn(products.offers, key), 'Usage product is missing.'); pastWeek(u.week);
    for (const value of [u.paidAccounts, u.trialAccounts, u.requestedWork, u.executedWork, u.paidRequestedWork, u.paidExecutedWork, u.trialRequestedWork, u.trialExecutedWork, u.exchanges, u.grossBillCents, u.creditsCents, u.billedCents]) checkedInteger(value);
    bps(u.fulfillmentBps); bps(u.errorBps); list(u.trialCompletedIds, 'Completed trials'); u.trialCompletedIds.forEach(id);
    check(u.executedWork <= u.requestedWork && u.paidExecutedWork <= u.paidRequestedWork && u.trialExecutedWork <= u.trialRequestedWork && checkedAdd(u.paidRequestedWork, u.trialRequestedWork) === u.requestedWork && checkedAdd(u.paidExecutedWork, u.trialExecutedWork) === u.executedWork, 'Executed usage does not reconcile.');
    check(checkedAdd(u.billedCents, u.creditsCents) === u.grossBillCents, 'Service credits do not reconcile with the bill.');
  }
  const invoiceIds = new Set<string>();
  for (const i of products.invoices) {
    id(i.id); ownCompany(i.companyId); pastWeek(i.week);
    check(!invoiceIds.has(i.id) && products.offers[i.productId]?.contractId === i.contractId && products.offers[i.productId].companyId === i.companyId && company.postedFacts[i.id], 'Invoice is duplicated, unposted, or has invalid references.'); invoiceIds.add(i.id);
    for (const n of [i.accounts, i.grossCents, i.creditsCents, i.amountCents]) checkedInteger(n);
    check(checkedAdd(i.creditsCents, i.amountCents) === i.grossCents, 'Invoice totals do not reconcile.');
    const entry = company.ledger.find(e => e.id === i.id); if (entry) check(entry.kind === 'receipt' && entry.category === 'revenue' && entry.amountCents === i.amountCents, 'Invoice and financial ledger differ.');
  }
  list(markets.trials, 'Trials'); list(markets.cohorts, 'Customer cohorts'); bps(markets.trustBps); note(markets.lastExplanation);
  for (const n of [markets.acquisitionCarry, markets.conversionCarry, markets.churnCarry, markets.reachCarry, markets.nextTrialId, markets.lastGained, markets.lastLost, markets.lastTrialCount]) checkedInteger(n);
  check(markets.nextTrialId >= 1 && markets.acquisitionCarry < 10000 && markets.conversionCarry < 10000 && markets.churnCarry < 10000 && markets.reachCarry < RESOURCE_SCALE, 'Market fractional carries are invalid.');
  // The waitlist only shrinks in play; its authored size may change between builds.
  check(markets.waitlistRemaining <= MARKET_HARD_LIMITS.segmentAccounts, 'The one-time waitlist has grown.');
  const customerIds = new Set<string>();
  for (const c of markets.cohorts) {
    id(c.id); ownCompany(c.companyId); checkedInteger(c.count); checkedInteger(c.activeWeek);
    check(!customerIds.has(c.id) && c.count > 0 && c.activeWeek <= state.week + 1 && products.offers[c.productId]?.contractId === c.contractId && products.offers[c.productId].companyId === c.companyId, 'Customer cohort is invalid.'); customerIds.add(c.id);
  }
  for (const t of markets.trials) {
    id(t.id); ownCompany(t.companyId); pastWeek(t.createdWeek);
    for (const n of [t.count, t.activeWeek, t.expiresWeek, t.workCompleted, t.requiredWork]) checkedInteger(n);
    check(!customerIds.has(t.id) && t.count > 0 && products.offers[t.productId]?.companyId === t.companyId && t.activeWeek === t.createdWeek + 1 && t.expiresWeek === t.activeWeek + 1 && t.expiresWeek > state.week, 'Trial identity or timing is invalid.'); customerIds.add(t.id);
    checkedInteger(t.workPerAccount);
    check(t.workPerAccount > 0 && t.requiredWork === t.count * t.workPerAccount && t.workCompleted < t.workPerAccount, 'Trial work does not reconcile.');
  }
  const customers = markets.cohorts.filter(c => c.companyId === state.playerCompanyId && SEGMENT_BY_ID[c.segmentId ?? 'regular'].market === 'consumer').reduce((sum, c) => checkedAdd(sum, c.count), 0);
  check(markets.payingConsumers === customers, 'The player consumer count is inconsistent.');
  // Acquisition keeps each segment within its authored population; a smaller population later makes customers churn, not the save fail.
  for (const segment of MARKET_SEGMENTS) check(markets.cohorts.filter(c => (c.segmentId ?? 'regular') === segment.id).reduce((n,c) => n+c.count,0) + markets.trials.filter(t => (t.segmentId ?? 'regular') === segment.id).reduce((n,t) => n+t.count,0) + (segment.market === 'business' ? commercialOrganizationCount(state) : 0) <= MARKET_HARD_LIMITS.segmentAccounts, 'The finite segment population is exceeded.');
}

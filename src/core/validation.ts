import { isImmutableCopy } from './canonical';
import { assertRivalDealsState } from './rival-deals-validation';
import { validateCompanyProgressionState } from './company-progression-validation';
import { assertWorkloadEvaluationState } from './workload-evaluation-validation';
import { assertCalibratedRoutingState } from './calibrated-routing-validation';
import { assertSystemsBriefsState } from './systems-brief-validation';
import { validateStrategicVarietyState } from './strategic-variety-validation';
import { assertModelChallengesState } from './model-challenges-validation';
import { assertModelHousekeepingState } from './model-housekeeping-validation';
import { assertMarketDynamicsState } from './market-dynamics-validation';
import { assertDevelopmentPlansState } from './development-plan-validation';
import { assertAdvancedSkillsState } from './advanced-skills-validation';
import { assertModelResearchState } from './model-research-validation';
import type { GameContent, GameState, Rejection } from '../contracts/types';
import { PHASES, SCHEMA_VERSION, SLICE_KEYS } from '../contracts/types';
import { assertCommandShape } from './command-shape';
import { assertWave2InfrastructureState } from './wave2-infrastructure-validation';
import { assertWave2MarketState } from './wave2-market-validation';
import { assertWave2LabState } from './wave2-lab-validation';
import { assertWave1State } from './wave1-validation';
import { assertWave3AgentsState } from './wave3-agents-validation';
import { assertWave3CommerceState } from './wave3-commerce-validation';
import { assertWave4CampaignState } from './wave4-campaign-validation';
import { assertWave4HardwareState } from './wave4-hardware-validation';
import { assertWave4ResearchState } from './wave4-research-validation';
import { assertTechnologyTrials } from './technology-trial-validation';
import { assertPatentState } from './patent-validation';
import { assertWave8RetrofitsState } from './wave8-retrofits-validation';
import { assertWave8RackRelocations } from './wave8-relocation-validation';
import { assertWave8ComputeCosts } from './wave8-costs-validation';
import { assertWave9ReleaseRehearsals } from './wave9-rehearsals-validation';
import { assertWave9PreparedReleases } from './wave9-releases-validation';
import { assertWave10Feedback } from './wave10-feedback-validation';
import { assertWave10FeedbackReviews } from './wave10-feedback-review-validation';
import { assertWave11PolicyReleases } from './wave11-policy-release-validation';
import { assertRuntimeGuardrails } from './wave12-guardrails-validation';
import { assertAssuranceState } from './wave13-assurance-validation';
import { assertBatchState } from './wave14-batch-validation';
import { STUDIO_PLAN_CONFLICT_KINDS } from '../contracts/wave25-studio';
import { assertWave26SyntheticState } from './wave26-synthetic-validation';
import { assertWave27CanaryState } from './wave27-canary-validation';
import { assertWave27ApplianceState } from './wave27-appliance-validation';
import { assertWave28FacilityState } from './wave28-facilities-validation';
import { isModelIdentityFingerprint } from './model-identity';
import { isKnownOrRetired } from '../content/retired-ids';
import { validateStudioExperiments } from './studio-experiments-validation';
import { assertStudioModelExperiments } from './studio-model-experiment-validation';
import { assertStudioCommercialAssignments } from './studio-commercial-validation';
import { assertStudioNativeStores } from '../modules/studio-native-serving';
import { assertFinanceState } from './finance-validation';
import { assertFleetState } from './fleet-validation';
import { assertIndustryState } from './industry-validation';
import { assertSupplyState } from './supply-validation';
import { assertModelServingCosts } from './model-serving-costs-validation';
import { assertWorldState } from './world-validation';
import { assertIndustryFabs } from './industry-fabs-validation';
import { assertSandboxRuns } from './sandbox-validation';
import { assertChipLicenseState } from '../modules/industry-licensing';

function fail(message: string): never { throw new Error(message); }
function integer(v: unknown, label: string, nonnegative = true): void { if (typeof v !== 'number' || !Number.isSafeInteger(v) || (nonnegative && v < 0)) fail(label + ' must be a safe integer in range.'); }
function record(v: unknown, label: string): asserts v is Record<string, unknown> { if (v === null || typeof v !== 'object' || Array.isArray(v)) fail(label + ' must be a record.'); }
function list(v: unknown, label: string, max = 10000): asserts v is unknown[] { if (!Array.isArray(v) || v.length > max) fail(label + ' is missing or too large.'); }
function id(v: unknown, label: string): void { if (typeof v !== 'string' || v.length < 1 || v.length > 160 || ['__proto__', 'constructor', 'prototype'].includes(v)) fail(label + ' is invalid.'); }
function text(v: unknown, label: string, max = 2000): void { if (typeof v !== 'string' || !v.trim() || v.length > max || /[\u0000-\u001f\u007f]/.test(v)) fail(label + ' is invalid.'); }
function choice(v: unknown, options: readonly string[], label: string): void { if (typeof v !== 'string' || !options.includes(v)) fail(label + ' is invalid.'); }
function ids(v: unknown, label: string): void { list(v, label); v.forEach(x => id(x, label)); if (new Set(v).size !== v.length) fail(label + ' contains duplicates.'); }
function scores(v: unknown, label: string): void {
  record(v, label);
  const keys = ['conversation', 'documents', 'coding', 'tools'];
  if (Object.keys(v).sort().join(',') !== [...keys].sort().join(',')) fail(label + ' needs all four capability domains.');
  for (const key of keys) { integer(v[key], label); if ((v[key] as number) > 10000) fail(label + ' exceeds 100%.'); }
}
// Only coordinator-owned frozen plain graphs can reuse recursive validation.
// A result checked further down the tree also satisfies a shallower depth limit.
const checkedDepth = new WeakMap<object, number>();
export function assertSerializableStateValue(v: unknown, depth = 0): void {
  const immutable = depth<=4 && v && typeof v === 'object' && isImmutableCopy(v) ? v : undefined;
  if (immutable && (checkedDepth.get(immutable) ?? -1) >= depth) return;
  if (depth > 30) fail('State nesting is too deep.');
  if (typeof v === 'number') integer(v, 'Stored number', false);
  else if (typeof v === 'string' && v.length > 2000) fail('Stored text is too long.');
  else if (Array.isArray(v)) { if (v.length > 10000) fail('State collection is too large.'); v.forEach(x => assertSerializableStateValue(x, depth + 1)); }
  else if (v && typeof v === 'object') { const keys = Object.keys(v); if (keys.length > 10000) fail('State record is too large.'); for (const k of keys) { id(k, 'Record key'); assertSerializableStateValue((v as Record<string,unknown>)[k], depth + 1); } }
  else if (v === undefined || typeof v === 'function' || typeof v === 'bigint' || typeof v === 'symbol') fail('State contains an unsupported value.');
  if (immutable) checkedDepth.set(immutable, depth);
}
/** The checks validateState applies to one queued command on its own: a legal ID,
 * a future week, a well-formed payload and an integer reservation. Submission runs
 * these directly, so a malformed command is refused even when the full state pass
 * is skipped for a state already known to be valid. */
export function assertQueuedCommand(command: GameState['queuedCommands'][number], week: number): void {
  id(command.id, 'Command ID');
  integer(command.issuedForWeek, 'Command week'); if (command.issuedForWeek <= week) fail('A queued command is already overdue.');
  assertCommandShape(command.payload);
  if (command.reservedCents !== undefined) integer(command.reservedCents, 'Reserved command cost');
  assertSerializableStateValue(command);
}
// A saved crisis or loan keeps the terms it was given. These are hard limits on what any
// version may have granted, not today's terms: changing the terms must not break a save.
const MAX_CRISIS_WEEKS = 52, MAX_LOAN_REPAYMENT_MULTIPLE = 3;
/** The per-area checks validateState runs after the shared ones, in order. Exported so the
 * timing harness (tests/validation-timing.test.ts) can measure each one. */
export const STATE_VALIDATORS: readonly (readonly [string, (state: GameState, content: GameContent) => void])[] = [
  ['assertWave1State', (state, content) => assertWave1State(state, content)],
  ['assertFleetState', assertFleetState],
  ['assertIndustryState', assertIndustryState],
  ['assertSupplyState', assertSupplyState],
  ['assertModelServingCosts', assertModelServingCosts],
  ['assertWorldState', assertWorldState],
  ['assertIndustryFabs', assertIndustryFabs],
  ['assertSandboxRuns', assertSandboxRuns],
  ['assertChipLicenseState', assertChipLicenseState],
  ['assertFinanceState', assertFinanceState],
  ['assertWave2LabState', (state, content) => assertWave2LabState(state, content)],
  ['validateStudioExperiments', state => validateStudioExperiments(state)],
  ['assertStudioModelExperiments', state => assertStudioModelExperiments(state)],
  ['assertStudioCommercialAssignments', state => assertStudioCommercialAssignments(state)],
  ['assertStudioNativeStores', state => assertStudioNativeStores(state)],
  ['assertWorkloadEvaluationState', (state, content) => assertWorkloadEvaluationState(state, content)],
  ['assertAdvancedSkillsState', state => assertAdvancedSkillsState(state)],
  ['assertModelResearchState', state => assertModelResearchState(state)],
  ['assertDevelopmentPlansState', (state, content) => assertDevelopmentPlansState(state, content)],
  ['assertModelChallengesState', (state, content) => assertModelChallengesState(state, content)],
  ['assertModelHousekeepingState', state => assertModelHousekeepingState(state)],
  ['assertMarketDynamicsState', state => assertMarketDynamicsState(state)],
  ['validateStrategicVarietyState', state => validateStrategicVarietyState(state)],
  ['assertRivalDealsState', (state, content) => assertRivalDealsState(state, content)],
  ['assertWave2InfrastructureState', (state, content) => assertWave2InfrastructureState(state, content)],
  ['assertWave2MarketState', (state, content) => assertWave2MarketState(state, content)],
  ['assertWave3AgentsState', (state, content) => assertWave3AgentsState(state, content)],
  ['assertWave3CommerceState', (state, content) => assertWave3CommerceState(state, content)],
  ['assertWave4CampaignState', (state, content) => assertWave4CampaignState(state, content)],
  ['assertSystemsBriefsState', state => assertSystemsBriefsState(state)],
  ['validateCompanyProgressionState', (state, content) => validateCompanyProgressionState(state, content)],
  ['assertWave4HardwareState', (state, content) => assertWave4HardwareState(state, content)],
  ['assertWave4ResearchState', (state, content) => assertWave4ResearchState(state, content)],
  ['assertTechnologyTrials', (state, content) => assertTechnologyTrials(state, content)],
  ['assertPatentState', (state, content) => assertPatentState(state, content)],
  ['assertCalibratedRoutingState', state => assertCalibratedRoutingState(state)],
  ['assertWave8RetrofitsState', (state, content) => assertWave8RetrofitsState(state, content)],
  ['assertWave28FacilityState', (state, content) => assertWave28FacilityState(state, content)],
  ['assertWave8RackRelocations', (state, content) => assertWave8RackRelocations(state, content)],
  ['assertWave8ComputeCosts', (state, content) => assertWave8ComputeCosts(state, content)],
  ['assertWave9ReleaseRehearsals', (state, content) => assertWave9ReleaseRehearsals(state, content)],
  ['assertWave9PreparedReleases', (state, content) => assertWave9PreparedReleases(state, content)],
  ['assertWave10Feedback', (state, content) => assertWave10Feedback(state, content)],
  ['assertWave10FeedbackReviews', (state, content) => assertWave10FeedbackReviews(state, content)],
  ['assertWave11PolicyReleases', state => assertWave11PolicyReleases(state)],
  ['assertRuntimeGuardrails', (state, content) => assertRuntimeGuardrails(state, content)],
  ['assertAssuranceState', (state, content) => assertAssuranceState(state, content)],
  ['assertBatchState', (state, content) => assertBatchState(state, content)],
  ['assertWave26SyntheticState', (state, content) => assertWave26SyntheticState(state, content)],
  ['assertWave27CanaryState', (state, content) => assertWave27CanaryState(state, content)],
  ['assertWave27ApplianceState', (state, content) => assertWave27ApplianceState(state, content)],
];
const STATE_KEYS = new Set(['schemaVersion', 'contentVersion', 'buildVersion', 'revision', 'week', 'nextId', 'seed', 'playerCompanyId', 'slices', 'queuedCommands', 'commandReceipts', 'scheduled', 'journal', 'lastTick']);
export function validateState(state: GameState, content: GameContent): Rejection[] {
  try {
    record(state, 'State'); assertSerializableStateValue(state);
    if (state.schemaVersion !== SCHEMA_VERSION || state.contentVersion !== content.version) return [{ code: 'INVALID_VERSION', message: 'This snapshot uses an unsupported schema or content version.' }];
    integer(state.week, 'Week'); integer(state.revision, 'Revision'); integer(state.nextId, 'ID counter');
    if (state.nextId < 1 || state.week > 1000000) fail('Week or ID counter is outside supported limits.');
    id(state.playerCompanyId, 'Player company'); id(state.seed, 'Seed'); id(state.buildVersion, 'Build version');
    for (const key of Object.keys(state)) if (!STATE_KEYS.has(key)) fail('The save holds a record this version does not know: ' + key.slice(0, 40) + '.');
    record(state.slices, 'Domain slices');
    if (Object.keys(state.slices).length !== SLICE_KEYS.length || !SLICE_KEYS.every(key => Object.hasOwn(state.slices, key))) fail('Domain slices are missing or unknown.');
    for (const key of SLICE_KEYS) record(state.slices[key], key);
    const cs = state.slices.company; record(cs.companies, 'Companies'); record(cs.postedFacts, 'Posted facts'); list(cs.ledger, 'Ledger', 200);
    if (!Object.hasOwn(cs.companies, state.playerCompanyId)) fail('Player company does not exist.');
    for (const [key, c] of Object.entries(cs.companies)) {
      if (c.id !== key) fail('Company identity is invalid.'); text(c.name, 'Company name', 48);
      for (const v of [c.cashCents, c.arrearsCents, c.founderFte, c.activeStaff, c.earnedRevenueCents, c.totalOperatingExpenseCents]) integer(v, 'Company value');
      integer(c.founderOwnershipBps, 'Ownership'); if (c.founderOwnershipBps > 10000) fail('Ownership exceeds 100%.');
      record(c.lastWeek, 'Weekly totals'); integer(c.lastWeek.revenueCents, 'Weekly revenue'); integer(c.lastWeek.operatingExpenseCents, 'Weekly expense'); integer(c.lastWeek.cashChangeCents, 'Cash change', false);
      if (c.crisis !== undefined) {
        record(c.crisis, 'Cash crisis'); integer(c.crisis.sinceWeek, 'Crisis week'); integer(c.crisis.deadlineWeek, 'Crisis deadline');
        if (c.arrearsCents <= 0 || c.crisis.sinceWeek > state.week || c.crisis.deadlineWeek <= c.crisis.sinceWeek || c.crisis.deadlineWeek > c.crisis.sinceWeek + MAX_CRISIS_WEEKS) fail('Cash crisis record is invalid.');
      }
      if (c.bankruptWeek !== undefined) {
        integer(c.bankruptWeek, 'Bankruptcy week');
        if (c.arrearsCents <= 0 || !c.crisis || c.bankruptWeek > state.week || c.bankruptWeek < c.crisis.deadlineWeek) fail('Bankruptcy record is invalid.');
      }
      if (c.loan !== undefined) {
        record(c.loan, 'Emergency loan');
        for (const v of [c.loan.takenWeek, c.loan.principalCents, c.loan.weeklyPaymentCents, c.loan.remainingCents, c.loan.totalRepayableCents]) integer(v, 'Emergency loan value');
        if (c.loan.takenWeek > state.week || c.loan.remainingCents <= 0 || c.loan.weeklyPaymentCents <= 0
          || c.loan.principalCents <= 0 || c.loan.remainingCents > c.loan.totalRepayableCents
          || c.loan.totalRepayableCents > c.loan.principalCents * MAX_LOAN_REPAYMENT_MULTIPLE) fail('Emergency loan record is invalid.');
      }
    }
    for (const [key, v] of Object.entries(cs.postedFacts)) { id(key, 'Fact ID'); if (v !== true) fail('Invalid fact receipt.'); }
    const ledgerIds = new Set<string>();
    for (const e of cs.ledger) {
      id(e.id, 'Ledger ID'); id(e.sourceId, 'Ledger source'); text(e.label, 'Ledger label');
      if (!Object.hasOwn(cs.companies, e.companyId) || !Object.hasOwn(cs.postedFacts, e.id) || ledgerIds.has(e.id)) fail('Ledger reference is invalid.'); ledgerIds.add(e.id);
      choice(e.kind, ['expense', 'receipt'], 'Ledger kind'); choice(e.category, ['rent', 'overhead', 'operating', 'revenue', 'capital', 'financing'], 'Ledger category');
      for (const n of [e.amountCents, e.paidCents, e.unpaidCents, e.week]) integer(n, 'Ledger quantity');
      if (e.paidCents + e.unpaidCents !== e.amountCents || e.week > state.week || (e.kind === 'receipt' && e.unpaidCents !== 0)) fail('Ledger payment does not reconcile.');
    }
    record(state.slices.compute.fleets, 'Fleets');
    if (Object.keys(state.slices.compute.fleets).sort().join(',') !== Object.keys(cs.companies).sort().join(',')) fail('Fleet and company records do not match.');
    for (const key of Object.keys(cs.companies)) {
      const f = state.slices.compute.fleets[key]; if (!f || f.companyId !== key) fail('Each company needs its fleet record.');
      for (const n of [f.cloudCU, f.ownedCU, f.memoryMU, f.occupiedMemoryMU, f.reservedCU]) integer(n, 'Fleet quantity');
      record(f.allocation, 'Allocation'); record(f.lastWork, 'Executed work');
      for (const k of ['serving', 'development', 'research'] as const) { integer(f.allocation[k], 'Allocation'); integer(f.lastWork[k], 'Executed work'); }
      integer(f.lastOperationsWork, 'Operations work');
      if (f.lastOperationsWork > f.lastWork.serving) fail('Operations work exceeds executed serving work.');
      const total = f.cloudCU + f.ownedCU;
      if (!Number.isSafeInteger(total) || f.allocation.serving + f.allocation.development + f.allocation.research > total || f.reservedCU > total || f.occupiedMemoryMU > f.memoryMU) fail('Fleet resources are over-allocated.');
      if (f.lastWork.serving + f.lastWork.development + f.lastWork.research > total) fail('Executed work exceeds physical capacity.');
      ids(f.deliveredEquipmentIds, 'Delivered equipment'); record(f.inventory, 'Equipment inventory');
      if (new Set(f.deliveredEquipmentIds).size !== f.deliveredEquipmentIds.length) fail('Duplicate delivery receipt.');
      for (const [eid, stock] of Object.entries(f.inventory)) { id(eid, 'Equipment ID'); if (!f.deliveredEquipmentIds.includes(eid)) fail('Inventory has no delivery receipt.'); integer(stock.cu, 'Inventory CU'); integer(stock.memoryMU, 'Inventory memory'); integer(stock.arrivedWeek, 'Arrival week'); if (stock.arrivedWeek > state.week) fail('Equipment has not arrived yet.'); }
    }
    record(state.slices.models.versions, 'Models');
    for (const [key, m] of Object.entries(state.slices.models.versions)) {
      if (m.id !== key || !Object.hasOwn(cs.companies, m.companyId) || !['checkpoint', 'evaluated', 'released'].includes(m.status)) fail('Model identity or status is invalid.');
      if (Object.hasOwn(m, 'archived') && m.archived !== true) fail('Model archive state is invalid.');
      if (Object.hasOwn(m, 'offline') && m.offline !== true) fail('Model operating state is invalid.');
      text(m.name, 'Model name'); text(m.source, 'Model source'); choice(m.family, ['edge', 'compact', 'medium', 'large', 'frontier'], 'Model family'); choice(m.architecture, ['dense', 'sparse'], 'Model architecture');
      scores(m.capabilityBps, 'Model capabilities'); integer(m.reliabilityBps, 'Model reliability'); if (m.reliabilityBps > 10000) fail('Model reliability exceeds its scale.');
      integer(m.residentMU, 'Model memory');
      if (!isModelIdentityFingerprint(m.identityFingerprint)) fail('Model identity fingerprint is missing or invalid.');
    }
    record(state.slices.data.packets, 'Data packets');
    for (const [key, d] of Object.entries(state.slices.data.packets)) {
      if (d.id !== key) fail('Data identity mismatch.'); text(d.name, 'Data name'); integer(d.rawUnits, 'Raw data'); integer(d.readyUnits, 'Prepared data');
      if (typeof d.prepared !== 'boolean' || d.readyUnits > d.rawUnits || (!d.prepared && d.readyUnits > 0)) fail('Data readiness is inconsistent.');
      scores(d.coverageBps, 'Data coverage'); integer(d.qualityBps, 'Data quality'); if (d.qualityBps > 10000) fail('Data quality exceeds 100%.');
      record(d.rights, 'Data rights'); for (const key of ['hosted', 'weights', 'feedback'] as const) if (typeof d.rights[key] !== 'boolean') fail('Data rights must be explicit.');
    }
    ids(state.slices.research.completed, 'Completed research'); ids(state.slices.research.active, 'Research projects');
    const researchIds = new Set(content.research.map(r => r.id));
    if ([...state.slices.research.completed, ...state.slices.research.active].some(r => !isKnownOrRetired('research', r, researchIds))) fail('Research reference is unknown.');
    ids(state.slices.products.activeIds, 'Product IDs'); ids(state.slices.agents.activeJobIds, 'Agent IDs'); ids(state.slices.markets.activeRivalIds, 'Rival IDs');
    integer(state.slices.markets.payingConsumers, 'Paying customers'); integer(state.slices.markets.waitlistRemaining, 'Waitlist');
    ids(state.slices.campaign.milestones, 'Milestones'); record(state.slices.campaign.endingStreaks, 'Ending streaks'); for (const key of ['frontier', 'platform', 'specialist'] as const) integer(state.slices.campaign.endingStreaks[key], 'Ending streak');
    list(state.queuedCommands, 'Command queue', 128); record(state.commandReceipts, 'Command receipts');
    const queuedIds = new Set<string>();
    for (const cmd of state.queuedCommands) {
      id(cmd.id, 'Command ID'); if (!Object.hasOwn(cs.companies, cmd.companyId) || queuedIds.has(cmd.id) || Object.hasOwn(state.commandReceipts, cmd.id)) fail('Duplicate or invalid queued command.'); queuedIds.add(cmd.id);
      integer(cmd.issuedForWeek, 'Command week'); if (cmd.issuedForWeek <= state.week) fail('A queued command is already overdue.');
      assertCommandShape(cmd.payload, true);
      if (cmd.reservedCents !== undefined) integer(cmd.reservedCents, 'Reserved command cost');
    }
    for (const plan of state.queuedCommands.filter(command => command.payload.kind === 'apply_studio_plan')) {
      if (state.queuedCommands.some(command => command.id !== plan.id && command.companyId === plan.companyId
        && STUDIO_PLAN_CONFLICT_KINDS.includes(command.payload.kind))) fail('A queued Studio plan conflicts with another staffing or compute change.');
    }
    for (const [key, receipt] of Object.entries(state.commandReceipts)) {
      if (key !== receipt.id || !['accepted', 'rejected'].includes(receipt.status)) fail('Command receipt is invalid.'); integer(receipt.week, 'Receipt week'); if (receipt.week > state.week) fail('Receipt is from a future week.');
      if (receipt.status === 'rejected') { record(receipt.reason, 'Command rejection'); text(receipt.reason.code, 'Rejection code'); text(receipt.reason.message, 'Rejection message'); }
    }
    list(state.scheduled, 'Scheduled work'); const scheduleIds = new Set<string>();
    for (const s of state.scheduled) { id(s.id, 'Schedule ID'); id(s.targetId, 'Schedule target'); if (!cs.companies[s.companyId] || scheduleIds.has(s.id)) fail('Schedule reference is invalid.'); scheduleIds.add(s.id); integer(s.dueWeek, 'Due week'); if (s.dueWeek <= state.week) fail('Scheduled item is overdue.'); if (!['equipment_delivery', 'model_release'].includes(s.kind)) fail('Unknown scheduled item.'); if (s.kind === 'model_release' && (!Object.hasOwn(state.slices.models.versions, s.targetId) || state.slices.models.versions[s.targetId].companyId !== s.companyId)) fail('Model release must belong to the scheduled company.'); if (s.kind === 'equipment_delivery') { integer(s.quantityCU, 'Delivery CU'); integer(s.memoryMU, 'Delivery memory'); } }
    list(state.journal, 'Journal', 120); for (const j of state.journal) { id(j.id, 'Journal ID'); integer(j.week, 'Journal week'); text(j.message, 'Journal message'); choice(j.category, ['system', 'command', 'finance', 'delivery', 'project', 'market'], 'Journal category'); if (j.week > state.week) fail('Journal entry is from a future week.'); }
    if (state.lastTick !== null) {
      const t = state.lastTick; record(t, 'Last weekly report'); integer(t.week, 'Report week');
      if (t.week !== state.week) fail('Last weekly report has the wrong week.');
      for (const value of [t.chargedCents, t.receivedCents, t.scheduledCount]) integer(value, 'Report quantity');
      list(t.phases, 'Weekly phases', 7);
      if (t.phases.length !== PHASES.length) fail('Weekly report needs all seven phases.');
      for (let index = 0; index < PHASES.length; index++) { const phase = t.phases[index]; if (phase.phase !== PHASES[index]) fail('Weekly phase order is invalid.'); integer(phase.facts, 'Phase facts'); integer(phase.events, 'Phase events'); }
    } else if (state.week > 0) fail('A settled week needs its report.');
    for (const [, check] of STATE_VALIDATORS) check(state, content);
    return [];
  } catch (e) { return [{ code: 'INVALID_STATE', message: e instanceof Error ? e.message : 'The snapshot is not valid.' }]; }
}

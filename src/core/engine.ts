import { queueSupply } from '../modules/supplier-agreements';
import { settleTransitions, recordQuarter } from '../modules/company-strategy';
import { enterVacantMarket } from './wave2-state';
import { advanceSiteBuilds, cancelPendingSiteStep, siteRackProgress, siteSpendingBlock } from '../modules/site-build';
import { isRentalReturn } from '../modules/capacity-protection';
import { planCapacity } from '../modules/operating-rules';
import { initializeMarketOpportunities } from '../modules/market-opportunities';
import { withCurrentStudioTrainingPayload } from '../modules/model-design';
import { advanceDevelopmentPlans, developmentPlanForCommand, developmentStageAdmission } from '../modules/development-plans';
import { advanceSlotAutomation } from '../modules/slot-automation';
import { archivedModelAdmission } from '../modules/model-library';
import { modelOperationAdmission } from '../modules/model-operations';
import { PHASES, RESOURCE_SCALE, SCHEMA_VERSION, SLICE_KEYS } from '../contracts/types';
import type { CommandPayload, CommandQuote, DiagnosticResult, DomainModule, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Phase, PhaseRecord, PreviewResult, Rejection, ResourceFrame, SliceKey, SubmitResult, TickResult } from '../contracts/types';
import { initializeOrigin } from './campaign-origins';
import { initializeCompanyProgression } from '../modules/progression-state';
import type { CampaignOrigin } from '../contracts/wave4-campaign';
import { initializeWave2Fields } from './wave2-state';
import { withPassiveWorkforce } from '../modules/workforce';
import { emptyCompanyFinance } from '../contracts/finance';
import { emptyFleetSlice } from '../modules/fleet';
import { emptyIndustrySlice } from '../modules/industry-state';
import { createInitialWorld } from '../modules/world-state';
import { CONTENT } from '../content/catalog';
import { validateContent } from '../content/validate';
import { copySettlement, adoptSlice, canonicalStateHash, cloneFrozenPlain, freezeDeep, canonicalEqual } from './canonical';
import { createDefaultModules } from './foundation-modules';
import { checkedAdd, checkedInteger, mulDiv } from './math';
import { isConditionalLoanPayoff, settledLoanFacts } from './finance';
import { COMMAND_KINDS, assertCommandShape } from './command-shape';
import { STUDIO_PLAN_CONFLICT_KINDS } from '../contracts/wave25-studio';
import { getKnownWeeklyBaseCost, getWeeklyBaseCost, reservedCash } from './selectors';
import { drawOnce } from './random';
import { knownValid, rememberValid, strictEngine } from './engine-mode';
import { BANKRUPT_MESSAGE, CRISIS_COMMAND_MESSAGE, crisisAllows, inCashCrisis, isBankrupt } from './cash-crisis';
import { canReuseReadSnapshot, createReadSnapshot } from './read-snapshot';
import { collectResourceResult } from './resources';
import { assertQueuedCommand, assertSerializableStateValue, validateState as validateStateAgainst } from './validation';
import { stampModelIdentity } from './model-identity';
import { evaluationBatchMembers, queuedEvaluationInBatch } from './evaluation-batch';
import { advanceAutoEvaluations } from './standard-evaluation';
import { advanceSafeRollouts } from './safe-rollout';
import { defaultHousekeepingSettings } from '../modules/model-housekeeping';
import { evaluationSuite } from '../modules/lab-evaluation';
import { isCapacityChange, projectQueuedCompute } from '../modules/compute-allocation-fit';

class EngineError extends Error { code: Rejection['code']; constructor(code: Rejection['code'], message: string) { super(message); this.code = code; } }
const reason = (e: unknown): Rejection => ({ code: e instanceof EngineError ? e.code : 'INVARIANT_FAILED', message: e instanceof Error ? e.message : 'The weekly step could not be completed.' });
export function validateState(state: GameState, content: GameContent = CONTENT): Rejection[] { return validateStateAgainst(state, content); }
/** Choices a player makes when starting a lab from the interface. Tests and tools that omit them get the content defaults. */
export interface NewLabOptions {
  /** Write the player's model housekeeping at creation with automatic evaluation and automatic archive on
   * (the weekly cap stays at its default). Older saves and labs created without this keep both off. */
  housekeepingOn?: boolean;
}
export function createInitialState(content: GameContent = CONTENT, origin: CampaignOrigin = 'garage', options: NewLabOptions = {}): GameState {
  const errors = validateContent(content); if (errors.length) throw new EngineError('INVALID_CONTENT', errors.join(' '));
  const o = content.opening;
  const state: GameState = {
    schemaVersion: SCHEMA_VERSION, contentVersion: content.version, buildVersion: content.buildVersion,
    revision: 0, week: 0, nextId: 2, seed: o.seed, playerCompanyId: o.companyId,
    slices: {
      company: { companies: { [o.companyId]: { id: o.companyId, name: o.companyName, cashCents: o.cashCents, arrearsCents: 0, founderOwnershipBps: 10000, founderFte: RESOURCE_SCALE, activeStaff: 0, earnedRevenueCents: 0, totalOperatingExpenseCents: 0, finance: emptyCompanyFinance(), lastWeek: { revenueCents: 0, operatingExpenseCents: 0, cashChangeCents: 0 } } }, ledger: [], postedFacts: {}, staff: {}, founderAssignments: { [o.companyId]: { research: 0, ml: 0, data: RESOURCE_SCALE, infrastructure: 0, commercial: 0, hardware: 0 } }, lastStaff: {} },
      compute: { fleets: { [o.companyId]: { companyId: o.companyId, cloudCU: o.cloudCU, ownedCU: 0, memoryMU: o.memoryMU, occupiedMemoryMU: 0, allocation: structuredClone(o.allocation), lastWork: { serving: 0, development: 0, research: 0 }, lastOperationsWork: 0, reservedCU: 0, deliveredEquipmentIds: [], inventory: {}, lastBottleneck: '', lastReservedMemoryMU: 0, lastGrants: [], variableCostCarry: 0 } }, racks: {}, facilities: {}, chipDesigns: {}, chipBatches: {}, fabricProjects: {}, servingHistory: {} },
      fleet: emptyFleetSlice(),
      industry: emptyIndustrySlice(o.seed, 0),
      world: createInitialWorld(o.companyId),
      models: { versions: { [content.seedModel.id]: stampModelIdentity(structuredClone(content.seedModel)) }, trainingRuns: {}, evaluationRuns: {}, reports: {}, applicationRuns: {}, characterTests: {}, studioModelExperiments: {}, sandboxRuns: {}, developmentPlans: {}, developmentPlanArchive: {}, housekeeping: {}, autoEvaluations: {} },
      data: { packets: { [content.starterData.id]: structuredClone(content.starterData) }, preparationJobs: {}, operationalLogs: {} },
      research: { completed: [], active: [], completedByCompany: {}, projects: {}, systemRollouts: {}, legacyAssistants: {}, legacyAssistantCommands: {}, experiments: {}, trials: {}, technologyTrials: {}, patents: {}, patentLicences: {} }, products: { activeIds: [], offers: {}, deployments: {}, contracts: {}, lastUsage: {}, invoices: [], retrievalInstalls: {}, commercialContracts: {}, commercialInvoices: [], efficiencyInstalls: {}, studioNativeStores: {} },
      markets: { companyTrustBps: {}, carries: {}, shopperCarry: {}, rivals: {}, returnedNextWeek: {}, payingConsumers: 0, waitlistRemaining: o.waitlist, activeRivalIds: [], trials: [], cohorts: [], trustBps: 5000, acquisitionCarry: 0, conversionCarry: 0, churnCarry: 0, reachCarry: 0, nextTrialId: 1, lastGained: 0, lastLost: 0, lastTrialCount: 0, lastExplanation: 'A one-time waitlist is ready when Basic Chat launches.' }, agents: { activeJobIds: [], jobs: {}, actionReceipts: {}, invoices: [], claims: {}, totalsByCompany: {} },
      campaign: { milestones: ['company-founded'], endingStreaks: { frontier: 0, platform: 0, specialist: 0 }, history: [], endings: {}, foundingKnowledge: [] },
    },
    queuedCommands: [], commandReceipts: {}, scheduled: [], journal: [{ id: 'event-1', week: 0, category: 'system', message: 'Company founded. Seed 0 is ready for inspection. The lab clock is paused.' }], lastTick: null,
  };
  initializeWave2Fields(state, content);
  state.slices.world = createInitialWorld(state.playerCompanyId, Object.keys(state.slices.company.companies));
  initializeOrigin(state, origin);
  initializeCompanyProgression(state);
  initializeMarketOpportunities(state);
  if (options.housekeepingOn) state.slices.models.housekeeping[state.playerCompanyId] = { ...defaultHousekeepingSettings(), autoEvaluate: true, autoArchive: true };
  const invalid = validateState(state, content); if (invalid.length) throw new EngineError('INVALID_CONTENT', invalid[0].message);
  return withPassiveWorkforce(state);
}
function checkModules(modules: readonly DomainModule[]): void {
  const ids = new Set<string>(), owners = new Map<string, string>(), commandOwners = new Set<string>();
  for (const m of modules) {
    if (!m.id || m.id.length > 80 || ids.has(m.id)) throw new EngineError('DUPLICATE_MODULE', 'Module IDs must be unique and at most 80 characters.'); ids.add(m.id);
    for (const slice of m.owns) { if (!SLICE_KEYS.includes(slice) || owners.has(slice)) throw new EngineError('DUPLICATE_MODULE', `${slice} has an invalid or duplicate state owner.`); owners.set(slice, m.id); }
    for (const kind of m.commandKinds ?? []) {
      if (commandOwners.has(kind)) throw new EngineError('DUPLICATE_MODULE', `${kind} already has a command owner.`);
      // A kind with no shape check in COMMAND_KINDS could never be submitted; refuse the module.
      if (!COMMAND_KINDS.includes(kind)) throw new EngineError('INVALID_COMMAND', `${kind} has no command shape check.`);
      commandOwners.add(kind);
    }
    if (m.grantResources && !m.owns.some(slice => slice === 'company' || slice === 'compute' || slice === 'industry'))
      throw new EngineError('FOREIGN_SLICE_WRITE', 'Only company, compute and industry owners may provide resource grants.');
  }
}
function validatePayload(payload: CommandPayload): Rejection | undefined {
  if (!payload || typeof payload !== 'object' || !COMMAND_KINDS.includes(payload.kind)) return { code: 'INVALID_COMMAND', message: 'This command is not available.' };
  if (payload.kind === 'expand_lab' || payload.kind === 'buy_materials' || payload.kind === 'dispatch_freight') {
    try { assertCommandShape(payload); }
    catch (error) { return { code: 'INVALID_COMMAND', message: reason(error).message }; }
  }
}
function commandQuote(state: Readonly<GameState>, command: GameCommand, content: GameContent, modules: readonly DomainModule[]): CommandQuote {
  const owner = modules.find(m => m.commandKinds?.includes(command.payload.kind));
  const quote = owner?.quoteCommand?.(state, command, content) ?? { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: 'This change takes effect at the next weekly boundary.' };
  checkedInteger(quote.upfrontCostCents, 'Upfront quote'); checkedInteger(quote.weeklyCostDeltaCents, 'Recurring quote', false);
  return quote;
}
interface EvaluationBatchMember {
  command: GameCommand;
  quote: CommandQuote;
}

interface CommandAssessment {
  rejection?: Rejection;
  quote?: CommandQuote;
  evaluationBatch?: readonly EvaluationBatchMember[];
}
const copyCommandState = (state: GameState) => freezeDeep(structuredClone(state));
function assessCommand(state: GameState, command: GameCommand, content: GameContent, modules: readonly DomainModule[],
  availableCash?: number, pendingDue?: readonly GameCommand[], readState = copyCommandState, reusableSnapshot?: Readonly<GameState>): CommandAssessment {
  const rejected = (rejection: Rejection): CommandAssessment => ({ rejection });
  const malformed = validatePayload(command.payload); if (malformed) return rejected(malformed);
  const planAdmission = developmentStageAdmission(state, command, content, availableCash, pendingDue); if (planAdmission) return rejected(planAdmission);
  if (!Object.hasOwn(state.slices.company.companies, command.companyId)) return rejected({ code: 'UNKNOWN_COMPANY', message: 'The company does not exist.' });
  const record = state.slices.company.companies[command.companyId];
  const order=command.payload;
  if((order.kind==='deploy_product'||order.kind==='start_research') && order.idleCU){
    const f=state.slices.compute.fleets[command.companyId], a=f.allocation;
    const changes=[...state.queuedCommands,...(pendingDue??[])].filter(c=>c.id!==command.id&&c.companyId===command.companyId);
    if(changes.some(c=>isCapacityChange(c)||c.payload.kind==='allocate_compute'||c.payload.kind==='apply_studio_plan'||('idleCU' in c.payload&&c.payload.idleCU)))
      return rejected({code:'NOT_READY',message:'Wait for the pending compute change before assigning idle capacity.'});
    if((order.kind==='start_research'&&a.research) || f.cloudCU+f.ownedCU-a.development-a.serving-a.research < order.idleCU*RESOURCE_SCALE)
      return rejected({code:'NOT_READY',message:'Free unassigned compute first. No active work will be moved.'});
  }
  if (isBankrupt(record)) return rejected({ code: 'BANKRUPT', message: BANKRUPT_MESSAGE });
  // Every company, player or rival, keeps acting through a cash crisis, but only to cut
  // costs or raise cash. Unpaid bills outside a crisis mean bankruptcy, refused above.
  const crisis = inCashCrisis(state, command.companyId);
  if (record.arrearsCents > 0 && !crisis) return rejected({ code: 'ARREARS', message: 'The company has unpaid bills and its operations are suspended.' });
  if (crisis && !crisisAllows(command.payload, state, command.companyId)) return rejected({ code: 'ARREARS', message: CRISIS_COMMAND_MESSAGE });
  const archivedModel = archivedModelAdmission(state, command, pendingDue); if (archivedModel) return rejected(archivedModel);
  const offlineModel = modelOperationAdmission(state, command); if (offlineModel) return rejected(offlineModel);
  if (STUDIO_PLAN_CONFLICT_KINDS.includes(command.payload.kind)) {
    const conflict = state.queuedCommands.some(other => other.id !== command.id && other.companyId === command.companyId
      && STUDIO_PLAN_CONFLICT_KINDS.includes(other.payload.kind)
      && (command.payload.kind === 'apply_studio_plan' || other.payload.kind === 'apply_studio_plan'));
    if (conflict) return rejected({ code: 'ALREADY_ACTIVE', message: 'Settle the queued staffing or compute changes before applying another Studio plan. Existing changes are not replaced.' });
  }
  if (command.payload.kind === 'apply_studio_plan') {
    const staged = stageStudioPlan(state, command, content, modules, availableCash);
    return { rejection: staged.rejection, quote: staged.quote };
  }
  if (command.payload.kind === 'queue_model_evaluations') {
    return assessEvaluationBatch(state, command, content, modules, availableCash, pendingDue, readState);
  }
  if (queuedEvaluationInBatch(command, state.queuedCommands)) {
    return rejected({ code: 'ALREADY_ACTIVE', message: 'This model already has this test queued in an evaluation batch.' });
  }
  const owner = modules.find(m => m.commandKinds?.includes(command.payload.kind));
  if (!owner?.applyCommand) return rejected({ code: 'INVALID_COMMAND', message: 'This action has no registered implementation.' });
  // One immutable read view and one checked quote per assessment. This is never
  // retained across public calls; every submission still revalidates admission.
  // At the weekly boundary the due commands have left the queue. An allocation change
  // still sees the capacity changes due after it this week, as it did when queued.
  const pendingCapacity = command.payload.kind === 'allocate_compute' && !reusableSnapshot
    ? (pendingDue ?? []).filter(other => other.companyId === command.companyId && isCapacityChange(other)) : [];
  const snapshot = reusableSnapshot ?? readState(pendingCapacity.length ? { ...state, queuedCommands: [...state.queuedCommands, ...pendingCapacity] } : state);
  const reusable = reusableSnapshot !== undefined || canReuseReadSnapshot(snapshot);
  const rejection = owner.validateCommand?.(snapshot, structuredClone(command), content);
  if (rejection) return rejected(rejection);
  const quote = commandQuote(reusable ? snapshot : readState(state), command, content, modules);
  const authorizedStage = developmentPlanForCommand(state, command.id)?.steps.find(step => step.commandId === command.id);
  if (authorizedStage && authorizedStage.feeCents !== quote.upfrontCostCents) return rejected({ code: 'NOT_READY', message: 'The stage fee changed after scheduling. Review the plan limits and resume to use the new quote.' });
  const available = availableCash ?? state.slices.company.companies[command.companyId].cashCents - reservedCash(state, command.companyId);
  if (command.id.startsWith('site-auto-') && command.issuedForWeek === state.week) {
    const site = Object.values(state.slices.compute.facilities).find(site => site.autoBuild?.pending === command.id);
    const build = site?.autoBuild;
    if (!site || !build) return rejected({ code: 'NOT_READY', message: 'This site plan is no longer active.' });
    const progress = siteRackProgress(state, site, content);
    if (command.payload.kind === 'order_rack' && (progress.committed >= build.target || quote.upfrontCostCents > build.unitPriceCents)
      || command.payload.kind === 'install_rack' && progress.installed + progress.installing >= build.target)
      return rejected({ code: 'NOT_READY', message: 'The rack plan changed. Skipped this step without charging.' });
    const block = siteSpendingBlock(state, content, build, quote, available, state.week);
    if (block) return { quote, rejection: { code: 'INSUFFICIENT_FUNDS', message: block } };
  }
  // In a crisis there is no cash by definition, and the allowed commands are the way
  // out. Their one-off costs, such as severance, join the unpaid bills at settlement.
  if (crisis || quote.payoffAfterBills) return { quote };
  if (quote.upfrontCostCents > available) return { quote, rejection: { code: 'INSUFFICIENT_FUNDS', message: 'There is not enough uncommitted cash for this action. Queued fees already reserve part of your funds.' } };
  return { quote };
}
function assessEvaluationBatch(state: GameState, command: GameCommand, content: GameContent, modules: readonly DomainModule[],
  availableCash: number | undefined, pendingDue: readonly GameCommand[] = [], readState = copyCommandState): CommandAssessment {
  try { assertCommandShape(command.payload); } catch (error) {
    return { rejection: { code: 'INVALID_COMMAND', message: reason(error).message } };
  }
  if (command.payload.kind !== 'queue_model_evaluations') throw new Error('Expected an evaluation batch.');
  const members = evaluationBatchMembers(command);
  const snapshot = readState(state);
  const reusable = canReuseReadSnapshot(snapshot) ? snapshot : undefined;
  const evaluationBatch: EvaluationBatchMember[] = [];
  const quote: CommandQuote = {
    upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: `${members.length} model ${members.length === 1 ? 'evaluation' : 'evaluations'} will start together at the next weekly boundary.`,
  };
  for (const [index, member] of members.entries()) {
    if (Object.hasOwn(state.commandReceipts, member.id)
      || state.queuedCommands.some(other => other.id === member.id) || pendingDue.some(other => other.id === member.id)) {
      return { rejection: { code: 'DUPLICATE_COMMAND', message: 'An evaluation in this batch already has a command with the same ID.' } };
    }
    // Each suite keeps its ordinary eligibility and frozen quote. Check funding
    // once for the whole batch so preview can report the full cost.
    const assessed = assessCommand(state, member, content, modules, Number.MAX_SAFE_INTEGER, pendingDue, readState, reusable);
    if (assessed.rejection) {
      const pair = command.payload.evaluations[index];
      const model = state.slices.models.versions[pair.modelId];
      const suite = evaluationSuite(pair.suiteId)?.name ?? pair.suiteId;
      const label = model?.companyId === command.companyId ? `${model.name} · ${suite}` : suite;
      return { rejection: { ...assessed.rejection,
        message: `${label}: ${assessed.rejection.message}` } };
    }
    const memberQuote = assessed.quote!;
    quote.upfrontCostCents = checkedAdd(quote.upfrontCostCents, memberQuote.upfrontCostCents);
    quote.weeklyCostDeltaCents = checkedAdd(quote.weeklyCostDeltaCents, memberQuote.weeklyCostDeltaCents);
    evaluationBatch.push({ command: member, quote: memberQuote });
  }
  const available = availableCash ?? state.slices.company.companies[command.companyId].cashCents - reservedCash(state, command.companyId);
  if (quote.upfrontCostCents > available) {
    return { quote, rejection: { code: 'INSUFFICIENT_FUNDS', message: 'There is not enough uncommitted cash for every evaluation in this batch.' } };
  }
  return { quote, evaluationBatch };
}

function event(state: GameState, category: GameState['journal'][number]['category'], message: string): void {
  const id = 'event-' + state.nextId; state.nextId = checkedAdd(state.nextId, 1);
  state.journal.push({ id, week: state.week, category, message }); state.journal = state.journal.slice(-120);
}
function applyResult(state: GameState, module: DomainModule, result: DomainResult, facts: LedgerFact[], allowFacts = true, freezeWrites = false, owned = false): void {
  assertSerializableStateValue(result);
  if (result.updates) for (const key of Object.keys(result.updates) as SliceKey[]) {
    if (!module.owns.includes(key)) throw new EngineError('FOREIGN_SLICE_WRITE', `${module.id} cannot update ${key}.`);
    const value = result.updates[key]!;
    Object.assign(state.slices, { [key]: (owned ? adoptSlice(value) : freezeWrites ? cloneFrozenPlain(value) : undefined) ?? structuredClone(value) });
  }
  for (const f of result.facts ?? []) {
    if (!allowFacts) throw new EngineError('INVALID_FACT', 'Facts cannot be added after settlement.');
    if (!f.id || !f.sourceId || ['__proto__', 'constructor', 'prototype'].includes(f.id) || !Object.hasOwn(state.slices.company.companies, f.companyId) || f.week !== state.week || !Number.isSafeInteger(f.amountCents) || f.amountCents < 0 || !['expense', 'receipt'].includes(f.kind) || !['rent', 'overhead', 'operating', 'revenue', 'capital', 'financing'].includes(f.category)) throw new EngineError('INVALID_FACT', 'An economic fact is invalid.');
    const same = facts.find(x => x.id === f.id); if (same && !canonicalEqual(same, f)) throw new EngineError('INVALID_FACT', 'A fact ID was reused for a different charge.');
    facts.push(structuredClone(f));
  }
  for (const msg of result.messages ?? []) if (!msg.companyId || msg.companyId === state.playerCompanyId || msg.public) event(state, msg.category, msg.message);
  for (const s of result.schedule ?? []) {
    if (!Number.isSafeInteger(s.dueWeek) || s.dueWeek <= state.week || state.scheduled.some(x => x.id === s.id)) throw new EngineError('INVARIANT_FAILED', 'New work must be scheduled for a unique future boundary.');
    state.scheduled.push(structuredClone(s));
  }
  for (const id of result.fulfilledScheduleIds ?? []) {
    const s = state.scheduled.find(x => x.id === id);
    if (!s || s.dueWeek !== state.week || !module.owns.includes(s.kind === 'model_release' ? 'models' : 'compute')) throw new EngineError('FOREIGN_SLICE_WRITE', 'Only the owner can complete a due scheduled item.');
    state.scheduled = state.scheduled.filter(x => x.id !== id);
  }
}

/** Route a bounded transaction through the ordinary slice owners on a private candidate.
 * The caller publishes this candidate only when every member passes revalidation. */
function stageStudioPlan(state: GameState, command: GameCommand, content: GameContent, modules: readonly DomainModule[], availableCash?: number, priorFacts: readonly LedgerFact[] = []) {
  const quote: CommandQuote = { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: 'Apply the reviewed staffing and compute plan together at the next weekly boundary.' };
  const candidate = structuredClone(state), facts = structuredClone(priorFacts) as LedgerFact[];
  const rejected = (rejection: Rejection) => ({ state, facts: [...priorFacts], quote, rejection });
  try {
    assertCommandShape(command.payload);
    if (command.payload.kind !== 'apply_studio_plan') return rejected({ code: 'INVALID_COMMAND', message: 'Choose a supported Studio plan.' });
    candidate.queuedCommands = candidate.queuedCommands.filter(other => other.id !== command.id);
    const initialAvailable = availableCash ?? candidate.slices.company.companies[command.companyId].cashCents - reservedCash(candidate, command.companyId);
    for (const [index, payload] of command.payload.commands.entries()) {
      const member: GameCommand = { id: `${command.id}:plan:${index}`, companyId: command.companyId, issuedForWeek: command.issuedForWeek, payload: structuredClone(payload) };
      const assessment = assessCommand(candidate, member, content, modules, initialAvailable - quote.upfrontCostCents);
      if (assessment.rejection) return rejected({ ...assessment.rejection, message: `Studio plan change ${index + 1} (${payload.kind}): ${assessment.rejection.message} No part of this plan was applied.` });
      const memberQuote = assessment.quote!;
      const owner = modules.find(module => module.commandKinds?.includes(payload.kind))!;
      const result = owner.applyCommand!(freezeDeep(structuredClone(candidate)), member, content);
      const cost = (result.facts ?? []).filter(fact => fact.kind === 'expense').reduce((total, fact) => checkedAdd(total, fact.amountCents), 0);
      if (cost !== memberQuote.upfrontCostCents) throw new EngineError('INVALID_FACT', 'The Studio plan charge does not match its validated quote.');
      collectResourceResult({ requests: [], staffGrants: [], computeGrants: [] }, owner, result, 'closed', candidate, content);
      applyResult(candidate, owner, result, facts);
      quote.upfrontCostCents = checkedAdd(quote.upfrontCostCents, memberQuote.upfrontCostCents);
      quote.weeklyCostDeltaCents = checkedAdd(quote.weeklyCostDeltaCents, memberQuote.weeklyCostDeltaCents);
    }
    return { state: candidate, facts, quote, rejection: undefined };
  } catch (error) { return rejected(reason(error)); }
}
/** The allocation a compute command leaves after the player's queued compute changes,
 * and what the engine would cut automatically to fit. */
function capacityPreview(state: GameState, command: GameCommand, rejection: Rejection | undefined): Partial<Pick<PreviewResult, 'allocation' | 'allocationReduced' | 'availableCU'>> {
  const payload = command.payload;
  if (payload?.kind === 'allocate_compute' && rejection) return { allocation: { serving: payload.serving, development: payload.development, research: payload.research } };
  if (rejection || !payload || !['allocate_compute', 'set_cloud_capacity', 'set_batch_capacity'].includes(payload.kind)) return {};
  const projected = projectQueuedCompute(state, command.companyId, undefined, [command]);
  return { allocation: projected.allocation, availableCU: checkedAdd(projected.cloudCU, projected.ownedCU),
    ...(projected.reduced.serving + projected.reduced.development + projected.reduced.research ? { allocationReduced: projected.reduced } : {}) };
}
export function previewCommand(state: GameState, payload: CommandPayload, content: GameContent = CONTENT): PreviewResult {
  const f = state.slices.compute.fleets[state.playerCompanyId];
  const weekly = getWeeklyBaseCost(state, content);
  let r: Rejection | undefined, quote: CommandQuote = { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: '' };
  const command = { id: 'preview', companyId: state.playerCompanyId, issuedForWeek: state.week + 1, payload: withCurrentStudioTrainingPayload(payload) };
  const modules = createDefaultModules(content);
  try { const assessment = assessCommand(state, command, content, modules); r = assessment.rejection; if (!r || r.code === 'INSUFFICIENT_FUNDS') quote = assessment.quote ?? quote; } catch (e) { r = reason(e); }
  const cashAfterCommitmentsCents = state.slices.company.companies[state.playerCompanyId].cashCents - reservedCash(state) - (quote.payoffAfterBills ? 0 : quote.upfrontCostCents);
  // Known bills only: current costs, queued increases and this action's own weekly cost. Revenue is not assumed.
  const leavesBillsUnpaid = !r && !quote.payoffAfterBills && !inCashCrisis(state) && cashAfterCommitmentsCents - getKnownWeeklyBaseCost(state, content) - Math.max(0, quote.weeklyCostDeltaCents) < 0;
  return { accepted: !r, ...(r ? { reason: r } : {}), ...(leavesBillsUnpaid ? { leavesBillsUnpaid } : {}),
    ...(quote.payoffAfterBills ? { payoffAfterBills: true } : {}), sourceRevision: state.revision, summary: r?.message ?? quote.summary, weeklyCostCents: weekly, upfrontCostCents: quote.upfrontCostCents, weeklyCostDeltaCents: quote.weeklyCostDeltaCents, cashAfterCommitmentsCents, ...{ availableCU: f.cloudCU + f.ownedCU, ...capacityPreview(state, command, r) } };
}
export function submitCommand(state: GameState, payload: CommandPayload, content: GameContent = CONTENT, explicitId?: string): SubmitResult {
  try {
    const invalid = knownValid(state, content) ? [] : validateState(state, content); if (invalid.length) return { state, accepted: false, reason: invalid[0] };
    const id = explicitId ?? `command-${state.nextId}`;
    if (typeof id !== 'string' || !id.length || id.length > 80 || id.startsWith('site-auto-') || ['__proto__', 'constructor', 'prototype'].includes(id)) return { state, accepted: false, reason: { code: 'INVALID_COMMAND', message: 'The command ID is invalid or too long.' } };
    if (Object.hasOwn(state.commandReceipts, id)
      || state.queuedCommands.some(c => c.id === id || evaluationBatchMembers(c).some(member => member.id === id))) return { state, accepted: false, reason: { code: 'DUPLICATE_COMMAND', message: 'This command has already been queued or applied.' } };
    if (state.queuedCommands.length >= 128) return { state, accepted: false, reason: { code: 'QUEUE_FULL', message: 'Apply the queued changes before adding more.' } };
    const command: GameCommand = { id, companyId: state.playerCompanyId, issuedForWeek: state.week + 1, payload: structuredClone(withCurrentStudioTrainingPayload(payload)) };
    const modules = createDefaultModules(content);
    const assessment = assessCommand(state, command, content, modules); if (assessment.rejection) return { state, accepted: false, reason: assessment.rejection };
    const quote = assessment.quote!; command.reservedCents = quote.payoffAfterBills ? 0 : quote.upfrontCostCents;
    const next = structuredClone(state); next.nextId = checkedAdd(next.nextId, 1); next.revision = checkedAdd(next.revision, 1); next.queuedCommands.push(command);
    cancelPendingSiteStep(next, command.payload);
    event(next, 'command', 'Queued: ' + quote.summary);
    // The fast path appends a checked command and may withdraw the selected site's pending step.
    if (!knownValid(state, content)) { const errors = validateState(next, content); if (errors.length) throw new EngineError('INVARIANT_FAILED', errors[0].message); }
    else { try { assertQueuedCommand(command, next.week); } catch (error) { throw new EngineError('INVARIANT_FAILED', error instanceof Error ? error.message : 'The command is malformed.'); } }
    return { state: rememberValid(next, content), accepted: true, commandId: id };
  } catch (e) { return { state, accepted: false, reason: reason(e) }; }
}
/** Which due commands a recovery pass cancels instead of applying. */
type DueCommandDrop = 'none' | 'player' | 'all';
interface WeekFailure { module: string; phase: Phase | 'validation' }
/** Attach where a weekly step failed, so a week that cannot finish is diagnosable. */
function failedIn(error: unknown, module: string, phase: WeekFailure['phase']): unknown {
  if (error instanceof Error && !(error as Error & { failedIn?: WeekFailure }).failedIn) (error as Error & { failedIn?: WeekFailure }).failedIn = { module, phase };
  return error;
}
const COMMAND_FAILED_MESSAGE = 'This queued change could not be applied, so it was cancelled. Nothing was charged for it.';
function failedCommandReceipt(command: GameCommand, week: number, detail?: string): GameState['commandReceipts'][string] {
  const message = detail ? `${COMMAND_FAILED_MESSAGE} (${detail.slice(0, 300)})` : COMMAND_FAILED_MESSAGE;
  return { id: command.id, week, status: 'rejected', reason: { code: 'COMMAND_FAILED', message } };
}
/** Record a command's outcome by replacing the receipts record, never editing it in
 * place: read snapshots cache the record by identity. */
function receipt(state: GameState, value: GameState['commandReceipts'][string]): void { state.commandReceipts = { ...state.commandReceipts, [value.id]: value }; }
const commandName = (command: GameCommand) => command.payload.kind.replaceAll('_', ' ');

// Static production content is shared as an immutable plain copy. Custom
// catalogs and extension modules retain their original isolation boundary.
let catalogView:Readonly<GameContent>|undefined;
function runWeek(state: GameState, content: GameContent, modules: readonly DomainModule[], drop: DueCommandDrop, dropped: string[], owned: boolean, keepRentals = false): GameState {
    // Until automation, modules only see snapshots and can only replace owned slices.
    // Take one mutable copy at that boundary instead of cloning each intermediate write twice.
    const next: GameState = { ...structuredClone({ ...state, slices: undefined }), slices: { ...state.slices } };
    next.week = checkedAdd(next.week, 1); next.revision = checkedAdd(next.revision, 1);
    const facts: LedgerFact[] = [], phases: PhaseRecord[] = [], readSnapshot = createReadSnapshot(true);
    const resources: ResourceFrame = { requests: [], computeGrants: [], staffGrants: [] };
    // Catalog values are constant for the week. Plain immutable data can be
    // shared across module contexts while facts and resource grants evolve.
    const contentCopy = owned ? catalogView ??= cloneFrozenPlain(content) : freezeDeep(structuredClone(content));
    const sharedContent = contentCopy && canReuseReadSnapshot(contentCopy) ? contentCopy : undefined;
    // Frame entries are owned copies. Share frozen entry views between modules;
    // the coordinator still builds a new array whenever a grant or fact is added.
    const frameEntries = new WeakMap<object, object>();
    const readEntries = <T extends object>(entries: T[]) => entries.map(entry => {
      const cached = frameEntries.get(entry) as T | undefined;
      if (cached) return cached;
      const copy = cloneFrozenPlain(entry);
      if (!copy) return structuredClone(entry);
      frameEntries.set(entry, copy);
      return copy as T;
    });
    const contextFor = (m: DomainModule, phase: Phase): ModuleContext => freezeDeep({ week: next.week, phase,
      content: sharedContent ?? structuredClone(content), facts: readEntries(facts), resources: {
        requests: readEntries(resources.requests), computeGrants: readEntries(resources.computeGrants), staffGrants: readEntries(resources.staffGrants),
        ...(resources.materialRequests ? { materialRequests: readEntries(resources.materialRequests) } : {}),
        ...(resources.materialGrants ? { materialGrants: readEntries(resources.materialGrants) } : {}),
      },
      random: { draw: (key: string) => drawOnce(next.seed, m.id + ':' + key) } });
    for (const phase of PHASES) {
      const beforeFacts = facts.length, beforeEvents = next.nextId;
      // Fleet bases its requests on the ordinary staff demand collected during reserve.
      // Settlement posts every fact before the company calculates its final cash.
      const lastOwner = phase === 'reserve' ? 'fleet' : phase === 'settle' ? 'company' : null;
      const ordered = lastOwner ? [...modules].sort((a, b) => Number(a.owns.includes(lastOwner)) - Number(b.owns.includes(lastOwner))) : modules;
      for (const m of ordered) {
        const handler = m.handlers[phase]; if (!handler) continue;
        let result: DomainResult;
        try {
          const snapshot = readSnapshot(next);
          const ctx = contextFor(m, phase);
          result = handler(snapshot, ctx);
          collectResourceResult(resources, m, result, phase === 'reserve' ? 'request' : 'closed', next, content);
          applyResult(next, m, result, facts, phase !== 'market' && phase !== 'plan', true, owned);
        } catch (error) { throw failedIn(error, m.id, phase); }
        if (result.commands?.length) {
          if (phase !== 'plan' || !m.owns.includes('markets')) throw new EngineError('FOREIGN_SLICE_WRITE', 'Only the market planner may propose rival commands.');
          for (const planned of result.commands) {
            if (planned.companyId === next.playerCompanyId || !next.slices.markets.rivals[planned.companyId] || next.queuedCommands.length >= 128) continue;
            const command: GameCommand = { id: 'rival-command-' + next.nextId, companyId: planned.companyId, issuedForWeek: next.week + 1, payload: structuredClone(withCurrentStudioTrainingPayload(planned.payload)) };
            const assessment = assessCommand(next, command, content, modules, undefined, undefined, readSnapshot);
            if (assessment.rejection) continue;
            const quote = assessment.quote!;
            command.reservedCents = quote.payoffAfterBills ? 0 : quote.upfrontCostCents;
            next.nextId = checkedAdd(next.nextId, 1); next.queuedCommands.push(command);
          }
        }
      }
      if (phase === 'reserve') {
        const grantRank = (module: DomainModule) => module.owns.includes('company') ? 0 : module.owns.includes('compute') ? 1 : 2;
        const grantOwners = modules.filter(m => m.grantResources).sort((a, b) => grantRank(a) - grantRank(b));
        for (const m of grantOwners) {
          try {
            const result = m.grantResources!(readSnapshot(next), contextFor(m, phase));
            collectResourceResult(resources, m, result, 'grant', next, content);
            applyResult(next, m, result, facts, true, true, owned);
          } catch (error) { throw failedIn(error, m.id, phase); }
        }
      }
      if (phase === 'commit') {
        // Apply allocations before rent changes. Last, recheck automatic site steps
        // against purchases and capacity changes the player made this week.
        const stopPriority = (command: GameCommand) => command.payload.kind === 'cancel_development_plan' || command.payload.kind === 'set_development_plan_paused' && command.payload.paused ? 0
          : command.id.startsWith('site-auto-') ? 3 : isCapacityChange(command) ? 2 : 1;
        const due = next.queuedCommands.filter(c => c.issuedForWeek <= next.week).sort((a, b) => stopPriority(a) - stopPriority(b)); next.queuedCommands = next.queuedCommands.filter(c => c.issuedForWeek > next.week);
        for (const [index, command] of due.entries()) {
          if (Object.hasOwn(next.commandReceipts, command.id)) continue;
          if (keepRentals && isRentalReturn(state,command)) {
            const message='Kept existing rentals. Returning them would have reduced service or interrupted work.';
            receipt(next,failedCommandReceipt(command,next.week,message));
            event(next,'command',message);
            continue;
          }
          if (drop === 'all' || drop === 'player' && command.companyId === next.playerCompanyId) {
            // Recovery pass: the week could not finish with these changes applied.
            receipt(next, failedCommandReceipt(command, next.week));
            if (command.companyId === next.playerCompanyId) event(next, 'command', `Cancelled a queued change so the week could finish (${commandName(command)}). Nothing was charged for it.`);
            dropped.push(command.id);
            continue;
          }
          const committed = facts.filter(f => f.companyId === command.companyId && f.kind === 'expense' && !isConditionalLoanPayoff(f)
            && !Object.hasOwn(next.slices.company.postedFacts, f.id)).reduce((sum, f) => checkedAdd(sum, f.amountCents), 0);
          const available = next.slices.company.companies[command.companyId].cashCents - committed - reservedCash(next, command.companyId);
          if (command.payload.kind === 'apply_studio_plan') {
            const staged = stageStudioPlan(next, command, content, modules, available, facts);
            if (staged.rejection) {
              receipt(next, { id: command.id, week: next.week, status: 'rejected', reason: staged.rejection });
              if (command.companyId === next.playerCompanyId) event(next, 'command', staged.rejection.message);
            } else {
              Object.assign(next, staged.state);
              facts.splice(0, facts.length, ...staged.facts);
              receipt(next, { id: command.id, week: next.week, status: 'accepted' });
              if (command.companyId === next.playerCompanyId) event(next, 'command', 'The reviewed Studio plan applied in full.');
            }
            continue;
          }
          // One command that cannot be applied must not stop the week. Its changes go to a
          // private candidate and are adopted only if every step succeeds; otherwise the
          // command is cancelled with a receipt and the remaining commands carry on.
          const candidate: GameState = { ...next, slices: { ...next.slices }, journal: [...next.journal], scheduled: [...next.scheduled] };
          const factsBefore = facts.length;
          try {
            const assessment = assessCommand(next, command, content, modules, available, due.slice(index + 1), readSnapshot);
            if (assessment.rejection) { receipt(next, { id: command.id, week: next.week, status: 'rejected', reason: assessment.rejection }); if (command.companyId === next.playerCompanyId) event(next, 'command', assessment.rejection.message); continue; }
            const actions = assessment.evaluationBatch ?? [{ command, quote: assessment.quote! }];
            for (const action of actions) {
              const owner = modules.find(m => m.commandKinds?.includes(action.command.payload.kind))!;
              const result = owner.applyCommand!(readSnapshot(candidate), action.command, content);
              const cost = (result.facts ?? []).filter(f => f.kind === 'expense').reduce((sum, f) => checkedAdd(sum, f.amountCents), 0);
              if (cost !== action.quote.upfrontCostCents) throw new EngineError('INVALID_FACT', 'The command charge does not match its validated quote.');
              collectResourceResult(resources, owner, result, 'closed', candidate, content);
              applyResult(candidate, owner, result, facts, true, true, owned);
            }
            // Couple the idle allocation to successful admission of this exact job.
            // A withdrawn or failed order never leaves a separate allocation behind.
            const p=command.payload;
            if((p.kind==='deploy_product'||p.kind==='start_research') && p.idleCU){
              const compute=candidate.slices.compute, id=command.companyId, f=compute.fleets[id];
              const a={...f.allocation}, bucket=p.kind==='deploy_product'?'serving':'research';
              a[bucket]+=p.idleCU*RESOURCE_SCALE;
              candidate.slices.compute={...compute,fleets:{...compute.fleets,[id]:{...f,allocation:a}}};
            }
            next.slices = candidate.slices; next.journal = candidate.journal; next.scheduled = candidate.scheduled; next.nextId = candidate.nextId;
            for (const action of assessment.evaluationBatch ?? []) receipt(next, { id: action.command.id, week: next.week, status: 'accepted' });
            receipt(next, { id: command.id, week: next.week, status: 'accepted' });
          } catch (error) {
            facts.length = factsBefore;
            receipt(next, failedCommandReceipt(command, next.week, reason(error).message));
            if (command.companyId === next.playerCompanyId) event(next, 'command', `A queued change could not be applied and was cancelled (${commandName(command)}). Nothing was charged for it.`);
          }
        }
      }
      phases.push({ phase, facts: facts.length - beforeFacts, events: next.nextId - beforeEvents });
      if (phase === 'settle') {
        const settled = settledLoanFacts(next, facts, next.week);
        if (settled !== facts) facts.splice(0, facts.length, ...settled);
      }
    }
    next.slices = owned ? copySettlement(next.slices) : structuredClone(next.slices);
    for(const job of Object.values(next.slices.research.projects)){
      if(!job.temporaryCompute) continue;
      const a=next.slices.compute.fleets[job.companyId].allocation;
      const override=state.queuedCommands.some(c=>c.companyId===job.companyId && c.issuedForWeek<=next.week && next.commandReceipts[c.id]?.status==='accepted' &&
        (c.payload.kind==='allocate_compute'||(c.payload.kind==='apply_studio_plan'&&!c.id.startsWith('capacity-rule-')&&c.payload.commands.some(x=>x.kind==='allocate_compute'))));
      if(override || a.research!==RESOURCE_SCALE) delete job.temporaryCompute;
      else if(job.status==='complete'||job.status==='cancelled'){
        a.research=0; delete job.temporaryCompute;
        event(next,'project','Returned 1 temporary research CU to idle capacity.');
      }
    }
    try { advanceDevelopmentPlans(next, content, command => assessCommand(next, command, content, modules), message => event(next, 'project', message)); }
    catch (error) { throw failedIn(error, 'development-plans', 'commit'); }
    try { advanceSlotAutomation(next, content, command => assessCommand(next, command, content, modules)); }
    catch (error) { throw failedIn(error, 'fleet', 'plan'); }
    try { advanceAutoEvaluations(next, content, command => assessCommand(next, command, content, modules)); }
    catch (error) { throw failedIn(error, 'lab', 'plan'); }
    try { advanceSafeRollouts(next, content, command => assessCommand(next, command, content, modules), (companyId, message) => { if (companyId === next.playerCompanyId) event(next, 'project', message); }); }
    catch (error) { throw failedIn(error, 'products', 'plan'); }
    settleTransitions(next,content,message=>event(next,'market',message));
    recordQuarter(state,next,message=>event(next,'market',message));
    const entry = enterVacantMarket(next, content);
    if (entry) event(next, 'market', entry);
    queueSupply(next,command=>assessCommand(next,command,content,modules));
    planCapacity(next, content, command => assessCommand(next, command, content, modules));
    advanceSiteBuilds(next, content, command => assessCommand(next, command, content, modules), message => event(next, 'project', message));
    const newlyPosted = next.slices.company.ledger.filter(f => !Object.hasOwn(state.slices.company.postedFacts, f.id));
    next.lastTick = { week: next.week, phases, chargedCents: newlyPosted.filter(f => f.kind === 'expense').reduce((a, f) => a + f.amountCents, 0), receivedCents: newlyPosted.filter(f => f.kind === 'receipt').reduce((a, f) => a + f.amountCents, 0), scheduledCount: next.scheduled.length };
    const errors = validateState(next, content); if (errors.length) throw failedIn(new EngineError('INVARIANT_FAILED', errors[0].message), 'engine', 'validation');
    return rememberValid(next, content);
}
export interface AdvanceOptions {
  /** When a week cannot finish, retry it with the due queued commands cancelled (the
   * player's first, then everyone's) before giving up. Defaults to on, and to off
   * when FRONTIER_ENGINE_STRICT=1 so tests see the original failure. */
  recover?: boolean;
}
export function advanceWeek(state: GameState, content: GameContent = CONTENT, customModules?: readonly DomainModule[], options: AdvanceOptions = {}): TickResult {
  const modules=customModules ?? createDefaultModules(content);
  const owned=!customModules && !strictEngine() && content===CONTENT;
  let failure: unknown;
  try {
    const invalid = knownValid(state, content) ? [] : validateState(state, content); if (invalid.length) return { state, accepted: false, reason: invalid[0] };
    if (isBankrupt(state.slices.company.companies[state.playerCompanyId])) return { state, accepted: false, reason: { code: 'BANKRUPT', message: BANKRUPT_MESSAGE } };
    checkModules(modules);
    const due = state.queuedCommands.filter(command => command.issuedForWeek <= state.week + 1 && !Object.hasOwn(state.commandReceipts, command.id));
    const playerDue = due.filter(command => command.companyId === state.playerCompanyId).length;
    const passes: DueCommandDrop[] = ['none'];
    if (options.recover ?? !strictEngine()) {
      if (playerDue) passes.push('player');
      if (due.length > playerDue) passes.push('all');
    }
    for (const drop of passes) {
      const dropped: string[] = [];
      try {
        let next = runWeek(state, content, modules, drop, dropped, owned);
        // A newly ordered workload, a site delay or an older save can invalidate a
        // planned return. Settle both candidates privately before publishing either.
        if (drop==='none' && due.some(c=>isRentalReturn(state,c) && next.commandReceipts[c.id]?.status==='accepted')) {
          const fleet = next.slices.compute.fleets[next.playerCompanyId];
          const missed = fleet.lastGrants.filter(g=>g.grantedWork<g.requestedWork);
          if(missed.length){
            const held = runWeek(state,content,modules,drop,[],owned,true);
            const baseline=held.slices.compute.fleets[held.playerCompanyId].lastGrants;
            if(missed.some(g=>baseline.some(b=>b.requestId===g.requestId && b.grantedWork>g.grantedWork))) next=held;
          }
        }
        return drop === 'none' ? { state: next, accepted: true } : { state: next, accepted: true, recovered: { cancelledCommandIds: dropped, cause: reason(failure) } };
      } catch (error) { failure ??= error; }
    }
  } catch (error) { failure ??= error; }
  const where = failure instanceof Error ? (failure as Error & { failedIn?: WeekFailure }).failedIn : undefined;
  return { state, accepted: false, reason: reason(failure), ...(where ? { failedIn: where } : {}) };
}
/** Take one of the player's queued changes back before it applies. The change gets a
 * receipt, so nothing waits for it, and the cash reserved for it is released. */
export function withdrawQueuedCommand(state: GameState, commandId: string, content: GameContent = CONTENT): SubmitResult {
  try {
    const invalid = knownValid(state, content) ? [] : validateState(state, content); if (invalid.length) return { state, accepted: false, reason: invalid[0] };
    const command = state.queuedCommands.find(queued => queued.id === commandId);
    if (!command || command.companyId !== state.playerCompanyId) return { state, accepted: false, reason: { code: 'INVALID_COMMAND', message: 'This change is no longer queued.' } };
    if (developmentPlanForCommand(state, commandId)) return { state, accepted: false, reason: { code: 'NOT_READY', message: 'This stage belongs to a development plan. Pause or cancel the plan to stop it.' } };
    const next = structuredClone(state); next.revision = checkedAdd(next.revision, 1);
    next.queuedCommands = next.queuedCommands.filter(queued => queued.id !== commandId);
    for (const site of Object.values(next.slices.compute.facilities)) if (site.autoBuild?.pending === commandId) {
      delete site.autoBuild;
      event(next, 'project', site.name + ' · Auto-build stopped.');
    }
    next.commandReceipts[commandId] = { id: commandId, week: next.week, status: 'rejected', reason: { code: 'WITHDRAWN', message: 'You withdrew this change before it applied. Nothing was charged for it.' } };
    event(next, 'command', `Withdrawn before it applied: ${commandName(command)}.`);
    const errors = validateState(next, content); if (errors.length) throw new EngineError('INVARIANT_FAILED', errors[0].message);
    return { state: rememberValid(next, content), accepted: true, commandId };
  } catch (e) { return { state, accepted: false, reason: reason(e) }; }
}
/** Withdraw some of the player's queued changes and queue one command in their place, all
 * or nothing: if the replacement is refused, the original state comes back unchanged. */
export function replaceQueuedCommands(state: GameState, commandIds: readonly string[], payload: CommandPayload, content: GameContent = CONTENT): SubmitResult {
  if (!commandIds.length) return submitCommand(state, payload, content);
  try {
    const invalid = knownValid(state, content) ? [] : validateState(state, content); if (invalid.length) return { state, accepted: false, reason: invalid[0] };
    const ids = new Set(commandIds);
    for (const id of ids) {
      const command = state.queuedCommands.find(queued => queued.id === id);
      if (!command || command.companyId !== state.playerCompanyId || id.startsWith('site-auto-') || developmentPlanForCommand(state, id)) return { state, accepted: false, reason: { code: 'NOT_READY', message: 'A queued change this plan replaces is no longer available. Review the plan again.' } };
    }
    const next = structuredClone(state); next.revision = checkedAdd(next.revision, 1);
    next.queuedCommands = next.queuedCommands.filter(queued => !ids.has(queued.id));
    for (const id of ids) next.commandReceipts[id] = { id, week: next.week, status: 'rejected', reason: { code: 'WITHDRAWN', message: 'Replaced by a plan that includes this change. Nothing was charged for it.' } };
    event(next, 'command', `Replaced ${ids.size} queued ${ids.size === 1 ? 'change' : 'changes'} with one plan that includes ${ids.size === 1 ? 'it' : 'them'}.`);
    const errors = validateState(next, content); if (errors.length) throw new EngineError('INVARIANT_FAILED', errors[0].message);
    const queued = submitCommand(rememberValid(next, content), payload, content);
    return queued.accepted ? queued : { state, accepted: false, ...(queued.reason ? { reason: queued.reason } : {}) };
  } catch (e) { return { state, accepted: false, reason: reason(e) }; }
}
export function runDiagnostics(state: GameState, content: GameContent = CONTENT): DiagnosticResult {
  const liveHash = canonicalStateHash(state), checks: DiagnosticResult['checks'] = [];
  const contentErrors = validateContent(content), stateErrors = validateState(state, content);
  checks.push({ name: 'Catalog and state', passed: contentErrors.length === 0 && stateErrors.length === 0, detail: contentErrors[0] ?? stateErrors[0]?.message ?? 'Versions, quantities, references and research prerequisites are valid.' });
  let a = createInitialState(content), b = createInitialState(content), ok = true;
  const openingBills = new Set<string>();
  let openingBillCount = 0;
  for (let i = 0; i < 20; i++) {
    const ra = advanceWeek(a, content), rb = advanceWeek(b, content);
    if (!ra.accepted || !rb.accepted) { ok = false; break; }
    a = ra.state; b = rb.state;
    for (const entry of a.slices.company.ledger) {
      if (entry.week === a.week && (entry.id === `${a.playerCompanyId}:cloud-rent:${a.week}` || entry.id === `${a.playerCompanyId}:overhead:${a.week}`)) {
        openingBills.add(entry.id); openingBillCount += 1;
      }
    }
  }
  checks.push({ name: 'Deterministic replay', passed: ok && canonicalEqual(a, b), detail: 'Two isolated 20-week opening runs produce the same saved-state fingerprint.' });
  const c = a.slices.company.companies[a.playerCompanyId];
  const expected = content.opening.cashCents - 20 * (mulDiv(content.opening.cloudCU, content.opening.rentCentsPerCUWeek, RESOURCE_SCALE) + content.opening.overheadCentsPerWeek);
  checks.push({ name: 'Single financial ledger', passed: ok && c.cashCents === expected && c.totalOperatingExpenseCents === content.opening.cashCents - expected && openingBillCount === 40 && openingBills.size === 40, detail: 'Twenty weeks charge twenty rent bills and twenty overhead bills, exactly once.' });
  const previewHash = canonicalStateHash(state); previewCommand(state, { kind: 'allocate_compute', serving: 0, development: content.opening.cloudCU, research: 0 }, content);
  checks.push({ name: 'Read-only forecasts', passed: canonicalStateHash(state) === previewHash, detail: 'Inspecting a quote leaves money, pending commands and every saved record unchanged.' });
  const bad = submitCommand(state, { kind: 'allocate_compute', serving: -1, development: 0, research: 0 }, content);
  checks.push({ name: 'Atomic rejection', passed: !bad.accepted && canonicalStateHash(bad.state) === liveHash, detail: 'An invalid allocation is rejected without changing the company.' });
  return { ok: checks.every(c => c.passed), checks, fingerprint: liveHash };
}

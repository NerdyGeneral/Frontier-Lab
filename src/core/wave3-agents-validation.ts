import type { GameContent, GameState, LedgerFact } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { AgentJob, AgentStage, AgentStageRecord } from '../contracts/wave3-agents';
import { AGENT_TOOLS, ALL_AGENT_ORDERS } from '../content/wave3-agents';
import { isKnownOrRetired, RETIRED_IDS } from '../content/retired-ids';
import { agentCanFundActionAudit, agentCharacterProofId, agentClaimKey, agentEvidenceKey, agentJobId, agentRecoveryBlock, agentRecoveryJobId, agentRecoveryRequirements, agentRootJobId, agentStageNeeds, agentToolAllowed, completeAgentStage, createAgentRecovery, createEmptyAgentsSlice, emptyAgentTotals, isAgentTerminal } from '../modules/agents';
import { validPlannerTrait } from '../modules/agent-planning';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { canonicalEqual } from './canonical';
import { strictEngine } from './engine-mode';
import { checkedInteger, mulDiv } from './math';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error('Support workflows: ' + message); };
const same = (a: unknown, b: unknown): boolean => canonicalEqual(a, b);
function record(value: unknown, label: string): void { check(!!value && typeof value === 'object' && !Array.isArray(value), label + ' must be a record.'); }
function keys(value: object, expected: string, label: string): void { check(Object.keys(value).sort().join() === expected.split(' ').filter(Boolean).sort().join(), label + ' has unknown or missing fields.'); }
function id(value: unknown): void { check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !['__proto__', 'constructor', 'prototype'].includes(value), 'An identifier is invalid.'); }
function text(value: unknown, label: string): void { check(typeof value === 'string' && value.length <= 2000, label + ' is invalid.'); }
const numbers = (values: number[]): void => { values.forEach(value => checkedInteger(value, 'Agent quantity')); };
const STAGES: readonly AgentStage[] = ['plan', 'lookup', 'draft', 'sandbox', 'check', 'review', 'action', 'audit', 'recover'];
const STATUSES = ['running', 'paused', 'awaiting-approval', 'complete', 'failed', 'cancelled', 'handed-off'];
const JOB_KEYS = 'id companyId orderId templateId cycle acceptedWeek completedWeek configuration model terms evidenceKey status stage stageStartedWeek stageWork stagePhysicalWork stageStaff steps retries attempt lookupIndex plannedTools spentWork physicalWork reviewStaff inputTokens outputTokens modelCalls checkerRuns toolCalls claimedComplete draftOutcome checkerPassed humanDecision deliveredDraft actionApplied actualSuccess verifiedOutcome permissionBlocks receiptId invoiceId billedCents penaltyCents lastBottleneck history';
const HISTORY_KEYS = 'index stage attempt tool startedWeek completedWeek work physicalWork staff inputTokens outputTokens calls note';
const RECEIPT_KEYS = 'id jobId companyId orderId tool week caseCount correct authorizedBy';
const MODEL_STAGES: readonly AgentStage[] = ['plan', 'draft', 'recover'], CHECK_STAGES: readonly AgentStage[] = ['check', 'audit'], TOOL_STAGES: readonly AgentStage[] = ['lookup', 'sandbox', 'action'];

/* A saved job keeps the customer terms, model snapshot and limits it was accepted with.
 * Everything below is a hard limit on what any build could have written, not today's
 * balance numbers: changing an order, a stage cost or a retention size never makes an
 * existing save invalid. */
const LIMITS = {
  /** Effective work per physical unit: no serving hardware is 10x faster than its physical grant. */
  servingSpeedup: 10,
  /** Highest fee, penalty or intake charge one order can carry, in cents. */
  feeCents: 10_000_000_000,
  /** Cases in one order. */
  caseCount: 100_000,
  /** Workflow limits a job may have been accepted or recovered with. */
  maxSteps: 256, maxRetries: 16, workBudget: 4096 * U,
  /** Retained records per company; the live rule keeps far fewer. */
  activeJobs: 64, retainedJobs: 1024, invoices: 1024,
  /** The recovery chain is at most two handoffs deep (`AgentRecovery.generation`). */
  handoffs: 2,
  /** Read tools one order may name. */
  readTools: 16,
} as const;

type Terms = AgentJob['terms'];
type NumericTerm = { [K in keyof Terms]-?: Terms[K] extends number ? K : never }[keyof Terms];
type CodingTerms = NonNullable<Terms['coding']>;
/** Every field a job's stored terms may hold. A new stored term must be listed here (the type
 * requires it); a numeric one also needs its bounds in AGENT_TERM_BOUNDS. */
const AGENT_TERM_FIELDS: Readonly<Record<keyof Terms, 'required' | 'optional'>> = {
  id: 'required', name: 'required', description: 'required', caseCount: 'required',
  setupCents: 'required', draftFeeCents: 'required', outcomeFeeCents: 'required', failurePenaltyCents: 'required',
  minConversationBps: 'required', minDocumentsBps: 'required', minToolsBps: 'required', coding: 'optional',
  difficultyBps: 'required', readTools: 'required', actionTool: 'required',
};
/** Bounds for each stored numeric term: [lowest, highest]. */
export const AGENT_TERM_BOUNDS: Readonly<Record<NumericTerm, readonly [number, number]>> = {
  caseCount: [1, LIMITS.caseCount],
  setupCents: [0, LIMITS.feeCents], draftFeeCents: [0, LIMITS.feeCents], outcomeFeeCents: [0, LIMITS.feeCents], failurePenaltyCents: [0, LIMITS.feeCents],
  minConversationBps: [0, 10000], minDocumentsBps: [0, 10000], minToolsBps: [0, 10000], difficultyBps: [0, 10000],
};
const AGENT_CODING_TERM_BOUNDS: Readonly<Record<keyof CodingTerms, readonly [number, number]>> = { minCodingBps: [0, 10000], minReliabilityBps: [0, 10000] };
const toolKind = (tool: unknown): string | undefined => AGENT_TOOLS.find(item => item.id === tool)?.kind;

/** Checks the shape and bounds of a job's stored customer terms. The terms are history:
 * they are never compared with today's order table. */
export function assertAgentJobTerms(terms: Terms): void {
  record(terms, 'Frozen customer terms');
  const fields = Object.entries(AGENT_TERM_FIELDS) as [keyof Terms, 'required' | 'optional'][];
  keys(terms, fields.filter(([field, presence]) => presence === 'required' || terms[field] !== undefined).map(([field]) => field).join(' '), 'Frozen customer terms');
  id(terms.id); text(terms.name, 'An order name'); text(terms.description, 'An order description');
  for (const [term, [lowest, highest]] of Object.entries(AGENT_TERM_BOUNDS) as [NumericTerm, readonly [number, number]][]) {
    checkedInteger(terms[term], 'Agent term'); check(terms[term] >= lowest && terms[term] <= highest, `Frozen term ${term} is outside its bounds.`);
  }
  if (terms.coding !== undefined) {
    record(terms.coding, 'Coding terms'); keys(terms.coding, Object.keys(AGENT_CODING_TERM_BOUNDS).join(' '), 'Coding terms');
    for (const [term, [lowest, highest]] of Object.entries(AGENT_CODING_TERM_BOUNDS) as [keyof CodingTerms, readonly [number, number]][]) {
      checkedInteger(terms.coding[term], 'Agent term'); check(terms.coding[term] >= lowest && terms.coding[term] <= highest, `Frozen term ${term} is outside its bounds.`);
    }
  }
  check(Array.isArray(terms.readTools) && terms.readTools.length >= 1 && terms.readTools.length <= LIMITS.readTools && new Set(terms.readTools).size === terms.readTools.length
    && terms.readTools.every(tool => toolKind(tool) === 'read') && toolKind(terms.actionTool) === 'write', 'Frozen order tools are invalid.');
}

function assertConfigurationShape(configuration: AgentJob['configuration']): void {
  record(configuration, 'Configuration'); keys(configuration, 'mode verification tools maxSteps maxRetries workBudget', 'Configuration');
  check(['draft', 'approval', 'bounded'].includes(configuration.mode) && ['basic', 'independent'].includes(configuration.verification)
    && Array.isArray(configuration.tools) && new Set(configuration.tools).size === configuration.tools.length && configuration.tools.every(tool => !!toolKind(tool))
    && Number.isSafeInteger(configuration.maxSteps) && configuration.maxSteps >= 1 && configuration.maxSteps <= LIMITS.maxSteps
    && Number.isSafeInteger(configuration.maxRetries) && configuration.maxRetries >= 0 && configuration.maxRetries <= LIMITS.maxRetries
    && Number.isSafeInteger(configuration.workBudget) && configuration.workBudget >= 1 && configuration.workBudget <= LIMITS.workBudget
    && (configuration.mode !== 'bounded' || configuration.verification === 'independent'), 'Frozen permissions or budgets are invalid.');
}

const physicalEvidence = (work: number, physical: number): void => {
  check((work === 0 && physical === 0) || (work > 0 && physical > 0 && work <= physical * LIMITS.servingSpeedup), 'Effective work exceeds its physical grant.');
};

function originalHandoffSource(parent: AgentJob, child: AgentJob): AgentJob {
  const source = structuredClone(parent); delete source.handedOffTo;
  source.status = child.recovery!.parentStatus;
  if (source.status === 'paused') source.completedWeek = null;
  return source;
}
const invoiceBasis = (job: AgentJob): 'verified-outcome' | 'reviewed-draft' => job.configuration.mode !== 'draft' && job.configuration.verification === 'independent' ? 'verified-outcome' : 'reviewed-draft';
const invoiceFee = (job: AgentJob): number => invoiceBasis(job) === 'verified-outcome' ? job.terms.outcomeFeeCents : job.terms.draftFeeCents;

/** Stages that may follow a completed stage within the same attempt. */
function nextStages(job: AgentJob, stage: AgentStage): AgentStage[] {
  switch (stage) {
    case 'plan': return ['lookup'];
    case 'lookup': return ['lookup', 'draft'];
    case 'draft': return [job.terms.coding ? 'sandbox' : 'check'];
    case 'sandbox': return ['check'];
    case 'check': return [job.configuration.mode === 'bounded' ? 'action' : 'review'];
    case 'review': return job.configuration.mode === 'draft' ? [] : ['action'];
    case 'action': return ['audit'];
    default: return [];
  }
}
/** Stages after which a rejected proposal starts a new paid attempt. */
const RETRY_STAGES: readonly AgentStage[] = ['sandbox', 'check', 'review'];

/** A recovery may only continue an unsettled execution. These are the parts of
 * `agentRecoveryBlock` that read saved fields only; the rest needs stage costs (strict replay). */
function recoverySourceBlocked(source: AgentJob): boolean {
  if (source.handedOffTo || (source.recovery?.generation ?? 0) >= LIMITS.handoffs || source.stage === 'recover') return true;
  if (source.invoiceId || source.deliveredDraft || source.verifiedOutcome || source.penaltyCents || source.permissionBlocks || !agentToolAllowed(source)) return true;
  if (source.status === 'paused') return false;
  if (source.status !== 'failed' || source.actionApplied) return true;
  const last = source.history.at(-1);
  return (source.stage === 'check' && source.checkerPassed === false) || ((source.stage === 'review' || source.stage === 'sandbox') && last?.stage === source.stage && last.attempt === source.attempt);
}

/** Checks one job against its own stored terms, configuration, journal and meters. */
function assertJobHistory(state: GameState, job: AgentJob, parent: AgentJob | undefined, rootJobId: string): LedgerFact[] {
  const { configuration, terms, history } = job;
  check(Array.isArray(history) && history.length === job.steps && history.length <= configuration.maxSteps, 'The completed-step journal differs from the step budget.');
  check(job.attempt === job.retries && job.retries <= configuration.maxRetries && job.spentWork <= configuration.workBudget && job.permissionBlocks <= 1, 'The job exceeded a frozen retry, permission or work bound.');
  check(STAGES.includes(job.stage) && STATUSES.includes(job.status) && job.status !== 'handed-off', 'Unknown stage or status.');
  // Recover passes sit only where a handoff began: at each ancestor's step count.
  const handoffs = new Map<number, number>();
  for (let ancestor = parent, child: AgentJob = job; ancestor; child = ancestor, ancestor = ancestor.recovery ? state.slices.agents.jobs[ancestor.recovery.parentJobId] : undefined) handoffs.set(ancestor.steps, child.recovery!.startedWeek);
  let expected: AgentStage[] = ['plan'], attempt = 0, retryAllowed = false, lastCompletion = job.acceptedWeek - 1, stageStart = job.acceptedWeek, last: AgentStageRecord | undefined;
  let lookups = 0, actionRecord: AgentStageRecord | undefined;
  const sums = { work: 0, physicalWork: 0, staff: 0, inputTokens: 0, outputTokens: 0, modelCalls: 0, checkerRuns: 0, toolCalls: 0 };
  for (const [index, h] of history.entries()) {
    record(h, 'Stage receipt'); keys(h, HISTORY_KEYS, 'Stage receipt');
    numbers([h.index, h.attempt, h.startedWeek, h.completedWeek, h.work, h.physicalWork, h.staff, h.inputTokens, h.outputTokens, h.calls]);
    check(h.completedWeek <= state.week, 'A record comes from a future week.'); text(h.note, 'A stage note');
    check(h.index === index && STAGES.includes(h.stage), 'The stage sequence was forged.');
    check(h.completedWeek >= h.startedWeek && h.completedWeek > lastCompletion, 'A stage executed before admission or without a weekly boundary.');
    lastCompletion = h.completedWeek;
    sums.work += h.work; sums.physicalWork += h.physicalWork; sums.staff += h.staff; sums.inputTokens += h.inputTokens; sums.outputTokens += h.outputTokens;
    if (MODEL_STAGES.includes(h.stage)) sums.modelCalls += h.calls;
    if (CHECK_STAGES.includes(h.stage)) sums.checkerRuns += h.calls;
    if (TOOL_STAGES.includes(h.stage)) sums.toolCalls += h.calls;
    physicalEvidence(h.work, h.physicalWork);
    const review = h.stage === 'review';
    check(review ? h.staff > 0 && h.work === 0 && h.calls === 0 : h.staff === 0 && h.work > 0 && h.calls > 0, 'A completed stage has unpaid or altered calls, work or staff.');
    check(MODEL_STAGES.includes(h.stage) ? h.inputTokens > 0 && h.outputTokens > 0 : h.inputTokens === 0 && h.outputTokens === 0, 'A completed stage has altered tokens.');
    if (h.stage === 'recover') {
      // A paid recovery pass reconciles saved work; it does not change which stage comes next.
      check(handoffs.has(index) && h.startedWeek === handoffs.get(index) && h.attempt === attempt && h.tool === null, 'A recovery pass appears outside its handoff.');
      continue;
    }
    const retry = retryAllowed && h.stage === 'plan' && h.attempt === attempt + 1;
    check((expected.includes(h.stage) && h.attempt === attempt) || retry, 'The stage sequence or retry identity was forged.');
    check(h.startedWeek === stageStart, 'A stage started outside its saved boundary.');
    if (retry) attempt += 1;
    if (h.stage === 'plan') lookups = 0;
    if (h.stage === 'lookup') {
      const tool = lookups < terms.readTools.length ? terms.readTools[lookups] : lookups === terms.readTools.length && configuration.mode === 'bounded' ? terms.readTools.at(-1) : undefined;
      check(h.tool === tool, 'A lookup read outside the order’s planned evidence.'); lookups += 1;
    } else check(h.tool === (h.stage === 'sandbox' ? 'run_sandbox_tests' : h.stage === 'action' ? terms.actionTool : null), 'A completed stage used an altered tool.');
    if (h.tool) check(configuration.tools.includes(h.tool), 'A prohibited tool appears in the completed history.');
    if (h.stage === 'action') {
      check(!actionRecord, 'An action was applied twice.'); actionRecord = h;
      check(configuration.mode === 'bounded' || history.some(item => item.stage === 'review' && item.attempt === attempt && item.index < index), 'An action was applied without an approved review.');
    }
    expected = nextStages(job, h.stage).filter(stage => stage !== 'draft' || lookups >= terms.readTools.length);
    if (h.stage === 'lookup' && lookups > terms.readTools.length) expected = ['draft'];
    retryAllowed = RETRY_STAGES.includes(h.stage); stageStart = h.completedWeek; last = h;
  }
  const current = history.filter(h => h.attempt === job.attempt && h.stage !== 'recover'), has = (stage: AgentStage) => current.some(h => h.stage === stage);
  const recovering = job.stage === 'recover';
  // Where the job stands: the next stage of its journal, a retry, or (once settled) the last stage.
  const settledAtLast = !!last && job.stage === last.stage && last.stage !== 'lookup' && (job.status === 'complete' || job.status === 'failed');
  const retried = !!last && retryAllowed && job.stage === 'plan' && job.attempt === last.attempt + 1;
  check(job.attempt === attempt + (retried ? 1 : 0) && (!retried || current.length === 0), 'The saved attempt differs from its journal.');
  if (recovering) check(!!job.recovery && history.length === parent!.steps && job.stageStartedWeek === job.recovery.startedWeek, 'A recovery pass is out of place.');
  else check(settledAtLast || retried || expected.includes(job.stage), 'The saved stage does not follow its journal.');
  if (!recovering) check(job.stageStartedWeek === (retried || !settledAtLast ? stageStart : last!.startedWeek), 'The saved stage start differs from its journal.');
  // Meters reconcile with the journal plus the stage in progress.
  numbers([job.stageWork, job.stagePhysicalWork, job.stageStaff]); physicalEvidence(job.stageWork, job.stagePhysicalWork);
  check(job.spentWork === sums.work + job.stageWork && job.physicalWork === sums.physicalWork + job.stagePhysicalWork && job.reviewStaff === sums.staff + job.stageStaff, 'Metered work does not reconcile with actual stage work.');
  const partial = job.stageWork > 0;
  const meter = (value: number, sum: number, grows: boolean) => check(value === sum || (partial && grows && value > sum), 'Metered tokens or calls do not reconcile with actual stage work.');
  meter(job.inputTokens, sums.inputTokens, MODEL_STAGES.includes(job.stage)); meter(job.outputTokens, sums.outputTokens, MODEL_STAGES.includes(job.stage));
  meter(job.modelCalls, sums.modelCalls, MODEL_STAGES.includes(job.stage)); meter(job.checkerRuns, sums.checkerRuns, CHECK_STAGES.includes(job.stage)); meter(job.toolCalls, sums.toolCalls, TOOL_STAGES.includes(job.stage));
  check(job.stage === 'review' ? job.stageWork === 0 && job.stagePhysicalWork === 0 : job.stageStaff === 0, 'Partial progress belongs to another stage.');
  if (settledAtLast) check(job.stageWork === 0 && job.stagePhysicalWork === 0 && job.stageStaff === 0, 'Terminal stage meters contain duplicate work.');
  if (partial || job.stageStaff > 0) {
    check(!settledAtLast && agentToolAllowed(job), 'Partial work used a prohibited tool or followed terminal settlement.');
    if (job.stage === 'review') check(job.humanDecision === 'approved', 'Paid human review began without approval.');
  }
  // The planner and the claims of the current attempt.
  check(Array.isArray(job.plannedTools) && job.plannedTools.every(tool => !!toolKind(tool)), 'The saved planner escaped its finite tool graph.');
  if (has('plan')) check(same(job.plannedTools.slice(0, terms.readTools.length), terms.readTools) && job.plannedTools.length <= terms.readTools.length + (configuration.mode === 'bounded' ? 1 : 0), 'The saved planner escaped its finite tool graph.');
  else check(job.plannedTools.length === 0, 'A plan exists without its paid planning step.');
  check(job.lookupIndex === current.filter(h => h.stage === 'lookup').length && job.lookupIndex <= job.plannedTools.length
    && current.filter(h => h.stage === 'lookup').every((h, index) => h.tool === job.plannedTools[index]), 'Executed lookups differ from the saved plan.');
  if (has('draft') && job.stage !== 'lookup') check(job.lookupIndex === job.plannedTools.length, 'A draft skipped a planned lookup.');
  for (const value of [job.claimedComplete, job.deliveredDraft, job.actionApplied, job.verifiedOutcome]) check(typeof value === 'boolean', 'A completion field is not boolean.');
  check([true, false, null].includes(job.checkerPassed) && [true, false, null].includes(job.actualSuccess) && [null, 'pending', 'approved', 'rejected'].includes(job.humanDecision), 'A saved claim or decision is invalid.');
  check(has('draft') ? ['useful', 'confident-error', 'false-refusal', 'clarification'].includes(job.draftOutcome as string) : job.draftOutcome === null, 'A draft outcome has no paid draft.');
  check(job.claimedComplete === (job.draftOutcome === 'useful' || job.draftOutcome === 'confident-error'), 'A completion claim differs from its draft.');
  if (has('sandbox') && (job.stage !== 'sandbox' || !settledAtLast)) check(job.claimedComplete, 'A rejected patch continued past its sandbox.');
  if (settledAtLast && job.stage === 'sandbox') check(!job.claimedComplete, 'A passing sandbox failed its order.');
  check(has('check') ? typeof job.checkerPassed === 'boolean' : job.checkerPassed === null, 'A checker result has no paid check.');
  if (job.checkerPassed) check(job.claimedComplete, 'A checker accepted a draft that claimed nothing.');
  if (has('check') && !(settledAtLast && job.stage === 'check')) check(job.checkerPassed === true, 'A rejected check continued.');
  if (settledAtLast && job.stage === 'check') check(job.checkerPassed === false, 'A passing check failed its order.');
  // Human approval: a review needs a decision before it runs, and only a review can approve.
  if (configuration.mode === 'bounded') check(job.humanDecision === null && !history.some(h => h.stage === 'review'), 'Bounded autonomy has a human review.');
  else if (has('review')) check(job.humanDecision === 'approved', 'A completed review has no approval.');
  else if (job.stage === 'review') {
    const allowed = { pending: ['awaiting-approval', 'failed', 'cancelled'], approved: ['running', 'paused', 'failed', 'cancelled'], rejected: ['cancelled'] }[job.humanDecision ?? 'pending'] ?? [];
    check(job.humanDecision !== null && allowed.includes(job.status), 'Human review has no explicit decision.');
  } else check(job.humanDecision === null, 'Human decision changed outside its approval step.');
  if (job.status === 'awaiting-approval') check(job.stage === 'review' && job.humanDecision === 'pending' && job.stageStaff === 0, 'Approval wait has unearned progress.');
  // Side effects, settlement and the customer's bill all follow the journal and the stored terms.
  const audited = history.some(h => h.stage === 'audit');
  check(job.actionApplied === !!actionRecord, 'An applied action differs from its journal.');
  check(job.receiptId === (actionRecord ? `${rootJobId}:action` : null), 'An action receipt identity was changed.');
  check(job.actualSuccess === (actionRecord ? job.draftOutcome === 'useful' : null), 'An action result differs from its draft.');
  check(job.verifiedOutcome === (audited && job.actualSuccess === true), 'A verified outcome has no paid audit.');
  const completed = job.status === 'complete', facts: LedgerFact[] = [];
  if (completed) {
    check(settledAtLast && ((last!.stage === 'audit' && job.verifiedOutcome) || (last!.stage === 'review' && configuration.mode === 'draft')), 'Completion lacks the required paid review or audit.');
    check(job.deliveredDraft === (invoiceBasis(job) === 'reviewed-draft') && job.invoiceId === `invoice:agent:${rootJobId}:${last!.completedWeek}` && job.billedCents === invoiceFee(job) && job.penaltyCents === 0 && job.permissionBlocks === 0, 'An invoice differs from the frozen customer terms.');
    facts.push({ id: job.invoiceId!, companyId: job.companyId, week: last!.completedWeek, sourceId: job.id, category: 'revenue', amountCents: job.billedCents, kind: 'receipt', label: '' });
  } else check(!job.deliveredDraft && job.invoiceId === null && job.billedCents === 0, 'An unfinished job was invoiced.');
  const penalised = job.status === 'failed' && settledAtLast && last!.stage === 'audit';
  if (penalised) {
    check(job.actualSuccess === false && job.penaltyCents === terms.failurePenaltyCents && job.permissionBlocks === 0, 'A penalty differs from the frozen customer terms.');
    facts.push({ id: `agent-penalty:${job.id}:${last!.completedWeek}`, companyId: job.companyId, week: last!.completedWeek, sourceId: job.id, category: 'operating', amountCents: job.penaltyCents, kind: 'expense', label: '' });
  } else check(job.penaltyCents === 0, 'A penalty has no failed customer audit.');
  if (job.status === 'failed' && !settledAtLast) {
    // Stopped before a stage: by a permission guard, or by a step, work or audit reserve.
    const permissionFailure = !agentToolAllowed(job), bound = job.steps >= configuration.maxSteps || job.spentWork >= configuration.workBudget || job.stage === 'action';
    check((permissionFailure && job.permissionBlocks === 1) || (bound && job.permissionBlocks === 0), 'Failure has no bound or permission cause.');
  } else check(job.permissionBlocks === 0, 'A live or cancelled job has a completed permission failure.');
  if (settledAtLast && job.status === 'failed' && RETRY_STAGES.includes(job.stage)) check(job.retries >= configuration.maxRetries || job.steps >= configuration.maxSteps || job.spentWork >= configuration.workBudget, 'A rejected proposal failed with retries left.');
  if (job.status === 'cancelled') check(!job.actionApplied, 'Cancellation erased an applied action’s mandatory audit.');
  if (isAgentTerminal(job)) check(job.completedWeek !== null && job.completedWeek >= Math.max(job.acceptedWeek, lastCompletion) && (!settledAtLast || job.completedWeek === last!.completedWeek), 'Terminal time predates its work.');
  else check(job.completedWeek === null, 'A live job has a settlement date.');
  if (job.actionApplied && !audited) {
    const recoveringAudit = recovering && parent?.stage === 'audit';
    check(['running', 'paused'].includes(job.status) && (job.stage === 'audit' || recoveringAudit) && configuration.maxSteps - job.steps >= (recoveringAudit ? 2 : 1) && configuration.workBudget > job.spentWork, 'An applied action escaped its mandatory paid audit obligation.');
  }
  if (actionRecord && actionRecord.index >= (parent?.steps ?? 0)) {
    // This execution applied the action: its receipt records exactly that.
    const receipt = state.slices.agents.actionReceipts[job.receiptId!];
    record(receipt, 'Action receipt'); keys(receipt, RECEIPT_KEYS, 'Action receipt');
    check(same(receipt, { id: job.receiptId, jobId: job.id, companyId: job.companyId, orderId: job.orderId, tool: terms.actionTool, week: actionRecord.completedWeek, caseCount: terms.caseCount, correct: job.actualSuccess, authorizedBy: configuration.mode === 'bounded' ? 'bounded-policy' : 'human' }), 'An action receipt changed its company, scope, authority, time or realized result.');
  }
  return facts;
}

/** Strict mode only: re-run every stage of the job through today's stage rules, from its own
 * stored terms, model snapshot and configuration, and require the saved journal, meters,
 * receipts and bills to match exactly. This cross-checks the engine's own output in tests.
 * It is not independent of today's formulas: stage costs (agentStageNeeds), the serving
 * family multipliers, the recovery pass cost and the outcome draws are re-derived, so a
 * player's save never depends on it. The order catalogue is never read. */
function replayJob(state: GameState, job: AgentJob, parent: AgentJob | undefined, source: AgentJob | undefined): LedgerFact[] {
  const slice = state.slices.agents;
  if (source) {
    check(!agentRecoveryBlock(source), 'A recovery reopened a settled outcome, permission failure, exhausted retry, or ineligible stage.');
    const needs = agentRecoveryRequirements(source);
    check(job.configuration.maxSteps >= needs.minimumSteps && job.configuration.workBudget >= needs.minimumBudget, 'Recovery erased previous limits or left its saved stage and audit unpaid.');
  }
  const replay = source ? createAgentRecovery(source, job.recovery!.rolloutId, job.recovery!.startedWeek, job.configuration.maxSteps, job.configuration.workBudget) : freshReplay(job);
  const replaySlice = createEmptyAgentsSlice(), facts: LedgerFact[] = []; replaySlice.jobs[job.id] = replay;
  if (parent) replaySlice.jobs[parent.id] = structuredClone(parent);
  if (source?.receiptId) replaySlice.actionReceipts[source.receiptId] = structuredClone(slice.actionReceipts[source.receiptId]);
  replaySlice.totalsByCompany[job.companyId] = { ...emptyAgentTotals(), accepted: 1 };
  for (const h of job.history.slice(parent?.steps ?? 0)) {
    check(!isAgentTerminal(replay) && h.index === replay.steps && h.stage === replay.stage && h.attempt === replay.attempt, 'Replay: the stage sequence or retry identity was forged.');
    check(h.startedWeek === replay.stageStartedWeek, 'Replay: a stage executed before admission or without a weekly boundary.');
    if (replay.status === 'awaiting-approval') { check(h.stage === 'review', 'Replay: approval was bypassed.'); replay.status = 'running'; replay.humanDecision = 'approved'; }
    const spec = agentStageNeeds(replay);
    check(agentToolAllowed(replay) && agentCanFundActionAudit(replay), 'Replay: a prohibited or unauditable action appears in the completed history.');
    check(h.work === spec.work && h.staff === spec.staff && h.tool === spec.tool && h.inputTokens === spec.inputTokens && h.outputTokens === spec.outputTokens && h.calls === spec.calls, 'Replay: a completed stage has unpaid or altered calls, work, tools or staff.');
    physicalEvidence(h.work - replay.stageWork, h.physicalWork - replay.stagePhysicalWork);
    countWork(replay, h); check(replay.spentWork <= job.configuration.workBudget, 'Replay: a completed stage exceeded total work.');
    completeAgentStage(replaySlice, replay, h.completedWeek, facts);
    check(same(replay.history[replay.history.length - 1], h), 'Replay: a stage journal changed its deterministic evidence or explanation.');
  }
  for (const field of ['stage', 'stageStartedWeek', 'steps', 'attempt', 'retries', 'lookupIndex', 'plannedTools', 'claimedComplete', 'draftOutcome', 'checkerPassed', 'deliveredDraft', 'actionApplied', 'actualSuccess', 'verifiedOutcome', 'receiptId', 'invoiceId', 'billedCents', 'penaltyCents'] as const) check(same(job[field], replay[field]), `Replay: saved ${field} is not supported by paid stage evidence.`);
  const spec = agentStageNeeds(replay);
  check(job.stageWork <= spec.work && job.stageStaff <= spec.staff, 'Replay: partial progress exceeds a stage requirement.');
  physicalEvidence(job.stageWork - replay.stageWork, job.stagePhysicalWork - replay.stagePhysicalWork);
  if (isAgentTerminal(replay)) check(job.stageWork === 0 && job.stagePhysicalWork === 0 && job.stageStaff === 0, 'Replay: terminal stage meters contain duplicate work.');
  if (job.stageWork > 0 || job.stageStaff > 0) check(!isAgentTerminal(replay) && agentCanFundActionAudit(job), 'Replay: partial work followed terminal settlement or cannot fund its audit.');
  countWork(replay, { work: job.stageWork, physicalWork: job.stagePhysicalWork, staff: job.stageStaff });
  for (const field of ['spentWork', 'physicalWork', 'reviewStaff', 'inputTokens', 'outputTokens', 'modelCalls', 'checkerRuns', 'toolCalls'] as const) check(job[field] === replay[field], `Replay: metered ${field} does not reconcile with actual stage work.`);
  if (isAgentTerminal(replay)) check(job.status === replay.status && job.completedWeek === replay.completedWeek && job.humanDecision === replay.humanDecision, 'Replay: terminal result differs from paid workflow evidence.');
  else {
    const budgetFailure = job.spentWork >= job.configuration.workBudget && job.stageWork < spec.work;
    if (job.status === 'failed' && job.permissionBlocks === 0) check(budgetFailure || !agentCanFundActionAudit(job) || job.steps >= job.configuration.maxSteps, 'Replay: failure has no bound cause.');
    if (job.stage !== 'review') check(job.humanDecision === replay.humanDecision, 'Replay: human decision changed outside its approval step.');
  }
  if (job.actionApplied) {
    check(same(slice.actionReceipts[job.receiptId!], replaySlice.actionReceipts[job.receiptId!]), 'Replay: an action receipt changed its company, scope, authority, time or realized result.');
    if (!job.history.some(h => h.stage === 'audit')) {
      const recovering = job.stage === 'recover' && source?.stage === 'audit';
      const audit = recovering ? agentStageNeeds(source!).work - source!.stageWork : 0;
      check(job.configuration.workBudget - job.spentWork >= spec.work - job.stageWork + audit, 'Replay: an applied action escaped its mandatory paid audit obligation.');
    }
  }
  return facts;
}
function freshReplay(job: AgentJob): AgentJob {
  return { ...structuredClone(job), completedWeek: null, status: 'running', stage: 'plan', stageStartedWeek: job.acceptedWeek, stageWork: 0, stagePhysicalWork: 0, stageStaff: 0,
    steps: 0, retries: 0, attempt: 0, lookupIndex: 0, plannedTools: [], spentWork: 0, physicalWork: 0, reviewStaff: 0, inputTokens: 0, outputTokens: 0, modelCalls: 0, checkerRuns: 0, toolCalls: 0,
    claimedComplete: false, draftOutcome: null, checkerPassed: null, humanDecision: null, deliveredDraft: false, actionApplied: false, actualSuccess: null, verifiedOutcome: false, permissionBlocks: 0,
    receiptId: null, invoiceId: null, billedCents: 0, penaltyCents: 0, lastBottleneck: '', history: [] };
}
function countWork(job: AgentJob, h: Pick<AgentStageRecord, 'work' | 'physicalWork' | 'staff'>): void {
  const spec = agentStageNeeds(job), token = (total: number, rounding: 'floor' | 'ceil' = 'floor') => spec.work ? mulDiv(h.work, total, spec.work, rounding) - mulDiv(job.stageWork, total, spec.work, rounding) : 0;
  check(h.work >= job.stageWork && h.physicalWork >= job.stagePhysicalWork && h.staff >= job.stageStaff, 'Replay: a recovery erased already-paid partial progress.');
  job.spentWork += h.work - job.stageWork; job.physicalWork += h.physicalWork - job.stagePhysicalWork; job.reviewStaff += h.staff - job.stageStaff;
  job.inputTokens += token(spec.inputTokens); job.outputTokens += token(spec.outputTokens);
  if (MODEL_STAGES.includes(job.stage)) job.modelCalls += token(spec.calls, 'ceil');
  if (CHECK_STAGES.includes(job.stage)) job.checkerRuns += token(spec.calls, 'ceil');
  if (TOOL_STAGES.includes(job.stage)) job.toolCalls += token(spec.calls, 'ceil');
  job.stageWork = h.work; job.stagePhysicalWork = h.physicalWork; job.stageStaff = h.staff;
}

export interface AgentValidationOptions {
  /** Also re-run every stage through today's stage rules. Defaults to strict engine mode. */
  replay?: boolean;
}
/** A saved job keeps the terms, model snapshot and limits it was accepted with. This checks
 * each job against its own stored terms, journal and meters, and the slice's records against
 * each other; it never compares a job with today's order table or stage costs. */
export function assertWave3AgentsState(state: GameState, _content: GameContent, options: AgentValidationOptions = {}): void {
  const replay = options.replay ?? strictEngine();
  const slice = state.slices.agents, company = state.slices.company;
  record(slice, 'Agent slice'); keys(slice, 'activeJobIds jobs actionReceipts invoices claims totalsByCompany', 'Agent slice');
  record(slice.jobs, 'Jobs'); record(slice.actionReceipts, 'Action receipts'); record(slice.claims, 'Intake claims'); record(slice.totalsByCompany, 'Totals');
  check(Array.isArray(slice.activeJobIds) && Array.isArray(slice.invoices), 'Histories must be bounded lists.');
  const owners = Object.keys(company.companies), owner = (companyId: string) => { id(companyId); check(Object.hasOwn(company.companies, companyId), 'A job belongs to an unknown company.'); };
  const past = (week: number) => { checkedInteger(week); check(week <= state.week, 'A record comes from a future week.'); };
  const orderIds = ALL_AGENT_ORDERS.map(order => order.id), knownOrder = (orderId: string) => isKnownOrRetired('orders', orderId, orderIds);
  const claimOwner = (key: string): string | undefined => owners.find(companyId => key.startsWith(companyId + ':') && knownOrder(key.slice(companyId.length + 1)) && agentClaimKey(companyId, key.slice(companyId.length + 1)) === key);
  check(Object.keys(slice.claims).length <= owners.length * (orderIds.length + RETIRED_IDS.orders.length), 'Intake claim history is unbounded.');
  for (const [key, cycle] of Object.entries(slice.claims)) {
    check(claimOwner(key), 'An intake claim has no known company and order.');
    checkedInteger(cycle); check(cycle <= state.week + 1, 'A future intake was claimed.');
  }
  check(Object.keys(slice.jobs).length <= owners.length * LIMITS.retainedJobs * (LIMITS.handoffs + 1), 'Job history exceeds its retention bound.');
  const characterFacts = Object.keys(company.postedFacts).filter(id => id.startsWith('agent-character:'));
  const expectedReceiptIds = new Set<string>(), expectedInvoices = new Map<string, LedgerFact>();
  const postedFact = (fact: LedgerFact) => {
    check(company.postedFacts[fact.id], 'A customer invoice or penalty has no posted company-ledger fact.');
    const entry = company.ledger.find(item => item.id === fact.id);
    if (entry) check(entry.companyId === fact.companyId && entry.kind === fact.kind && entry.amountCents === fact.amountCents && entry.category === fact.category && entry.week === fact.week && entry.sourceId === fact.sourceId, 'A workflow settlement differs from the company ledger.');
  };
  for (const [key, storedJob] of Object.entries(slice.jobs)) {
    record(storedJob, 'Job'); keys(storedJob, JOB_KEYS + (storedJob.recovery ? ' recovery' : '') + (storedJob.handedOffTo ? ' handedOffTo' : ''), 'Job'); id(key); check(key === storedJob.id, 'A job key and identity differ.'); owner(storedJob.companyId);
    let job = storedJob;
    if (storedJob.status === 'handed-off' || storedJob.handedOffTo) {
      id(storedJob.handedOffTo);
      const child = slice.jobs[storedJob.handedOffTo!];
      check(storedJob.status === 'handed-off' && child?.recovery?.parentJobId === key && child.recovery.rootJobId === agentRootJobId(storedJob), 'A handoff has no uniquely linked continuation.');
      check(storedJob.completedWeek !== null && (child.recovery!.parentStatus !== 'paused' || storedJob.completedWeek === child.recovery!.startedWeek), 'A handoff changed its stop boundary.');
      job = originalHandoffSource(storedJob, child);
    }
    numbers([job.cycle, job.acceptedWeek, job.stageStartedWeek, job.stageWork, job.stagePhysicalWork, job.stageStaff, job.steps, job.retries, job.attempt, job.lookupIndex, job.spentWork, job.physicalWork, job.reviewStaff, job.inputTokens, job.outputTokens, job.modelCalls, job.checkerRuns, job.toolCalls, job.permissionBlocks, job.billedCents, job.penaltyCents]);
    past(job.acceptedWeek); past(job.stageStartedWeek); if (job.completedWeek !== null) past(job.completedWeek);
    check(job.stageStartedWeek >= job.acceptedWeek, 'A stage started before admission.');
    // The stored terms are the customer's offer as accepted; they are history, not today's table.
    assertAgentJobTerms(job.terms);
    id(job.templateId); check(job.terms.id === job.templateId && knownOrder(job.templateId), 'A job names an unknown order or differs from its own terms.');
    const rootJobId = agentJobId(job.companyId, job.templateId, job.cycle);
    check(job.cycle <= job.acceptedWeek + 1 && job.orderId === `${job.templateId}@${job.cycle}` && (job.recovery ? job.recovery.rootJobId === rootJobId : job.id === rootJobId), 'A job changed its intake identity.');
    // The evidence key hashes saved identifiers only (seed, company, order, intake).
    check(job.evidenceKey === agentEvidenceKey(state.seed, job.companyId, job.templateId, job.cycle), 'A job rerolled its customer evidence.');
    check((slice.claims[agentClaimKey(job.companyId, job.templateId)] ?? -1) >= job.cycle, 'An accepted intake can reopen.');
    check(company.postedFacts[`agent-fee:${rootJobId}`], 'An accepted job has no posted intake charge.');
    const fee = company.ledger.find(entry => entry.id === `agent-fee:${rootJobId}`);
    if (fee) check(fee.companyId === job.companyId && fee.kind === 'expense' && fee.category === 'operating' && fee.week === job.acceptedWeek && fee.amountCents === job.terms.setupCents, 'The intake charge differs from the frozen customer terms.');
    assertConfigurationShape(job.configuration);
    // The admitted model: the snapshot copies the owned model's stored fields; held-out evidence predates admission.
    const model = state.slices.models.versions[job.model?.id], report = state.slices.models.reports[job.model?.reportId];
    record(job.model, 'Frozen model'); keys(job.model, 'id name family residentMU capabilityBps reliabilityBps behavior reportId characterTerms' + (job.model.workBps !== undefined ? ' architecture workBps' : '') + (model?.planner ? ' planner' : ''), 'Frozen model');
    if (job.model.planner) check(validPlannerTrait(job.model.planner), 'The saved planner multiplier is invalid.');
    check(model && model.companyId === job.companyId && report && report.companyId === job.companyId && report.modelId === model.id && report.heldOut && isCapabilitySuite(report.suiteId) && report.week <= job.acceptedWeek, 'A model lacks owned, prior capability evidence.');
    record(job.model.behavior, 'Frozen behavior'); keys(job.model.behavior, 'confidentErrorBps falseRefusalBps', 'Frozen behavior');
    numbers([job.model.behavior.confidentErrorBps, job.model.behavior.falseRefusalBps]); check(job.model.behavior.confidentErrorBps <= 10000 && job.model.behavior.falseRefusalBps <= 10000, 'A frozen behavior rate exceeds 100%.');
    const stored = (item: typeof job.model | typeof model) => ({ id: item.id, name: item.name, family: item.family, residentMU: item.residentMU, capabilityBps: item.capabilityBps, reliabilityBps: item.reliabilityBps, ...(item.planner ? { planner: item.planner } : {}) });
    check(same(stored(job.model), stored(model))
      && (!model.behavior || same(job.model.behavior, model.behavior)), 'The admitted model snapshot was changed.');
    const character = job.model.characterTerms;
    if (character !== null) {
      record(character, 'Accepted character terms');
      keys(character, 'boundedOverreachBps reviewStaffMultiplierBps plannerRepeatBps skillBonus', 'Accepted character terms');
      numbers([character.boundedOverreachBps, character.reviewStaffMultiplierBps, character.plannerRepeatBps]);
      check(character.boundedOverreachBps <= 10000 && character.reviewStaffMultiplierBps > 0 && character.reviewStaffMultiplierBps <= 20000
        && character.plannerRepeatBps > 0 && character.plannerRepeatBps <= 10000 && !!model.modelDesign?.studio.characterForecast,
      'Accepted agent character terms are outside their bounds.');
      if (character.skillBonus !== null) {
        const bonus = character.skillBonus;
        record(bonus, 'Frozen skill bonus'); keys(bonus, 'domain scoreBps', 'Frozen skill bonus');
        check(Object.hasOwn(job.model.capabilityBps, bonus.domain) && Number.isSafeInteger(bonus.scoreBps)
          && bonus.scoreBps >= job.model.capabilityBps[bonus.domain] && bonus.scoreBps <= 10000, 'A frozen agent skill bonus is invalid.');
      }
      check(company.postedFacts[agentCharacterProofId(job)] === true, 'Agent character terms differ from the proof posted at intake.');
    }
    check(characterFacts.filter(id => id.startsWith(`agent-character:${rootJobId}:`)).length === (character ? 1 : 0), 'Agent character terms lost or duplicated their intake proof.');
    // The serving speed is stored with the snapshot; it is bounded here, not re-derived from today's design table.
    if (job.model.workBps !== undefined) { checkedInteger(job.model.workBps); check(job.model.workBps >= 1 && job.model.workBps <= 100_000 && job.model.architecture === model.architecture && (model.architecture === 'sparse' || !!model.runtimeVariant), 'The saved serving speed is invalid.'); }
    else check(model.architecture !== 'sparse' && !model.runtimeVariant, 'The saved serving speed is missing.');
    const bonus = character?.skillBonus;
    const effective = bonus ? { ...job.model.capabilityBps, [bonus.domain]: bonus.scoreBps } : job.model.capabilityBps;
    check((same(report.capabilityBps, job.model.capabilityBps) || same(report.capabilityBps, effective)) && report.reliabilityBps === job.model.reliabilityBps, 'The held-out report does not describe this frozen model.');
    if (job.terms.coding) check(job.configuration.verification === 'independent' && job.configuration.tools.every(tool => [...job.terms.readTools, 'run_sandbox_tests', job.terms.actionTool].includes(tool)), 'Coding work lacks independent verification or crossed workflow families.');
    else check(job.configuration.tools.every(tool => toolKind(tool) !== 'test'), 'Permissions crossed workflow families.');
    text(job.lastBottleneck, 'A job explanation');
    let parent: AgentJob | undefined, source: AgentJob | undefined;
    if (job.recovery) {
      const recovery = job.recovery;
      record(recovery, 'Recovery'); keys(recovery, 'rootJobId parentJobId rolloutId generation startedWeek parentStatus', 'Recovery');
      id(recovery.rootJobId); id(recovery.parentJobId); id(recovery.rolloutId); past(recovery.startedWeek);
      check((recovery.generation === 1 || recovery.generation === 2) && ['paused', 'failed'].includes(recovery.parentStatus), 'A recovery escaped its bounded chain or changed its parent disposition.');
      parent = slice.jobs[recovery.parentJobId];
      check(parent && parent.handedOffTo === job.id && parent.status === 'handed-off' && recovery.parentJobId === (recovery.generation === 1 ? rootJobId : agentRecoveryJobId(rootJobId, recovery.generation - 1)) && job.id === agentRecoveryJobId(rootJobId, recovery.generation), 'A recovery lost its parent, forked, or invented an execution identity.');
      check(parent.companyId === job.companyId && agentRootJobId(parent) === rootJobId && (parent.recovery?.generation ?? 0) + 1 === recovery.generation, 'A recovery crossed an owner or order boundary.');
      const rollout = state.slices.research.systemRollouts?.[recovery.rolloutId];
      check(rollout?.companyId === job.companyId && rollout.method === 'action-receipts' && rollout.status === 'active' && rollout.readyWeek !== null && rollout.readyWeek <= recovery.startedWeek, 'Recovery preceded its paid implementation and activation.');
      check(recovery.startedWeek > Math.max(parent.acceptedWeek, parent.history.at(-1)?.completedWeek ?? parent.acceptedWeek) && (recovery.parentStatus !== 'failed' || (parent.completedWeek !== null && parent.completedWeek < recovery.startedWeek)), 'A recovery began before the saved execution stopped.');
      source = originalHandoffSource(parent, job);
      check(!recoverySourceBlocked(source), 'A recovery reopened a settled outcome, permission failure, exhausted retry, or ineligible stage.');
      check(job.configuration.maxSteps >= Math.max(source.configuration.maxSteps, source.steps + 2 + (source.stage === 'action' ? 1 : 0)) && job.configuration.workBudget >= source.configuration.workBudget && job.configuration.workBudget > source.spentWork, 'Recovery erased previous limits or left its saved stage and audit unpaid.');
      for (const field of ['acceptedWeek', 'orderId', 'templateId', 'cycle', 'evidenceKey', 'model', 'terms'] as const) check(same(job[field], parent[field]), 'A recovery changed frozen customer or model evidence.');
      check(same(job.configuration, { ...parent.configuration, maxSteps: job.configuration.maxSteps, workBudget: job.configuration.workBudget }), 'A recovery changed tools, retry limits, mode, or verification.');
      check(job.history.length >= parent.history.length && same(job.history.slice(0, parent.history.length), parent.history), 'A recovery rewrote or omitted paid parent history.');
      if (job.history.length > parent.history.length) check(job.history[parent.history.length].stage === 'recover', 'A continuation skipped its paid recovery pass.');
      check(!company.postedFacts[`agent-fee:${job.id}`], 'A continuation charged a second intake fee.');
    }
    const facts = assertJobHistory(state, job, parent, rootJobId);
    if (replay) {
      const replayed = replayJob(state, job, parent, source);
      check(same(replayed.map(fact => [fact.id, fact.companyId, fact.week, fact.sourceId, fact.category, fact.amountCents, fact.kind]), facts.map(fact => [fact.id, fact.companyId, fact.week, fact.sourceId, fact.category, fact.amountCents, fact.kind])), 'Replay: settlement differs from the saved journal.');
    }
    if (job.actionApplied) { check(!!slice.actionReceipts[job.receiptId!], 'An applied action has no durable receipt.'); expectedReceiptIds.add(job.receiptId!); }
    for (const fact of facts) { postedFact(fact); if (fact.kind === 'receipt') expectedInvoices.set(fact.id, fact); }
  }
  check(same(Object.keys(slice.actionReceipts).sort(), [...expectedReceiptIds].sort()), 'An orphan or duplicate action receipt exists.');
  for (const receiptId of expectedReceiptIds) check(Object.values(slice.jobs).some(job => job.id === slice.actionReceipts[receiptId].jobId && job.history.some(h => h.stage === 'action') && agentRootJobId(job) + ':action' === receiptId), 'An action receipt names no job that applied it.');
  check(slice.invoices.length <= owners.length * LIMITS.invoices && new Set(slice.invoices.map(item => item.id)).size === slice.invoices.length, 'Invoice history is unbounded or contains duplicates.');
  for (const invoice of slice.invoices) {
    record(invoice, 'Invoice'); keys(invoice, 'id jobId companyId week basis amountCents caseCount', 'Invoice'); id(invoice.id); owner(invoice.companyId); numbers([invoice.week, invoice.amountCents, invoice.caseCount]);
    const job = slice.jobs[invoice.jobId], expected = expectedInvoices.get(invoice.id);
    check(job && expected && job.invoiceId === invoice.id && invoice.companyId === job.companyId && invoice.week === expected.week && invoice.amountCents === expected.amountCents && invoice.caseCount === job.terms.caseCount, 'An invoice is not backed by its retained completed job.');
    check(invoice.basis === invoiceBasis(job), 'Invoice basis misrepresents model claims as accepted outcomes.');
  }
  const expectedActive = Object.values(slice.jobs).filter(job => !isAgentTerminal(job)).map(job => job.id).sort();
  check(same(slice.activeJobIds, expectedActive), 'The active job alias lost or invented a paused or waiting order.');
  const maxFee = AGENT_TERM_BOUNDS.outcomeFeeCents[1], maxPenalty = AGENT_TERM_BOUNDS.failurePenaltyCents[1];
  for (const companyId of owners) {
    const jobs = Object.values(slice.jobs).filter(job => job.companyId === companyId), active = jobs.filter(job => !isAgentTerminal(job)), leaves = jobs.filter(job => !job.handedOffTo);
    check(active.length <= LIMITS.activeJobs && leaves.length - active.length <= LIMITS.retainedJobs && jobs.length <= leaves.length * (LIMITS.handoffs + 1) && slice.invoices.filter(item => item.companyId === companyId).length <= LIMITS.invoices, 'Per-company retained history exceeds its bounds.');
    const total = slice.totalsByCompany[companyId];
    if (!total) { check(jobs.length === 0 && !Object.keys(slice.claims).some(key => claimOwner(key) === companyId), 'An accepted order has no cumulative totals.'); continue; }
    record(total, 'Cumulative totals'); keys(total, 'accepted complete failed deliveredDrafts verifiedOutcomes revenueCents penaltyCents', 'Cumulative totals'); numbers(Object.values(total));
    const maxIntakes = (orderIds.length + RETIRED_IDS.orders.length) * (state.week + 2);
    check(total.accepted >= leaves.length && total.accepted <= maxIntakes && total.complete + total.failed <= total.accepted && total.deliveredDrafts <= total.complete && total.verifiedOutcomes <= total.complete, 'Cumulative counts exceed finite customer intake.');
    check(total.complete >= jobs.filter(job => job.status === 'complete').length && total.failed >= jobs.filter(job => job.status === 'failed').length && total.deliveredDrafts >= jobs.filter(job => job.deliveredDraft).length && total.verifiedOutcomes >= jobs.filter(job => job.verifiedOutcome).length, 'Totals lost retained job outcomes.');
    check(total.revenueCents >= jobs.reduce((sum, job) => sum + job.billedCents, 0) && total.revenueCents <= total.complete * maxFee && total.penaltyCents >= jobs.reduce((sum, job) => sum + job.penaltyCents, 0) && total.penaltyCents <= total.failed * maxPenalty, 'Cumulative money exceeds supported customer settlement.');
  }
  for (const companyId of Object.keys(slice.totalsByCompany)) owner(companyId);
}


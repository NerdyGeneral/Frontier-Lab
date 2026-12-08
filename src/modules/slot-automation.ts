import { datasetAvailableForNewWork } from './dataset-availability';
import { isActiveLabJob } from '../contracts/wave1';
import { AUTOMATIONS, AUTOMATION_RULES } from '../content/slots';
import { AUTOMATION_IDS, isRetiredAutomation, isRetiredSlot, SLOT_IDS, slotAssignmentId } from '../contracts/fleet';
import type { AutomationId, AutomationLogEntry, AutomationSetting, SlotAssignment } from '../contracts/fleet';
import type { CommandPayload, CommandQuote, GameCommand, GameContent, GameState, Rejection } from '../contracts/types';
import { inCashCrisis, isBankrupt } from '../core/cash-crisis';
import { mulDiv } from '../core/math';
import { drawOnce } from '../core/random';
import { getKnownWeeklyBaseCost, reservedCash } from '../core/selectors';
import { promptResponseOpen } from './incidents';
import { automaticCanaryDecision } from './release-canary';
import { getResearchView } from './research';
import { industryAutomationCandidate } from './industry-automation';
import { isIndustrySlot, validSlotScope } from './industry-slots';
import { containmentAutomationCandidate } from './world-containment';
import { governmentAutomationCandidate } from './world-government';
import { intelligenceAutomationCandidate } from './world-intelligence';

type Admit = (command: GameCommand) => { rejection?: Rejection; quote?: CommandQuote };
const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

function candidate(state: GameState, content: GameContent, assignment: SlotAssignment, automation: AutomationId, settings: AutomationSetting): CommandPayload | undefined {
  const companyId = assignment.companyId;
  const queued = state.queuedCommands.filter(command => command.companyId === companyId).map(command => command.payload);
  switch (automation) {
    case 'auto-queue-research': {
      if (!settings.targetResearchId || queued.some(payload => payload.kind === 'start_research')
        || Object.values(state.slices.research.projects).some(project => project.companyId === companyId && project.status === 'running')) return;
      const views = getResearchView(state, companyId, content);
      if (views.find(row => row.id === settings.targetResearchId)?.status === 'complete') return;
      const definitions = new Map(content.research.map(definition => [definition.id, definition]));
      const chain = new Set<string>();
      const visit = (id: string) => {
        if (chain.has(id)) return;
        chain.add(id);
        definitions.get(id)?.requires.forEach(visit);
      };
      visit(settings.targetResearchId);
      const next = views.filter(row => chain.has(row.id) && row.status === 'available' && row.feeCents <= (settings.maxFeeCents ?? 0))
        .sort((a, b) => a.feeCents - b.feeCents || byId(a, b))[0];
      if (next) return { kind: 'start_research', researchId: next.id };
      break;
    }
    case 'auto-prepare-data': {
      if (content.preparation.feeCents > (settings.maxFeeCents ?? 0)) return;
      const jobs = new Set(Object.values(state.slices.data.preparationJobs).filter(job => job.companyId === companyId && isActiveLabJob(job.status)).map(job => job.packetId));
      const packet = Object.values(state.slices.data.packets).filter(item => (item.companyId ?? state.playerCompanyId) === companyId
        && !item.prepared && !jobs.has(item.id) && datasetAvailableForNewWork(state, companyId, item.id)
        && !queued.some(payload => payload.kind === 'prepare_data' && payload.packetId === item.id)).sort(byId)[0];
      if (packet) return { kind: 'prepare_data', packetId: packet.id };
      break;
    }
    case 'auto-renew-business': {
      const contract = Object.values(state.slices.products.commercialContracts).filter(item => item.companyId === companyId
        && item.status === 'active' && !item.autoRenew && (item.lastUsage?.serviceBps ?? 0) >= AUTOMATION_RULES.renewMinimumServiceBps
        && !queued.some(payload => payload.kind === 'set_business_renewal' && payload.contractId === item.id)).sort(byId)[0];
      if (contract) return { kind: 'set_business_renewal', contractId: contract.id, renew: true };
      break;
    }
    case 'auto-promote-canary': {
      const canary = Object.values(state.slices.products.canaryReleases ?? {}).filter(item => item.companyId === companyId
        && item.status === 'qualified' && state.slices.products.preparedReleases?.[item.releaseId]?.status === 'ready'
        && automaticCanaryDecision(state, item).status === 'qualified'
        && !queued.some(payload => payload.kind === 'promote_prepared_release' && payload.releaseId === item.releaseId)).sort(byId)[0];
      if (canary) return { kind: 'promote_prepared_release', releaseId: canary.releaseId };
      break;
    }
    case 'auto-investigate-incidents': {
      const incident = Object.values(state.slices.fleet.incidents).filter(item => item.companyId === companyId
        && item.status === 'open' && item.respondByWeek >= state.week + 1
        && !queued.some(payload => payload.kind === 'respond_to_incident' && payload.incidentId === item.id))
        .sort((a, b) => Number(!promptResponseOpen(a, state.week + 1)) - Number(!promptResponseOpen(b, state.week + 1)) || a.week - b.week || byId(a, b))[0];
      if (incident) return { kind: 'respond_to_incident', incidentId: incident.id, response: 'investigate' };
      break;
    }
    case 'certification-renewal': case 'tender-bidding':
      return governmentAutomationCandidate(state, assignment, automation, settings);
    case 'incident-response': case 'channel-maintenance':
      return containmentAutomationCandidate(state, assignment, automation);
    case 'tender-watch':
      return intelligenceAutomationCandidate(state, assignment);
    default:
      return industryAutomationCandidate(state, assignment, automation, content);
  }
}

export function advanceSlotAutomation(state: GameState, content: GameContent, admit: Admit): void {
  const assignments = Object.values(state.slices.fleet.assignments).filter(assignment => !isRetiredSlot(assignment.slotId) && assignment.status === 'active'
    && Object.keys(assignment.automation).length).sort(byId);
  if (!assignments.length) return;
  const entries: AutomationLogEntry[] = [];
  let updatedAssignments: GameState['slices']['fleet']['assignments'] | undefined;
  const log = (assignment: SlotAssignment, automationId: AutomationId, outcome: AutomationLogEntry['outcome'], message: string, commandId: string | null = null,
    upfrontCostCents?: number) => {
    entries.push({ id: `automation-log:${assignment.id}:${automationId}:${state.week}`, companyId: assignment.companyId, assignmentId: assignment.id,
      automationId, week: state.week, outcome, commandId, message, ...(upfrontCostCents === undefined ? {} : { upfrontCostCents }) });
  };
  for (const assignment of assignments) {
    const owner = assignment.companyId, company = state.slices.company.companies[owner];
    const receipt = state.slices.fleet.receipts[assignment.id];
    if (isBankrupt(company) || !receipt || receipt.week !== state.week || !receipt.executedCUw || receipt.fault) continue;
    for (const id of AUTOMATION_IDS) {
      if (isRetiredAutomation(id)) continue;
      const settings = assignment.automation[id];
      if (!settings) continue;
      const definition = AUTOMATIONS[id], planning = receipt.planningBps;
      if (planning < definition.minPlanningBps) {
        updatedAssignments ??= { ...state.slices.fleet.assignments };
        const current = updatedAssignments[assignment.id];
        const automation = { ...current.automation };
        delete automation[id];
        updatedAssignments[assignment.id] = { ...current, automation };
        log(assignment, id, 'blocked', `${definition.name}. Planning ${planning / 100} is below ${definition.minPlanningBps / 100}.`);
        continue;
      }
      if (inCashCrisis(state, owner) && !definition.allowedInCrisis) {
        log(assignment, id, 'waited', `${definition.name}. Waiting for the cash crisis to clear.`);
        continue;
      }
      const payload = candidate(state, content, assignment, id, settings);
      if (!payload) continue;
      const chance = Math.min(10_000, AUTOMATION_RULES.baseActBps + (planning - definition.minPlanningBps) * AUTOMATION_RULES.actSlopePerBps);
      if (drawOnce(state.seed, `automation:${assignment.id}:${id}:${state.week}`) * 10_000 >= chance) {
        log(assignment, id, 'waited', `${definition.name}. The model will look again next week.`);
        continue;
      }
      const command: GameCommand = { id: `automation-${state.nextId}`, companyId: owner, issuedForWeek: state.week + 1, payload };
      const { rejection, quote } = admit(command);
      if (rejection || !quote || state.queuedCommands.length >= 128) {
        log(assignment, id, 'blocked', rejection?.message ?? 'The command queue is full.');
        continue;
      }
      const reserve = mulDiv(getKnownWeeklyBaseCost(state, content, { companyId: owner }), AUTOMATION_RULES.cashGuardWeeks, 1);
      if (company.cashCents - reservedCash(state, owner) - quote.upfrontCostCents < reserve) {
        log(assignment, id, 'blocked', `${definition.name}. Queuing it would cross the operating cash reserve.`);
        continue;
      }
      command.reservedCents = quote.upfrontCostCents;
      state.nextId++;
      state.queuedCommands.push(command);
      log(assignment, id, 'queued', quote.summary, command.id, isIndustrySlot(assignment.slotId) ? quote.upfrontCostCents : undefined);
      break;
    }
  }
  if (entries.length || updatedAssignments) state.slices.fleet = { ...state.slices.fleet,
    assignments: updatedAssignments ?? state.slices.fleet.assignments,
    automationLog: [...state.slices.fleet.automationLog, ...entries].slice(-AUTOMATION_RULES.maxLogEntries) };
}

/** A retained record must link to an owned slot and an ordinary queued command when it is still pending. */
export function assertSlotAutomationLog(state: GameState): void {
  const entries = state.slices.fleet.automationLog;
  if (!Array.isArray(entries) || entries.length > AUTOMATION_RULES.maxLogEntries) throw new Error('Fleet automation history exceeds its limit.');
  const ids = new Set<string>();
  for (const entry of entries) {
    const slotId = SLOT_IDS.find(id => entry.assignmentId === slotAssignmentId(entry.companyId, id)
      || entry.assignmentId.startsWith(slotAssignmentId(entry.companyId, id) + ':'));
    const base = slotId ? slotAssignmentId(entry.companyId, slotId) : '';
    const scopeId = entry.assignmentId === base ? undefined : entry.assignmentId.slice(base.length + 1);
    if (!slotId || !validSlotScope(state, entry.companyId, slotId, scopeId) || !Object.hasOwn(state.slices.company.companies, entry.companyId)
      || !AUTOMATION_IDS.includes(entry.automationId) || AUTOMATIONS[entry.automationId].slotId !== slotId
      || !Number.isSafeInteger(entry.week) || entry.week < 0 || entry.week > state.week
      || entry.id !== `automation-log:${entry.assignmentId}:${entry.automationId}:${entry.week}` || ids.has(entry.id)
      || !['queued', 'waited', 'blocked'].includes(entry.outcome) || typeof entry.message !== 'string' || !entry.message
      || entry.upfrontCostCents !== undefined && (entry.outcome !== 'queued' || !isIndustrySlot(slotId)
        || !Number.isSafeInteger(entry.upfrontCostCents) || entry.upfrontCostCents < 0)
      || (entry.outcome === 'queued' ? typeof entry.commandId !== 'string' || !/^automation-\d+$/.test(entry.commandId) : entry.commandId !== null))
      throw new Error('Fleet automation history is invalid.');
    ids.add(entry.id);
    const pending = state.queuedCommands.find(command => command.id === entry.commandId);
    if (pending && (pending.companyId !== entry.companyId || pending.issuedForWeek !== entry.week + 1))
      throw new Error('Queued Fleet automation has the wrong owner or week.');
  }
}

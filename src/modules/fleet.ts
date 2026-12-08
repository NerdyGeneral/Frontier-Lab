import { servingModelBinding } from './serving-model-binding';
import { AUTOMATIONS, REVIEW_RULES, SLOT_DEFINITIONS, SLOT_EFFECT_RULES } from '../content/slots';
import { INCIDENT_RESPONSES, INCIDENT_RULES, INCIDENT_TYPES } from '../content/incidents';
import { FLEET_COMMANDS, isRetiredSlot, RETIRED_MAINTENANCE_SLOT_REASON, slotAssignmentId } from '../contracts/fleet';
import type { FleetCommand, FleetSlice, IncidentRecord, SlotAssignment, SlotEffect, SlotId, SlotOversightBps } from '../contracts/fleet';
import type { CommandQuote, DomainModule, DomainResult, GameCommand, GameState, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import { isBankrupt } from '../core/cash-crisis';
import { checkedAdd, formatUnits, mulDiv } from '../core/math';
import { modelExecutionHints } from './model-runtime';
import { legacyAssistantAssignment, legacyAssistantCapabilityReport, validateLegacyAssistantCommand } from './legacy-research-assistant';
import { researchAssistantUpgrade } from './research-gates';
import { slotDemand, slotEligibility, slotExecutedOutput, slotForecast, slotForecastForDemand, slotLogs, slotRiskMicro,
  researchAssistantTrialTargets, slotMonitorCoverage, slotStaffEffectUnits, slotSupportReliefBps, slotUnlockReason } from './slot-math';
import type { SlotForecast } from './slot-math';
import { formatWorkPoints, WORK_POINT_LABELS } from './workforce-points';
import { drawPublicIncidents, lateTrustRecoveryBps } from './incidents';
import { integrityIncidentsThisWeek } from './world-integrity-cases';
import { applyIncidentResponse, quoteIncidentResponse, validateIncidentResponse } from './incident-response';
import { applySlotAutomationCommand, quoteSlotAutomationCommand, validateSlotAutomationCommand } from './slot-automation-command';
import { validSlotScope } from './industry-slots';
import { modelUnavailableReason } from './world-model-availability';

export function emptyFleetSlice(): FleetSlice {
  return { assignments: {}, receipts: {}, incidents: {}, automationLog: [], archive: [] };
}

export { slotAssignmentId } from '../contracts/fleet';
const slotRequestId = (assignmentId: string): string => `slot:${assignmentId}`;
const existingAssignment = (state: Readonly<GameState>, companyId: string, slotId: SlotId, scopeId?: string) =>
  state.slices.fleet.assignments[slotAssignmentId(companyId, slotId, scopeId)];
const rejected = (code: Rejection['code'], message: string): Rejection => ({ code, message });

function isFleetPayload(payload: GameCommand['payload']): payload is FleetCommand {
  return FLEET_COMMANDS.some(kind => payload.kind === kind);
}

function validateFleetCommand(state: Readonly<GameState>, command: GameCommand, content: import('../contracts/types').GameContent): Rejection | undefined {
  const { companyId, payload } = command;
  if (payload.kind === 'configure_research_assistant') return validateLegacyAssistantCommand(state, command);
  if (!isFleetPayload(payload)) return rejected('INVALID_COMMAND', 'Choose a model slot command.');
  if (payload.kind === 'respond_to_incident') return validateIncidentResponse(state, command);
  if (payload.kind === 'set_slot_automation') return validateSlotAutomationCommand(state, command, content);
  if (!Object.hasOwn(SLOT_DEFINITIONS, payload.slotId)) return rejected('INVALID_COMMAND', 'Choose an available model slot.');
  if (isRetiredSlot(payload.slotId) && payload.kind !== 'clear_model_slot') return rejected('NOT_READY', RETIRED_MAINTENANCE_SLOT_REASON);
  if (!validSlotScope(state, companyId, payload.slotId, payload.scopeId))
    return rejected('NOT_READY', 'Choose a model slot on an owned fabrication line, or a company-level slot.');
  const slot = SLOT_DEFINITIONS[payload.slotId], assignment = existingAssignment(state, companyId, slot.id, payload.scopeId);
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === companyId
    && ((isFleetPayload(other.payload) && 'slotId' in other.payload && other.payload.slotId === slot.id && other.payload.scopeId === payload.scopeId)
      || (slot.id === 'research-assistant' && other.payload.kind === 'configure_research_assistant')))) {
    return rejected('ALREADY_ACTIVE', 'This slot already has a queued change.');
  }
  if (payload.kind === 'assign_model_slot' || payload.kind === 'configure_model_slot') {
    const { minCU, maxCU, stepCU } = slot.scale;
    if (payload.scaleCU < minCU || payload.scaleCU > maxCU || payload.scaleCU % stepCU !== 0
      || !REVIEW_RULES.oversightChoicesBps.some(value => value === payload.oversightBps)) {
      return rejected('INVALID_ALLOCATION', 'Set a supported compute limit and oversight share.');
    }
  }
  if (payload.kind === 'assign_model_slot') {
    const unlock = slotUnlockReason(state, companyId, slot.id);
    if (unlock) return rejected('NOT_READY', unlock);
    if (state.slices.models.versions[payload.modelId]?.companyId !== companyId) {
      return rejected('INVALID_COMMAND', 'Choose a model your company owns.');
    }
    const eligibility = slotEligibility(state, companyId, slot.id, payload.modelId, payload.reportId);
    if (eligibility) return rejected('NOT_READY', eligibility);
    if (assignment?.modelId === payload.modelId && assignment.reportId === payload.reportId) {
      return rejected('NO_IMPROVEMENT', 'This model version and report are already assigned.');
    }
    return;
  }
  if (!assignment) return rejected('NOT_READY', 'Assign a model to this slot first.');
  if (payload.kind === 'set_slot_paused' && !payload.paused) {
    const unavailable = modelUnavailableReason(state, assignment.modelId);
    if (unavailable) return rejected('NOT_READY', unavailable);
  }
  if (payload.kind === 'set_slot_paused' && payload.paused === (assignment.status === 'paused')) {
    return rejected('NO_IMPROVEMENT', payload.paused ? 'This model slot is already paused.' : 'This model slot is already active.');
  }
  if (payload.kind === 'configure_model_slot' && assignment.scaleCU === payload.scaleCU && assignment.oversightBps === payload.oversightBps) {
    return rejected('NO_IMPROVEMENT', 'Choose a different compute limit or oversight share.');
  }
}

function percent(bps: number): string {
  return `${bps / 100}%`;
}

function forecastSummary(slotId: SlotId, forecast: SlotForecast): string {
  const slot = SLOT_DEFINITIONS[slotId], staff = slot.unit === 'research-staff' || slot.unit === 'data-staff';
  const output = slot.unit === 'effect' ? `${percent(forecast.outputBps)} of the operating baseline` : staff
    ? `${formatWorkPoints(forecast.outputUnits)} of ${formatWorkPoints(forecast.demandUnits)} ${WORK_POINT_LABELS[slot.baselineRole]} points`
    : `${forecast.outputUnits.toLocaleString('en-US')} of ${forecast.demandUnits.toLocaleString('en-US')} ${slot.unit}`;
  const risk = (forecast.riskMicro * 52 / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const automation = forecast.qualifiedAutomations.map(id => AUTOMATIONS[id].name).join(', ');
  return `Fit ${percent(forecast.fitBps)}. Forecast ${output} using ${formatUnits(forecast.needCUw)} CU-weeks, ${formatUnits(forecast.memoryMU)} MU, and ${formatWorkPoints(forecast.oversightStaff)} ${WORK_POINT_LABELS[slot.oversightRole]} points for review. Expected ${slot.riskOutcome === 'fault' ? 'faults' : 'incidents'} per year ${risk}.${automation ? ` Qualifies for ${automation}.` : ''}`;
}

function quoteFleetCommand(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const { companyId, payload } = command;
  if (payload.kind === 'configure_research_assistant') {
    return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: 'Apply the saved research assistant setup to its model slot.' };
  }
  if (!isFleetPayload(payload)) throw new Error('Expected a model slot command.');
  if (payload.kind === 'respond_to_incident') return quoteIncidentResponse(state, command);
  if (payload.kind === 'set_slot_automation') return quoteSlotAutomationCommand(state, command);
  const slot = SLOT_DEFINITIONS[payload.slotId], assignment = existingAssignment(state, companyId, slot.id, payload.scopeId);
  const forecast = (modelId: string, reportId: string, scaleCU: number, oversightBps: number) =>
    slotForecast(state, companyId, slot.id, modelId, reportId, scaleCU, oversightBps)!;
  let summary: string;
  switch (payload.kind) {
    case 'assign_model_slot': {
      const next = forecast(payload.modelId, payload.reportId, payload.scaleCU, payload.oversightBps);
      const model = state.slices.models.versions[payload.modelId];
      summary = `Assign ${model.name} to ${slot.name}. ${forecastSummary(slot.id, next)}`;
      if (assignment) {
        const old = forecast(assignment.modelId, assignment.reportId, assignment.scaleCU, assignment.oversightBps);
        summary += ` Replaces ${state.slices.models.versions[assignment.modelId].name} (fit ${percent(old.fitBps)}) with ${model.name} (fit ${percent(next.fitBps)}).`;
      }
      break;
    }
    case 'clear_model_slot': {
      const model = state.slices.models.versions[assignment.modelId];
      summary = isRetiredSlot(slot.id) ? `Archive the retired ${slot.name} assignment.`
        : `Clear ${slot.name} and free up to ${formatUnits(assignment.scaleCU)} CU and ${formatUnits(model.residentMU)} MU from next week.`;
      break;
    }
    case 'set_slot_paused':
      summary = `${payload.paused ? 'Pause' : 'Resume'} ${slot.name}.`;
      break;
    case 'configure_model_slot':
      summary = `Configure ${slot.name}. ${forecastSummary(slot.id, forecast(assignment.modelId, assignment.reportId, payload.scaleCU, payload.oversightBps))}`;
      break;
  }
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary };
}

function archiveAssignment(fleet: FleetSlice, assignment: SlotAssignment, week: number): void {
  fleet.archive.push({
    assignmentId: assignment.id, companyId: assignment.companyId, slotId: assignment.slotId,
    ...(assignment.siteId ? { scopeId: assignment.siteId } : {}),
    modelId: assignment.modelId, fromWeek: assignment.assignedWeek, toWeek: week,
    outputUnits: assignment.totals.outputUnits, faults: assignment.totals.faults, incidents: assignment.totals.incidents,
  });
  const fromCompany = fleet.archive.filter(row => row.companyId === assignment.companyId);
  const excess = fromCompany.length - SLOT_EFFECT_RULES.maxArchivedAssignmentsPerCompany;
  if (excess > 0) {
    const expired = new Set(fromCompany.slice(0, excess));
    fleet.archive = fleet.archive.filter(row => !expired.has(row));
  }
  fleet.archive = fleet.archive.slice(-320);
}

function applyFleetCommand(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const { companyId, id: commandId, payload } = command;
  if (payload.kind === 'configure_research_assistant') {
    const report = legacyAssistantCapabilityReport(state, companyId, payload.modelId);
    if (!report) throw new Error('The saved research assistant lost its exact capability report.');
    const fleet = structuredClone(state.slices.fleet), key = slotAssignmentId(companyId, 'research-assistant');
    const previous = fleet.assignments[key];
    if (previous) archiveAssignment(fleet, previous, state.week);
    fleet.assignments[key] = legacyAssistantAssignment(companyId, state.week, commandId, payload, report.id, previous);
    delete fleet.receipts[key];
    return { updates: { fleet }, messages: [{ category: 'project', companyId, message: 'Saved research assistance moved to its model slot.' }] };
  }
  if (!isFleetPayload(payload)) return {};
  if (payload.kind === 'respond_to_incident') return applyIncidentResponse(state, command);
  if (payload.kind === 'set_slot_automation') return applySlotAutomationCommand(state, command);
  const fleet = structuredClone(state.slices.fleet), key = slotAssignmentId(companyId, payload.slotId, payload.scopeId);
  const assignment = fleet.assignments[key], slot = SLOT_DEFINITIONS[payload.slotId];
  const week = state.week;
  let message: string | undefined;
  switch (payload.kind) {
    case 'assign_model_slot':
      if (assignment) archiveAssignment(fleet, assignment, week);
      fleet.assignments[key] = {
        id: key, companyId, slotId: slot.id, siteId: payload.scopeId ?? null, modelId: payload.modelId, reportId: payload.reportId,
        assignedWeek: week, commandId, status: 'active', scaleCU: payload.scaleCU, oversightBps: payload.oversightBps as SlotOversightBps,
        automation: assignment?.automation ?? {}, logCarry: 0, firstOutputWeek: null,
        totals: { outputUnits: 0, executedCUw: 0, faults: 0, incidents: 0, logUnits: 0 },
        previous: assignment ? { modelId: assignment.modelId, reportId: assignment.reportId, untilWeek: week } : null,
      };
      delete fleet.receipts[key];
      message = `${state.slices.models.versions[payload.modelId].name} assigned to ${slot.name}.`;
      break;
    case 'clear_model_slot':
      archiveAssignment(fleet, assignment, week);
      delete fleet.receipts[key];
      delete fleet.assignments[key];
      break;
    case 'configure_model_slot':
      assignment.scaleCU = payload.scaleCU;
      assignment.oversightBps = payload.oversightBps as SlotOversightBps;
      break;
    case 'set_slot_paused':
      assignment.status = payload.paused ? 'paused' : 'active';
      break;
  }
  return { updates: { fleet }, ...(message ? { messages: [{ category: 'project', companyId, message }] } : {}) };
}

function activeAssignment(state: Readonly<GameState>, assignment: SlotAssignment): boolean {
  return !isRetiredSlot(assignment.slotId) && assignment.status === 'active' && !isBankrupt(state.slices.company.companies[assignment.companyId])
    && !modelUnavailableReason(state, assignment.modelId);
}

function reserve(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const workRequests: WorkRequest[] = [];
  for (const assignment of Object.values(state.slices.fleet.assignments)) {
    if (!activeAssignment(state, assignment)) continue;
    const { id, companyId, slotId, modelId, reportId, scaleCU, oversightBps } = assignment;
    const model = state.slices.models.versions[modelId], slot = SLOT_DEFINITIONS[slotId];
    const forecast = slotForecast(state, companyId, slotId, modelId, reportId, scaleCU, oversightBps,
      { week: ctx.week, ordinaryRequests: ctx.resources.requests });
    if (!model || !forecast?.needCUw) continue;
    workRequests.push({
      id: slotRequestId(id), companyId, taskId: id, category: 'serving', workClass: 'operations', poolId: 'auto',
      servingModels: servingModelBinding('fleet-slot', id, slot.name, modelId),
      normalizedWorkCUw: forecast.needCUw, memoryMU: forecast.memoryMU, priority: slot.priority, ...modelExecutionHints(model),
      staffDemand: [{ role: slot.oversightRole, staffWeeks: forecast.oversightStaff }],
      supervision: { role: slot.oversightRole, workPerStaffWeek: forecast.workPerStaffWeek },
    });
  }
  const { role, maxStaffPerWeek, requestPriority } = INCIDENT_RESPONSES.investigate;
  for (const incident of Object.values(state.slices.fleet.incidents)) {
    if (incident.status !== 'investigating' || isBankrupt(state.slices.company.companies[incident.companyId])) continue;
    const terms = incident.investigation!;
    workRequests.push({ id: investigationRequestId(incident.id), taskId: incident.id, companyId: incident.companyId, category: 'development', poolId: 'auto',
      normalizedWorkCUw: 0, memoryMU: 0, priority: requestPriority,
      staffDemand: [{ role, staffWeeks: Math.min(maxStaffPerWeek, terms.requiredStaff - terms.completedStaff) }] });
  }
  return { workRequests };
}

const investigationRequestId = (incidentId: string): string => `incident-investigation:${incidentId}`;

function staffEffects(state: Readonly<GameState>, ctx: ModuleContext, assignment: SlotAssignment, outputUnits: number): SlotEffect[] {
  if (!outputUnits || (assignment.slotId !== 'research-assistant' && assignment.slotId !== 'data-curator')) return [];
  const slot = SLOT_DEFINITIONS[assignment.slotId], research = assignment.slotId === 'research-assistant';
  const capBps = research ? researchAssistantUpgrade(state, assignment.companyId, assignment.modelId, ctx.week, ctx.content)?.capBps : undefined;
  const jobs = research
    ? [...Object.values(state.slices.research.projects).filter(project => project.role === 'research' && project.researchId !== 'R15'),
      ...researchAssistantTrialTargets(state, assignment.companyId, assignment.modelId)]
    : Object.values(state.slices.data.preparationJobs);
  const targets = jobs.filter(job => job.companyId === assignment.companyId && job.status === 'running').sort((a, b) => a.id.localeCompare(b.id));
  const effects: SlotEffect[] = [];
  let remaining = outputUnits;
  for (const target of targets) {
    // Fleet publishes its effects before the target owners advance their jobs.
    const ordinaryGrant = ctx.resources.staffGrants.find(grant => grant.requestId === target.id + ':work')
      ?.grants.find(grant => grant.role === slot.baselineRole)?.staffWeeks ?? 0;
    const staffWeeks = slotStaffEffectUnits(slot, remaining, ordinaryGrant, target.requiredStaff - target.completedStaff, capBps);
    if (staffWeeks > 0) {
      if ('modelFingerprint' in target) effects.push({ kind: 'trial-staff', trialId: target.id, staffWeeks });
      else if (research) effects.push({ kind: 'research-staff', projectId: target.id, staffWeeks });
      else effects.push({ kind: 'data-staff', jobId: target.id, staffWeeks });
    }
    remaining -= staffWeeks;
    if (!remaining) break;
  }
  return effects;
}

function productEffects(state: Readonly<GameState>, ctx: ModuleContext, assignment: SlotAssignment, outputUnits: number, outputBps: number): SlotEffect[] {
  if (!outputUnits || (assignment.slotId !== 'support-agent' && assignment.slotId !== 'service-monitor')) return [];
  const { companyId, slotId } = assignment, effects: SlotEffect[] = [];
  const offers = Object.values(state.slices.products.offers).filter(offer => offer.companyId === companyId).sort((a, b) => a.id.localeCompare(b.id));
  const accounts = new Map<string, number>();
  if (slotId === 'support-agent') for (const cohort of state.slices.markets.cohorts) {
    if (cohort.companyId === companyId && cohort.activeWeek <= ctx.week)
      accounts.set(cohort.productId, checkedAdd(accounts.get(cohort.productId) ?? 0, cohort.count));
  }
  let remaining = outputUnits;
  for (const offer of offers) {
    if (!remaining) break;
    if (slotId === 'support-agent') {
      if (offer.status !== 'active' || !SLOT_EFFECT_RULES.support.productKinds.some(kind => kind === offer.kind)) continue;
      const count = accounts.get(offer.id) ?? 0;
      const coveredAccounts = Math.min(count, remaining);
      if (!coveredAccounts) continue;
      effects.push({ kind: 'support-coverage', productId: offer.id, coveredAccounts, accounts: count, reliefBps: slotSupportReliefBps(coveredAccounts, count) });
      remaining -= coveredAccounts;
    } else {
      const usage = state.slices.products.lastUsage[offer.id];
      if (usage?.week !== ctx.week - 1 || !usage.exchanges) continue;
      const coveredExchanges = Math.min(usage.exchanges, remaining);
      const coverage = slotMonitorCoverage(coveredExchanges, usage.exchanges, outputBps);
      if (coverage.coverageBps) effects.push({ kind: 'monitor-coverage', productId: offer.id, ...coverage });
      remaining -= coveredExchanges;
    }
  }
  return effects;
}

function execute(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const researching = Object.values(state.slices.fleet.incidents).filter(incident => incident.status === 'investigating');
  if (!Object.values(state.slices.fleet.assignments).some(assignment => !isRetiredSlot(assignment.slotId)) && !researching.length) return {};
  const fleet = structuredClone(state.slices.fleet);
  const ordinaryRequests = ctx.resources.requests.filter(request => request.workClass !== 'operations');
  for (const assignment of Object.values(fleet.assignments)) {
    if (isRetiredSlot(assignment.slotId)) continue;
    const { id, companyId, modelId, slotId, oversightBps } = assignment, slot = SLOT_DEFINITIONS[slotId];
    const model = state.slices.models.versions[modelId];
    const active = activeAssignment(state, assignment);
    const demand = active ? slotDemand(state, companyId, slotId, { week: ctx.week, ordinaryRequests, modelId }) : 0;
    const forecast = slotForecastForDemand(state, slotId, model, demand, assignment.scaleCU, oversightBps);
    const { demandUnits } = forecast;
    const requestId = slotRequestId(id), request = ctx.resources.requests.find(row => row.id === requestId);
    const grant = ctx.resources.computeGrants.find(row => row.requestId === requestId);
    const oversightStaff = ctx.resources.staffGrants.find(row => row.requestId === requestId)
      ?.grants.find(row => row.role === slot.oversightRole)?.staffWeeks ?? 0;
    const requestedCUw = request?.normalizedWorkCUw ?? 0, executedCUw = grant?.hardwareEffectiveCUw ?? 0;
    const output = slotExecutedOutput(demandUnits, executedCUw, forecast);
    const riskMicro = slotRiskMicro(slot, model, forecast.safetyBps, oversightBps, executedCUw, output);
    const fault = slot.riskOutcome === 'fault' && executedCUw > 0
      && Math.floor(ctx.random.draw(`slot-fault:${id}:${ctx.week}`) * 1_000_000) < riskMicro;
    const outputUnits = fault ? 0 : output;
    const effects = assignment.slotId === 'support-agent' || assignment.slotId === 'service-monitor'
      ? productEffects(state, ctx, assignment, outputUnits, forecast.outputBps) : staffEffects(state, ctx, assignment, outputUnits);
    const { logUnits, logCarry, logQualityBps } = slotLogs(slot, forecast.fitBps, executedCUw, assignment.logCarry, fault);
    const grantReason = state.slices.compute.fleets[companyId].lastGrants.find(row => row.requestId === requestId)?.reason;
    const bottleneck = !active ? (assignment.status === 'paused' ? 'Paused' : modelUnavailableReason(state, modelId) ?? 'Paused') : !demand ? 'No eligible work this week.'
      : fault ? 'Review caught a fault; this week’s output was discarded.'
        : grantReason || (oversightStaff < (request?.staffDemand?.[0]?.staffWeeks ?? 0) ? 'Oversight points limited this week.' : '');
    fleet.receipts[id] = {
      assignmentId: id, week: ctx.week, modelId, fitBps: forecast.fitBps, outputBps: forecast.outputBps,
      safetyBps: forecast.safetyBps, planningBps: forecast.planningBps, demandUnits, requestedCUw, executedCUw,
      physicalCUw: grant?.physicalCUw ?? 0, memoryMU: grant?.memoryMU ?? 0, oversightStaff, outputUnits,
      riskMicro, fault, logUnits, logQualityBps, effects, bottleneck,
      ...(grant?.fitBps !== undefined ? { computePlacement: { poolId: grant.poolId, fitBps: grant.fitBps } } : {}),
    };
    assignment.logCarry = logCarry;
    if (outputUnits > 0) assignment.firstOutputWeek ??= ctx.week;
    const totals = assignment.totals;
    totals.outputUnits = checkedAdd(totals.outputUnits, outputUnits);
    totals.executedCUw = checkedAdd(totals.executedCUw, executedCUw);
    totals.faults = checkedAdd(totals.faults, Number(fault));
    totals.logUnits = checkedAdd(totals.logUnits, logUnits);
  }
  for (const incident of researching) {
    const terms = fleet.incidents[incident.id].investigation!;
    const granted = ctx.resources.staffGrants.find(grant => grant.requestId === investigationRequestId(incident.id))
      ?.grants.find(grant => grant.role === INCIDENT_RESPONSES.investigate.role)?.staffWeeks ?? 0;
    terms.completedStaff = Math.min(terms.requiredStaff, checkedAdd(terms.completedStaff, granted));
  }
  return { updates: { fleet } };
}

function commit(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const paused = Object.values(state.slices.fleet.assignments).filter(assignment => !isRetiredSlot(assignment.slotId) && assignment.status === 'active'
    && isBankrupt(state.slices.company.companies[assignment.companyId]));
  const overdue = Object.values(state.slices.fleet.incidents).filter(incident => incident.status === 'open' && incident.respondByWeek < ctx.week);
  const expired = Object.values(state.slices.fleet.incidents).filter(incident => incident.resolvedWeek !== null
    && incident.week + INCIDENT_RULES.retentionWeeks < ctx.week);
  // Runs before this week's commands apply: a response arriving now is already late and finds the full charge.
  const unanswered = Object.values(state.slices.fleet.incidents).filter(incident => incident.trustCharge === null && incident.promptUntilWeek < ctx.week);
  if (!paused.length && !overdue.length && !expired.length && !unanswered.length) return {};
  const fleet = structuredClone(state.slices.fleet);
  for (const assignment of paused) fleet.assignments[assignment.id].status = 'paused';
  for (const incident of unanswered) fleet.incidents[incident.id].trustCharge = { week: ctx.week, bps: incident.trustLossBps, prompt: false };
  for (const incident of overdue) {
    fleet.incidents[incident.id].status = 'closed';
    fleet.incidents[incident.id].resolvedWeek = ctx.week;
  }
  for (const incident of expired) delete fleet.incidents[incident.id];
  return { updates: { fleet } };
}

function resolve(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const completed = Object.values(state.slices.fleet.incidents).filter(incident => incident.status === 'investigating'
    && incident.investigation!.completedStaff >= incident.investigation!.requiredStaff);
  const drawn = drawPublicIncidents(state, ctx);
  if (!completed.length && !drawn.length) return {};
  const fleet = structuredClone(state.slices.fleet);
  for (const incident of completed) {
    const result = fleet.incidents[incident.id];
    result.status = 'investigated';
    result.resolvedWeek = ctx.week;
    // A prompt investigation already paid its smaller charge; only a late one restores part of the full loss.
    result.trustRecoveredBps = incident.trustCharge?.prompt ? 0 : lateTrustRecoveryBps(incident, 'investigate');
    result.caseUnits = INCIDENT_TYPES[incident.type].caseUnits;
  }
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const incident of drawn) {
    fleet.incidents[incident.id] = incident;
    if (incident.source.kind === 'slot') {
      const totals = fleet.assignments[incident.source.assignmentId].totals;
      totals.incidents = checkedAdd(totals.incidents, 1);
    }
    messages.push({ companyId: incident.companyId, public: incident.companyId !== state.playerCompanyId, category: 'market',
      message: `${INCIDENT_TYPES[incident.type].name} at ${state.slices.company.companies[incident.companyId].name}.` });
  }
  return { updates: { fleet }, messages };
}

function settle(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const costs = new Map<string, { count: number; amountCents: number }>();
  for (const incident of Object.values(state.slices.fleet.incidents)) {
    if (incident.week !== ctx.week || !incident.responseCostCents) continue;
    const cost = costs.get(incident.companyId) ?? { count: 0, amountCents: 0 };
    cost.count++;
    cost.amountCents = checkedAdd(cost.amountCents, incident.responseCostCents);
    costs.set(incident.companyId, cost);
  }
  const integrity = integrityIncidentsThisWeek(state, ctx.week);
  const updates = integrity.length ? { fleet: { ...state.slices.fleet, incidents: { ...state.slices.fleet.incidents,
    ...Object.fromEntries(integrity.map(incident => [incident.id, incident])) } } } : undefined;
  return { ...(updates ? { updates } : {}), facts: [...costs].map(([companyId, { count, amountCents }]) => ({ id: `${companyId}:incident-response:${ctx.week}`,
    companyId, amountCents, week: ctx.week, sourceId: 'public-incidents', category: 'operating', kind: 'expense', label: `Incident response (${count})` })) };
}

/** Trim after Lab, settlement and Markets have read every incident resolved this week. */
function pruneIncidentHistory(state: Readonly<GameState>): DomainResult {
  const byCompany = new Map<string, IncidentRecord[]>();
  for (const incident of Object.values(state.slices.fleet.incidents)) {
    const incidents = byCompany.get(incident.companyId) ?? [];
    incidents.push(incident);
    byCompany.set(incident.companyId, incidents);
  }
  const expired: IncidentRecord[] = [];
  for (const records of byCompany.values()) {
    const excess = records.length - INCIDENT_RULES.maxIncidentsPerCompany;
    if (excess > 0) expired.push(...records.sort((a, b) => Number(a.status === 'open') - Number(b.status === 'open')
      || a.week - b.week || a.id.localeCompare(b.id)).slice(0, excess));
  }
  if (!expired.length) return {};
  const fleet = structuredClone(state.slices.fleet);
  for (const incident of expired) delete fleet.incidents[incident.id];
  return { updates: { fleet } };
}

export function createFleetModule(): DomainModule {
  return {
    id: 'fleet', owns: ['fleet'], commandKinds: [...FLEET_COMMANDS, 'configure_research_assistant'],
    validateCommand: validateFleetCommand, quoteCommand: quoteFleetCommand, applyCommand: applyFleetCommand,
    handlers: { commit, reserve, execute, resolve, settle, plan: pruneIncidentHistory },
  };
}

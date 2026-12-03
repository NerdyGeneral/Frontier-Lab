import { AUTOMATIONS, REVIEW_RULES, SLOT_DEFINITIONS, SLOT_EFFECT_RULES } from '../content/slots';
import { FLEET_COMMANDS } from '../contracts/fleet';
import type { FleetCommand, FleetSlice, SlotAssignment, SlotEffect, SlotId, SlotOversightBps } from '../contracts/fleet';
import type { CommandQuote, DomainModule, DomainResult, GameCommand, GameState, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import { isBankrupt } from '../core/cash-crisis';
import { checkedAdd, formatUnits } from '../core/math';
import { modelExecutionHints } from './model-runtime';
import { slotDemand, slotEligibility, slotExecutedOutput, slotForecast, slotForecastForDemand, slotLogs, slotRiskMicro,
  slotStaffEffectUnits, slotUnlockReason } from './slot-math';
import type { SlotForecast } from './slot-math';
import { formatWorkPoints, WORK_POINT_LABELS } from './workforce-points';

export function emptyFleetSlice(): FleetSlice {
  return { assignments: {}, receipts: {}, incidents: {}, automationLog: [], archive: [] };
}

export const slotAssignmentId = (companyId: string, slotId: SlotId): string => `${companyId}:${slotId}`;
const slotRequestId = (assignmentId: string): string => `slot:${assignmentId}`;
const existingAssignment = (state: Readonly<GameState>, companyId: string, slotId: SlotId) =>
  state.slices.fleet.assignments[slotAssignmentId(companyId, slotId)];
const rejected = (code: Rejection['code'], message: string): Rejection => ({ code, message });

function isFleetPayload(payload: GameCommand['payload']): payload is FleetCommand {
  return FLEET_COMMANDS.some(kind => payload.kind === kind);
}

function validateFleetCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const { companyId, payload } = command;
  if (!isFleetPayload(payload)) return rejected('INVALID_COMMAND', 'Choose a model slot command.');
  if (!Object.hasOwn(SLOT_DEFINITIONS, payload.slotId)) return rejected('INVALID_COMMAND', 'Choose an available model slot.');
  const slot = SLOT_DEFINITIONS[payload.slotId], assignment = existingAssignment(state, companyId, slot.id);
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === companyId
    && isFleetPayload(other.payload) && other.payload.slotId === slot.id)) {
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
  const output = staff
    ? `${formatWorkPoints(forecast.outputUnits)} of ${formatWorkPoints(forecast.demandUnits)} ${WORK_POINT_LABELS[slot.baselineRole]} points`
    : `${forecast.outputUnits.toLocaleString('en-US')} of ${forecast.demandUnits.toLocaleString('en-US')} ${slot.unit}`;
  const risk = (forecast.riskMicro * 52 / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const automation = forecast.qualifiedAutomations.map(id => AUTOMATIONS[id].name).join(', ');
  return `Fit ${percent(forecast.fitBps)}. Forecast ${output} using ${formatUnits(forecast.needCUw)} CU-weeks, ${formatUnits(forecast.memoryMU)} MU, and ${formatWorkPoints(forecast.oversightStaff)} ${WORK_POINT_LABELS[slot.oversightRole]} points for review. Expected ${slot.riskOutcome === 'fault' ? 'faults' : 'incidents'} per year ${risk}.${automation ? ` Qualifies for ${automation}.` : ''}`;
}

function quoteFleetCommand(state: Readonly<GameState>, { companyId, payload }: GameCommand): CommandQuote {
  if (!isFleetPayload(payload)) throw new Error('Expected a model slot command.');
  const slot = SLOT_DEFINITIONS[payload.slotId], assignment = existingAssignment(state, companyId, slot.id);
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
      summary = `Clear ${slot.name} and free up to ${formatUnits(assignment.scaleCU)} CU and ${formatUnits(model.residentMU)} MU from next week.`;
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

function applyFleetCommand(state: Readonly<GameState>, { companyId, id: commandId, payload }: GameCommand): DomainResult {
  if (!isFleetPayload(payload)) return {};
  const fleet = structuredClone(state.slices.fleet), key = slotAssignmentId(companyId, payload.slotId);
  const assignment = fleet.assignments[key], slot = SLOT_DEFINITIONS[payload.slotId];
  const week = state.week;
  let message: string | undefined;
  switch (payload.kind) {
    case 'assign_model_slot':
      if (assignment) archiveAssignment(fleet, assignment, week);
      fleet.assignments[key] = {
        id: key, companyId, slotId: slot.id, siteId: null, modelId: payload.modelId, reportId: payload.reportId,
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
  return assignment.status === 'active' && !isBankrupt(state.slices.company.companies[assignment.companyId]);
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
      normalizedWorkCUw: forecast.needCUw, memoryMU: forecast.memoryMU, priority: slot.priority, ...modelExecutionHints(model),
      staffDemand: [{ role: slot.oversightRole, staffWeeks: forecast.oversightStaff }],
      supervision: { role: slot.oversightRole, workPerStaffWeek: forecast.workPerStaffWeek },
    });
  }
  return { workRequests };
}

function staffEffects(state: Readonly<GameState>, ctx: ModuleContext, assignment: SlotAssignment, outputUnits: number): SlotEffect[] {
  if (!outputUnits || (assignment.slotId !== 'research-assistant' && assignment.slotId !== 'data-curator')) return [];
  const slot = SLOT_DEFINITIONS[assignment.slotId], research = assignment.slotId === 'research-assistant';
  const jobs = research
    ? Object.values(state.slices.research.projects).filter(project => project.role === 'research' && project.researchId !== 'R15')
    : Object.values(state.slices.data.preparationJobs);
  const targets = jobs.filter(job => job.companyId === assignment.companyId && job.status === 'running').sort((a, b) => a.id.localeCompare(b.id));
  const effects: SlotEffect[] = [];
  let remaining = outputUnits;
  for (const target of targets) {
    // Fleet publishes its effects before the target owners advance their jobs.
    const ordinaryGrant = ctx.resources.staffGrants.find(grant => grant.requestId === target.id + ':work')
      ?.grants.find(grant => grant.role === slot.baselineRole)?.staffWeeks ?? 0;
    const staffWeeks = slotStaffEffectUnits(slot, remaining, ordinaryGrant, target.requiredStaff - target.completedStaff);
    if (staffWeeks > 0) effects.push(research ? { kind: 'research-staff', projectId: target.id, staffWeeks }
      : { kind: 'data-staff', jobId: target.id, staffWeeks });
    remaining -= staffWeeks;
    if (!remaining) break;
  }
  return effects;
}

function execute(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  if (!Object.keys(state.slices.fleet.assignments).length) return {};
  const fleet = structuredClone(state.slices.fleet);
  const ordinaryRequests = ctx.resources.requests.filter(request => request.workClass !== 'operations');
  for (const assignment of Object.values(fleet.assignments)) {
    const { id, companyId, modelId, slotId, oversightBps } = assignment, slot = SLOT_DEFINITIONS[slotId];
    const model = state.slices.models.versions[modelId];
    const active = activeAssignment(state, assignment);
    const demandUnits = active ? slotDemand(state, companyId, slotId, { week: ctx.week, ordinaryRequests }) : 0;
    const forecast = slotForecastForDemand(state, slotId, model, demandUnits, assignment.scaleCU, oversightBps);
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
    const effects = staffEffects(state, ctx, assignment, outputUnits);
    const { logUnits, logCarry, logQualityBps } = slotLogs(slot, forecast.fitBps, executedCUw, assignment.logCarry, fault);
    const grantReason = state.slices.compute.fleets[companyId].lastGrants.find(row => row.requestId === requestId)?.reason;
    const bottleneck = !active ? 'Paused' : !demandUnits ? 'No eligible work this week.'
      : fault ? 'Review caught a fault; this week’s output was discarded.'
        : grantReason || (oversightStaff < (request?.staffDemand?.[0]?.staffWeeks ?? 0) ? 'Oversight points limited this week.' : '');
    fleet.receipts[id] = {
      assignmentId: id, week: ctx.week, modelId, fitBps: forecast.fitBps, outputBps: forecast.outputBps,
      safetyBps: forecast.safetyBps, planningBps: forecast.planningBps, demandUnits, requestedCUw, executedCUw,
      physicalCUw: grant?.physicalCUw ?? 0, memoryMU: grant?.memoryMU ?? 0, oversightStaff, outputUnits,
      riskMicro, fault, logUnits, logQualityBps, effects, bottleneck,
    };
    assignment.logCarry = logCarry;
    if (outputUnits > 0) assignment.firstOutputWeek ??= ctx.week;
    const totals = assignment.totals;
    totals.outputUnits = checkedAdd(totals.outputUnits, outputUnits);
    totals.executedCUw = checkedAdd(totals.executedCUw, executedCUw);
    totals.faults = checkedAdd(totals.faults, Number(fault));
    totals.logUnits = checkedAdd(totals.logUnits, logUnits);
  }
  return { updates: { fleet } };
}

function pauseBankruptAssignments(state: Readonly<GameState>): DomainResult {
  const paused = Object.values(state.slices.fleet.assignments).filter(assignment => assignment.status === 'active'
    && isBankrupt(state.slices.company.companies[assignment.companyId]));
  if (!paused.length) return {};
  const fleet = structuredClone(state.slices.fleet);
  for (const assignment of paused) fleet.assignments[assignment.id].status = 'paused';
  return { updates: { fleet } };
}

export function createFleetModule(): DomainModule {
  return {
    id: 'fleet', owns: ['fleet'], commandKinds: FLEET_COMMANDS,
    validateCommand: validateFleetCommand, quoteCommand: quoteFleetCommand, applyCommand: applyFleetCommand,
    handlers: { commit: pauseBankruptAssignments, reserve, execute },
  };
}

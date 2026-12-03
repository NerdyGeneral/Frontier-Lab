import { AUTOMATION_IDS, SLOT_IDS } from '../contracts/fleet';
import type { SlotAssignment } from '../contracts/fleet';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameState } from '../contracts/types';
import { isCapabilitySuite } from '../modules/evaluation-classification';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function record(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function count(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
}

function assignmentKey(companyId: string, slotId: string): string {
  return `${companyId}:${slotId}`;
}

function checkModelReport(state: GameState, companyId: string, modelId: string, reportId: string, atWeek: number): void {
  const model = state.slices.models.versions[modelId], report = state.slices.models.reports[reportId];
  check(model?.companyId === companyId && report?.companyId === companyId && report.modelId === modelId
    && report.heldOut && isCapabilitySuite(report.suiteId) && report.week <= atWeek,
  'Fleet slot must refer to an owned model and its exact capability report.');
}

function checkAssignment(state: GameState, key: string, slot: SlotAssignment): void {
  check(record(slot) && key === slot.id && key === assignmentKey(slot.companyId, slot.slotId)
    && Object.hasOwn(state.slices.company.companies, slot.companyId) && SLOT_IDS.includes(slot.slotId) && slot.siteId === null,
  'Fleet slot identity or scope is invalid.');
  check(count(slot.assignedWeek, state.week) && (slot.status === 'active' || slot.status === 'paused')
    && slot.commandId && state.commandReceipts[slot.commandId]?.status === 'accepted'
    && state.commandReceipts[slot.commandId]?.week === slot.assignedWeek, 'Fleet slot must have an accepted assignment.');
  checkModelReport(state, slot.companyId, slot.modelId, slot.reportId, slot.assignedWeek);
  check(count(slot.scaleCU, 64 * U) && slot.scaleCU >= U / 4 && slot.scaleCU % (U / 4) === 0
    && [2500, 5000, 7500, 10000].includes(slot.oversightBps)
    && count(slot.logCarry, U - 1), 'Fleet slot compute, oversight or log carry is invalid.');
  check(slot.firstOutputWeek === null || (count(slot.firstOutputWeek, state.week) && slot.firstOutputWeek >= slot.assignedWeek),
    'Fleet slot first output week is invalid.');
  check(record(slot.totals) && count(slot.totals.outputUnits) && count(slot.totals.executedCUw)
    && count(slot.totals.faults) && count(slot.totals.incidents) && count(slot.totals.logUnits),
  'Fleet slot totals are invalid.');
  check(record(slot.automation), 'Fleet slot automation is invalid.');
  for (const [id, setting] of Object.entries(slot.automation)) {
    check(AUTOMATION_IDS.some(known => known === id) && record(setting)
      && count(setting.sinceWeek, state.week) && (setting.maxFeeCents === undefined || count(setting.maxFeeCents, 10_000_000_000))
      && (setting.targetResearchId === undefined || typeof setting.targetResearchId === 'string'),
    'Fleet slot automation setting is invalid.');
  }
  if (slot.previous !== null) {
    check(record(slot.previous) && count(slot.previous.untilWeek, slot.assignedWeek),
      'Fleet slot previous assignment is invalid.');
    checkModelReport(state, slot.companyId, slot.previous.modelId, slot.previous.reportId, slot.previous.untilWeek);
  }
}

export function assertFleetState(state: GameState): void {
  const { fleet } = state.slices;
  const fields = ['assignments', 'receipts', 'incidents', 'automationLog', 'archive'] as const;
  check(Object.keys(fleet).length === fields.length && fields.every(field => Object.hasOwn(fleet, field)), 'Fleet collections are missing or unknown.');
  for (const key of ['assignments', 'receipts', 'incidents'] as const) {
    check(record(fleet[key]), `Fleet ${key} must be a record.`);
  }
  check(!Object.keys(fleet.incidents).length, 'Fleet incident records must be empty.');
  check(Array.isArray(fleet.automationLog) && !fleet.automationLog.length, 'Fleet automation log must be empty.');
  check(Array.isArray(fleet.archive) && fleet.archive.length <= 320, 'Fleet archive exceeds its history limit.');
  for (const [key, assignment] of Object.entries(fleet.assignments)) {
    checkAssignment(state, key, assignment);
    check(assignment.status !== 'active' || fleet.receipts[key]?.week === state.week, 'Active Fleet slot needs this week’s receipt.');
  }
  for (const [key, receipt] of Object.entries(fleet.receipts)) {
    const slot = fleet.assignments[key];
    check(record(receipt) && slot && receipt.assignmentId === key && receipt.modelId === slot.modelId
      && count(receipt.week, state.week) && receipt.week >= slot.assignedWeek, 'Fleet receipt identity or week is invalid.');
    check(count(receipt.fitBps, 10000) && count(receipt.safetyBps, 10000) && count(receipt.planningBps, 10000)
      && count(receipt.outputBps, 20000) && count(receipt.logQualityBps, 10000), 'Fleet receipt scores are invalid.');
    check(count(receipt.requestedCUw) && count(receipt.executedCUw, receipt.requestedCUw)
      && count(receipt.physicalCUw) && (receipt.physicalCUw > 0) === (receipt.executedCUw > 0)
      && count(receipt.oversightStaff) && count(receipt.memoryMU)
      && count(receipt.demandUnits) && count(receipt.outputUnits, receipt.demandUnits)
      && count(receipt.riskMicro, slot.slotId === 'support-agent' ? Number.MAX_SAFE_INTEGER : 1_000_000)
      && count(receipt.logUnits), 'Fleet receipt quantities are invalid.');
    check(Array.isArray(receipt.effects) && typeof receipt.bottleneck === 'string' && typeof receipt.fault === 'boolean'
      && (!receipt.fault || (receipt.outputUnits === 0 && receipt.logUnits === 0 && receipt.effects.length === 0)),
    'Fleet receipt cannot keep work, effects or logs after a fault.');
    let remaining = receipt.outputUnits;
    const targets = new Set<string>();
    for (const effect of receipt.effects) {
      const research = effect.kind === 'research-staff', data = effect.kind === 'data-staff';
      check((research && slot.slotId === 'research-assistant') || (data && slot.slotId === 'data-curator'),
        'Fleet effect scope is invalid.');
      check(research || data, 'Fleet effect type is invalid.');
      const id = research ? effect.projectId : effect.jobId;
      const target = research ? state.slices.research.projects[id] : state.slices.data.preparationJobs[id];
      check(target?.companyId === slot.companyId && !targets.has(id) && count(effect.staffWeeks, remaining) && effect.staffWeeks > 0,
        'Fleet effect target or amount is invalid.');
      targets.add(id);
      remaining -= effect.staffWeeks;
    }
  }
  const companyArchiveCounts = new Map<string, number>();
  for (const row of fleet.archive) {
    check(record(row) && Object.hasOwn(state.slices.company.companies, row.companyId) && SLOT_IDS.includes(row.slotId)
      && row.assignmentId === assignmentKey(row.companyId, row.slotId)
      && state.slices.models.versions[row.modelId]?.companyId === row.companyId
      && count(row.toWeek, state.week) && count(row.fromWeek, row.toWeek)
      && count(row.outputUnits) && count(row.incidents) && count(row.faults), 'Fleet archive record is invalid.');
    const nextCount = (companyArchiveCounts.get(row.companyId) ?? 0) + 1;
    check(nextCount <= 32, 'Fleet archive exceeds its company history limit.');
    companyArchiveCounts.set(row.companyId, nextCount);
  }
}

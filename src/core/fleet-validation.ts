import { AUTOMATION_IDS, GOVERNANCE_AUTOMATION_IDS, SLOT_IDS, isGovernanceSlot, isRetiredSlot, slotAssignmentId } from '../contracts/fleet';
import type { IncidentRecord, SlotAssignment } from '../contracts/fleet';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameState } from '../contracts/types';
import { INCIDENT_TYPE_IDS } from '../content/incidents';
import { integrityIncidentId } from '../modules/world-integrity-cases';
import { AUTOMATIONS, SLOT_EFFECT_RULES } from '../content/slots';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { isMigratedResearchAssistantAssignment } from '../modules/legacy-research-assistant';
import { assertSlotAutomationLog } from '../modules/slot-automation';
import { independentTrialAssistant } from '../modules/technology-trials';
import { validSlotScope } from '../modules/industry-slots';
import { governanceAudit } from '../modules/governance-profile';
import { isPaidChallengeReport } from '../modules/model-challenges';

// Structural limits for saved Fleet history. Assignments, incidents and receipts keep the terms they
// were admitted or measured with; these are generous bounds that no rebalance of the slot or incident
// tables would cross, not today's caps. Slot unlock rules and compute steps are admission checks: they
// ran when the assignment was accepted and are not run again on a saved assignment.
/** Most incidents of one type one company may draw in one week. */
const MAX_INCIDENTS_PER_TYPE_PER_WEEK = 1_000;
/** Most incidents the Fleet may keep for one company. */
const MAX_INCIDENTS_PER_COMPANY = 1_000;
/** Longest response window an incident may carry. */
const MAX_INCIDENT_RESPONSE_WEEKS = 104;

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
  check(record(slot) && key === slot.id && key === slotAssignmentId(slot.companyId, slot.slotId, slot.siteId)
    && Object.hasOwn(state.slices.company.companies, slot.companyId) && SLOT_IDS.includes(slot.slotId)
    && (slot.siteId === null || typeof slot.siteId === 'string') && validSlotScope(state, slot.companyId, slot.slotId, slot.siteId),
  'Fleet slot identity or scope is invalid.');
  check(count(slot.assignedWeek, state.week) && (slot.status === 'active' || slot.status === 'paused')
    && (isMigratedResearchAssistantAssignment(state, slot) || (slot.commandId && state.commandReceipts[slot.commandId]?.status === 'accepted'
      && state.commandReceipts[slot.commandId]?.week === slot.assignedWeek)), 'Fleet slot must have an accepted assignment.');
  checkModelReport(state, slot.companyId, slot.modelId, slot.reportId, slot.assignedWeek);
  if (isGovernanceSlot(slot.slotId)) {
    check(isPaidChallengeReport(state, state.slices.models.reports[slot.reportId], slot.assignedWeek),
      'Governance slots require a paid exact capability report at assignment.');
    const evidence = slot.slotId === 'market.intelligence-analyst'
      ? Object.values(state.slices.models.reports).some(report => report.modelId === slot.modelId && report.companyId === slot.companyId
        && report.suiteId === 'expanded-capabilities-1' && isPaidChallengeReport(state, report, slot.assignedWeek))
      : !!governanceAudit(state, slot.modelId, slot.assignedWeek);
    check(evidence, 'Governance assignment lacks its required paid model evidence.');
  }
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
      && (setting.targetResearchId === undefined || typeof setting.targetResearchId === 'string')
      && (id === 'tender-bidding' ? count(setting.priceBps, 10_000) && setting.priceBps > 0 : !Object.hasOwn(setting, 'priceBps')),
    'Fleet slot automation setting is invalid.');
    const governanceId = GOVERNANCE_AUTOMATION_IDS.find(known => known === id);
    check(!governanceId || AUTOMATIONS[governanceId].slotId === slot.slotId, 'Governance automation belongs to a different model slot.');
  }
  if (slot.previous !== null) {
    check(record(slot.previous) && count(slot.previous.untilWeek, slot.assignedWeek),
      'Fleet slot previous assignment is invalid.');
    checkModelReport(state, slot.companyId, slot.previous.modelId, slot.previous.reportId, slot.previous.untilWeek);
  }
}

function checkIncident(state: GameState, key: string, row: IncidentRecord): void {
  check(record(row) && key === row.id && Object.hasOwn(state.slices.company.companies, row.companyId)
    && INCIDENT_TYPE_IDS.includes(row.type) && count(row.week, state.week), 'Incident identity, company, type or week is invalid.');
  const prefix = `incident:${row.companyId}:${row.week}:${row.type}:`;
  const index = key.startsWith(prefix) ? key.slice(prefix.length) : '';
  if (row.type === 'integrity') check(row.source?.kind === 'model' && key === integrityIncidentId(row.companyId, row.source.modelId, row.week)
    && row.responseCostCents === 0 && row.trustLossBps === 0, 'Integrity incident identity or charge is invalid.');
  else check(/^\d+$/.test(index) && String(Number(index)) === index && count(Number(index), MAX_INCIDENTS_PER_TYPE_PER_WEEK - 1), 'Incident draw index is invalid.');
  check(count(row.respondByWeek, row.week + MAX_INCIDENT_RESPONSE_WEEKS) && row.respondByWeek > row.week && count(row.responseCostCents, 10_000_000)
    && count(row.trustLossBps, 10_000) && count(row.trustRecoveredBps, row.trustLossBps)
    && count(row.caseUnits, 50_000), 'Incident response window or terms are invalid.');
  const source = row.source;
  check(record(source) && state.slices.models.versions[source.modelId]?.companyId === row.companyId, 'Incident source has no owned model.');
  if (source.kind === 'product') check(state.slices.products.offers[source.productId]?.companyId === row.companyId, 'Incident source has no owned product.');
  else if (source.kind === 'model') check(row.type === 'integrity', 'Only integrity incidents identify a model as their direct source.');
  else check(source.kind === 'slot' && source.slotId === 'support-agent' && source.assignmentId === assignmentKey(row.companyId, source.slotId),
    'Incident source is an invalid model slot.');

  const { status, resolvedWeek, investigation, compensation } = row;
  if (status === 'open' || status === 'investigating') check(resolvedWeek === null, 'An open incident has a resolution.');
  else check(count(resolvedWeek, state.week) && resolvedWeek > row.week, 'An incident resolution week is invalid.');
  if (status !== 'investigated') check(row.caseUnits === 0, 'Only a completed investigation can produce behavior cases.');
  if (status !== 'investigated' && status !== 'compensated') check(row.trustRecoveredBps === 0, 'An unresolved or unattended incident restored trust.');

  // Trust charge: what was actually charged, and whether a prompt response set it (owner decision 2026-12-08).
  const charge = row.trustCharge;
  check(count(row.promptUntilWeek, row.respondByWeek) && row.promptUntilWeek >= row.week, 'Incident prompt-response window is invalid.');
  if (charge === null) check(status === 'open' && state.week <= row.promptUntilWeek, 'An incident past its prompt window has no trust charge.');
  else {
    check(record(charge) && Object.keys(charge).length === 3 && count(charge.week, state.week) && charge.week >= row.week
      && count(charge.bps, row.trustLossBps) && typeof charge.prompt === 'boolean', 'Incident trust charge is invalid.');
    if (charge.prompt) check(charge.week > row.week && charge.week <= row.promptUntilWeek
      && (compensation !== null && resolvedWeek === charge.week || investigation !== null && investigation.startedWeek === charge.week),
    'A prompt incident charge has no response that week.');
    else check(charge.bps === row.trustLossBps, 'An unanswered incident was not charged its recorded trust loss.');
  }
  check(row.trustRecoveredBps <= (charge?.bps ?? 0), 'An incident restored more trust than it cost.');

  if (status === 'investigating' || status === 'investigated') {
    check(investigation && record(investigation) && compensation === null && count(investigation.startedWeek, Math.min(state.week, row.respondByWeek))
      && investigation.startedWeek > row.week && count(investigation.requiredStaff) && investigation.requiredStaff > 0
      && count(investigation.completedStaff, investigation.requiredStaff), 'Incident investigation terms are invalid.');
    const admission = state.commandReceipts[investigation.commandId];
    check(admission?.status === 'accepted' && admission.week === investigation.startedWeek, 'An incident investigation was not authorized.');
    if (status === 'investigating') check(investigation.completedStaff < investigation.requiredStaff, 'A completed investigation is still open.');
    else check(resolvedWeek! > investigation.startedWeek && investigation.completedStaff === investigation.requiredStaff && row.caseUnits > 0,
      'An investigation skipped its staff work or case report.');
  } else if (status === 'compensated') {
    check(compensation && record(compensation) && investigation === null && resolvedWeek! <= row.respondByWeek && count(compensation.costCents, 20_000_000),
      'Incident compensation terms are invalid.');
    const admission = state.commandReceipts[compensation.commandId];
    check(admission?.status === 'accepted' && admission.week === resolvedWeek, 'Incident compensation was not authorized.');
    const charge = state.slices.company.ledger.find(fact => fact.id === `compensation:${compensation.commandId}`);
    if (charge) check(charge.kind === 'expense' && charge.companyId === row.companyId && charge.week === resolvedWeek
      && charge.sourceId === row.id && charge.amountCents === compensation.costCents, 'Incident compensation differs from its charge.');
  } else {
    check(investigation === null && compensation === null
      && (status === 'open' && row.respondByWeek >= state.week || status === 'closed' && resolvedWeek! > row.respondByWeek),
    'An incident window or response status is invalid.');
  }
}

export function assertFleetState(state: GameState): void {
  const { fleet } = state.slices;
  const fields = ['assignments', 'receipts', 'incidents', 'automationLog', 'archive'] as const;
  check(Object.keys(fleet).length === fields.length && fields.every(field => Object.hasOwn(fleet, field)), 'Fleet collections are missing or unknown.');
  for (const key of ['assignments', 'receipts', 'incidents'] as const) {
    check(record(fleet[key]), `Fleet ${key} must be a record.`);
  }
  const incidentCounts = new Map<string, number>();
  for (const [key, incident] of Object.entries(fleet.incidents)) {
    checkIncident(state, key, incident);
    const next = (incidentCounts.get(incident.companyId) ?? 0) + 1;
    check(next <= MAX_INCIDENTS_PER_COMPANY, 'Fleet incident history exceeds its company limit.');
    incidentCounts.set(incident.companyId, next);
  }
  assertSlotAutomationLog(state);
  check(Array.isArray(fleet.archive) && fleet.archive.length <= 320, 'Fleet archive exceeds its history limit.');
  for (const [key, assignment] of Object.entries(fleet.assignments)) {
    checkAssignment(state, key, assignment);
    check(isRetiredSlot(assignment.slotId) || assignment.status !== 'active' || fleet.receipts[key]?.week === state.week
      || (assignment.assignedWeek === state.week && isMigratedResearchAssistantAssignment(state, assignment)),
    'Active Fleet slot needs this week’s receipt.');
  }
  for (const [key, receipt] of Object.entries(fleet.receipts)) {
    const slot = fleet.assignments[key];
    check(record(receipt) && slot && receipt.assignmentId === key && receipt.modelId === slot.modelId
      && count(receipt.week, state.week) && receipt.week >= slot.assignedWeek, 'Fleet receipt identity or week is invalid.');
    check(count(receipt.fitBps, 10000) && count(receipt.safetyBps, 10000) && count(receipt.planningBps, 10000)
      && count(receipt.outputBps, 20000) && count(receipt.logQualityBps, 10000), 'Fleet receipt scores are invalid.');
    if (receipt.computePlacement !== undefined) {
      const { fitBps, poolId } = receipt.computePlacement;
      check(receipt.executedCUw > 0 && count(fitBps, 10000) && fitBps >= 4000
        && typeof poolId === 'string' && poolId.startsWith('owned:') && poolId.length <= 160,
      'Fleet receipt chip placement is invalid.');
    }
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
      check(record(effect), 'A Fleet effect must be a record.');
      if (effect.kind === 'support-coverage' || effect.kind === 'monitor-coverage') {
        const offer = state.slices.products.offers[effect.productId];
        check(offer?.companyId === slot.companyId && !targets.has(effect.productId) && receipt.outputUnits > 0, 'Fleet product effect has no provisioned owned target.');
        targets.add(effect.productId);
        if (effect.kind === 'support-coverage') {
          check(slot.slotId === 'support-agent' && SLOT_EFFECT_RULES.support.productKinds.some(kind => kind === offer.kind)
            && count(effect.accounts) && count(effect.coveredAccounts, Math.min(effect.accounts, remaining)) && effect.coveredAccounts > 0
            && count(effect.reliefBps, 10_000), 'Fleet support coverage exceeds its target or funded output.');
          remaining -= effect.coveredAccounts;
        } else check(slot.slotId === 'service-monitor' && count(effect.coverageBps, 10000) && effect.coverageBps > 0
          && count(effect.reductionBps, 10_000), 'Fleet monitoring coverage or reduction is invalid.');
        continue;
      }
      const research = effect.kind === 'research-staff', trial = effect.kind === 'trial-staff', data = effect.kind === 'data-staff';
      check(((research || trial) && slot.slotId === 'research-assistant') || (data && slot.slotId === 'data-curator'),
        'Fleet effect scope or type is invalid.');
      const id = research ? effect.projectId : trial ? effect.trialId : effect.jobId;
      const target = research ? state.slices.research.projects[id] : trial ? state.slices.research.technologyTrials[id] : state.slices.data.preparationJobs[id];
      check(target?.companyId === slot.companyId && !targets.has(id) && count(effect.staffWeeks, remaining) && effect.staffWeeks > 0,
        'Fleet effect target or amount is invalid.');
      if (trial) {
        const tested = state.slices.research.technologyTrials[id];
        check(tested.role === 'research' && tested.assistanceStaff >= effect.staffWeeks
          && independentTrialAssistant(tested, state.slices.models.versions[receipt.modelId]), 'Fleet assistant cannot measure itself or exceed independently funded trial work.');
      }
      targets.add(id);
      remaining -= effect.staffWeeks;
    }
  }
  const companyArchiveCounts = new Map<string, number>();
  for (const row of fleet.archive) {
    check(record(row) && Object.hasOwn(state.slices.company.companies, row.companyId) && SLOT_IDS.includes(row.slotId)
      && row.assignmentId === slotAssignmentId(row.companyId, row.slotId, row.scopeId)
      && validSlotScope(state, row.companyId, row.slotId, row.scopeId)
      && state.slices.models.versions[row.modelId]?.companyId === row.companyId
      && count(row.toWeek, state.week) && count(row.fromWeek, row.toWeek)
      && count(row.outputUnits) && count(row.incidents) && count(row.faults), 'Fleet archive record is invalid.');
    const nextCount = (companyArchiveCounts.get(row.companyId) ?? 0) + 1;
    check(nextCount <= 32, 'Fleet archive exceeds its company history limit.');
    companyArchiveCounts.set(row.companyId, nextCount);
  }
}

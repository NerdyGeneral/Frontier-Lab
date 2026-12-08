import type { SetSlotAutomationCommand } from './slot-automation';
export type { IncidentTypeId } from '../content/incidents';
import type { IncidentTypeId } from '../content/incidents';

export const INDUSTRY_SLOT_IDS = ['chips.design-copilot', 'fabs.yield-controller', 'fabs.automation', 'energy.grid-dispatcher',
  'hardware.maintenance-planner', 'sites.capacity-planner'] as const;
export type IndustrySlotId = (typeof INDUSTRY_SLOT_IDS)[number];

export const GOVERNANCE_SLOT_IDS = ['world.policy-analyst', 'world.defender', 'world.envoy', 'market.intelligence-analyst'] as const;
export type GovernanceSlotId = (typeof GOVERNANCE_SLOT_IDS)[number];
export function isGovernanceSlot(id: SlotId): id is GovernanceSlotId {
  return (GOVERNANCE_SLOT_IDS as readonly SlotId[]).includes(id);
}
export const SLOT_IDS = ['research-assistant', 'data-curator', 'support-agent', 'service-monitor', ...INDUSTRY_SLOT_IDS, ...GOVERNANCE_SLOT_IDS] as const;
export type SlotId = (typeof SLOT_IDS)[number];
export const INDUSTRY_AUTOMATION_IDS = ['fab-batch-scheduling', 'robot-program-renewal', 'energy-contract-renewal', 'energy-spot-switch',
  'overhaul-scheduling', 'cloud-tender-acceptance', 'cloud-spot-pricing', 'compute-allocation'] as const;
export type IndustryAutomationId = (typeof INDUSTRY_AUTOMATION_IDS)[number];
export const GOVERNANCE_AUTOMATION_IDS = ['certification-renewal', 'tender-bidding', 'incident-response', 'channel-maintenance', 'tender-watch'] as const;
export type GovernanceAutomationId = (typeof GOVERNANCE_AUTOMATION_IDS)[number];
export const AUTOMATION_IDS = ['auto-queue-research', 'auto-prepare-data', 'auto-renew-business', 'auto-promote-canary', 'auto-investigate-incidents',
  ...INDUSTRY_AUTOMATION_IDS, ...GOVERNANCE_AUTOMATION_IDS] as const;
export type AutomationId = (typeof AUTOMATION_IDS)[number];
/** Remain valid save and history identifiers after the operating role is retired. */
export const isRetiredSlot = (id: SlotId): boolean => id === 'hardware.maintenance-planner';
export const isRetiredAutomation = (id: AutomationId): boolean => id === 'overhaul-scheduling';
export const RETIRED_MAINTENANCE_SLOT_REASON = 'The Maintenance Planner model slot is retired. Existing assignments remain in Fleet history.';
export type SlotOversightBps = 2500 | 5000 | 7500 | 10000;

export const FLEET_COMMANDS = ['assign_model_slot', 'clear_model_slot', 'set_slot_paused', 'configure_model_slot', 'respond_to_incident', 'set_slot_automation'] as const;
export type FleetCommand =
  | { kind: 'assign_model_slot'; slotId: SlotId; scopeId?: string; modelId: string; reportId: string; scaleCU: number; oversightBps: number }
  | { kind: 'clear_model_slot'; slotId: SlotId; scopeId?: string }
  | { kind: 'set_slot_paused'; slotId: SlotId; scopeId?: string; paused: boolean }
  | { kind: 'configure_model_slot'; slotId: SlotId; scopeId?: string; scaleCU: number; oversightBps: number }
  | { kind: 'respond_to_incident'; incidentId: string; response: 'investigate' | 'compensate' }
  | SetSlotAutomationCommand;

export function slotAssignmentId(companyId: string, slotId: SlotId, scopeId?: string | null): string {
  return scopeId == null ? `${companyId}:${slotId}` : `${companyId}:${slotId}:${scopeId}`;
}

/** One assignment per company, slot and scope. Company slots keep their original IDs. */
export interface SlotAssignment {
  id: string;
  companyId: string;
  slotId: SlotId;
  siteId: string | null;
  modelId: string;
  reportId: string;
  assignedWeek: number;
  commandId: string;
  status: 'active' | 'paused';
  scaleCU: number;
  oversightBps: SlotOversightBps;
  automation: Partial<Record<AutomationId, AutomationSetting>>;
  logCarry: number;
  firstOutputWeek: number | null;
  totals: { outputUnits: number; executedCUw: number; faults: number; incidents: number; logUnits: number };
  previous: { modelId: string; reportId: string; untilWeek: number } | null;
}

export interface AutomationSetting {
  sinceWeek: number;
  targetResearchId?: string;
  maxFeeCents?: number;
  priceBps?: number;
}

export type SlotEffect =
  | { kind: 'research-staff'; projectId: string; staffWeeks: number }
  | { kind: 'trial-staff'; trialId: string; staffWeeks: number }
  | { kind: 'data-staff'; jobId: string; staffWeeks: number }
  | { kind: 'support-coverage'; productId: string; coveredAccounts: number; accounts: number; reliefBps: number }
  | { kind: 'monitor-coverage'; productId: string; coverageBps: number; reductionBps: number };

/** A slot's saved work and published effects for one week. */
export interface SlotReceipt {
  assignmentId: string;
  week: number;
  modelId: string;
  fitBps: number;
  outputBps: number;
  safetyBps: number;
  planningBps: number;
  demandUnits: number;
  requestedCUw: number;
  executedCUw: number;
  physicalCUw: number;
  memoryMU: number;
  oversightStaff: number;
  outputUnits: number;
  riskMicro: number;
  fault: boolean;
  logUnits: number;
  logQualityBps: number;
  effects: SlotEffect[];
  bottleneck: string;
  computePlacement?: { poolId: string; fitBps: number };
}

export type IncidentSource =
  | { kind: 'product'; productId: string; modelId: string }
  | { kind: 'model'; modelId: string }
  | { kind: 'slot'; assignmentId: string; slotId: SlotId; modelId: string };

export interface IncidentRecord {
  id: string;
  companyId: string;
  week: number;
  type: IncidentTypeId;
  source: IncidentSource;
  responseCostCents: number;
  trustLossBps: number;
  status: 'open' | 'investigating' | 'investigated' | 'compensated' | 'closed';
  respondByWeek: number;
  investigation: { commandId: string; startedWeek: number; requiredStaff: number; completedStaff: number } | null;
  compensation: { commandId: string; costCents: number } | null;
  resolvedWeek: number | null;
  trustRecoveredBps: number;
  caseUnits: number;
  /** Last week a response can take effect and still count as prompt: a smaller trust cost and no lost trust gain. */
  promptUntilWeek: number;
  /** The public trust actually charged for the incident, and when. Null while a prompt response is still possible.
   * `prompt` is true when a prompt response set the charge; an unanswered incident is charged in full. */
  trustCharge: { week: number; bps: number; prompt: boolean } | null;
}

export interface AutomationLogEntry {
  id: string;
  companyId: string;
  assignmentId: string;
  automationId: AutomationId;
  week: number;
  outcome: 'queued' | 'waited' | 'blocked';
  commandId: string | null;
  upfrontCostCents?: number;
  message: string;
}

export interface SlotAssignmentArchive {
  assignmentId: string;
  companyId: string;
  slotId: SlotId;
  scopeId?: string;
  modelId: string;
  fromWeek: number;
  toWeek: number;
  outputUnits: number;
  incidents: number;
  faults: number;
}

export interface FleetSlice {
  assignments: Record<string, SlotAssignment>;
  receipts: Record<string, SlotReceipt>;
  incidents: Record<string, IncidentRecord>;
  automationLog: AutomationLogEntry[];
  archive: SlotAssignmentArchive[];
}

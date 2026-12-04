/**
 * Release 1.3 model slots, in the schema of EXPANSION_DESIGN.md section 3.2.
 * The SlotDefinition type is expected from release 1.1 (src/contracts/fleet.ts); it is
 * restated here so this file type-checks on its own. If 1.1 names differ, rename only.
 *
 * Source: design doc section 3.4 (design co-pilot, yield controller, grid dispatcher,
 * maintenance planner, capacity planner) plus one new slot, fab automation, which is
 * how the Standalone's robot program (engine.js L702-L707) becomes model-driven.
 * Standalone Applied Intelligence roles 'fabrication', 'utilities', 'maintenance'
 * (engine.js L711-L719) are absorbed into these slots.
 */
import type { StaffRole } from '../../contracts/types';
import type { DesignDomain } from '../../contracts/model-design';
import type { IndustryAutomationId, IndustrySlotId } from '../../contracts/fleet';
import type { EvaluationSuiteId } from '../../contracts/types';
const U = 1_000_000_000;

/** 'planning' is not a weight dimension in the 1.1 draft; SPEC.md section 15 item 4 gives the adapter (split into tools and reasoning). */
export type SlotSkill = DesignDomain | 'reliability' | 'planning';
export type SlotRequirement =
  | { kind: 'none' }
  | { kind: 'suite'; suiteId: EvaluationSuiteId }
  | { kind: 'sandbox'; environmentId: string }
  | { kind: 'certification'; jurisdictionId: string; tier: number };
export interface SlotAutomation { id: IndustryAutomationId; label: string; minPlanningBps: number }
export interface SlotDefinition {
  id: IndustrySlotId; system: 'chips' | 'fabs' | 'energy' | 'hardware' | 'sites'; name: string;
  /** Where the slot exists: one per company, or one per owned fab / site. */
  scope: 'company' | 'fab' | 'site';
  weights: Partial<Record<SlotSkill, number>>; // sums to 100
  safetySensitivityBps: number;
  requires: SlotRequirement;
  installStep: string | null;
  baseline: { role: StaffRole; pointsPerWeek: number };
  automates: readonly SlotAutomation[];
  logs: { domain: DesignDomain; unitsPerWeek: number };
  requiredResearch: string;
}

export const INDUSTRY_SLOTS: readonly SlotDefinition[] = [
  { id: 'chips.design-copilot', system: 'chips', name: 'Design co-pilot', scope: 'company',
    weights: { coding: 45, reasoning: 35, tools: 10, reliability: 10 }, safetySensitivityBps: 1_000,
    requires: { kind: 'suite', suiteId: 'expanded-capabilities-1' }, installStep: null,
    baseline: { role: 'hardware', pointsPerWeek: U / 2 }, automates: [],
    logs: { domain: 'coding', unitsPerWeek: 2 * U }, requiredResearch: 'R16' },
  { id: 'fabs.yield-controller', system: 'fabs', name: 'Yield controller', scope: 'fab',
    weights: { tools: 40, reliability: 35, reasoning: 25 }, safetySensitivityBps: 2_000,
    requires: { kind: 'suite', suiteId: 'expanded-capabilities-1' }, installStep: null,
    baseline: { role: 'hardware', pointsPerWeek: U / 2 },
    automates: [{ id: 'fab-batch-scheduling', label: 'Queue the next batch when the line runs dry', minPlanningBps: 6_000 }],
    logs: { domain: 'tools', unitsPerWeek: 2 * U }, requiredResearch: 'IND2' },
  { id: 'fabs.automation', system: 'fabs', name: 'Fab automation', scope: 'fab',
    weights: { tools: 40, reasoning: 25, coding: 20, multimodal: 15 }, safetySensitivityBps: 4_000,
    requires: { kind: 'sandbox', environmentId: 'factory' }, installStep: null,
    baseline: { role: 'hardware', pointsPerWeek: 0 },
    automates: [{ id: 'robot-program-renewal', label: 'Renew the automation program for the same term', minPlanningBps: 6_500 }],
    logs: { domain: 'multimodal', unitsPerWeek: U }, requiredResearch: 'IND7' },
  { id: 'energy.grid-dispatcher', system: 'energy', name: 'Grid dispatcher', scope: 'company',
    weights: { planning: 40, tools: 30, reasoning: 20, reliability: 10 }, safetySensitivityBps: 1_500,
    requires: { kind: 'suite', suiteId: 'expanded-capabilities-1' }, installStep: null,
    baseline: { role: 'infrastructure', pointsPerWeek: U / 4 },
    automates: [
      { id: 'energy-contract-renewal', label: 'Sign a new contract when the current one ends, if it beats the forecast', minPlanningBps: 6_000 },
      { id: 'energy-spot-switch', label: 'Choose spot or fixed for the next term from the forecast', minPlanningBps: 7_000 },
    ],
    logs: { domain: 'reasoning', unitsPerWeek: U }, requiredResearch: 'IND1' },
  { id: 'hardware.maintenance-planner', system: 'hardware', name: 'Maintenance planner', scope: 'company',
    weights: { planning: 35, reliability: 35, tools: 30 }, safetySensitivityBps: 2_000,
    requires: { kind: 'suite', suiteId: 'expanded-capabilities-1' }, installStep: null,
    baseline: { role: 'infrastructure', pointsPerWeek: U / 4 },
    automates: [{ id: 'overhaul-scheduling', label: 'Overhaul assets that fall below the standing threshold', minPlanningBps: 6_000 }],
    logs: { domain: 'tools', unitsPerWeek: U }, requiredResearch: 'IND1' },
  { id: 'sites.capacity-planner', system: 'sites', name: 'Capacity planner', scope: 'company',
    weights: { planning: 40, tools: 30, reasoning: 20, documents: 10 }, safetySensitivityBps: 1_500,
    requires: { kind: 'suite', suiteId: 'expanded-capabilities-1' }, installStep: null,
    baseline: { role: 'commercial', pointsPerWeek: U / 4 },
    automates: [
      { id: 'cloud-tender-acceptance', label: 'Accept open tenders that fit idle owned capacity', minPlanningBps: 6_000 },
      { id: 'cloud-spot-pricing', label: 'Set the weekly spot price and offered CU', minPlanningBps: 6_500 },
      { id: 'compute-allocation', label: 'Rebalance serving, development and research allocation', minPlanningBps: 7_500 },
    ],
    logs: { domain: 'documents', unitsPerWeek: U }, requiredResearch: 'IND6' },
];

/**
 * Per-slot system effect at full slot quality q = +10000 (output twice the staff
 * baseline under the 1.1 curve), and the penalty at q = -10000. Effects scale linearly
 * with q; an empty slot (q = 0) has no effect. See SPEC.md section 8.
 */
export const INDUSTRY_SLOT_EFFECTS = {
  'chips.design-copilot': { designWorkReductionBps: 3_000, penaltyBps: 1_500 },
  'fabs.yield-controller': { yieldBonusBps: 600, penaltyBps: 400 },
  'fabs.automation': { /* boost comes from the sandbox run; the slot gates and runs it */ },
  'energy.grid-dispatcher': { trainingEnergyDiscountBps: 1_000, penaltyBps: 500 },
  'hardware.maintenance-planner': { wearReductionBps: 5_000, penaltyBps: 2_500 },
  'sites.capacity-planner': { spotForecastErrorAtZeroBps: 2_000, slaHeadroomBps: 500 },
} as const;

/**
 * Release 1.5 model slots, in the schema of EXPANSION_DESIGN.md section 3.2
 * (SlotDefinition restated in release-1.3/content/industry-slots.ts).
 *
 * Source: design doc 3.4 (site operator, freight router, project director) and 7.7/7.12
 * (gates: autonomous operation needs a qualified extraction or logistics run; named
 * sandbox environments per megaproject). Standalone Applied Intelligence roles
 * 'construction' and 'freight' (engine.js L711-L719) are absorbed into these slots.
 */
import type { SlotDefinition } from '../industry/industry-slots';
const U = 1_000_000_000;

export const SUPPLY_SLOTS: readonly SlotDefinition[] = [
  { id: 'supply.site-operator', system: 'supply', name: 'Site operator', scope: 'site',
    // scope id: '<region>:<kind>' — the company's mine/refinery pair there, or a supplier it controls.
    weights: { tools: 35, reliability: 35, planning: 30 }, safetySensitivityBps: 3_000,
    requires: { kind: 'sandbox', environmentId: 'extraction' }, installStep: null,
    baseline: { role: 'infrastructure', pointsPerWeek: U / 2 },
    automates: [
      { id: 'extraction-rates', label: 'Set mine and refinery rates: pause refining when stock is near storage or unit cost exceeds the local price', minPlanningBps: 6_000 },
    ],
    logs: { domain: 'tools', unitsPerWeek: 2 * U }, requiredResearch: 'EXT1' },
  { id: 'supply.freight-router', system: 'supply', name: 'Freight router', scope: 'company',
    weights: { planning: 40, tools: 30, reasoning: 20, reliability: 10 }, safetySensitivityBps: 1_500,
    requires: { kind: 'sandbox', environmentId: 'logistics' }, installStep: null,
    baseline: { role: 'commercial', pointsPerWeek: U / 4 },
    automates: [
      { id: 'reorder-points', label: 'Buy and ship to restore each standing reorder point', minPlanningBps: 6_000 },
      { id: 'freight-routing', label: 'Choose the cheapest landed source: local spot, contract, or another region plus freight', minPlanningBps: 6_500 },
      { id: 'supplier-contract-renewal', label: 'Renew supplier agreements that saved money last term', minPlanningBps: 7_000 },
    ],
    logs: { domain: 'reasoning', unitsPerWeek: U }, requiredResearch: 'FRT1' },
  { id: 'megaprojects.project-director', system: 'megaprojects', name: 'Project director', scope: 'company',
    weights: { planning: 45, reasoning: 25, longContext: 15, reliability: 15 }, safetySensitivityBps: 3_500,
    requires: { kind: 'sandbox', environmentId: 'planetary' }, installStep: null,
    baseline: { role: 'ml', pointsPerWeek: U / 2 },
    automates: [
      { id: 'stage-sequencing', label: 'Queue the next construction from the standing planetary plan', minPlanningBps: 6_500 },
    ],
    logs: { domain: 'longContext', unitsPerWeek: 2 * U }, requiredResearch: 'PLN5' },
];

/** Additional automation registered on the 1.3 capacity planner (sites.capacity-planner). */
export const CAPACITY_PLANNER_AUTOMATION_1_5 = { id: 'continuity-renewal', label: 'Sign or renew continuity agreements where expected loss exceeds the fee', minPlanningBps: 6_500 } as const;

/** Effects at full slot quality q = +10000; penalties at q = -10000 (SPEC section 8). */
export const SUPPLY_SLOT_EFFECTS = {
  'supply.site-operator': { unitCostReductionBps: 2_000, rateBonusBps: 2_500, penaltyBps: 1_000 },
  'supply.freight-router': { freightFeeReductionBps: 1_500, penaltyBps: 750 },
  'megaprojects.project-director': { constructionBonusBps: 2_500, penaltyBps: 1_500 },
} as const;

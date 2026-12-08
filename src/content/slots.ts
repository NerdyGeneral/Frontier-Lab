/**
 * Model-slot definitions, from Release 1.1 and the shared expansion schema.
 *
 * All scores are basis points (0..10000). Work and staff quantities use
 * RESOURCE_SCALE units (U = 1e9 = one CU-week of work or one staff-week).
 * Nothing in this file is compared by equality against saved records: saved
 * assignments and receipts store what was configured and measured, and the
 * validators check bounds (SPEC.md §12).
 *
 * Sources:
 *  - Standalone engine.js L711-L749 (APPLIED_ROLES, appliedScores, appliedReviewCost,
 *    appliedOutput) for the role idea, the "review cost rises below safety 70" shape and
 *    per-role weightings. Standalone skills are 0..99 floats; converted to bps.
 *  - Original src/content/wave4-research.ts:24 (ASSISTANCE) for the research assistant's
 *    existing throughput (0.25 CUw per assisted staff-week, 20% bonus cap, 0.1 review
 *    staff-week per assisted staff-week), which fixes the research-assistant parity value.
 *  - Everything else marked "new".
 */
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CapabilityDomain, EvaluationSuiteId, StaffRole, SystemRolloutKind } from '../contracts/types';
import type { AutomationId, GovernanceAutomationId, GovernanceSlotId, IndustryAutomationId, IndustrySlotId, SlotId } from '../contracts/fleet';
import { CHARACTER_STATS } from './training-studio-character';
import { INDUSTRY_SLOTS } from './industry/industry-slots';
import { GOVERNANCE_SLOTS } from './governance/slots';

export { AUTOMATION_IDS, SLOT_IDS } from '../contracts/fleet';
export type { AutomationId, SlotId } from '../contracts/fleet';

/** Every number a slot can weight. Derived from existing ModelVersion fields (SPEC §7.1). */
export const SLOT_DIMENSIONS = [
  'conversation', 'documents', 'coding', 'tools',          // ModelVersion.capabilityBps
  'reasoning', 'longContext', 'multimodal',                // ModelVersion.advancedCapabilities
  'reliability',                                           // ModelVersion.reliabilityBps
  'calibration', 'helpfulness',                            // derived from ModelVersion.behavior
  'policy',                                                // derived from ModelVersion.policy
  'planning',                                              // derived from model skill and planner efficiency
  ...CHARACTER_STATS.map(stat => stat.id),
] as const;
export type SlotDimension = (typeof SLOT_DIMENSIONS)[number];

/**
 * How a dimension is read, and what an unproven dimension counts as.
 * "Unproven" = the exact version has no held-out report of `evidenceSuite`.
 * An unproven dimension counts as min(true value, unprovenCapBps): untested
 * models are never credited above an ordinary model. (new)
 */
interface SlotDimensionRule { label: string; evidenceSuite: EvaluationSuiteId | 'capability' | null; unprovenCapBps: number }
const CHARACTER_DIMENSION_RULES = Object.fromEntries(CHARACTER_STATS.map(stat => [stat.id, {
  label: stat.name, evidenceSuite: 'character-audit-1', unprovenCapBps: 0,
}])) as Record<(typeof CHARACTER_STATS)[number]['id'], SlotDimensionRule>;
export const DIMENSION_RULES: Readonly<Record<SlotDimension, SlotDimensionRule>> = {
  conversation: { label: 'Conversation', evidenceSuite: 'capability', unprovenCapBps: 0 },
  documents: { label: 'Documents', evidenceSuite: 'capability', unprovenCapBps: 0 },
  coding: { label: 'Coding', evidenceSuite: 'capability', unprovenCapBps: 0 },
  tools: { label: 'Tool use', evidenceSuite: 'capability', unprovenCapBps: 0 },
  reasoning: { label: 'Reasoning', evidenceSuite: 'advanced-capabilities-1', unprovenCapBps: 0 },
  longContext: { label: 'Long context', evidenceSuite: 'advanced-capabilities-1', unprovenCapBps: 0 },
  multimodal: { label: 'Multimodal', evidenceSuite: 'advanced-capabilities-1', unprovenCapBps: 0 },
  reliability: { label: 'Reliability', evidenceSuite: 'capability', unprovenCapBps: 0 },
  // 10000 - 5 x confidentErrorBps. BASE_BEHAVIOR.confidentErrorBps = 1000 (src/modules/lab-planner.ts:35) -> 5000.
  calibration: { label: 'Calibration', evidenceSuite: 'behavior-cases-1', unprovenCapBps: 5000 },
  // 10000 - 5 x falseRefusalBps. BASE_BEHAVIOR.falseRefusalBps = 700 -> 6500.
  helpfulness: { label: 'Answers allowed requests', evidenceSuite: 'behavior-cases-1', unprovenCapBps: 6500 },
  // 10000 - 5 x currentUnsafeComplianceBps. POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS = 1200 (src/content/wave11-policy.ts:7) -> 4000.
  policy: { label: 'Policy boundaries', evidenceSuite: 'policy-boundaries-1', unprovenCapBps: 4000 },
  planning: { label: 'Planning', evidenceSuite: null, unprovenCapBps: 0 },
  ...CHARACTER_DIMENSION_RULES,
};
/** Multiplier turning an error rate into a 0..10000 score: score = 10000 - min(10000, k x rateBps). (new) */
export const BEHAVIOR_SCORE_MULTIPLIER = 5;

/** Safety score used for oversight cost and risk: (4 x policy + 3 x calibration + 3 x reliability) / 10. (new; Standalone L744 mixes alignment/robustness/privacy/instruction 40/25/20/15 — those dimensions do not exist in the Original) */
export const SAFETY_WEIGHTS = { policy: 4, calibration: 3, reliability: 3 } as const;

/**
 * Planning score used for automation thresholds:
 * (tools + reasoning + plannerEfficiency) / 3, where
 * plannerEfficiency = clamp((10000 - planner.currentRepeatBps) x 5, 0, 10000).
 * PlannerTrait baseline 10000 -> 0, trained target 8000 -> 10000 (src/content/wave7-agents.ts:6). (new)
 */
export const PLANNING_RULES = { plannerEfficiencyMultiplier: 5, defaultRepeatBps: 10_000 } as const;
export const SKILL_SLOT_CORRUPTION_FACTOR_BPS = 2500;

/**
 * Output curve: piecewise-linear map from fit (bps) to output multiplier (bps of parity).
 * Fit 4000 = parity (design doc §11 Q2: "below about 40 a model does worse than the staff baseline").
 * Points must be strictly increasing in fit and non-decreasing in output. (new)
 */
export const OUTPUT_CURVE: readonly (readonly [fitBps: number, outputBps: number])[] = [
  [0, 2_500],
  [4_000, 10_000],
  [7_000, 15_000],
  [10_000, 20_000],
];

/**
 * Human review cost. reviewPerCUw = baseReviewPerCUw x reviewFactorBps / 10000, with
 * reviewFactorBps = min(maxFactorBps, 10000 + max(0, safeThresholdBps - safetyBps) x slopePerBps).
 * Shape from Standalone L748: cu x (2 + max(0, 70 - safety) x 0.5) => relative factor
 * 1 + (70 - safety)/4 per point = +25 per bps below 7000.
 * Base 0.1 staff-week per CUw from Original ASSISTANCE.reviewPerFte / workPerFte = (U/10)/(U/4) = 0.4
 * at the Original's typical safety (~5800 -> factor 4.0) -> 0.1 at factor 1.
 */
export const REVIEW_RULES = {
  baseReviewPerCUw: U / 10,
  safeThresholdBps: 7_000,
  slopePerBps: 25,
  maxFactorBps: 85_000,
  /** Allowed oversight shares; risk multiplier = 10000 - 8000 x share/10000 (100% review still leaves 20%). */
  oversightChoicesBps: [2_500, 5_000, 7_500, 10_000] as const,
  residualRiskAtFullReviewBps: 2_000,
} as const;

export interface SlotRequirements {
  /** Discoveries the company must have completed. */
  research: readonly string[];
  /** SystemRollout that must be 'active' (src/contracts/wave4-research.ts:7), or null. */
  installStep: SystemRolloutKind | null;
  /** Exact-version evidence beyond the required held-out capability report. */
  evidence: readonly SlotEvidenceGate[];
}
export type SlotEvidenceGate = { kind: 'suite'; suiteId: EvaluationSuiteId }
  | { kind: 'sandbox'; environmentId: string }
  | { kind: 'certification'; minimumLevel: number };
export type SlotScope = 'company' | 'fab' | 'site' | 'region-commodity';
export type SlotUnit = 'research-staff' | 'data-staff' | 'accounts' | 'exchanges' | 'effect' | 'civic' | 'mitigation' | 'standing' | 'intel';
export interface SlotDefinition {
  id: SlotId;
  system: 'research' | 'data' | 'products' | 'chips' | 'fabs' | 'energy' | 'hardware' | 'sites' | 'governments' | 'containment' | 'factions' | 'intelligence';
  name: string;
  description: string;
  scope: SlotScope;
  /** The model acts on behalf of the system while the slot is in use. */
  operating: boolean;
  /** Integer weights summing to 100. */
  weights: Readonly<Partial<Record<SlotDimension, number>>>;
  /** 0..10000. Risk = (10000 - safety) x sensitivity x oversight multiplier. */
  safetySensitivityBps: number;
  requires: SlotRequirements;
  /**
   * The design doc's `baseline`, expressed as parity: at fit 4000 one CUw of model work does the
   * job of `parityUnitsPerCUw` units (staff-weeks of `baselineRole`, accounts or exchanges).
   * An empty slot produces nothing extra (SPEC §16 D2).
   */
  baselineRole: StaffRole;
  unit: SlotUnit;
  parityUnitsPerCUw: number;
  /** Demand cap as a share of the system's own ordinary work this week (augment slots), or 10000. */
  demandCapBps: number;
  scale: { minCU: number; maxCU: number; stepCU: number; defaultCU: number };
  oversightRole: StaffRole;
  /** WorkRequest.priority; lower is granted first. Customer serving is 0 (src/modules/products.ts:134). */
  priority: number;
  /** 'fault' = internal lost output; 'incident' = public incident (content/incidents.ts). */
  riskOutcome: 'fault' | 'incident';
  /** Expected faults per executed CUw when risk is 10000 bps, in millionths. */
  faultsPerCUwAtFullRiskMicro: number;
  /** Operational logs: dataset domain and units per executed CUw. Quality = clamp(4000 + fit/2, 0, 9000). */
  logs: { domain: CapabilityDomain; unitsPerCUw: number };
  automates: readonly AutomationId[];
}

const INDUSTRY_SLOT_DEFINITIONS = Object.fromEntries(INDUSTRY_SLOTS.map(row => {
  const band = row.logs.domain;
  const logDomain = band === 'reasoning' || band === 'longContext' ? 'documents' : band === 'multimodal' ? 'tools' : band;
  const definition: SlotDefinition = {
    id: row.id,
    system: row.system,
    name: row.name,
    description: {
      'chips.design-copilot': 'Assist engineers with new chip designs and prototype work.',
      'fabs.yield-controller': 'Improve fabrication yield and schedule repeat batches.',
      'fabs.automation': 'Run fabrication automation using the model’s exact factory qualification.',
      'energy.grid-dispatcher': 'Reduce the training electricity bill and review energy contract offers.',
      'hardware.maintenance-planner': 'Retired hardware maintenance role. Existing assignments stay in Fleet history.',
      'sites.capacity-planner': 'Plan owned compute offers and balance serving capacity.',
    }[row.id],
    scope: row.scope,
    operating: true,
    weights: row.weights,
    safetySensitivityBps: row.safetySensitivityBps,
    requires: { research: [row.requiredResearch], installStep: null, evidence: row.requires.kind === 'none' ? []
      : row.requires.kind === 'certification' ? [{ kind: 'certification', minimumLevel: row.requires.tier }] : [row.requires] },
    baselineRole: row.baseline.role,
    unit: 'effect',
    parityUnitsPerCUw: row.baseline.pointsPerWeek || U / 4,
    demandCapBps: 10_000,
    scale: { minCU: U / 4, maxCU: 8 * U, stepCU: U / 4, defaultCU: U / 2 },
    oversightRole: row.baseline.role,
    priority: 55,
    riskOutcome: 'fault',
    faultsPerCUwAtFullRiskMicro: 60_000,
    logs: { domain: logDomain, unitsPerCUw: row.logs.unitsPerWeek / U },
    automates: row.automates.map(automation => automation.id),
  };
  return [definition.id, definition];
})) as Record<IndustrySlotId, SlotDefinition>;

const governanceSlotDetails = {
  'world.policy-analyst': { research: 'G2', description: 'Review law changes and assist with certification and public tenders.' },
  'world.defender': { research: 'G3', description: 'Mitigate the current threat using funded compute and the model’s measured character.' },
  'world.envoy': { research: 'G4', description: 'Build standing with factions and negotiate accords through their open channels.' },
  'market.intelligence-analyst': { research: 'G4', description: 'Produce intelligence points to commission reports about rival labs.' },
} satisfies Record<GovernanceSlotId, { research: string; description: string }>;

const GOVERNANCE_SLOT_DEFINITIONS = Object.fromEntries(GOVERNANCE_SLOTS.map(row => {
  const id = row.id as GovernanceSlotId, details = governanceSlotDetails[id], terms = row.release11!;
  const definition: SlotDefinition = { id, name: row.name, description: details.description, system: row.system as SlotDefinition['system'],
    scope: 'company', operating: row.operating, weights: row.weights, safetySensitivityBps: row.safetySensitivityBps,
    requires: { research: [details.research], installStep: null,
      evidence: [{ kind: 'suite', suiteId: id === 'market.intelligence-analyst' ? 'expanded-capabilities-1' : 'character-audit-1' }] },
    baselineRole: row.baseline.role, unit: terms.unit, parityUnitsPerCUw: terms.parityUnitsPerCUw, demandCapBps: terms.demandCapBps,
    scale: terms.scale, oversightRole: terms.oversightRole, priority: terms.priority, riskOutcome: terms.riskOutcome,
    faultsPerCUwAtFullRiskMicro: terms.faultsPerCUwAtFullRiskMicro,
    logs: { domain: row.logs?.domain === 'conversation' ? 'conversation' : 'documents', unitsPerCUw: terms.logsUnitsPerCUw },
    automates: row.automates.map(automation => automation.id as GovernanceAutomationId),
  };
  return [id, definition];
})) as Record<GovernanceSlotId, SlotDefinition>;

export const SLOT_DEFINITIONS: Readonly<Record<SlotId, SlotDefinition>> = {
  ...INDUSTRY_SLOT_DEFINITIONS,
  ...GOVERNANCE_SLOT_DEFINITIONS,
  // Replaces ResearchAssistant / configure_research_assistant (src/contracts/wave4-research.ts:58,72).
  // Standalone APPLIED_ROLES "research" (L713, quality L743: .40 verified + .25 skill[2] + .20 factuality + .15 calibration).
  'research-assistant': {
    id: 'research-assistant', system: 'research', name: 'Research assistant',
    scope: 'company', operating: true,
    description: 'Reviews literature, drafts experiments and checks results, adding Research points to running discoveries.',
    weights: { coding: 30, reasoning: 30, tools: 25, documents: 15 },
    safetySensitivityBps: 3_000,
    requires: { research: ['R15'], installStep: 'research-assistant', evidence: [] },
    baselineRole: 'research', unit: 'research-staff',
    // AI staff (alpha.16): priced against a researcher hire, see AI_STAFF_RULES.
    parityUnitsPerCUw: (45 * U) / 100,
    demandCapBps: 30_000,
    scale: { minCU: U / 4, maxCU: 16 * U, stepCU: U / 4, defaultCU: U },
    oversightRole: 'ml', priority: 45, // ASSISTANCE request priority (src/modules/applied-research.ts:189)
    riskOutcome: 'fault', faultsPerCUwAtFullRiskMicro: 2_000_000,
    logs: { domain: 'coding', unitsPerCUw: 40 },
    automates: ['auto-queue-research'],
  },
  // Standalone APPLIED_ROLES "data" (L712, quality L743: .40 skill[1] + .25 context + .20 factuality + .15 instruction).
  'data-curator': {
    id: 'data-curator', system: 'data', name: 'Data curator',
    scope: 'company', operating: true,
    description: 'Labels, filters and deduplicates incoming data, adding Data points to preparation, curation and deduplication jobs.',
    weights: { documents: 40, longContext: 25, reliability: 20, tools: 15 },
    safetySensitivityBps: 4_000,
    requires: { research: ['R2A'], installStep: 'deduplication', evidence: [] },
    baselineRole: 'data', unit: 'data-staff',
    // AI staff (alpha.16): priced against a data-engineer hire, see AI_STAFF_RULES.
    parityUnitsPerCUw: (8 * U) / 10,
    demandCapBps: 30_000,
    scale: { minCU: U / 4, maxCU: 16 * U, stepCU: U / 4, defaultCU: U / 2 },
    oversightRole: 'ml', priority: 40,
    riskOutcome: 'fault', faultsPerCUwAtFullRiskMicro: 2_000_000,
    logs: { domain: 'documents', unitsPerCUw: 40 },
    automates: ['auto-prepare-data'],
  },
  // Standalone APPLIED_ROLES "support" (L719) + supportAssignmentScores (L736-L738):
  // quality .35 conversation + .25 instruction + .20 factuality + .20 calibration.
  'support-agent': {
    id: 'support-agent', system: 'products', name: 'Support agent',
    scope: 'company', operating: true,
    description: 'Answers paying customers’ questions about your consumer and developer products, reducing ordinary churn.',
    weights: { conversation: 40, calibration: 20, helpfulness: 15, reliability: 15, policy: 10 },
    safetySensitivityBps: 8_000,
    requires: { research: ['R9A'], installStep: 'action-receipts', evidence: [{ kind: 'suite', suiteId: 'behavior-cases-1' }] },
    baselineRole: 'commercial', unit: 'accounts',
    parityUnitsPerCUw: 1_000, // new: paid accounts supported per CUw at parity (tune in long-campaign test)
    demandCapBps: 10_000,
    scale: { minCU: U / 4, maxCU: 8 * U, stepCU: U / 4, defaultCU: U },
    oversightRole: 'commercial', priority: 30,
    riskOutcome: 'incident', faultsPerCUwAtFullRiskMicro: 0,
    logs: { domain: 'conversation', unitsPerCUw: 60 },
    automates: ['auto-renew-business'],
  },
  // New (design doc §3.4 "Service monitor: calibration, reliability"). Standalone has no role; its
  // effect replaces the Standalone "enhanced monitoring" policy (L2922-L2924: 0.30 exposure, 1.12 work).
  'service-monitor': {
    id: 'service-monitor', system: 'products', name: 'Service monitor',
    scope: 'company', operating: true,
    description: 'Watches live traffic for confident errors, unsafe answers and outages, reducing incidents on monitored products.',
    weights: { reliability: 30, calibration: 25, tools: 25, reasoning: 10, documents: 10 },
    safetySensitivityBps: 5_000,
    requires: { research: ['R1A'], installStep: null, evidence: [{ kind: 'suite', suiteId: 'behavior-cases-1' }] },
    baselineRole: 'ml', unit: 'exchanges',
    parityUnitsPerCUw: 200_000, // new: served exchanges monitored per CUw at parity
    demandCapBps: 10_000,
    scale: { minCU: U / 4, maxCU: 4 * U, stepCU: U / 4, defaultCU: U / 2 },
    oversightRole: 'ml', priority: 20,
    riskOutcome: 'fault', faultsPerCUwAtFullRiskMicro: 1_000_000,
    logs: { domain: 'tools', unitsPerCUw: 30 },
    automates: ['auto-promote-canary', 'auto-investigate-incidents'],
  },
};

/**
 * AI staff (alpha.16). The research assistant and data curator are model workers that stand
 * beside human hires. Each slot's parity (staff-weeks per CU-week at fit 40) is set so that,
 * at cloud rent and the comparison oversight share with a well-evaluated model (safety at or
 * above REVIEW_RULES.safeThresholdBps), a fit-40 model costs a little more per staff-week than
 * the role's weekly pay, fit 60 about 80% of it and fit 80 under two thirds of it:
 *   research: (rent 20,000 + 0.05 ML-weeks x 30,000) / 0.45 = 47,778 per researcher-week (pay 45,000);
 *   data:     (rent 20,000 + 0.05 ML-weeks x 30,000) / 0.80 = 26,875 per data-engineer week (pay 25,000).
 * An unevaluated model's lower safety multiplies the review cost, so it is worse still.
 * demandCapBps caps AI work on a project at 3x the human effort granted to it the same week: a
 * person must lead the work (no staff-free research or data jobs), but AI staff scale past what
 * hiring and onboarding allow. A research-assistant upgrade adds its bonus to this cap.
 */
export const AI_STAFF_RULES = {
  /** The oversight share used in hire-versus-model comparisons. */
  comparisonOversightBps: 5_000,
  slots: { research: 'research-assistant', data: 'data-curator' } as const,
} as const;

/** Effect constants of the four 1.1 slots. (new unless stated) */
export const SLOT_EFFECT_RULES = {
  support: {
    /** Max reduction of ordinary consumer/developer churn at full coverage. Standalone supportEffect caps at 40% (L739); halved because it costs no cash here. */
    maxChurnReliefBps: 2_000,
    /** Support conversations per covered account per week, for incident exposure. */
    exchangesPerAccount: 20,
    productKinds: ['basic-chat', 'developer-api'] as const,
  },
  monitor: {
    /** Incident-rate reduction = coverage x min(maxReductionBps, outputBps x strengthPerOutputBps / 10000). 7000 max mirrors Standalone enhanced monitoring 0.30 (L2924). */
    maxReductionBps: 7_000,
    strengthPerOutputBps: 3_500,
  },
  logQuality: { baseBps: 4_000, perFitBps: 5_000, maxBps: 9_000 },
  /** Bounded retained history. */
  maxArchivedAssignmentsPerCompany: 32,
  /** Weeks without compute after which a slot raises a Next decision stop. */
  stalledWeeksBeforeStop: 2,
} as const;

export interface AutomationDefinition {
  id: AutomationId;
  slotId: SlotId;
  name: string;
  /** What the model does, as an ordinary queued command. */
  action: string;
  minPlanningBps: number;
  /** Weekly chance to act once eligible = clamp(5000 + (planning - minPlanning) x 2, 5000, 10000). */
  allowedInCrisis: boolean;
  /** Extra settings the player gives when enabling. */
  params: readonly ('targetResearchId' | 'maxFeeCents' | 'priceBps')[];
}
/** Routine decisions a slotted model may take over (design doc §2.4, §6.4). (new) */
const industryAutomations = {} as Record<IndustryAutomationId, AutomationDefinition>;
for (const slot of INDUSTRY_SLOTS) for (const automation of slot.automates) {
  industryAutomations[automation.id] = {
    id: automation.id, slotId: slot.id, name: automation.label, action: automation.label,
    minPlanningBps: automation.minPlanningBps,
    allowedInCrisis: ['energy-contract-renewal', 'energy-spot-switch', 'cloud-tender-acceptance', 'cloud-spot-pricing'].includes(automation.id),
    params: [],
  };
}
const governanceAutomations = {} as Record<GovernanceAutomationId, AutomationDefinition>;
for (const slot of GOVERNANCE_SLOTS) for (const automation of slot.automates) {
  const id = automation.id as GovernanceAutomationId;
  governanceAutomations[id] = { id, slotId: slot.id as GovernanceSlotId, name: automation.name, action: automation.name,
    minPlanningBps: automation.minPlanningBps, allowedInCrisis: automation.id === 'incident-response',
    params: automation.id === 'tender-bidding' ? ['priceBps'] : [] };
}
export const AUTOMATIONS: Readonly<Record<AutomationId, AutomationDefinition>> = {
  ...industryAutomations,
  ...governanceAutomations,
  'auto-queue-research': { id: 'auto-queue-research', slotId: 'research-assistant', name: 'Queue the next discovery', action: 'start_research for the cheapest available prerequisite of your target, when no discovery is running', minPlanningBps: 5_000, allowedInCrisis: false, params: ['targetResearchId', 'maxFeeCents'] },
  'auto-prepare-data': { id: 'auto-prepare-data', slotId: 'data-curator', name: 'Prepare new datasets', action: 'prepare_data for an owned raw dataset with no job running or queued', minPlanningBps: 4_000, allowedInCrisis: false, params: ['maxFeeCents'] },
  'auto-renew-business': { id: 'auto-renew-business', slotId: 'support-agent', name: 'Renew healthy business licenses', action: 'set_business_renewal renew=true for an active contract delivering >= 95% service', minPlanningBps: 4_500, allowedInCrisis: true, params: [] },
  'auto-promote-canary': { id: 'auto-promote-canary', slotId: 'service-monitor', name: 'Promote qualified canaries', action: 'promote_prepared_release for a canary whose automatic decision is "qualified"', minPlanningBps: 6_000, allowedInCrisis: false, params: [] },
  'auto-investigate-incidents': { id: 'auto-investigate-incidents', slotId: 'service-monitor', name: 'Investigate incidents', action: 'respond_to_incident response=investigate for an open incident', minPlanningBps: 4_000, allowedInCrisis: true, params: [] },
};
export const AUTOMATION_RULES = {
  baseActBps: 5_000,
  actSlopePerBps: 2,
  renewMinimumServiceBps: 9_500,
  /** One automated command per assignment per week. */
  maxCommandsPerAssignmentPerWeek: 1,
  /** Cash guard: cash - reserved - fee >= weeks x known weekly cost. */
  cashGuardWeeks: 4,
  maxLogEntries: 200,
} as const;

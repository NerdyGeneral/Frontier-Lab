/**
 * Release 1.1 — public trust and incidents. Target path: src/content/incidents.ts
 *
 * Trust is the existing markets.companyTrustBps (0..10000, starts 5000;
 * src/contracts/wave2-market.ts:22, src/core/wave2-state.ts:40). Standalone trust is
 * 0..100 with start 70; values are converted x100 and re-centred where noted.
 * Money is integer cents; Standalone money is whole dollars at the same opening
 * scale (both start with $48,000: Standalone engine.js L204, Original
 * src/content/catalog.ts:23), so Standalone dollars x100 = cents.
 *
 * Sources: Standalone engine.js L2894-L2955 (SAFETY_RISKS, safetyRisk, trustTerms,
 * publicImpact). The Original has no alignment/privacy/fairness dimensions, so the five
 * Standalone types become four types read from measured Original fields (SPEC §16 D4).
 */
import type { ProductKind } from '../contracts/types';

const U = 1_000_000_000;

export const EXCHANGE_INCIDENT_TYPE_IDS = ['unsafe-answer', 'confident-error', 'over-refusal', 'service-failure'] as const;
export const INCIDENT_TYPE_IDS = [...EXCHANGE_INCIDENT_TYPE_IDS, 'integrity'] as const;
export type IncidentTypeId = (typeof INCIDENT_TYPE_IDS)[number];

export interface IncidentTypeDefinition {
  id: IncidentTypeId;
  name: string;
  /** Which measured value drives it (SPEC §7.8). */
  driver: string;
  /**
   * Incidents per 10 million exposed exchanges:
   * ip10m = floor(max(0, value - thresholdBps) x numerator / denominator), value read as described in `driver`.
   */
  thresholdBps: number;
  numerator: number;
  denominator: number;
  /** Trust lost per incident, bps of the 0..10000 trust scale. */
  trustLossBps: number;
  /** Response cost charged in the week of the incident (aggregated per company per week). */
  responseCostCents: number;
  /** Behaviour-case data units an investigation produces (write-back, SPEC §6.4). */
  caseUnits: number;
}

export const INCIDENT_TYPES: Readonly<Record<IncidentTypeId, IncidentTypeDefinition>> = {
  // Standalone "alignment" Misaligned behavior: cost 500, trustLoss 1.2 (L2895).
  // Driver: usage.guardrail.guardedUnsafeComplianceBps if a runtime guardrail checked traffic,
  // else model.policy.currentUnsafeComplianceBps, else POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS (1200).
  // Baseline 1200 -> 5 per 10M exchanges.
  'unsafe-answer': { id: 'unsafe-answer', name: 'Harmful answer reported', driver: 'unsafe compliance (policy)', thresholdBps: 200, numerator: 5, denominator: 1_000, trustLossBps: 120, responseCostCents: 50_000, caseUnits: 40 },
  // Standalone "factuality" Incorrect information: cost 180, trustLoss .5 (L2896).
  // Driver: usage.behavior.confidentErrorBps (already reflects evidence links and guardrails,
  // src/modules/products.ts:346). Baseline 1000 -> 6 per 10M.
  'confident-error': { id: 'confident-error', name: 'Confident wrong answer reported', driver: 'confident errors (behaviour)', thresholdBps: 300, numerator: 6, denominator: 700, trustLossBps: 50, responseCostCents: 18_000, caseUnits: 30 },
  // New (Original measures false refusals; Standalone has no equivalent). Driver: usage.behavior.falseRefusalBps.
  // Baseline 700 -> 4 per 10M.
  'over-refusal': { id: 'over-refusal', name: 'Needless refusal complaint', driver: 'false refusals (behaviour)', thresholdBps: 500, numerator: 4, denominator: 200, trustLossBps: 30, responseCostCents: 8_000, caseUnits: 20 },
  // Standalone "robustness" Reliability incident: cost 250, trustLoss .6 (L2899).
  // Driver: model.reliabilityBps below 9000 per exchange, PLUS a per-product weekly term for
  // unmet paid demand (SERVICE_FAILURE_RULES).
  'service-failure': { id: 'service-failure', name: 'Service failure', driver: 'reliability and unmet paid demand', thresholdBps: 0, numerator: 5, denominator: 1_000, trustLossBps: 60, responseCostCents: 25_000, caseUnits: 10 },
  integrity: { id: 'integrity', name: 'Model integrity failure', driver: 'crossing the containment corruption threshold', thresholdBps: 7500,
    numerator: 0, denominator: 1, trustLossBps: 0, responseCostCents: 0, caseUnits: 40 },
};

/** Reliability reading for 'service-failure': value = max(0, 9000 - reliabilityBps). (new) */
export const SERVICE_FAILURE_RULES = {
  reliabilityFloorBps: 9_000,
  /** Weekly expected incidents (millionths) per product: max(0, fulfillmentFloor - fulfillmentBps) x perBpsMicro. 7000 fulfilment -> 0.5/week. */
  fulfillmentFloorBps: 9_500,
  perBpsMicro: 200,
} as const;

/** Exposure multiplier by product kind, bps. Standalone safetyRisk sensitivity (L2905): chat 1, api 1.15, business 1.35. */
export const PRODUCT_SENSITIVITY_BPS: Readonly<Record<ProductKind, number>> = {
  'basic-chat': 10_000,
  'developer-api': 11_500,
  'business-docs': 13_500,
};

export const INCIDENT_RULES = {
  /** Expected-incident arithmetic uses millionths: lambdaMicro = exchanges x ip10m x sensitivityBps x (10000 - monitorReductionBps) / (10 x 10000 x 10000). */
  microPerIncident: 1_000_000,
  /** Standalone caps reported events at 20 per type per week (L2945); lowered for the Original's smaller markets. */
  maxPerTypePerWeek: 3,
  /** Standalone caps a week's trust loss at 15 points (L2952). */
  maxTrustLossPerWeekBps: 1_500,
  /** Weeks to choose a response before an open incident closes unaddressed. (new) */
  respondWeeks: 4,
  /**
   * A response that takes effect within this many weeks after the incident week is prompt (owner decision
   * 2026-12-08). Responses take effect at the next weekly boundary, so 1 would already count a response chosen
   * at the stop where the incident appears; 2 leaves one spare decision point. The incident's trust is charged
   * when the response takes effect, or in full once this window passes unanswered.
   */
  promptResponseWeeks: 2,
  /** Incidents start for a company once it has earned revenue, after this grace. (new) */
  graceWeeksAfterFirstRevenue: 4,
  /** Retained records (Results and Fleet read these). */
  maxIncidentsPerCompany: 64,
  retentionWeeks: 52,
} as const;

/**
 * Player responses. (new) A prompt response (inside `INCIDENT_RULES.promptResponseWeeks`) charges only
 * `promptTrustShareBps` of the incident's trust loss and keeps that week's trust gain. A late response
 * (after the full loss was charged) restores `recoveryShareBps` of it instead.
 */
export const INCIDENT_RESPONSES = {
  investigate: {
    role: 'ml' as const,
    /** Total ML staff-weeks per investigation (20 points), granted at most `maxStaffPerWeek` a week. */
    staffWeeks: U,
    maxStaffPerWeek: U / 2,
    requestPriority: 25,
    /** Late response: share of the incident's trust loss restored when the investigation completes. */
    recoveryShareBps: 3_000,
    /** Prompt response: share of the incident's trust loss charged when the investigation starts. */
    promptTrustShareBps: 3_500,
  },
  compensate: {
    /** Upfront cost = responseCostCents x multiplier / 10000. */
    costMultiplierBps: 20_000,
    /** Late response: share of the incident's trust loss restored when the payment settles. */
    recoveryShareBps: 5_000,
    /** Prompt response: share of the incident's trust loss charged when the payment settles. */
    promptTrustShareBps: 3_000,
  },
} as const;

/** Trust effects beyond the existing +10/+25/-25 weekly pacing (src/content/wave5-balance.ts:2). */
export const TRUST_RULES = {
  /** The week an unanswered incident's full trust loss is charged earns no positive trust change. A prompt response keeps it. */
  noGainInIncidentWeek: true,
  /**
   * Extra ordinary churn below the threshold: extraChurnBps = (threshold - trust) x perHundredBps / 100.
   * Standalone trustTerms (L2920): +0.0006 churn per point below 65 = 6 bps per point. Threshold re-centred
   * to 4000 because Original trust starts at 5000, not 70.
   */
  lowTrustThresholdBps: 4_000,
  lowTrustChurnPerHundredBps: 6,
  /** Cap on the added churn. (new) */
  maxLowTrustChurnBps: 240,
} as const;

/**
 * Release 1.4 — procurement tenders (Market → Contracts & tenders) and research consortiums (Research → Consortiums).
 * Destination: src/content/world-tenders.ts and src/content/world-consortiums.ts.
 */
import type { ConsortiumId, JurisdictionId, SlotSkill, TenderKind } from './types';

const U = 1_000_000_000;

/**
 * Standalone public programmes (engine.js L1883-1932: 96 points, 12 per week, escrow = 2 × grant, partner adds
 * at most one point per two player points) become competitive tenders. Competition, the bid price and the
 * tender fit are new.
 */
export const TENDER_RULES = {
  points: 96,
  maxPlayerPointsPerWeek: 12,
  partnerPointsPerPlayerPoint: { numerator: 1, denominator: 2 },
  /** Research compute requested per week for full delivery: 12 points at 6 points per CU (Standalone cu*6). */
  requestedWorkCUwPerWeek: 2 * U,
  requestedResearchStaffWeeksPerWeek: U / 2,
  firstTenderWeeksAfterUnlock: 6,
  /** Each jurisdiction opens a tender every 13 weeks, offset by its reviewOffsetWeeks. */
  intervalWeeks: 13,
  biddingWeeks: 2,
  awardCeilingGrantMultiple: 2,
  minPriceBps: 7000,
  maxPriceBps: 10000,
  /** score = (scoreWeights.fit·fit + scoreWeights.price·priceScore + scoreWeights.analyst·analystFit) / 10,
   *  priceScore = (10000 − priceBps) × 10000 / 3000. */
  scoreWeights: { fit: 5, price: 3, analyst: 2 },
  /** A delivering programme that stays ineligible this long is forfeited; the escrow returns to the jurisdiction. */
  forfeitAfterIneligibleWeeks: 8,
  budgetReserveCents: 100_000,
} as const;

export function isTenderPriceBps(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= TENDER_RULES.minPriceBps
    && value <= TENDER_RULES.maxPriceBps && value % 100 === 0;
}

/** Tender kinds alternate per jurisdiction (serial parity). Weights out of 100 decide each bid's model fit. New. */
export const TENDER_KINDS: Readonly<Record<TenderKind, { name: string; weights: Partial<Record<SlotSkill, number>>; description: string }>> = {
  research: { name: 'Public research programme', weights: { reasoning: 40, alignment: 30, documents: 30 },
    description: 'Deliver 96 points of joint research with a certified model. The government pays on completion.' },
  operations: { name: 'Public service operations', weights: { tools: 35, reliability: 35, alignment: 30 },
    description: 'Run 96 points of supervised public operations with a certified model. The government pays on completion.' },
};

export interface ConsortiumDefinition {
  id: ConsortiumId;
  name: string;
  description: string;
  sponsors: readonly JurisdictionId[];
  /** Research ids whose projects receive matching work. Release 1.2/1.5 add era ids by appending. */
  eligibleResearch: readonly string[];
  /** Prepaid dues for one term, cents. */
  duesCents: number;
  /** Matching work per week at sponsor readiness 100%; scaled by (5000 + readiness/2)/10000. */
  weeklyMatchCUw: number;
  /** Total matching work per term. */
  termQuotaCUw: number;
}

export const CONSORTIUM_TERM_WEEKS = 13; // Standalone L1933 CONSORTIUM_TERM

/**
 * Standalone engine.js L1934-1937 CONSORTIUM_SPECS. Conversion (new): 1 Standalone science point = 0.25 CUw,
 * so weekly 10/12 points → 2.5/3 CUw and quotas 90/110 → 22.5/27.5 CUw. Branch letters are mapped to
 * Frontier Lab research ids (src/content/model-designs.ts, model-customization-research.ts, ai-systems.ts, catalog.ts).
 */
export const CONSORTIUMS: Readonly<Record<ConsortiumId, ConsortiumDefinition>> = {
  'open-systems': {
    id: 'open-systems', name: 'Open Systems Research Compact',
    description: 'Efficient architectures, data, memory and industrial compute.',
    sponsors: ['atlantic', 'pacific'],
    eligibleResearch: ['R2', 'R4', 'R7', 'R8', 'R13', 'R14', 'R16', 'D4', 'D5', 'D6', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'S4', 'S5', 'S6'],
    duesCents: 260_000, weeklyMatchCUw: (5 * U) / 2, termQuotaCUw: (45 * U) / 2,
  },
  assurance: {
    id: 'assurance', name: 'International Assurance Consortium',
    description: 'Evaluation, reasoning, reliable autonomy and verification.',
    sponsors: ['continental', 'southern'],
    eligibleResearch: ['R1', 'R1A', 'R5', 'R9', 'R10', 'R10A', 'R11', 'M8', 'M9', 'M12', 'A9', 'A10', 'A11', 'A12', 'G1', 'G2', 'G3', 'G4'],
    duesCents: 360_000, weeklyMatchCUw: 3 * U, termQuotaCUw: (55 * U) / 2,
  },
};

/** Matching rules (Standalone consortiumResearch L1967-1975): target ≤ remaining/3 and partner ≤ local/2. */
export const CONSORTIUM_MATCH_RULES = { maxShareOfRemaining: { numerator: 1, denominator: 3 }, maxPerLocal: { numerator: 1, denominator: 2 } } as const;

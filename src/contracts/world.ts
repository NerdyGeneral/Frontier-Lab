import type { FactionId, IntelTopic, JurisdictionId, LawLevel, TenderKind, ConsortiumId, MeasuredGovernanceStat } from '../content/governance/types';
export type { FactionId, IntelTopic, JurisdictionId, LawLevel, TenderKind, ConsortiumId, GovernanceStat, MeasuredGovernanceStat } from '../content/governance/types';

export interface WorldSlice {
  schema: 1;
  /** Week Act IV opened (Act III complete); null while locked. Nothing below advances while null. */
  unlockedWeek: number | null;
  actIV: { streak: number; completedWeek: number | null };
  /** World pressure this week, bps: the active threat's strength × 100 (1.6 replaces this with front pressure). */
  pressureBps: number;
  /** 10000 in 1.4; written by the 1.6 crisis handler. */
  stabilityBps: number;
  /** Every jurisdiction counts as high-pressure until this week after any rogue event. */
  rogueAlertUntilWeek: number;
  governance: GovernanceState;
  consortiums: Record<string, ConsortiumMembership>;   // key: companyId (one active membership each)
  containment: ContainmentState;
  factions: FactionsState;
  defense: CollectiveDefenseState;
  intelligence: IntelligenceState;
  history: WorldWeekSummary[];                          // last 12 weeks
}

export interface GovernanceState {
  jurisdictions: Record<JurisdictionId, JurisdictionState>;
  certificates: Record<string, Certificate>;           // key: `${jurisdictionId}:${companyId}:${modelId}:${commandId}`
  grants: Record<string, GrantReceipt>;                // key: `${jurisdictionId}:${companyId}`
  tenders: Record<string, Tender>;                     // key: `tender-${serial}`; finished tenders kept 26 weeks
  nextTenderSerial: number;
}
export interface JurisdictionState {
  id: JurisdictionId;
  level: LawLevel;
  proposal: { level: LawLevel; announcedWeek: number; effectiveWeek: number } | null;
  budgetCents: number;
  readinessBps: number;
  aidTotal: number;
  last: { week: number; defenceCU: number; developmentCU: number; costCents: number; aid: number } | null;
}
export interface Certificate {
  id: string; jurisdictionId: JurisdictionId; companyId: string; modelId: string;
  level: 1 | 2;
  auditReportId: string;
  issuedWeek: number;
  feePaidCents: number;            // what was paid; never compared with AI_LAWS
  commandId: string;
  /** Recomputed weekly in commit: valid while the model still meets `level` and level ≥ the jurisdiction's level. */
  status: 'valid' | 'suspended' | 'superseded';
  reason: string | null;
}
export interface GrantReceipt { jurisdictionId: JurisdictionId; companyId: string; modelId: string; week: number; amountCents: number; commandId: string }

export interface Tender {
  id: string; serial: number; jurisdictionId: JurisdictionId; kind: TenderKind;
  openedWeek: number; closesWeek: number;
  level: 1 | 2;                    // max(1, jurisdiction level or announced level) when opened
  ceilingCents: number;            // 2 × grantCents when opened
  status: 'open' | 'unawarded' | 'delivering' | 'delivered' | 'forfeited';
  bids: Record<string, TenderBid>; // key: companyId
  award: TenderAward | null;
}
export interface TenderBid { companyId: string; modelId: string; priceBps: number; commandId: string; week: number; withdrawn: boolean }
export interface TenderAward {
  companyId: string; modelId: string;
  amountCents: number;             // ceiling × priceBps / 10000, escrowed from the jurisdiction budget
  scoreBps: number; fitBps: number;
  companyPoints: number; partnerPoints: number;
  /** Delivery points the award needs, fixed when it was awarded. */
  requiredPoints: number;
  paused: boolean; ineligibleWeeks: number;
  last: { week: number; companyPoints: number; partnerPoints: number; reason: string } | null;
  deliveredWeek: number | null;
}

export interface ConsortiumMembership {
  companyId: string; consortiumId: ConsortiumId; modelId: string; sponsorId: JurisdictionId;
  startedWeek: number; endWeek: number;      // endWeek = startedWeek + 13; matching runs while week < endWeek
  duesPaidCents: number; commandId: string;
  matchedCUw: number;                        // ≤ termQuotaCUw at join time (stored below)
  termQuotaCUw: number; weeklyMatchCUw: number;
  last: { week: number; matchedCUw: number; byProject?: Record<string, number>; reason: string } | null;
}

export interface ContainmentState {
  /** key: snapshot key (section 4.5). Only values > 0 are stored. 0..10000. */
  corruptionBps: Record<string, number>;
  /** startedWeek is the week the paid restoration was accepted (the snapshot went offline). */
  restoring: Record<string, { startedWeek: number; untilWeek: number; feePaidCents: number; commandId: string }>;
  threat: Threat | null;
  nextCrisisWeek: number;
  resolvedCount: number;
  /** Defender compute limit per company, whole CU 1..64 (default 8). */
  defenderLimitCU: Record<string, number>;
  integrityCases: IntegrityCase[];           // newest last, ≤ 24
  /** Lifetime counters per company (read by the 1.7 fleet verdict); recent events for windowed rules (≤ 16). */
  rogueCount: Record<string, number>;
  restoredCount: Record<string, number>;
  recentRogue: { week: number; companyId: string; modelId: string }[];
  last: ContainmentWeek | null;
}
export interface Threat {
  id: string;                                // `threat-${n}`
  origin: 'external' | 'owned' | 'rival';
  sourceModelId: string | null; sourceCompanyId: string | null; factionId: FactionId | null;
  strength: number;                          // 1..100 whole points
  startWeek: number;
}
export interface ContainmentWeek {
  week: number;
  changes: { modelKey: string; companyId: string; before: number; after: number; rogue: boolean }[];  // ≤ 64
  strengthBefore: number; strengthAfter: number; escalation: number;
  mitigation: { defenders: Record<string, number>; factions: number; programmes: number; governments: number };
  spawned: string | null; contained: string | null;
}
export type CompromiseSalesBindingRole = 'primary' | 'routed-secondary' | 'canary-incumbent' | 'canary-candidate';
export interface CompromiseSalesBill { week: number; amountCents: number }
export interface CompromiseSalesProduct {
  productId: string; contractId: string; productName: string;
  /** `serving` denotes traffic eligibility for this binding in the captured configuration. */
  bindings: { modelId: string; sourceId: string; role: CompromiseSalesBindingRole; affected: boolean; serving: boolean }[];
  /** Both points are for the whole product under the same billing contract. */
  latestBill: CompromiseSalesBill | null; previousBill: CompromiseSalesBill | null;
  marketAccessBps: number; servicePaused: boolean;
}
export interface CompromiseSalesSnapshot { productCount: number; products: CompromiseSalesProduct[] }
export interface IntegrityCase {
  id: string; week: number; companyId: string; modelId: string; behaviorUnits: number; qualityBps: number; mintedPacketId: string | null;
  /** Public sales evidence held at the original compromise crossing. Older events have no snapshot. */
  salesImpact?: CompromiseSalesSnapshot;
}
export interface IntegrityDataProvenance { caseId: string; modelId: string; week: number; behaviorUnits: number; qualityBps: number }

export interface FactionsState {
  rows: Record<FactionId, FactionState>;
  channels: Record<string, FactionChannel>;  // key: `${companyId}:${factionId}`
  accords: Record<string, Accord>;           // key: `${companyId}:${factionId}`
  last: { week: number; support: number; pressure: number; coordination: number } | null;
}
export interface FactionState {
  id: FactionId;
  alignment: number;          // 0..99 whole points
  capabilityBps: number;      // 0..9900 (points × 100, so growth stays integer)
  computeCU: number;          // ≤ 512
  reserve: number;            // faction credits ≤ 1,000,000
  standing: Record<string, number>;   // companyId → 0..100
  /** The faction's last weekly turn; the week is `FactionsState.last.week`. */
  last: { defenceCU: number; pressureCU: number; researchCU: number; expansion: number; support: number; pressure: number } | null;
}
export interface FactionChannel { companyId: string; factionId: FactionId; openedWeek: number; commandId: string }
export interface Accord { companyId: string; factionId: FactionId; startedWeek: number; untilWeek: number; envoyModelId: string; envoyFitBps: number; commandId: string; lastReviewWeek: number }

export interface CollectiveDefenseState {
  programmes: Record<string, DefenseProgrammeState>;   // key: companyId (player + 3 rivals)
  partnerships: Record<string, Partnership>;           // key: `${funderId}:${partnerId}`
}
export interface DefenseProgrammeState {
  companyId: string; readinessBps: number; totalAid: number;
  last: { week: number; budgetCU: number; defenceCU: number; developmentCU: number; costCents: number; aid: number } | null;
}
export interface Partnership { funderId: string; partnerId: string; startedWeek: number; untilWeek: number; grantCents: number; shareBonusBps: number; envoyModelId: string; commandId: string }

export interface IntelligenceState {
  pointsByCompany: Record<string, number>;   // 0..40
  reports: Record<string, IntelReport>;      // key: `intel-${serial}`; ≤ 24 per commissioning company
  nextSerial: number;
}
export interface IntelReport {
  id: string; companyId: string; targetCompanyId: string; topic: IntelTopic; tenderId: string | null;
  commissionedWeek: number; deliveredWeek: number | null;
  analystFitBps: number; bandBps: number; pointsSpent: number; feePaidCents: number;
  detectedByTarget: boolean;
  payload: IntelPayload | null;              // frozen snapshot at delivery
}
export type IntelPayload =
  | { topic: 'fleet'; slots: { slotId: string; modelName: string; fitLowBps: number; fitHighBps: number }[] }
  | { topic: 'governance'; certificates: { jurisdictionId: JurisdictionId; level: 1 | 2 }[]; audits: { modelName: string; stat: MeasuredGovernanceStat; lowBps: number; highBps: number }[]; corruptedModels: number }
  | { topic: 'roadmap'; campaign: string; queuedTraining: number; nextPlanWeek: number }
  | { topic: 'tender'; tenderId: string; filed?: boolean; priceLowBps: number; priceHighBps: number; fitLowBps: number; fitHighBps: number };

export interface WorldWeekSummary { week: number; pressureBps: number; accessBps: number; exposedModels: number; maxCorruptionBps: number; threatStrength: number }

export type WorldCommandPayload =
  | { kind: 'certify_model'; jurisdictionId: JurisdictionId; modelId: string }
  | { kind: 'claim_government_grant'; jurisdictionId: JurisdictionId; modelId: string }
  | { kind: 'bid_tender'; tenderId: string; modelId: string; priceBps: number }
  | { kind: 'cancel_tender_bid'; tenderId: string }
  | { kind: 'set_tender_programme_paused'; tenderId: string; paused: boolean }
  | { kind: 'join_consortium'; consortiumId: ConsortiumId; modelId: string }
  | { kind: 'set_defender_limit'; limitCU: number }
  | { kind: 'restore_model_integrity'; modelId: string }
  | { kind: 'open_faction_channel'; factionId: FactionId }
  | { kind: 'cancel_faction_channel'; factionId: FactionId }
  | { kind: 'propose_faction_accord'; factionId: FactionId }
  | { kind: 'cancel_faction_accord'; factionId: FactionId }
  | { kind: 'fund_defense_partnership'; partnerCompanyId: string }
  | { kind: 'commission_intelligence_report'; targetCompanyId: string; topic: IntelTopic; tenderId?: string };

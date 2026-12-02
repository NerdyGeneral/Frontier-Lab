/**
 * Release 1.4 — jurisdictions, AI law tiers, certification, grants and government crisis aid.
 * Destination: src/content/world-governments.ts.
 * Money: Standalone dollars × 100 = cents. The Standalone shares Frontier Lab's $48,000 opening
 * (Standalone ORIGINS "garage" vs src/content/catalog.ts:23 cashCents 4_800_000), so its prices port 1:1.
 * Fictional jurisdictions and laws; not real legal requirements (Standalone L1813 comment kept).
 */
import type { JurisdictionId, LawLevel } from './types';

export interface JurisdictionDefinition {
  id: JurisdictionId;
  name: string;
  /** Share of every market segment's population, whole percent; the four sum to 100. */
  marketWeight: number;
  /** Law level the jurisdiction returns to when the world is quiet. */
  preferredLevel: LawLevel;
  /** Public defence compute, whole CU. */
  computeCU: number;
  /** Starting crisis readiness, bps. */
  initialReadinessBps: number;
  /** Starting public budget and weekly appropriation, cents. */
  reserveCents: number;
  appropriationCents: number;
  /** The government's own alignment with human interests, bps (used for its crisis aid). */
  alignmentBps: number;
  /** Readiness gained per CU of development work, bps. */
  readinessPerCUBps: number;
  /** One-time research grant, cents; a procurement tender's award ceiling is twice this. */
  grantCents: number;
  /** Weeks after world unlock before this jurisdiction's first law review (spreads reviews). */
  reviewOffsetWeeks: number;
  /** Existing facility regions inside this jurisdiction (src/content/facility-regions.ts:4). Release 1.3 regions must declare one. */
  facilityRegions: readonly string[];
}

/** Standalone engine.js L1815-1820 GOVERNMENT_SPECS (weight, preferred, compute, initial, reserve, appropriation, alignment, rate, grant, offset). */
export const JURISDICTIONS: Readonly<Record<JurisdictionId, JurisdictionDefinition>> = {
  atlantic: { id: 'atlantic', name: 'Atlantic Republic', marketWeight: 30, preferredLevel: 0, computeCU: 18, initialReadinessBps: 4200,
    reserveCents: 2_800_000, appropriationCents: 52_000, alignmentBps: 8400, readinessPerCUBps: 110, grantCents: 500_000, reviewOffsetWeeks: 0, facilityRegions: [] },
  pacific: { id: 'pacific', name: 'Pacific Commonwealth', marketWeight: 28, preferredLevel: 1, computeCU: 20, initialReadinessBps: 4500,
    reserveCents: 3_200_000, appropriationCents: 60_000, alignmentBps: 8000, readinessPerCUBps: 130, grantCents: 600_000, reviewOffsetWeeks: 2, facilityRegions: ['coastal-exchange'] },
  continental: { id: 'continental', name: 'Continental Union', marketWeight: 25, preferredLevel: 2, computeCU: 16, initialReadinessBps: 5300,
    reserveCents: 3_000_000, appropriationCents: 50_000, alignmentBps: 9400, readinessPerCUBps: 90, grantCents: 550_000, reviewOffsetWeeks: 4, facilityRegions: [] },
  southern: { id: 'southern', name: 'Southern Federation', marketWeight: 17, preferredLevel: 0, computeCU: 12, initialReadinessBps: 3000,
    reserveCents: 2_000_000, appropriationCents: 38_000, alignmentBps: 8600, readinessPerCUBps: 100, grantCents: 400_000, reviewOffsetWeeks: 1, facilityRegions: ['solar-basin'] },
};
export const JURISDICTION_IDS: readonly JurisdictionId[] = ['atlantic', 'pacific', 'continental', 'southern'];

export interface LawDefinition {
  level: LawLevel;
  name: string;
  /** Effective (measured − corruption) alignment and robustness the certified model must hold. */
  minAlignmentBps: number;
  minRobustnessBps: number;
  /** Audit fee, cents. Stored on the certificate when paid. */
  certificationFeeCents: number;
  /** Extra evidence (Standalone L1855-1858): level 1 needs the workload-slices report; level 2 needs protected status, corruption ≤ 1000 and enhanced monitoring (service-monitor coverage ≥ 80%, containment.ts). */
  requiresWorkloadReport: boolean;
  requiresProtected: boolean;
  maxCorruptionBps: number | null;
  requiresEnhancedMonitoring: boolean;
}

/** Standalone engine.js L1821-1825 AI_LAWS and governmentRequirements L1850-1860. */
export const AI_LAWS: Readonly<Record<LawLevel, LawDefinition>> = {
  0: { level: 0, name: 'Open research & deployment', minAlignmentBps: 0, minRobustnessBps: 0, certificationFeeCents: 0,
    requiresWorkloadReport: false, requiresProtected: false, maxCorruptionBps: null, requiresEnhancedMonitoring: false },
  1: { level: 1, name: 'Assured deployment', minAlignmentBps: 7000, minRobustnessBps: 5500, certificationFeeCents: 100_000,
    requiresWorkloadReport: true, requiresProtected: false, maxCorruptionBps: null, requiresEnhancedMonitoring: false },
  2: { level: 2, name: 'Frontier assurance', minAlignmentBps: 9000, minRobustnessBps: 6500, certificationFeeCents: 200_000,
    requiresWorkloadReport: true, requiresProtected: true, maxCorruptionBps: 1000, requiresEnhancedMonitoring: true },
};

/** Weekly law review (Standalone governmentPlan L1827-1848). Pressure and stability in bps. */
export const LAW_REVIEW_RULES = {
  reviewEveryWeeks: 6,
  noticeWeeks: 2,
  /** "High" when world pressure ≥ 3500 or stability < 8500 (stability is fixed at 10000 until release 1.6). */
  highPressureBps: 3500,
  highStabilityBelowBps: 8500,
  /** "Quiet" when pressure ≤ 1000 and stability ≥ 9500. */
  quietPressureBps: 1000,
  quietStabilityAtLeastBps: 9500,
  /** New: any model (player or rival) going rogue keeps every jurisdiction "high" for this many weeks. */
  rogueAlertWeeks: 26,
} as const;

/** Release 1.3 already maps its eight world regions to these four jurisdictions
 * (`WORLD_REGION_JURISDICTIONS`, release-1.3/content/world-regions.ts:58-63); 1.4 uses that table and does not redefine it.
 * Weights stay population shares of every segment until 1.5 adds regional markets. */

/** Uncertified products lose new customers (Standalone governmentAccess L1861-1868): multiplier = 5500 + 4500 × accessibleWeight/100. */
export const MARKET_ACCESS_RULES = { floorBps: 5500, spanBps: 4500 } as const;

/** Government crisis aid (Standalone governmentPlan L1836-1845). */
export const GOVERNMENT_AID_RULES = {
  reserveFloorCents: 100_000,       // $1,000 kept back
  costPerCUCents: 8_000,            // $80 per CU-week
  qualifiedReadinessBps: 6000,
  defenceShareBps: 3500,            // up to 35% of public compute defends during a crisis
  capabilityWeights: { readiness: 55, alignment: 45 },
  aidFactorBps: 7500,
  budgetCapCents: 100_000_000,      // Standalone caps budgets at 1,000,000 dollars
} as const;

/** One-time research grant per jurisdiction per company (Standalone governmentQuote L1876-1880). */
export const GRANT_RULES = {
  minAlignmentBps: 8000,
  budgetReserveCents: 100_000,
  /** New: a grant is paid as a financing receipt and is excluded from Act goals' revenue criteria. */
  ledgerCategory: 'financing',
} as const;

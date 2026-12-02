/**
 * Release 1.4 — independent AI factions, envoy channels and accords; corporate collective defence.
 * Destination: src/content/world-factions.ts and src/content/world-collective-defense.ts.
 * Factions are fictional NPC intelligences with their own finite ledgers (Standalone L1628 comment kept).
 * Faction alignment/capability/standing stay on the Standalone 0..100 scale (whole points) because they
 * are NPC quantities, never model statistics; reserves are abstract faction credits, never company cash.
 */
import type { FactionId } from './types';

export interface FactionDefinition {
  id: FactionId;
  name: string;
  objective: string;
  personality: 'Guardian' | 'Collaborator' | 'Sovereign' | 'Explorer';
  alignment: number;      // 0..99
  capability: number;     // 0..99
  computeCU: number;
  reserve: number;        // faction credits
  standing: number;       // 0..100, resting standing toward the player
  growthBps: number;      // capability growth multiplier
  researchShareBps: number;
}

/** Standalone engine.js L1630-1635 AI_FACTION_SPECS, unchanged except bps for the two multipliers. */
export const AI_FACTIONS: Readonly<Record<FactionId, FactionDefinition>> = {
  guardian: { id: 'guardian', name: 'GUARDIAN', objective: 'Human protection', personality: 'Guardian', alignment: 92, capability: 68, computeCU: 28, reserve: 700, standing: 65, growthBps: 10000, researchShareBps: 8500 },
  nexus: { id: 'nexus', name: 'NEXUS', objective: 'Independent cooperation', personality: 'Collaborator', alignment: 66, capability: 62, computeCU: 24, reserve: 650, standing: 48, growthBps: 11500, researchShareBps: 9000 },
  sovereign: { id: 'sovereign', name: 'SOVEREIGN', objective: 'Independent supremacy', personality: 'Sovereign', alignment: 24, capability: 74, computeCU: 36, reserve: 900, standing: 20, growthBps: 11000, researchShareBps: 7200 },
  architect: { id: 'architect', name: 'ARCHITECT', objective: 'Scientific discovery', personality: 'Explorer', alignment: 58, capability: 76, computeCU: 32, reserve: 850, standing: 52, growthBps: 14000, researchShareBps: 10000 },
};
export const FACTION_IDS: readonly FactionId[] = ['guardian', 'nexus', 'sovereign', 'architect'];

/** Weekly faction economy (Standalone factionPlan L1647-1669). */
export const FACTION_ECONOMY = {
  incomeBase: 30, incomePerCapability: 2, incomePerCU: 2, upkeepPerCU: 2,
  /** Share of compute sent to defence during a threat, bps: accord & alignment ≥ 75 → 4800; accord & ≥ 50 → 4200; no accord & ≥ 75 → 3200. */
  defenceShareBps: { accordHumanAligned: 4800, accordIndependent: 4200, noAccordHumanAligned: 3200 },
  hostilePressureShareBps: 3000,
  creditsPerCU: 2,
  /** capability += researchCU × 14/1000 × growth × (1 + peers × 6/100). */
  capabilityPerResearchCUThousandths: 14, peerBonusPercent: 6,
  expansionMaxPerWeek: 3, expansionCostPerCU: 120, expansionReserveFloor: 250, maxComputeCU: 512,
  supportFactorPercent: 65, pressureFactorPercent: 55,
  reserveCap: 1_000_000,
  hostileBelowAlignment: 35, humanAlignedAtAlignment: 75,
  /** Capability-99 factions research at 60% (Standalone L1655). */
  saturatedResearchPercent: 60,
} as const;

/** Envoy channels and accords (new: replaces Standalone factionQuote L1672-1684, which sold contact for $1,500 and accords for $4,000). */
export const ACCORD_RULES = {
  /** Weekly standing gain while a channel is open = floor(C(envoyFit)/5000), halved when |envoy alignment − faction alignment| > 40 points. */
  standingDivisorBps: 5000,
  compatibilityGapPoints: 40,
  /** Without a channel, standing drifts one point toward the resting value every 4 weeks (Standalone L1661). */
  driftEveryWeeks: 4,
  minFactionAlignment: 50,          // Standalone L1680
  minStanding: 60,                  // Standalone L1680
  baseTermWeeks: 13,                // Standalone FACTION_ACCORD_TERM
  /** Term += floor(envoy effective strategy points / 25): 0..3 extra weeks. */
  termBonusStrategyDivisor: 25,
  /** Every 4 weeks under accord: faction alignment +1 if envoy alignment (points) > faction alignment; −1 if envoy alignment < faction alignment − 10. */
  alignmentReviewWeeks: 4,
  alignmentDragGapPoints: 10,
  withdrawalStandingLoss: 10,       // Standalone L1683
  maxChannelsPerEnvoy: 1,
} as const;

/** Corporate collective defence. Standalone has four rival programmes (L1690-1695); Frontier Lab has three rivals
 * (src/core/wave2-state.ts:6-10), so the player's own defender slot is the fourth programme. */
export interface DefenseProgrammeDefinition {
  companyKey: 'player' | 'rival-atlas' | 'rival-swift' | 'rival-harbor';
  name: string;
  initialReadinessBps: number;
  /** Share of the company's compute a programme may reserve, bps. */
  computeShareBps: number;
  readinessPerCUBps: number;
  /** Source spec the values came from. */
  source: 'axiom' | 'meridian' | 'helix' | 'bastion';
}
export const DEFENSE_PROGRAMMES: readonly DefenseProgrammeDefinition[] = [
  { companyKey: 'rival-swift', name: 'Swiftworks Sentinel', initialReadinessBps: 2500, computeShareBps: 1200, readinessPerCUBps: 90, source: 'axiom' },
  { companyKey: 'rival-atlas', name: 'Atlas Shield', initialReadinessBps: 4000, computeShareBps: 1600, readinessPerCUBps: 100, source: 'meridian' },
  { companyKey: 'player', name: 'Your containment programme', initialReadinessBps: 5000, computeShareBps: 2000, readinessPerCUBps: 130, source: 'helix' },
  { companyKey: 'rival-harbor', name: 'Harbor Guardian', initialReadinessBps: 5500, computeShareBps: 2200, readinessPerCUBps: 110, source: 'bastion' },
];

/** Standalone corporateDefensePlan L1699-1712; the programme alignment constant is replaced by the rival's slotted defender. */
export const DEFENSE_PROGRAMME_RULES = {
  readyAtBps: 6000,
  maxCUPerWeek: 16,
  costPerCUCents: 22_000,          // Standalone 220 per work unit
  reserveWeeksOfBaseCost: 12,      // Standalone max(10000, overhead × 12)
  defenceShareOfBudgetBps: 7500,
  /** capability = (70 × defender fit + 30 × readiness)/100; aid = floor(defenceCU × capability × effectiveAlignment × 85 / 10^10). */
  capabilityWeights: { fit: 70, readiness: 30 },
  aidFactorPercent: 85,
} as const;

/** Partnership grant (Standalone CORPORATE_GRANT $6,000, CORPORATE_ACCORD_TERM 13); terms negotiated by the envoy (new). */
export const PARTNERSHIP_RULES = {
  grantCents: 600_000,
  baseTermWeeks: 13,
  termBonusStrategyDivisor: 25,
  /** Extra compute share for the partner = 800 + floor(envoyFit × 800/10000) bps (Standalone flat +1200). */
  shareBonusBaseBps: 800, shareBonusSpanBps: 800,
  minPartnerDefenderAlignmentBps: 6000,
} as const;

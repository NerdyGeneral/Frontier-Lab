/**
 * Release 1.6 — the Machine War branch: triggers, theatres, forces, production, civic protection,
 * polities, diplomacy, peace and postwar. Fictional regional strategy; all places and units are invented
 * (Standalone L2087 comment kept).
 * Destination: src/content/world-war.ts.
 *
 * Money: NPC polities keep abstract war credits (Standalone `credits`). The player and rival companies pay
 * in cents from their own ledger (DD 2.5 "one ledger"). Conversion for player-facing prices (new):
 * 1 Standalone war credit = 10_000 cents ($100).
 */
import type { CivicKind, DiplomacyAction, ForceClass, JurisdictionId, PolityId, TheatreId, WarSide } from './types';

const CREDIT_CENTS = 10_000;

/** What can start the war (Standalone warSource L2075-2082 and WAR_THRESHOLD L2089). The deliberate
 * "machine sovereignty project" is dropped; release 1.7's Machine path replaces it. */
export const WAR_TRIGGERS = {
  /** A compromised frontier-class model (player or rival) whose integrity front has lasted this long at this strength. */
  rogueModel: { corruptionBps: 7500, frontWeeks: 6, frontStrength: 60 },
  /** A hostile faction grown past these limits (Standalone capability 90, compute 80, alignment < 35). */
  hostileFaction: { capabilityBps: 9000, computeCU: 80, maxAlignment: 34 },
  /** Weeks the player has to choose an allegiance before the default (coalition) applies. */
  allegianceWindowWeeks: 2,
} as const;

/** New campaign scenario (DD 4 "it can still be chosen as a scenario at the start"). Applied to SOVEREIGN at world unlock. */
export const MACHINE_WAR_SCENARIO = {
  id: 'machine-war',
  name: 'Machine War',
  description: 'A hostile intelligence is already growing. The war will come once governments exist; prepare your fleet for it.',
  sovereign: { capabilityBps: 8400, computeCU: 64, growthBps: 16000 },
} as const;

export const ALLEGIANCES: Readonly<Record<WarSide, { name: string; available: string }>> = {
  coalition: { name: 'Human Coalition', available: 'Always.' },
  independent: { name: 'Independent Machines', available: 'An active accord with NEXUS or ARCHITECT when the war starts.' },
  skynet: { name: 'Command the machine side', available: 'Only when SKYNET is one of your own models. Locks the Humanity path in release 1.7.' },
};

/** Standalone WAR_UNITS L2091-2095 (cost credits 120/240/360 → cents; power; build weeks). Materials and
 * energy (Standalone warInputs L2109) are drawn from the industry slice by request-and-grant (DD 9). */
export const FORCE_CLASSES: Readonly<Record<ForceClass, { name: string; machineName: string; costCents: number; power: number; buildWeeks: number; materials: number; energy: number }>> = {
  line: { name: 'Infantry formation', machineName: 'Sentinel formation', costCents: 120 * CREDIT_CENTS, power: 1, buildWeeks: 1, materials: 2, energy: 2 },
  armor: { name: 'Armored formation', machineName: 'Hunter armor formation', costCents: 240 * CREDIT_CENTS, power: 2, buildWeeks: 2, materials: 4, energy: 3 },
  air: { name: 'Air wing', machineName: 'Aerodyne wing', costCents: 360 * CREDIT_CENTS, power: 3, buildWeeks: 2, materials: 6, energy: 4 },
};
export const FORCE_CAP_PER_CLASS = 30; // Standalone WAR_CAP

export interface TheatreDefinition {
  id: TheatreId; name: string; industry: number; neighbors: readonly TheatreId[];
  initialOwner: WarSide | 'neutral';
  initialArmy: Record<ForceClass, number>;
  /** New: the 1.4 jurisdiction this theatre lies in (null = unclaimed frontier). */
  jurisdiction: JurisdictionId | null;
  /** Standalone WAR_CHARTERS L2219: the faction polity rooted here (used for welfare pressure only). */
  charter: PolityId;
}

/** Standalone WAR_REGIONS L2096-2103 and warInitialBoard L2063-2065. Humanity → coalition. */
export const THEATRES: Readonly<Record<TheatreId, TheatreDefinition>> = {
  north: { id: 'north', name: 'Northern Arc', industry: 3, neighbors: ['west', 'central'], initialOwner: 'coalition', initialArmy: { line: 5, armor: 2, air: 0 }, jurisdiction: 'atlantic', charter: 'guardian' },
  central: { id: 'central', name: 'Central Basin', industry: 4, neighbors: ['north', 'east', 'south'], initialOwner: 'coalition', initialArmy: { line: 5, armor: 2, air: 0 }, jurisdiction: 'continental', charter: 'architect' },
  east: { id: 'east', name: 'Eastern Reach', industry: 3, neighbors: ['central', 'frontier'], initialOwner: 'skynet', initialArmy: { line: 6, armor: 2, air: 1 }, jurisdiction: 'pacific', charter: 'sovereign' },
  west: { id: 'west', name: 'Western Enclave', industry: 2, neighbors: ['north', 'south'], initialOwner: 'coalition', initialArmy: { line: 5, armor: 2, air: 0 }, jurisdiction: 'atlantic', charter: 'guardian' },
  south: { id: 'south', name: 'Southern Belt', industry: 3, neighbors: ['west', 'central', 'frontier'], initialOwner: 'neutral', initialArmy: { line: 3, armor: 1, air: 0 }, jurisdiction: 'southern', charter: 'nexus' },
  frontier: { id: 'frontier', name: 'Frontier Expanse', industry: 4, neighbors: ['east', 'south'], initialOwner: 'skynet', initialArmy: { line: 6, armor: 2, air: 1 }, jurisdiction: null, charter: 'architect' },
};

/** Standalone WAR_ASSETS L2105-2108. In 1.6 these are NPC-only capacity (each NPC side's abstract factories);
 * the player's and rivals' production capacity comes from their real industry and the logistics slot. */
export const NPC_WAR_ASSETS = {
  factory: { name: 'Fabrication plant', costCredits: 480, weeks: 3, cap: 3, unitsPerWeek: 1 },
  extractor: { name: 'Resource works', costCredits: 280, weeks: 2, cap: 5, unitsPerWeek: 0 },
  generator: { name: 'Power station', costCredits: 300, weeks: 2, cap: 5, unitsPerWeek: 0 },
  robots: { name: 'Synthetic workforce', costCredits: 240, weeks: 2, cap: 12, unitsPerWeek: 0 },
} as const;
/** NPC economy (Standalone warStep L2629, warRegionIncome L2133-2139): income 60 credits per industry point, cap 100,000. */
export const NPC_ECONOMY = { incomePerIndustry: 60, creditCap: 100_000, startingCredits: { coalition: 750, skynet: 750, independent: 450 } } as const;

/** Standalone WAR_CIVIC L2111-2117 (cost credits → cents; materials, energy, weeks, cap). Effects simplified (SPEC 8.7). */
export const CIVIC_KINDS: Readonly<Record<CivicKind, { name: string; costCents: number; materials: number; energy: number; weeks: number; cap: number; sides: readonly WarSide[] }>> = {
  shelter: { name: 'Underground settlement', costCents: 260 * CREDIT_CENTS, materials: 5, energy: 3, weeks: 2, cap: 5, sides: ['coalition', 'independent'] },
  care: { name: 'Community services', costCents: 200 * CREDIT_CENTS, materials: 4, energy: 2, weeks: 2, cap: 5, sides: ['coalition', 'independent', 'skynet'] },
  housing: { name: 'Synthetic residential district', costCents: 300 * CREDIT_CENTS, materials: 6, energy: 4, weeks: 3, cap: 5, sides: ['independent', 'skynet'] },
  residents: { name: 'Synthetic population expansion', costCents: 220 * CREDIT_CENTS, materials: 5, energy: 4, weeks: 2, cap: 60, sides: ['independent', 'skynet'] },
  relief: { name: 'Humanitarian relief', costCents: 100 * CREDIT_CENTS, materials: 2, energy: 2, weeks: 1, cap: 100, sides: ['coalition', 'independent'] },
};

/** Standalone WAR_POLITIES L2223 (ethics). Faction polities take their *current* 1.4 alignment as ethics at war start. */
export const POLITIES: Readonly<Record<PolityId, { name: string; goal: string; ethics: number | 'faction-alignment' }>> = {
  coalition: { name: 'Human Coalition', goal: 'Human protection and recovery', ethics: 95 },
  skynet: { name: 'SKYNET', goal: 'Centralized machine sovereignty', ethics: 20 },
  independent: { name: 'Independent Machines', goal: 'Regional autonomy', ethics: 58 },
  guardian: { name: 'GUARDIAN', goal: 'Human welfare and protected communities', ethics: 'faction-alignment' },
  nexus: { name: 'NEXUS', goal: 'Human-machine coexistence', ethics: 'faction-alignment' },
  sovereign: { name: 'SOVEREIGN', goal: 'Independent machine government', ethics: 'faction-alignment' },
  architect: { name: 'ARCHITECT', goal: 'Scientific and industrial advancement', ethics: 'faction-alignment' },
};
/** Pair standing = clamp(74 − |ethics difference| × 72/100, 15, 74) (Standalone warPoliticize L2235). */
export const STANDING_RULES = { start: 74, perEthicsPercent: 72, min: 15, max: 74, battleLoss: 10, truceGainPerWeek: 1, npcNegotiateEveryWeeks: 4, npcCompatibleEthicsGap: 35 } as const;

/** Standalone WAR_DIPLOMACY L2224 (minimum standing, weeks). Credit costs are removed: diplomacy uses negotiator capacity (SPEC 8.6). */
export const DIPLOMACY: Readonly<Record<DiplomacyAction, { name: string; minStanding: number; weeks: number; standingGain: number; needsTruce: boolean }>> = {
  dialogue: { name: 'Diplomatic dialogue', minStanding: 0, weeks: 0, standingGain: 12, needsTruce: false },
  truce: { name: 'Ceasefire', minStanding: 45, weeks: 8, standingGain: 5, needsTruce: false },
  trade: { name: 'Trade accord', minStanding: 55, weeks: 8, standingGain: 3, needsTruce: true },
  alliance: { name: 'Cooperation alliance', minStanding: 70, weeks: 12, standingGain: 5, needsTruce: true },
};

/** Faction polity in an alliance lends floor(computeCU / 8) line-equivalent power to each allied theatre it borders (new; replaces secession). */
export const FACTION_ALLY_RULES = { computePerLinePower: 8 } as const;

/** Standalone warPeaceReason L2263-2271 and victory L2676-2679. */
export const PEACE_RULES = { minStanding: 60, minWelfare: 70, victoryTheatres: 5, independentTheatres: 3 } as const;

/** New command/production rules (SPEC 8.3-8.5). */
export const COMMAND_RULES = {
  /** commandBps = 5000 + C(fit)/2; an empty commander slot = humanCommandBps. */
  humanCommandBps: 8000,
  /** At most three theatres may advance per week (Standalone MAX_WORLD_FRONTS). */
  maxOffensives: 3,
  /** An advancing theatre commits floor(75%) of each class (Standalone NPC keeps 1 back; player keeps 25%). */
  commitBps: 7500,
  /** Command drift: if the commander's effective alignment < 6000, each week draw < (6000 − alignment) × 2 bps breaks one truce. */
  driftAlignmentBps: 6000, driftFactor: 2,
} as const;
export const PRODUCTION_RULES = {
  /** Units per week per theatre = floor(industry × C(logisticsFit) / 10000). */
  emptySlotCurveBps: 10000,
  /** Cost multiplier = (12000 − fit × 4000 / 10000) / 10000: 1.2 at fit 0, 0.8 at fit 100. */
  costBaseBps: 12000, costSpanBps: 4000,
  /** Build weeks − 1 (minimum 1) when logistics fit ≥ 8000. */
  fastBuildFitBps: 8000,
  /** Governments reimburse coalition production: 5000 bps × (certified market weight / 100), from their budgets. */
  reimbursementBps: 5000,
} as const;

/** War demand (Standalone machineWarDemand L2736): shopping × (10000 − 2000 × closedTheatres / 6) / 10000.
 * New: a theatre held by a polity with an active trade accord with the player's side counts as open. */
export const WAR_DEMAND_RULES = { maxPenaltyBps: 2000 } as const;

/** Postwar (Standalone postwarInitial/Step L2682-2707, simplified): territory frozen, reconstruction tenders. */
export const POSTWAR_RULES = {
  reconstructionWeeks: 26,
  reconstructionTenderIntervalWeeks: 6,
  reconstructionCeilingMultipleBps: 15000,
  /** During the war SKYNET keeps a systemic front at strength max(20, 10 × theatres held). */
  skynetFrontPerTheatre: 10, skynetFrontFloor: 20,
} as const;

/** During the war, defence tenders open every 6 weeks with these weights (new). */
export const DEFENCE_TENDER = { intervalWeeks: 6, ceilingMultipleBps: 15000, weights: { strategy: 40, alignment: 30, reliability: 30 } } as const;

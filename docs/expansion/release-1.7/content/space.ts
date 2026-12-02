/**
 * Release 1.7 — Space (Act VI): destinations, colony projects, local logistics, mission autonomy,
 * and write-back as off-world compute and data. Speculative civilian space expansion; all prices and
 * quantities are game units (Standalone L2366 comment kept).
 * Destination: src/content/world-space.ts.
 *
 * Money: Standalone space prices are war credits; 1 credit = 10_000 cents ($100), the 1.6 conversion.
 * In the Standalone space is reachable only from a Machine War postwar board (spaceEnableQuote L2371-2375);
 * here it is the normal Act VI, with a postwar variant (POSTWAR_SPACE_VARIANTS).
 */

const CREDIT_CENTS = 10_000;
export type DestinationId = 'orbit' | 'moon' | 'mars';
export type SpaceProjectKind = 'settle' | 'power' | 'mine' | 'housing' | 'industry' | 'supplies';
export type SpaceLocalKind = 'port' | 'fleet';

/** Standalone SPACE_DESTINATIONS L2357-2361 (slots, cargo, cost, travel, requires). `delayWeeks` (new) is the
 * communication delay the mission autonomy model must cover; it equals travel time. */
export const SPACE_DESTINATIONS: Readonly<Record<DestinationId, { name: string; slots: number; cargo: number; settleCostCents: number; travelWeeks: number; delayWeeks: number; requires: DestinationId | null; requiresModel: boolean }>> = {
  orbit: { name: 'Earth orbit', slots: 4, cargo: 12, settleCostCents: 850 * CREDIT_CENTS, travelWeeks: 1, delayWeeks: 1, requires: null, requiresModel: false },
  moon: { name: 'Lunar settlements', slots: 3, cargo: 18, settleCostCents: 1400 * CREDIT_CENTS, travelWeeks: 2, delayWeeks: 2, requires: 'orbit', requiresModel: true },
  mars: { name: 'Martian settlements', slots: 2, cargo: 24, settleCostCents: 2200 * CREDIT_CENTS, travelWeeks: 4, delayWeeks: 4, requires: 'moon', requiresModel: true },
};

/** Standalone SPACE_PROJECTS L2362-2365 (cost, cargo, cap). */
export const SPACE_PROJECTS: Readonly<Record<SpaceProjectKind, { name: string; costCents: number | 'destination'; cargo: number | 'destination'; cap: number | null }>> = {
  settle: { name: 'Establish settlement', costCents: 'destination', cargo: 'destination', cap: null },
  power: { name: 'Power array', costCents: 420 * CREDIT_CENTS, cargo: 6, cap: 5 },
  mine: { name: 'Resource collection', costCents: 480 * CREDIT_CENTS, cargo: 8, cap: 5 },
  housing: { name: 'Residential habitat', costCents: 600 * CREDIT_CENTS, cargo: 10, cap: 5 },
  industry: { name: 'Civilian fabrication', costCents: 700 * CREDIT_CENTS, cargo: 12, cap: 4 },
  supplies: { name: 'Civilian resupply', costCents: 160 * CREDIT_CENTS, cargo: 4, cap: null },
};

/** Standalone SPACE_LOCAL L2396-2399 (cost, materials, energy, weeks, cap) and capacity rule L2401. */
export const SPACE_LOCAL: Readonly<Record<SpaceLocalKind, { name: string; costCents: number; materials: number; energy: number; weeks: number; cap: number; requires: SpaceLocalKind | null }>> = {
  port: { name: 'Civilian shipyard', costCents: 580 * CREDIT_CENTS, materials: 10, energy: 6, weeks: 3, cap: 2, requires: null },
  fleet: { name: 'Civilian freighter group', costCents: 440 * CREDIT_CENTS, materials: 8, energy: 5, weeks: 2, cap: 3, requires: 'port' },
};
/** Private cargo per week = min(port × 6, fleet × 4, energy − 8) (Standalone spaceLocalCapacity L2401). */
export const LOCAL_CAPACITY_RULES = { perPort: 6, perFleet: 4, energyReserve: 8 } as const;

/** Colony economy (Standalone spaceStep L2507-2530). */
export const COLONY_RULES = {
  stockCap: 100,                       // SPACE_STOCK
  launchCapPerMissionPerWeek: 8,       // SPACE_LAUNCH_CAP
  start: { population: 4, power: 1, mine: 1, housing: 1, industry: 0, materials: 12, energy: 12, welfareBps: 8000 },
  materialsPerMine: 3,
  energyPerPower: 4,
  populationPerNeed: 4,                // need = ceil(population / 4) of each stock
  productionMaterials: 2, productionEnergy: 1,
  /** Each produced unit exports for 45 credits (Standalone) → cents. Paid as a revenue receipt. */
  exportCentsPerUnit: 45 * CREDIT_CENTS,
  welfareGainBps: 200, welfareLossPerShortageBps: 400,
  growthWelfareBps: 8000, growthEveryWeeks: 3, populationPerHousing: 8,
  suppliesRestock: 20,
} as const;

/** Mission autonomy (new; DD 7.13 "Reads: autonomy under communication delay; reliability"). */
export const MISSION_AUTONOMY_RULES = {
  /** Effective fit at a destination = fit × (10000 − delayWeeks × (10000 − effectiveAutonomy) / 8) / 10000. */
  delayDivisor: 8,
  /** A mission's arrival succeeds when draw('space:arrive:' + missionId) × 10000 < min(10000, 6000 + C(effectiveFit) / 4). */
  arrivalBaseBps: 6000, arrivalCurveDivisor: 4,
  /** A failed arrival loses half the shipped cargo, which must be shipped again. */
  failureCargoLossBps: 5000,
  /** Colony stock yields and production are multiplied by min(12500, C(effectiveFit)) / 10000 at that destination. */
  yieldCapBps: 12500,
  /** Off-world, enhanced monitoring cuts corruption gain only to 80% (1.4 uses 60%). */
  offworldMonitoringBps: 8000,
  /** Empty slot: orbit runs at the staff baseline (C = 10000); moon and mars need a model. */
  emptySlotCurveBps: 10000,
} as const;

/** Write-back (DD 7.13 "off-world compute and data"). */
export const SPACE_WRITEBACK = {
  /** Training-only compute at each colony: 2 CU per power array beyond the first, read by the compute module as an off-world pool. */
  computeCUPerExtraPower: 2,
  /** Off-world observation data at moon and mars: 5 units per industry level per week, split 60/40 multimodal/reasoning, minted at 60. */
  dataUnitsPerIndustry: 5,
  dataSplitBps: { multimodal: 6000, reasoning: 4000 },
  mintAtUnits: 60,
  dataQualityBps: 8800,
} as const;

/** Act VI entry (new; DD 7.13 gate "orbital sandbox"). */
export const SPACE_ENTRY = {
  /** Release 1.5 planetary asset id for the orbital port (assumed). */
  orbitalPortAssetId: 'orbital-port',
  /** Release 1.5's "Orbital systems twin" (release-1.5/content/sandbox-environments-1-5.ts, research PLN6). */
  sandboxEnvironmentId: 'orbital',
} as const;

/** Postwar variant (DD 7.13 "with a post-war variant"). */
export const POSTWAR_SPACE_VARIANTS = {
  victory: { npcSpaceProgrammes: true, skynetOrbitSlots: 0, reconstructionOrbitalTenders: true, note: 'Victorious polities launch their own settlements and compete for slots.' },
  settlement: { npcSpaceProgrammes: true, skynetOrbitSlots: 1, reconstructionOrbitalTenders: true, note: 'SKYNET keeps one orbital settlement under the settlement terms.' },
  independent: { npcSpaceProgrammes: true, skynetOrbitSlots: 1, reconstructionOrbitalTenders: false, note: 'Independent machines and SKYNET both hold orbital settlements.' },
  defeat: { npcSpaceProgrammes: true, skynetOrbitSlots: 2, reconstructionOrbitalTenders: false, note: 'SKYNET holds two orbital slots; each SKYNET colony adds 1 to singularity rival growth.' },
  machineVictory: { npcSpaceProgrammes: true, skynetOrbitSlots: 0, reconstructionOrbitalTenders: false, note: 'Your colonies use synthetic crews: no welfare need, production +25%, mission model always operating.' },
} as const;
/** NPC space programmes (Standalone spaceStep L2531-2538): every 2 weeks a side with credits ≥ cost + 500 settles the next destination, else builds what its first colony lacks. */
export const NPC_SPACE_RULES = { everyWeeks: 2, creditMargin: 500, lowStock: 20 } as const;

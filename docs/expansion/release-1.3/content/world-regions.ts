/**
 * Release 1.3: the eight world regions and the site classes built in them.
 * Release 1.5 reuses WORLD_REGIONS unchanged for markets, deposits, freight and the
 * planetary network, so this table is the single regional identity of the expansion.
 *
 * Source: planetary-content.js REGIONS (Standalone source, lines 11-20): ids, names,
 * schematic x/y, slots, solar, wind, cost, cooling, grid, network, energyPrice.
 * Converted to basis points:
 *   powerBps       = round(grid / 120 * 10000)       (120 = mean grid of the 8 regions)
 *   coolingBps     = 5000 + cooling * 100
 *   overheadBps    = round(cost * 10000)
 *   energyBasisBps = round(energyPrice / 2 * 10000)  (2.0 = mean energy price)
 *   networkBps     = round(network / 120 * 10000)
 * The two Original site regions (src/content/facility-regions.ts:4-23) stay valid with their
 * power/cooling/overhead terms unchanged; they sit inside a world region chosen to agree with
 * the parallel 1.4 draft, which puts coastal-exchange in the Pacific Commonwealth and
 * solar-basin in the Southern Federation (release-1.4/content/jurisdictions.ts:41,45).
 */
export type WorldRegionId = 'north-america' | 'south-america' | 'europe' | 'africa' | 'middle-east' | 'south-asia' | 'east-asia' | 'oceania';
export type LegacyFacilityRegionId = 'solar-basin' | 'coastal-exchange';
/** Replaces FacilityRegionId (src/contracts/wave2-infrastructure.ts:3). */
export type SiteRegionId = LegacyFacilityRegionId | WorldRegionId;

export interface WorldRegionDefinition {
  id: WorldRegionId; name: string;
  /** Schematic map position on a 1000 x 500 canvas (not geography). */
  x: number; y: number;
  /** Land slots for the 1.5 planetary network (planetary-content.js). */
  landSlots: number;
  solarBps: number; windBps: number;
  powerBps: number; coolingBps: number; overheadBps: number; energyBasisBps: number; networkBps: number;
  /** Planetary baseline utility capacity, used by 1.5 (units as planetary-content.js). */
  gridUnits: number; coolingUnits: number; networkUnits: number;
}

export const WORLD_REGIONS: readonly WorldRegionDefinition[] = [
  { id: 'north-america', name: 'North America', x: 190, y: 145, landSlots: 36, solarBps: 10_000, windBps: 11_000, powerBps: 11_667, coolingBps: 12_000, overheadBps: 11_200, energyBasisBps: 11_500, networkBps: 12_500, gridUnits: 140, coolingUnits: 70, networkUnits: 150 },
  { id: 'south-america', name: 'South America', x: 310, y: 345, landSlots: 40, solarBps: 11_500, windBps: 10_000, powerBps: 8_333, coolingBps: 10_000, overheadBps: 9_200, energyBasisBps: 8_500, networkBps: 7_500, gridUnits: 100, coolingUnits: 50, networkUnits: 90 },
  { id: 'europe', name: 'Europe', x: 505, y: 130, landSlots: 28, solarBps: 8_000, windBps: 12_500, powerBps: 10_000, coolingBps: 13_000, overheadBps: 11_800, energyBasisBps: 13_500, networkBps: 13_333, gridUnits: 120, coolingUnits: 80, networkUnits: 160 },
  { id: 'africa', name: 'Africa', x: 520, y: 280, landSlots: 44, solarBps: 13_500, windBps: 9_000, powerBps: 6_667, coolingBps: 9_000, overheadBps: 8_600, energyBasisBps: 9_500, networkBps: 6_667, gridUnits: 80, coolingUnits: 40, networkUnits: 80 },
  { id: 'middle-east', name: 'Middle East', x: 610, y: 225, landSlots: 28, solarBps: 14_000, windBps: 8_000, powerBps: 11_667, coolingBps: 8_500, overheadBps: 10_200, energyBasisBps: 7_500, networkBps: 8_333, gridUnits: 140, coolingUnits: 35, networkUnits: 100 },
  { id: 'south-asia', name: 'South Asia', x: 700, y: 255, landSlots: 32, solarBps: 11_000, windBps: 9_500, powerBps: 9_167, coolingBps: 9_000, overheadBps: 9_000, energyBasisBps: 9_000, networkBps: 10_000, gridUnits: 110, coolingUnits: 40, networkUnits: 120 },
  { id: 'east-asia', name: 'East Asia', x: 815, y: 185, landSlots: 32, solarBps: 9_500, windBps: 10_500, powerBps: 10_833, coolingBps: 11_000, overheadBps: 10_000, energyBasisBps: 10_000, networkBps: 12_500, gridUnits: 130, coolingUnits: 60, networkUnits: 150 },
  { id: 'oceania', name: 'Oceania', x: 865, y: 390, landSlots: 40, solarBps: 13_000, windBps: 11_500, powerBps: 7_500, coolingBps: 10_500, overheadBps: 10_800, energyBasisBps: 12_000, networkBps: 8_333, gridUnits: 90, coolingUnits: 55, networkUnits: 100 },
];

/** The two Original regions keep their facility-regions.ts terms; only energy basis is new. */
export const LEGACY_REGION_TERMS: Readonly<Record<LegacyFacilityRegionId, { worldRegion: WorldRegionId; energyBasisBps: number }>> = {
  'solar-basin': { worldRegion: 'africa', energyBasisBps: 9_000 },          // new: inland solar contracts (Africa solar 1.35)
  'coastal-exchange': { worldRegion: 'east-asia', energyBasisBps: 11_000 },  // new: existing fiber exchange (East Asia network 150)
};

/**
 * Jurisdiction each world region belongs to, for release 1.4 (governments). Ids are those of
 * the parallel 1.4 draft (release-1.4/content/jurisdictions.ts:38-45). 1.4 owns the table; it is
 * stated here so that 1.3 sites always have an answer. New.
 */
export const WORLD_REGION_JURISDICTIONS: Readonly<Record<WorldRegionId, 'atlantic' | 'pacific' | 'continental' | 'southern'>> = {
  'north-america': 'atlantic', europe: 'atlantic',
  'east-asia': 'pacific', oceania: 'pacific',
  'middle-east': 'continental', 'south-asia': 'continental',
  'south-america': 'southern', africa: 'southern',
};
/** A site with no region (the first Original site, infrastructure.ts:96-101) is in North America at basis 10000. */
export const UNREGIONED_SITE = { worldRegion: 'north-america' as WorldRegionId, energyBasisBps: 10_000 } as const;

export type SiteClassId = 'standard' | 'campus';
export interface SiteClassDefinition {
  id: SiteClassId; name: string; requiredResearch: string | null;
  /** Multipliers on InfrastructureContent (src/content/wave2-infrastructure.ts:6-29). */
  slotsMultiplier: number; powerMultiplier: number; coolingMultiplier: number;
  fixedCostBps: number; stageCostBps: number; stageWeeksBps: number; siteStaffBps: number;
  /** A campus may only be started when the company already has an active site. */
  requiresActiveSite: boolean;
}
/**
 * Source: Standalone CAMPUS_TYPES (engine.js L489-L496): lab 24 slots, campus 160 slots
 * (6.7x) at 8.6x the fee. Original-native values: standard = the existing site (64 CU,
 * 64 power, 64 cooling, 24,000 cents/week, 4,000,000 cents to build); campus = 4x space
 * at 3x fixed cost and 3.5x construction cost. Hyperscale (Standalone 'hyperscale') is
 * deferred to the era that unlocks it (not in 1.3).
 */
export const SITE_CLASSES: readonly SiteClassDefinition[] = [
  { id: 'standard', name: 'Data center', requiredResearch: null, slotsMultiplier: 1, powerMultiplier: 1, coolingMultiplier: 1,
    fixedCostBps: 10_000, stageCostBps: 10_000, stageWeeksBps: 10_000, siteStaffBps: 10_000, requiresActiveSite: false },
  { id: 'campus', name: 'Campus', requiredResearch: 'IND9', slotsMultiplier: 4, powerMultiplier: 4, coolingMultiplier: 4,
    fixedCostBps: 30_000, stageCostBps: 35_000, stageWeeksBps: 15_000, siteStaffBps: 25_000, requiresActiveSite: true },
];

/** Raised limits. validate.ts:277-278 and :284 caps must be raised to match (see SPEC 14). */
export const INDUSTRY_SITE_LIMITS = {
  maxFacilitiesPerCompany: 10,       // was 4 (wave2-infrastructure.ts:11)
  maxRacksPerCompany: 160,           // was 64 (wave2-infrastructure.ts:10)
  maxSitesPerRegionPerCompany: 2,
} as const;

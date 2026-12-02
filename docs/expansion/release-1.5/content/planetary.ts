/**
 * Release 1.5: the planetary network — regional buildings, links and megaprojects.
 *
 * Source: planetary-content.js BUILDINGS (lines 31-41) and MEGAPROJECTS (lines 43-48);
 * engine.js PLANET_LINKS (L878-L882), planetOverview (L1170-L1203: utilities, support
 * buildings first, ratio = min(power, cooling, network coverage), grid import cost),
 * planetCoreQuote (L1204-L1211: fee = price * regional cost * distance factor for links,
 * work = ceil(work * distance)), planetQuote gates (L1212-L1238: research, slots,
 * one-per-region, regionalCount, evidence sandbox, cargo), coordinatedPlanetWork (L756-L762).
 * Conversions (commodities.ts header): price x 25 cents; weekly upkeep x 10 cents; CU and
 * MU / 10; energy, cooling, network, science, data, construction, cargo and work unchanged.
 * Research ids are the 1.5 ids in planetary-research.ts (Standalone pc-* ids mapped).
 * Evidence: the Standalone accepts any qualified run; here the run must be of the model
 * assigned to the project director slot (SPEC section 8).
 */
export type PlanetaryItemKind = 'building' | 'project';
export interface PlanetaryItemDefinition {
  id: string; name: string; kind: PlanetaryItemKind; requiredResearch: string;
  priceCents: number; work: number; upkeepCentsPerWeek: number; landSlots: number;
  energy: number; energyUse: number; cooling: number; coolingUse: number; network: number; networkUse: number;
  /** RESOURCE_SCALE units: CU and MU. */
  cu: number; memoryMU: number;
  science: number; data: number; construction: number; orbitalCargo: number;
  /** Orbital cargo consumed per unit of construction work. */
  cargoPerWorkBps: number;
  fuel: 'solar' | 'wind' | null;
  evidence: string | null;        // sandbox environment id
  regionalCount: number;          // regions with at least one asset or site required to start
  onePerCompany: boolean;
}
const U = 1_000_000_000;
const b = (x: Partial<PlanetaryItemDefinition> & Pick<PlanetaryItemDefinition, 'id' | 'name' | 'kind' | 'requiredResearch' | 'priceCents' | 'work' | 'upkeepCentsPerWeek' | 'landSlots'>): PlanetaryItemDefinition => ({
  energy: 0, energyUse: 0, cooling: 0, coolingUse: 0, network: 0, networkUse: 0, cu: 0, memoryMU: 0,
  science: 0, data: 0, construction: 0, orbitalCargo: 0, cargoPerWorkBps: 0, fuel: null, evidence: null, regionalCount: 0, onePerCompany: false, ...x,
});

export const PLANETARY_BUILDINGS: readonly PlanetaryItemDefinition[] = [
  b({ id: 'solar', name: 'Solar field', kind: 'building', requiredResearch: 'PLN2', priceCents: 3_500_000, work: 110, upkeepCentsPerWeek: 5_000, landSlots: 2, energy: 180, fuel: 'solar' }),
  b({ id: 'wind', name: 'Wind field', kind: 'building', requiredResearch: 'PLN2', priceCents: 4_000_000, work: 120, upkeepCentsPerWeek: 6_000, landSlots: 2, energy: 160, fuel: 'wind' }),
  b({ id: 'fusion', name: 'Fusion power station', kind: 'building', requiredResearch: 'PLN7', priceCents: 250_000_000, work: 1_800, upkeepCentsPerWeek: 180_000, landSlots: 3, energy: 1_800 }),
  b({ id: 'cooling', name: 'Cooling plant', kind: 'building', requiredResearch: 'PLN2', priceCents: 4_500_000, work: 140, upkeepCentsPerWeek: 9_000, landSlots: 1, energyUse: 20, cooling: 400 }),
  b({ id: 'relay', name: 'Network exchange', kind: 'building', requiredResearch: 'PLN2', priceCents: 4_000_000, work: 120, upkeepCentsPerWeek: 7_000, landSlots: 1, energyUse: 10, network: 500 }),
  b({ id: 'datacenter', name: 'Regional data center', kind: 'building', requiredResearch: 'PLN1', priceCents: 27_500_000, work: 500, upkeepCentsPerWeek: 75_000, landSlots: 3, energyUse: 80, coolingUse: 60, networkUse: 80, cu: 120 * U, memoryMU: 600 * U }),
  b({ id: 'laboratory', name: 'Autonomous laboratory', kind: 'building', requiredResearch: 'PLN4', priceCents: 45_000_000, work: 750, upkeepCentsPerWeek: 90_000, landSlots: 2, energyUse: 50, coolingUse: 40, networkUse: 35, science: 40, data: 20, evidence: 'research' }),
  b({ id: 'robotics', name: 'Robotic construction works', kind: 'building', requiredResearch: 'PLN5', priceCents: 62_500_000, work: 900, upkeepCentsPerWeek: 120_000, landSlots: 2, energyUse: 70, coolingUse: 45, networkUse: 30, construction: 30, evidence: 'factory' }),
  b({ id: 'orbital-port', name: 'Orbital logistics port', kind: 'building', requiredResearch: 'PLN6', priceCents: 375_000_000, work: 2_400, upkeepCentsPerWeek: 450_000, landSlots: 3, energyUse: 100, coolingUse: 60, networkUse: 70, orbitalCargo: 16, evidence: 'factory' }),
  b({ id: 'orbital-compute', name: 'Orbital compute array', kind: 'building', requiredResearch: 'PLN8', priceCents: 3_000_000_000, work: 7_000, upkeepCentsPerWeek: 3_300_000, landSlots: 4, energyUse: 1_600, coolingUse: 1_000, networkUse: 1_200, cu: 12_000 * U, memoryMU: 80_000 * U, cargoPerWorkBps: 1_000, evidence: 'planetary' }),
];

export const MEGAPROJECTS: readonly PlanetaryItemDefinition[] = [
  b({ id: 'continental-grid', name: 'Continental power backbone', kind: 'project', requiredResearch: 'MEGA1', priceCents: 3_000_000_000, work: 12_000, upkeepCentsPerWeek: 2_200_000, landSlots: 6, energy: 10_000, cooling: 5_000, network: 5_000, regionalCount: 4, evidence: 'planetary', onePerCompany: true }),
  b({ id: 'world-laboratory', name: 'World science complex', kind: 'project', requiredResearch: 'MEGA2', priceCents: 5_000_000_000, work: 16_000, upkeepCentsPerWeek: 4_500_000, landSlots: 6, energyUse: 1_800, coolingUse: 1_400, networkUse: 1_600, science: 600, data: 400, construction: 100, regionalCount: 4, evidence: 'planetary', onePerCompany: true }),
  b({ id: 'orbital-ring', name: 'Orbital logistics ring', kind: 'project', requiredResearch: 'MEGA3', priceCents: 12_500_000_000, work: 24_000, upkeepCentsPerWeek: 10_000_000, landSlots: 7, energyUse: 2_500, coolingUse: 1_600, network: 15_000, orbitalCargo: 180, regionalCount: 6, cargoPerWorkBps: 1_200, evidence: 'orbital', onePerCompany: true }),
  b({ id: 'solar-collector', name: 'Orbital solar collector', kind: 'project', requiredResearch: 'MEGA4', priceCents: 20_000_000_000, work: 36_000, upkeepCentsPerWeek: 18_000_000, landSlots: 8, energy: 100_000, coolingUse: 2_500, networkUse: 3_500, cu: 50_000 * U, memoryMU: 400_000 * U, regionalCount: 6, cargoPerWorkBps: 2_500, evidence: 'orbital', onePerCompany: true }),
];

export type PlanetaryLinkId = 'fiber' | 'grid' | 'orbital';
export interface PlanetaryLinkDefinition {
  id: PlanetaryLinkId; name: string; requiredResearch: string;
  priceCents: number; work: number; upkeepCentsPerWeek: number;
  /** Added at both endpoints. 'energy' is the transfer capacity for surplus owned generation (grid only). */
  network: number; energyTransfer: number; orbitalCargo: number;
  requiresOrbitalPortsAtBothEnds: boolean;
}
export const PLANETARY_LINKS: readonly PlanetaryLinkDefinition[] = [
  { id: 'fiber', name: 'Intercontinental fiber', requiredResearch: 'PLN2', priceCents: 8_750_000, work: 80, upkeepCentsPerWeek: 6_500, network: 200, energyTransfer: 0, orbitalCargo: 0, requiresOrbitalPortsAtBothEnds: false },
  { id: 'grid', name: 'High-voltage interconnector', requiredResearch: 'PLN3', priceCents: 16_250_000, work: 120, upkeepCentsPerWeek: 9_500, network: 0, energyTransfer: 250, orbitalCargo: 0, requiresOrbitalPortsAtBothEnds: false },
  { id: 'orbital', name: 'Orbital cargo corridor', requiredResearch: 'PLN6', priceCents: 150_000_000, work: 400, upkeepCentsPerWeek: 120_000, network: 100, energyTransfer: 0, orbitalCargo: 24, requiresOrbitalPortsAtBothEnds: true },
];

export const PLANETARY_RULES = {
  /** Construction resources per unit of work (Standalone: 1 CU and 1 ML point per 4 work, rescaled). */
  developmentCUwPerWork: U / 25,
  mlStaffPerWork: U / 100,
  /** Human construction crews: work per week available before buildings add construction output. */
  baseConstructionPerWeek: 100,
  /** Weekly energy cost per unit of grid import = energyUnitCents * basis/10000 * index/10000. */
  energyUnitCents: 1_000,
  /** Laboratory output to staff supply: 1 research point (U) per 20 science, 1 data point per 20 data. */
  sciencePerResearchPoint: 20,
  dataPerDataPoint: 20,
  /** Link fee = price * (overheadA + overheadB)/2/10000 * linkDistanceBps/10000; work = ceil(work * linkDistanceBps / 10000). */
  maxConstructionsActivePerCompany: 4,
  maxAssetsPerCompany: 96,
  maxLinksPerCompany: 28,
  /** Mothballed assets pay this share of upkeep and produce nothing. */
  mothballUpkeepBps: 5_000,
} as const;

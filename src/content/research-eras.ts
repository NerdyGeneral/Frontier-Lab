import type { EraId, ResearchLaneId, TechnologyDefinition } from '../contracts/research-eras';
import type { GameContent, ResearchDefinition } from '../contracts/types';
import { INDUSTRY_ERA_TECHNOLOGIES } from './research-era-industry';
import { LATE_ERA_TECHNOLOGIES } from './research-era-late';
import { IMPLEMENTED_ERA_TECHNOLOGIES } from './research-era-technologies';
import { INDUSTRY_RESEARCH, SUPPLY_RESEARCH } from './industry/industry-research';

export const RESEARCH_ERAS: Readonly<Record<EraId, { id: EraId; name: string }>> = {
  1: { id: 1, name: 'Foundations' },
  2: { id: 2, name: 'Industrial AI' },
  3: { id: 3, name: 'General intelligence' },
  4: { id: 4, name: 'Post-silicon computing' },
  5: { id: 5, name: 'Autonomous industry' },
  6: { id: 6, name: 'Planetary computing' },
  7: { id: 7, name: 'Beyond the frontier' },
};

export const ERA_GATE_IDS = ['frontier2', 'frontier3', 'frontier4', 'frontier5', 'frontier6'] as const;
/** The last technology of the tree. */
export const CAPSTONE_TECHNOLOGY_ID = 'frontier7';
export const ERA_TECHNOLOGIES: readonly TechnologyDefinition[] = [...IMPLEMENTED_ERA_TECHNOLOGIES, ...INDUSTRY_ERA_TECHNOLOGIES, ...LATE_ERA_TECHNOLOGIES];
export const ERA_TECHNOLOGY_ORDER = new Intl.Collator('en', { numeric: true }).compare;
const INDUSTRY_RESEARCH_IDS = new Set([...INDUSTRY_RESEARCH, ...SUPPLY_RESEARCH].map(definition => definition.id));
const SUPPLY_RESEARCH_IDS = new Set(SUPPLY_RESEARCH.map(definition => definition.id));

export function isIndustryResearch(researchId: string): boolean {
  return INDUSTRY_RESEARCH_IDS.has(researchId);
}

export function isSupplyResearch(researchId: string): boolean {
  return SUPPLY_RESEARCH_IDS.has(researchId);
}

export const FOUNDATION_RESEARCH_LANES: Readonly<Record<ResearchLaneId, readonly string[]>> = {
  data: ['R2', 'R2A', 'R4', 'R4B', 'R4C', 'S1', 'S2', 'D1', 'D2', 'M8', 'M11', 'T1', 'T9', 'T7', 'T14'],
  evaluation: ['R1', 'R1A', 'R1B', 'R5', 'R5A', 'R10A', 'S3', 'M12', 'M13', 'A9', 'A10', 'A11', 'A12', 'T10', 'G1', 'G2', 'G3', 'G4', 'T11'],
  models: ['R3', 'R3B', 'R7', 'R7A', 'R8', 'R8A', 'R8B', 'R13', 'R14', 'D4', 'D5', 'D6', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'A1', 'A2', 'A3', 'A4', 'T6', 'T2', 'T3', 'T4', 'T15', 'T8', 'T5', 'T12', 'T13', 'T16', 'T17'],
  agents: ['R6', 'R6A', 'R9', 'R9A', 'R10', 'R11', 'R11A', 'R15', 'D3', 'M9', 'M10', 'A5', 'A6', 'A7', 'A8'],
  operations: ['R12', 'R12A', 'R16', 'S4', 'S5', 'S6'],
};

export function isTechnologyDefinition(definition: ResearchDefinition): definition is TechnologyDefinition {
  return 'era' in definition;
}

export function technologyOf(researchId: string, content?: GameContent): TechnologyDefinition | undefined {
  const definition = (content?.research ?? ERA_TECHNOLOGIES).find(item => item.id === researchId);
  return definition && isTechnologyDefinition(definition) ? definition : undefined;
}

export function researchEraOf(definition: ResearchDefinition): EraId {
  if (isTechnologyDefinition(definition)) return definition.era;
  return isIndustryResearch(definition.id) ? 2 : 1;
}

export function researchLaneOf(definition: ResearchDefinition): ResearchLaneId {
  if (isTechnologyDefinition(definition)) return definition.lane;
  if (isIndustryResearch(definition.id)) return 'operations';
  return (Object.keys(FOUNDATION_RESEARCH_LANES) as ResearchLaneId[])
    .find(lane => FOUNDATION_RESEARCH_LANES[lane].includes(definition.id)) ?? 'data';
}

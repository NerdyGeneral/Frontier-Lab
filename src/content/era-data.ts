import type { DataCatalogItem } from '../contracts/wave2-lab';
import { ADVANCED_DATA_CATALOG } from './advanced-skills';

const multimodal = ADVANCED_DATA_CATALOG.find(item => item.id === 'advanced-multimodal-1')!;
const crossDomain = ADVANCED_DATA_CATALOG.find(item => item.id === 'advanced-broad-1')!;

/** The mapping gives new prices, volumes and quality. Other terms keep the existing specialty and cross-domain profiles. */
export const ERA_DATA_CATALOG: readonly DataCatalogItem[] = [
  { ...multimodal, id: 'frontier-industrial-multimodal-1', name: 'Industrial multimodal corpus',
    feeCents: 4_800_000, rawUnits: 1200, qualityBps: 9600 },
  { ...crossDomain, id: 'frontier-world-experience-1', name: 'World-model experience',
    feeCents: 19_000_000, rawUnits: 4000, qualityBps: 9700, broadUnits: 4000 },
];

export const ERA_DATA_QUALITY_RULES = { multimodalCoverageMinimumBps: 5000, maxBoostedQualityBps: 9800 } as const;

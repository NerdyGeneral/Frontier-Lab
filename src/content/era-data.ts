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
  { ...multimodal, id: 'frontier-sensor-fusion-1', name: 'Sensor fusion recordings',
    feeCents: 30_000_000, rawUnits: 6000, qualityBps: 9750 },
  { ...crossDomain, id: 'frontier-embodied-1', name: 'Embodied environment traces',
    feeCents: 45_000_000, rawUnits: 9000, qualityBps: 9800, broadUnits: 9000 },
  { ...crossDomain, id: 'frontier-planetary-observation-1', name: 'Planetary observation archive',
    feeCents: 70_000_000, rawUnits: 14_000, qualityBps: 9850, broadUnits: 14_000 },
  { ...crossDomain, id: 'frontier-stellar-corpus-1', name: 'Stellar scientific corpus',
    feeCents: 100_000_000, rawUnits: 20_000, qualityBps: 9900, broadUnits: 20_000 },
];

export const ERA_DATA_QUALITY_RULES = { multimodalCoverageMinimumBps: 5000, maxBoostedQualityBps: 9800, minimumPreparationStaffBps: 2000 } as const;

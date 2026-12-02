import type { FacilityRegionId, InfrastructureContent } from '../contracts/wave2-infrastructure';
import { mulDiv } from '../core/math';

export const FACILITY_REGIONS = {
  'solar-basin': {
    name: 'Solar Basin',
    description: 'Inland solar contracts lower site overhead. Hot afternoons leave less cooling for dense racks.',
    powerBps: 12500,
    coolingBps: 7500,
    overheadBps: 7000,
    networkCostBps: 10000,
    networkWeeksSaved: 0,
  },
  'coastal-exchange': {
    name: 'Coastal Exchange',
    description: 'A cool coastal corridor handles denser racks, and an existing fiber exchange cuts network build time. Site overhead is higher.',
    powerBps: 16250,
    coolingBps: 16250,
    overheadBps: 13000,
    networkCostBps: 5000,
    networkWeeksSaved: 1,
  },
} satisfies Record<FacilityRegionId, {
  name: string; description: string; powerBps: number; coolingBps: number; overheadBps: number; networkCostBps: number; networkWeeksSaved: number;
}>;

export function isFacilityRegion(value: unknown): value is FacilityRegionId {
  return typeof value === 'string' && Object.hasOwn(FACILITY_REGIONS, value);
}

export function getRegionalSiteTerms(content: InfrastructureContent, region?: FacilityRegionId) {
  const rules = region ? FACILITY_REGIONS[region] : undefined;
  return {
    powerUnits: mulDiv(content.sitePowerUnits, rules?.powerBps ?? 10000, 10000),
    coolingUnits: mulDiv(content.siteCoolingUnits, rules?.coolingBps ?? 10000, 10000),
    fixedCentsPerWeek: mulDiv(content.siteFixedCentsPerWeek, rules?.overheadBps ?? 10000, 10000),
  };
}

export function getRegionalConstructionStages(content: InfrastructureContent, region?: FacilityRegionId) {
  const rules = region ? FACILITY_REGIONS[region] : undefined;
  if (!rules || !rules.networkWeeksSaved) return content.stages;
  return content.stages.map(stage => stage.id === 'network-storage' ? {
    ...stage,
    costCents: Math.max(1, mulDiv(stage.costCents, rules.networkCostBps, 10000)),
    elapsedWeeks: Math.max(1, stage.elapsedWeeks - rules.networkWeeksSaved),
  } : stage);
}

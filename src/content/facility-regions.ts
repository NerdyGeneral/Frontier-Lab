import type { FacilityRegionId, InfrastructureContent } from '../contracts/wave2-infrastructure';
import { mulDiv } from '../core/math';
import { LEGACY_REGION_TERMS, SITE_CLASSES, UNREGIONED_SITE, WORLD_REGIONS } from './industry/world-regions';
import type { LegacyFacilityRegionId, SiteClassId } from './industry/world-regions';

interface FacilityRegionTerms {
  name: string;
  description: string;
  powerBps: number;
  coolingBps: number;
  overheadBps: number;
  networkCostBps: number;
  networkWeeksSaved: number;
}

const LEGACY_FACILITY_REGIONS = {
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
} satisfies Record<LegacyFacilityRegionId, FacilityRegionTerms>;

export const FACILITY_REGIONS = {
  ...Object.fromEntries(WORLD_REGIONS.map(region => [region.id, {
    name: region.name,
    description: 'Compare the local power, cooling, and operating costs.',
    powerBps: region.powerBps,
    coolingBps: region.coolingBps,
    overheadBps: region.overheadBps,
    networkCostBps: 10000,
    networkWeeksSaved: 0,
  }])),
  ...LEGACY_FACILITY_REGIONS,
} as Record<FacilityRegionId, FacilityRegionTerms>;

export function isFacilityRegion(value: unknown): value is FacilityRegionId {
  return typeof value === 'string' && Object.hasOwn(FACILITY_REGIONS, value);
}

export function siteClassDefinition(siteClass: SiteClassId = 'standard') {
  return SITE_CLASSES.find(definition => definition.id === siteClass)!;
}

export function regionalEnergyTerms(region?: FacilityRegionId) {
  if (!region) return UNREGIONED_SITE;
  if (region === 'solar-basin' || region === 'coastal-exchange') return LEGACY_REGION_TERMS[region];
  const definition = WORLD_REGIONS.find(value => value.id === region)!;
  return { worldRegion: definition.id, energyBasisBps: definition.energyBasisBps };
}

export function getRegionalSiteTerms(content: InfrastructureContent, region?: FacilityRegionId, siteClass?: SiteClassId) {
  const rules = region ? FACILITY_REGIONS[region] : undefined;
  const site = siteClassDefinition(siteClass);
  return {
    powerUnits: mulDiv(content.sitePowerUnits * site.powerMultiplier, rules?.powerBps ?? 10000, 10000),
    coolingUnits: mulDiv(content.siteCoolingUnits * site.coolingMultiplier, rules?.coolingBps ?? 10000, 10000),
    fixedCentsPerWeek: mulDiv(mulDiv(content.siteFixedCentsPerWeek, rules?.overheadBps ?? 10000, 10000), site.fixedCostBps, 10000),
  };
}

export function getRegionalConstructionStages(content: InfrastructureContent, region?: FacilityRegionId, siteClass?: SiteClassId) {
  const rules = region ? FACILITY_REGIONS[region] : undefined;
  const site = siteClassDefinition(siteClass);
  if (!rules?.networkWeeksSaved && site.id === 'standard') return content.stages;
  return content.stages.map(stage => {
    const networkWeeks = stage.id === 'network-storage' ? rules?.networkWeeksSaved ?? 0 : 0;
    const cost = networkWeeks ? Math.max(1, mulDiv(stage.costCents, rules?.networkCostBps ?? 10000, 10000)) : stage.costCents;
    const weeks = Math.max(1, stage.elapsedWeeks - networkWeeks);
    return { ...stage, costCents: mulDiv(cost, site.stageCostBps, 10000), elapsedWeeks: mulDiv(weeks, site.stageWeeksBps, 10000, 'ceil') };
  });
}

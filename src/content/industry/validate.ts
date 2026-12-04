import { CLOUD_TEMPLATES, SPOT_DEMAND_TABLE } from './cloud-market';
import { ENERGY_SEASONAL_BPS } from './energy-market';
import { FAB_TYPES } from './fabs';
import { INDUSTRY_RESEARCH } from './industry-research';
import { CONDITION_BANDS } from './reliability';
import { INDUSTRY_SITE_LIMITS, SITE_CLASSES, WORLD_REGIONS } from './world-regions';

export function validateIndustryContent(researchIds: ReadonlySet<string>, rackCU: unknown): string[] {
  const errors: string[] = [];
  const withinBps = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 30_000;
  if (ENERGY_SEASONAL_BPS.length !== 52 || ENERGY_SEASONAL_BPS.some(value => !Number.isSafeInteger(value) || Math.abs(value) >= 10_000))
    errors.push('industry.energy: requires 52 bounded weekly seasonal adjustments');
  if (SPOT_DEMAND_TABLE.some(([ratio, factor], index) => !withinBps(ratio) || !withinBps(factor)
    || index > 0 && (ratio <= SPOT_DEMAND_TABLE[index - 1][0] || factor >= SPOT_DEMAND_TABLE[index - 1][1])))
    errors.push('industry.spot: requires increasing price ratios and decreasing demand factors');
  if (CONDITION_BANDS.at(-1)?.minConditionBps !== 0 || CONDITION_BANDS.some((band, index) =>
    !withinBps(band.minConditionBps) || !withinBps(band.performanceBps)
    || index > 0 && band.minConditionBps >= CONDITION_BANDS[index - 1].minConditionBps))
    errors.push('industry.condition: requires descending bands through zero');
  if (FAB_TYPES.some(fab => !Number.isSafeInteger(fab.rateRacksPerWeek) || fab.rateRacksPerWeek < 1))
    errors.push('industry.fabs: each fab must have a positive whole-rack rate');
  for (const id of new Set([...INDUSTRY_RESEARCH.map(row => row.id), ...CLOUD_TEMPLATES.map(row => row.requiredResearch),
    ...SITE_CLASSES.flatMap(row => row.requiredResearch ? [row.requiredResearch] : [])])) {
    if (!researchIds.has(id)) errors.push(`industry.research: missing discovery ${id}`);
  }
  if (typeof rackCU === 'number' && Number.isSafeInteger(rackCU) && rackCU > 0
    && CLOUD_TEMPLATES.some(row => row.cu <= 0 || row.cu > INDUSTRY_SITE_LIMITS.maxRacksPerCompany * rackCU))
    errors.push('industry.cloud: a tender exceeds the permitted company rack capacity');
  if (WORLD_REGIONS.some(region => [region.powerBps, region.coolingBps, region.overheadBps, region.energyBasisBps, region.networkBps]
    .some(value => !withinBps(value)))) errors.push('industry.regions: regional tariffs or capacity are outside bounds');
  return errors;
}

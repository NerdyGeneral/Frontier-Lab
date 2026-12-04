import { WORLD_REGIONS } from '../industry/world-regions';
import { MATERIAL_REQUIREMENTS, SUPPLY_ENERGY_DISRUPTION, SUPPLY_RULES, SUPPLY_TYPES } from './commodities';
import { FREIGHT_LANES, FREIGHT_RULES } from './freight';

export function validateSupplyContent(researchIds: ReadonlySet<string>): string[] {
  const errors: string[] = [];
  const positiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0;
  const regionIds = new Set(WORLD_REGIONS.map(region => region.id));
  if (WORLD_REGIONS.length !== 8 || regionIds.size !== 8 || WORLD_REGIONS.some(region => !positiveInteger(region.overheadBps))) {
    errors.push('supply.regions: requires eight distinct regions with positive price factors');
  }
  const commodityIds = new Set(SUPPLY_TYPES.map(row => row.id));
  if (SUPPLY_TYPES.length !== 2 || !commodityIds.has('kits') || !commodityIds.has('substrate')
    || SUPPLY_TYPES.some(row => !row.name.trim() || ![row.marketCapacityUnits, row.baseRestockPerWeek, row.basePriceCents, row.companyStorageUnits,
      FREIGHT_RULES.weightPerUnit[row.id]].every(positiveInteger) || row.baseRestockPerWeek > row.marketCapacityUnits
      || FREIGHT_RULES.weightPerUnit[row.id] > FREIGHT_RULES.laneSlotsPerWeek)) {
    errors.push('supply.commodities: requires construction kits and fabrication substrate with usable stock, pricing and cargo terms');
  }
  const pairs = new Set<string>();
  for (const lane of FREIGHT_LANES) {
    const pair = [lane.a, lane.b].sort().join('|');
    if (!regionIds.has(lane.a) || !regionIds.has(lane.b) || lane.a === lane.b || lane.id !== lane.a + '|' + lane.b || pairs.has(pair)
      || !positiveInteger(lane.distance) || !positiveInteger(lane.transitWeeks) || lane.transitWeeks > 4 || !positiveInteger(lane.linkDistanceBps)) {
      errors.push(`supply.freight: invalid or duplicate lane ${lane.id}`);
    }
    pairs.add(pair);
  }
  if (pairs.size !== 28) errors.push('supply.freight: requires one bidirectional lane per regional pair');
  if (![...Object.values(SUPPLY_RULES), ...Object.values(MATERIAL_REQUIREMENTS), ...Object.values(SUPPLY_ENERGY_DISRUPTION),
    FREIGHT_RULES.laneSlotsPerWeek, FREIGHT_RULES.baseFeeCents, FREIGHT_RULES.perSlotWeekCents, FREIGHT_RULES.workPerTransitWeek,
    FREIGHT_RULES.maxActiveShipmentsPerCompany, FREIGHT_RULES.maxActiveShipmentsTotal, FREIGHT_RULES.completedKept].every(positiveInteger)
    || FREIGHT_RULES.maxActiveShipmentsPerCompany > FREIGHT_RULES.maxActiveShipmentsTotal
    || SUPPLY_ENERGY_DISRUPTION.maxLossBps >= 10_000) errors.push('supply.rules: invalid purchase, material, availability or freight bounds');
  for (const id of ['SUP1', 'FRT1']) if (!researchIds.has(id)) errors.push(`supply.research: missing discovery ${id}`);
  return errors;
}

import type { GameState } from '../contracts/types';
import type { FacilityRegionId } from '../contracts/wave2-infrastructure';
import type { ChipDesign, ChipFoundry } from '../contracts/wave4-hardware';
import { mulDiv } from './math';

/** Batch C backfill for the 1.0.0-alpha.2 to 1.0.0-alpha.3 step: compute, infrastructure and
 * silicon records start storing what they were bought with. Every number below is a frozen
 * copy of the alpha.2 tables, so this step gives the same result forever, whatever the live
 * tables say later. Fields that are already present are left alone. */

const U = 1_000_000_000;

/** content.infrastructure in alpha.2. */
const ALPHA_2_RACK_CU = 8 * U;
const ALPHA_2_INSTALLATION_STAFF = U;
const ALPHA_2_SITE_SLOTS_CU = 64 * U;
/** content.hardware memoryMUPerCU in alpha.2, by standard hardware class. */
const ALPHA_2_MEMORY_PER_CU: Readonly<Record<string, number>> = { general: 2 * U, 'memory-rich': 4 * U, training: 2 * U };
/** content.infrastructure.stages in alpha.2, in order. */
const ALPHA_2_STAGES = [
  { id: 'reservation', costCents: 400_000, weeks: 2, staff: U / 4 },
  { id: 'preparation', costCents: 400_000, weeks: 2, staff: U / 2 },
  { id: 'shell', costCents: 1_200_000, weeks: 6, staff: 3 * U / 4 },
  { id: 'power-cooling', costCents: 1_400_000, weeks: 6, staff: 3 * U / 2 },
  { id: 'network-storage', costCents: 400_000, weeks: 2, staff: U / 2 },
  { id: 'acceptance', costCents: 200_000, weeks: 2, staff: U / 2 },
] as const;
/** FACILITY_REGIONS network terms in alpha.2. */
const ALPHA_2_REGION_NETWORK: Readonly<Partial<Record<FacilityRegionId, { costBps: number; weeksSaved: number }>>> = {
  'solar-basin': { costBps: 10_000, weeksSaved: 0 },
  'coastal-exchange': { costBps: 5_000, weeksSaved: 1 },
};
/** RACK_RELOCATION_RULES.stages in alpha.2. */
const ALPHA_2_RELOCATION_STAGES = [{ weeks: 1, staff: U / 4 }, { weeks: 2, staff: 0 }, { weeks: 1, staff: 3 * U / 4 }] as const;
/** FACILITY_PROFILES effects in alpha.2. */
const ALPHA_2_PROFILE_EFFECTS = {
  serving: { trainingCapacityBps: 9000, servingCapacityBps: 10000, crossRackTrainingBps: 10000, servingVariableCostBps: 9000 },
  training: { trainingCapacityBps: 10000, servingCapacityBps: 9000, crossRackTrainingBps: 11000, servingVariableCostBps: 10000 },
} as const;
/** CHIP_RULES, GEN2_SILICON_RULES, CHIP_FOUNDRIES and HARDWARE_BUYERS values in alpha.2. */
const ALPHA_2_CHIP = {
  balancedPurchaseCentsPerCU: 110_000, widePurchaseCentsPerCU: 140_000, sparsePurchaseExtraCentsPerCU: 15_000,
  successorProductionPriceBps: 11_000, successorMemoryBonusMUPerCU: U,
};
const ALPHA_2_FOUNDRY_PRICE_BPS: Readonly<Record<ChipFoundry, number>> = { standard: 10_000, express: 12_500, 'high-yield': 11_500 };
const ALPHA_2_BUYERS: Readonly<Record<string, { racks: number; priceCents: number }>> = {
  'relay-edge': { racks: 1, priceCents: 1_450_000 },
  'vesper-systems': { racks: 2, priceCents: 3_200_000 },
  'summit-research': { racks: 2, priceCents: 2_850_000 },
};

function chipMemoryPerCU(design: Pick<ChipDesign, 'spec' | 'successor'>): number {
  return (design.spec.memory === 'wide' ? 4 : 2) * U + (design.successor?.improvement === 'memory' ? ALPHA_2_CHIP.successorMemoryBonusMUPerCU : 0);
}

function chipPurchaseCentsPerCU(design: Pick<ChipDesign, 'spec' | 'successor'>): number {
  const base = (design.spec.memory === 'wide' ? ALPHA_2_CHIP.widePurchaseCentsPerCU : ALPHA_2_CHIP.balancedPurchaseCentsPerCU)
    + (design.spec.architecture === 'sparse' ? ALPHA_2_CHIP.sparsePurchaseExtraCentsPerCU : 0);
  return design.successor ? mulDiv(base, ALPHA_2_CHIP.successorProductionPriceBps, 10_000, 'ceil') : base;
}

function regionalStage(index: number, region: FacilityRegionId | undefined) {
  const stage = ALPHA_2_STAGES[index], network = region ? ALPHA_2_REGION_NETWORK[region] : undefined;
  if (!stage || !network?.weeksSaved || stage.id !== 'network-storage') return stage;
  return { ...stage, costCents: Math.max(1, mulDiv(stage.costCents, network.costBps, 10_000)), weeks: Math.max(1, stage.weeks - network.weeksSaved) };
}

export function backfillAlpha3Infrastructure(state: GameState): void {
  const compute = state.slices.compute;
  for (const rack of Object.values(compute.racks ?? {})) {
    const filled = rack as Partial<typeof rack> & typeof rack;
    if (rack.chipDesignId === undefined) {
      filled.usableCU ??= ALPHA_2_RACK_CU;
      const perCU = ALPHA_2_MEMORY_PER_CU[rack.hardwareId];
      if (perCU !== undefined) filled.memoryMU ??= mulDiv(filled.usableCU, perCU, U);
    } else {
      const design = compute.chipDesigns?.[rack.chipDesignId];
      if (design && filled.usableCU !== undefined) filled.memoryMU ??= mulDiv(filled.usableCU, chipMemoryPerCU(design), U);
    }
    filled.requiredInstallStaff ??= ALPHA_2_INSTALLATION_STAFF;
  }
  for (const site of Object.values(compute.facilities ?? {})) {
    (site as Partial<typeof site>).slotsCU ??= ALPHA_2_SITE_SLOTS_CU;
    site.stages?.forEach((stage, index) => {
      const definition = regionalStage(index, site.region); if (!definition) return;
      const filled = stage as Partial<typeof stage>;
      filled.costCents ??= definition.costCents; filled.requiredWeeks ??= definition.weeks; filled.requiredStaff ??= definition.staff;
    });
  }
  for (const project of Object.values(compute.rackRelocations ?? {})) {
    project.stages?.forEach((stage, index) => {
      const definition = ALPHA_2_RELOCATION_STAGES[index]; if (!definition) return;
      const filled = stage as Partial<typeof stage>;
      filled.requiredWeeks ??= definition.weeks; filled.requiredStaff ??= definition.staff;
    });
  }
  for (const project of Object.values(compute.facilitySpecializations ?? {})) {
    const effects = ALPHA_2_PROFILE_EFFECTS[project.profile];
    if (effects) (project as Partial<typeof project>).effects ??= { ...effects };
  }
  for (const sale of Object.values(compute.hardwareSales ?? {})) {
    if (!sale) continue;
    const filled = sale as Partial<typeof sale> & typeof sale, buyer = ALPHA_2_BUYERS[sale.buyerId], design = compute.chipDesigns?.[sale.designId];
    filled.leadWeeks ??= sale.arrivalWeek - sale.orderedWeek;
    if (!buyer) continue;
    filled.racks ??= buyer.racks; filled.priceCents ??= buyer.priceCents;
    const priceBps = ALPHA_2_FOUNDRY_PRICE_BPS[sale.foundry];
    if (design && priceBps !== undefined) {
      filled.costCents ??= buyer.racks * mulDiv(mulDiv(ALPHA_2_RACK_CU, chipPurchaseCentsPerCU(design), U), priceBps, 10_000, 'ceil');
    }
  }
}

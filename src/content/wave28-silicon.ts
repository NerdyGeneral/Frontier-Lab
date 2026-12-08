const U = 1_000_000_000;

/** Fictional Gen2 redesign targets. Research eligibility does not pay any design or prototype cost.
 * Kept as the generation-2 row of CHIP_GENERATION_RULES so existing Gen 2 designs keep their values. */
export const GEN2_SILICON_RULES = {
  requiredResearch: 'S6', maxSuccessorsPerCompany: 8,
  // Covers every bounded hardware/location/profile interval and fabric conversion.
  maximumReceiptBuckets: 4096,
  designFeeCents: 1_800_000, designHardwareStaff: 6 * U, designWorkCUw: 12 * U,
  prototypeFeeCents: 750_000, prototypeHardwareStaff: 3 * U, prototypeMlStaff: U, prototypeWorkCUw: 6 * U,
  memoryBonusMUPerCU: U, throughputBps: 11_000, productionPriceBps: 11_000,
} as const;

export type ChipGenerationNumber = 2 | 3 | 4 | 5;
export interface ChipGenerationStep {
  /** Research that must be complete before a design of this generation can be funded. */
  requiredResearch: string;
  designFeeCents: number; designHardwareStaff: number; designWorkCUw: number;
  prototypeFeeCents: number; prototypeHardwareStaff: number; prototypeMlStaff: number; prototypeWorkCUw: number;
  /** Gains for the one improvement chosen at this step. Each step adds to its parent's values. */
  memoryBonusMUPerCU: number; throughputBps: number; efficiencyBps: number;
  /** Production price relative to the parent design. */
  productionPriceBps: number;
}

/** Successor generations. Each step costs about 1.5 times the one before and gains less.
 * One improvement per step: more memory per CU, more speed on supported work, or lower
 * running cost and power (efficiency). Generation 1 is the original design. */
export const CHIP_GENERATION_RULES = {
  maximumGeneration: 5 as ChipGenerationNumber,
  /** Live successor designs (retired ones excluded) a company may hold. */
  maxSuccessorsPerCompany: 12,
  /** Successors funded directly from one parent; each must choose a different improvement. */
  maxSuccessorsPerParent: 2,
  /** Successor records kept per company, retired ones included. Retiring frees a live place only. */
  maxStoredSuccessorsPerCompany: 24,
  steps: {
    2: { requiredResearch: GEN2_SILICON_RULES.requiredResearch,
      designFeeCents: GEN2_SILICON_RULES.designFeeCents, designHardwareStaff: GEN2_SILICON_RULES.designHardwareStaff, designWorkCUw: GEN2_SILICON_RULES.designWorkCUw,
      prototypeFeeCents: GEN2_SILICON_RULES.prototypeFeeCents, prototypeHardwareStaff: GEN2_SILICON_RULES.prototypeHardwareStaff,
      prototypeMlStaff: GEN2_SILICON_RULES.prototypeMlStaff, prototypeWorkCUw: GEN2_SILICON_RULES.prototypeWorkCUw,
      memoryBonusMUPerCU: GEN2_SILICON_RULES.memoryBonusMUPerCU, throughputBps: GEN2_SILICON_RULES.throughputBps, efficiencyBps: 9_000,
      productionPriceBps: GEN2_SILICON_RULES.productionPriceBps },
    3: { requiredResearch: GEN2_SILICON_RULES.requiredResearch,
      designFeeCents: 2_700_000, designHardwareStaff: 9 * U, designWorkCUw: 18 * U,
      prototypeFeeCents: 1_125_000, prototypeHardwareStaff: 9 * U / 2, prototypeMlStaff: 3 * U / 2, prototypeWorkCUw: 9 * U,
      memoryBonusMUPerCU: 3 * U / 4, throughputBps: 10_700, efficiencyBps: 9_300, productionPriceBps: 10_800 },
    4: { requiredResearch: GEN2_SILICON_RULES.requiredResearch,
      designFeeCents: 4_050_000, designHardwareStaff: 27 * U / 2, designWorkCUw: 27 * U,
      prototypeFeeCents: 1_687_500, prototypeHardwareStaff: 27 * U / 4, prototypeMlStaff: 9 * U / 4, prototypeWorkCUw: 27 * U / 2,
      memoryBonusMUPerCU: U / 2, throughputBps: 10_500, efficiencyBps: 9_500, productionPriceBps: 10_600 },
    5: { requiredResearch: GEN2_SILICON_RULES.requiredResearch,
      designFeeCents: 6_075_000, designHardwareStaff: 81 * U / 4, designWorkCUw: 81 * U / 2,
      prototypeFeeCents: 2_531_250, prototypeHardwareStaff: 81 * U / 8, prototypeMlStaff: 27 * U / 8, prototypeWorkCUw: 81 * U / 4,
      memoryBonusMUPerCU: U / 4, throughputBps: 10_300, efficiencyBps: 9_700, productionPriceBps: 10_400 },
  } as Record<ChipGenerationNumber, ChipGenerationStep>,
  /** Rivals fund at most one successor at a time, and wait this long after the last one qualified. */
  rivalSuccessorIntervalWeeks: 26,
} as const;

export const CHIP_SUCCESSOR_IMPROVEMENTS = ['memory', 'throughput', 'efficiency'] as const;

export function chipGenerationStep(generation: number): ChipGenerationStep {
  const step = (CHIP_GENERATION_RULES.steps as Record<number, ChipGenerationStep | undefined>)[generation];
  if (!step) throw new Error('This chip generation is not available.');
  return step;
}

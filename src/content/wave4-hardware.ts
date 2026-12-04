import type { ChipDesign, ChipSpecification } from '../contracts/wave4-hardware';
import { CHIP_EXPERT_OPTIONS, CHIP_FIT_RULES, CHIP_PRECISION_OPTIONS, type ChipExperts, type ChipPrecision } from './industry/chip-fit';
import { GEN2_SILICON_RULES } from './wave28-silicon';
import { mulDiv } from '../core/math';

const U = 1_000_000_000;

/** Fictional late-game coefficients. Purchases never include installation or running costs. */
export const CHIP_RULES = {
  maxDesignsPerCompany: CHIP_FIT_RULES.maxDesignsPerCompany,
  maxBatchesPerCompany: 64,
  servingHistoryWeeks: 8,
  baseDesignFeeCents: 2_000_000,
  sparseDesignFeeCents: 500_000,
  wideDesignFeeCents: 300_000,
  prototypeFeeCents: 500_000,
  designHardwareStaff: 4 * U,
  sparseExtraHardwareStaff: 2 * U,
  designWorkCUw: 8 * U,
  sparseExtraWorkCUw: 4 * U,
  prototypeHardwareStaff: 2 * U,
  prototypeMlStaff: U,
  prototypeWorkCUw: 4 * U,
  fabricationWeeks: 5,
  balancedPurchaseCentsPerCU: 110_000,
  widePurchaseCentsPerCU: 140_000,
  sparsePurchaseExtraCentsPerCU: 15_000,
  fabricCostCents: 800_000,
  fabricElapsedWeeks: 3,
  fabricStaff: 2 * U,
  fabricWorkCUw: 4 * U,
  fabricFixedCentsPerWeek: 8_000,
  fabricOperatingStaff: U / 20,
  fabricCrossRackBps: 9_500,
} as const;

export function isChipSpecification(value: unknown): value is ChipSpecification {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const spec = value as Partial<ChipSpecification>;
  return Object.keys(spec).every(key => ['architecture', 'target', 'memory', 'precision', 'experts'].includes(key))
    && ['architecture', 'target', 'memory'].every(key => Object.hasOwn(spec, key))
    && (spec.architecture === 'dense' || spec.architecture === 'sparse')
    && (spec.target === 'inference' || spec.target === 'training')
    && (spec.memory === 'balanced' || spec.memory === 'wide')
    && (!Object.hasOwn(spec, 'precision') || spec.precision === 'fp8' || spec.precision === 'int4')
    && (!Object.hasOwn(spec, 'experts') || spec.architecture === 'sparse' && spec.experts === 16);
}

export function chipNativePrecision(spec: ChipSpecification): ChipPrecision {
  return spec.precision ?? 'bf16';
}

export function chipNativeExperts(spec: ChipSpecification): ChipExperts {
  return spec.experts ?? (spec.architecture === 'sparse' ? 8 : 0);
}

export function chipSpecializationResearch(spec: ChipSpecification): string[] {
  return [CHIP_PRECISION_OPTIONS[chipNativePrecision(spec)].requiredResearch, spec.experts === 16 ? CHIP_EXPERT_OPTIONS[16].requiredResearch : null]
    .filter((id): id is string => id !== null);
}

export function chipSpecificationKey(spec: ChipSpecification): string {
  return `${spec.architecture}:${spec.target}:${spec.memory}${spec.precision ? ':' + spec.precision : ''}${spec.experts ? ':x16' : ''}`;
}

export function chipSpecificationValues(spec: ChipSpecification) {
  const sparse = spec.architecture === 'sparse', wide = spec.memory === 'wide', training = spec.target === 'training';
  const precision = CHIP_PRECISION_OPTIONS[chipNativePrecision(spec)], experts = CHIP_EXPERT_OPTIONS[chipNativeExperts(spec)];
  const trainingBps = (wide ? 19_000 : 22_000) + (sparse ? 2_000 : 0);
  const servingBps = (wide ? 16_500 : 20_000) + (sparse ? 1_000 : 0);
  return {
    designFeeCents: CHIP_RULES.baseDesignFeeCents + (sparse ? CHIP_RULES.sparseDesignFeeCents : 0) + (wide ? CHIP_RULES.wideDesignFeeCents : 0)
      + precision.designFeeExtraCents + experts.designFeeExtraCents,
    designHardwareStaff: CHIP_RULES.designHardwareStaff + (sparse ? CHIP_RULES.sparseExtraHardwareStaff : 0) + precision.designHardwareStaffExtra,
    designWorkCUw: CHIP_RULES.designWorkCUw + (sparse ? CHIP_RULES.sparseExtraWorkCUw : 0) + precision.designWorkCUwExtra,
    purchaseCentsPerCU: (wide ? CHIP_RULES.widePurchaseCentsPerCU : CHIP_RULES.balancedPurchaseCentsPerCU) + (sparse ? CHIP_RULES.sparsePurchaseExtraCentsPerCU : 0)
      + precision.purchaseExtraCentsPerCU + experts.purchaseExtraCentsPerCU,
    memoryMUPerCU: (wide ? 4 : 2) * U,
    trainingBps: training ? mulDiv(trainingBps, precision.trainingBps, 10_000) : 0,
    servingBps: training ? 0 : mulDiv(servingBps, precision.servingBps, 10_000),
    powerPerCU: training ? (wide ? 1.3 : 1.1) : (wide ? 0.85 : 0.6),
    variableCentsPerCUw: training ? (wide ? 4_500 : 4_000) : (wide ? 3_000 : 2_500),
    deliveryWeeks: CHIP_RULES.fabricationWeeks + (sparse ? 1 : 0) + (wide ? 1 : 0),
  };
}

/** The single design-aware hardware profile. An original design returns its original values unchanged. */
export function chipDesignValues(design: Pick<ChipDesign, 'spec' | 'successor'>) {
  const base = chipSpecificationValues(design.spec);
  if (!design.successor) return base;
  return { ...base, designFeeCents: GEN2_SILICON_RULES.designFeeCents, designHardwareStaff: GEN2_SILICON_RULES.designHardwareStaff,
    designWorkCUw: GEN2_SILICON_RULES.designWorkCUw,
    purchaseCentsPerCU: mulDiv(base.purchaseCentsPerCU, GEN2_SILICON_RULES.productionPriceBps, 10_000, 'ceil'),
    memoryMUPerCU: base.memoryMUPerCU + (design.successor.improvement === 'memory' ? GEN2_SILICON_RULES.memoryBonusMUPerCU : 0),
    trainingBps: design.successor.improvement === 'throughput' ? mulDiv(base.trainingBps, GEN2_SILICON_RULES.throughputBps, 10_000) : base.trainingBps,
    servingBps: design.successor.improvement === 'throughput' ? mulDiv(base.servingBps, GEN2_SILICON_RULES.throughputBps, 10_000) : base.servingBps };
}

export function chipPrototypeValues(design: Pick<ChipDesign, 'successor'>) {
  const rules = design.successor ? GEN2_SILICON_RULES : CHIP_RULES;
  return { feeCents: rules.prototypeFeeCents, hardwareStaff: rules.prototypeHardwareStaff,
    mlStaff: rules.prototypeMlStaff, workCUw: rules.prototypeWorkCUw };
}

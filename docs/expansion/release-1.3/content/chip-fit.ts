/**
 * Release 1.3: chip/model fit. A model's precision, context window and expert count
 * must fit the custom chip it runs on.
 *
 * Source: new. The Standalone has chip precision (BF16/FP8/INT4, engine.js L508-L527,
 * chipOptions/chipQuote) and model precision, context and experts in its design
 * studio, but never compares them; any model runs on any chip. The model side comes
 * from the Original's ModelCustomization (src/contracts/model-customization.ts:5-12:
 * precision full|int8|int4, contextWindow standard|extended|ultra) and AISystemSpec
 * (src/contracts/ai-systems.ts:6: experts 4|8|16).
 *
 * Rule of scope: fit applies only to pools of custom-chip racks (rack.chipDesignId set).
 * Rented cloud and the three catalog GPUs (catalog.ts:86-88) are general-purpose and
 * always fit at 10000 bps, so no Act II balance changes.
 */
export type ChipPrecision = 'bf16' | 'fp8' | 'int4';
export type ModelPrecision = 'full' | 'int8' | 'int4';
export type ModelContext = 'standard' | 'extended' | 'ultra';
export type ChipExperts = 0 | 8 | 16;
export type ModelExperts = 0 | 4 | 8 | 16;

/** Extra spec values per native precision. Added to chipSpecificationValues (content/wave4-hardware.ts:40-55). */
export const CHIP_PRECISION_OPTIONS: Readonly<Record<ChipPrecision, {
  name: string; requiredResearch: string | null;
  designFeeExtraCents: number; designHardwareStaffExtra: number; designWorkCUwExtra: number;
  purchaseExtraCentsPerCU: number; servingBps: number; trainingBps: number;
}>> = {
  bf16: { name: 'BF16 native', requiredResearch: null, designFeeExtraCents: 0, designHardwareStaffExtra: 0, designWorkCUwExtra: 0, purchaseExtraCentsPerCU: 0, servingBps: 10_000, trainingBps: 10_000 },
  // Standalone chipQuote: FP8 x1.35 throughput, x1.10 complexity; INT4 x1.65, x1.22 (engine.js L516-L517).
  // Damped for the Original, where the custom-chip throughput is already 1.65-2.4x (wave4-hardware.ts:48-49).
  fp8: { name: 'FP8 native', requiredResearch: 'IND3', designFeeExtraCents: 300_000, designHardwareStaffExtra: 1_000_000_000, designWorkCUwExtra: 2_000_000_000, purchaseExtraCentsPerCU: 10_000, servingBps: 11_500, trainingBps: 11_000 },
  int4: { name: 'INT4 native', requiredResearch: 'IND4', designFeeExtraCents: 600_000, designHardwareStaffExtra: 2_000_000_000, designWorkCUwExtra: 4_000_000_000, purchaseExtraCentsPerCU: 20_000, servingBps: 13_000, trainingBps: 12_000 },
};

/**
 * Throughput fit [chip native precision][model precision], basis points.
 * The model's own serving discount (int8 15%, int4 30%: content/model-customization.ts:30-31)
 * is already in its normalized work. A chip without native support cannot realise it:
 *   bf16 chip, int8 model: 10000 * 0.85 = 8500;  int4 model: 7000.
 * An FP8 chip runs int4 at int8 speed: 0.70 / 0.85 = 8235 -> 8200. Wider-than-native
 * models are emulated: fp8 chip full 8000; int4 chip full 6500, int8 9000.
 */
export const PRECISION_FIT_BPS: Readonly<Record<ChipPrecision, Record<ModelPrecision, number>>> = {
  bf16: { full: 10_000, int8: 8_500, int4: 7_000 },
  fp8: { full: 8_000, int8: 10_000, int4: 8_200 },
  int4: { full: 6_500, int8: 9_000, int4: 10_000 },
};

/** Memory per useful CU the context window needs for weights plus KV cache, in RESOURCE_SCALE MU per CU. */
export const CONTEXT_MEMORY_PER_CU: Readonly<Record<ModelContext, number>> = {
  standard: 2_000_000_000,
  extended: 3_000_000_000,
  ultra: 4_000_000_000,
};
/** contextFit = min(10000, floor(chipMemoryPerCU * 10000 / required)). Balanced chips have 2 MU/CU, wide 4, Gen2 memory +1 (wave4-hardware.ts:47, wave28-silicon.ts:10). */

/** Native expert routing: dense chips 0; sparse chips 8 by default, 16 with IND5. */
export const CHIP_EXPERT_OPTIONS: Readonly<Record<ChipExperts, { requiredResearch: string | null; architecture: 'dense' | 'sparse'; designFeeExtraCents: number; purchaseExtraCentsPerCU: number }>> = {
  0: { requiredResearch: null, architecture: 'dense', designFeeExtraCents: 0, purchaseExtraCentsPerCU: 0 },
  8: { requiredResearch: 'R14', architecture: 'sparse', designFeeExtraCents: 0, purchaseExtraCentsPerCU: 0 },
  16: { requiredResearch: 'IND5', architecture: 'sparse', designFeeExtraCents: 400_000, purchaseExtraCentsPerCU: 8_000 },
};

/**
 * Expert fit [chip native experts][model experts], basis points. Models without an
 * experts system (AISystemSpec kind !== 'experts') count as 0 experts and always fit.
 * Emulated routing costs 1500 bps per doubling beyond native capacity, floor 5000.
 */
export const EXPERT_FIT_BPS: Readonly<Record<ChipExperts, Record<ModelExperts, number>>> = {
  0: { 0: 10_000, 4: 8_000, 8: 6_500, 16: 5_000 },
  8: { 0: 10_000, 4: 10_000, 8: 10_000, 16: 8_500 },
  16: { 0: 10_000, 4: 10_000, 8: 10_000, 16: 10_000 },
};

export const CHIP_FIT_RULES = {
  /** Below this combined fit the pool refuses the workload (poolSupportsWorkload false). */
  minimumFitBps: 4_000,
  /** Fit shown as a warning (amber) on the chip and pool cards below this value. */
  warningFitBps: 8_000,
  /** New cap on designs per company (one per valid spec key: 24 + 12 sparse 16-expert keys); was 8 (content/wave4-hardware.ts:9). */
  maxDesignsPerCompany: 36,
} as const;

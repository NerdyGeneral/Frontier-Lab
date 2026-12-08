import type { GameState } from '../contracts/types';
import type { ModelVariantKind, ModelVariantTerms } from '../contracts/wave4-research';

/** Variant effects in force at 1.0.0-alpha.15.6, kept here so the backfill never follows a later rebalance. */
const ALPHA_15_6_VARIANT_TERMS: Record<ModelVariantKind, ModelVariantTerms> = {
  compression: { servingWorkBps: 8000, memoryBps: 10000, scorePenaltyBps: 300 },
  'memory-format': { servingWorkBps: 10000, memoryBps: 5000, scorePenaltyBps: 500 },
};

/** Store on each deployment variant application the effects it was admitted with. */
export function backfillVariantTerms(state: GameState): void {
  for (const run of Object.values(state.slices.models?.applicationRuns ?? {})) {
    const saved = run as Partial<typeof run>;
    const terms = ALPHA_15_6_VARIANT_TERMS[run.variant];
    if (saved.terms === undefined && terms) run.terms = { ...terms };
  }
}

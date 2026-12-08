import type { GameState } from '../contracts/types';

/** Saves before orders could buy their materials hold site kit claims covered by stock alone: none allowed a purchase. */
export function backfillFacilityMaterialPurchases(state: GameState): void {
  for (const site of Object.values(state.slices.compute?.facilities ?? {})) {
    if (site?.materials && typeof site.materials === 'object' && !Object.hasOwn(site.materials, 'purchase')) site.materials.purchase = null;
  }
}

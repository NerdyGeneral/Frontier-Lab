import type { GameState } from '../contracts/types';

export function backfillAlpha9NativeStores(state: GameState): void {
  state.slices.products.studioNativeStores ??= {};
}

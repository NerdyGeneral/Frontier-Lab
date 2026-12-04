import type { GameState, ProductOffer } from '../contracts/types';
import { manualModelOfflineReason } from './world-model-availability';
import { guardrailedOfflineSecondaryReason } from './runtime-guardrails';

export function productModelOfflineReason(state: Readonly<GameState>, product: ProductOffer): string | undefined {
  const modelId = state.slices.products.deployments[product.deploymentId]?.modelId;
  return (modelId ? manualModelOfflineReason(state, modelId) : undefined) ?? guardrailedOfflineSecondaryReason(state, product);
}

export function productRuntimeActive(state: Readonly<GameState>, product: ProductOffer): boolean {
  return product.status === 'active' && !productModelOfflineReason(state, product);
}

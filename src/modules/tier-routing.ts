import type { GameState, ProductOffer } from '../contracts/types';
import { manualModelOfflineReason, modelRestoringReason } from './world-model-availability';
import { DEFAULT_FEATURES } from '../content/wave2-market';
import { CONTENT } from '../content/catalog';
import { eligibleModel, extendedContextRejection, requestMeter } from './product-models';
import { inheritedModelRights, pairedModelExecutionHints } from './model-runtime';
import { nativeStoreMemory } from './studio-native-serving';
import { getCompatibleComputePools } from './compute-pools';
import { activeEfficiency } from './product-efficiency';
import { currentRuntimeGuardrail, pendingRuntimeGuardrail } from './runtime-guardrails';

export function compactModelReason(state: Readonly<GameState>, offer: ProductOffer, modelId: string) {
  const primary = state.slices.models.versions[state.slices.products.deployments[offer.deploymentId].modelId];
  const model = state.slices.models.versions[modelId], features = offer.features ?? DEFAULT_FEATURES;
  if (!model || manualModelOfflineReason(state, modelId) || modelRestoringReason(state, modelId) || model.status !== 'released' || model.archived || !eligibleModel(state, modelId, offer.companyId, 'basic-chat')
    || !inheritedModelRights(state, modelId, CONTENT).hosted || (features.extendedContext && extendedContextRejection(model)))
    return 'Choose a released, available Basic Chat model with hosting rights and matching context.';
  if (model.id === primary.id || requestMeter(model, features).work >= requestMeter(primary, features).work)
    return 'Choose a model using less compute per request than the primary.';
  if (activeEfficiency(state, offer.id, 'routing') || currentRuntimeGuardrail(state, offer.id)?.enabled || pendingRuntimeGuardrail(state, offer.id)
    || activeEfficiency(state, offer.id, 'evidence-links'))
    return 'The existing routing or model-bound checks need the original model. Use the shared model for both plans.';
  const resident = primary.residentMU + nativeStoreMemory(primary) + model.residentMU + nativeStoreMemory(model);
  const pools = getCompatibleComputePools(state, offer.companyId, { ...pairedModelExecutionHints(primary, model), category: 'serving' });
  if (!pools.some(pool => pool.memoryMU >= resident + requestMeter(model, features).sessionMemory))
    return 'The two models need enough connected memory on one compatible pool.';
}

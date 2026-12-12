import type { Deployment, GameContent, GameState, ScheduledItem } from '../contracts/types';
import { DEFAULT_FEATURES } from '../content/wave2-market';
import { getCompatibleComputePools } from './compute-pools';
import { modelExecutionHints } from './model-runtime';
import { requestMeter } from './product-models';
import { nativeStoreMemory } from './studio-native-serving';
import { manualModelOfflineReason } from './world-model-availability';

/** Only the first activation of a new player offer waits for capacity. Replacements
 * and rival launches keep their existing release rules. */
export function newBasicChatOpening(state: Readonly<GameState>, deployment: Deployment): boolean {
  const offer = state.slices.products.offers[deployment.productId];
  return deployment.companyId === state.playerCompanyId && deployment.status === 'ready'
    && offer?.kind === 'basic-chat' && offer.publicModelId === undefined;
}

export function scheduledBasicChatOpening(state: Readonly<GameState>, item: ScheduledItem): Deployment | undefined {
  if (item.kind !== 'model_release' || !item.id.startsWith('release:')) return;
  const deployment = state.slices.products.deployments[item.id.slice('release:'.length)];
  if (deployment && newBasicChatOpening(state, deployment)) return deployment;
}

/** Use the fleet after this week's queued changes have actually applied. */
export function basicChatOpeningBlocker(state: Readonly<GameState>, deployment: Deployment, content: GameContent): string | undefined {
  const { companyId, modelId } = deployment;
  const offline = manualModelOfflineReason(state, modelId);
  if (offline) return offline;
  const allocation = state.slices.compute.fleets[companyId].allocation.serving;
  if (allocation === 0) return 'Set serving compute above 0 CU in Capacity to open Basic Chat.';
  const model = state.slices.models.versions[modelId], offer = state.slices.products.offers[deployment.productId];
  const meter = requestMeter(model, offer.features ?? DEFAULT_FEATURES);
  const memory = model.residentMU + nativeStoreMemory(model) + meter.sessionMemory;
  const pools = getCompatibleComputePools(state, companyId, { ...modelExecutionHints(model), category: 'serving' }, content);
  if (!pools.some(pool => pool.capacityCU > 0 && pool.memoryMU >= memory)) return 'Basic Chat needs a compatible serving pool with room for the model and a customer session.';
}

import type { GameState, ModelVersion, ModuleContext, ProductOffer, WorkRequest } from '../contracts/types';
import type { StudioNativeStoreWeek } from '../contracts/wave1';
import { mulDiv } from '../core/math';
import { operationsSuspended } from '../core/cash-crisis';
import { activeRoutingInstallation } from './calibrated-routing';
import { productRuntimeActive } from './product-runtime-availability';
import { manualModelOffline } from './world-model-availability';

export const nativeStoreMemory = (model: ModelVersion | undefined): number => model?.modelDesign?.studio.retrievalNative?.storeMemoryMU ?? 0;

const storeId = (productId: string, modelId: string): string => `native-store:${productId}:${modelId}`;

function nativeProductStores(state: Readonly<GameState>, week: number): Omit<StudioNativeStoreWeek, 'grantedStaff'>[] {
  if (!Object.keys(state.slices.research.experiments).length) return [];
  const stores: Omit<StudioNativeStoreWeek, 'grantedStaff'>[] = [];
  const canaries = Object.values(state.slices.products.canaryReleases ?? {}).filter(canary =>
    (canary.status === 'scheduled' || canary.status === 'collecting') && canary.availableWeek <= week);
  for (const offer of Object.values(state.slices.products.offers)) {
    if (!productRuntimeActive(state, offer) || operationsSuspended(state, offer.companyId)) continue;
    const primary = state.slices.products.deployments[offer.deploymentId]?.modelId;
    const routing = activeRoutingInstallation(state, offer);
    const canary = canaries.find(row => row.productId === offer.id);
    for (const modelId of new Set([primary, routing?.secondaryModelId, canary?.candidateModelId, offer.tierPolicy?.compactModelId])) {
      if (!modelId || manualModelOffline(state, modelId)) continue;
      const model = state.slices.models.versions[modelId], terms = model?.modelDesign?.studio.retrievalNative;
      if (terms) stores.push({ productId: offer.id, modelId, companyId: offer.companyId, week, requiredStaff: terms.upkeepStaff });
    }
  }
  return stores;
}

export function nativeProductStoreRequests(state: Readonly<GameState>, week: number): WorkRequest[] {
  return nativeProductStores(state, week).map(store => ({ id: storeId(store.productId, store.modelId), companyId: store.companyId,
    taskId: store.productId, category: 'development', normalizedWorkCUw: 0, memoryMU: 0, priority: 5, poolId: 'auto',
    staffDemand: [{ role: 'data', staffWeeks: store.requiredStaff }] }));
}

export function captureNativeProductStores(state: Readonly<GameState>, ctx: ModuleContext): Record<string, StudioNativeStoreWeek> {
  return Object.fromEntries(nativeProductStores(state, ctx.week).map(store => {
    const id = storeId(store.productId, store.modelId);
    const grantedStaff = ctx.resources.staffGrants.find(grant => grant.requestId === id)?.grants.find(grant => grant.role === 'data')?.staffWeeks ?? 0;
    return [id, { ...store, grantedStaff }];
  }));
}

export function modelAtNativeFreshness(model: ModelVersion, freshnessBps: number): ModelVersion {
  const terms = model.modelDesign?.studio.retrievalNative;
  if (!terms || freshnessBps === 10000) return model;
  const blend = (trained: number, factorBps: number): number => {
    const baseline = mulDiv(trained, 10000, factorBps, 'nearest');
    const delta = trained - baseline;
    return Math.min(10000, baseline + Math.sign(delta) * mulDiv(Math.abs(delta), freshnessBps, 10000, 'nearest'));
  };
  return { ...model, capabilityBps: { ...model.capabilityBps, documents: blend(model.capabilityBps.documents, terms.documentCapacityBps) },
    ...(model.behavior ? { behavior: { ...model.behavior, confidentErrorBps: blend(model.behavior.confidentErrorBps, terms.confidentErrorBps) } } : {}) };
}

export function modelAtProductNativeFreshness(state: Readonly<GameState>, product: ProductOffer, model: ModelVersion): ModelVersion {
  if (!model.modelDesign?.studio.retrievalNative) return model;
  const upkeep = state.slices.products.studioNativeStores[storeId(product.id, model.id)];
  const freshness = upkeep ? mulDiv(upkeep.grantedStaff, 10000, upkeep.requiredStaff) : 0;
  return modelAtNativeFreshness(model, freshness);
}

export function assertStudioNativeStores(state: GameState): void {
  const stores = state.slices.products.studioNativeStores;
  if (!stores || typeof stores !== 'object' || Array.isArray(stores)) throw new Error('Native retrieval upkeep is missing.');
  if (!Object.keys(stores).length) return;
  const grantedByCompany = new Map<string, number>();
  for (const [key, store] of Object.entries(stores)) {
    const product = state.slices.products.offers[store?.productId], model = state.slices.models.versions[store?.modelId];
    const terms = model?.modelDesign?.studio.retrievalNative;
    if (!product || !model || !terms || product.companyId !== store.companyId || model.companyId !== store.companyId
      || Object.keys(store).sort().join() !== 'companyId,grantedStaff,modelId,productId,requiredStaff,week'
      || key !== storeId(product.id, model.id) || !Number.isSafeInteger(store.week) || store.week !== state.week
      || store.requiredStaff !== terms.upkeepStaff || !Number.isSafeInteger(store.grantedStaff)
      || store.grantedStaff < 0 || store.grantedStaff > store.requiredStaff) throw new Error('Native retrieval upkeep differs from the serving model and its paid work.');
    grantedByCompany.set(store.companyId, (grantedByCompany.get(store.companyId) ?? 0) + store.grantedStaff);
    const cost = state.slices.compute.costReports?.[store.companyId]?.find(row => row.week === store.week);
    if (cost) {
      const request = cost.resources.requests.find(row => row.id === key);
      const grant = cost.resources.staffGrants.find(row => row.requestId === key)?.grants.find(row => row.role === 'data')?.staffWeeks ?? 0;
      if (request?.staffDemand?.[0]?.staffWeeks !== store.requiredStaff || grant !== store.grantedStaff) throw new Error('Native retrieval upkeep differs from the staff grant.');
    }
  }
  for (const [companyId, granted] of grantedByCompany) {
    if (granted > (state.slices.company.lastStaff[companyId]?.granted.data ?? 0)) throw new Error('Native retrieval upkeep exceeded the lab’s available Data points.');
  }
}

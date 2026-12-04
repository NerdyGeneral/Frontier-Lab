import { GOVERNANCE_SLOTS } from '../content/governance/slots';
import type { GameState } from '../contracts/types';
import { containmentSnapshotKey, modelRestorationUntilWeek } from './world-model-availability';

export interface ContainmentExposure {
  key: string;
  companyId: string;
  modelId: string;
  operating: boolean;
  oversightBps: number;
  hostileAlignment?: number;
}

/** Distinct uses of the same trained snapshot are grouped by the caller before drift is applied. */
export function modelContainmentExposures(state: Readonly<GameState>, atWeek = state.week): ContainmentExposure[] {
  const { models, products, fleet, agents, world } = state.slices;
  if (world?.unlockedWeek == null) return [];
  const exposures: ContainmentExposure[] = [];
  const add = (modelId: string | undefined, operating = false, oversightBps = 0, hostileAlignment?: number) => {
    if (!modelId) return;
    const model = models.versions[modelId];
    if (!model || modelRestorationUntilWeek(state, modelId, atWeek) !== null) return;
    exposures.push({ key: containmentSnapshotKey(model), companyId: model.companyId, modelId, operating, oversightBps, hostileAlignment });
  };
  for (const offer of Object.values(products.offers)) {
    if (offer.status !== 'active' || offer.retiredWeek !== undefined) continue;
    const deployment = products.deployments[offer.deploymentId];
    if (deployment?.status !== 'active') continue;
    add(deployment.modelId);
    const route = products.efficiencyInstalls?.[offer.id + ':routing'];
    if (route?.status === 'active' && route.enabled && route.modelId === deployment.modelId) add(route.secondaryModelId);
  }
  for (const canary of Object.values(products.canaryReleases ?? {})) {
    if (canary.status === 'collecting' && products.offers[canary.productId]?.status === 'active') {
      add(canary.sourceModelId);
      add(canary.candidateModelId);
    }
  }
  for (const contract of Object.values(products.commercialContracts)) {
    if (contract.lastUsage?.week === atWeek) add(contract.modelId);
  }
  for (const contract of Object.values(products.assuranceContracts ?? {})) {
    const offer = products.offers[contract.productId];
    if (contract.status === 'active' && offer?.status === 'active') add(products.deployments[offer.deploymentId]?.modelId);
  }
  for (const job of Object.values(agents.jobs)) {
    if (job.status === 'running' || job.status === 'awaiting-approval') add(job.model.id, true);
  }
  for (const slot of Object.values(fleet.assignments)) {
    if (slot.status !== 'active') continue;
    const spec = GOVERNANCE_SLOTS.find(row => row.id === slot.slotId);
    const operating = !!spec?.operating || slot.slotId === 'research-assistant' || Object.keys(slot.automation).length > 0;
    const envoyChannel = slot.slotId === 'world.envoy' ? Object.values(world.factions.channels).find(row => row.companyId === slot.companyId) : undefined;
    add(slot.modelId, operating, slot.oversightBps, envoyChannel ? world.factions.rows[envoyChannel.factionId].alignment : undefined);
  }
  for (const tender of Object.values(world.governance.tenders)) {
    if (tender.status === 'delivering' && tender.award && !tender.award.paused) add(tender.award.modelId, true);
  }
  return exposures;
}

/** A paid deployment, an in-force contract, or a release already due keeps the snapshot online. */
export function hasPendingContainmentExposure(state: Readonly<GameState>, companyId: string, key: string): boolean {
  const { products, models } = state.slices;
  const matches = (id: string) => {
    const model = models.versions[id];
    return model?.companyId === companyId && containmentSnapshotKey(model) === key;
  };
  if (Object.values(products.offers).some(offer => {
    const deployment = products.deployments[offer.deploymentId];
    return offer.companyId === companyId && offer.status === 'deploying' && !!deployment && matches(deployment.modelId);
  })) return true;
  if (Object.values(products.commercialContracts).some(contract => contract.companyId === companyId
    && (contract.status === 'active' || contract.status === 'ready' || contract.status === 'building') && matches(contract.modelId))) return true;
  if (Object.values(products.canaryReleases ?? {}).some(canary => canary.companyId === companyId && canary.status === 'scheduled'
    && (matches(canary.sourceModelId) || matches(canary.candidateModelId)))) return true;
  return Object.values(products.efficiencyInstalls ?? {}).some(route => route.companyId === companyId && !!route.secondaryModelId
    && route.enabled && route.status !== 'active' && matches(route.secondaryModelId));
}

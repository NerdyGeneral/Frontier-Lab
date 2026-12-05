import { GOVERNANCE_SLOTS } from '../content/governance/slots';
import { isRetiredSlot } from '../contracts/fleet';
import type { GameState } from '../contracts/types';
import type { CommercialContract } from '../contracts/wave3-commerce';
import { currentAssuranceQualification } from './assured-api';
import { guardrailedOfflineSecondaryReason } from './runtime-guardrails';
import { containmentSnapshotKey, manualModelOffline, modelRestorationUntilWeek } from './world-model-availability';

export interface ContainmentExposureSource {
  kind: 'product' | 'routing' | 'canary' | 'commercial-contract' | 'assurance-contract' | 'agent' | 'slot' | 'tender';
  /** Exact saved row selected by the link. Product subfeatures also keep their parent offer ID. */
  id: string;
  productId?: string;
  /** The customer already operates its own copy of the weights. */
  customerOperated?: true;
}

interface ContainmentBinding {
  key: string;
  companyId: string;
  modelId: string;
  source: ContainmentExposureSource;
  /** This binding needs its companion serving model online as well. */
  pairedModelId?: string;
}

export interface ContainmentExposure extends ContainmentBinding {
  operating: boolean;
  oversightBps: number;
  hostileAlignment?: number;
}

function contractExposureSource(contract: CommercialContract): ContainmentExposureSource {
  return { kind: 'commercial-contract', id: contract.id,
    ...(contract.contractKind === 'customer-hosted' && contract.termStartedWeek !== null ? { customerOperated: true } : {}) };
}

function manualBindingOffline(state: Readonly<GameState>, modelId: string, source: ContainmentExposureSource, pairedModelId?: string): boolean {
  if (!manualModelOffline(state, modelId) && (pairedModelId === undefined || !manualModelOffline(state, pairedModelId))) return false;
  if (source.customerOperated) return false;
  // A delivered bundle awaiting acceptance is committed to the customer's next boundary.
  const commercial = source.kind === 'commercial-contract' ? state.slices.products.commercialContracts[source.id] : undefined;
  return commercial?.contractKind !== 'customer-hosted' || commercial.status !== 'ready';
}

/** Distinct uses of the same trained snapshot are grouped by the caller before drift is applied. */
export function modelContainmentExposures(state: Readonly<GameState>, atWeek = state.week): ContainmentExposure[] {
  return boundContainmentExposures(state, atWeek, false);
}

function boundContainmentExposures(state: Readonly<GameState>, atWeek: number, includeOffline: boolean): ContainmentExposure[] {
  const { models, products, fleet, agents, world } = state.slices;
  if (world?.unlockedWeek == null) return [];
  const exposures: ContainmentExposure[] = [];
  const blockedGuardrailSecondaries = new Map<string, string>();
  const add = (modelId: string | undefined, source: ContainmentExposureSource,
    { operating = false, oversightBps = 0, hostileAlignment, pairedModelId }: Partial<Pick<ContainmentExposure, 'operating' | 'oversightBps' | 'hostileAlignment' | 'pairedModelId'>> = {}) => {
    if (!modelId) return;
    const model = models.versions[modelId];
    if (!model || (!includeOffline && (manualBindingOffline(state, modelId, source, pairedModelId) || modelRestorationUntilWeek(state, modelId, atWeek) !== null))) return;
    exposures.push({ key: containmentSnapshotKey(model), companyId: model.companyId, modelId, source, operating, oversightBps, hostileAlignment,
      ...(pairedModelId ? { pairedModelId } : {}) });
  };
  for (const offer of Object.values(products.offers)) {
    if (offer.status !== 'active' || offer.retiredWeek !== undefined) continue;
    const deployment = products.deployments[offer.deploymentId];
    if (deployment?.status !== 'active') continue;
    const route = products.efficiencyInstalls?.[offer.id + ':routing'];
    const secondaryId = route?.secondaryModelId;
    const guardedSecondaryId = secondaryId && manualModelOffline(state, secondaryId) && guardrailedOfflineSecondaryReason(state, offer)
      ? secondaryId : undefined;
    if (guardedSecondaryId) blockedGuardrailSecondaries.set(offer.id, guardedSecondaryId);
    add(deployment.modelId, { kind: 'product', id: deployment.id, productId: offer.id }, { pairedModelId: guardedSecondaryId });
    if (route?.status === 'active' && route.enabled && route.modelId === deployment.modelId) {
      add(route.secondaryModelId, { kind: 'routing', id: route.id, productId: offer.id }, { pairedModelId: deployment.modelId });
    }
  }
  for (const canary of Object.values(products.canaryReleases ?? {})) {
    if (canary.status === 'collecting' && products.offers[canary.productId]?.status === 'active') {
      const source = { kind: 'canary', id: canary.id, productId: canary.productId } as const;
      add(canary.sourceModelId, source, { pairedModelId: canary.candidateModelId });
      add(canary.candidateModelId, source, { pairedModelId: canary.sourceModelId });
    }
  }
  for (const contract of Object.values(products.commercialContracts)) {
    if (contract.lastUsage?.week === atWeek) add(contract.modelId, contractExposureSource(contract));
  }
  for (const contract of Object.values(products.assuranceContracts ?? {})) {
    const offer = products.offers[contract.productId];
    if (contract.status === 'active' && offer?.status === 'active') {
      const acceptedSecondary = currentAssuranceQualification(contract).binding.secondary?.modelId;
      const pairedModelId = acceptedSecondary && manualModelOffline(state, acceptedSecondary)
        ? acceptedSecondary : blockedGuardrailSecondaries.get(offer.id) ?? acceptedSecondary;
      add(products.deployments[offer.deploymentId]?.modelId, { kind: 'assurance-contract', id: contract.id, productId: offer.id }, { pairedModelId });
    }
  }
  for (const job of Object.values(agents.jobs)) {
    if (job.status === 'running' || job.status === 'awaiting-approval') add(job.model.id, { kind: 'agent', id: job.id }, { operating: true });
  }
  for (const slot of Object.values(fleet.assignments)) {
    if (slot.status !== 'active' || isRetiredSlot(slot.slotId)) continue;
    const spec = GOVERNANCE_SLOTS.find(row => row.id === slot.slotId);
    const operating = !!spec?.operating || slot.slotId === 'research-assistant' || Object.keys(slot.automation).length > 0;
    const envoyChannel = slot.slotId === 'world.envoy' ? Object.values(world.factions.channels).find(row => row.companyId === slot.companyId) : undefined;
    add(slot.modelId, { kind: 'slot', id: slot.id }, { operating, oversightBps: slot.oversightBps,
      hostileAlignment: envoyChannel ? world.factions.rows[envoyChannel.factionId].alignment : undefined });
  }
  for (const tender of Object.values(world.governance.tenders)) {
    if (tender.status === 'delivering' && tender.award && !tender.award.paused) add(tender.award.modelId, { kind: 'tender', id: tender.id }, { operating: true });
  }
  return exposures;
}

/** These bindings can serve after a regular weekly transition. A manually offline version stays off. */
function pendingContainmentExposures(state: Readonly<GameState>, includeOffline = false): ContainmentBinding[] {
  const { products, models } = state.slices;
  const pending: ContainmentBinding[] = [];
  const add = (modelId: string, source: ContainmentExposureSource, pairedModelId?: string) => {
    const model = models.versions[modelId];
    if (model && (includeOffline || !manualBindingOffline(state, modelId, source, pairedModelId))) {
      pending.push({ key: containmentSnapshotKey(model), companyId: model.companyId, modelId, source, ...(pairedModelId ? { pairedModelId } : {}) });
    }
  };
  for (const offer of Object.values(products.offers)) {
    const deployment = products.deployments[offer.deploymentId];
    if (offer.status === 'deploying' && deployment) add(deployment.modelId, { kind: 'product', id: deployment.id, productId: offer.id });
  }
  for (const contract of Object.values(products.commercialContracts)) {
    if (contract.status === 'active' || contract.status === 'ready' || contract.status === 'building') {
      add(contract.modelId, contractExposureSource(contract));
    }
  }
  for (const canary of Object.values(products.canaryReleases ?? {})) {
    if (canary.status !== 'scheduled') continue;
    const source = { kind: 'canary', id: canary.id, productId: canary.productId } as const;
    add(canary.sourceModelId, source, canary.candidateModelId);
    add(canary.candidateModelId, source, canary.sourceModelId);
  }
  for (const route of Object.values(products.efficiencyInstalls ?? {})) {
    if (route.secondaryModelId && route.enabled && route.status !== 'active') {
      add(route.secondaryModelId, { kind: 'routing', id: route.id, productId: route.productId }, route.modelId);
    }
  }
  return pending;
}

export function modelContainmentPendingExposures(state: Readonly<GameState>, companyId: string): Set<string> {
  return new Set(pendingContainmentExposures(state).filter(exposure => exposure.companyId === companyId).map(exposure => exposure.key));
}

/** All exposure that currently blocks restoration, including uses of related versions. */
export function getIntegrityExposureView(state: Readonly<GameState>, modelId: string) {
  const model = state.slices.models.versions[modelId];
  if (!model) return { live: [], pending: [], suspended: [] };
  const key = containmentSnapshotKey(model);
  const matches = (row: ContainmentBinding) => row.companyId === model.companyId && row.key === key;
  const uses = boundContainmentExposures(state, state.week, true).filter(matches);
  const forthcoming = pendingContainmentExposures(state, true).filter(matches);
  const offline = (row: ContainmentBinding) => manualBindingOffline(state, row.modelId, row.source, row.pairedModelId);
  const suspended = new Map<string, ContainmentBinding>();
  for (const row of [...uses, ...forthcoming].filter(offline)) suspended.set(JSON.stringify([row.modelId, row.source.kind, row.source.id]), row);
  return {
    live: uses.filter(row => !offline(row) && modelRestorationUntilWeek(state, row.modelId) === null),
    pending: forthcoming.filter(row => !offline(row)),
    suspended: [...suspended.values()],
  };
}

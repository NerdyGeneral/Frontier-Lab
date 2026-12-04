import { COMPROMISE_SALES_PRODUCTS_KEPT, CORRUPTION_RULES } from '../content/governance/containment';
import type { GameState, ProductOffer } from '../contracts/types';
import type { CompromiseSalesBill, CompromiseSalesProduct, CompromiseSalesSnapshot, JurisdictionId } from '../contracts/world';
import { resolveProductRouting } from './calibrated-routing';
import { canaryForTraffic } from './canary-traffic';
import { productModelOfflineReason } from './product-runtime-availability';
import { governmentProductAccessBps } from './world-certificates';
import { containmentSnapshotKey, manualModelOffline, modelRestorationUntilWeek } from './world-model-availability';

export interface ModelCompromiseSalesAlert {
  modelId: string;
  modelName: string;
  corruptionBps: number;
  crossedWeek: number | null;
  restoringUntilWeek: number | null;
  products: CompromiseSalesProduct[];
  suspendedCertificates: { certificateId: string; jurisdictionId: JurisdictionId; modelId: string; reason: string | null }[];
}

function actualBills(state: Readonly<GameState>, offer: ProductOffer, crossingWeek?: number) {
  const { invoices, lastUsage } = state.slices.products;
  const usage = lastUsage[offer.id];
  const history = invoices.filter(invoice => invoice.productId === offer.id && invoice.companyId === offer.companyId
    && invoice.contractId === offer.contractId && invoice.accounts > 0).sort((left, right) => right.week - left.week);
  // World Resolve runs after serving execution. Products Settle posts this exact paid usage later in the week.
  const latest = crossingWeek !== undefined && usage?.week === crossingWeek && usage.paidAccounts > 0
    ? { week: crossingWeek, amountCents: usage.billedCents } : history[0];
  const previous = latest && history.find(invoice => invoice.week < latest.week);
  const latestBill: CompromiseSalesBill | null = latest ? { week: latest.week, amountCents: latest.amountCents } : null;
  const previousBill: CompromiseSalesBill | null = previous ? { week: previous.week, amountCents: previous.amountCents } : null;
  return { latestBill, previousBill };
}

function exposedProducts(state: Readonly<GameState>, companyId: string, modelKey: string, crossingWeek?: number): CompromiseSalesProduct[] {
  const { products, models } = state.slices;
  const rows: CompromiseSalesProduct[] = [];
  for (const offer of Object.values(products.offers)) {
    if (offer.companyId !== companyId || offer.status !== 'active' || offer.retiredWeek !== undefined) continue;
    const deployment = products.deployments[offer.deploymentId];
    if (deployment?.status !== 'active') continue;
    const primaryModelId = deployment.modelId;
    const servicePaused = productModelOfflineReason(state, offer) !== undefined;
    const bindings: CompromiseSalesProduct['bindings'] = [];
    const add = (modelId: string, sourceId: string, role: CompromiseSalesProduct['bindings'][number]['role'], serving: boolean) => {
      const model = models.versions[modelId];
      if (model?.companyId === companyId) bindings.push({ modelId, sourceId, role, affected: containmentSnapshotKey(model) === modelKey, serving });
    };
    const canary = canaryForTraffic(state, offer.id, crossingWeek ?? state.week);
    const canaryServing = canary && !servicePaused && !manualModelOffline(state, canary.sourceModelId) && !manualModelOffline(state, canary.candidateModelId);
    if (canary && canaryServing) {
      add(canary.sourceModelId, canary.id, 'canary-incumbent', true);
      add(canary.candidateModelId, canary.id, 'canary-candidate', true);
    } else {
      const route = resolveProductRouting(state, offer, true);
      const secondaryOnline = route.secondaryModelId !== null && !manualModelOffline(state, route.secondaryModelId);
      add(primaryModelId, deployment.id, 'primary', !servicePaused && (!secondaryOnline || route.secondaryShareBps < 10_000));
      const routeId = products.efficiencyInstalls?.[offer.id + ':routing']?.id;
      if (routeId && route.secondaryModelId && route.secondaryShareBps > 0) {
        add(route.secondaryModelId, routeId, 'routed-secondary', !servicePaused && secondaryOnline);
      }
      if (canary) add(canary.candidateModelId, canary.id, 'canary-candidate', false);
    }
    if (!bindings.some(binding => binding.affected)) continue;
    rows.push({ productId: offer.id, contractId: offer.contractId, productName: offer.name, bindings, ...actualBills(state, offer, crossingWeek),
      marketAccessBps: governmentProductAccessBps(state, offer), servicePaused });
  }
  return rows.sort((left, right) => left.productName.localeCompare(right.productName) || left.productId.localeCompare(right.productId));
}

export function getModelCompromiseSalesAlerts(state: Readonly<GameState>, companyId = state.playerCompanyId): ModelCompromiseSalesAlert[] {
  const world = state.slices.world;
  if (world.unlockedWeek === null) return [];
  const models = state.slices.models.versions;
  const alerts: ModelCompromiseSalesAlert[] = [];
  for (const [modelId, corruptionBps] of Object.entries(world.containment.corruptionBps)) {
    const model = models[modelId];
    if (corruptionBps < CORRUPTION_RULES.rogueBps || model?.companyId !== companyId) continue;
    const products = exposedProducts(state, companyId, modelId);
    const suspendedCertificates = Object.values(world.governance.certificates)
      .filter(row => row.companyId === companyId && row.status === 'suspended' && models[row.modelId]
        && containmentSnapshotKey(models[row.modelId]) === modelId && world.governance.jurisdictions[row.jurisdictionId].level > 0)
      .map(row => ({ certificateId: row.id, jurisdictionId: row.jurisdictionId, modelId: row.modelId, reason: row.reason }));
    const crossing = world.containment.recentRogue.findLast(row => row.companyId === companyId && containmentSnapshotKey(models[row.modelId]) === modelId)
      ?? world.containment.integrityCases.findLast(row => row.companyId === companyId && containmentSnapshotKey(models[row.modelId]) === modelId);
    alerts.push({ modelId, modelName: model.name, corruptionBps, crossedWeek: crossing?.week ?? null,
      restoringUntilWeek: modelRestorationUntilWeek(state, modelId), products, suspendedCertificates });
  }
  return alerts.sort((left, right) => (right.crossedWeek ?? -1) - (left.crossedWeek ?? -1) || left.modelId.localeCompare(right.modelId));
}

export function captureCompromiseSalesImpact(state: Readonly<GameState>, companyId: string, modelKey: string, week: number): CompromiseSalesSnapshot | undefined {
  const products = exposedProducts(state, companyId, modelKey, week);
  if (products.length === 0) return undefined;
  return { productCount: products.length, products: products.slice(0, COMPROMISE_SALES_PRODUCTS_KEPT) };
}

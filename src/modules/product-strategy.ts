import type { CommandQuote, DomainResult, GameCommand, GameState, ProductOffer, Rejection, SegmentDefinition } from '../contracts/types';
import type { ProductAudience, RoutingPolicy } from '../contracts/strategic-variety';
import { PRODUCT_AUDIENCES, ROUTING_POLICIES } from '../content/strategic-variety';
import { mulDiv } from '../core/math';
import { installedRoutingMode, previewCalibratedRouting } from './calibrated-routing';
import { canonicalEqual } from '../core/canonical';

export const PRODUCT_STRATEGY_COMMANDS = ['set_product_strategy'] as const;
export function productAudience(product: ProductOffer): ProductAudience { return product.strategy?.audience ?? 'broad'; }
export function productRoutingPolicy(product: ProductOffer): RoutingPolicy { return product.strategy?.routingPolicy ?? 'balanced'; }
export function routingSecondaryShareBps(product: ProductOffer): number { return ROUTING_POLICIES[productRoutingPolicy(product)].secondaryShareBps; }

/** An omitted mode preserves an audience-only edit. A changed preset is an
 * intentional exit; selecting the same stored preset uses explicit mode. */
export function requestedRoutingMode(state: Readonly<GameState>, product: ProductOffer, payload: Extract<GameCommand['payload'], { kind: 'set_product_strategy' }>) {
  const current = installedRoutingMode(state.slices.products.efficiencyInstalls?.[product.id + ':routing']);
  return payload.routingMode ?? (payload.routingPolicy !== productRoutingPolicy(product) ? 'preset' : current);
}

/** Positioning changes acquisition among the same finite shoppers. A promise
 * must fit the actual bill, model and recently fulfilled service. */
export function audienceAcquisitionBps(product: ProductOffer, segment: SegmentDefinition, facts: {
  expectedBillCents: number; taskScoreBps: number; reliabilityBps: number; fulfillmentBps: number;
}): number {
  const audience = productAudience(product);
  if (audience === 'broad') return 10000;
  if (audience === 'value') {
    const fit = { casual: 13000, regular: 11500, heavy: 9500, professional: 6500, developers: 12500, business: 8000 }[segment.id];
    return facts.expectedBillCents <= segment.referencePriceCents ? fit : mulDiv(fit, 6000, 10000);
  }
  const fit = { casual: 6500, regular: 9000, heavy: 11500, professional: 14000, developers: 11500, business: 13000 }[segment.id];
  return facts.taskScoreBps >= 7500 && facts.reliabilityBps >= 9000 && facts.fulfillmentBps >= 9500 ? fit : mulDiv(fit, 6000, 10000);
}

export function validateProductStrategy(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const p = command.payload;
  if (p.kind !== 'set_product_strategy') return { code: 'INVALID_COMMAND', message: 'Choose a product strategy.' };
  const product = state.slices.products.offers[p.productId];
  if (!product || product.companyId !== command.companyId || product.status === 'deploying') return { code: 'NOT_READY', message: 'Finish deploying one of your products before choosing its audience and serving policy.' };
  if (!Object.hasOwn(PRODUCT_AUDIENCES, p.audience) || !Object.hasOwn(ROUTING_POLICIES, p.routingPolicy)) return { code: 'INVALID_COMMAND', message: 'Choose a listed audience and routing policy.' };
  if (p.routingMode !== undefined && p.routingMode !== 'calibrated' && p.routingMode !== 'preset') return { code: 'INVALID_COMMAND', message: 'Choose preset or evidence-calibrated routing.' };
  const route = state.slices.products.efficiencyInstalls?.[product.id + ':routing'];
  const mode = requestedRoutingMode(state, product, p), currentMode = installedRoutingMode(route);
  if (product.strategy?.audience === p.audience && product.strategy.routingPolicy === p.routingPolicy
    && mode === currentMode
    || state.queuedCommands.some(other => other.id !== command.id && other.companyId === command.companyId && other.payload.kind === p.kind && other.payload.productId === p.productId)) return { code: 'ALREADY_ACTIVE', message: 'This strategy is already selected or a change is queued for the product.' };
  if (mode === 'calibrated' && currentMode !== mode) {
    if (!route?.calibration || route.status !== 'active' || !route.enabled) return { code: 'NOT_READY', message: 'Finish and enable an evidence-calibrated installation before selecting its measured policy.' };
    const preview = previewCalibratedRouting(state, product.id, route.secondaryModelId!, route.calibration);
    if (!preview.valid || !canonicalEqual(preview.calibration, route.calibration)) return { code: 'NOT_READY', message: preview.reason ?? 'The installed calibration is stale. Install new calibration for this exact product and model pair.' };
  }
  if (p.routingPolicy !== 'balanced' && mode === 'preset') {
    if (!route || route.status !== 'active' || !route.enabled || route.modelId !== state.slices.products.deployments[product.deploymentId]?.modelId) return { code: 'NOT_READY', message: 'Install and enable routing between two evaluated models before selecting Economy or Quality.' };
  }
}
export function quoteProductStrategy(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const p = command.payload;
  if (p.kind !== 'set_product_strategy') throw new Error('Expected a product strategy choice.');
  const product = state.slices.products.offers[p.productId];
  const route = state.slices.products.efficiencyInstalls?.[p.productId + ':routing'];
  const mode = product ? requestedRoutingMode(state, product, p) : 'preset';
  const routeChange = product && (mode !== installedRoutingMode(route) || mode === 'preset' && productRoutingPolicy(product) !== p.routingPolicy);
  const hasRoute = !!state.slices.products.efficiencyInstalls?.[p.productId + ':routing'];
  const servingSummary = !routeChange ? 'Keep the current serving policy; changing the audience does not enable or activate routing.'
    : mode === 'calibrated' ? 'Use the installed exact workload reports and quality floor for each slice.'
      : hasRoute ? `${ROUTING_POLICIES[p.routingPolicy]?.description ?? ''}${route?.calibration ? ' This selects the preset instead of the installed calibration; the measured policy remains available to restore while its inputs match.' : ''}`
        : 'The current model serves every request until routing is installed.';
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: `${PRODUCT_AUDIENCES[p.audience]?.name ?? p.audience}. ${PRODUCT_AUDIENCES[p.audience]?.description ?? ''} ${servingSummary} Applies next week. ${routeChange ? 'Changed routing uses different compute and quality; existing runtime audits may need requalification. ' : ''}Current subscription prices stay as quoted.` };
}
export function applyProductStrategy(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const p = command.payload;
  if (p.kind !== 'set_product_strategy') return {};
  const products = structuredClone(state.slices.products), product = products.offers[p.productId];
  const mode = requestedRoutingMode(state, product, p), route = products.efficiencyInstalls?.[product.id + ':routing'];
  if (route?.calibration) route.routingMode = mode;
  // The route keeps the share it was installed or last switched with; only a new choice reads the table.
  if (route?.kind === 'routing' && p.routingPolicy !== productRoutingPolicy(product)) route.presetShareBps = ROUTING_POLICIES[p.routingPolicy].secondaryShareBps;
  product.strategy = { audience: p.audience, routingPolicy: p.routingPolicy, updatedWeek: state.week, commandId: command.id };
  const cache = products.efficiencyInstalls?.[product.id + ':prefix-cache'];
  if (cache) { delete cache.cacheKey; delete cache.warmedWeek; delete cache.lastServedWeek; }
  return { updates: { products }, messages: [{ companyId: command.companyId, category: 'project', message: `${product.name}: ${PRODUCT_AUDIENCES[p.audience].name} audience and ${mode === 'calibrated' ? 'evidence-calibrated' : ROUTING_POLICIES[p.routingPolicy].name.toLowerCase()} routing selected. Existing customer contracts keep their recorded terms.` }] };
}

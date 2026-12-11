import type { PilotFollowOn } from '../contracts/customer-briefs';
import type { CommandQuote, DomainResult, GameCommand, GameState, ModuleContext, ProductOffer, Rejection, WorkRequest } from '../contracts/types';
import { mulDiv } from '../core/math';
import { getBriefModelProgress } from './customer-briefs';
import { DEFAULT_FEATURES } from '../content/wave2-market';
import { requestMeter } from './product-models';
import { productRuntimeActive } from './product-runtime-availability';
import { modelExecutionHints } from './model-runtime';
import { nativeStoreMemory } from './studio-native-serving';
import { servingModelBinding } from './serving-model-binding';

export const PILOT_FOLLOW_ON_TERMS = { requests: 250, weeklyFeeCents: 35_000, minimumServiceBps: 9500, weeks: 8 } as const;
const DELIVERY = 'pilot-follow-on:alder-and-finch';
export const pilotFollowOnPaymentId = (week: number) => DELIVERY + ':' + week;

function servedModel(game: Readonly<GameState>, product: ProductOffer) {
  return game.slices.products.deployments[product.deploymentId]?.modelId;
}

export function pilotFollowOnOffers(game: Readonly<GameState>) {
  const brief = game.slices.campaign.customerBriefs?.['consultancy-pilot'];
  if (brief?.status !== 'completed') return [];
  const { tested } = getBriefModelProgress(game, brief);
  return Object.values(game.slices.products.offers).filter(offer => offer.companyId === game.playerCompanyId
    && offer.kind === 'basic-chat' && productRuntimeActive(game, offer) && (brief.pilotModelId ? brief.pilotModelId === servedModel(game, offer) : tested.has(servedModel(game, offer))));
}

export function validatePilotFollowOn(game: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  if (command.payload.kind !== 'accept_pilot_follow_on') return;
  const { productId } = command.payload;
  if (game.slices.campaign.pilotFollowOn || game.queuedCommands.some(item => item.id !== command.id && item.payload.kind === 'accept_pilot_follow_on'))
    return { code: 'ALREADY_ACTIVE', message: 'Alder & Finch’s follow-on has already been accepted or queued.' };
  if (command.companyId !== game.playerCompanyId || !pilotFollowOnOffers(game).some(offer => offer.id === productId))
    return { code: 'NOT_READY', message: 'Deliver the pilot and choose a live Basic Chat offer with a pilot-qualified model.' };
}

export const quotePilotFollowOn = (): CommandQuote => ({
  upfrontCostCents: 0, weeklyCostDeltaCents: 0,
  summary: 'Alder & Finch pays $350 for each of eight weeks in which at least 95% of 250 requests are delivered. The client uses the selected offer and its current model. Leave compute and memory after public service each week.',
});

export function applyPilotFollowOn(game: Readonly<GameState>, command: GameCommand): DomainResult {
  if (command.payload.kind !== 'accept_pilot_follow_on') return {};
  const product = game.slices.products.offers[command.payload.productId];
  const pilotFollowOn: PilotFollowOn = { productId: product.id, modelId: servedModel(game, product), commandId: command.id, signedWeek: game.week,
    endsWeek: game.week + PILOT_FOLLOW_ON_TERMS.weeks - 1, terms: { ...PILOT_FOLLOW_ON_TERMS }, deliveries: [] };
  return { updates: { campaign: { ...game.slices.campaign, pilotFollowOn } },
    messages: [{ category: 'delivery', message: 'Alder & Finch signed its eight-week follow-on.' }] };
}

export function pilotFollowOnRequests(game: Readonly<GameState>, week: number): WorkRequest[] {
  const order = game.slices.campaign.pilotFollowOn;
  if (!order || week < order.signedWeek || week > order.endsWeek) return [];
  const offer = game.slices.products.offers[order.productId];
  if (!offer || !productRuntimeActive(game, offer) || servedModel(game, offer) !== order.modelId) return [];
  const model = game.slices.models.versions[order.modelId];
  const meter = requestMeter(model, offer.features ?? DEFAULT_FEATURES);
  return [{ id: DELIVERY, companyId: game.playerCompanyId, taskId: DELIVERY, category: 'serving', poolId: 'auto',
    normalizedWorkCUw: order.terms.requests * meter.work, memoryMU: model.residentMU + nativeStoreMemory(model) + meter.sessionMemory,
    ...modelExecutionHints(model), priority: offer.tierPolicy?.protectPro ? 0 : 90, servingModels: servingModelBinding('brief', DELIVERY, 'Alder & Finch follow-on', model.id) }];
}

export function settlePilotFollowOn(game: Readonly<GameState>, ctx: ModuleContext, delivery: DomainResult): DomainResult {
  const order = game.slices.campaign.pilotFollowOn;
  if (!order || ctx.week < order.signedWeek || ctx.week > order.endsWeek) return delivery;
  const request = ctx.resources.requests.find(item => item.id === DELIVERY);
  const grant = ctx.resources.computeGrants.find(item => item.requestId === DELIVERY);
  const served = request ? Math.min(order.terms.requests, mulDiv(grant?.hardwareEffectiveCUw ?? 0, order.terms.requests, request.normalizedWorkCUw)) : 0;
  const paidCents = served * 10000 >= order.terms.requests * order.terms.minimumServiceBps ? order.terms.weeklyFeeCents : 0;
  const campaign = delivery.updates?.campaign ?? game.slices.campaign;
  return { ...delivery, updates: { ...delivery.updates, campaign: { ...campaign,
    pilotFollowOn: { ...order, deliveries: [...order.deliveries, { week: ctx.week, served, paidCents }] } } },
    facts: [...(delivery.facts ?? []), ...(paidCents ? [{ id: pilotFollowOnPaymentId(ctx.week), companyId: game.playerCompanyId, week: ctx.week, sourceId: DELIVERY,
      category: 'revenue' as const, kind: 'receipt' as const, amountCents: paidCents, label: 'Alder & Finch · weekly service' }] : [])] };
}

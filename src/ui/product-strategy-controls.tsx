'use client';

import { useState } from 'react';
import type { ProductAudience } from '../contracts/strategic-variety';
import { PRODUCT_AUDIENCES, ROUTING_POLICIES } from '../content/strategic-variety';
import { CONTENT } from '../content/catalog';
import { formatUnits } from '../core/math';
import { efficiencyInstall } from '../modules/product-efficiency';
import { installedRoutingMode, resolveProductRouting } from '../modules/calibrated-routing';
import { audienceAcquisitionBps, productAudience, productRoutingPolicy } from '../modules/product-strategy';
import { productDemand, segmentForProduct, taskScore } from '../modules/products';
import { effectiveTerms } from '../modules/tier-rules';
import { expectedProductBill } from '../modules/markets';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';

const score = (value: number) => (value / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
const appeal = (bps: number) => bps === 10000 ? 'Neutral' : `${bps > 10000 ? '+' : ''}${score(bps - 10000)}%`;

/** One saved choice, with the real serving and acquisition calculations beside it. */
export function ProductStrategyControls({ game, canAct, onQueue, productId, onOpenServingEfficiency }: PanelProps & { productId: string; onOpenServingEfficiency?: () => void }) {
  const product = game.slices.products.offers[productId];
  const [audience, setAudience] = useState<ProductAudience>(productAudience(product));
  const installation = efficiencyInstall(game, productId, 'routing');
  const routingPolicy = productRoutingPolicy(product), routingMode = installedRoutingMode(installation);
  const routingResolution = resolveProductRouting(game, product);
  const plannedProduct = { ...product, strategy: { audience, routingPolicy, updatedWeek: game.week, commandId: product.strategy?.commandId ?? 'strategy-preview' } };
  const plannedState = { ...game, slices: { ...game.slices, products: { ...game.slices.products, offers: { ...game.slices.products.offers, [productId]: plannedProduct } } } };
  const current = productDemand(game, product, CONTENT, game.week);
  const forecast = productDemand(plannedState, plannedProduct, CONTENT, game.week);
  const segments = segmentForProduct(product.kind);
  const relevant = segments.find(segment => segment.id === 'professional') ?? segments[0];
  const currentScore = taskScore(current.model, relevant, current.features, current.documentBonusBps);
  const plannedScore = taskScore(forecast.model, relevant, forecast.features, forecast.documentBonusBps);
  const fulfillmentBps = game.slices.products.lastUsage[productId]?.fulfillmentBps ?? 10000;
  const changed = productAudience(product) !== audience || !product.strategy;
  const tierModel = product.tierPolicy?.compactModelId && game.slices.models.versions[product.tierPolicy.compactModelId];
  const routingLabel = tierModel ? (product.tierPolicy?.starterOnCompact ? 'Starter on ' : 'Fallback to ') + tierModel.name
    : installation?.status === 'building' ? 'Installing routing · primary only' : installation?.status === 'ready' ? 'Routing ready next week · primary only'
    : installation && !installation.enabled ? 'Routing disabled · primary only' : routingResolution.status === 'calibrated' ? 'Evidence calibrated'
      : routingResolution.status === 'fallback' ? 'Evidence calibrated · primary fallback' : routingResolution.status === 'preset' ? ROUTING_POLICIES[routingPolicy].name + ' preset' : 'Primary model only';
  const pending = game.queuedCommands.some(command => command.companyId === game.playerCompanyId && command.payload.kind === 'set_product_strategy' && command.payload.productId === productId);
  return <section className="product-strategy-panel" aria-labelledby={productId + '-strategy-heading'}>
    <h3 id={productId + '-strategy-heading'}>Product strategy</h3>
    <p className="small-note">Choose who this offer is for. {tierModel ? 'Manage plan routing and fallback in Plans.' : 'Its serving policy is managed separately under Serving efficiency.'}</p>
    <div className="product-strategy-layout"><div className="product-strategy-positioning">
    <label className="line-control wide-select" htmlFor={productId + '-audience'}>Audience<select id={productId + '-audience'} value={audience} disabled={!canAct || pending} onChange={event => setAudience(event.target.value as ProductAudience)}>
      {(Object.keys(PRODUCT_AUDIENCES) as ProductAudience[]).map(id => <option key={id} value={id}>{PRODUCT_AUDIENCES[id].name}</option>)}
    </select></label>
    <p className="small-note">{PRODUCT_AUDIENCES[audience].description}</p>
    <table className="compact-table"><caption>Audience appeal with this model, price and recent service</caption><thead><tr><th scope="col">Customer group</th><th scope="col">Positioning effect</th></tr></thead><tbody>{segments.map(segment => {
      const multiplier = audienceAcquisitionBps(plannedProduct, segment, {
        expectedBillCents: expectedProductBill(plannedProduct, segment.id === 'casual' && product.starter ? effectiveTerms(product.starter).weeklyPriceCents : forecast.contract.weeklyPriceCents, forecast.meter),
        taskScoreBps: taskScore(forecast.model, segment, forecast.features, forecast.documentBonusBps),
        reliabilityBps: forecast.model.reliabilityBps, fulfillmentBps,
      });
      return <tr key={segment.id}><th scope="row">{segment.name}</th><td>{appeal(multiplier)}</td></tr>;
    })}</tbody></table>
    <p className="small-note">Appeal adjusts trial competition and conversion. Eligibility, available customers and capacity still limit sales. Current subscription prices and signed customer agreements keep their recorded terms.</p>
    </div><div className="product-strategy-operation">
    <div className="strategy-serving-summary" id={productId + '-serving-policy'}><p className="small-heading">Current serving policy</p><strong>{routingLabel}</strong>
      <p className="small-note">{tierModel ? (product.tierPolicy?.fallback ? 'Paid traffic can switch to the smaller model before Starter limits are reduced.' : 'Pro and trials stay on the primary model. Check Overview for the models used last week.') : routingResolution.fallbackReason ?? (routingResolution.status === 'calibrated' ? 'The installed report pair and quality floor determine secondary coverage. Both models remain in memory.'
        : routingResolution.status === 'preset' ? ROUTING_POLICIES[routingPolicy].description + ' Both models remain in memory.'
          : installation ? 'The primary model handles requests until routing is active and enabled for this model pair.' : 'Research R8 and install request routing to unlock Economy, Balanced and Quality. Evidence calibration additionally requires R1B and R8B.')}</p>
      {onOpenServingEfficiency && <button type="button" className="workload-text-action" onClick={onOpenServingEfficiency}>Manage serving efficiency</button>}
    </div>
    <Metrics>
      <Metric label={tierModel ? 'Paid work / 1,000 exchanges' : 'Serving work / 1,000 exchanges'}>{formatUnits((tierModel ? current.paidMeter : current.meter).work * 1000)}{!tierModel && forecast.meter.work !== current.meter.work ? ' → ' + formatUnits(forecast.meter.work * 1000) : ''} CUw</Metric>
      <Metric label="Relevant task quality">{score(currentScore)}{currentScore !== plannedScore ? ' → ' + score(plannedScore) : ''} / 100</Metric>
      <Metric label={tierModel ? 'Primary model reliability' : 'Delivered model reliability'}>{score(current.model.reliabilityBps)}{current.model.reliabilityBps !== forecast.model.reliabilityBps ? ' → ' + score(forecast.model.reliabilityBps) : ''}%</Metric>
    </Metrics>
    </div></div>
    <footer className="product-strategy-action"><ActionControl game={game} payload={{ kind: 'set_product_strategy', productId, audience, routingPolicy, routingMode }} label="Apply product strategy" canAct={canAct} onQueue={onQueue} extraDisabled={!changed} /></footer>
  </section>;
}

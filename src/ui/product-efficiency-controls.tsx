'use client';

import { useEffect, useState } from 'react';
import type { ProductEfficiencyInstall, SystemRollout } from '../contracts/wave4-research';
import { CONTENT } from '../content/catalog';
import { PREFIX_CACHE } from '../content/wave4-research';
import { formatUnits } from '../core/index';
import { getAppliedResearchView } from '../modules/applied-research';
import { getProductEfficiencyView } from '../modules/product-efficiency';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';
import { ProductRoutingControls } from './calibrated-routing-controls';
import { ProductControlSection } from './product-control-section';
import { useStudioResearchApplicationSelection } from './studio-interaction-context';

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';

/** Installation progress shared by system rollouts and product efficiency installs. */
export function RolloutStatus({ rollout }: { rollout: SystemRollout | ProductEfficiencyInstall }) {
  return <div className="rollout-status">
    <Metrics><Metric label="Design installation work">{formatWorkPoints(rollout.completedStaff)} / {formatWorkPoints(rollout.requiredStaff)} points</Metric><Metric label="Development compute">{formatUnits(rollout.completedWork)} / {formatUnits(rollout.requiredWork)} CUw</Metric>{rollout.readyWeek !== null && <Metric label="Available from">Week {rollout.readyWeek}</Metric>}</Metrics>
    {rollout.lastBottleneck && <p className="bottleneck">{rollout.lastBottleneck}</p>}
  </div>;
}

export function ProductEfficiencyControls(props: PanelProps & { productId: string }) {
  const { game, productId, canAct, onQueue } = props;
  const applied = getAppliedResearchView(game, game.playerCompanyId, CONTENT);
  const efficiency = getProductEfficiencyView(game, productId);
  const product = game.slices.products.offers[productId];
  const model = product ? game.slices.models.versions[game.slices.products.deployments[product.deploymentId]?.modelId] : undefined;
  const [method, setMethod] = useState<'routing' | 'cache'>(applied.available.routing || efficiency.routing ? 'routing' : 'cache');
  const application = useStudioResearchApplicationSelection();
  const [consumedApplication, setConsumedApplication] = useState<number | null>(null);
  const incoming = application?.researchId === 'R8B' && application.productKind === product?.kind && (!application.productId || application.productId === productId) && application.intentId !== consumedApplication;
  useEffect(() => { if (incoming) { setMethod('routing'); setConsumedApplication(application.intentId); } }, [incoming, application]);
  const activeMethod = incoming ? 'routing' : method;
  if (!model || (!applied.available.routing && !applied.available.prefixCache && !efficiency.routing && !efficiency.prefixCache)) return null;
  const cacheCurrent = efficiency.prefixCache?.modelId === model.id;
  return <ProductControlSection className="inline-details" title={<>Serving efficiency</>}>
    <div className="serving-efficiency-workspace">
    <p className="small-note">{efficiency.summary}</p>
    <div className="efficiency-method-choices" role="group" aria-label="Serving efficiency method">
      {(applied.available.routing || efficiency.routing) && <button type="button" aria-pressed={activeMethod === 'routing'} onClick={() => setMethod('routing')}>Request routing</button>}
      {(applied.available.prefixCache || efficiency.prefixCache) && <button type="button" aria-pressed={activeMethod === 'cache'} onClick={() => setMethod('cache')}>Prefix cache</button>}
    </div>
    {(applied.available.routing || efficiency.routing) && <div hidden={activeMethod !== 'routing'}><ProductRoutingControls key={productId} {...props} /></div>}
    {(applied.available.prefixCache || efficiency.prefixCache) && <div className="system-application" hidden={activeMethod !== 'cache'}><p className="small-heading">Prefix cache<span className="status-inline">{efficiency.cacheActive ? efficiency.cacheWarm ? 'Warm' : 'Cold' : cacheCurrent && efficiency.prefixCache?.status === 'active' ? 'Disabled' : ''}</span></p>
      {cacheCurrent && efficiency.prefixCache ? efficiency.prefixCache.status !== 'active' ? <RolloutStatus rollout={efficiency.prefixCache} /> : <ActionControl game={game} payload={{ kind: 'set_product_efficiency_enabled', productId, method: 'prefix-cache', enabled: !efficiency.prefixCache.enabled }} label={efficiency.prefixCache.enabled ? 'Disable prefix cache' : 'Enable prefix cache'} canAct={canAct} onQueue={onQueue} compact /> : <ActionControl game={game} payload={{ kind: 'install_product_efficiency', productId, method: 'prefix-cache' }} label={efficiency.prefixCache ? 'Reinstall cache for this model' : 'Install prefix cache'} canAct={canAct} onQueue={onQueue} />}
      <p className="small-note">Served traffic warms this product’s cache; reserved memory scales with its customers. Up to {percent(PREFIX_CACHE.reusedInputShareBps)} of input is eligible; a hit uses {percent(PREFIX_CACHE.hitWorkBps)} of ordinary input work. Output, reasoning, and token billing keep their normal rules. Entries expire after {PREFIX_CACHE.lifetimeWeeks} weeks without reuse.</p>
    </div>}
    </div>
  </ProductControlSection>;
}

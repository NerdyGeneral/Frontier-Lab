'use client';

import { archivedModelReason, modelAvailableForNewWork } from '../modules/model-library';
import { useEffect, useId, useState } from 'react';
import type { CommandPayload, ModelVersion } from '../contracts/types';
import type { RoutingPolicy } from '../contracts/strategic-variety';
import type { ProductRoutingMode } from '../contracts/calibrated-routing';
import { EFFICIENCY_RULES, ROUTING } from '../content/wave4-research';
import { CONTENT } from '../content/catalog';
import { ROUTING_POLICIES } from '../content/strategic-variety';
import { WORKLOAD_SLICES } from '../content/workload-evaluation';
import { canonicalEqual } from '../core/canonical';
import { formatUnits } from '../core/math';
import { installedRoutingMode, previewCalibratedRouting, resolveProductRouting } from '../modules/calibrated-routing';
import { efficiencyInstall } from '../modules/product-efficiency';
import { productAudience, productRoutingPolicy } from '../modules/product-strategy';
import { hasCapabilityEvaluation } from '../modules/model-runtime';
import { hasResearch } from '../modules/research';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics } from './components';
import { getUiCommandPreview } from './command-preview';
import type { PanelProps } from './panels';
import { useStudioResearchApplicationSelection, useStudioTaskActions } from './studio-interaction-context';
import { WorkloadReportSelect, workloadPercent, workloadReportsForModel } from './workload-evaluation-panel';

export function RoutingModeChoices({ value, onChange }: { value: ProductRoutingMode; onChange: (value: ProductRoutingMode) => void }) {
  const choices = [{ id: 'preset', label: 'Presets' }, { id: 'calibrated', label: 'Evidence calibrated' }] as const;
  return <div className="routing-mode-choices" role="group" aria-label="Routing configuration">{choices.map((choice, index) => <button type="button" key={choice.id} aria-pressed={value === choice.id}
    onClick={() => onChange(choice.id)} onKeyDown={event => {
      const next = event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? 1 - index : event.key === 'Home' ? 0 : event.key === 'End' ? 1 : -1;
      if (next < 0) return;
      event.preventDefault(); onChange(choices[next].id); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
    }}>{choice.label}</button>)}</div>;
}

export function CalibratedRoutingEditor({ game, canAct, onQueue, productId, primary, secondary }: PanelProps & {
  productId: string; primary: ModelVersion; secondary?: ModelVersion;
}) {
  const id = useId(), actions = useStudioTaskActions();
  const product = game.slices.products.offers[productId], installation = efficiencyInstall(game, productId, 'routing');
  const saved = installation?.calibration;
  const [primaryReportId, setPrimaryReportId] = useState<string | undefined>(saved?.primaryReportId);
  const [secondaryReports, setSecondaryReports] = useState<Record<string, string>>(() => saved ? { [saved.secondaryModelId]: saved.secondaryReportId } : {});
  const [floorBps, setFloorBps] = useState(saved?.qualityFloorBps ?? 8000);
  const primaryId = primaryReportId ?? workloadReportsForModel(game, primary.id)[0]?.id ?? '';
  const secondaryId = secondary ? secondaryReports[secondary.id] ?? workloadReportsForModel(game, secondary.id)[0]?.id ?? '' : '';
  const config = { primaryReportId: primaryId, secondaryReportId: secondaryId, qualityFloorBps: floorBps };
  const preview = previewCalibratedRouting(game, productId, secondary?.id ?? '', config);
  const sameBinding = !!saved && !!preview.calibration && canonicalEqual(saved, preview.calibration);
  const installed = sameBinding && installation?.status === 'active';
  const usingSaved = installed && installedRoutingMode(installation) === 'calibrated';
  const payload: CommandPayload | null = primaryId && secondaryId && secondary
    ? installed && !usingSaved
      ? { kind: 'set_product_strategy', productId, audience: productAudience(product), routingPolicy: productRoutingPolicy(product), routingMode: 'calibrated' }
      : modelAvailableForNewWork(game, game.playerCompanyId, secondary.id)
        ? { kind: 'install_product_efficiency', productId, method: 'routing', secondaryModelId: secondary.id, calibration: config }
        : null
    : null;
  const archiveReason = secondary && !installed ? archivedModelReason(game, game.playerCompanyId, secondary.id) : undefined;
  const minimumReason = !secondary ? 'Choose an exact secondary model before comparing routing evidence.' : archiveReason ?? preview.reason;
  const acceptedQuote = !!payload && getUiCommandPreview(game, payload, CONTENT).accepted;
  return <div className="calibrated-routing-workspace">
    <div className="calibration-status"><strong>{usingSaved ? 'Installed configuration' : installed ? 'Saved calibration · currently using presets' : 'Calibration draft'}</strong><span>{usingSaved ? 'Changes below require another paid installation.' : 'Changing this draft does not change live service.'}</span></div>
    <div className="calibration-editor-grid">
      <div>
        <WorkloadReportSelect game={game} id={id + '-primary-report'} label={'Primary evidence · ' + primary.name} modelId={primary.id} value={primaryId} onChange={setPrimaryReportId} />
        <WorkloadReportSelect game={game} id={id + '-secondary-report'} label={'Secondary evidence' + (secondary ? ' · ' + secondary.name : '')} modelId={secondary?.id ?? ''} value={secondaryId}
          onChange={value => { if (secondary) setSecondaryReports(previous => ({ ...previous, [secondary.id]: value })); }} />
        <div className="calibration-floor"><label htmlFor={id + '-quality-floor'}>Minimum secondary routing score<output htmlFor={id + '-quality-floor'}>{workloadPercent(floorBps)}</output></label>
          <input id={id + '-quality-floor'} type="range" min="0" max="100" step="1" value={floorBps / 100} aria-valuetext={workloadPercent(floorBps)} onChange={event => setFloorBps(Number(event.target.value) * 100)} />
          <div className="calibration-floor-limits" aria-hidden="true"><span>0% · wider coverage</span><span>100% · stricter floor</span></div>
        </div>
        <p className="calibration-note">A slice uses the cheaper secondary only when its measured score, after a two-case safety reserve, meets this floor. Other slices use the primary, which can also fall below the target.</p>
        {actions?.openResearchApplication && <div className="calibration-evaluation-links"><button type="button" className="workload-text-action" onClick={() => actions.openResearchApplication?.('R1B', primary.id, productId)}>Evaluate primary slices</button>{secondary && <button type="button" className="workload-text-action" onClick={() => actions.openResearchApplication?.('R1B', secondary.id, productId)}>Evaluate secondary slices</button>}</div>}
      </div>
      <aside className="calibration-decision" aria-label="Estimated routing result">
        <h4>Estimated routing result</h4>
        {minimumReason && <p className="workload-warning" role="status">{minimumReason}</p>}
        <Metrics>
          <Metric label="Secondary coverage">{preview.valid ? workloadPercent(preview.secondaryShareBps) : 'Unavailable'}</Metric>
          <Metric label="Projected useful answers">{preview.valid && preview.projectedService ? workloadPercent(preview.projectedService.usefulAnswerBps) : 'Unavailable'}{preview.valid && preview.primaryService && <small className="calibration-baseline">Primary only: {workloadPercent(preview.primaryService.usefulAnswerBps)}</small>}</Metric>
          <Metric label="Fixed-test useful answers">{preview.valid && preview.measurements ? workloadPercent(preview.measurements.usefulAnswerBps) : 'Unavailable'}</Metric>
          <Metric label="Serving work / 1,000 requests">{preview.valid && preview.workPerRequest !== null ? formatUnits(preview.workPerRequest * 1000) + ' CUw' : 'Unavailable'}</Metric>
          {preview.valid && preview.primaryWorkPerRequest !== null && <Metric label="Same workload · primary only">{formatUnits(preview.primaryWorkPerRequest * 1000)} CUw</Metric>}
          <Metric label="Both resident models">{formatUnits(preview.residentMemoryMU)} MU</Metric>
        </Metrics>
        {preview.valid && preview.unmetFloorShareBps > 0 && <p className="workload-warning" role="status">{workloadPercent(preview.unmetFloorShareBps)} of this workload falls back to a primary score below your target. This floor does not guarantee overall product quality.</p>}
        <ActionControl game={game} payload={payload} label={installed && !usingSaved ? 'Use saved calibration' : saved ? 'Install updated calibration' : 'Install calibrated routing'}
          canAct={canAct} onQueue={onQueue} extraDisabled={!preview.valid || usingSaved} emptyReason={minimumReason ?? 'Choose paid reports for both exact model versions.'} />
        {!installed && !acceptedQuote && <p className="calibration-note">Installation: {formatWorkPoints(EFFICIENCY_RULES.routing.staff)} Design points and {formatUnits(EFFICIENCY_RULES.routing.work)} development CUw, then activation the following week. No entry fee; payroll and compute still cost money.</p>}
        {usingSaved && <p className="calibration-note">The saved report pair and floor already match this draft. Use the operating toggle above to enable or disable routing.</p>}
      </aside>
    </div>
    {preview.slices.length > 0 && <div className="workload-table-scroll"><table className="workload-table calibration-route-table"><caption>Relevant workload slices · routing scores after the safety reserve</caption><thead><tr><th scope="col">Slice / request share</th><th scope="col">Primary</th><th scope="col">Secondary</th><th scope="col">Planned path</th></tr></thead><tbody>{preview.slices.map(slice => <tr key={slice.sliceId}>
      <th scope="row">{WORKLOAD_SLICES.find(item => item.id === slice.sliceId)?.name ?? slice.sliceId}<span className="calibration-slice-share">{workloadPercent(slice.weightBps)} of requests</span></th>
      <td>{workloadPercent(slice.primaryLowerBoundBps)}</td><td>{workloadPercent(slice.secondaryLowerBoundBps)}</td>
      <td data-below={!slice.meetsFloor || undefined}><strong>{slice.route === 'secondary' ? 'Secondary' : slice.meetsFloor ? 'Primary fallback' : 'Primary fallback · below target'}</strong><span>{slice.route === 'secondary' ? 'Meets floor; less work.' : slice.secondaryLowerBoundBps < floorBps ? 'Secondary below floor.' : 'No work saving on this slice.'}</span></td>
    </tr>)}</tbody></table></div>}
    <p className="calibration-note">Evidence scope: 40 fixed cases per slice, ordinary single-request text only. The two-case reserve is not a confidence interval. Memory, Long context, Deep reasoning, persistent sessions, retrieval and specialized customer promises use primary fallback. Both models remain resident, and routing adds {formatUnits(ROUTING.overheadPerRequest * 1000)} CUw / 1,000 requests even during fallback.</p>
  </div>;
}

/** Presets retain their old semantics; calibration is a separate paid choice. */
export function ProductRoutingControls(props: PanelProps & { productId: string }) {
  const { game, productId, canAct, onQueue } = props;
  const product = game.slices.products.offers[productId], primary = game.slices.models.versions[game.slices.products.deployments[product.deploymentId].modelId];
  const installation = efficiencyInstall(game, productId, 'routing');
  const candidates = Object.values(game.slices.models.versions).filter(model => model.id !== primary.id && hasCapabilityEvaluation(game, model.id)
    && (model.id === installation?.secondaryModelId || modelAvailableForNewWork(game, game.playerCompanyId, model.id)));
  const [secondaryId, setSecondaryId] = useState(installation?.secondaryModelId ?? candidates[0]?.id ?? '');
  const [mode, setMode] = useState<ProductRoutingMode>(installedRoutingMode(installation));
  const [preset, setPreset] = useState<RoutingPolicy>(productRoutingPolicy(product));
  const application = useStudioResearchApplicationSelection();
  const [consumedApplication, setConsumedApplication] = useState<number | null>(null);
  const incoming = application?.researchId === 'R8B' && application.productKind === product.kind && (!application.productId || application.productId === productId) && application.intentId !== consumedApplication;
  useEffect(() => { if (incoming) { setMode('calibrated'); setConsumedApplication(application.intentId); } }, [incoming, application]);
  const activeMode = incoming ? 'calibrated' : mode;
  const secondary = candidates.find(model => model.id === secondaryId);
  const resolution = resolveProductRouting(game, product);
  const pairInstalled = installation?.status === 'active' && installation.modelId === primary.id && installation.secondaryModelId === secondary?.id;
  const archiveReason = secondary ? archivedModelReason(game, game.playerCompanyId, secondary.id) : undefined;
  const presetPayload: CommandPayload | null = !secondary ? null : pairInstalled
    ? { kind: 'set_product_strategy', productId, audience: productAudience(product), routingPolicy: preset, routingMode: 'preset' }
    : archiveReason ? null : { kind: 'install_product_efficiency', productId, method: 'routing', secondaryModelId: secondary.id };
  const presetUnchanged = pairInstalled && installedRoutingMode(installation) === 'preset' && preset === productRoutingPolicy(product) && !!product.strategy;
  return <div className="product-routing-controls">
    <div className="calibration-status"><strong>{installation?.status === 'building' ? 'Routing installation in progress' : installation?.status === 'ready' ? 'Routing activates next week' : installation && !installation.enabled ? 'Routing disabled' : resolution.status === 'fallback' ? 'Live routing · primary fallback' : resolution.status === 'calibrated' ? 'Live routing · evidence calibrated' : resolution.status === 'preset' ? 'Live routing · ' + ROUTING_POLICIES[productRoutingPolicy(product)].name + ' preset' : 'Primary model serves every request'}</strong>
      {resolution.status !== 'none' && <span>{workloadPercent(resolution.secondaryShareBps)} secondary coverage</span>}
    </div>
    {resolution.fallbackReason && <p className="workload-warning" role="status">{resolution.fallbackReason}</p>}
    {installation && installation.status !== 'active' && <div className="workload-progress" role="status"><Metrics><Metric label="Design installation work">{formatWorkPoints(installation.completedStaff)} / {formatWorkPoints(installation.requiredStaff)} points</Metric><Metric label="Development compute">{formatUnits(installation.completedWork)} / {formatUnits(installation.requiredWork)} CUw</Metric>{installation.readyWeek !== null && <Metric label="Activates">Week {installation.readyWeek}</Metric>}</Metrics>{installation.lastBottleneck && <p className="small-note">{installation.lastBottleneck}</p>}</div>}
    {installation?.status === 'active' && <ActionControl game={game} payload={{ kind: 'set_product_efficiency_enabled', productId, method: 'routing', enabled: !installation.enabled }} label={installation.enabled ? 'Disable request routing' : 'Enable request routing'} canAct={canAct} onQueue={onQueue} compact />}
    <label className="workload-field" htmlFor={productId + '-routing-secondary'}>Secondary model<select id={productId + '-routing-secondary'} value={secondaryId} onChange={event => setSecondaryId(event.target.value)}>
      <option value="">Choose an evaluated secondary model</option>{secondaryId && !secondary && <option value={secondaryId}>Selected secondary model unavailable</option>}{candidates.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
    </select></label>
    <RoutingModeChoices value={activeMode} onChange={setMode} />
    <div hidden={activeMode !== 'preset'} className="routing-preset-editor">
      <label className="workload-field" htmlFor={productId + '-routing-preset'}>Routing preset<select id={productId + '-routing-preset'} value={pairInstalled ? preset : productRoutingPolicy(product)} disabled={!pairInstalled} onChange={event => setPreset(event.target.value as RoutingPolicy)}>{(Object.keys(ROUTING_POLICIES) as RoutingPolicy[]).map(policy => <option key={policy} value={policy}>{ROUTING_POLICIES[policy].name} · {workloadPercent(ROUTING_POLICIES[policy].secondaryShareBps)} secondary</option>)}</select></label>
      <p className="small-note">{ROUTING_POLICIES[pairInstalled ? preset : productRoutingPolicy(product)].description} Both models stay in memory. Presets use fixed request shares and do not require slice evidence.</p>
      {installedRoutingMode(installation) === 'calibrated' && <p className="workload-warning">Applying a preset switches off evidence-based slice decisions. Your saved calibration remains available.</p>}
      <ActionControl game={game} payload={presetPayload} label={pairInstalled ? 'Use ' + ROUTING_POLICIES[preset].name.toLowerCase() + ' preset' : installation ? 'Rebuild request routing' : 'Install request routing'} canAct={canAct} onQueue={onQueue} extraDisabled={presetUnchanged} emptyReason={archiveReason ?? 'Choose a different evaluated, compatible model that uses less serving work.'} />
      <p className="calibration-note">{pairInstalled ? 'A preset change applies next week without reinstalling the model pair.' : 'Install this model pair first, then choose Economy, Balanced or Quality.'} Installation uses {formatWorkPoints(EFFICIENCY_RULES.routing.staff)} Design points and {formatUnits(EFFICIENCY_RULES.routing.work)} development CUw. Routing adds {formatUnits(ROUTING.overheadPerRequest * 1000)} CUw / 1,000 requests.</p>
    </div>
    <div hidden={activeMode !== 'calibrated'}>{!hasResearch(game, game.playerCompanyId, 'R8B') && <p className="workload-warning" role="status">Research Evidence-calibrated routing (R8B) before installing this policy. You can inspect its evidence requirements now.</p>}<CalibratedRoutingEditor key={productId} {...props} primary={primary} secondary={secondary} /></div>
  </div>;
}

'use client';

import { ProductControlSection } from './product-control-section';

import { formatWorkPoints, workUnitsToPoints, WORK_POINTS_PER_UNIT } from '../modules/workforce-points';
import { useEffect, useState } from 'react';
import type { CommandPayload } from '../contracts/types';
import type { AppliedResearchView, ModelApplicationRun, ModelVariantKind, ProductEfficiencyInstall, SystemRollout, SystemRolloutKind } from '../contracts/wave4-research';
import { CONTENT } from '../content/catalog';
import { ASSISTANCE, PREFIX_CACHE, SYSTEM_RULES, VARIANT_RULES } from '../content/wave4-research';
import { formatUnits } from '../core/index';
import { getAppliedResearchView } from '../modules/applied-research';
import { getProductEfficiencyView } from '../modules/product-efficiency';
import { ActionControl, Metric, Metrics, parseFixed, Section } from './components';
import type { PanelProps } from './panels';
import { AdapterBankPanel, initialAdapterBankSelection } from './adapter-bank-panel';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';
import { ProductRoutingControls } from './calibrated-routing-controls';
import { useStudioResearchApplicationSelection } from './studio-interaction-context';

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const MODEL_LABELS = { compression: 'Compressed deployment', 'memory-format': 'Compact memory format' };

function RolloutStatus({ rollout }: { rollout: SystemRollout | ProductEfficiencyInstall }) {
  return <div className="rollout-status">
    <Metrics><Metric label="Design installation work">{formatWorkPoints(rollout.completedStaff)} / {formatWorkPoints(rollout.requiredStaff)} points</Metric><Metric label="Development compute">{formatUnits(rollout.completedWork)} / {formatUnits(rollout.requiredWork)} CUw</Metric>{rollout.readyWeek !== null && <Metric label="Available from">Week {rollout.readyWeek}</Metric>}</Metrics>
    {rollout.lastBottleneck && <p className="bottleneck">{rollout.lastBottleneck}</p>}
  </div>;
}

type AppliedArea = 'variants' | 'supervision' | 'assistance' | 'adapters' | 'applications';
type VariantView = 'create' | 'jobs' | 'saved';
interface VariantDraft { modelId: string; kind: ModelVariantKind }
interface AssistantDraft { modelId: string; staff: string }
interface RecordSelection { page: number; id: string | null }

function VariantForm({ game, canAct, onQueue, applied, draft, onDraft }: PanelProps & { applied: AppliedResearchView; draft: VariantDraft; onDraft: (patch: Partial<VariantDraft>) => void }) {
  const evaluatedIds = new Set(applied.teachers.map(model => model.id));
  const models = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && !model.runtimeVariant && evaluatedIds.has(model.id));
  const model = models.find(item => item.id === draft.modelId), rule = VARIANT_RULES[draft.kind];
  return <div className="applied-form-layout"><div>
    <label className="line-control wide-select" htmlFor="variant-source">Source model<select id="variant-source" value={draft.modelId} onChange={event => onDraft({ modelId: event.target.value })} disabled={!canAct || !models.length}><option value="">Choose an evaluated source model</option>{draft.modelId && !model && <option value={draft.modelId}>Selected source is no longer available</option>}{models.map(item => <option key={item.id} value={item.id}>{item.name} · {item.family}</option>)}</select></label>
    <label className="line-control wide-select" htmlFor="variant-method">Deployment format<select id="variant-method" value={draft.kind} onChange={event => onDraft({ kind: event.target.value as ModelVariantKind })} disabled={!canAct}><option value="compression">Compressed deployment{!applied.available.compression ? ' · research required' : ''}</option><option value="memory-format">Compact memory format{!applied.available.memoryFormat ? ' · research required' : ''}</option></select></label>
    <p>This creates a separate version for deployment. Test it before release. Use the original model for later training.</p>
    {draft.modelId && !model && <p className="bottleneck" role="status">The selected model is unavailable. Choose another source; this draft has not been replaced.</p>}
  </div><aside className="applied-action-rail">
    <ActionControl game={game} payload={model ? { kind: 'create_model_variant', modelId: model.id, variant: draft.kind } : null} label="Create deployment variant" canAct={canAct} onQueue={onQueue} emptyReason="Choose an evaluated source model to check this format's requirements." />
    <Metrics><Metric label="Serving work versus original">{percent(rule.servingWorkBps)}</Metric><Metric label="Model memory versus original">{percent(rule.memoryBps)}</Metric><Metric label="Task-score penalty">{rule.scorePenaltyBps / 100} points</Metric><Metric label="Design application work">{formatWorkPoints(rule.staff)} points</Metric><Metric label="Development work">{formatUnits(rule.work)} CUw</Metric></Metrics>
  </aside></div>;
}

function ApplicationRow({ game, canAct, onQueue, application }: PanelProps & { application: ModelApplicationRun }) {
  const source = game.slices.models.versions[application.sourceModelId], output = game.slices.models.versions[application.outputModelId];
  return <article className="applied-record-detail" data-selected-application={application.id} aria-label={MODEL_LABELS[application.variant] + ' of ' + (source?.name ?? 'model')}>
    <h4>{MODEL_LABELS[application.variant]} · {application.status === 'paused' ? 'Paused' : application.status === 'complete' ? 'Ready to evaluate' : 'Applying'}</h4>
    <p>{source?.name ?? 'Original model'}{output ? ' → ' + output.name : ''}</p>
    <Metrics><Metric label="Design application effort">{formatWorkPoints(application.completedStaff)} / {formatWorkPoints(application.requiredStaff)} points</Metric><Metric label="Development work">{formatUnits(application.completedWork)} / {formatUnits(application.requiredWork)} CUw</Metric><Metric label="Physical GPU work">{formatUnits(application.physicalWork)} CUw</Metric></Metrics>
    {application.lastBottleneck && <p className="bottleneck">{application.lastBottleneck}</p>}
    {application.status !== 'complete' ? <ActionControl game={game} payload={{ kind: 'set_job_paused', jobId: application.id, paused: application.status !== 'paused' }} label={(application.status === 'paused' ? 'Resume ' : 'Pause ') + MODEL_LABELS[application.variant].toLowerCase()} canAct={canAct} onQueue={onQueue} compact /> : <a className="applied-text-link" href="#models">Evaluate the saved variant</a>}
  </article>;
}

export function VariantRecords({ game, applied, mode, selection, onSelection, ...props }: PanelProps & { applied: AppliedResearchView; mode: 'jobs' | 'saved'; selection: RecordSelection; onSelection: (selection: RecordSelection) => void }) {
  const jobs = [...applied.applications].sort((a, b) => b.startedWeek - a.startedWeek || a.id.localeCompare(b.id)), rows = mode === 'jobs' ? jobs.map(item => ({ id: item.id, title: game.slices.models.versions[item.sourceModelId]?.name ?? 'Original model', subtitle: MODEL_LABELS[item.variant] + ' · ' + item.status })) : applied.variants.map(item => ({ id: item.id, title: item.name, subtitle: item.evaluated ? 'Evaluated' : 'Evaluation required' }));
  const size = 3, page = Math.min(selection.page, Math.max(0, Math.ceil(rows.length / size) - 1)), id = selection.id ?? rows[0]?.id;
  const job = jobs.find(item => item.id === id), variant = applied.variants.find(item => item.id === id);
  return <div className="applied-record-layout"><div className="applied-record-browser"><div className="applied-record-list" role="group" aria-label={mode === 'jobs' ? 'Choose one variant job' : 'Choose one saved variant'}>{rows.slice(page * size, (page + 1) * size).map(row => <button type="button" key={row.id} data-variant-choice={row.id} aria-pressed={row.id === id} onClick={() => onSelection({ ...selection, id: row.id })}><strong>{row.title}</strong><span>{row.subtitle}</span></button>)}</div><WorkspacePager label={mode === 'jobs' ? 'Variant jobs' : 'Saved variants'} page={page} count={rows.length} size={size} onChange={page => onSelection({ ...selection, page })} /></div>
    {!rows.length ? <p>No {mode === 'jobs' ? 'variant jobs' : 'saved deployment variants'} yet.</p> : mode === 'jobs' && job ? <ApplicationRow {...props} game={game} application={job} /> : mode === 'saved' && variant ? <article className="applied-record-detail" data-selected-variant={variant.id}><h4>{variant.name}</h4><Metrics><Metric label="Source">{variant.sourceName}</Metric><Metric label="Serving work versus original">{percent(variant.servingWorkBps)}</Metric><Metric label="Resident weights">{formatUnits(variant.residentMU)} MU</Metric><Metric label="Capability evaluation">{variant.evaluated ? 'Completed' : 'Required before release'}</Metric></Metrics><a className="applied-text-link" href="#models">Review model tests</a></article> : <p role="status">The selected record is unavailable. Choose another.</p>}
  </div>;
}

function AssistantForm({ game, canAct, onQueue, applied, draft, onDraft }: PanelProps & { applied: AppliedResearchView; draft: AssistantDraft; onDraft: (patch: Partial<AssistantDraft>) => void }) {
  const candidates = applied.teachers, current = applied.assistant, model = candidates.find(item => item.id === draft.modelId);
  const parsedPoints = parseFixed(draft.staff, 9), staffUnits = parsedPoints !== null && parsedPoints % WORK_POINTS_PER_UNIT === 0 ? parsedPoints / WORK_POINTS_PER_UNIT : null;
  const payload: CommandPayload | null = model && staffUnits !== null ? { kind: 'configure_research_assistant', modelId: model.id, maxAssistedFte: staffUnits, enabled: true } : null;
  return <div className="applied-form-layout"><div>
    <label className="line-control wide-select" htmlFor="research-assistant-model">Assistant model<select id="research-assistant-model" value={draft.modelId} disabled={!canAct || !candidates.length} onChange={event => onDraft({ modelId: event.target.value })}><option value="">Choose an evaluated coding and tools model</option>{draft.modelId && !model && <option value={draft.modelId}>Selected assistant model is unavailable</option>}{candidates.map(item => <option key={item.id} value={item.id}>{item.name} · coding {item.capabilityBps.coding / 100}, tools {item.capabilityBps.tools / 100}</option>)}</select></label>
    <label className="line-control" htmlFor="assistant-fte">Maximum Research points assisted<span className="unit-input"><input id="assistant-fte" type="number" min="5" max={workUnitsToPoints(ASSISTANCE.maximumFte)} step="5" value={draft.staff} disabled={!canAct} onChange={event => onDraft({ staff: event.target.value })} /><span>points / week</span></span></label>
    <p>Requires coding 65 and tools 60 in paid tests. The assistant shares serving compute and human review with your other work.</p>
  </div><aside className="applied-action-rail"><ActionControl game={game} payload={payload} label={current?.enabled ? 'Update research assistance' : 'Enable research assistance'} canAct={canAct} onQueue={onQueue} extraDisabled={!!current?.enabled && model?.id === current.modelId && staffUnits === current.maxAssistedFte} />
    <p>Each 20 assisted Research points needs {formatUnits(ASSISTANCE.workPerFte)} baseline serving CUw, adjusted for the model format, and {formatWorkPoints(ASSISTANCE.reviewPerFte)} Business review points. Eligible research can gain up to {percent(ASSISTANCE.bonusBps)} extra staff progress; its research compute remains required.</p>
  </aside></div>;
}

function AssistantMeter({ game, canAct, onQueue, applied }: PanelProps & { applied: AppliedResearchView }) {
  const current = applied.assistant;
  if (!current) return <p>No assistance has been configured. Choose an assistant in Settings.</p>;
  return <div className="applied-form-layout"><div><h4>Assistance meter · Week {current.lastWeek}</h4><Metrics><Metric label="Status">{current.enabled ? 'Enabled' : 'Disabled'}</Metric><Metric label="Research points assisted">{formatWorkPoints(current.assistedStaff)} points</Metric><Metric label="Extra Research points">{formatWorkPoints(current.bonusStaff)} points</Metric><Metric label="Serving work / requested">{formatUnits(current.executedWork)} / {formatUnits(current.requestedWork)} CUw</Metric><Metric label="Physical GPU work">{formatUnits(current.physicalWork)} CUw</Metric><Metric label="Business review">{formatWorkPoints(current.reviewStaff)} points</Metric></Metrics></div>
    <aside className="applied-action-rail">{current.lastBottleneck && <p className="bottleneck">{current.lastBottleneck}</p>}{current.enabled && <ActionControl game={game} payload={{ kind: 'configure_research_assistant', modelId: current.modelId, maxAssistedFte: current.maxAssistedFte, enabled: false }} label="Disable research assistance" canAct={canAct} onQueue={onQueue} compact />}</aside>
  </div>;
}

function SystemApplication({ applied, method, assistantView, onAssistantView, draft, onDraft, ...props }: PanelProps & { applied: AppliedResearchView; method: 'run-supervisor' | 'research-assistant'; assistantView: 'settings' | 'meter'; onAssistantView: (view: 'settings' | 'meter') => void; draft: AssistantDraft; onDraft: (patch: Partial<AssistantDraft>) => void }) {
  const rollout = applied.rollouts.find(item => item.method === method), rule = SYSTEM_RULES[method];
  if (method === 'research-assistant' && rollout?.status === 'active') {
    const tabs = [{ id: 'settings' as const, label: 'Settings' }, { id: 'meter' as const, label: 'Last week’s work' }];
    return <><WorkspaceTabs id="research-assistant-views" label="Research assistance view" items={tabs} value={assistantView} onChange={onAssistantView} />{tabs.map(tab => <div key={tab.id} id={'research-assistant-views-panel-' + tab.id} role="tabpanel" aria-labelledby={'research-assistant-views-tab-' + tab.id} hidden={assistantView !== tab.id}>{assistantView === tab.id && (tab.id === 'settings' ? <AssistantForm {...props} applied={applied} draft={draft} onDraft={onDraft} /> : <AssistantMeter {...props} applied={applied} />)}</div>)}</>;
  }
  return <div className="applied-form-layout"><div><h3>{rule.name}</h3><p>{method === 'run-supervisor' ? 'Manage larger training runs with predictable staffing needs based on familiar methods and rack groups. Training still needs GPUs to do the work.' : 'A tested coding and tools model can help research. Its serving compute and Business review points are shared with your other projects.'}</p></div><aside className="applied-action-rail"><h4>{rollout?.status === 'active' ? 'Installed' : rollout?.status === 'ready' ? 'Available next week' : rollout ? 'Installing' : 'Installation requirements'}</h4>{!rollout ? <ActionControl game={props.game} payload={{ kind: 'start_system_rollout', method }} label={'Install ' + rule.name.toLowerCase()} canAct={props.canAct} onQueue={props.onQueue} /> : rollout.status !== 'active' ? <RolloutStatus rollout={rollout} /> : <p>This system is available to eligible training work.</p>}</aside></div>;
}

export function OtherApplications({ applied, page, onPage }: { applied: AppliedResearchView; page: number; onPage: (page: number) => void }) {
  const links = [
    ...(applied.available.distillation ? [{ label: 'Distillation', target: 'lab-projects', text: 'Use the paid teacher-to-student training recipe.' }] : []),
    ...(applied.available.sparse ? [{ label: 'Sparse architecture', target: 'lab-projects', text: 'Choose sparse architecture for a new foundation; connected fast fabric is required.' }] : []),
    ...(applied.available.deduplication ? [{ label: 'Deduplication', target: 'data', text: 'Install the system and clean a prepared data revision.' }] : []),
    ...(applied.available.evidenceLinks ? [{ label: 'Source-support checks', target: 'business-commitments', text: 'Install evidence checks beside Business Documents and retrieval.' }] : []),
    ...(applied.available.capacityForecast ? [{ label: 'Capacity forecast', target: 'capacity-forecast', text: 'Install the planning tool and compare twelve weeks of growth.' }] : []),
    ...(applied.available.actionReceipts ? [{ label: 'Action recovery', target: 'agents', text: 'Install receipts and resume interrupted agent jobs.' }] : []),
    ...(applied.available.independentHoldouts ? [{ label: 'Independent holdouts', target: 'models', text: 'Run the independent test after a paid capability test.' }] : []),
    ...(applied.available.budgetedPlanner ? [{ label: 'Budgeted planner', target: 'lab-projects', text: 'Train with prepared behavior cases and the planner curriculum.' }] : []),
    ...(applied.available.routing || applied.available.prefixCache ? [{ label: 'Serving efficiency', target: 'product', text: 'Apply routing and prefix caching in a live product’s serving controls.' }] : []),
  ];
  const size = 4, current = Math.min(page, Math.max(0, Math.ceil(links.length / size) - 1));
  return <><div className="applied-link-list">{links.slice(current * size, (current + 1) * size).map(link => <a href={'#' + link.target} key={link.label}><strong>{link.label}</strong><span>{link.text}</span></a>)}</div>{!links.length && <p>Additional discoveries expose their applications here.</p>}<WorkspacePager label="Research applications" page={current} count={links.length} size={size} onChange={onPage} /></>;
}

/** Drafts belong to this retained owner, independent of the current work area. */
export function AppliedResearchPanel(props: PanelProps) {
  const { game } = props, applied = getAppliedResearchView(game, game.playerCompanyId, CONTENT);
  const evaluatedIds = new Set(applied.teachers.map(model => model.id)), candidates = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && !model.runtimeVariant && evaluatedIds.has(model.id));
  const [area, setArea] = useState<AppliedArea>(() => applied.available.compression || applied.available.memoryFormat || applied.applications.length ? 'variants' : applied.available.supervisor ? 'supervision' : applied.available.assistant ? 'assistance' : applied.available.adapterBank ? 'adapters' : 'applications');
  const [variantView, setVariantView] = useState<VariantView>('create'), [variantDraft, setVariantDraft] = useState<VariantDraft>(() => ({ modelId: candidates.at(-1)?.id ?? '', kind: applied.available.compression ? 'compression' : 'memory-format' }));
  const [jobs, setJobs] = useState<RecordSelection>({ page: 0, id: null }), [saved, setSaved] = useState<RecordSelection>({ page: 0, id: null });
  const [assistantView, setAssistantView] = useState<'settings' | 'meter'>('settings'), [assistantDraft, setAssistantDraft] = useState<AssistantDraft>(() => ({ modelId: applied.assistant?.modelId ?? applied.teachers.at(-1)?.id ?? '', staff: String(workUnitsToPoints(applied.assistant?.maxAssistedFte ?? 1_000_000_000)) }));
  const [bankSelection, setBankSelection] = useState(initialAdapterBankSelection), [linkPage, setLinkPage] = useState(0);
  if (!Object.values(applied.available).some(Boolean) && !applied.applications.length && !applied.rollouts.length) return null;
  const areas = [{ id: 'variants' as const, label: 'Deployment variants' }, { id: 'supervision' as const, label: 'Training supervision' }, { id: 'assistance' as const, label: 'Research assistance' }, { id: 'adapters' as const, label: 'Adapter bank' }, { id: 'applications' as const, label: 'Other applications' }];
  const variantTabs = [{ id: 'create' as const, label: 'Create variant' }, { id: 'jobs' as const, label: 'Jobs (' + applied.applications.length + ')' }, { id: 'saved' as const, label: 'Saved variants (' + applied.variants.length + ')' }];
  return <Section title="Applied research" id="applied-research" className="applied-workspace"><div className="applied-workspace-frame">
    <WorkspaceTabs id="applied-research-areas" label="Applied research work area" items={areas} value={area} onChange={setArea} />
    {areas.map(tab => <div key={tab.id} id={'applied-research-areas-panel-' + tab.id} role="tabpanel" aria-labelledby={'applied-research-areas-tab-' + tab.id} hidden={area !== tab.id}>{area === tab.id && (tab.id === 'variants' ? <>
      <WorkspaceTabs id="applied-variant-views" label="Deployment variant view" items={variantTabs} value={variantView} onChange={setVariantView} />
      {variantTabs.map(view => <div key={view.id} id={'applied-variant-views-panel-' + view.id} role="tabpanel" aria-labelledby={'applied-variant-views-tab-' + view.id} hidden={variantView !== view.id}>{variantView === view.id && (view.id === 'create' ? <VariantForm {...props} applied={applied} draft={variantDraft} onDraft={patch => setVariantDraft(previous => ({ ...previous, ...patch }))} /> : <VariantRecords {...props} applied={applied} mode={view.id} selection={view.id === 'jobs' ? jobs : saved} onSelection={view.id === 'jobs' ? setJobs : setSaved} />)}</div>)}
    </> : tab.id === 'supervision' || tab.id === 'assistance' ? <SystemApplication {...props} applied={applied} method={tab.id === 'supervision' ? 'run-supervisor' : 'research-assistant'} assistantView={assistantView} onAssistantView={setAssistantView} draft={assistantDraft} onDraft={patch => setAssistantDraft(previous => ({ ...previous, ...patch }))} />
      : tab.id === 'adapters' ? <AdapterBankPanel {...props} selection={bankSelection} onSelection={setBankSelection} /> : <OtherApplications applied={applied} page={linkPage} onPage={setLinkPage} />)}</div>)}
  </div></Section>;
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

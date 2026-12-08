'use client';

import { useState } from 'react';
import type { AppliedResearchView, ModelApplicationRun, ModelVariantKind } from '../contracts/wave4-research';
import { CONTENT } from '../content/catalog';
import { VARIANT_RULES } from '../content/wave4-research';
import { formatUnits } from '../core/index';
import { getAppliedResearchView } from '../modules/applied-research';
import { formatWorkPoints } from '../modules/workforce-points';
import { AdapterBankPanel, initialAdapterBankSelection } from './adapter-bank-panel';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const MODEL_LABELS = { compression: 'Compressed deployment', 'memory-format': 'Compact memory format' };

type VariantView = 'create' | 'jobs' | 'saved';
interface VariantDraft { modelId: string; kind: ModelVariantKind }
interface RecordSelection { page: number; id: string | null }

function VariantForm({ game, canAct, onQueue, applied, draft, onDraft }: PanelProps & { applied: AppliedResearchView; draft: VariantDraft; onDraft: (patch: Partial<VariantDraft>) => void }) {
  const evaluatedIds = new Set(applied.teachers.map(model => model.id));
  const models = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && !model.runtimeVariant && evaluatedIds.has(model.id));
  const model = models.find(item => item.id === draft.modelId), rule = VARIANT_RULES[draft.kind];
  return <div className="applied-form-layout"><div>
    <label className="line-control wide-select" htmlFor="variant-source">Source model<select id="variant-source" value={draft.modelId} onChange={event => onDraft({ modelId: event.target.value })} disabled={!canAct || !models.length}><option value="">Choose an evaluated source model</option>{draft.modelId && !model && <option value={draft.modelId}>Selected source is no longer available</option>}{models.map(item => <option key={item.id} value={item.id}>{item.name} · {item.family}</option>)}</select></label>
    <fieldset className="variant-format-choice"><legend>Deployment format</legend>
      {(['compression', 'memory-format'] as const).map(kind => <label key={kind}><input type="radio" name="variant-method" value={kind} checked={draft.kind === kind} disabled={!canAct}
        onChange={() => onDraft({ kind: kind as ModelVariantKind })} /> {MODEL_LABELS[kind]}{!(kind === 'compression' ? applied.available.compression : applied.available.memoryFormat) ? ' · research required' : ''}</label>)}
    </fieldset>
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

/** Deployment variants are a model operation: a separate, cheaper-to-serve
 * version of a tested model. The adapter bank serves many adapters on one base. */
export function DeploymentVariantsPanel(props: PanelProps) {
  const { game } = props, applied = getAppliedResearchView(game, game.playerCompanyId, CONTENT);
  const evaluatedIds = new Set(applied.teachers.map(model => model.id)), candidates = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && !model.runtimeVariant && evaluatedIds.has(model.id));
  const [variantView, setVariantView] = useState<VariantView>('create'), [variantDraft, setVariantDraft] = useState<VariantDraft>(() => ({ modelId: candidates.at(-1)?.id ?? '', kind: applied.available.compression ? 'compression' : 'memory-format' }));
  const [jobs, setJobs] = useState<RecordSelection>({ page: 0, id: null }), [saved, setSaved] = useState<RecordSelection>({ page: 0, id: null });
  const [bankSelection, setBankSelection] = useState(initialAdapterBankSelection);
  const variantsOpen = applied.available.compression || applied.available.memoryFormat || applied.applications.length > 0 || applied.variants.length > 0;
  const bankOpen = applied.available.adapterBank || applied.rollouts.some(rollout => rollout.method === 'adapter-bank');
  const variantTabs = [{ id: 'create' as const, label: 'Create variant' }, { id: 'jobs' as const, label: 'Jobs (' + applied.applications.length + ')' }, { id: 'saved' as const, label: 'Saved variants (' + applied.variants.length + ')' }];
  return <Section title="Deployment variants" id="deployment-variants" className="applied-workspace"><div className="applied-workspace-frame">
    {variantsOpen ? <>
      <WorkspaceTabs id="applied-variant-views" label="Deployment variant view" items={variantTabs} value={variantView} onChange={setVariantView} />
      {variantTabs.map(view => <div key={view.id} id={'applied-variant-views-panel-' + view.id} role="tabpanel" aria-labelledby={'applied-variant-views-tab-' + view.id} hidden={variantView !== view.id}>{variantView === view.id && (view.id === 'create'
        ? <VariantForm {...props} applied={applied} draft={variantDraft} onDraft={patch => setVariantDraft(previous => ({ ...previous, ...patch }))} />
        : <VariantRecords {...props} applied={applied} mode={view.id} selection={view.id === 'jobs' ? jobs : saved} onSelection={view.id === 'jobs' ? setJobs : setSaved} />)}</div>)}
    </> : <p className="small-note">Research <a href="#technology/R7">Compression</a> or <a href="#technology/R7A">Memory format</a> to create cheaper-to-serve versions of a tested model.</p>}
    {bankOpen && <section aria-label="Adapter bank"><h3>Adapter bank</h3><AdapterBankPanel {...props} selection={bankSelection} onSelection={setBankSelection} /></section>}
  </div></Section>;
}

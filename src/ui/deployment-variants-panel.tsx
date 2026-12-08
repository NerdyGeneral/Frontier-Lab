'use client';

import { useState } from 'react';
import type { ModelApplicationRun, ModelVariantKind } from '../contracts/wave4-research';
import type { ModelVersion } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { VARIANT_RULES } from '../content/wave4-research';
import { formatUnits } from '../core/index';
import { getAppliedResearchView } from '../modules/applied-research';
import { formatWorkPoints } from '../modules/workforce-points';
import { AdapterBankPanel, initialAdapterBankSelection } from './adapter-bank-panel';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
export const VARIANT_LABELS: Record<ModelVariantKind, string> = { compression: 'Compressed deployment', 'memory-format': 'Compact memory format' };

type ActionProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;

/** A variant job: its progress and its one pause or resume action. */
export function VariantJob({ game, canAct, onQueue, application }: ActionProps & { application: ModelApplicationRun }) {
  const source = game.slices.models.versions[application.sourceModelId], output = game.slices.models.versions[application.outputModelId];
  return <article className="applied-record-detail" data-selected-application={application.id} aria-label={VARIANT_LABELS[application.variant] + ' of ' + (source?.name ?? 'model')}>
    <h5>{VARIANT_LABELS[application.variant]} · {application.status === 'paused' ? 'Paused' : application.status === 'complete' ? 'Ready to evaluate' : 'Applying'}</h5>
    <p>{source?.name ?? 'Original model'}{output ? ' → ' + output.name : ''}</p>
    <Metrics><Metric label="Design application effort">{formatWorkPoints(application.completedStaff)} / {formatWorkPoints(application.requiredStaff)} points</Metric><Metric label="Development work">{formatUnits(application.completedWork)} / {formatUnits(application.requiredWork)} CUw</Metric><Metric label="Physical GPU work">{formatUnits(application.physicalWork)} CUw</Metric></Metrics>
    {application.lastBottleneck && <p className="bottleneck">{application.lastBottleneck}</p>}
    {application.status !== 'complete' && <ActionControl game={game} payload={{ kind: 'set_job_paused', jobId: application.id, paused: application.status !== 'paused' }} label={(application.status === 'paused' ? 'Resume ' : 'Pause ') + VARIANT_LABELS[application.variant].toLowerCase()} canAct={canAct} onQueue={onQueue} compact />}
  </article>;
}

/** Deployment variants of one model, on the model's own detail: create a compressed or compact-memory
 * version, follow its jobs and saved variants, and the adapter bank. No tabs or dropdowns. */
export function DeploymentVariantsPart({ game, canAct, onQueue, model, onSelect }: ActionProps & { model: ModelVersion; onSelect: (modelId: string) => void }) {
  const applied = getAppliedResearchView(game, game.playerCompanyId, CONTENT);
  const [kind, setKind] = useState<ModelVariantKind>(applied.available.compression ? 'compression' : 'memory-format');
  const [bankSelection, setBankSelection] = useState(initialAdapterBankSelection);
  const variantsOpen = applied.available.compression || applied.available.memoryFormat;
  const bankOpen = applied.available.adapterBank || applied.rollouts.some(rollout => rollout.method === 'adapter-bank');
  const sourceId = model.runtimeVariant?.sourceModelId ?? model.id;
  const jobs = applied.applications.filter(item => item.sourceModelId === sourceId || item.outputModelId === model.id).sort((a, b) => b.startedWeek - a.startedWeek || a.id.localeCompare(b.id));
  const variants = applied.variants.filter(item => game.slices.models.versions[item.id]?.runtimeVariant?.sourceModelId === sourceId);
  const eligible = !model.runtimeVariant && applied.teachers.some(teacher => teacher.id === model.id);
  const rule = VARIANT_RULES[kind];
  const available = (value: ModelVariantKind) => value === 'compression' ? applied.available.compression : applied.available.memoryFormat;
  return <div className="models-variants">
    {model.runtimeVariant && <p className="small-note">{model.name} is a {VARIANT_LABELS[model.runtimeVariant.kind].toLowerCase()} of {game.slices.models.versions[model.runtimeVariant.sourceModelId]?.name ?? 'its original model'}. Create further variants from the original.</p>}
    {!variantsOpen ? <p className="small-note">Research <a href="#technology/R7">Compression</a> or <a href="#technology/R7A">Memory format</a> to create cheaper-to-serve versions of a tested model.</p>
      : eligible ? <div className="applied-form-layout"><div>
        <fieldset className="variant-format-choice"><legend>Deployment format for {model.name}</legend>
          {(['compression', 'memory-format'] as const).map(value => <label key={value}><input type="radio" name={'variant-method-' + model.id} value={value} checked={kind === value} disabled={!canAct || !available(value)}
            onChange={() => setKind(value)} /> {VARIANT_LABELS[value]}{available(value) ? '' : ' · research required'}</label>)}
        </fieldset>
        <p className="small-note">This creates a separate version for deployment. Test it before release. Keep training from the original.</p>
      </div><aside className="applied-action-rail">
        <ActionControl game={game} payload={{ kind: 'create_model_variant', modelId: model.id, variant: kind }} label="Create deployment variant" canAct={canAct} onQueue={onQueue} taskAction="apply-research" />
        <Metrics><Metric label="Serving work versus original">{percent(rule.servingWorkBps)}</Metric><Metric label="Model memory versus original">{percent(rule.memoryBps)}</Metric><Metric label="Task-score penalty">{rule.scorePenaltyBps / 100} points</Metric><Metric label="Design application work">{formatWorkPoints(rule.staff)} points</Metric><Metric label="Development work">{formatUnits(rule.work)} CUw</Metric></Metrics>
      </aside></div>
        : !model.runtimeVariant && <p className="small-note">Variants are made from an evaluated original model. Test {model.name} first.</p>}
    {jobs.length > 0 && <><h5>Variant jobs</h5>{jobs.map(job => <VariantJob key={job.id} game={game} canAct={canAct} onQueue={onQueue} application={job} />)}</>}
    {variants.length > 0 && <><h5>Saved variants</h5><ul className="models-variant-list">{variants.map(variant => <li key={variant.id} data-selected-variant={variant.id}>
      <button type="button" className="models-link-button" onClick={() => onSelect(variant.id)}>{variant.name}</button>
      <span>{VARIANT_LABELS[variant.kind]} · serving work {percent(variant.servingWorkBps)} · {formatUnits(variant.residentMU)} MU · {variant.evaluated ? 'Tested' : 'Test before release'}</span></li>)}</ul></>}
    {bankOpen && <section aria-label="Adapter bank"><h5>Adapter bank</h5><AdapterBankPanel game={game} canAct={canAct} onQueue={onQueue} selection={bankSelection} onSelection={setBankSelection} /></section>}
  </div>;
}

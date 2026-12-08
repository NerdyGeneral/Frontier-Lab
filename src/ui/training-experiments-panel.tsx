'use client';

import { formatWorkPoints } from '../modules/workforce-points';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CONTENT } from '../content/catalog';
import { TRAINING_PROFILES, TRAINING_RECIPES } from '../content/wave2-lab';
import type { CapabilityDomain, GameState } from '../contracts/types';
import type { AISystemMetrics } from '../contracts/ai-systems';
import { canonicalStateHash } from '../core/canonical';
import { formatMoney, formatUnits, previewCommand } from '../core/index';
import { getCorpusEvidence, getTrainingPreview } from '../modules/lab-planner';
import type { TrainingOptions, TrainingPreview } from '../modules/lab-planner';
import { inheritedModelRights } from '../modules/model-runtime';
import { getAISystemForecastModel, getModelDesignForecast } from '../modules/model-design';
import { getAISystemMetrics } from '../modules/ai-systems';
import { withCurrentStudioTrainingDesign } from '../modules/studio-architecture';
import { Metric, Metrics } from './components';
import { ReplayReceiptDetails } from './replay-training-controls';
import { TrainingCurriculumDetails } from './training-curriculum-controls';

const LABELS: Record<CapabilityDomain, string> = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use' };
const ADVANCED = [['reasoning', 'Reasoning'], ['longContext', 'Long context'], ['multimodal', 'Multimodal']] as const;
const range = (low: number, high: number) => low === high ? String(low / 100) : `${low / 100}–${high / 100}`;
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
interface Draft { id: number; key: string; options: TrainingOptions }
interface ComparedDraft extends Draft {
  preview: TrainingPreview | null;
  reason: string | null;
  rights: { hosted: boolean; weights: boolean } | null;
  available: boolean;
  /** A custom design's deployed footprint and operating forecast. */
  design: { residentMU: number; servingWorkBps: number; metrics: AISystemMetrics } | null;
}

function retentionLabel(options: TrainingOptions): string {
  if (options.curriculum) return `${options.curriculum.tracks.map(track => LABELS[track.domain]).join(' + ')} · ${options.curriculum.shareBps / 100}% replay`;
  if (options.replay) return `${LABELS[options.replay.domain]} · ${options.replay.shareBps / 100}% replay`;
  return 'Ordinary updates';
}
const planName = (options: TrainingOptions) => options.modelDesign ? options.modelDesign.name || 'Custom design'
  : TRAINING_RECIPES.find(recipe => recipe.id === (options.recipeId ?? CONTENT.firstTraining.id))?.name ?? 'Training';

function compareDraft(game: GameState, draft: Draft): ComparedDraft {
  const { options } = draft;
  const packetIds = options.packetIds?.length ? options.packetIds : [options.packetId];
  const retainedCorpora = options.curriculum?.tracks.map(track => track.packetIds) ?? (options.replay ? [options.replay.packetIds] : []);
  const allIds = [...packetIds, ...retainedCorpora.flat()];
  const base = game.slices.models.versions[options.baseModelId];
  const teacher = options.teacherModelId ? game.slices.models.versions[options.teacherModelId] : undefined;
  const available = !!base && base.companyId === game.playerCompanyId
    && allIds.every(id => !!game.slices.data.packets[id]) && (!options.teacherModelId || !!teacher);
  if (!available) return { ...draft, preview: null, reason: 'This plan uses a model or dataset that is no longer available.', rights: null, available: false, design: null };
  const preview = getTrainingPreview(game, game.playerCompanyId, options, CONTENT);
  const admission = previewCommand(game, { kind: 'start_training', ...options }, CONTENT);
  const rights = [inheritedModelRights(game, base.id, CONTENT), preview.corpus.rights,
    ...retainedCorpora.map(ids => getCorpusEvidence(game, game.playerCompanyId, ids).rights),
    ...(teacher ? [inheritedModelRights(game, teacher.id, CONTENT)] : [])];
  const retentionReady = (!options.replay || !!preview.replay) && (!options.curriculum || !!preview.curriculum);
  let design: ComparedDraft['design'] = null;
  if (options.modelDesign) {
    const spec = withCurrentStudioTrainingDesign(options.modelDesign);
    const forecast = getModelDesignForecast(game, game.playerCompanyId, base.id, packetIds, spec);
    const earned = preview.corpus.distinctUnits > 0 ? { capabilityBps: preview.capabilityRange.minimum, advancedCapabilities: preview.advancedCapabilityRange?.minimum, reliabilityBps: preview.reliabilityRange.minimum } : undefined;
    design = { residentMU: forecast.residentMU, servingWorkBps: forecast.servingWorkBps, metrics: getAISystemMetrics(getAISystemForecastModel(spec, forecast, earned)) };
  }
  return { ...draft, preview: retentionReady ? preview : null, available: true, reason: admission.reason?.message ?? preview.reason?.message ?? null, design,
    rights: retainedCorpora.some(ids => !ids.length) ? null : { hosted: rights.every(item => item.hosted), weights: rights.every(item => item.weights) } };
}

/** Captured plans side by side in one table, each with its details as an expandable row.
 * Captured plans are kept only while this lab is open; they never change the campaign. */
export function TrainingExperimentsPanel({ game, choices, canAct, onUse }: {
  game: GameState;
  choices: TrainingOptions | null;
  canAct: boolean;
  onUse: (options: TrainingOptions) => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const nextId = useRef(1);
  const currentKey = choices ? canonicalStateHash(choices) : null;
  const alreadyCaptured = drafts.some(draft => draft.key === currentKey);
  const comparisons = useMemo(() => drafts.map(draft => compareDraft(game, draft)), [game, drafts]);
  const capture = () => {
    if (!choices || drafts.length >= 3 || alreadyCaptured) return;
    setDrafts([...drafts, { id: nextId.current++, key: canonicalStateHash(choices), options: structuredClone(choices) }]);
  };
  const anyDesign = comparisons.some(draft => draft.design);
  const row = (label: string, value: (draft: ComparedDraft) => ReactNode, note?: string) => <tr key={label}><th scope="row">{label}{note && <small>{note}</small>}</th>{comparisons.map(draft => <td key={draft.id}>{value(draft)}</td>)}</tr>;
  const design = (value: (metrics: NonNullable<ComparedDraft['design']>) => string) => (draft: ComparedDraft) => draft.design ? value(draft.design) : '—';
  return <section className="training-experiment-workspace" aria-label="Compare plans">
    <p className="small-note">Compare up to three plans without spending resources. Change the draft to add another; captured plans stay until this lab is closed or reloaded.</p>
    <button type="button" onClick={capture} disabled={!choices || drafts.length >= 3 || alreadyCaptured}>Add current plan</button>
    {alreadyCaptured && <p className="small-note">This plan is already in the comparison. Change a training choice to add another.</p>}
    {drafts.length >= 3 && <p className="small-note">Remove a plan below to make room for another.</p>}
    {comparisons.length > 0 && <>
      <div className="table-scroll"><table className="compact-table"><caption>Compared plans · current estimates</caption>
        <thead><tr><th scope="col">Measure</th>{comparisons.map(draft => <th key={draft.id} scope="col">Plan {draft.id}<small>{planName(draft.options)}</small></th>)}</tr></thead>
        <tbody>
          {(Object.keys(LABELS) as CapabilityDomain[]).map(domain => row(LABELS[domain], draft => draft.preview ? range(draft.preview.capabilityRange.minimum[domain], draft.preview.capabilityRange.maximum[domain]) : '—'))}
          {anyDesign && ADVANCED.map(([domain, label]) => row(label, draft => draft.preview?.advancedCapabilityRange ? range(draft.preview.advancedCapabilityRange.minimum[domain], draft.preview.advancedCapabilityRange.maximum[domain]) : '—'))}
          {row('Reliability', draft => draft.preview ? range(draft.preview.reliabilityRange.minimum, draft.preview.reliabilityRange.maximum) : '—')}
          {row('Ready to start', draft => draft.reason ? 'Blocked · see plan' : 'Ready')}
          {row('Update work', draft => draft.preview ? `${formatUnits(draft.preview.workCUw)} CUw` : '—')}
          {row('Checkpoint work', draft => draft.preview ? `${formatUnits(draft.preview.checkpointOverheadWork)} CUw` : '—')}
          {row('Connected memory needed', draft => draft.preview ? `${formatUnits(draft.preview.memoryMU)} MU` : '—')}
          {row('Research preparation', draft => draft.preview ? `${formatWorkPoints(draft.preview.preparationStaff)} points` : '—')}
          {row('Recipe fee', draft => draft.preview ? formatMoney(draft.preview.feeCents) : '—')}
          {anyDesign && <>
            {row('Deployed memory', design(item => formatUnits(item.residentMU) + ' MU'), 'Lower uses fewer resources')}
            {row('Serving multiplier', design(item => (item.servingWorkBps / 10000).toFixed(2) + '×'), 'Relative to each family’s reference')}
            {row('Serving / 1,000 standard requests', design(item => item.metrics.servingCUwPer1000.toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' CUw'))}
            {row('Memory per account', design(item => formatUnits(item.metrics.sessionMemoryMU) + ' MU'))}
            {row('Case retention', design(item => percent(item.metrics.retentionBps)))}
            {row('Verified completion', design(item => percent(item.metrics.verifiedCompletionBps)))}
            {row('Relative latency', design(item => (item.metrics.latencyBps / 10000).toFixed(2) + '×'))}
          </>}
          {row('Hosted use', draft => draft.rights ? draft.rights.hosted ? 'Allowed' : 'Unavailable' : '—')}
          {row('Weight distribution', draft => draft.rights ? draft.rights.weights ? 'Allowed' : 'Unavailable' : '—')}
        </tbody>
      </table></div>
      <p className="small-note">Forecast only, under current lab conditions with each plan’s own starting model and data. Work measures training progress; physical GPU use depends on hardware. Rent, salaries, facilities, teacher generation and later tests cost extra.</p>
      {comparisons.map(selected => <details key={selected.id} className="develop-disclosure training-experiment-plan">
        <summary><span>Plan {selected.id} · {planName(selected.options)}</span><small>{retentionLabel(selected.options)}</small></summary>
        <div className="develop-disclosure-body">
          {selected.reason && <p className="bottleneck" role="status">{selected.reason}</p>}
          <p className="small-note">Base: {game.slices.models.versions[selected.options.baseModelId]?.name ?? 'Unavailable model'}. Primary data: {(selected.options.packetIds?.length ? selected.options.packetIds : [selected.options.packetId]).map(packetId => game.slices.data.packets[packetId]?.name ?? 'Unavailable dataset').join('; ')}.</p>
          {!selected.options.modelDesign && <p className="small-note">Profile: {selected.options.profile ? TRAINING_PROFILES[selected.options.profile].name : 'Reference opening'}. {selected.options.architecture ? `${selected.options.architecture === 'sparse' ? 'Sparse' : 'Dense'} foundation. ` : ''}{selected.options.asAdapter ? 'Adapter training. ' : ''}{selected.options.automatedCheckpoints ? 'Automated checkpoints included.' : 'Ordinary checkpoint schedule.'}</p>}
          {selected.options.teacherModelId && <p className="small-note">Teacher: {game.slices.models.versions[selected.options.teacherModelId]?.name ?? 'Unavailable model'} · {selected.options.teacherDomain ? LABELS[selected.options.teacherDomain] : 'Choose a transfer domain'}.</p>}
          {selected.preview ? <>
            <Metrics><Metric label="Distinct primary data">{selected.preview.corpus.distinctUnits} units</Metric><Metric label="Broad primary data">{selected.preview.corpus.broadUnits} units</Metric></Metrics>
            {selected.preview.replay && <ReplayReceiptDetails replay={selected.preview.replay} title={`Plan ${selected.id} replay`} embedded />}
            {selected.preview.curriculum && <TrainingCurriculumDetails curriculum={selected.preview.curriculum} title={`Plan ${selected.id} curriculum`} embedded />}
            {selected.preview.notes.map((note, index) => <p className="small-note" key={index}>{note}</p>)}
          </> : <p className="small-note">Resolve this plan’s missing model, data or evidence requirements to inspect its forecast.</p>}
          <div className="guide-actions"><button type="button" disabled={!canAct || !selected.available} onClick={() => onUse(structuredClone(selected.options))}>Use plan {selected.id}</button>
            <button type="button" onClick={() => setDrafts(current => current.filter(item => item.id !== selected.id))}>Remove plan {selected.id}</button></div>
          <p className="small-note">Use plan copies these choices into your draft. It does not start training.</p>
        </div>
      </details>)}
    </>}
  </section>;
}

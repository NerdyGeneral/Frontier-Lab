'use client';

import { useId } from 'react';
import { LockKeyhole } from 'lucide-react';
import type { GameState } from '../contracts/types';
import type { AISystemSpec, AISystemMetrics } from '../contracts/ai-systems';
import { AI_SYSTEM_DEFAULTS, AI_SYSTEM_OPTIONS, AI_SYSTEM_PASS_OPTIONS, AI_SYSTEM_SLOT_OPTIONS } from '../content/ai-systems';
import { CONTENT } from '../content/catalog';
import { getAISystemResearchIds } from '../modules/ai-systems';
import { hasResearch } from '../modules/research';
import { formatUnits } from '../core/math';
import { useStudioTaskActions } from './studio-interaction-context';

const SKILLS = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use', reasoning: 'Reasoning', longContext: 'Long context', multimodal: 'Multimodal' };
const researchName = (id: string) => CONTENT.research.find(item => item.id === id)?.name ?? id;
export const aiSystemName = (spec?: AISystemSpec) => spec ? AI_SYSTEM_OPTIONS.find(item => item.kind === spec.kind)?.name ?? 'AI system' : 'Standard model';
export function aiSystemChoiceSummary(spec: AISystemSpec): string {
  if (spec.kind === 'experts') return `${spec.experts} experts · ${spec.activeExperts} active per request · ${{ uniform: 'Uniform routing', learned: 'Learned routing', balanced: 'Load-balanced routing' }[spec.routing]} · ${SKILLS[spec.specialization]} specialty`;
  if (spec.kind === 'stateful') return `${spec.stateSlots} state slots · ${{ fixed: 'Fixed state', compressed: 'Compressed state', selective: 'Selective recall' }[spec.memory]} · ${spec.repair ? 'Contradiction repair' : 'No contradiction repair'}`;
  return `Up to ${spec.maxPasses} passes · ${spec.search === 'branching' ? 'Branching candidates' : 'One reasoning path'} · ${spec.verifier === 'independent' ? 'Independent verifier' : 'Self-check'} · ${spec.stopping === 'confidence' ? 'Stop when confident' : 'Use the fixed budget'}`;
}

/** Choices only change the training draft. Locked discoveries remain visible and
 * previewable; the authoritative training quote still gates paid work. */
export function AISystemDesigner({ game, value, inherited, trainingBudgetCUw, onChange, onNewFoundation }: {
  game: GameState; value?: AISystemSpec; inherited: boolean;
  trainingBudgetCUw?: number;
  onChange: (value: AISystemSpec | undefined) => void; onNewFoundation: () => void;
}) {
  const id = useId(), actions = useStudioTaskActions();
  const missing = value ? getAISystemResearchIds(value).filter(research => !hasResearch(game, game.playerCompanyId, research)) : [];
  const optionLabel = (name: string, research?: string) => name + (research && !hasResearch(game, game.playerCompanyId, research) ? ' · research needed' : '');
  const budgetContext = trainingBudgetCUw === undefined ? 'Training uses the selected fixed budget.' : 'Training stays at ' + formatUnits(trainingBudgetCUw) + ' CUw.';
  const description = value?.kind === 'experts' ? budgetContext + ' Specialists trade breadth for focus. All expert weights remain in memory; routing and active experts change serving work. Check Budget and Data mix when learned scores fall.'
    : value?.kind === 'stateful' ? (value.stateSlots === 16 ? 'The 128-fact test can overwhelm 16 slots; a standard model may retain more. ' : 'More slots can retain more of the 128-fact test but need more account memory and evidence. ') + budgetContext + ' Check Budget and Data mix for stronger learned skills.'
      : value?.kind === 'adaptive' ? budgetContext + ' Extra passes can improve verified completion but lower learned scores, while raising serving work and latency; check Budget and Data mix for training and matching evidence.'
        : 'One direct pass, with no additional operating stages.';
  return <section className="model-design-section ai-system-designer ai-system-designer-compact" aria-label={inherited ? 'Inherited operating design' : 'Operating design'}>
    <div className="ai-system-options" role="group" aria-label="AI operating design">
      <button type="button" aria-pressed={!value} aria-describedby={!value ? id + '-selected-description' : undefined} disabled={inherited} onClick={() => onChange(undefined)}><strong>Standard model</strong></button>
      {AI_SYSTEM_OPTIONS.map(option => {
        const locked = !hasResearch(game, game.playerCompanyId, option.researchId);
        return <button type="button" key={option.kind} aria-pressed={value?.kind === option.kind} disabled={inherited} data-locked={locked}
          aria-describedby={value?.kind === option.kind ? id + '-selected-description' : undefined} title={option.description + (locked ? ' Unlock: ' + researchName(option.researchId) : '')}
          onClick={() => onChange(structuredClone(AI_SYSTEM_DEFAULTS[option.kind]))}>
          <strong>{option.name}{locked && <LockKeyhole size={13} aria-label="Research needed" />}</strong>
        </button>;
      })}
    </div>
    <p id={id + '-selected-description'} className="model-design-help ai-system-selected-description">{description}</p>
    {inherited && <p className="ai-system-inherited">This version keeps its operating design when you improve it. <button type="button" className="training-text-action" onClick={onNewFoundation}>Design a new foundation</button> to choose another system.</p>}
    {value?.kind === 'experts' && <fieldset className="ai-system-controls" disabled={inherited}><legend className="visually-hidden">Expert network controls</legend>
      <label htmlFor={id + '-experts'}>Expert count<select id={id + '-experts'} aria-describedby={id + '-experts-help'} value={value.experts} onChange={event => onChange({ ...value, experts: Number(event.target.value) as 4 | 8 | 16 })}>
        <option value={4}>4 experts</option><option value={8}>{optionLabel('8 experts', 'A4')}</option><option value={16}>{optionLabel('16 experts', 'A4')}</option>
      </select><small id={id + '-experts-help'} hidden>More specialists increase the full memory footprint.</small></label>
      <label htmlFor={id + '-active'}>Experts used per request<select id={id + '-active'} aria-describedby={id + '-active-help'} value={value.activeExperts} onChange={event => onChange({ ...value, activeExperts: Number(event.target.value) as 1 | 2 | 4 })}>
        <option value={1}>1 expert</option><option value={2}>2 experts</option><option value={4}>{optionLabel('4 experts', 'A4')}</option>
      </select><small id={id + '-active-help'} hidden>Activating more experts uses more compute for each answer.</small></label>
      <label htmlFor={id + '-routing'}>Expert routing<select id={id + '-routing'} aria-describedby={id + '-routing-help'} value={value.routing} onChange={event => onChange({ ...value, routing: event.target.value as typeof value.routing })}>
        <option value="uniform">Uniform</option><option value="learned">{optionLabel('Learned routing', 'A2')}</option><option value="balanced">{optionLabel('Load-balanced routing', 'A3')}</option>
      </select><small id={id + '-routing-help'} hidden>Route requests to the right experts and reduce uneven loads.</small></label>
      <label htmlFor={id + '-specialization'}>Expert specialization<select id={id + '-specialization'} aria-describedby={id + '-specialization-help'} value={value.specialization} onChange={event => onChange({ ...value, specialization: event.target.value as typeof value.specialization })}>
        {Object.entries(SKILLS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select><small id={id + '-specialization-help'} hidden>Choose the skill your specialists concentrate on.</small></label>
    </fieldset>}
    {value?.kind === 'stateful' && <fieldset className="ai-system-controls" disabled={inherited}><legend className="visually-hidden">Persistent-state controls</legend>
      <label htmlFor={id + '-slots'}>Memory slots<select id={id + '-slots'} aria-describedby={id + '-slots-help'} value={value.stateSlots} onChange={event => onChange({ ...value, stateSlots: Number(event.target.value) as typeof value.stateSlots })}>
        {AI_SYSTEM_SLOT_OPTIONS.map(option => <option key={option.value} value={option.value}>{optionLabel(option.label, option.researchId)}</option>)}
      </select><small id={id + '-slots-help'} hidden>{value.stateSlots === 16 ? 'The 128-fact test can overwhelm 16 slots; a standard model may retain more.' : 'More slots can retain more of the 128-fact test, but need more account memory and evidence.'}</small></label>
      <label htmlFor={id + '-memory'}>Memory management<select id={id + '-memory'} aria-describedby={id + '-memory-help'} value={value.memory} onChange={event => onChange({ ...value, memory: event.target.value as typeof value.memory })}>
        <option value="fixed">Fixed state</option><option value="compressed">{optionLabel('Compressed state', 'A6')}</option><option value="selective">{optionLabel('Selective recall', 'A7')}</option>
      </select><small id={id + '-memory-help'} hidden>Compression saves memory but can lose detail; selective recall favors useful facts.</small></label>
      <label htmlFor={id + '-repair'}>Conflicting memories<select id={id + '-repair'} aria-describedby={id + '-repair-help'} value={value.repair ? 'repair' : 'keep'} onChange={event => onChange({ ...value, repair: event.target.value === 'repair' })}>
        <option value="keep">Keep the current state</option><option value="repair">{optionLabel('Repair contradictions', 'A8')}</option>
      </select><small id={id + '-repair-help'} hidden>Repair uses additional work to reconcile conflicting updates.</small></label>
    </fieldset>}
    {value?.kind === 'adaptive' && <fieldset className="ai-system-controls" disabled={inherited}><legend className="visually-hidden">Adaptive reasoning controls</legend>
      <label htmlFor={id + '-passes'}>Maximum reasoning passes<select id={id + '-passes'} aria-describedby={id + '-passes-help'} value={value.maxPasses} onChange={event => onChange({ ...value, maxPasses: Number(event.target.value) as typeof value.maxPasses })}>
        {AI_SYSTEM_PASS_OPTIONS.map(option => <option key={option.value} value={option.value}>{optionLabel(option.value + ' passes', option.researchId)}</option>)}
      </select><small id={id + '-passes-help'} hidden>More attempts target verified completion. At a fixed training budget, learned scores can fall.</small></label>
      <label htmlFor={id + '-search'}>Candidate search<select id={id + '-search'} aria-describedby={id + '-search-help'} value={value.search} onChange={event => onChange({ ...value, search: event.target.value as typeof value.search })}>
        <option value="single">One reasoning path</option><option value="branching">{optionLabel('Branching candidates', 'A10')}</option>
      </select><small id={id + '-search-help'} hidden>More alternatives need extra training and serving work; results depend on trained reasoning.</small></label>
      <label htmlFor={id + '-verifier'}>Answer checking<select id={id + '-verifier'} aria-describedby={id + '-verifier-help'} value={value.verifier} onChange={event => onChange({ ...value, verifier: event.target.value as typeof value.verifier })}>
        <option value="self">Self-check</option><option value="independent">{optionLabel('Independent verifier', 'A11')}</option>
      </select><small id={id + '-verifier-help'} hidden>Independent checking can improve verified completion, but needs extra evidence and model memory.</small></label>
      <label htmlFor={id + '-stopping'}>Stopping rule<select id={id + '-stopping'} aria-describedby={id + '-stopping-help'} value={value.stopping} onChange={event => onChange({ ...value, stopping: event.target.value as typeof value.stopping })}>
        <option value="fixed">Use the fixed budget</option><option value="confidence">{optionLabel('Stop when confident', 'A12')}</option>
      </select><small id={id + '-stopping-help'} hidden>Early stopping lowers expected work and latency with a completion tradeoff.</small></label>
    </fieldset>}
    {missing.length > 0 && <div className="ai-system-research-needed"><strong>Research needed for these choices</strong><ul>{missing.map(research => <li key={research}>
      {actions?.openResearch ? <button type="button" className="training-text-action" onClick={() => actions.openResearch?.(research)}>{researchName(research)}</button> : <a href="#research">{researchName(research)}</a>}
    </li>)}</ul></div>}
  </section>;
}

export function AISystemMetricsView({ metrics, label = 'Operating forecast' }: { metrics: AISystemMetrics; label?: string }) {
  return <section className="ai-system-metrics" aria-label={label}><h4>{label}</h4><dl>
    <div><dt>Serving work / 1,000 requests<small>500 input + 100 output tokens each</small></dt><dd>{metrics.servingCUwPer1000.toLocaleString('en-US', { maximumFractionDigits: 4 })} CUw</dd></div>
    <div><dt>Model memory</dt><dd>{formatUnits(metrics.residentMU)} MU</dd></div>
    <div><dt>Memory per account</dt><dd>{formatUnits(metrics.sessionMemoryMU)} MU</dd></div>
    <div><dt>Case retention · 128 facts</dt><dd>{(metrics.retentionBps / 100).toFixed(1)}%</dd></div>
    <div><dt>Verified-workload completion</dt><dd>{(metrics.verifiedCompletionBps / 100).toFixed(1)}%</dd></div>
    <div><dt>Relative latency</dt><dd>{(metrics.latencyBps / 10000).toFixed(2)}×</dd></div>
    {metrics.kind === 'experts' && <><div><dt>Active parameters per request</dt><dd>{(metrics.activeParameterMillions / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 })}B</dd></div><div><dt>Expert routing quality</dt><dd>{(metrics.routingQualityBps / 100).toFixed(1)}%</dd></div></>}
    {metrics.kind === 'stateful' && <div><dt>Retained state capacity</dt><dd>{metrics.stateCapacity} facts</dd></div>}
  </dl><p className="model-design-help">These are projections for their named workloads. Run a paid systems challenge on the finished model to earn evidence.</p></section>;
}

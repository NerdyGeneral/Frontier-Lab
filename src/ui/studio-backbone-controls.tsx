'use client';

import { useId, useMemo, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import type { GameState } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { DesignDomain, ModelDesignSpec } from '../contracts/model-design';
import { CONTENT } from '../content/catalog';
import { BACKBONES, HYBRID_RULES } from '../content/training-studio-architecture';
import { hasResearch, researchEvidenceGate } from '../modules/research';
import { withBackbone } from '../modules/studio-architecture';
import { studioExperimentStatus } from '../modules/experimental-models';
import { getBackboneComparison, type BackboneComparisonRow } from '../modules/training-insights';
import { formatMoney, formatUnits } from '../core/math';
import { DESIGN_SKILL_NAMES } from './model-design-insights';
import { ScoreBars, SkillViewSwitch } from './model-development-charts';
import { backboneName } from './training-insight-views';

/* The Architecture layer's backbone choice (docs/MODEL_AND_AI_DESIGN.md sections 4.1 and 14.3): a
 * short card per backbone saying what it is good for, what it costs and what it cannot do, the
 * hybrid's attention dial, and in the advanced view the same design compared on every backbone.
 * Locked backbones stay visible with the research they need. It edits the draft only. */

const researchName = (id: string) => CONTENT.research.find(item => item.id === id)?.name ?? id;
const points = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
const times = (bps: number) => (bps / 10000).toFixed(2) + '×';
const serving = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 4 });

/** Backbone cards and the hybrid dial. */
export function BackboneChoices({ game, value, inherited = false, advanced, compare = true, baseModelId, packetIds, onChange }: {
  game: GameState; value: ModelDesignSpec; inherited?: boolean; advanced: boolean; compare?: boolean; baseModelId: string; packetIds: readonly string[]; onChange: (next: ModelDesignSpec) => void;
}) {
  const id = useId(), current = value.architecture.backbone, owner = game.playerCompanyId;
  const known = (researchId: string | null) => !researchId || hasResearch(game, owner, researchId);
  return <div className="studio-backbones" role="group" aria-labelledby={`${id}-label`}>
    <div className="model-customization-label"><h5 id={`${id}-label`}>Backbone</h5><span>{inherited ? 'Inherited from starting model' : backboneName(value.architecture)}</span></div>
    <p className="model-design-help">What the network is built from. Each backbone is cheap at something, weak at something, and has one thing only it can do. It is fixed for every later version of the model.</p>
    <div className="studio-backbone-cards">
      {BACKBONES.map(item => {
        const locked = !known(item.researchId), selected = current === item.id;
        const gate = locked && item.researchId ? researchEvidenceGate(game, owner, item.researchId) : null;
        const experiment = item.id === 'neuro-symbolic' ? studioExperimentStatus(game, owner, 'T5') : null;
        const prototype = experiment === 'prototype' || experiment === 'failed';
        return <button key={item.id} type="button" className="studio-backbone-card" aria-pressed={selected} data-locked={locked} disabled={inherited && !selected}
          aria-label={item.name + (prototype ? ', prototype' : '') + (locked ? ' · Requires ' + researchName(item.researchId!) : '')} onClick={() => !inherited && onChange(withBackbone(value, item.id))}>
          <span className="studio-backbone-name"><strong>{item.name}</strong>{experiment && <span className="studio-tag">{prototype ? 'Prototype' : experiment === 'proven' ? 'Proven' : 'Experimental'}</span>}{locked && <LockKeyhole size={13} aria-hidden="true" />}</span>
          <span className="studio-backbone-summary">{item.summary}</span>
          <span className="studio-backbone-facts">
            <span><b>Good for</b> {item.identity.goodFor}</span>
            <span><b>Costs</b> {item.identity.costs}</span>
            <span><b>Cannot</b> {item.identity.cannot}</span>
            {advanced && <span><b>Only it</b> {item.identity.onlyIt}</span>}
            {advanced && <span><b>Suits</b> {item.identity.suits}</span>}
          </span>
          {locked && <small className="studio-backbone-lock">Research needed: {researchName(item.researchId!)}{gate ? '. ' + gate : ''}</small>}
          {prototype && <small className="studio-backbone-lock">Prove this design in a trial before customers use it.</small>}
        </button>;
      })}
    </div>
    {current === 'hybrid' && <HybridDial value={value} inherited={inherited} onChange={onChange} />}
    {advanced && compare && !inherited && value.mode === 'foundation' && <BackboneComparison game={game} value={value} baseModelId={baseModelId} packetIds={packetIds} />}
  </div>;
}

/** How much of a hybrid's network keeps attention: 10% to 90% in 5% steps. */
export function HybridDial({ value, inherited = false, onChange }: { value: ModelDesignSpec; inherited?: boolean; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), share = value.architecture.attentionShareBps;
  const set = (next: number) => onChange(withBackbone(value, 'hybrid', Math.max(HYBRID_RULES.minAttentionShareBps, Math.min(HYBRID_RULES.maxAttentionShareBps, next))));
  return <div className="model-customization-group studio-hybrid-dial" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`}>
    <div className="model-customization-label"><h5 id={`${id}-label`}>Attention share</h5><span>{percent(share)} of layers use attention</span></div>
    <div className="model-customization-options">
      {[1000, 2500, 5000, 9000].map(preset => <button key={preset} type="button" disabled={inherited} aria-pressed={share === preset} onClick={() => set(preset)}>
        <span>{percent(preset)}</span><small>{preset === 1000 ? 'Cheapest' : preset === 2500 ? 'Recall kept' : preset === 5000 ? 'Balanced' : 'Most recall'}</small></button>)}
    </div>
    <label className="studio-dial" htmlFor={`${id}-share`}><span>State-space</span>
      <input id={`${id}-share`} type="range" disabled={inherited} min={HYBRID_RULES.minAttentionShareBps / 100} max={HYBRID_RULES.maxAttentionShareBps / 100} step={HYBRID_RULES.stepBps / 100} value={share / 100}
        aria-valuetext={`${percent(share)} of layers use attention`} onChange={event => set(Math.round(event.target.valueAsNumber / 5) * HYBRID_RULES.stepBps)} /><span>Transformer</span></label>
    <p id={`${id}-help`} className="model-design-help">Less attention is cheaper to train and serve, with longer context at a lower price. From {percent(HYBRID_RULES.recallRecoveredAtBps)} up, documents and confident errors are as good as a transformer’s; below it they slip toward state-space. The setup fee is {percent(HYBRID_RULES.setupFeePremiumBps - 10000)} higher for building two kinds of layer.</p>
  </div>;
}

type Measure = 'skill' | 'serving' | 'memory' | 'training-memory' | 'time' | 'fee' | 'errors';
const MEASURES: readonly { id: Measure; label: string }[] = [
  { id: 'serving', label: 'Serving cost per 1,000 requests' }, { id: 'memory', label: 'Model memory' }, { id: 'training-memory', label: 'Training memory' },
  { id: 'time', label: 'Response time' }, { id: 'fee', label: 'Setup fee' }, { id: 'errors', label: 'Confident errors' },
];
function measureText(row: BackboneComparisonRow, measure: Measure, domain: DesignDomain): string {
  return measure === 'skill' ? points(row.skills[domain] ?? 0) : measure === 'serving' ? serving(row.servingCUwPer1000) + ' CUw'
    : measure === 'memory' ? formatUnits(row.residentMU) + ' MU' : measure === 'training-memory' ? formatUnits(row.trainingMemoryMU) + ' MU'
      : measure === 'time' ? times(row.responseTimeBps) : measure === 'fee' ? formatMoney(row.feeCents) : percent(row.confidentErrorBps);
}
function measureValue(row: BackboneComparisonRow, measure: Measure, domain: DesignDomain): number {
  return measure === 'skill' ? row.skills[domain] ?? 0 : measure === 'serving' ? row.servingCUwPer1000 : measure === 'memory' ? row.residentMU
    : measure === 'training-memory' ? row.trainingMemoryMU : measure === 'time' ? row.responseTimeBps : measure === 'fee' ? row.feeCents : row.confidentErrorBps;
}

/** This design on every backbone, with the planner's own outcome: one measure as bars, or every
 * measure as a table. Skills share the 0–100 scale; costs are drawn against the largest. */
export function BackboneComparison({ game, value, baseModelId, packetIds }: { game: GameState; value: ModelDesignSpec; baseModelId: string; packetIds: readonly string[] }) {
  const id = useId();
  const comparison = useMemo(() => getBackboneComparison(game, game.playerCompanyId, baseModelId, packetIds, value), [game, baseModelId, packetIds, value]);
  const trained = (comparison?.domains ?? []).filter(domain => value.dataMix[domain] > 0);
  const [choice, setChoice] = useState<string>('skill:' + (trained[0] ?? 'conversation'));
  const [display, setDisplay] = useState<'bars' | 'table'>('bars');
  if (!comparison) return null;
  const [kind, domainId] = choice.split(':') as [Measure, DesignDomain | undefined];
  const measure: Measure = kind, domain = (domainId && trained.includes(domainId) ? domainId : trained[0] ?? 'conversation');
  const lowerIsBetter = measure !== 'skill';
  const largest = Math.max(...comparison.rows.map(row => measureValue(row, measure, domain)), 1e-9);
  const best = comparison.rows.reduce((a, b) => (lowerIsBetter ? measureValue(b, measure, domain) < measureValue(a, measure, domain) : measureValue(b, measure, domain) > measureValue(a, measure, domain)) ? b : a);
  const label = measure === 'skill' ? DESIGN_SKILL_NAMES[domain] : MEASURES.find(item => item.id === measure)!.label;
  const rowName = (row: BackboneComparisonRow) => backboneName({ backbone: row.backbone, attentionShareBps: row.attentionShareBps });
  return <section className="studio-backbone-compare" aria-labelledby={`${id}-title`}>
    <div className="model-design-skill-display"><h5 id={`${id}-title`}>This design on each backbone</h5><SkillViewSwitch value={display} onChange={setDisplay} /></div>
    <p className="model-design-help">{comparison.evidence ? 'Expected skills with the selected data, through the same planner that trains the model.' : 'Skill targets before data: choose prepared data to see what each backbone would earn.'} Locked backbones are shown so you can plan research.</p>
    <div hidden={display !== 'bars'}>
      <label className="model-design-detail-choice" htmlFor={`${id}-measure`}>Compare<select id={`${id}-measure`} value={measure === 'skill' ? 'skill:' + domain : measure} onChange={event => setChoice(event.target.value)}>
        {trained.map(item => <option key={item} value={'skill:' + item}>{DESIGN_SKILL_NAMES[item]} (0–100)</option>)}
        {MEASURES.map(item => <option key={item.id} value={item.id}>{item.label} (lower is better)</option>)}
      </select></label>
      <ScoreBars label={`${label} of this design on each backbone`} legend={{ value: measure === 'skill' ? 'Expected score, 0–100' : `Bar length against the largest; lower is better` }}
        rows={comparison.rows.map(row => {
          const amount = measureValue(row, measure, domain);
          return { id: row.backbone, label: rowName(row), note: row.current ? 'This design' : !row.researchId || hasResearch(game, game.playerCompanyId, row.researchId) ? undefined : 'Research needed',
            title: `${rowName(row)}: ${measureText(row, measure, domain)}`, valueBps: measure === 'skill' ? amount : Math.round(amount / largest * 10000),
            values: <strong>{measureText(row, measure, domain)}</strong>, change: row === best ? (lowerIsBetter ? 'Lowest' : 'Highest') : undefined, tone: row === best ? 'gain' as const : undefined };
        })} />
    </div>
    <div className="model-design-skill-table-scroll" hidden={display !== 'table'}><table className="model-design-skill-table studio-backbone-table">
      <caption className="visually-hidden">This design on each backbone: expected skills on a 0–100 scale, serving work per 1,000 standard requests, model and training memory, response time, setup fee and confident errors.</caption>
      <thead><tr><th scope="col">Backbone</th>{trained.map(item => <th key={item} scope="col">{DESIGN_SKILL_NAMES[item]}</th>)}<th scope="col">Serving (CUw / 1,000)</th><th scope="col">Model memory</th><th scope="col">Training memory</th><th scope="col">Response time</th><th scope="col">Setup fee</th><th scope="col">Confident errors</th><th scope="col">Training limit</th></tr></thead>
      <tbody>{comparison.rows.map(row => <tr key={row.backbone} data-current={row.current || undefined}>
        <th scope="row">{rowName(row)}{row.current && <small> · this design</small>}</th>
        {trained.map(item => <td key={item}>{points(row.skills[item] ?? 0)}</td>)}
        <td>{serving(row.servingCUwPer1000)}</td><td>{formatUnits(row.residentMU)} MU</td><td>{formatUnits(row.trainingMemoryMU)} MU</td><td>{times(row.responseTimeBps)}</td>
        <td>{formatMoney(row.feeCents)}</td><td>{percent(row.confidentErrorBps)}</td><td>{row.weeklyCapCUw ? `${row.weeklyCapCUw / U} CUw a week` : 'None'}</td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

'use client';

import { useId, useState, type CSSProperties } from 'react';
import type { GameState, ModelVersion } from '../contracts/types';
import type { DesignDomain, ModelDesignSpec } from '../contracts/model-design';
import { DEFAULT_MODEL_CUSTOMIZATION } from '../content/model-customization';
import { formatMoney, formatUnits } from '../core/math';
import { formatWorkPoints } from '../modules/workforce-points';
import {
  getTrainingRunProgress, getTrainingValue, type DatasetContribution, type DesignChoiceContribution, type RivalBenchmarks, type RunCheck,
  type SkillLimit, type SkillLimitRow, type SkillScores, type TrainingCurve, type TrainingTime,
} from '../modules/training-insights';
import { DESIGN_SKILL_NAMES } from './model-design-insights';
import { customizationOptionName } from './model-design-draft';
import { aiSystemName } from './ai-system-designer';
import { runProfile, runWorkspace } from '../content/training-studio-run';
import { LEARNING_SCHEDULES } from '../content/training-studio-schedule';
import { CHARACTER_STATS } from '../content/training-studio-character';
import { backboneDefinition } from '../modules/studio-architecture';
import { charterName } from '../modules/studio-character';
import { ProgressCurve, ScoreBars, SkillBars, SkillViewSwitch, type ScoreBarRow } from './model-development-charts';

const score = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
const signed = (bps: number) => bps === 0 ? '0' : (bps > 0 ? '+' : '−') + score(Math.abs(bps));
const skillName = (domain: DesignDomain) => DESIGN_SKILL_NAMES[domain];
const weeks = (count: number) => count + (count === 1 ? ' week' : ' weeks');

/** A sub-view chooser for the narrow forecast panel: a plain select, so every view
 * stays reachable at any width. */
export function InsightViewChoice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (value: T) => void;
}) {
  const id = useId();
  return <label className="model-design-detail-choice" htmlFor={id}>{label}<select id={id} value={value} onChange={event => onChange(event.target.value as T)}>
    {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
  </select></label>;
}

const LIMIT_LABELS: Record<SkillLimit, string> = {
  coverage: 'Missing examples', quality: 'Data quality', ceiling: 'Model ceiling', target: 'Training target', 'not-trained': 'Not trained',
};

function limitNote(row: SkillLimitRow) {
  if (row.limit === 'not-trained') return 'Not in this run';
  if (row.limit === 'coverage') return `${formatUnits(row.relevantUnits)} of ${formatUnits(row.requiredUnits)} examples`;
  if (row.limit === 'quality') return `${score(row.qualityBps)}% data quality`;
  if (row.limit === 'target') return `Target ${score(row.targetBps)} of ceiling ${score(row.ceilingBps)}`;
  return `At the ceiling, ${score(row.ceilingBps)}`;
}

/** What holds each skill back: the expected score, what complete data would give,
 * the design ceiling, and the largest remaining limit, in words. */
export function SkillLimitsView({ rows, custom }: { rows: readonly SkillLimitRow[]; custom: boolean }) {
  const trained = rows.filter(row => row.trained);
  const counts = new Map<SkillLimit, number>();
  for (const row of trained) counts.set(row.limit, (counts.get(row.limit) ?? 0) + 1);
  const main = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const headroom = trained.reduce((sum, row) => sum + row.completeDataBps - row.expectedBps, 0);
  return <section className="tiv-view" aria-label="What limits each skill">
    <p className="tiv-lead">{main ? <><strong>{LIMIT_LABELS[main[0]]}</strong> limits {main[1]} of {trained.length} trained {trained.length === 1 ? 'skill' : 'skills'}</>
      : <strong>This plan trains no skill</strong>}{headroom > 0 && <span>Complete data would add {score(headroom)} points in total.</span>}</p>
    <div className="model-design-skill-table-scroll"><table className="model-design-skill-table tiv-table">
      <caption className="visually-hidden">Expected score, score with complete data, design ceiling, matching examples, data quality and main limit for each skill, on a 0–100 scale</caption>
      <thead><tr><th scope="col">Skill</th><th scope="col">Expected</th><th scope="col">Complete data</th><th scope="col">Ceiling</th><th scope="col">Examples</th><th scope="col">Quality</th><th scope="col">Limit</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.domain} data-limit-skill={row.domain} data-limit={row.limit}>
        <th scope="row">{skillName(row.domain)}</th><td>{score(row.expectedBps)}</td><td>{row.trained ? score(row.completeDataBps) : '—'}</td><td>{row.trained ? score(row.ceilingBps) : '—'}</td>
        <td>{score(row.coverageBps)}%</td><td>{row.relevantUnits ? score(row.qualityBps) + '%' : '—'}</td><td>{LIMIT_LABELS[row.limit]}<small>{limitNote(row)}</small></td>
      </tr>)}</tbody>
    </table></div>
    <p className="model-design-help">Complete data means every required example for a skill at full quality. {custom
      ? 'The target comes from the training budget and the skill’s share of the mix; the ceiling comes from model size, research and design choices.'
      : 'This method sets a fixed target for each skill; the model family sets the ceiling.'} Examples count once per source.</p>
  </section>;
}

/** One forecast row: where a skill starts and the expected range after training. */
export interface ForecastSkillRow { id: string; label: string; currentBps: number; minBps: number; maxBps: number }
const percentOf = (bps: number) => Math.max(0, Math.min(10000, bps)) / 100 + '%';
function changeTone(row: ForecastSkillRow) {
  if (row.minBps === row.currentBps && row.maxBps === row.currentBps) return 'flat';
  if (row.minBps >= row.currentBps) return 'gain';
  if (row.maxBps <= row.currentBps) return 'loss';
  return 'mixed';
}

/** The forecast's skills table: per skill the expected score as a bar (start tick,
 * best released rival as a marker), the change against the start, and what limits it.
 * Every number is also written out, so nothing depends on reading a bar. */
export function ForecastSkillTable({ rows, pending, baselineLabel, limits, rivals }: {
  rows: readonly ForecastSkillRow[]; pending: boolean; baselineLabel: string;
  limits?: readonly SkillLimitRow[] | null; rivals?: RivalBenchmarks | null;
}) {
  const rivalFor = (id: string) => rivals?.skills[id as keyof RivalBenchmarks['skills']] ?? null;
  const anyRival = rows.some(row => rivalFor(row.id));
  return <div className="develop-skill-table-wrap">
    <table className="develop-skill-table" data-pending={pending || undefined}>
      <caption className="visually-hidden">Skills after training on a 0–100 scale: {baselineLabel.toLowerCase()} score, expected score, change and the main limit.{anyRival ? ' The marker on each bar is the best released rival model.' : ''}</caption>
      <thead><tr><th scope="col">Skill</th><th scope="col">Expected</th><th scope="col">Change</th><th scope="col">Limited by</th></tr></thead>
      <tbody>{rows.map(row => {
        const rival = rivalFor(row.id), limit = limits?.find(item => item.domain === row.id);
        const low = row.minBps - row.currentBps, high = row.maxBps - row.currentBps;
        const change = low === 0 && high === 0 ? 'No change' : low === high ? signed(low) : signed(low) + ' to ' + signed(high);
        const expected = row.minBps === row.maxBps ? score(row.minBps) : score(row.minBps) + '–' + score(row.maxBps);
        const style = { '--start': percentOf(row.currentBps), '--low': percentOf(pending ? row.currentBps : row.minBps), '--high': percentOf(pending ? row.currentBps : row.maxBps),
          ...(rival ? { '--rival': percentOf(rival.scoreBps) } : {}) } as CSSProperties;
        return <tr key={row.id} data-skill={row.id} data-change={pending ? undefined : changeTone(row)}
          title={rival ? `Best released rival: ${rival.modelName} (${rival.companyName}) at ${score(rival.scoreBps)}` : undefined}>
          <th scope="row">{row.label}</th>
          <td className="develop-skill-expected">
            <span className="develop-skill-values"><span className="visually-hidden">{baselineLabel} </span>{score(row.currentBps)}<span aria-hidden="true"> → </span><span className="visually-hidden">, expected </span><strong>{pending ? '—' : expected}</strong></span>
            <span className="develop-skill-bar" style={style} aria-hidden="true"><i className="develop-skill-fill" /><i className="develop-skill-range" /><i className="develop-skill-start" />{rival && <i className="develop-skill-rival" />}</span>
            {rival && <span className="visually-hidden">Best rival {score(rival.scoreBps)}, {rival.modelName}.</span>}
          </td>
          <td className="develop-skill-change">{pending ? '—' : change}</td>
          <td className="develop-skill-limit">{pending || !limit ? '—' : <>{LIMIT_LABELS[limit.limit]}<small>{limitNote(limit)}</small></>}</td>
        </tr>;
      })}</tbody>
    </table>
    <p className="develop-skill-key" aria-hidden="true"><span><i className="develop-key-start" />{baselineLabel}</span><span><i className="develop-key-expected" />Expected</span>
      {rows.some(row => row.minBps !== row.maxBps) && <span><i className="develop-key-range" />Possible range</span>}{anyRival && <span><i className="develop-key-rival" />Best rival model</span>}</p>
  </div>;
}

/** The forecast's skills: the bar chart by default, with the exact table (change,
 * limit and best rival) one press away. Both stay mounted, so the switch is instant. */
export function ForecastSkills({ rows, pending, baselineLabel, limits, rivals }: {
  rows: readonly ForecastSkillRow[]; pending: boolean; baselineLabel: string;
  limits?: readonly SkillLimitRow[] | null; rivals?: RivalBenchmarks | null;
}) {
  const [display, setDisplay] = useState<'bars' | 'table'>('bars');
  return <div className="develop-forecast-skills">
    <div className="develop-forecast-skills-head"><span>Skills · 0–100</span><SkillViewSwitch value={display} onChange={setDisplay} /></div>
    <div hidden={display !== 'bars'}><SkillBars rows={rows} pending={pending} baselineLabel={baselineLabel}
      label={pending ? 'Skills of the starting model, on a 0–100 scale' : 'Expected skills after training, on a 0–100 scale'} /></div>
    <div hidden={display !== 'table'}><ForecastSkillTable rows={rows} pending={pending} baselineLabel={baselineLabel} limits={limits} rivals={rivals} /></div>
  </div>;
}

/** Every skill at each saved checkpoint and at the finish, in one table. */
export function CheckpointProgressView({ curve }: { curve: TrainingCurve }) {
  const text = (low: number, high: number) => low === high ? score(low) : score(low) + '–' + score(high);
  const points = curve.points.filter(point => point.checkpoint || point.atBps === 10000 || point.atBps === 0);
  const saved = points.filter(point => point.checkpoint && point.atBps < 10000).length;
  return <section className="tiv-view" aria-label="Skills as training progresses">
    <p className="tiv-lead"><strong>{saved} saved {saved === 1 ? 'checkpoint' : 'checkpoints'}</strong><span>before the finished model</span></p>
    <div className="model-design-skill-table-scroll"><table className="model-design-skill-table tiv-table">
      <caption className="visually-hidden">Scores a model saved at each share of the training work would carry, on a 0–100 scale</caption>
      <thead><tr><th scope="col">Work done</th>{curve.domains.map(domain => <th key={domain} scope="col">{skillName(domain)}</th>)}<th scope="col">Reliability</th></tr></thead>
      <tbody>{points.map(point => <tr key={point.atBps}><th scope="row">{point.atBps / 100}%<small>{point.atBps === 10000 ? 'Finished model' : point.checkpoint ? 'Checkpoint' : 'Start'}</small></th>
        {curve.domains.map(domain => <td key={domain}>{text(point.minimum[domain] ?? 0, point.maximum[domain] ?? 0)}</td>)}
        <td>{text(point.reliability.minimum, point.reliability.maximum)}</td></tr>)}</tbody>
    </table></div>
    <p className="model-design-help">Each row is the score a checkpoint saved at that share of the work would carry. Only checkpoints and the finished model are saved as model versions.</p>
  </section>;
}

function changeList(delta: SkillScores, domains: readonly DesignDomain[]) {
  const items = domains.filter(domain => (delta[domain] ?? 0) !== 0).sort((a, b) => Math.abs(delta[b] ?? 0) - Math.abs(delta[a] ?? 0));
  return items.map(domain => `${skillName(domain)} ${signed(delta[domain] ?? 0)}`).join(' · ');
}

/** What each selected dataset adds to the forecast with the others still selected. */
export function DatasetContributionsView({ rows, domains }: { rows: readonly DatasetContribution[]; domains: readonly DesignDomain[] }) {
  const total = (row: DatasetContribution) => domains.reduce((sum, domain) => sum + Math.max(0, row.deltaBps[domain] ?? 0), 0);
  const best = [...rows].sort((a, b) => total(b) - total(a))[0];
  return <section className="tiv-view" aria-label="What each dataset adds">
    <p className="tiv-lead"><strong>{rows.length} {rows.length === 1 ? 'dataset' : 'datasets'}</strong>{best && total(best) > 0 && <span>Largest gain: {best.name} (+{score(total(best))} points)</span>}</p>
    <ul className="tiv-list">{rows.map(row => {
      const changes = changeList(row.deltaBps, domains);
      return <li key={row.packetId}><strong>{row.name}</strong><small>{row.readyUnits.toLocaleString('en-US')} units · {score(row.qualityBps)}% quality</small>
        <span>{changes ? 'Adds ' + changes : 'Adds nothing to these skills while the other selected data is included.'}</span></li>;
    })}</ul>
    <p className="model-design-help">Each line compares the forecast with and without that dataset. A source counts once, from its best-quality copy.</p>
  </section>;
}

const CHOICE_FIELDS = { attention: 'Attention design', precision: 'Weight precision', objective: 'Training focus' } as const;
/** A backbone as players read it, with a hybrid's attention share. */
export const backboneName = (architecture: Pick<ModelDesignSpec['architecture'], 'backbone' | 'attentionShareBps'>) =>
  (backboneDefinition(architecture.backbone)?.name ?? architecture.backbone) + (architecture.backbone === 'hybrid' ? ` (${architecture.attentionShareBps / 100}% attention)` : '');
/** A context window step as players read it. */
export const contextName = (contextK: number) => contextK >= 1024 ? contextK / 1024 + 'M' : contextK + 'K';
/** The caution dial as a signed share, with its direction in words. */
export const cautionText = (cautionBps: number) => cautionBps === 0 ? '0% (balanced)' : `${cautionBps > 0 ? '+' : '−'}${Math.abs(cautionBps) / 100}% (${cautionBps > 0 ? 'more careful' : 'more expressive'})`;

/** What each non-default design choice changes, against the same design without it. */
export function DesignChoicesView({ rows, spec, domains }: { rows: readonly DesignChoiceContribution[]; spec: ModelDesignSpec; domains: readonly DesignDomain[] }) {
  const customization = spec.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
  const stageRow = (kind: string) => spec.curriculum.stages.find(stage => stage.kind === kind);
  const share = (kind: string) => `${(stageRow(kind)?.shareBps ?? 0) / 100}% of the budget`;
  const strength = (kind: string) => `${(stageRow(kind)?.strengthBps ?? 0) / 100}% strength`;
  const name = (row: DesignChoiceContribution) => {
    switch (row.id) {
      case 'system': return aiSystemName(spec.system);
      case 'backbone': return `Backbone: ${backboneName(spec.architecture)} instead of Transformer`;
      case 'sparsity': return `${spec.sparsityBps / 100}% sparsity`;
      case 'contextWindow': return `Context window: ${contextName(spec.architecture.contextK)}`;
      case 'behavior': return `Caution: ${cautionText(spec.character.cautionBps)}`;
      case 'shape': return `Network shape: ${spec.architecture.layers} layers, ${spec.architecture.heads} attention heads`;
      case 'stage-specialise': return `Specialize stage: ${share('specialise')}, ${skillName(stageRow('specialise')?.focus ?? 'coding').toLowerCase()} at ${strength('specialise')}`;
      case 'stage-align': return `Align stage: ${share('align')}`;
      case 'stage-red-team': return `Red-team stage: ${share('red-team')}`;
      case 'stage-replay': return `Replay stage: ${share('replay')} at ${strength('replay')}`;
      case 'stage-reinforce': return `Reinforce stage: ${share('reinforce')}`;
      case 'stage-compress': return `Distil and compress stage: ${share('compress')}`;
      case 'charter': return `Charter: ${charterName(spec.character.charter)}`;
      case 'schedule': return `Learning schedule: ${LEARNING_SCHEDULES[spec.curriculum.schedule].name}`;
      case 'profile': return `Risk profile: ${runProfile(spec.run.profile).name}`;
      case 'workspace': return `Workspace: ${runWorkspace(spec.run.workspace).name}`;
      default: return `${CHOICE_FIELDS[row.id]}: ${customizationOptionName(row.id, customization[row.id])}`;
    }
  };
  return <section className="tiv-view" aria-label="What each design choice changes">
    <p className="tiv-lead"><strong>{rows.length ? `${rows.length} design ${rows.length === 1 ? 'choice' : 'choices'} change this forecast` : 'Default design choices'}</strong></p>
    {rows.length ? <ul className="tiv-list">{rows.map(row => {
      const costs = [
        row.servingCUwPer1000Delta ? `Serving ${row.servingCUwPer1000Delta > 0 ? '+' : '−'}${Math.abs(row.servingCUwPer1000Delta).toLocaleString('en-US', { maximumFractionDigits: 4 })} CUw per 1,000 requests` : '',
        row.residentMUDelta ? `Model memory ${row.residentMUDelta > 0 ? '+' : '−'}${formatUnits(Math.abs(row.residentMUDelta))} MU` : '',
        row.trainingMemoryDelta ? `Training memory ${row.trainingMemoryDelta > 0 ? '+' : '−'}${formatUnits(Math.abs(row.trainingMemoryDelta))} MU` : '',
        row.feeCentsDelta ? `Setup fee ${row.feeCentsDelta > 0 ? '+' : '−'}${formatMoney(Math.abs(row.feeCentsDelta))}` : '',
        row.reliabilityDelta ? `Reliability ${signed(row.reliabilityDelta)}` : '',
        row.confidentErrorDelta ? `Confident errors ${signed(row.confidentErrorDelta)} points` : '',
        row.falseRefusalDelta ? `Unnecessary refusals ${signed(row.falseRefusalDelta)} points` : '',
        row.unsafeComplianceDelta ? `Unsafe answers ${signed(row.unsafeComplianceDelta)} points` : '',
        row.workDelta ? `Training work ${row.workDelta > 0 ? '+' : '−'}${formatUnits(Math.abs(row.workDelta))} CUw` : '',
        row.teacherWorkDelta ? `Teacher work ${row.teacherWorkDelta > 0 ? '+' : '−'}${formatUnits(Math.abs(row.teacherWorkDelta))} serving CUw` : '',
        row.responseTimeDelta ? `Response time ${row.responseTimeDelta > 0 ? '+' : '−'}${Math.abs(row.responseTimeDelta) / 100}% (${row.responseTimeDelta > 0 ? 'slower' : 'faster'})` : '',
      ].filter(Boolean).join(' · ');
      const changes = changeList(row.deltaBps, domains);
      const characterChanges = CHARACTER_STATS.flatMap(({ id, name }) => row.characterDeltaBps?.[id] ? [`${name} ${signed(row.characterDeltaBps[id])}`] : []);
      return <li key={row.id}><strong>{name(row)}</strong><span>{changes ? changes : 'No skill change with this data'}</span>{costs && <small>{costs}</small>}
        {characterChanges.length > 0 && <small>Character · {characterChanges.join(' · ')}</small>}</li>;
    })}</ul> : <p className="model-design-help">This design uses the default backbone, attention, context, precision, focus, network shape, stages, response style and run choices, so there is nothing to compare.</p>}
    <p className="model-design-help">Each line compares this design with the same design using the default for that one choice; a stage is compared with giving its share to broad training. Choices interact, so the lines need not add up.</p>
  </section>;
}

/** One skill across the run, with the saved checkpoints marked. */
export function TrainingCurveView({ curve, nowBps }: { curve: TrainingCurve; nowBps?: number }) {
  const [choice, setChoice] = useState<string>('');
  const [display, setDisplay] = useState<'chart' | 'table'>('chart');
  const options = [...curve.domains.map(domain => ({ id: domain as string, label: skillName(domain) })), { id: 'reliability', label: 'Reliability' }];
  const final = curve.points.at(-1);
  const strongest = final && curve.points[0] ? curve.domains.reduce((best, domain) =>
    (final.minimum[domain] ?? 0) - (curve.points[0].minimum[domain] ?? 0) > (final.minimum[best] ?? 0) - (curve.points[0].minimum[best] ?? 0) ? domain : best, curve.domains[0]) : curve.domains[0];
  const selected = options.some(option => option.id === choice) ? choice : strongest;
  const read = (point: TrainingCurve['points'][number]) => selected === 'reliability' ? point.reliability
    : { minimum: point.minimum[selected as DesignDomain] ?? 0, maximum: point.maximum[selected as DesignDomain] ?? 0 };
  const text = (point: TrainingCurve['points'][number]) => { const value = read(point); return value.minimum === value.maximum ? score(value.minimum) : score(value.minimum) + '–' + score(value.maximum); };
  const label = options.find(option => option.id === selected)?.label ?? '';
  const saved = curve.points.filter(point => point.checkpoint);
  const id = useId();
  return <section className="tiv-view" aria-label="Skills as training progresses">
    <p className="tiv-lead">{saved.map((point, index) => <span key={point.atBps}>{index === saved.length - 1 ? 'Finished' : `Saved at ${point.atBps / 100}%`}: <strong>{text(point)}</strong></span>)}</p>
    <div className="tiv-controls">
      <label htmlFor={id}>Show<select id={id} value={selected} onChange={event => setChoice(event.target.value)}>{options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
      <div className="mdc-view-switch" role="group" aria-label="Show progress as">
        <button type="button" aria-pressed={display === 'chart'} onClick={() => setDisplay('chart')}>Chart</button>
        <button type="button" aria-pressed={display === 'table'} onClick={() => setDisplay('table')}>Table</button>
      </div>
    </div>
    <div hidden={display !== 'chart'}><ProgressCurve label={`${label} from 0 to 100 as training work completes. ${saved.map(point => `${point.atBps / 100}%: ${text(point)}`).join('; ')}.`} nowBps={nowBps}
      points={curve.points.map(point => ({ atBps: point.atBps, minBps: read(point).minimum, maxBps: read(point).maximum, checkpoint: point.checkpoint,
        label: `${point.atBps === 10000 ? 'Finished model' : 'Saved checkpoint at ' + point.atBps / 100 + '%'}: ${label} ${text(point)}` }))} /></div>
    <div className="model-design-skill-table-scroll" hidden={display !== 'table'}><table className="model-design-skill-table tiv-table">
      <caption className="visually-hidden">{label} at each share of the training work</caption>
      <thead><tr><th scope="col">Work done</th><th scope="col">{label}</th><th scope="col">Saved version</th></tr></thead>
      <tbody>{curve.points.map(point => <tr key={point.atBps}><th scope="row">{point.atBps / 100}%</th><td>{text(point)}</td><td>{point.atBps === 10000 ? 'Finished model' : point.checkpoint ? 'Checkpoint' : '—'}</td></tr>)}</tbody>
    </table></div>
    <p className="model-design-help">Each point is the score a checkpoint saved at that share of the work would carry. Only the marked points are saved as model versions.</p>
  </section>;
}

/** Your expected scores beside the strongest released rival model in each skill. */
export function RivalComparisonView({ benchmarks, expected, reliabilityBps }: { benchmarks: RivalBenchmarks; expected: SkillScores; reliabilityBps: number }) {
  if (!benchmarks.models) return <section className="tiv-view" aria-label="Against rival models"><p className="tiv-lead"><strong>No rival model to compare yet</strong></p>
    <p className="model-design-help">Rival scores appear once a rival releases a model behind a public offer.</p></section>;
  const items = [...(['conversation', 'documents', 'coding', 'tools'] as const).map(domain => ({ id: domain as string, label: skillName(domain), yours: expected[domain] ?? 0, rival: benchmarks.skills[domain] })),
    { id: 'reliability', label: 'Reliability', yours: reliabilityBps, rival: benchmarks.reliability }];
  const ahead = items.filter(item => item.rival && item.yours > item.rival.scoreBps).length;
  const rows: ScoreBarRow[] = items.map(item => {
    const gap = item.rival ? item.yours - item.rival.scoreBps : 0;
    return { id: item.id, label: item.label, note: item.rival ? `${item.rival.modelName} · ${item.rival.companyName}` : 'No rival score', valueBps: item.yours, markBps: item.rival?.scoreBps,
      title: `${item.label}: your forecast ${score(item.yours)}${item.rival ? `, best rival ${score(item.rival.scoreBps)} (${item.rival.modelName})` : ''}`,
      values: <><strong>{score(item.yours)}</strong>{item.rival && <> <span className="tiv-vs">vs</span> {score(item.rival.scoreBps)}</>}</>,
      change: !item.rival ? '' : gap === 0 ? 'Level' : gap > 0 ? `${signed(gap)} ahead` : `${signed(gap)} behind`, tone: !item.rival || gap === 0 ? 'flat' : gap > 0 ? 'gain' : 'loss' };
  });
  return <section className="tiv-view" aria-label="Against rival models">
    <p className="tiv-lead"><strong>Ahead in {ahead} of {items.length}</strong><span>against the best released rival model in each measure</span></p>
    <ScoreBars rows={rows} label="Your expected scores and the best rival score, on a 0–100 scale" legend={{ value: 'Your forecast', mark: 'Best rival' }} />
    <p className="model-design-help">Rival scores are the saved scores of models behind rivals’ public offers. Rivals keep training, so these can rise.</p>
  </section>;
}

/** Learning per unit of cost, and how long the run takes. */
export function TrainingValueView({ start, expected, feeCents, workCUw, time, workParts }: { start: SkillScores; expected: SkillScores; feeCents: number; workCUw: number; time: TrainingTime;
  /** A custom run's work, part by part: the budget, the profile's extra work, the workspace's change and checkpoint overhead. */
  workParts?: { budget: number; profile: number; workspace: number; transfer?: number; overTraining?: number; checkpoints: number } }) {
  const value = getTrainingValue(start, expected, feeCents, workCUw);
  const signedUnits = (amount: number) => (amount > 0 ? '+' : '−') + formatUnits(Math.abs(amount));
  return <section className="tiv-view" aria-label="Value and time">
    <p className="tiv-lead"><strong>{value.gainedBps ? `+${score(value.gainedBps)} points` : 'No skill gains'}</strong><span>{value.skillsGained ? `across ${value.skillsGained} ${value.skillsGained === 1 ? 'skill' : 'skills'}` : ''}{value.lostBps ? ` · −${score(value.lostBps)} across ${value.skillsLost} that fall` : ' · no skill falls'}</span></p>
    <dl className="model-design-costs">
      <div><dt>Setup fee per point gained</dt><dd>{value.feePerPointCents === null ? '—' : formatMoney(value.feePerPointCents)}</dd></div>
      <div><dt>Compute per point gained</dt><dd>{value.workPerPoint === null ? '—' : formatUnits(value.workPerPoint)} <span>CUw</span></dd></div>
      <div><dt>At current development share</dt><dd>{time.weeksNow === null ? 'No compute assigned' : weeks(time.weeksNow)} <span>{formatUnits(time.allocatedCU)} CU</span></dd></div>
      <div><dt>With all lab compute</dt><dd>{time.weeksAllCompute === null ? 'No compute' : weeks(time.weeksAllCompute)} <span>{formatUnits(time.totalCU)} CU</span></dd></div>
      {workParts && <div><dt>Training work</dt><dd>{formatUnits(workCUw)} <span>CUw</span></dd></div>}
      {workParts && !!(workParts.profile || workParts.workspace || workParts.transfer || workParts.overTraining || workParts.checkpoints) && <div className="tiv-work-parts"><dt>Of which</dt><dd><span>{formatUnits(workParts.budget)} CUw budget</span>
        {workParts.profile !== 0 && <span>{signedUnits(workParts.profile)} CUw risk profile</span>}
        {workParts.workspace !== 0 && <span>{signedUnits(workParts.workspace)} CUw workspace</span>}
        {!!workParts.transfer && <span>{signedUnits(workParts.transfer)} CUw architecture transfer</span>}
        {!!workParts.overTraining && <span>{signedUnits(workParts.overTraining)} CUw over-training</span>}
        {workParts.checkpoints !== 0 && <span>{signedUnits(workParts.checkpoints)} CUw extra checkpoints</span>}</dd></div>}
    </dl>
    <p className="model-design-help">Points are expected skill points gained over the {Object.keys(start).length > 4 ? 'seven' : 'four'} skills, compared with the starting or reference model; where the forecast is a range, its low end is used. Weeks are nominal GPU time; staff, memory and other projects can add more. A smaller budget or more development compute shortens the run.</p>
  </section>;
}

const CHECK_WORDS: Record<RunCheck['status'], string> = { ok: 'Ready', warning: 'Check', blocked: 'Blocked' };

/** What could hold the run back, each with a status word. */
export function RunChecksView({ checks }: { checks: readonly RunCheck[] }) {
  const problems = checks.filter(check => check.status !== 'ok').length;
  return <section className="tiv-view" aria-label="Run checks">
    <p className="tiv-lead"><strong>{problems ? `${problems} ${problems === 1 ? 'thing' : 'things'} to check` : 'Nothing blocks this run'}</strong></p>
    <ul className="tiv-checks">{checks.map(check => <li key={check.id} data-status={check.status}><strong>{CHECK_WORDS[check.status]}</strong><span>{check.label}</span></li>)}</ul>
  </section>;
}

function scoreRows(domains: readonly DesignDomain[], from: { skills: SkillScores; reliabilityBps: number }, to: { skills: SkillScores; reliabilityBps: number }) {
  return [...domains.map(domain => ({ id: domain as string, label: skillName(domain), currentBps: from.skills[domain] ?? 0, minBps: to.skills[domain] ?? 0, maxBps: to.skills[domain] ?? 0 })),
    { id: 'reliability', label: 'Reliability', currentBps: from.reliabilityBps, minBps: to.reliabilityBps, maxBps: to.reliabilityBps }];
}

/** Live readout of a training run: progress, pace, finish estimate and scores. */
export function TrainingRunProgressView({ game, runId, showBar = true }: { game: GameState; runId: string; showBar?: boolean }) {
  const [view, setView] = useState<'scores' | 'curve'>('scores');
  const progress = getTrainingRunProgress(game, runId);
  if (!progress) return null;
  const run = game.slices.models.trainingRuns[runId];
  const status = progress.stage === 'complete' ? `Finished in Week ${progress.finishWeek}`
    : run.status === 'paused' ? 'Paused · completed work is kept'
      : progress.stage === 'design' ? `Architecture design: ${formatWorkPoints(progress.preparation.completed)} of ${formatWorkPoints(progress.preparation.required)} Research points`
        : progress.stage === 'teacher' ? run.plan?.modelDesign ? 'The teacher is generating examples before the final stage' : 'The teacher is generating examples before training starts'
          : progress.weeksLeft === null ? 'No training work last week' : `About ${weeks(progress.weeksLeft)} left at last week’s pace · Week ${progress.finishWeek}`;
  return <section className="tiv-view tiv-run" aria-label="Training progress">
    <p className="tiv-lead"><strong>{score(progress.progressBps)}%</strong><span>{status}</span></p>
    {showBar && <progress value={progress.progressBps} max={10000} aria-label="Training work completed" />}
    <dl className="model-design-costs">
      <div><dt>Training work</dt><dd>{formatUnits(progress.completedWork)} / {formatUnits(progress.requiredWork)} <span>CUw</span></dd></div>
      {progress.trainingStage && <div><dt>Training stage</dt><dd>{progress.trainingStage.name} <span>· {progress.trainingStage.index + 1} of {progress.trainingStage.count}</span></dd></div>}
      {progress.runChoices && <div><dt>Run choices</dt><dd>{progress.runChoices}</dd></div>}
      <div><dt>Last week</dt><dd>{formatUnits(progress.lastWeekWork)} <span>CUw</span></dd></div>
      <div><dt>Next saved checkpoint</dt><dd>{progress.nextCheckpoint ? `${progress.nextCheckpoint.atBps / 100}%${progress.nextCheckpoint.weeks !== null ? ' · ' + weeks(progress.nextCheckpoint.weeks) : ''}` : 'None left'}</dd></div>
      <div><dt>Setup fee paid</dt><dd>{progress.setupFeeCents === null ? 'Not in recent ledger' : formatMoney(progress.setupFeeCents)}</dd></div>
      <div><dt>Weeks running</dt><dd>{progress.weeksRunning}</dd></div>
      <div><dt>Saved versions</dt><dd>{progress.savedCheckpoints}</dd></div>
    </dl>
    <InsightViewChoice label="Skills" value={view} onChange={setView} options={[{ id: 'scores', label: 'Now and at the finish' }, { id: 'curve', label: 'Across the run' }]} />
    {view === 'scores' ? <><SkillBars baselineLabel="Now" resultLabel="At finish" rows={scoreRows(progress.domains, progress.now, progress.final)}
      label="Scores a checkpoint would carry now and the scores at the finish, on a 0–100 scale" />
    <p className="model-design-help">“Now” is what a checkpoint saved at this point would score; the bar is the finished model. The finish estimate assumes last week’s pace continues.</p></>
      : <TrainingCurveView curve={progress.curve} nowBps={progress.stage === 'complete' ? undefined : progress.progressBps} />}
  </section>;
}

/** The finished model's training record: what was planned, what it cost and what it gained. */
export function TrainingRecordSummary({ game, model }: { game: GameState; model: ModelVersion }) {
  const run = model.trainingRunId ? game.slices.models.trainingRuns[model.trainingRunId] : undefined;
  const progress = run && run.status === 'complete' && run.outputModelId === model.id ? getTrainingRunProgress(game, run.id) : null;
  if (!run || !progress) return null;
  const actual = { ...model.capabilityBps, ...(model.advancedCapabilities ?? {}) };
  const matches = progress.domains.every(domain => (progress.final.skills[domain] ?? 0) === (actual[domain] ?? 0)) && progress.final.reliabilityBps === model.reliabilityBps;
  const value = getTrainingValue(progress.start.skills, progress.final.skills, progress.setupFeeCents ?? 0, run.requiredWork);
  const overTraining = run.plan?.modelDesign?.studio.overTraining;
  return <section className="tiv-view" aria-label="Training record">
    <p className="tiv-lead"><strong>{value.gainedBps ? `+${score(value.gainedBps)} points` : 'No skill gains'}</strong><span>{value.lostBps ? `−${score(value.lostBps)} lost · ` : ''}{weeks(progress.weeksRunning)} of training · {matches ? 'matches its forecast' : 'differs from its plan'}</span></p>
    <SkillBars rows={scoreRows(progress.domains, progress.start, { skills: actual, reliabilityBps: model.reliabilityBps })} baselineLabel="Before" resultLabel="Finished"
      label="Scores before training and the finished scores, on a 0–100 scale" />
    <dl className="model-design-costs">
      <div><dt>Training work</dt><dd>{formatUnits(run.requiredWork)} <span>CUw</span></dd></div>
      <div><dt>GPU work used</dt><dd>{formatUnits(run.physicalWork)} <span>CUw</span></dd></div>
      <div><dt>Weeks</dt><dd>Week {run.startedWeek} to {run.completedWeek}</dd></div>
      <div><dt>Setup fee</dt><dd>{progress.setupFeeCents === null ? 'Not in recent ledger' : formatMoney(progress.setupFeeCents)}</dd></div>
      {overTraining && <div><dt>Over-training result</dt><dd>{overTraining.resultBps ? `${DESIGN_SKILL_NAMES[overTraining.skill]} gained ${score(overTraining.resultBps)} points of potential` : 'No skill jump'}</dd></div>}
      {value.feePerPointCents !== null && progress.setupFeeCents !== null && <div><dt>Fee per point gained</dt><dd>{formatMoney(value.feePerPointCents)}</dd></div>}
      {value.workPerPoint !== null && <div><dt>Compute per point gained</dt><dd>{formatUnits(value.workPerPoint)} <span>CUw</span></dd></div>}
    </dl>
    <p className="model-design-help">“Before” is the {run.plan?.kind === 'foundation' ? 'new foundation’s starting point' : 'starting model'}. Evaluate the model to measure it on held-out tests.</p>
  </section>;
}

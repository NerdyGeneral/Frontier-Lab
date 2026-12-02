'use client';

import { useId, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { SCORE_SCALE, type GameState, type ModelVersion } from '../contracts/types';
import { getModelDevelopmentRows, type DevelopmentMetricRow } from '../modules/model-development';
import { modelProfileLabel } from './model-profile';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const score = (bps: number) => String(bps / SCORE_SCALE);
const signed = (bps: number) => bps === 0 ? '0' : (bps > 0 ? '+' : '−') + score(Math.abs(bps));
const changeRange = (low: number, high: number) => low === high ? signed(low) : signed(low) + ' to ' + signed(high);
const scoreRange = (row: DevelopmentMetricRow) => row.minBps === row.maxBps ? score(row.minBps) : score(row.minBps) + '–' + score(row.maxBps);
const percent = (bps: number) => (Math.max(0, Math.min(10000, bps)) / SCORE_SCALE) + '%';

function changeTone(row: DevelopmentMetricRow) {
  if (row.minBps === row.currentBps && row.maxBps === row.currentBps) return 'flat';
  if (row.minBps >= row.currentBps) return row.lowerIsBetter ? 'loss' : 'gain';
  if (row.maxBps <= row.currentBps) return row.lowerIsBetter ? 'gain' : 'loss';
  return 'mixed';
}

function SkillPlotRow({ row }: { row: DevelopmentMetricRow }) {
  const low = row.minBps - row.currentBps, high = row.maxBps - row.currentBps;
  const left = Math.min(row.currentBps, row.minBps), right = Math.max(row.currentBps, row.maxBps);
  const style = {
    '--start': percent(row.currentBps), '--low': percent(row.minBps), '--high': percent(row.maxBps),
    '--change-start': percent(left), '--change-width': percent(right - left),
  } as CSSProperties;
  return <li className="mdc-skill-row" data-change={changeTone(row)}>
    <div className="mdc-skill-head">
      <span className="mdc-skill-name">{row.label}{row.lowerIsBetter && <small>Lower is better</small>}</span>
      <span className="mdc-skill-values">
        <span className="visually-hidden">Starting score </span>{score(row.currentBps)}
        <span className="mdc-score-arrow" aria-hidden="true">→</span><span className="visually-hidden">, forecast </span>
        <strong>{scoreRange(row)}</strong>
      </span>
    </div>
    <div className="mdc-score-line">
      <div className="mdc-track" style={style} aria-hidden="true">
        <span className="mdc-current-bar" /><span className="mdc-change-line" />
        <span className="mdc-forecast-range" /><span className="mdc-current-dot" />
      </div>
      <span className="mdc-delta" aria-label={low === 0 && high === 0 ? 'No change' : 'Change ' + changeRange(low, high) + ' points'}>
        {low === 0 && high === 0 ? 'No change' : changeRange(low, high)}
      </span>
    </div>
  </li>;
}

/** One row of a skill bar chart: the bar is the expected score, the tick is where the
 * model starts, and the paler end of the bar is the part training may or may not reach. */
export interface SkillBarRow { id: string; label: string; currentBps: number; minBps: number; maxBps: number; lowerIsBetter?: boolean }

function barTone(row: SkillBarRow) {
  if (row.minBps === row.currentBps && row.maxBps === row.currentBps) return 'flat';
  if (row.minBps >= row.currentBps) return row.lowerIsBetter ? 'loss' : 'gain';
  if (row.maxBps <= row.currentBps) return row.lowerIsBetter ? 'gain' : 'loss';
  return 'mixed';
}

/** Skills on a shared 0–100 scale, one bar each. With `pending` there is no forecast
 * yet, so each bar shows the starting score alone. Every number is also written out
 * beside its bar, so the chart never depends on colour or on reading a length. */
export function SkillBars({ rows, baselineLabel = 'Start', resultLabel = 'Expected', pending = false, label }: {
  rows: readonly SkillBarRow[]; baselineLabel?: string; resultLabel?: string; pending?: boolean; label: string;
}) {
  return <div className="mdc-bars" data-pending={pending || undefined}>
    {!pending && <p className="mdc-bars-key" aria-hidden="true">
      <span><i className="mdc-bars-key-start" />{baselineLabel}</span>
      <span><i className="mdc-bars-key-expected" />{resultLabel}</span>
      {rows.some(row => row.minBps !== row.maxBps) && <span><i className="mdc-bars-key-range" />Possible range</span>}
    </p>}
    <ul className="mdc-bars-list" aria-label={label}>{rows.map(row => {
      const low = row.minBps - row.currentBps, high = row.maxBps - row.currentBps;
      const expected = row.minBps === row.maxBps ? score(row.minBps) : score(row.minBps) + '–' + score(row.maxBps);
      const change = low === 0 && high === 0 ? 'No change' : changeRange(low, high);
      const style = { '--start': percent(row.currentBps), '--low': percent(pending ? row.currentBps : row.minBps), '--high': percent(pending ? row.currentBps : row.maxBps) } as CSSProperties;
      const summary = pending ? row.label + ': ' + score(row.currentBps) + ' out of 100'
        : row.label + ': ' + baselineLabel.toLowerCase() + ' ' + score(row.currentBps) + ', ' + resultLabel.toLowerCase() + ' ' + expected + ' (' + (change === 'No change' ? 'no change' : change) + ')';
      return <li key={row.id} className="mdc-bar-row" data-bar-skill={row.id} data-change={pending ? undefined : barTone(row)} title={summary}>
        <span className="mdc-bar-name">{row.label}{row.lowerIsBetter && <small>Lower is better</small>}</span>
        <span className="mdc-bar-track" style={style} aria-hidden="true">
          <i className="mdc-bar-fill" /><i className="mdc-bar-range" />{!pending && <i className="mdc-bar-start" />}
        </span>
        <span className="mdc-bar-values">
          {pending ? <strong>{score(row.currentBps)}<span className="visually-hidden"> out of 100</span></strong> : <>
            <span className="visually-hidden">{baselineLabel} </span>{score(row.currentBps)}
            <span className="mdc-score-arrow" aria-hidden="true">→</span><span className="visually-hidden">, {resultLabel.toLowerCase()} </span><strong>{expected}</strong>
          </>}
        </span>
        {!pending && <span className="mdc-bar-change"><span className="visually-hidden">Change </span>{change}</span>}
      </li>;
    })}</ul>
  </div>;
}

/** Lets the player switch a skill forecast between bars and the exact table. */
export function SkillViewSwitch({ value, onChange }: { value: 'bars' | 'table'; onChange: (next: 'bars' | 'table') => void }) {
  return <div className="mdc-view-switch" role="group" aria-label="Show skills as">
    <button type="button" aria-pressed={value === 'bars'} onClick={() => onChange('bars')}>Bars</button>
    <button type="button" aria-pressed={value === 'table'} onClick={() => onChange('table')}>Table</button>
  </div>;
}

/** One row of a score bar chart that is not a before/after forecast: the bar is a
 * score, the paler end is what could still be reached, and the tick is a reference
 * such as a rival's score. `values` and `change` carry the same numbers as text. */
export interface ScoreBarRow {
  id: string; label: string; note?: string; title: string;
  valueBps: number; reachBps?: number; markBps?: number;
  values: ReactNode; change?: string; tone?: 'gain' | 'loss' | 'flat' | 'mixed';
}

/** Scores on the shared 0–100 scale with the SkillBars layout and key. Status
 * colour is used only on the written change, never as the only signal. */
export function ScoreBars({ rows, label, legend }: {
  rows: readonly ScoreBarRow[]; label: string; legend?: { value?: string; reach?: string; mark?: string };
}) {
  const reach = rows.some(row => (row.reachBps ?? row.valueBps) > row.valueBps), mark = rows.some(row => row.markBps !== undefined);
  return <div className="mdc-bars mdc-score-bars">
    {legend && <p className="mdc-bars-key" aria-hidden="true">
      {legend.mark && mark && <span><i className="mdc-bars-key-start" />{legend.mark}</span>}
      {legend.value && <span><i className="mdc-bars-key-expected" />{legend.value}</span>}
      {legend.reach && reach && <span><i className="mdc-bars-key-range" />{legend.reach}</span>}
    </p>}
    <ul className="mdc-bars-list" aria-label={label}>{rows.map(row => {
      const high = Math.max(row.valueBps, row.reachBps ?? row.valueBps);
      const style = { '--start': percent(row.markBps ?? 0), '--low': percent(row.valueBps), '--high': percent(high) } as CSSProperties;
      return <li key={row.id} className="mdc-bar-row" data-bar-skill={row.id} data-change={row.tone} title={row.title}>
        <span className="mdc-bar-name">{row.label}{row.note && <small>{row.note}</small>}</span>
        <span className="mdc-bar-track" style={style} aria-hidden="true">
          <i className="mdc-bar-fill" /><i className="mdc-bar-range" />{row.markBps !== undefined && <i className="mdc-bar-start" />}
        </span>
        <span className="mdc-bar-values">{row.values}</span>
        <span className="mdc-bar-change">{row.change ?? ''}</span>
      </li>;
    })}</ul>
  </div>;
}

export interface CurvePoint { atBps: number; minBps: number; maxBps: number; checkpoint: boolean; label: string }

/** One score across the share of training work completed, 0–100 on both axes.
 * Saved checkpoints are the larger dots; `nowBps` marks the current progress. */
export function ProgressCurve({ points, label, nowBps }: { points: readonly CurvePoint[]; label: string; nowBps?: number }) {
  const x = (bps: number) => bps / 100, y = (bps: number) => 100 - bps / SCORE_SCALE;
  const low = points.map(point => x(point.atBps) + ',' + y(point.minBps)).join(' ');
  const high = points.map(point => x(point.atBps) + ',' + y(point.maxBps)).join(' ');
  const range = points.some(point => point.maxBps !== point.minBps);
  return <div className="mdc-history-graph mdc-curve" role="img" aria-label={label}>
    <div className="mdc-axis-y" aria-hidden="true"><span>100</span><span>50</span><span>0</span></div>
    <div className="mdc-history-grid">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true">
        {range && <polygon points={high + ' ' + [...points].reverse().map(point => x(point.atBps) + ',' + y(point.minBps)).join(' ')} className="mdc-history-fill" />}
        <polyline points={low} className="mdc-history-stroke" vectorEffect="non-scaling-stroke" />
        {range && <polyline points={high} className="mdc-curve-high" vectorEffect="non-scaling-stroke" />}
        {nowBps !== undefined && <line x1={x(nowBps)} x2={x(nowBps)} y1="0" y2="100" className="mdc-curve-now" vectorEffect="non-scaling-stroke" />}
      </svg>
      {points.filter(point => point.checkpoint).map(point => <span key={point.atBps} className="mdc-history-point mdc-curve-checkpoint" title={point.label}
        style={{ left: x(point.atBps) + '%', top: y(point.minBps) + '%' }} />)}
    </div>
    <div className="mdc-axis-x" aria-hidden="true"><span>0% of work</span><span>100%</span></div>
  </div>;
}

export function TrainingForecastChart({ rows, baselineLabel = 'Starting score', compact = false }: {
  rows: readonly DevelopmentMetricRow[];
  baselineLabel?: string;
  compact?: boolean;
}) {
  const title = useId();
  const [view, setView] = useState<'bars' | 'table'>('bars');
  return <section className={'mdc-figure mdc-forecast' + (compact ? ' mdc-compact-forecast' : '')} aria-labelledby={title}>
    <header className="mdc-chart-head"><h3 id={title}>Expected skill changes</h3><span className="mdc-units">0–100</span>{compact && rows.length > 0 && <SkillViewSwitch value={view} onChange={setView} />}</header>
    {rows.length ? compact ? <><div hidden={view !== 'bars'}><SkillBars rows={rows} baselineLabel={baselineLabel} label={baselineLabel + ' and expected skills after training, on a 0–100 scale'} /></div><table className="mdc-forecast-table" hidden={view !== 'table'}><caption className="visually-hidden">{baselineLabel} and expected skills after training, on a 0–100 scale.</caption>
      <thead><tr><th scope="col">Skill</th><th scope="col">Start</th><th scope="col">Expected</th><th scope="col">Change</th></tr></thead>
      <tbody>{rows.map(row => { const low = row.minBps - row.currentBps, high = row.maxBps - row.currentBps; return <tr key={row.id} className="mdc-skill-row" data-change={changeTone(row)}>
        <th scope="row">{row.label}{row.lowerIsBetter && <small>Lower is better</small>}</th><td>{score(row.currentBps)}</td><td><strong>{scoreRange(row)}</strong></td><td className="mdc-delta">{low === 0 && high === 0 ? 'No change' : changeRange(low, high)}</td>
      </tr>; })}</tbody>
    </table></> : <>
      <div className="mdc-legend" aria-hidden="true">
        <span><i className="mdc-key-start" />{baselineLabel}</span>
        <span><i className="mdc-key-range" />Forecast range</span>
      </div>
      <ul className="mdc-score-list">{rows.map(row => <SkillPlotRow row={row} key={row.id} />)}</ul>
    </> : <p className="mdc-caption">Choose an available method and prepared data to see a forecast.</p>}
  </section>;
}

function SavedScoreBars({ rows, modelName }: { rows: readonly DevelopmentMetricRow[]; modelName: string }) {
  return <dl className="mdc-baseline-scores" aria-label={'Saved scores for ' + modelName}>
    {rows.map(item => <div key={item.id}>
      <dt>{item.label}</dt>
      <dd>
        <span className="mdc-baseline-track" aria-hidden="true"><i style={{ width: percent(item.minBps) }} /></span>
        <strong>{score(item.minBps)}<span className="visually-hidden"> out of 100</span></strong>
      </dd>
    </div>)}
  </dl>;
}

export function TrainingBaselineChart({ model }: { model: ModelVersion }) {
  const id = useId();
  return <section className="mdc-figure" aria-labelledby={id}>
    <header className="mdc-chart-head"><h3 id={id}>Starting scores</h3><span className="mdc-units">0–100</span></header>
    <SavedScoreBars rows={getModelDevelopmentRows(model, model)} modelName={model.name} />
  </section>;
}

/** A foundation starts a new model. Its saved parent is the design reference.
 * Distillation follows the student branch. A teacher and sibling checkpoints
 * are separate models, so their scores do not belong in this series. */
function savedLineage(game: GameState, selected: ModelVersion): ModelVersion[] {
  const path: ModelVersion[] = [], seen = new Set<string>();
  let current: ModelVersion | undefined = selected;
  while (current && current.companyId === selected.companyId && !seen.has(current.id)) {
    path.push(current);
    seen.add(current.id);
    const run = current.trainingRunId ? game.slices.models.trainingRuns[current.trainingRunId] : undefined;
    if (run?.plan?.kind === 'foundation') break;
    const parentId: string | undefined = current.parentModelId ?? current.runtimeVariant?.sourceModelId;
    current = parentId && Object.hasOwn(game.slices.models.versions, parentId) ? game.slices.models.versions[parentId] : undefined;
  }
  return path.reverse();
}

interface SavedPoint { version: ModelVersion; scoreBps: number }

function HistoryLine({ series }: { series: readonly SavedPoint[] }) {
  const points = series.map((point, index) => ({
    ...point, x: index * 100 / (series.length - 1), y: 100 - point.scoreBps / SCORE_SCALE,
  }));
  const path = points.map(point => point.x + ',' + point.y).join(' ');
  return <div className="mdc-history-graph" aria-hidden="true">
    <div className="mdc-axis-y"><span>100</span><span>50</span><span>0</span></div>
    <div className="mdc-history-grid">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <polygon points={'0,100 ' + path + ' 100,100'} className="mdc-history-fill" />
        <polyline points={path} className="mdc-history-stroke" vectorEffect="non-scaling-stroke" />
      </svg>
      {points.map(({ version, scoreBps, x, y }) => <span key={version.id} className="mdc-history-point" title={version.name + ' · ' + score(scoreBps)} style={{ left: x + '%', top: y + '%' }} />)}
    </div>
    <div className="mdc-axis-x"><span>{series[0].version.name}</span><span>{series[series.length - 1].version.name}</span></div>
  </div>;
}

type ModelHistoryView = 'trend' | 'changes' | 'versions' | 'record';
const VERSION_PAGE_SIZE = 8;

export function ModelVersionHistoryChart({ game, model, trainingRecord }: { game: GameState; model: ModelVersion; trainingRecord?: ReactNode }) {
  const title = useId(), skillInput = useId(), viewId = useId();
  const [selectedSkill, setSelectedSkill] = useState<DevelopmentMetricRow['id'] | null>(null);
  const [chosenView, setChosenView] = useState<ModelHistoryView>('trend');
  const [versionPages, setVersionPages] = useState<Record<string, number>>({});
  const lineage = savedLineage(game, model), previous = lineage.at(-2);
  const run = model.trainingRunId ? game.slices.models.trainingRuns[model.trainingRunId] : undefined;
  const kind = run?.plan?.kind;
  const rows = getModelDevelopmentRows(previous ?? model, model, kind);
  const change = (row: DevelopmentMetricRow) => Math.abs(row.minBps - row.currentBps);
  const strongest = rows.reduce((best, row) => change(row) > change(best) ? row : best);
  const metric = rows.find(row => row.id === selectedSkill) ?? strongest;
  const current = metric.minBps, delta = current - metric.currentBps;
  const series = lineage.map(version => {
    // A specialty row is omitted when the two stored values are equal and the
    // training method did not target it. Its value then equals the selected one.
    const saved = getModelDevelopmentRows(model, version, kind).find(row => row.id === metric.id);
    return { version, scoreBps: saved?.minBps ?? current };
  });
  const plotted = series.slice(-8);
  const views: { id: ModelHistoryView; label: string }[] = previous
    ? [{ id: 'trend', label: 'Trend' }, { id: 'changes', label: 'Skill changes' }, { id: 'versions', label: 'Versions' }]
    : [{ id: 'trend', label: 'Recorded scores' }];
  if (trainingRecord) views.push({ id: 'record', label: 'Training record' });
  const view = views.some(item => item.id === chosenView) ? chosenView : 'trend';
  const page = Math.min(versionPages[model.id] ?? 0, Math.max(0, Math.ceil(series.length / VERSION_PAGE_SIZE) - 1));
  const versionRows = [...series].reverse().slice(page * VERSION_PAGE_SIZE, (page + 1) * VERSION_PAGE_SIZE);
  return <section className="mdc-figure mdc-history" aria-labelledby={title}>
    <header className="mdc-chart-head"><h3 id={title}>Version history</h3><span className="mdc-units">{lineage.length} saved {lineage.length === 1 ? 'version' : 'versions'}</span></header>
    {views.length > 1 && <WorkspaceTabs id={viewId} label="Model history views" items={views} value={view} onChange={setChosenView} />}
    {previous && <div className="mdc-history-controls" hidden={view !== 'trend' && view !== 'versions'}><label htmlFor={skillInput}>Show skill</label>
        <select id={skillInput} value={metric.id} onChange={event => setSelectedSkill(event.target.value as DevelopmentMetricRow['id'])}>
          {rows.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </select>
      </div>}
    <div className="mdc-history-view" id={viewId + '-panel-trend'} role={views.length > 1 ? 'tabpanel' : undefined} aria-labelledby={views.length > 1 ? viewId + '-tab-trend' : undefined} hidden={view !== 'trend'}>
    {previous ? <>
      <div className="mdc-history-reading"><strong>{score(current)}<small> / 100</small></strong>
        <span data-change={changeTone(metric)}>
          {delta === 0 ? 'Unchanged' : signed(delta) + ' points'} from {previous.name}{metric.lowerIsBetter ? ' · Lower is better' : ''}
        </span>
      </div>
      <HistoryLine series={plotted} />
      <p className="mdc-caption">{plotted.length < lineage.length ? 'Last ' + plotted.length + ' versions' : 'Saved versions'} in this branch, oldest to newest.</p>
    </> : <>
      <SavedScoreBars rows={rows} modelName={model.name} />
      <p className="mdc-caption">{model.name} is the first recorded version of this branch. A follow-up run will add a version to compare.</p>
    </>}
    </div>
    {previous && <>
      <div className="mdc-history-view mdc-details" id={viewId + '-panel-changes'} role="tabpanel" aria-labelledby={viewId + '-tab-changes'} hidden={view !== 'changes'}>
        <h4>Skill changes from {previous.name}</h4>
        <table><caption className="visually-hidden">Saved scores in {previous.name} and {model.name}</caption>
          <thead><tr><th scope="col">Skill</th><th scope="col">Previous</th><th scope="col">Current</th><th scope="col">Change</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.id}><th scope="row">{row.label}{row.lowerIsBetter && <small>Lower is better</small>}</th>
            <td>{score(row.currentBps)}</td><td>{score(row.minBps)}</td><td data-change={changeTone(row)}>{signed(row.minBps - row.currentBps)}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="mdc-history-view mdc-details" id={viewId + '-panel-versions'} role="tabpanel" aria-labelledby={viewId + '-tab-versions'} hidden={view !== 'versions'}>
        <h4>Version scores for {metric.label.toLowerCase()}</h4>
        <p className="mdc-caption">Newest saved versions first. Only this model’s branch is included.</p>
        <WorkspacePager label="Saved model versions" page={page} count={series.length} size={VERSION_PAGE_SIZE}
          onChange={next => setVersionPages(previous => ({ ...previous, [model.id]: next }))} />
        <table><caption className="visually-hidden">{metric.label} by saved version</caption>
          <thead><tr><th scope="col">Version</th><th scope="col">Profile</th><th scope="col">Week</th><th scope="col">Score</th></tr></thead>
          <tbody>{versionRows.map(({ version, scoreBps }) => <tr key={version.id}><th scope="row">{version.name}</th><td>{modelProfileLabel(version)}</td><td>{version.createdWeek ?? '—'}</td><td>{score(scoreBps)}</td></tr>)}</tbody>
        </table>
      </div>
    </>}
    {trainingRecord && <div className="mdc-history-view" id={viewId + '-panel-record'} role="tabpanel" aria-labelledby={viewId + '-tab-record'} hidden={view !== 'record'}>{trainingRecord}</div>}
  </section>;
}

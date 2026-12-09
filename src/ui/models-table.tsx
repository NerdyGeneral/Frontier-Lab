'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import { SLOT_DEFINITIONS } from '../content/slots';
import type { SlotId } from '../contracts/fleet';
import { MODEL_ARCHIVE_SELECTION_LIMIT, MODEL_EVALUATION_BATCH_LIMIT } from '../contracts/model-library';
import type { CommandPayload } from '../contracts/types';
import { getStandardEvaluation } from '../core/standard-evaluation';
import { inheritedModelRights } from '../modules/model-runtime';
import { compareModels, type ModelTableRow } from '../modules/model-scorecard';
import { ActionControl } from './components';
import { getSlotCandidates } from './fleet-view';
import { MAX_COMPARED, MODEL_TABLE_COLUMNS, deltaTone, formatDelta, formatScore, liveLabel, type ModelTableSort } from './models-screen-model';
import type { PanelProps } from './panels';

const slotName = (slotId: string) => SLOT_DEFINITIONS[slotId as SlotId]?.name ?? 'Model slot';
const SOURCE_NOTE = { measured: '', forecast: 'Forecast: not yet confirmed by a test', unknown: 'Not measured yet' } as const;

export interface ModelTableFilters { checkpoints: boolean; archived: boolean; workingOnly: boolean; query: string }
export interface ModelTableCounts { checkpoints: number; archived: number }

/** Filter chips: hidden kinds of versions with their counts, plus a name search. Hook-free. */
export function ModelTableFilterBar({ filters, counts, onChange }: { filters: ModelTableFilters; counts: ModelTableCounts; onChange: (next: ModelTableFilters) => void }) {
  const chip = (key: 'workingOnly' | 'checkpoints' | 'archived', label: string) => <button type="button" className="models-chip" aria-pressed={filters[key]}
    onClick={() => onChange({ ...filters, [key]: !filters[key] })}>{label}</button>;
  return <div className="models-filter-bar" role="group" aria-label="Which models to list">
    {chip('workingOnly', 'Working only')}
    {chip('checkpoints', `Checkpoints · ${counts.checkpoints}`)}
    {chip('archived', `Archived · ${counts.archived}`)}
    <label className="models-search">Find<input type="search" value={filters.query} placeholder="Model name" onChange={event => onChange({ ...filters, query: event.target.value })} /></label>
  </div>;
}

function Cell({ row, columnKey, unit }: { row: ModelTableRow; columnKey: string; unit: 'bps' | 'cuw' | 'mu' | 'ratio-bps' }) {
  const value = row.headline[columnKey];
  if (!value) return <>—</>;
  return <span className={value.source === 'measured' ? undefined : 'models-forecast'} title={SOURCE_NOTE[value.source] || undefined}>
    {formatScore(value.value, unit)}{value.source === 'forecast' && <span className="visually-hidden"> (forecast)</span>}</span>;
}

function behaviourSummary(row: ModelTableRow): string {
  const error = row.headline['behaviour:confident-error'], refusal = row.headline['behaviour:false-refusal'], unsafe = row.headline['behaviour:unsafe'];
  const pct = (value: { value: number | null } | undefined) => value?.value === null || value?.value === undefined ? '—' : formatScore(value.value, 'bps') + '%';
  return `Errors ${pct(error)} · Refusals ${pct(refusal)}${unsafe?.value !== null && unsafe?.value !== undefined ? ' · Unsafe ' + pct(unsafe) : ''}`;
}

/** One row per model with sortable columns, a tick for comparison, and a button that opens its scorecard. Hook-free. */
export function ModelTable({ rows, sort, onSort, selectedId, onSelect, compared, onToggleCompared, servingLastWeek }: {
  rows: readonly ModelTableRow[]; sort: ModelTableSort; onSort: (key: string) => void; selectedId: string | null; onSelect: (modelId: string) => void;
  compared: readonly string[]; onToggleCompared: (modelId: string) => void; servingLastWeek: (modelId: string) => number | null;
}) {
  const full = compared.length >= MAX_COMPARED;
  return <div className="table-scroll models-table-scroll" role="region" aria-label="Model table" tabIndex={0}>
    <table className="compact-table models-table">
      <caption className="visually-hidden">Your model versions. Grey numbers are forecasts not yet confirmed by a test.</caption>
      <thead><tr>
        <th scope="col" className="models-tick-cell"><span className="visually-hidden">Compare</span></th>
        {MODEL_TABLE_COLUMNS.map(column => <th key={column.key} scope="col" aria-sort={sort.key === column.key ? sort.direction : undefined}>
          <button type="button" className="models-sort" onClick={() => onSort(column.key)} title={column.label}>
            {column.short}{sort.key === column.key && (sort.direction === 'ascending' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
            {column.short !== column.label && <span className="visually-hidden"> ({column.label})</span>}
          </button></th>)}
      </tr></thead>
      <tbody>{rows.map(row => {
        const ticked = compared.includes(row.modelId);
        return <tr key={row.modelId} className={selectedId === row.modelId ? 'is-selected' : undefined} data-model-row={row.modelId}>
          <td className="models-tick-cell"><input type="checkbox" checked={ticked} disabled={!ticked && full} aria-label={'Compare ' + row.name} onChange={() => onToggleCompared(row.modelId)} /></td>
          <th scope="row"><span className="models-name-cell"><button type="button" className="models-row-button" aria-pressed={selectedId === row.modelId} aria-controls="models-selected" title={row.name} onClick={() => onSelect(row.modelId)}>{row.name}</button>
            <span className="models-row-tags">{row.checkpoint && <span className="studio-tag">Checkpoint</span>}{row.archived && <span className="studio-tag">Archived</span>}
              {row.pinned && <span className="studio-tag">Pinned</span>}{!row.evaluated && !row.checkpoint && <span className="studio-tag">Untested</span>}</span></span></th>
          <td><Cell row={row} columnKey="skill:conversation" unit="bps" /></td>
          <td><Cell row={row} columnKey="skill:documents" unit="bps" /></td>
          <td><Cell row={row} columnKey="skill:coding" unit="bps" /></td>
          <td><Cell row={row} columnKey="skill:tools" unit="bps" /></td>
          <td><Cell row={row} columnKey="reliability" unit="bps" /></td>
          <td className="models-text-cell"><span className="models-clamp" title={behaviourSummary(row)}>{behaviourSummary(row)}</span></td>
          <td><Cell row={row} columnKey="cost:serving-per-1000" unit="cuw" /></td>
          <td>{(() => { const value = servingLastWeek(row.modelId); return value === null ? '—' : formatScore(value, 'cuw'); })()}</td>
          <td><Cell row={row} columnKey="memory:resident" unit="mu" /></td>
          <td><Cell row={row} columnKey="latency" unit="ratio-bps" /></td>
          <td className="models-text-cell"><span className="models-clamp" title={liveLabel(row, slotName) || undefined}>{liveLabel(row, slotName) || 'Idle'}</span></td>
          <td className="models-text-cell"><span className="models-clamp" title={row.parent?.name}>{row.parent?.name ?? 'Original'}</span></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

/** Two to four ticked models side by side on the scorecard rows, best values marked, with the
 * actions that apply to all of them. Hook-free. */
export function ModelComparisonView({ game, canAct, onQueue, modelIds, slotId, onClear, onSelect }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  modelIds: readonly string[]; slotId: SlotId | null; onClear: () => void; onSelect: (modelId: string) => void;
}) {
  const comparison = compareModels(game, modelIds, CONTENT);
  if (!comparison) return <p className="small-note">Tick two to four models in the table to compare them side by side.</p>;
  const fits = slotId ? new Map(getSlotCandidates(game, slotId).map(choice => [choice.model.id, choice.fitBps])) : null;
  const rights = comparison.models.map(model => inheritedModelRights(game, model.modelId, CONTENT));
  const evaluations: CommandPayload | null = (() => {
    const pairs = comparison.models.flatMap(model => getStandardEvaluation(game, model.modelId)?.command?.evaluations ?? []).slice(0, MODEL_EVALUATION_BATCH_LIMIT);
    return pairs.length ? { kind: 'queue_model_evaluations', evaluations: pairs } : null;
  })();
  const archivable = comparison.models.filter(model => !game.slices.models.versions[model.modelId].archived).map(model => model.modelId).slice(0, MODEL_ARCHIVE_SELECTION_LIMIT);
  const restorable = comparison.models.filter(model => game.slices.models.versions[model.modelId].archived).map(model => model.modelId);
  const different = (values: readonly (number | null)[]) => new Set(values.map(value => value ?? 'none')).size > 1;
  return <div className="models-compare-body">
    {slotId && <p className="small-note">Ticked: the best candidates for {SLOT_DEFINITIONS[slotId].name.toLowerCase()}, eligible models first.</p>}
    <div className="table-scroll models-compare-scroll" role="region" aria-label="Model comparison" tabIndex={0}>
      <table className="compact-table models-compare-table">
        <caption className="visually-hidden">Differences are highlighted; the best value in each row is marked.</caption>
        <thead><tr><th scope="col">Measure</th>{comparison.models.map(model => <th key={model.modelId} scope="col">
          <button type="button" className="models-row-button" onClick={() => onSelect(model.modelId)}>{model.name}</button></th>)}</tr></thead>
        <tbody>
          {fits && <tr className="is-different"><th scope="row">{SLOT_DEFINITIONS[slotId!].name} fit / 100</th>{comparison.models.map(model => <td key={model.modelId}>{formatScore(fits.get(model.modelId) ?? null, 'bps')}</td>)}</tr>}
          {comparison.rows.map(row => <tr key={row.key} className={different(row.values.map(value => value.value)) ? 'is-different' : undefined}>
            <th scope="row">{row.label}</th>
            {row.values.map((value, index) => <td key={value.modelId} data-best={row.best.includes(value.modelId) || undefined}
              className={value.source === 'measured' ? undefined : 'models-forecast'}>
              {formatScore(value.value, row.unit)}{row.best.includes(value.modelId) && <span className="models-best"> best</span>}
              {index > 0 && row.vsFirst[index] !== null && row.vsFirst[index] !== 0 && <small className={'models-delta is-' + deltaTone(row.vsFirst[index], row.better)}>{formatDelta(row.vsFirst[index], row.unit)}</small>}
            </td>)}
          </tr>)}
          {comparison.gates.filter(gate => gate.gate === 'capability').map(gate => <tr key={gate.productKind + gate.gate} className={new Set(gate.passed).size > 1 ? 'is-different' : undefined}>
            <th scope="row">{gate.label}</th>{gate.passed.map((passed, index) => <td key={index}>{passed ? 'Passes' : 'Not yet'}</td>)}</tr>)}
          <tr className={new Set(rights.map(item => item.hosted)).size > 1 ? 'is-different' : undefined}><th scope="row">Hosted use</th>{rights.map((item, index) => <td key={index}>{item.hosted ? 'Permitted' : 'Restricted'}</td>)}</tr>
          <tr className={new Set(rights.map(item => item.weights)).size > 1 ? 'is-different' : undefined}><th scope="row">Weight transfer</th>{rights.map((item, index) => <td key={index}>{item.weights ? 'Permitted' : 'Restricted'}</td>)}</tr>
        </tbody>
      </table>
    </div>
    <p className="small-note">Grey values are forecasts that a test has not confirmed. Each later model shows its difference from the first beside its value.</p>
    <div className="models-compare-actions">
      <ActionControl game={game} payload={evaluations} label="Run the standard evaluation on these models" canAct={canAct} onQueue={onQueue} compact
        emptyReason="Every ticked model already has its standard tests done, running or queued." />
      {archivable.length > 0 && <ActionControl game={game} payload={{ kind: 'set_models_archived', modelIds: archivable, archived: true }} label={`Archive ${archivable.length === 1 ? 'this model' : 'these ' + archivable.length + ' models'}`} canAct={canAct} onQueue={onQueue} compact />}
      {restorable.length > 0 && <ActionControl game={game} payload={{ kind: 'set_models_archived', modelIds: restorable, archived: false }} label={`Restore ${restorable.length === 1 ? 'the archived model' : restorable.length + ' archived models'}`} canAct={canAct} onQueue={onQueue} compact />}
      <button type="button" className="studio-surface-button" onClick={onClear}>Clear ticks</button>
    </div>
  </div>;
}

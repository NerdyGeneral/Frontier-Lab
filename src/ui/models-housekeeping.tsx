'use client';

import { useState } from 'react';
import { AUTO_ARCHIVE_RULES, AUTO_EVALUATION_RULES } from '../content/model-housekeeping';
import type { CommandPayload } from '../contracts/types';
import { housekeepingSettings } from '../modules/model-housekeeping';
import { ActionControl, parseFixed } from './components';
import { getHousekeepingOutlook, housekeepingOffLine } from './models-screen-model';
import type { PanelProps } from './panels';

const cuw = (units: number) => (units / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 });
interface Draft { autoEvaluate: boolean; autoArchive: boolean; cap: string }

/** Automatic evaluation (with its weekly compute cap) and automatic archive: two toggles and one
 * number. When both are off, one line says what turning them on would do now, with one action. */
export function ModelsHousekeeping({ game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>) {
  const outlook = getHousekeepingOutlook(game);
  const settings = housekeepingSettings(game, game.playerCompanyId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const current: Draft = draft ?? { autoEvaluate: outlook.autoEvaluate, autoArchive: outlook.autoArchive, cap: cuw(outlook.weeklyCapCUw).replaceAll(',', '') };
  const cap = parseFixed(current.cap, 9);
  const capProblem = cap === null || cap <= 0 ? 'Enter a weekly limit above zero, with up to nine decimals.'
    : cap > AUTO_EVALUATION_RULES.maxWeeklyCapCUw ? `The weekly limit can be at most ${cuw(AUTO_EVALUATION_RULES.maxWeeklyCapCUw)} CUw.` : null;
  const changed = current.autoEvaluate !== outlook.autoEvaluate || current.autoArchive !== outlook.autoArchive || cap !== outlook.weeklyCapCUw;
  const payload: CommandPayload | null = changed && !capProblem && cap !== null ? { kind: 'set_model_housekeeping', autoEvaluate: current.autoEvaluate, autoArchive: current.autoArchive, autoEvaluationWeeklyCapCUw: cap } : null;
  const offLine = housekeepingOffLine(outlook);
  const last = settings.lastAutoArchive;
  const summary = [outlook.autoEvaluate ? `Automatic evaluation on, up to ${cuw(outlook.weeklyCapCUw)} CUw a week` : 'Automatic evaluation off',
    outlook.autoArchive ? 'automatic archive on' : 'automatic archive off', `${outlook.pinned} pinned`].join(' · ');
  return <div className="models-housekeeping">
    {offLine ? <div className="models-housekeeping-offer"><p role="status">{offLine}</p>
      <ActionControl game={game} payload={{ kind: 'set_model_housekeeping', autoEvaluate: true, autoArchive: true, autoEvaluationWeeklyCapCUw: outlook.weeklyCapCUw }} label="Turn on" canAct={canAct} onQueue={onQueue} compact /></div>
      : <p className="small-note" role="status">{summary}.{outlook.autoArchive && outlook.wouldArchive ? ` ${outlook.wouldArchive} unused version${outlook.wouldArchive === 1 ? '' : 's'} will be archived next week.` : ''}
        {last ? ` Last automatic archive: Week ${last.week}, ${last.modelIds.length} version${last.modelIds.length === 1 ? '' : 's'}.` : ''}</p>}
    <details className="models-disclosure">
      <summary>Housekeeping settings</summary>
      <div className="models-housekeeping-form">
        <label className="checkbox-control"><input type="checkbox" checked={current.autoEvaluate} disabled={!canAct} onChange={event => setDraft({ ...current, autoEvaluate: event.target.checked })} />
          <span>Evaluate new models automatically<small>When training finishes, the standard evaluation is queued on idle development time.</small></span></label>
        <label className="line-control models-cap">Weekly compute limit for automatic tests (CUw)
          <input type="text" inputMode="decimal" value={current.cap} disabled={!canAct || !current.autoEvaluate} aria-invalid={!!capProblem || undefined} onChange={event => setDraft({ ...current, cap: event.target.value })} /></label>
        {capProblem && current.autoEvaluate && <p className="bottleneck">{capProblem}</p>}
        <label className="checkbox-control"><input type="checkbox" checked={current.autoArchive} disabled={!canAct} onChange={event => setDraft({ ...current, autoArchive: event.target.checked })} />
          <span>Archive unused versions automatically<small>Superseded checkpoints, and versions untested for {AUTO_ARCHIVE_RULES.untestedAfterWeeks} weeks, unless live, assigned, the parent of a model in use, or pinned.</small></span></label>
        <ActionControl game={game} payload={payload} label="Save housekeeping settings" canAct={canAct} onQueue={onQueue} compact emptyReason={capProblem ?? 'Change a setting to save it.'} />
      </div>
    </details>
  </div>;
}

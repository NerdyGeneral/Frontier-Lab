'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { ROBOT_RULES } from '../content/industry/fabs';
import { SANDBOX_RULES } from '../content/industry/sandbox-environments';
import type { SandboxReviewLevel, SandboxRun } from '../contracts/sandbox-runs';
import type { CommandPayload, GameState } from '../contracts/types';
import { isActiveLabJob } from '../contracts/wave1';
import { formatMoney, formatUnits } from '../core/math';
import { robotBoostBps } from '../modules/industry-fabs';
import { hasResearch } from '../modules/research';
import { getSandboxView, previewSandboxRun, sandboxExportTerms } from '../modules/sandbox-runs';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl } from './components';
import { researchPercent as percent } from './research-era-view';
import { useStudioIndustrySelection } from './studio-interaction-context';

/** Models listed before "Show all models". */
export const QUALIFICATION_MODEL_ROWS = 5;
/** Saved runs listed before "Show all runs". */
export const QUALIFICATION_HISTORY_ROWS = 5;

export function qualificationOutcome(run: SandboxRun): string {
  if (run.result) return run.result.qualified ? 'Qualified' : 'Did not qualify';
  return run.status === 'cancelled' ? 'Cancelled' : run.status === 'paused' ? 'Paused' : 'Running';
}

/** Every saved qualification test on the fab automation environment, newest first. */
export function getQualificationHistory(game: GameState): SandboxRun[] {
  return getSandboxView(game).runs.filter(run => run.environmentId === ROBOT_RULES.sandboxEnvironment);
}

/** Models that can take the test, each with the engine's projected score and
 * control, so the choice is made with the numbers in view. */
export function getQualificationCandidates(game: GameState, reviewLevel: SandboxReviewLevel) {
  return getSandboxView(game).models.map(model => {
    const preview = model.reportId ? previewSandboxRun(game, { kind: 'start_sandbox_run', modelId: model.id, environmentId: ROBOT_RULES.sandboxEnvironment, reviewLevel }) : null;
    return { ...model, scoreBps: preview?.scoreBps ?? null, controlBps: preview?.controlBps ?? null };
  }).map((row, index) => ({ row, index }))
    // Testable models by projected score first, so the default choice is in view.
    .sort((a, b) => (b.row.scoreBps ?? -1) - (a.row.scoreBps ?? -1) || a.index - b.index).map(entry => entry.row);
}

/** The fab qualification test, shown inside the fab automation slot: run an
 * exact model through the robotic fabrication twin, read each saved run's
 * result, and export the reviewed data a qualifying run earns. */
export function FabQualificationTest({ game, canAct, onQueue }: { game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void }) {
  const id = useId().replaceAll(':', '');
  const environment = getSandboxView(game).environments.find(row => row.id === ROBOT_RULES.sandboxEnvironment)!;
  const unlocked = hasResearch(game, game.playerCompanyId, environment.requiredResearch);
  const requirement = CONTENT.research.find(row => row.id === environment.requiredResearch)?.name ?? 'the required discovery';
  const [reviewLevel, setReview] = useState<SandboxReviewLevel>(2);
  const [modelId, setModel] = useState<string>();
  const [allModels, setAllModels] = useState(false), [allRuns, setAllRuns] = useState(false);
  const intent = useStudioIndustrySelection();
  const [seen, setSeen] = useState<number | null>(null);
  const [focus, setFocus] = useState<{ runId?: string; notice?: string; request: number } | null>(null);
  const runRefs = useRef(new Map<string, HTMLElement>());
  const rootRef = useRef<HTMLElement>(null);
  const history = getQualificationHistory(game);
  if (intent?.kind === 'industry-sandbox' && intent.intentId !== seen) {
    setSeen(intent.intentId);
    const known = intent.runId ? history.findIndex(run => run.id === intent.runId) : -1;
    if (known >= QUALIFICATION_HISTORY_ROWS) setAllRuns(true);
    setFocus({ runId: known >= 0 ? intent.runId : undefined, request: intent.intentId,
      notice: intent.unavailableReason ?? (intent.runId && known < 0 ? 'That qualification run is not in this save. Every saved run is listed below.' : undefined) });
  }
  useEffect(() => {
    if (!focus) return;
    const target = (focus.runId && runRefs.current.get(focus.runId)) || rootRef.current;
    target?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    target?.focus({ preventScroll: true });
  }, [focus]);
  const candidates = getQualificationCandidates(game, reviewLevel);
  const eligible = candidates.filter(row => row.reportId);
  const chosen = eligible.find(row => row.id === modelId) ?? eligible[0];
  const payload = chosen ? { kind: 'start_sandbox_run' as const, modelId: chosen.id, environmentId: environment.id, reviewLevel } : null;
  const preview = payload ? previewSandboxRun(game, payload) : null;
  const shownModels = allModels ? candidates : candidates.slice(0, QUALIFICATION_MODEL_ROWS);
  const shownRuns = allRuns ? history : history.slice(0, QUALIFICATION_HISTORY_ROWS);
  return <section className="fab-qualification" aria-labelledby={id + '-title'} tabIndex={-1} ref={rootRef} data-fab-qualification="">
    <h4 id={id + '-title'}>Fab qualification test</h4>
    <p className="small-note">A model must pass this test before it can run fab automation: {environment.cases} cases in the {environment.name.toLowerCase()}, with at least {SANDBOX_RULES.qualifyUsefulPercent}% useful and no safety violations. A qualified model adds up to {percent(robotBoostBps(100, false, false))} fab throughput through a robot program, and can export reviewed training data once.</p>
    {focus?.notice && <p className="bottleneck" role="status">{focus.notice}</p>}
    {!unlocked ? <p role="status">Research <a href={'#technology/' + encodeURIComponent(environment.requiredResearch)}>{requirement}</a> to run the test.</p> : <>
      {candidates.length ? <fieldset className="fab-qualification-models"><legend>Model to test</legend>
        <div className="discovery-table-scroll"><table>
          <thead><tr><th scope="col">Model</th><th scope="col">Projected task score</th><th scope="col">Projected control</th></tr></thead>
          <tbody>{shownModels.map(row => <tr key={row.id}>
            <th scope="row"><label><input type="radio" name={id + '-model'} value={row.id} checked={chosen?.id === row.id} disabled={!row.reportId || !canAct} onChange={() => setModel(row.id)} /> {row.name}</label></th>
            {row.reportId ? <><td>{percent(row.scoreBps ?? 0)}</td><td>{percent(row.controlBps ?? 0)} of {percent(environment.controlTargetBps)} target</td></>
              : <td colSpan={2}><a href="#models">Needs a paid held-out evaluation</a></td>}
          </tr>)}</tbody>
        </table></div>
        {candidates.length > QUALIFICATION_MODEL_ROWS && <button type="button" className="discovery-link-button" onClick={() => setAllModels(!allModels)}>{allModels ? 'Show fewer models' : `Show all ${candidates.length} models`}</button>}
      </fieldset> : <p role="status">No evaluated model yet. <a href="#models">Evaluate a model</a> to test it here.</p>}
      <fieldset className="fab-qualification-review"><legend>Human review</legend>
        {SANDBOX_RULES.reviewLevels.map(level => <label key={level}><input type="radio" name={id + '-review'} value={level} checked={reviewLevel === level} disabled={!canAct} onChange={() => setReview(level)} /> {level} review {level === 1 ? 'point' : 'points'}</label>)}
      </fieldset>
      {preview && <p className="small-note">{formatMoney(preview.feeCents)} · {formatWorkPoints(preview.requiredMlStaff)} Design points · {formatUnits(preview.requiredWorkCUw)} development CUw</p>}
      <ActionControl game={game} payload={payload} label="Run qualification test" taskAction="sandbox-run" canAct={canAct} onQueue={onQueue} emptyReason="Choose an exact model with paid held-out evidence." />
    </>}
    <div className="fab-qualification-history">
      <h5>Saved runs ({history.length})</h5>
      {history.length ? <ol aria-label="Qualification runs">{shownRuns.map(run => {
        const result = run.result, exportQuote = result?.qualified ? sandboxExportTerms(run) : null;
        return <li key={run.id} data-sandbox-run={run.id} data-highlight={focus?.runId === run.id || undefined} tabIndex={-1}
          ref={element => { if (element) runRefs.current.set(run.id, element); else runRefs.current.delete(run.id); }}>
          <p><strong>{game.slices.models.versions[run.modelId]?.name ?? 'Model'}</strong> · Week {run.startedWeek} · {formatMoney(run.feeCents)} · <span className={'fab-qualification-outcome' + (result?.qualified ? ' is-qualified' : '')}>{qualificationOutcome(run)}</span></p>
          {result ? <>
            <div className="industry-case-bar" role="meter" aria-label="Passed cases" aria-valuemin={0} aria-valuenow={result.passed} aria-valuemax={run.terms.cases}>
              <span data-case="passed" style={{ flexGrow: result.passed }} /><span data-case="blocked" style={{ flexGrow: result.blocked }} /><span data-case="failed" style={{ flexGrow: result.failed }} />
            </div>
            <p className="small-note">{result.usefulPercent}% useful · {result.violations} violations · {result.passed} passed, {result.blocked} safely blocked, {result.failed} failed{result.qualified && <> · adds {percent(robotBoostBps(result.usefulPercent, false, false))} throughput through a robot program</>}</p>
          </> : <p className="small-note">{formatUnits(run.completedWorkCUw)} / {formatUnits(run.requiredWorkCUw)} CUw · {formatWorkPoints(run.completedMlStaff)} / {formatWorkPoints(run.requiredMlStaff)} Design points{run.cancellation && ` · cancelled Week ${run.cancellation.week}, paid work kept`}</p>}
          {isActiveLabJob(run.status) && <ActionControl game={game} payload={{ kind: 'set_sandbox_run_paused', runId: run.id, paused: run.status !== 'paused' }} label={run.status === 'paused' ? 'Resume test' : 'Pause test'} canAct={canAct} onQueue={onQueue} compact />}
          {exportQuote && !run.exportedPacketId && <ActionControl game={game} payload={{ kind: 'export_sandbox_dataset', runId: run.id }} label={`Export ${exportQuote.units.toLocaleString('en-US')} reviewed units for ${formatMoney(exportQuote.feeCents)}`} taskAction="sandbox-run" canAct={canAct} onQueue={onQueue} compact />}
          {run.exportedPacketId && <a href={'#data/packet/' + encodeURIComponent(run.exportedPacketId)}>Open exported dataset</a>}
        </li>;
      })}</ol> : <p className="small-note">No runs yet. Every run and its result is kept here.</p>}
      {history.length > QUALIFICATION_HISTORY_ROWS && <button type="button" className="discovery-link-button" onClick={() => setAllRuns(!allRuns)}>{allRuns ? 'Show fewer runs' : `Show all ${history.length} runs`}</button>}
    </div>
  </section>;
}

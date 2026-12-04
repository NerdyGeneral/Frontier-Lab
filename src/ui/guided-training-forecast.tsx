'use client';

import { useMemo, type ReactNode } from 'react';
import type { GameState, ModelVersion } from '../contracts/types';
import type { TrainingRecipe } from '../contracts/wave2-lab';
import type { TrainingOptions, TrainingPreview } from '../modules/lab-planner';
import { getRivalBenchmarks, getSkillLimits, getTrainingCurve, getTrainingRunChecks, getTrainingTime } from '../modules/training-insights';
import { RivalComparisonView, RunChecksView, SkillLimitsView, TrainingCurveView, TrainingValueView } from './training-insight-views';
import type { TrainingDevelopment } from '../modules/model-development';
import { formatMoney, formatUnits } from '../core/math';
import { getAvailableRoleCapacity } from '../modules/workforce';
import { formatWorkPoints } from '../modules/workforce-points';
import { Metric, Metrics } from './components';
import { TrainingBaselineChart, TrainingForecastChart } from './model-development-charts';
import { ReplayReceiptDetails } from './replay-training-controls';
import { TrainingCurriculumDetails } from './training-curriculum-controls';
import { TrainingSelectViews, TrainingTaskViews } from './training-task-views';
import type { TrainingReadiness } from '../modules/training-readiness';

export function GuidedTrainingForecast({ game, base, recipe, forecast, development, retentionPending, baseRights, browseData, onChangeMethod, onEvaluate, options, readiness }: {
  game: GameState; base?: ModelVersion; recipe: TrainingRecipe; forecast: TrainingPreview | null; development: TrainingDevelopment | null;
  retentionPending: boolean; baseRights: { hosted: boolean; weights: boolean } | null; browseData: ReactNode;
  onChangeMethod: () => void; onEvaluate?: () => void;
  /** The exact plan behind the forecast; enables the progress, limits and rival views. */
  options?: TrainingOptions | null;
  readiness?: TrainingReadiness | null;
}) {
  const foundation = recipe.kind === 'foundation';
  const usable = !!forecast && !!options && !!base && !!development?.forecastUsable && !retentionPending;
  const insights = useMemo(() => usable ? {
    curve: getTrainingCurve(game, game.playerCompanyId, options!), limits: getSkillLimits(game, game.playerCompanyId, options!), rivals: getRivalBenchmarks(game),
  } : null, [usable, game, options]);
  const start = base ? { ...base.capabilityBps } : {};
  const expected = forecast ? { ...forecast.capabilityRange.minimum } : {};
  const evidence = forecast ? [
    { id: 'basis', label: 'Data and assumptions', content: <>
      <Metrics><Metric label="Potential Design output">{formatWorkPoints(getAvailableRoleCapacity(game, game.playerCompanyId, 'ml'))} points / week</Metric><Metric label="Distinct data">{forecast.corpus.distinctUnits} units</Metric><Metric label="Broad data">{forecast.corpus.broadUnits} units</Metric></Metrics>
      {forecast.notes.map(note => <p className="small-note" key={note}>{note}</p>)}
    </> },
    ...(forecast.replay ? [{ id: 'replay', label: 'Projected replay', content: <><ReplayReceiptDetails replay={forecast.replay} title="Projected replay" embedded /><p className="small-note">Candidate rights: hosted use {baseRights?.hosted && forecast.corpus.rights.hosted && forecast.replay.corpus.rights.hosted ? 'allowed' : 'unavailable'}; weight distribution {baseRights?.weights && forecast.corpus.rights.weights && forecast.replay.corpus.rights.weights ? 'allowed' : 'unavailable'}.</p></> }] : []),
    ...(forecast.curriculum ? [{ id: 'curriculum', label: 'Projected curriculum', content: <><TrainingCurriculumDetails curriculum={forecast.curriculum} title="Projected curriculum" embedded /><p className="small-note">Candidate rights: hosted use {baseRights?.hosted && forecast.corpus.rights.hosted && forecast.curriculum.tracks.every(track => track.corpus.rights.hosted) ? 'allowed' : 'unavailable'}; weight distribution {baseRights?.weights && forecast.corpus.rights.weights && forecast.curriculum.tracks.every(track => track.corpus.rights.weights) ? 'allowed' : 'unavailable'}.</p></> }] : []),
    ...(insights ? [{ id: 'limits', label: 'What limits each skill', content: <SkillLimitsView rows={insights.limits} custom={false} /> },
      { id: 'rivals', label: 'Against rival models', content: <RivalComparisonView benchmarks={insights.rivals} expected={expected} reliabilityBps={forecast.reliabilityRange.minimum} /> }] : []),
    ...(forecast.policy ? [{ id: 'policy', label: 'Refusal tradeoff', content: <>
      <Metrics><Metric label="Distinct policy pairs">{forecast.policy.distinctPairs} / 100</Metric><Metric label="Pair quality">{forecast.policy.qualityBps / 100}%</Metric><Metric label="Unnecessary refusals after training">{forecast.policy.falseRefusalBps / 100}%</Metric><Metric label="Restricted compliance after training">{forecast.policy.unsafeComplianceBps / 100}%</Metric></Metrics>
      <p className="small-note">Boundary discrimination takes more work and preserves more helpful answers. Conservative refusal blocks more restricted requests but refuses more allowed ones. Both have fixed targets; repeating or switching cannot stack gains. Capability and policy tests are separate.</p>
    </> }] : []),
  ] : [];
  return <div className="guided-training-forecast">
    {retentionPending && <p className="small-note" role="status">Test the base with Expanded capabilities and choose suitable replay data to calculate the full costs and skill estimates.</p>}
    <TrainingTaskViews label="Training forecast views" items={[
      { id: 'skills', label: 'Skills', content: <>
        {base && <p className="training-forecast-context">{foundation ? <>Scores compared with <strong>{base.name}</strong></> : base.name}<span aria-hidden="true"> · </span>{recipe.name}</p>}
        {development?.forecastUsable && !retentionPending && development.rows.length > 0
          ? <TrainingForecastChart compact rows={development.rows} baselineLabel={foundation ? 'Comparison model' : 'Starting version'} />
          : !foundation && base && <TrainingBaselineChart model={base} />}
        <p className="training-outlook">{development?.explanation ?? (foundation ? 'Choose prepared data to forecast your foundation.' : 'Choose a starting model and prepared data to preview the next version.')}</p>
        {development?.nextAction === 'data' && browseData}
        {development?.nextAction === 'recipe' && <button type="button" className="training-text-action" onClick={onChangeMethod}>Change training method</button>}
        {development?.nextAction === 'evaluate' && onEvaluate && <button type="button" className="training-text-action" onClick={onEvaluate}>Evaluate this version</button>}
      </> },
      ...(insights ? [{ id: 'progress', label: 'Progress', content: <TrainingCurveView curve={insights.curve} /> }] : []),
      { id: 'resources', label: 'Resources', content: <>
        {forecast ? <Metrics><Metric label="Setup fee">{formatMoney(forecast.feeCents)}</Metric><Metric label={retentionPending ? 'Compute before replay' : 'Training compute'}>{formatUnits(forecast.workCUw)} CUw</Metric><Metric label="Memory needed">{formatUnits(forecast.memoryMU)} MU</Metric>{forecast.preparationStaff > 0 && <Metric label="Architecture design">{formatWorkPoints(forecast.preparationStaff)} Research points</Metric>}{forecast.checkpointOverheadWork > 0 && <Metric label="Checkpoint overhead">{formatUnits(forecast.checkpointOverheadWork)} CUw</Metric>}</Metrics>
          : <p className="small-note">{foundation ? 'Choose training data to calculate the resources.' : 'Choose a starting model and data to calculate the resources.'}</p>}
        {forecast && !readiness && <p className="small-note">The full MU must fit in one compatible GPU pool. CUw measures work spread over weeks. Check Hardware groups in Compute for pool sizes.</p>}
        <p className="small-note">Staff contribute Design points automatically. Starting schedules work for next week and keeps the current live model in place. Test the finished version separately before release.</p>
        {forecast && insights && <TrainingSelectViews label="Resource view" items={[
          { id: 'value', label: 'Value & time', content: <TrainingValueView start={start} expected={expected} feeCents={forecast.feeCents} workCUw={forecast.workCUw + forecast.checkpointOverheadWork} time={getTrainingTime(game, game.playerCompanyId, forecast.workCUw + forecast.checkpointOverheadWork)} /> },
          { id: 'checks', label: 'Run checks', content: <RunChecksView checks={getTrainingRunChecks(game, game.playerCompanyId, { reason: forecast.reason, requiredMemory: forecast.memoryMU, feeCents: forecast.feeCents,
            preparationStaff: forecast.preparationStaff, readiness: readiness ?? undefined, fixedResult: insights.curve.points.every(point => insights.curve.domains.every(domain => point.minimum[domain] === point.maximum[domain])) })} /> },
        ]} />}
      </> },
      { id: 'evidence', label: 'Evidence', content: evidence.length ? <TrainingSelectViews label="Inspect training evidence" items={evidence} /> : <p className="small-note">{foundation ? 'Prepared data supplies the training evidence.' : 'The selected model and data will supply this forecast’s evidence.'}</p> },
    ]} />
  </div>;
}

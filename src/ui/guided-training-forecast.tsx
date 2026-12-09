'use client';

import { useMemo, type ReactNode } from 'react';
import type { GameState, ModelVersion } from '../contracts/types';
import type { TrainingRecipe } from '../contracts/wave2-lab';
import type { TrainingOptions, TrainingPreview } from '../modules/lab-planner';
import { getRivalBenchmarks, getSkillLimits, getTrainingCurve, getTrainingRunChecks, getTrainingTime } from '../modules/training-insights';
import { CheckpointProgressView, ForecastSkills, RivalComparisonView, RunChecksView, SkillLimitsView, TrainingValueView } from './training-insight-views';
import type { TrainingDevelopment } from '../modules/model-development';
import { formatMoney, formatUnits } from '../core/math';
import { getAvailableRoleCapacity } from '../modules/workforce';
import { formatWorkPoints } from '../modules/workforce-points';
import { Metric, Metrics } from './components';
import { ReplayReceiptDetails } from './replay-training-controls';
import { TrainingCurriculumDetails } from './training-curriculum-controls';
import type { TrainingReadiness } from '../modules/training-readiness';
import { Disclosure, SummaryGroup, SummaryTabs } from './develop-page';

const SKILLS = [['conversation', 'Conversation'], ['documents', 'Documents'], ['coding', 'Coding'], ['tools', 'Tool use']] as const;
const score = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
const signed = (bps: number) => bps === 0 ? '0' : (bps > 0 ? '+' : '−') + score(Math.abs(bps));
const span = (low: number, high: number) => low === high ? score(low) : `${score(low)}–${score(high)}`;

/** A standard recipe's forecast, laid out like the custom design's: skills with their
 * limits and the rival to beat, then cost and time, then behaviour, each with its
 * explanations as expandable rows. */
export function GuidedTrainingForecast({ game, base, recipe, forecast, development, retentionPending, baseRights, browseData, onChangeMethod, onEvaluate, options, readiness, costLead }: {
  game: GameState; base?: ModelVersion; recipe: TrainingRecipe; forecast: TrainingPreview | null; development: TrainingDevelopment | null;
  retentionPending: boolean; baseRights: { hosted: boolean; weights: boolean } | null; browseData: ReactNode;
  onChangeMethod: () => void; onEvaluate?: () => void;
  /** The exact plan behind the forecast; enables the progress, limits and rival readings. */
  options?: TrainingOptions | null;
  readiness?: TrainingReadiness | null;
  /** Shown at the top of the Cost and time tab, for example the training memory check. */
  costLead?: ReactNode;
}) {
  const foundation = recipe.kind === 'foundation';
  const usable = !!forecast && !!options && !!base && !!development?.forecastUsable && !retentionPending;
  const limits = useMemo(() => usable ? getSkillLimits(game, game.playerCompanyId, options!) : null, [usable, game, options]);
  const rivals = useMemo(() => getRivalBenchmarks(game), [game]);
  const start = base ? { ...base.capabilityBps } : {};
  const expected = forecast ? { ...forecast.capabilityRange.minimum } : {};
  const skillRows = SKILLS.map(([id, label]) => ({ id, label, currentBps: base?.capabilityBps[id] ?? 0,
    minBps: usable ? forecast!.capabilityRange.minimum[id] : base?.capabilityBps[id] ?? 0, maxBps: usable ? forecast!.capabilityRange.maximum[id] : base?.capabilityBps[id] ?? 0 }));
  const gained = usable ? skillRows.reduce((sum, row) => sum + Math.max(0, row.minBps - row.currentBps), 0) : 0;
  const lost = usable ? skillRows.reduce((sum, row) => sum + Math.max(0, row.currentBps - row.minBps), 0) : 0;
  const behaviour = usable ? development!.rows.filter(row => !SKILLS.some(([id]) => id === row.id)) : [];
  const totalWork = forecast ? forecast.workCUw + forecast.checkpointOverheadWork : 0;
  const time = forecast ? getTrainingTime(game, game.playerCompanyId, totalWork) : null;
  return <section className="guided-training-forecast develop-forecast" aria-label="Live forecast">
    {retentionPending && <p className="small-note" role="status">Test the base with Expanded capabilities and choose suitable replay data to calculate the full costs and skill estimates.</p>}
    <SummaryTabs label="Forecast">
    <SummaryGroup title="Skills" line={usable ? <><strong>{gained ? `+${score(gained)} points` : 'No skill gains'}</strong>{lost ? ` · −${score(lost)} on skills that fall` : ' · no skill falls'}</> : development?.explanation ?? (foundation ? 'Choose prepared data to forecast your foundation.' : 'Choose a starting model and prepared data to preview the next version.')}>
      {base && <p className="training-forecast-context">{foundation ? <>Scores compared with <strong>{base.name}</strong></> : base.name}<span aria-hidden="true"> · </span>{recipe.name}</p>}
      <ForecastSkills rows={skillRows} pending={!usable} baselineLabel={foundation ? 'Comparison' : 'Start'} limits={limits} rivals={rivals} />
      {usable && development?.explanation && <p className="training-outlook">{development.explanation}</p>}
      {development?.nextAction === 'data' && browseData}
      {development?.nextAction === 'recipe' && <button type="button" className="training-text-action" onClick={onChangeMethod}>Change training method</button>}
      {development?.nextAction === 'evaluate' && onEvaluate && <button type="button" className="training-text-action" onClick={onEvaluate}>Evaluate this version</button>}
      {usable && <>
        <Disclosure title="What limits each skill" hint="Examples, data quality and the model ceiling">{() => limits && <SkillLimitsView rows={limits} custom={false} />}</Disclosure>
        <Disclosure title="Progress by checkpoint" hint="Scores a checkpoint would save along the run">{() => <CheckpointProgressView curve={getTrainingCurve(game, game.playerCompanyId, options!)} />}</Disclosure>
        <Disclosure title="Against rival models" hint="The best released rival in each skill">{() => <RivalComparisonView benchmarks={rivals} expected={expected} reliabilityBps={forecast!.reliabilityRange.minimum} />}</Disclosure>
      </>}
      {forecast && <Disclosure title="Data and assumptions" hint="Design output and the data behind this forecast">{() => <>
        <Metrics><Metric label="Potential Design output">{formatWorkPoints(getAvailableRoleCapacity(game, game.playerCompanyId, 'ml'))} points / week</Metric><Metric label="Distinct data">{forecast.corpus.distinctUnits} units</Metric><Metric label="Broad data">{forecast.corpus.broadUnits} units</Metric></Metrics>
        {forecast.notes.map(note => <p className="small-note" key={note}>{note}</p>)}
      </>}</Disclosure>}
      {forecast?.replay && <Disclosure title="Projected replay">{() => <><ReplayReceiptDetails replay={forecast.replay!} title="Projected replay" embedded /><p className="small-note">Candidate rights: hosted use {baseRights?.hosted && forecast.corpus.rights.hosted && forecast.replay!.corpus.rights.hosted ? 'allowed' : 'unavailable'}; weight distribution {baseRights?.weights && forecast.corpus.rights.weights && forecast.replay!.corpus.rights.weights ? 'allowed' : 'unavailable'}.</p></>}</Disclosure>}
      {forecast?.curriculum && <Disclosure title="Projected curriculum">{() => <><TrainingCurriculumDetails curriculum={forecast.curriculum!} title="Projected curriculum" embedded /><p className="small-note">Candidate rights: hosted use {baseRights?.hosted && forecast.corpus.rights.hosted && forecast.curriculum!.tracks.every(track => track.corpus.rights.hosted) ? 'allowed' : 'unavailable'}; weight distribution {baseRights?.weights && forecast.corpus.rights.weights && forecast.curriculum!.tracks.every(track => track.corpus.rights.weights) ? 'allowed' : 'unavailable'}.</p></>}</Disclosure>}
    </SummaryGroup>

    <SummaryGroup title="Cost and time" line={forecast ? <><strong>{formatMoney(forecast.feeCents)}</strong> setup · {formatUnits(forecast.workCUw)} CUw{retentionPending ? ' before replay' : ''} · {formatUnits(forecast.memoryMU)} MU memory · {time?.weeksNow === null || !time ? 'assign development compute' : `about ${time.weeksNow} ${time.weeksNow === 1 ? 'week' : 'weeks'}`}</>
      : foundation ? 'Choose training data to calculate the resources.' : 'Choose a starting model and data to calculate the resources.'}>
      {costLead}
      {forecast && <Disclosure title="Resources" hint="Fees, compute, memory and staff work">{() => <>
        <Metrics><Metric label="Setup fee">{formatMoney(forecast.feeCents)}</Metric><Metric label={retentionPending ? 'Compute before replay' : 'Training compute'}>{formatUnits(forecast.workCUw)} CUw</Metric><Metric label="Memory needed">{formatUnits(forecast.memoryMU)} MU</Metric>{forecast.preparationStaff > 0 && <Metric label="Architecture design">{formatWorkPoints(forecast.preparationStaff)} Research points</Metric>}{forecast.checkpointOverheadWork > 0 && <Metric label="Checkpoint overhead">{formatUnits(forecast.checkpointOverheadWork)} CUw</Metric>}</Metrics>
        {!readiness && <p className="small-note">The full MU must fit in one compatible GPU pool. CUw measures work spread over weeks. Check Hardware groups in Compute for pool sizes.</p>}
        <p className="small-note">Staff contribute Design points automatically. Starting schedules work for next week and keeps the current live model in place. Test the finished version separately before release.</p>
      </>}</Disclosure>}
      {forecast && usable && <>
        <Disclosure title="Value and time" hint="Cost per point gained and weeks to finish">{() => <TrainingValueView start={start} expected={expected} feeCents={forecast.feeCents} workCUw={totalWork} time={time!} />}</Disclosure>
        <Disclosure title="Run checks" hint="What could hold the run back">{() => {
          const curve = getTrainingCurve(game, game.playerCompanyId, options!);
          return <RunChecksView checks={getTrainingRunChecks(game, game.playerCompanyId, { reason: forecast.reason, requiredMemory: forecast.memoryMU, feeCents: forecast.feeCents,
            preparationStaff: forecast.preparationStaff, readiness: readiness ?? undefined, fixedResult: curve.points.every(point => curve.domains.every(domain => point.minimum[domain] === point.maximum[domain])) })} />;
        }}</Disclosure>
      </>}
    </SummaryGroup>

    <SummaryGroup title="Behaviour" line={behaviour.length ? <>{behaviour.map(row => <span key={row.id} className="develop-behaviour-item">{row.label} <strong>{span(row.minBps, row.maxBps)}{row.id === 'reliability' ? '' : '%'} ({signed(row.minBps - row.currentBps)})</strong></span>)}</>
      : base ? <>Reliability <strong>{score(base.reliabilityBps)}</strong> now</> : 'Choose a starting model.'}>
      {forecast?.policy && <Disclosure title="Refusal tradeoff" hint="Policy pairs, refusals and restricted compliance">{() => <>
        <Metrics><Metric label="Distinct policy pairs">{forecast.policy!.distinctPairs} / 100</Metric><Metric label="Pair quality">{forecast.policy!.qualityBps / 100}%</Metric><Metric label="Unnecessary refusals after training">{forecast.policy!.falseRefusalBps / 100}%</Metric><Metric label="Restricted compliance after training">{forecast.policy!.unsafeComplianceBps / 100}%</Metric></Metrics>
        <p className="small-note">Boundary discrimination takes more work and preserves more helpful answers. Conservative refusal blocks more restricted requests but refuses more allowed ones. Both have fixed targets; repeating or switching cannot stack gains. Capability and policy tests are separate.</p>
      </>}</Disclosure>}
    </SummaryGroup>
    </SummaryTabs>
  </section>;
}

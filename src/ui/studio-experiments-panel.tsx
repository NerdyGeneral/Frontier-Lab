'use client';

import { useId, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { STUDIO_TRIAL_METHODS } from '../content/training-studio-experiments';
import type { StudioTrial, StudioTrialMethod } from '../contracts/studio-experiments';
import { formatUnits } from '../core/math';
import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import { getStudioExperimentView, previewStudioTrial } from '../modules/experiments';
import { ActionControl, Metric, Metrics } from './components';
import { DESIGN_SKILL_NAMES } from './model-design-insights';
import type { PanelProps } from './panels';
import { SystemWorkspace } from './system-workspace';
import { WorkspacePager } from './workspace-views';

const STATUS = { locked: 'Research needed', prototype: 'Prototype', failed: 'Trial failed', proven: 'Proven' } as const;
const OUTCOME = { strong: 'Strong', 'as-forecast': 'As forecast', weak: 'Weak' } as const;
const VERDICT = { accepted: 'Accepted', negative: 'Failed', inconclusive: 'Inconclusive' } as const;
const points = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

function TrialRecords({ game, canAct, onQueue, trials }: PanelProps & { trials: readonly StudioTrial[] }) {
  const [page, setPage] = useState(0);
  const records = [...trials].sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id));
  const selectedPage = Math.min(page, Math.max(0, records.length - 1));
  const trial = records[selectedPage];
  if (!trial) return <p className="small-note">Trial work and completed results will appear here.</p>;
  const result = trial.status === 'complete' ? trial.result : null;
  return <>
    <WorkspacePager label="Trial records" page={selectedPage} count={records.length} size={1} onChange={setPage} />
    <section className="models-profile-record" aria-label="Selected trial record">
      <h4>{STUDIO_TRIAL_METHODS[trial.method].name} · {game.slices.models.versions[trial.modelId]?.name ?? 'Saved model unavailable'}</h4>
      <Metrics>
        <Metric label="Started">Week {trial.startedWeek}</Metric>
        <Metric label="Status">{result ? VERDICT[result.outcome] : trial.status === 'complete' ? `Complete · results Week ${trial.availableWeek}` : trial.status === 'cancelled' ? `Cancelled · Week ${trial.cancellation?.week}` : trial.status === 'paused' ? 'Paused' : 'Running'}</Metric>
        <Metric label="Compute work">{formatUnits(trial.completedWork)} / {formatUnits(trial.requiredWork)} CUw</Metric>
        <Metric label={`${WORK_POINT_LABELS[trial.role]} points`}>{formatWorkPoints(trial.completedStaff)} / {formatWorkPoints(trial.requiredStaff)}</Metric>
        {result && <>
          <Metric label={`${DESIGN_SKILL_NAMES[trial.metric]} observed`}>{points(result.observedBps)} / 100</Metric>
          <Metric label="Lower bound / target">{points(result.lowerBps)} / {points(trial.thresholdBps)}</Metric>
          {result.accepted && <Metric label="Proof available">Week {trial.availableWeek}</Metric>}
        </>}
      </Metrics>
      {trial.lastBottleneck && !trial.result && <p className="bottleneck">{trial.lastBottleneck}</p>}
      {(trial.status === 'running' || trial.status === 'paused') && <ActionControl game={game} payload={{ kind: 'set_technology_trial_paused', trialId: trial.id, paused: trial.status === 'running' }}
        label={trial.status === 'running' ? 'Pause technology trial' : 'Resume technology trial'} canAct={canAct} onQueue={onQueue} />}
    </section>
  </>;
}

export function StudioExperimentsPanel({ selectedModelId, ...props }: PanelProps & { selectedModelId: string }) {
  const { game, canAct, onQueue } = props;
  const id = useId();
  const { options, trials } = getStudioExperimentView(game);
  const [chosenResearch, setChosenResearch] = useState<string>();
  const [chosenCandidate, setChosenCandidate] = useState<string>();
  const [method, setMethod] = useState<StudioTrialMethod>('controlled');
  const [activeTab, setActiveTab] = useState('plan');
  const option = options.find(item => item.researchId === chosenResearch) ?? options.find(item => item.models.some(model => model.modelId === selectedModelId))
    ?? options.find(item => item.status !== 'locked') ?? options[0];
  const candidateId = chosenCandidate ?? (option?.models.some(model => model.modelId === selectedModelId) ? selectedModelId : '');
  const candidate = option?.models.find(model => model.modelId === candidateId);
  const terms = STUDIO_TRIAL_METHODS[method];
  const name = (researchId: string) => CONTENT.research.find(item => item.id === researchId)?.name ?? researchId;
  const payload = option && candidate ? { kind: 'start_technology_trial' as const, researchId: option.researchId, modelId: candidate.modelId, method } : null;
  const preview = payload ? previewStudioTrial(game, payload) : null;
  const studyRole = CONTENT.research.find(item => item.id === option?.researchId)?.role ?? 'research';
  const tabs = option ? [
    { id: 'plan', label: 'Plan a trial', content: <>
      <p className="small-note">{option.description}</p>
      {option.outcome && <p className="small-note">Revealed strength · {OUTCOME[option.outcome]}</p>}
      {option.status === 'locked' && <p className="small-note">Complete {name(option.researchId)} research to test a matching design.</p>}
      {option.status === 'prototype' && <p className="small-note">Prototype forecasts vary this method’s effect by ±{points(option.rangeBps)}%. Models can be evaluated and used internally. An accepted trial opens paid service.</p>}
      {option.status === 'failed' && <p className="small-note">The method stays available for internal use. Another matching model can still prove it.</p>}
      {option.status !== 'proven' && <>
        <label className="line-control wide-select" htmlFor={`${id}-model`}>Trial model<select id={`${id}-model`} value={candidateId} disabled={!canAct || !option.models.length} onChange={event => setChosenCandidate(event.target.value)}>
          <option value="">{option.models.length ? 'Choose a paid-test model' : 'No qualified model yet'}</option>
          {candidateId && !candidate && <option value={candidateId} disabled>Selected model unavailable</option>}
          {option.models.map(model => <option key={model.modelId} value={model.modelId}>{model.name}</option>)}
        </select></label>
        <label className="line-control wide-select" htmlFor={`${id}-method`}>Trial method<select id={`${id}-method`} value={method} disabled={!canAct} onChange={event => setMethod(event.target.value as StudioTrialMethod)}>
          {Object.entries(STUDIO_TRIAL_METHODS).map(([key, item]) => <option key={key} value={key}>{item.name}{candidate?.usedMethods.includes(key as StudioTrialMethod) ? ' · already used on this version' : ''}</option>)}
        </select></label>
        {candidate && preview && <Metrics>
          <Metric label={`${DESIGN_SKILL_NAMES[candidate.metric]} from paid test`}>{candidate.expectedBps === null ? 'Paid test required' : `${points(candidate.expectedBps)} / 100`}</Metric>
          <Metric label="Trial target">{points(candidate.thresholdBps)} / 100</Metric>
          <Metric label="Trial uncertainty">±{points(preview.uncertaintyBps)} points</Metric>
          {preview.probabilityBps !== null && terms.canAccept && <Metric label="Chance of accepted proof">{points(preview.probabilityBps)}%</Metric>}
          <Metric label="Research compute required">{formatUnits(preview.requiredWork)} CUw</Metric>
          <Metric label={`${WORK_POINT_LABELS[studyRole]} points required`}>{formatWorkPoints(preview.requiredStaff)}</Metric>
        </Metrics>}
        {!terms.canAccept && <p className="small-note">A pilot gives an observation. Choose Controlled or Replication to prove the design.</p>}
        <ActionControl game={game} payload={payload} label="Start technology trial" canAct={canAct} onQueue={onQueue}
          emptyReason="Build a matching prototype, then pay for a capability test covering the trial skill." />
      </>}
      {option.status === 'prototype' && <ActionControl game={game} payload={{ kind: 'abandon_studio_experiment', researchId: option.researchId }}
        label="Abandon research bet" canAct={canAct} onQueue={onQueue} />}
    </> },
    { id: 'records', label: 'Trial records', content: <TrialRecords key={option.researchId} {...props} trials={trials.filter(trial => trial.researchId === option.researchId)} /> },
  ] : [];
  return <SystemWorkspace id={id} label="Experimental work" listLabel="Research bets" selectedId={option?.researchId ?? null}
    groups={[{ id: 'experiments', items: options.map(item => ({ id: item.researchId, title: item.name, badge: { label: STATUS[item.status] },
      lockedReason: item.status === 'locked' ? `Complete ${name(item.researchId)}` : null })) }]}
    onSelect={researchId => { setChosenResearch(researchId); setChosenCandidate(undefined); setActiveTab('plan'); }}
    detail={option ? { title: option.name, badge: { label: STATUS[option.status] }, tabsLabel: 'Experimental work views', tabs, activeTab, onTabChange: setActiveTab } : null} />;
}

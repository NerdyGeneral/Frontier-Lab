'use client';
import { isActiveLabJob } from '../contracts/wave1';

import { useId, useState } from 'react';
import type { EvaluationReport, ModelVersion } from '../contracts/types';
import { CHALLENGE_SKILLS, CHALLENGE_SKILL_NAMES, MODEL_CHALLENGES, modelChallengeDefinition } from '../content/model-challenges';
import type { SystemsChallengeSuiteId } from '../contracts/model-challenges';
import { getModelChallengeAchievements, getModelChallengeCaseViews, validateModelChallengeAdmission } from '../modules/model-challenges';
import { getAISystemMetrics } from '../modules/ai-systems';
import { formatUnits } from '../core/math';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { AISystemMetricsView, aiSystemName } from './ai-system-designer';
import { DevelopForGoalButton } from './development-workspace';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

export function ModelChallengeReportDetails({ report, model, view = 'all', caseOffset = 0, caseLimit = report.cases.length }: {
  report: EvaluationReport; model: ModelVersion; view?: 'all' | 'result' | 'cases'; caseOffset?: number; caseLimit?: number;
}) {
  const tier = modelChallengeDefinition(report.suiteId), receipt = report.challenge;
  if (!tier || !receipt) return null;
  const checks = getModelChallengeCaseViews(model, tier.id);
  const cases = <>
    <p className="small-note">Every case combines 70% of its main skill and 30% of its supporting skill, then checks execution reliability{tier.format ? ' and the stated operating constraint' : ''}. These are fixed game-authored tasks. Renaming or retesting unchanged ability cannot reroll them.</p>
    <ol className="case-list" start={caseOffset + 1}>{report.cases.slice(caseOffset, caseOffset + caseLimit).map((item, index) => {
      const task = checks[caseOffset + index];
      return <li key={item.id}><div><strong>{task.title}</strong><p className="small-note">Required: {task.requirementText}.</p><p className="small-note">Measured: {task.measurementText}.</p></div><span>{item.passed ? 'Passed' : 'Failed'}</span></li>;
    })}</ol>
  </>;
  if (view === 'cases') return <section className="model-report-case-content" aria-label="Challenge tasks and exact requirements"><h3>Challenge tasks and exact requirements</h3>{cases}</section>;
  return <section className="model-challenge-report" aria-label={tier.name + ' result'}>
    <h3>{receipt.passed ? `Achievement earned: ${receipt.earnedTitle}` : `${tier.name}: target not reached`}</h3>
    <p className="small-note">{receipt.passedCases} / {receipt.totalCases} cases passed. The title requires at least {receipt.requiredPasses} passes overall{tier.format ? ', including the operating limit in each passed workload' : ` and ${receipt.minimumPassesPerSkill} of 3 in every skill`}. Earned titles remain in this campaign’s save.</p>
    {!tier.format && <Metrics>{CHALLENGE_SKILLS.map(domain => <Metric key={domain} label={CHALLENGE_SKILL_NAMES[domain]}>{receipt.skills[domain].passed} / {receipt.skills[domain].total}</Metric>)}</Metrics>}
    {view === 'all' && <details className="inline-details"><summary>Challenge tasks and exact requirements</summary>{cases}</details>}
  </section>;
}

type ChallengeView = 'overview' | 'requirements' | 'result' | 'cases' | 'profile' | 'titles';

export function ModelChallengesPanel({ game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>) {
  const id = useId().replaceAll(':', ''), owner = game.playerCompanyId;
  const models = Object.values(game.slices.models.versions).filter(model => model.companyId === owner).sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.id.localeCompare(b.id));
  const [modelId, setModelId] = useState(models[0]?.id ?? '');
  const [challengeId, setChallengeId] = useState(MODEL_CHALLENGES.find(tier => tier.format)!.id);
  const [views, setViews] = useState<Record<string, ChallengeView>>({});
  const [pages, setPages] = useState<Record<string, number>>({});
  const selected = modelId ? models.find(model => model.id === modelId) : models[0];
  const tier = MODEL_CHALLENGES.find(item => item.id === challengeId)!;
  const view = views[tier.id] ?? 'overview';
  const achievements = getModelChallengeAchievements(game, owner);
  const report = Object.values(game.slices.models.reports).find(item => item.companyId === owner && item.modelId === selected?.id && item.suiteId === tier.id);
  const run = Object.values(game.slices.models.evaluationRuns).find(item => item.companyId === owner && item.modelId === selected?.id && item.suiteId === tier.id && isActiveLabJob(item.status));
  const reason = selected ? validateModelChallengeAdmission(game, owner, selected.id, tier.id)?.message : modelId ? 'This selected model is no longer available. Choose a replacement.' : 'Choose an owned model.';
  const earned = achievements.find(item => item.tierId === tier.tierId);
  const checks = selected ? getModelChallengeCaseViews(selected, tier.id) : [];
  const pageKey = tier.id + ':' + (selected?.id ?? modelId) + ':' + view;
  const count = view === 'requirements' ? checks.length : view === 'cases' ? report?.cases.length ?? 0 : achievements.length;
  const page = Math.min(pages[pageKey] ?? 0, Math.max(0, Math.ceil(count / 3) - 1));
  const panel = (value: ChallengeView) => ({ id: id + '-panel-' + value, role: 'tabpanel', 'aria-labelledby': id + '-tab-' + value, hidden: view !== value });
  return <Section title="Research challenges & achievements" id="model-challenges" className="challenge-workspace">
    <div className="challenge-selection">
      <label className="line-control" htmlFor={'challenge-model-' + id}>Challenge model<select id={'challenge-model-' + id} value={selected?.id ?? modelId} disabled={!models.length} onChange={event => setModelId(event.target.value)}>
        {!models.length && <option value="">No owned model</option>}
        {modelId && !selected && <option value={modelId}>Selected model unavailable</option>}
        {models.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
      </select></label>
      <label className="line-control" htmlFor={'challenge-suite-' + id}>Challenge<select id={'challenge-suite-' + id} value={tier.id} onChange={event => setChallengeId(event.target.value as typeof challengeId)}>
        <optgroup label="Systems workloads">{MODEL_CHALLENGES.filter(item => item.format).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>
        <optgroup label="Skill progression">{MODEL_CHALLENGES.filter(item => !item.format).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>
      </select></label>
    </div>
    <article className="model-challenge-card" aria-label={tier.name}>
      <div className="project-heading"><h3>{tier.name}</h3><span>{earned ? tier.title + ' earned' : tier.title}</span></div>
      <WorkspaceTabs id={id} label="Challenge views" value={view} onChange={next => setViews(previous => ({ ...previous, [tier.id]: next }))} items={[
        { id: 'overview', label: 'Overview' }, { id: 'requirements', label: 'Requirements' }, { id: 'result', label: 'Saved result' },
        { id: 'cases', label: 'Test cases' }, { id: 'profile', label: 'Model profile' }, { id: 'titles', label: 'Titles · ' + achievements.length },
      ]} />
      <div className="challenge-workspace-layout">
        <div className="challenge-view-content">
          <section {...panel('overview')}>
            <p className="small-note">{tier.description}</p>
            <Metrics><Metric label="Development compute">{formatUnits(tier.workCUw)} CUw</Metric><Metric label="Research points">{formatWorkPoints(tier.researchStaff)}</Metric><Metric label="Required cases">{tier.requiredPasses} / {tier.cases}</Metric>
              {!tier.format && <><Metric label="Combined skill checks">{tier.difficulty.map(value => value / 100).join(' / ')}</Metric><Metric label="Reliability checks">{tier.reliability.map(value => value / 100).join(' / ')}%</Metric><Metric label="Passes in every skill">{tier.minimumPassesPerSkill} / 3</Metric></>}
            </Metrics>
            <p className="small-note">A paid challenge measures this saved model and can earn a lasting title. It does not add skill points or replace a release test.</p>
            {tier.format && <DevelopForGoalButton canAct={canAct} goal={{ kind: 'system-challenge', id: tier.id as SystemsChallengeSuiteId }} />}
          </section>
          <section {...panel('requirements')}>
            {selected ? <><p className="small-note">{checks.filter(item => item.passed).length} / {checks.length} requirements met by {selected.name}. This planning comparison does not award evidence.</p>
              <WorkspacePager label="Challenge requirements" page={page} count={checks.length} size={3} onChange={next => setPages(previous => ({ ...previous, [pageKey]: next }))} />
              <ol className="systems-case-preview" start={page * 3 + 1}>{checks.slice(page * 3, page * 3 + 3).map((check, index) => <li key={page * 3 + index} data-met={check.passed}><strong>{check.title}</strong><p>Required: {check.requirementText}.</p><p>Current model: {check.measurementText}.</p><span>{check.passed ? 'Meets this workload' : 'Needs improvement'}</span></li>)}</ol>
            </> : <p className="small-note">Choose an owned model to compare its skills and operating limits.</p>}
          </section>
          <section {...panel('result')}>
            {report && selected ? <ModelChallengeReportDetails report={report} model={selected} view="result" caseLimit={0} /> : <p className="small-note">No saved report for this exact model and challenge. Run the paid test to earn a result.</p>}
          </section>
          <section {...panel('cases')}>
            {report && selected ? <><WorkspacePager label="Challenge test cases" page={page} count={report.cases.length} size={3} onChange={next => setPages(previous => ({ ...previous, [pageKey]: next }))} /><ModelChallengeReportDetails report={report} model={selected} view="cases" caseOffset={page * 3} caseLimit={3} /></> : <p className="small-note">Saved case outcomes appear after the paid challenge finishes. Planning checks are in Requirements.</p>}
          </section>
          <section {...panel('profile')}>
            {selected ? <><h4>{selected.name} · {aiSystemName(selected.modelDesign?.spec.system)}</h4><AISystemMetricsView metrics={getAISystemMetrics(selected)} label="Saved model performance" /></> : <p className="small-note">Choose an owned model to inspect its operating profile.</p>}
          </section>
          <section {...panel('titles')} className="model-achievement-shelf" aria-label="Earned challenge titles">
            {achievements.length ? <><WorkspacePager label="Earned titles" page={page} count={achievements.length} size={3} onChange={next => setPages(previous => ({ ...previous, [pageKey]: next }))} /><ul>{achievements.slice(page * 3, page * 3 + 3).map(achievement => <li key={achievement.tierId}><strong>{achievement.title}</strong> · Week {achievement.week} · {game.slices.models.versions[achievement.modelId]?.name ?? 'Saved model'}</li>)}</ul></> : <p className="small-note">No titles earned yet. Start with the Applied challenge after a paid capability test.</p>}
          </section>
        </div>
        <aside className="challenge-action" aria-label="Selected challenge action">
          {report ? <><h4>Result saved</h4><p className="small-note">Week {report.week} · {report.passedCases} / {report.cases.length} cases passed.</p><p className="small-note">One paid report per model and tier. Improve the model before attempting a failed tier again. Earned titles remain in this campaign.</p></> : run ? <>
            <h4>{run.status === 'paused' ? 'Challenge paused' : 'Evaluation in progress'}</h4>
            <p className="small-note">{formatUnits(run.completedWork)} / {formatUnits(run.requiredWork)} CUw · {formatWorkPoints(run.completedStaff)} / {formatWorkPoints(run.requiredStaff)} Research points.</p>
            {run.lastBottleneck && <p className="bottleneck">{run.lastBottleneck}</p>}
            <ActionControl game={game} payload={{ kind: 'set_job_paused', jobId: run.id, paused: run.status !== 'paused' }} label={run.status === 'paused' ? 'Resume challenge' : 'Pause challenge'} canAct={canAct} onQueue={onQueue} compact />
          </> : <>
            <h4>Run selected challenge</h4>
            {reason && <p className="bottleneck">{reason}</p>}
            <ActionControl game={game} payload={selected ? { kind: 'evaluate_model', modelId: selected.id, suiteId: tier.id } : null} label={'Run ' + tier.name.toLowerCase()} canAct={canAct} onQueue={onQueue} taskAction="evaluate-model" emptyReason={reason ?? 'Choose an owned model.'} />
          </>}
        </aside>
      </div>
    </article>
  </Section>;
}

'use client';

import { CONTENT } from '../content/catalog';
import { CHALLENGE_SKILLS, CHALLENGE_SKILL_NAMES, modelChallengeDefinition } from '../content/model-challenges';
import type { SystemsChallengeSuiteId } from '../contracts/model-challenges';
import type { EvaluationReport, ModelVersion } from '../contracts/types';
import { isActiveLabJob } from '../contracts/wave1';
import { formatUnits } from '../core/math';
import { getCertificationExams, getModelChallengeCaseViews, validateModelChallengeAdmission } from '../modules/model-challenges';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics } from './components';
import { DevelopForGoalButton } from './development-workspace';
import type { PanelProps } from './panels';

/** A saved exam result: the title it earned and, optionally, every task with its exact requirement. */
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
  if (view === 'cases') return <section className="model-report-case-content" aria-label="Exam tasks and exact requirements"><h3>Exam tasks and exact requirements</h3>{cases}</section>;
  return <section className="model-challenge-report" aria-label={tier.name + ' result'}>
    <h3>{receipt.passed ? `Achievement earned: ${receipt.earnedTitle}` : `${tier.name}: target not reached`}</h3>
    <p className="small-note">{receipt.passedCases} / {receipt.totalCases} cases passed. The title requires at least {receipt.requiredPasses} passes overall{tier.format ? ', including the operating limit in each passed workload' : ` and ${receipt.minimumPassesPerSkill} of 3 in every skill`}. Earned titles remain in this campaign’s save.</p>
    {!tier.format && <Metrics>{CHALLENGE_SKILLS.map(domain => <Metric key={domain} label={CHALLENGE_SKILL_NAMES[domain]}>{receipt.skills[domain].passed} / {receipt.skills[domain].total}</Metric>)}</Metrics>}
    {view === 'all' && <details className="inline-details"><summary>Exam tasks and exact requirements</summary>{cases}</details>}
  </section>;
}

const researchName = (id: string) => CONTENT.research.find(item => item.id === id)?.name ?? 'the required research';
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';

/** The seven certification exams: cost, requirements, reward, the briefs that need them, and a run
 * for the selected model. Each exam is one expandable row. */
export function CertificationExams({ game, canAct, onQueue, model }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { model: ModelVersion | null }) {
  const exams = getCertificationExams(game);
  const held = exams.filter(exam => exam.held);
  return <div className="models-exams">
    <p className="small-note">{held.length ? `Titles held: ${held.map(exam => exam.title).join(', ')}.` : 'No titles held yet. Start with the Applied exam after a paid capability test.'} Each exam measures one saved model once; a title stays with the lab for the campaign.</p>
    <ul className="models-exam-list">{exams.map(exam => {
      const tier = modelChallengeDefinition(exam.suiteId)!;
      const report = model ? Object.values(game.slices.models.reports).find(item => item.companyId === game.playerCompanyId && item.modelId === model.id && item.suiteId === exam.suiteId) : undefined;
      const run = model ? Object.values(game.slices.models.evaluationRuns).find(item => item.companyId === game.playerCompanyId && item.modelId === model.id && item.suiteId === exam.suiteId && isActiveLabJob(item.status)) : undefined;
      const reason = model ? validateModelChallengeAdmission(game, game.playerCompanyId, model.id, exam.suiteId)?.message : 'Choose a model in the table first.';
      const checks = model ? getModelChallengeCaseViews(model, exam.suiteId) : [];
      const requirements = [researchName(exam.requires.research), exam.requires.previousTier ? `the ${exams.find(item => item.tierId === exam.requires.previousTier)?.title ?? 'previous'} title` : '', 'a paid capability report of the model'].filter(Boolean);
      return <li key={exam.suiteId} id={'models-exam-' + exam.tierId} data-exam={exam.tierId}>
        <details className="models-exam">
          <summary><strong>{exam.name}</strong><span>{exam.held ? exam.title + ' held' : exam.title}</span><span>{formatUnits(exam.cost.workCUw)} CUw · {formatWorkPoints(exam.cost.researchStaff)} Research points</span></summary>
          <div className="models-exam-body">
            <p className="small-note">{exam.description}</p>
            <Metrics>
              <Metric label="Cost">{formatUnits(exam.cost.workCUw)} development CUw · {formatWorkPoints(exam.cost.researchStaff)} Research points · no cash fee</Metric>
              <Metric label="Requires">{requirements.join(', ')}</Metric>
              <Metric label="Reward">{exam.reward ? `+${percent(exam.reward.offerValueBonusBps)} offer value while you serve a tested model; +${percent(exam.reward.trustGainBps)} trust once` : exam.unlocks ?? 'The title'}</Metric>
              <Metric label="Customer briefs that need it">{exam.requiredByBriefs.length ? exam.requiredByBriefs.map(brief => brief.title).join(', ') : 'None'}</Metric>
              <Metric label="Pass mark">{tier.requiredPasses} of {tier.cases} cases</Metric>
            </Metrics>
            {exam.held && <p className="small-note">Earned in Week {exam.held.week} by {game.slices.models.versions[exam.held.modelId]?.name ?? 'a saved model'}.</p>}
            {model && <p className="small-note">{model.name} meets {checks.filter(item => item.passed).length} of {checks.length} task requirements today. This planning check awards nothing.</p>}
            {tier.format && <DevelopForGoalButton canAct={canAct} goal={{ kind: 'system-challenge', id: exam.suiteId as SystemsChallengeSuiteId }} />}
            {report && model ? <ModelChallengeReportDetails report={report} model={model} />
              : run ? <div className="models-run"><span>{run.status === 'paused' ? 'Exam paused' : 'Exam in progress'} · {formatUnits(run.completedWork)} / {formatUnits(run.requiredWork)} CUw</span>
                {run.lastBottleneck && <span className="bottleneck">{run.lastBottleneck}</span>}
                <ActionControl game={game} payload={{ kind: 'set_job_paused', jobId: run.id, paused: run.status !== 'paused' }} label={run.status === 'paused' ? 'Resume exam' : 'Pause exam'} canAct={canAct} onQueue={onQueue} compact /></div>
                : <>{reason && <p className="bottleneck">{reason}</p>}
                  <ActionControl game={game} payload={model ? { kind: 'evaluate_model', modelId: model.id, suiteId: exam.suiteId } : null} label={model ? `Enter ${model.name} for the ${exam.name.toLowerCase()}` : 'Enter a model'}
                    canAct={canAct} onQueue={onQueue} taskAction="evaluate-model" emptyReason={reason ?? 'Choose a model in the table first.'} /></>}
          </div>
        </details>
      </li>;
    })}</ul>
  </div>;
}

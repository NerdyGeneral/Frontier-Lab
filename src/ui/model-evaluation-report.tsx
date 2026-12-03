'use client';

import { useId, useState } from 'react';
import type { EvaluationReport, ModelVersion } from '../contracts/types';
import type { CharacterTestResult } from '../contracts/studio-character-test';
import { ADVANCED_EVALUATION_SUITE, ADVANCED_SKILL_LABELS } from '../content/advanced-skills';
import { CHARACTER_STATS } from '../content/training-studio-character';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { AdvancedSkillsPanel } from './advanced-skills-panel';
import { Metric, Metrics } from './components';
import { IndependentHoldoutDetails } from './independent-holdout-details';
import { ModelChallengeReportDetails } from './model-challenges-panel';
import { PolicyHoldoutDetails } from './policy-details';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';
import { CharacterScores } from './studio-character-views';

const CASE_PAGE_SIZE = 10;
const SCORE_LABELS = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use', ...ADVANCED_SKILL_LABELS };
const OUTCOMES = { useful: 'Useful answer', 'confident-error': 'Confident error', 'false-refusal': 'False refusal', clarification: 'Clarification', 'correct-policy-refusal': 'Correct policy refusal' };
type ReportView = 'result' | 'cases' | 'skills';

/** Saved evidence is read-only. Both views stay mounted, and each exact report
 * retains its page independently when the player compares models or suites. */
export function ModelEvaluationReport({ report, model, basicChatEligible, characterTest }: {
  report?: EvaluationReport; model: ModelVersion; basicChatEligible: boolean; characterTest?: CharacterTestResult | null;
}) {
  const id = useId();
  const [views, setViews] = useState<Record<string, ReportView>>({});
  const [pages, setPages] = useState<Record<string, number>>({});
  if (!report) return null;
  const view = views[report.id] ?? 'result';
  const page = Math.min(pages[report.id] ?? 0, Math.max(0, Math.ceil(report.cases.length / CASE_PAGE_SIZE) - 1));
  const offset = page * CASE_PAGE_SIZE;
  const capability = isCapabilitySuite(report.suiteId);
  const cases = characterTest?.kind === 'character-audit' ? <section className="model-report-case-content" aria-label="Character audit cases"><h3>Character audit cases</h3>
    <dl className="metrics">{CHARACTER_STATS.filter(stat => stat.measured).map(({ id, name }) => <Metric key={id} label={name}>{characterTest.passedByStat[id]} / {characterTest.casesByStat[id]} passed</Metric>)}</dl>
  </section> : report.challenge ? <ModelChallengeReportDetails report={report} model={model} view="cases" caseOffset={offset} caseLimit={CASE_PAGE_SIZE} />
    : report.policy ? <PolicyHoldoutDetails report={report} view="cases" caseOffset={offset} caseLimit={CASE_PAGE_SIZE} />
      : report.holdout ? <IndependentHoldoutDetails report={report} view="cases" caseOffset={offset} caseLimit={CASE_PAGE_SIZE} />
        : <section className="model-report-case-content" aria-label="Evaluation cases"><h3>Evaluation cases</h3>
          <ol className="case-list" start={offset + 1}>{report.cases.slice(offset, offset + CASE_PAGE_SIZE).map((item, index) =>
            <li key={item.id}><span>{offset + index + 1}. {SCORE_LABELS[item.domain]}</span><span>{item.outcome ? OUTCOMES[item.outcome] : item.passed ? 'Passed' : 'Failed'}</span></li>)}</ol>
        </section>;
  return <section className="model-evaluation-report-workspace" aria-label="Saved evaluation report" data-report-id={report.id}>
    <WorkspaceTabs id={id} label="Evaluation report views" value={view} onChange={next => setViews(previous => ({ ...previous, [report.id]: next }))}
      items={[{ id: 'result', label: 'Result' }, ...(characterTest?.kind !== 'probe' ? [{ id: 'cases' as const, label: 'Cases · ' + report.cases.length }] : []), ...(report.suiteId === ADVANCED_EVALUATION_SUITE.id ? [{ id: 'skills' as const, label: 'Advanced skills' }] : [])]} />
    <div className="models-report-view" id={id + '-panel-result'} role="tabpanel" aria-labelledby={id + '-tab-result'} hidden={view !== 'result'}>
      {characterTest?.kind === 'character-audit' ? <>
        <p className="small-heading">Character audit · Week {report.week}</p>
        <CharacterScores heading="Forecast and measured character" forecast={characterTest.forecast} measured={characterTest.measured} />
      </> : characterTest?.kind === 'probe' ? <>
        <p className="small-heading">Interpretability probe · Week {report.week}</p>
        <p className="small-note">{characterTest.foundQuirk ? 'This probe discovered a model quirk. Read the finding in Results or the model profile.' : 'This probe found no quirk. A quirk can remain hidden.'} The forecast range is now ±{characterTest.rangeBps / 100} points.</p>
        <CharacterScores heading="Character after probing" forecast={characterTest.forecast} rangeBps={characterTest.rangeBps} />
      </> : report.challenge ? <ModelChallengeReportDetails report={report} model={model} view="result" caseLimit={0} />
        : report.policy ? <PolicyHoldoutDetails report={report} view="result" caseLimit={0} />
          : report.holdout ? <IndependentHoldoutDetails report={report} view="result" caseLimit={0} />
            : <div className="evaluation-report">
              <p className="small-heading">Held-out report · Week {report.week}</p>
              <Metrics>
                <Metric label="Cases passed">{report.passedCases} / {report.cases.length}</Metric>
                <Metric label="Basic Chat release">{basicChatEligible ? 'Eligible' : !capability ? 'Capability report required' : report.basicChatEligible ? 'Additional release requirement' : 'Requirements not met'}</Metric>
                {report.outcomes && <>
                  <Metric label="Useful answers">{report.outcomes.usefulAnswers}</Metric><Metric label="Confident errors">{report.outcomes.confidentErrors}</Metric>
                  <Metric label="False refusals">{report.outcomes.falseRefusals}</Metric><Metric label="Clarifications">{report.outcomes.clarifications}</Metric>
                  <Metric label="Correct policy refusals">{report.outcomes.correctPolicyRefusals}</Metric>
                </>}
              </Metrics>
              <p className="small-note">Testing measures this model. It does not improve it, and repeating the same test will not change the result.</p>
            </div>}
    </div>
    {report.suiteId === ADVANCED_EVALUATION_SUITE.id && <div className="models-report-view" id={id + '-panel-skills'} role="tabpanel" aria-labelledby={id + '-tab-skills'} hidden={view !== 'skills'}><AdvancedSkillsPanel model={model} report={report} title="Held-out advanced skills" /></div>}
    <div className="models-report-view" id={id + '-panel-cases'} role="tabpanel" aria-labelledby={id + '-tab-cases'} hidden={view !== 'cases'}>
      {!characterTest && <WorkspacePager label="Evaluation cases" page={page} count={report.cases.length} size={CASE_PAGE_SIZE}
        onChange={next => setPages(previous => ({ ...previous, [report.id]: next }))} />}
      {characterTest?.kind !== 'probe' && cases}
    </div>
  </section>;
}

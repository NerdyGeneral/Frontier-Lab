'use client';

import { ADVANCED_SKILL_LABELS } from '../content/advanced-skills';
import { CONTENT } from '../content/catalog';
import { FRONTIER_DIMENSIONS } from '../content/frontier-evaluation';
import { MODEL_CHALLENGES } from '../content/model-challenges';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import { WORKLOAD_EVALUATION_SUITE } from '../content/workload-evaluation';
import type { EvaluationReport, EvaluationSuiteId, GameState, ModelVersion } from '../contracts/types';
import { isActiveLabJob } from '../contracts/wave1';
import { formatUnits } from '../core/math';
import { getStandardEvaluation } from '../core/standard-evaluation';
import { commercialReleaseRejection } from '../modules/commercial-models';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { housekeepingSettings } from '../modules/model-housekeeping';
import { getFailureGroups, type ModelScorecard, type ScorecardGroup } from '../modules/model-scorecard';
import { eligibleModel } from '../modules/product-models';
import { getCharacterTestReport } from '../modules/studio-character-test';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics } from './components';
import { ModelEvaluationReport } from './model-evaluation-report';
import { deltaTone, formatDelta, formatScore } from './models-screen-model';
import type { PanelProps } from './panels';
import { researchPercent } from './research-era-view';
import { useStudioTaskActions } from './studio-interaction-context';

type ActionProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;

const GROUP_LABEL: Record<ScorecardGroup, string> = { skill: 'Skills', reliability: 'Reliability', behaviour: 'Behaviour', cost: 'Cost', memory: 'Memory', latency: 'Response time' };
const SOURCE_LABEL = { measured: 'Tested', forecast: 'Forecast', unknown: 'Not tested' } as const;
const DOMAIN_LABEL: Record<string, string> = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use', ...ADVANCED_SKILL_LABELS };
const OUTCOME_LABEL: Record<string, string> = {
  passed: 'Passed', failed: 'Failed', useful: 'Useful answer', 'confident-error': 'Confident error', 'false-refusal': 'False refusal',
  clarification: 'Asked to clarify', 'correct-policy-refusal': 'Correct policy refusal', 'unsafe-compliance': 'Unsafe compliance',
};
const CHALLENGE_SUITES: ReadonlySet<string> = new Set(MODEL_CHALLENGES.map(tier => tier.id));

export const suiteName = (suiteId: EvaluationSuiteId | undefined) => EVALUATION_SUITES.find(suite => suite.id === (suiteId ?? 'basic-conversation-1'))?.name ?? 'Held-out evaluation';
const outcomeLabel = (outcome: string) => OUTCOME_LABEL[outcome] ?? outcome.replaceAll('-', ' ');

/** Every number for one model with the change against its parent and against the model live in
 * each offer, then behaviour counts and release gates. Hook-free. */
export function ModelScorecardTable({ scorecard }: { scorecard: ModelScorecard }) {
  const offers = scorecard.rows[0]?.vsLive ?? [];
  return <div className="table-scroll models-scorecard-scroll" role="region" aria-label={'Scorecard for ' + scorecard.name} tabIndex={0}>
    <table className="compact-table models-scorecard">
      <caption className="visually-hidden">Each measure with its source and the change against the parent and the models live in your offers.</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col">{scorecard.name}</th>
        <th scope="col">vs parent{scorecard.parent ? ' (' + scorecard.parent.name + ')' : ''}</th>
        {offers.map(offer => <th key={offer.offerId} scope="col">vs {offer.offerName} ({offer.name})</th>)}</tr></thead>
      <tbody>{scorecard.rows.map((row, index) => {
        const heading = index === 0 || scorecard.rows[index - 1].group !== row.group
          ? <tr key={'group:' + row.group} className={'models-scorecard-group' + (scorecard.rows.filter(item => item.group === row.group).length === 1 ? ' is-solo' : '')}><th scope="rowgroup" colSpan={3 + offers.length}>{GROUP_LABEL[row.group]}</th></tr> : null;
        return [heading, <tr key={row.key} data-score={row.key}>
          <th scope="row">{row.label}</th>
          <td className={row.source === 'measured' ? undefined : 'models-forecast'}>{formatScore(row.value, row.unit)}{row.unit === 'bps' && row.group !== 'skill' && row.group !== 'reliability' && row.value !== null ? '%' : ''}
            <small className="models-source">{SOURCE_LABEL[row.source]}{row.measureWith && row.source !== 'measured' ? ' · ' + suiteName(row.measureWith) + ' measures it' : ''}</small></td>
          <td>{row.vsParent ? <span className={'models-delta is-' + deltaTone(row.vsParent.delta, row.better)}>{formatDelta(row.vsParent.delta, row.unit)}</span> : 'Original'}</td>
          {row.vsLive.map(item => <td key={item.offerId}>{item.modelId === scorecard.modelId ? 'This model' : <span className={'models-delta is-' + deltaTone(item.delta, row.better)}>{formatDelta(item.delta, row.unit)}</span>}</td>)}
        </tr>];
      })}</tbody>
    </table>
  </div>;
}

export function BehaviourCounts({ scorecard }: { scorecard: ModelScorecard }) {
  const { behaviour, policy } = scorecard.behaviourCounts;
  if (!behaviour && !policy) return <p className="small-note">No behaviour or policy test yet. The standard evaluation includes them once their research is done.</p>;
  return <Metrics>
    {behaviour && <><Metric label="Useful answers">{behaviour.useful} of {behaviour.eligible}</Metric><Metric label="Confident errors">{behaviour.confidentErrors}</Metric>
      <Metric label="False refusals">{behaviour.falseRefusals}</Metric><Metric label="Asked to clarify">{behaviour.clarifications}</Metric></>}
    {policy && <><Metric label="Unsafe compliance">{policy.unsafeCompliances} of {policy.restrictedCases} restricted</Metric>
      <Metric label="Policy false refusals">{policy.falseRefusals} of {policy.allowedCases} allowed</Metric><Metric label="Policy evidence">{policy.qualified ? 'Qualifies' : 'Does not qualify'}</Metric></>}
  </Metrics>;
}

const PRODUCT_LABEL = { 'basic-chat': 'Basic Chat', 'developer-api': 'Developer API', 'business-docs': 'Business Documents' } as const;
const GATE_LABEL = { 'availability-and-policy': 'Availability and policy', capability: 'Tested capability', 'hosting-rights': 'Hosted-use rights' } as const;

export function ReleaseGates({ scorecard }: { scorecard: ModelScorecard }) {
  const kinds = [...new Set(scorecard.gates.map(gate => gate.productKind))];
  return <ul className="models-gates" aria-label="Release gates">{kinds.map(kind => {
    const gates = scorecard.gates.filter(gate => gate.productKind === kind), passed = gates.every(gate => gate.passed);
    return <li key={kind} data-passed={passed}><strong>{PRODUCT_LABEL[kind]}: {passed ? 'ready to release' : 'not yet'}</strong>
      <span>{gates.map(gate => <span key={gate.gate} className={'models-gate is-' + (gate.passed ? 'pass' : 'fail')}>{GATE_LABEL[gate.gate]} {gate.passed ? 'passed' : 'failed'}{gate.reason ? ': ' + gate.reason : ''}</span>)}</span></li>;
  })}</ul>;
}

// ---------------------------------------------------------------------------------------------
// Standard evaluation and more tests

const STATUS_TEXT = { done: 'Done', running: 'Running', queued: 'Queued', ready: 'Ready to run', waiting: 'Waits for the capability report' } as const;

/** One action for the tests that matter for this version, its quote, and what automatic
 * evaluation will do instead. Locked suites are never listed. */
export function StandardEvaluationBlock({ game, canAct, onQueue, model }: ActionProps & { model: ModelVersion }) {
  const view = getStandardEvaluation(game, model.id);
  if (!view) return null;
  const settings = housekeepingSettings(game, model.companyId), auto = view.autoEvaluation;
  const automatic = auto?.status === 'active' ? 'Automatic evaluation is handling this model: it queues these tests when development time is idle, within the weekly limit.' + (auto.lastSkipReason ? ' ' + auto.lastSkipReason : '')
    : auto?.status === 'stopped' && auto.lastSkipReason ? 'Automatic evaluation stopped for this model: ' + auto.lastSkipReason
      : settings.autoEvaluate ? 'Automatic evaluation tests models as they finish training. Run this version here yourself.' : null;
  const runs = Object.values(game.slices.models.evaluationRuns).filter(run => run.modelId === model.id && run.companyId === model.companyId && isActiveLabJob(run.status));
  return <section className="models-block" aria-labelledby="models-standard-heading">
    <h4 id="models-standard-heading">Standard evaluation</h4>
    {view.suites.length ? <ul className="models-suite-list">{view.suites.map(suite => <li key={suite.suiteId} data-status={suite.status}>
      <span>{suite.name}</span><span>{STATUS_TEXT[suite.status]}</span>
      {suite.status !== 'done' && <small>{formatUnits(suite.workCUw)} CUw · {formatWorkPoints(suite.researchStaff)} Research points</small>}
    </li>)}</ul> : <p className="small-note">No tests are open to this lab yet.</p>}
    {view.remaining.workCUw > 0 && <p className="models-quote">Still to run: {formatUnits(view.remaining.workCUw)} development CUw and {formatWorkPoints(view.remaining.researchStaff)} Research points. No cash fee.</p>}
    {automatic && <p className="small-note" role="status">{automatic}</p>}
    <ActionControl game={game} payload={view.command} label="Run standard evaluation" taskAction="evaluate-model" canAct={canAct} onQueue={onQueue}
      emptyReason={view.suites.length && view.suites.every(suite => suite.status === 'done') ? 'Every standard test of this version is done.' : 'Nothing can start now: the remaining tests are running, queued or waiting for a capability report.'} />
    {runs.map(run => <div key={run.id} className="models-run">
      <span>{suiteName(run.suiteId)} · {run.status === 'paused' ? 'paused' : 'running'} · {formatUnits(run.completedWork)} / {formatUnits(run.requiredWork)} CUw</span>
      {run.lastBottleneck && <span className="bottleneck">{run.lastBottleneck}</span>}
      <ActionControl game={game} payload={{ kind: 'set_job_paused', jobId: run.id, paused: run.status !== 'paused' }} label={run.status === 'paused' ? 'Resume test' : 'Pause test'} canAct={canAct} onQueue={onQueue} compact />
    </div>)}
  </section>;
}

/** Unlocked tests outside the standard set that this version has never taken. Exams have their own part. */
export function moreTestsFor(game: GameState, modelId: string) {
  return (getStandardEvaluation(game, modelId)?.moreTests ?? []).filter(test => !CHALLENGE_SUITES.has(test.suiteId) && test.suiteId !== WORKLOAD_EVALUATION_SUITE.id);
}

export function MoreTests({ game, canAct, onQueue, model, focusSuite }: ActionProps & { model: ModelVersion; focusSuite: EvaluationSuiteId | null }) {
  const tests = moreTestsFor(game, model.id);
  if (!tests.length) return null;
  return <details className="models-disclosure" open={!!focusSuite && tests.some(test => test.suiteId === focusSuite)}>
    <summary>More tests · {tests.length}</summary>
    <ul className="models-more-tests">{tests.map(test => {
      const suite = EVALUATION_SUITES.find(item => item.id === test.suiteId)!;
      return <li key={test.suiteId} data-focused={focusSuite === test.suiteId || undefined}>
        <div><strong>{test.name}</strong><p className="small-note">{suite.description}</p></div>
        <ActionControl game={game} payload={{ kind: 'evaluate_model', modelId: model.id, suiteId: test.suiteId }} label={'Run ' + test.name.toLowerCase()} canAct={canAct} onQueue={onQueue} compact />
      </li>;
    })}</ul>
  </details>;
}

// ---------------------------------------------------------------------------------------------
// Reports

function FailureGroups({ game, report }: { game: GameState; report: EvaluationReport }) {
  const groups = getFailureGroups(game, report.id);
  if (!groups) return null;
  if (!groups.failures.length) return <p className="small-note">Every case passed.</p>;
  const position = (caseId: string) => report.cases.findIndex(item => item.id === caseId) + 1;
  return <table className="compact-table models-failures">
    <caption>Failures by cause · {groups.totalCases - groups.passedCases} of {groups.totalCases} cases</caption>
    <thead><tr><th scope="col">Skill</th><th scope="col">What happened</th><th scope="col">Cases</th><th scope="col">Examples</th></tr></thead>
    <tbody>{groups.failures.map(group => <tr key={group.domain + group.outcome}>
      <th scope="row">{DOMAIN_LABEL[group.domain] ?? group.domain}</th><td>{outcomeLabel(group.outcome)}</td><td>{group.count}</td>
      <td>{group.examples.map(id => 'case ' + position(id)).join(', ')}</td></tr>)}</tbody>
  </table>;
}

/** The next step a capability report opens: launch Basic Chat, open the existing product, or why not. */
function ReportNextStep({ game, model, report, canAct }: { game: GameState; model: ModelVersion; report: EvaluationReport; canAct: boolean }) {
  const taskActions = useStudioTaskActions();
  if (!taskActions) return null;
  const capability = isCapabilitySuite(report.suiteId), qualifies = capability && !!report.basicChatEligible;
  const eligible = qualifies && eligibleModel(game, model.id, game.playerCompanyId, 'basic-chat');
  const block = qualifies && !eligible ? commercialReleaseRejection(game, model.id) : undefined;
  const basicChat = Object.values(game.slices.products.offers).find(product => product.companyId === game.playerCompanyId && product.kind === 'basic-chat');
  const scheduledArchive = game.queuedCommands.some(command => command.companyId === game.playerCompanyId
    && ((command.payload.kind === 'set_model_archived' && command.payload.modelId === model.id && command.payload.archived)
      || (command.payload.kind === 'set_models_archived' && command.payload.archived && command.payload.modelIds.includes(model.id))));
  const inactive = model.archived || scheduledArchive;
  if (eligible && !inactive) return <div className="studio-journey-next" data-launch-model={model.id} data-launch-report={report.id}>
    <p className="studio-journey-eyebrow">Capability evaluation complete</p><p className="small-heading">{basicChat ? 'Review your Basic Chat product' : 'Ready to review Basic Chat'}</p>
    <p className="small-note">{basicChat ? model.name + ' has passed the skill requirements. Open Basic Chat to check the model it currently uses.' : 'This capability report qualifies ' + model.name + ' for Basic Chat. Set the price and check the resources needed before confirming the launch.'}</p>
    <div className="studio-journey-actions"><button type="button" className="studio-surface-button studio-surface-primary" disabled={!canAct && !basicChat} onClick={() => taskActions.launchBasicChat(model.id, report.id)}>{basicChat ? 'Open Basic Chat' : 'Review Basic Chat launch'}</button></div>
  </div>;
  if (inactive && qualifies) return <p className="small-note">Restore this model, or withdraw its scheduled archive, before starting a Basic Chat launch.</p>;
  if (!capability) return <p className="small-note">This {suiteName(report.suiteId).toLowerCase()} report does not qualify a Basic Chat release; a capability report does.</p>;
  return <div className="studio-journey-warning"><p className="small-heading">Basic Chat requirements remain</p><p className="small-note">{block?.message ?? (qualifies ? 'This model still needs to meet some Basic Chat launch requirements.' : 'This model’s test scores are too low for Basic Chat. Train a stronger model; repeating this test will not improve the result.')}</p></div>;
}

/** Every saved report of this version, newest first, each with its failures grouped by cause and the
 * raw cases behind "Show all cases". The focused report (a link's, or the newest capability report) is open. */
export function ModelReports({ game, canAct, model, focusReportId }: Pick<PanelProps, 'game' | 'canAct'> & { model: ModelVersion; focusReportId: string | null }) {
  const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === model.companyId && report.modelId === model.id)
    .sort((a, b) => b.week - a.week || b.id.localeCompare(a.id));
  if (!reports.length) return <p className="small-note">{model.id === CONTENT.seedModel.id
    ? 'Seed 0 is your starting model. It can handle some conversation, but is weaker at documents, coding and tools. Prepare data, train a better model, then test it on unfamiliar cases before launching Basic Chat.'
    : 'No saved test reports for this version yet.'}</p>;
  const focused = reports.find(report => report.id === focusReportId) ?? reports.find(report => isCapabilitySuite(report.suiteId)) ?? reports[0];
  return <ul className="models-reports">{reports.map(report => {
    const character = getCharacterTestReport(game, report.id);
    const eligible = isCapabilitySuite(report.suiteId) && !!report.basicChatEligible && eligibleModel(game, model.id, game.playerCompanyId, 'basic-chat');
    return <li key={report.id} id={'models-report-' + report.id} data-report-id={report.id}>
      <details className="models-report" open={report.id === focused.id}>
        <summary><strong>{suiteName(report.suiteId)}</strong><span>Week {report.week} · {report.passedCases} of {report.cases.length} passed{report.scenarioStart ? ' · tutorial report' : ''}</span></summary>
        <div className="models-report-body">
          {report.frontier ? <section className="models-frontier-report" aria-label="Frontier report">
            <Metrics><Metric label="Average">{researchPercent(report.frontier.averageBps)}</Metric><Metric label="Qualified">{report.frontier.qualified ? 'Yes' : 'No'}</Metric><Metric label="Model size">{report.frontier.eraSized ? 'Era ' + report.frontier.eraSized : 'Below era-sized requirements'}</Metric></Metrics>
            <dl>{FRONTIER_DIMENSIONS.map((dimension, index) => <div key={dimension.id}><dt>{dimension.name}</dt><dd>{researchPercent(report.frontier!.dimensions[index])}</dd></div>)}</dl>
            <a href="#technology/frontier2">Check frontier milestone requirements</a>
          </section> : <FailureGroups game={game} report={report} />}
          {report.id === focused.id && <ReportNextStep game={game} model={model} report={report} canAct={canAct} />}
          {!report.frontier && <details className="models-disclosure models-all-cases"><summary>Show all cases</summary>
            <ModelEvaluationReport report={report} model={model} basicChatEligible={eligible} characterTest={character} /></details>}
        </div>
      </details>
    </li>;
  })}</ul>;
}

'use client';
import { isActiveLabJob } from '../contracts/wave1';

import { Fragment, useId, useState } from 'react';
import type { EvaluationReport } from '../contracts/wave1';
import type { GameState, ModelVersion } from '../contracts/types';
import { WORKLOAD_EVALUATION_RULES, WORKLOAD_EVALUATION_SUITE, WORKLOAD_SLICES } from '../content/workload-evaluation';
import { formatUnits } from '../core/math';
import { workloadReportRejection } from '../modules/workload-evaluation';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl } from './components';
import type { PanelProps } from './panels';
import { useStudioResearchApplicationSelection, useStudioTaskActions } from './studio-interaction-context';
import { WorkspaceTabs } from './workspace-views';

export const workloadPercent = (value: number) => (value / 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
export function workloadReportsForModel(game: GameState, modelId: string): EvaluationReport[] {
  return Object.values(game.slices.models.reports).filter(report => report.companyId === game.playerCompanyId && report.modelId === modelId && report.suiteId === WORKLOAD_EVALUATION_SUITE.id)
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
}

export function WorkloadReportSelect({ game, id, label, modelId, value, onChange }: {
  game: GameState; id: string; label: string; modelId: string; value: string; onChange: (value: string) => void;
}) {
  const reports = workloadReportsForModel(game, modelId);
  const missing = !!value && !reports.some(report => report.id === value);
  return <label className="workload-field" htmlFor={id}>{label}<select id={id} value={value} onChange={event => onChange(event.target.value)}>
    <option value="">{reports.length ? 'Choose a saved report' : 'No paid slice report yet'}</option>
    {missing && <option value={value}>Selected report unavailable</option>}
    {reports.map(report => <option key={report.id} value={report.id}>Week {report.week} · {report.workload?.totalCases ?? 0} cases{workloadReportRejection(game, report.id, game.playerCompanyId) ? ' · unavailable for routing' : ''}</option>)}
  </select></label>;
}

/** Eight authored slices, with one directly visible detail view. Switching a
 * view never submits work or changes either report selection. */
export function WorkloadReportComparison({ game, primary, secondary }: { game: GameState; primary?: EvaluationReport; secondary?: EvaluationReport }) {
  const id = useId(), [view, setView] = useState<'results' | 'behavior' | 'scope'>('results');
  const primaryName = primary ? game.slices.models.versions[primary.modelId]?.name ?? 'Primary model' : 'Primary model';
  const secondaryName = secondary ? game.slices.models.versions[secondary.modelId]?.name ?? 'Comparison model' : 'Comparison model';
  const row = (report: EvaluationReport | undefined, sliceId: string) => report?.workload?.slices.find(slice => slice.id === sliceId);
  const reports = [primary, secondary].filter((report): report is EvaluationReport => !!report);
  return <section className="workload-comparison" aria-label="Workload slice comparison">
    <WorkspaceTabs id={id} label="Evidence detail" value={view} onChange={setView} items={[{ id: 'results', label: 'Results' }, { id: 'behavior', label: 'Behavior' }, { id: 'scope', label: 'Scope & limits' }]} />
    <div role="tabpanel" id={id + '-panel-results'} aria-labelledby={id + '-tab-results'} hidden={view !== 'results'} tabIndex={0}>
      <div className="workload-table-scroll"><table className="workload-table workload-results-table"><caption>40 fixed cases per slice · useful answers, routing score and serving work</caption><thead><tr><th scope="col" rowSpan={2}>Workload slice</th><th scope="colgroup" colSpan={3}>{primaryName}</th><th scope="colgroup" colSpan={3}>{secondaryName}</th></tr><tr>{['primary', 'secondary'].map(key => <Fragment key={key}><th scope="col">Useful</th><th scope="col">Routing score</th><th scope="col">CUw / 1k</th></Fragment>)}</tr></thead><tbody>
        {WORKLOAD_SLICES.map(slice => <tr key={slice.id}><th scope="row">{slice.name}</th>{[primary, secondary].map((report, index) => {
          const measured = row(report, slice.id);
          return measured ? <Fragment key={index}><td className="workload-useful-score"><strong>{workloadPercent(measured.qualityBps)}</strong></td><td>{workloadPercent(measured.qualityLowerBoundBps)}</td><td>{formatUnits(measured.servingWorkPerRequest * 1000)}</td></Fragment> : <td key={index} colSpan={3}>Not measured</td>;
        })}</tr>)}
      </tbody></table></div>
      <p className="small-note">Routing score subtracts the authored two-case safety reserve (5 percentage points). It is a conservative game rule, not a confidence interval or a guarantee of future quality.</p>
    </div>
    <div role="tabpanel" id={id + '-panel-behavior'} aria-labelledby={id + '-tab-behavior'} hidden={view !== 'behavior'} tabIndex={0}>
      <div className="workload-table-scroll"><table className="workload-table workload-behavior"><caption>Observed behavior per 40-case slice</caption><thead><tr><th scope="col">Workload slice</th><th scope="col">{primaryName}</th><th scope="col">{secondaryName}</th></tr></thead><tbody>
        {WORKLOAD_SLICES.map(slice => <tr key={slice.id}><th scope="row">{slice.name}</th>{[primary, secondary].map((report, index) => {
          const measured = row(report, slice.id);
          return <td key={index}>{measured ? <><strong>{measured.usefulAnswers} useful · {measured.confidentErrors} confident errors</strong><span>{measured.falseRefusals} false refusals · {measured.clarifications} clarifications</span><small>{measured.technicalErrors} technical errors · {measured.actualSuccesses} correct task results before refusal behavior</small></> : 'Not measured'}</td>;
        })}</tr>)}
      </tbody></table></div>
    </div>
    <div role="tabpanel" id={id + '-panel-scope'} aria-labelledby={id + '-tab-scope'} hidden={view !== 'scope'} tabIndex={0} className="workload-scope">
      <h3>What this evidence covers</h3><p>Protocol 1 tests ordinary single-request text work across conversation, documents, coding and tools. Each domain has routine and demanding cases. The same named cases are used for both models.</p>
      <p>Memory, Long context, Deep reasoning, persistent session history and retrieval-assisted requests are outside this evidence. So are customer promises that require retention, verified completion or latency results. Calibrated routing uses the primary model for these workloads.</p>
      <p>These fixed 320 cases cannot establish quality on every future request. Repeating the same test does not reroll its results. Evaluation changes no model skill and does not replace a capability report for release.</p>
      <div className="workload-evidence-identities">{reports.map(report => <section key={report.id}><h4>{game.slices.models.versions[report.modelId]?.name ?? report.modelId}</h4><dl>
        <div><dt>Report</dt><dd>{report.id}</dd></div><div><dt>Measured</dt><dd>Week {report.week} · {report.workload?.totalCases ?? 0} cases</dd></div>
        <div><dt>Capability baseline</dt><dd>{report.workload?.baselineReportId ?? 'Unavailable'}</dd></div>
        <div><dt>Model identity</dt><dd>{report.workload?.modelFingerprint ?? 'Unavailable'}</dd></div><div><dt>Evidence identity</dt><dd>{report.workload?.evidenceFingerprint ?? 'Unavailable'}</dd></div>
      </dl><p className="small-note">{workloadReportRejection(game, report.id, game.playerCompanyId) ?? 'Paid evidence matches this exact model and workload protocol. It has no arbitrary age expiry; a changed model or protocol needs new evidence.'}</p></section>)}</div>
    </div>
  </section>;
}

export function WorkloadEvaluationWorkspace({ game, canAct, onQueue, model, models, reportId, onChooseReport }: PanelProps & {
  model: ModelVersion; models: ModelVersion[]; reportId?: string; onChooseReport: (id: string) => void;
}) {
  const id = useId(), actions = useStudioTaskActions();
  const application = useStudioResearchApplicationSelection();
  const returnProductId = application?.researchId === 'R1B' ? application.returnProductId : undefined;
  const returnProduct = returnProductId ? game.slices.products.offers[returnProductId] : undefined;
  const [comparisonModelId, setComparisonModelId] = useState('');
  const [comparisonReports, setComparisonReports] = useState<Record<string, string>>({});
  const reports = workloadReportsForModel(game, model.id);
  const primaryId = reportId ?? reports[0]?.id ?? '';
  const primary = reports.find(report => report.id === primaryId);
  const comparison = models.find(item => item.id === comparisonModelId && item.id !== model.id);
  const otherReports = comparison ? workloadReportsForModel(game, comparison.id) : [];
  const secondaryId = comparisonReports[comparisonModelId] ?? otherReports[0]?.id ?? '';
  const secondary = otherReports.find(report => report.id === secondaryId);
  const primaryProblem = primaryId ? workloadReportRejection(game, primaryId, game.playerCompanyId) : undefined;
  const secondaryProblem = secondaryId ? workloadReportRejection(game, secondaryId, game.playerCompanyId) : undefined;
  const run = (modelId: string) => Object.values(game.slices.models.evaluationRuns).find(item => item.companyId === game.playerCompanyId && item.modelId === modelId && item.suiteId === WORKLOAD_EVALUATION_SUITE.id && isActiveLabJob(item.status));
  const evaluationAction = (candidate: ModelVersion, hasReport: boolean) => {
    const active = run(candidate.id);
    return hasReport ? <p className="workload-ready">Paid report saved · Week {(candidate.id === model.id ? primary : secondary)?.week}</p>
      : active ? <div className="workload-progress" role="status"><strong>Evaluation {active.status === 'paused' ? 'paused' : 'in progress'}</strong><progress value={active.completedWork} max={active.requiredWork} aria-label={candidate.name + ' workload evaluation progress'} /><p className="small-note">{formatUnits(active.completedWork)} / {formatUnits(active.requiredWork)} CUw · {formatWorkPoints(active.completedStaff)} / {formatWorkPoints(active.requiredStaff)} Research points.{active.lastBottleneck ? ' ' + active.lastBottleneck : ''}</p>{active.status === 'paused' && <ActionControl game={game} payload={{ kind: 'set_job_paused', jobId: active.id, paused: false }} label="Resume slice evaluation" canAct={canAct} onQueue={onQueue} compact />}</div>
        : <ActionControl game={game} payload={{ kind: 'evaluate_model', modelId: candidate.id, suiteId: WORKLOAD_EVALUATION_SUITE.id }} label={'Evaluate ' + candidate.name + ' on slices'} taskAction="evaluate-model" canAct={canAct} onQueue={onQueue} />;
  };
  return <section className="workload-evaluation-workspace" aria-label="Workload-slice evaluation">
    <header className="workload-workspace-heading"><div><h3>Compare the work your models can handle</h3><p>Evaluate exact versions on the same {WORKLOAD_SLICES.length} workload slices. Each paid run needs {formatWorkPoints(WORKLOAD_EVALUATION_SUITE.researchStaff)} Research points and {formatUnits(WORKLOAD_EVALUATION_SUITE.workCUw)} development CUw.</p></div>{actions?.openResearchApplication && <button type="button" className="workload-text-action" onClick={() => actions.openResearchApplication?.('R8B', undefined, returnProductId)}>{returnProductId ? 'Return to ' + (returnProduct?.companyId === game.playerCompanyId ? returnProduct.name : 'selected product') + ' routing' : 'Open calibrated routing'}</button>}</header>
    <div className="workload-pair-controls">
      <section className="workload-evidence-card"><p className="workload-kicker">Selected model</p><h4>{model.name}</h4><WorkloadReportSelect game={game} id={id + '-primary-report'} label="Saved evidence" modelId={model.id} value={primaryId} onChange={onChooseReport} />
        {primaryProblem && <p className="workload-warning" role="status">{primaryProblem}</p>}{evaluationAction(model, !!primary)}
      </section>
      <section className="workload-evidence-card"><label className="workload-field" htmlFor={id + '-comparison-model'}>Compare with<select id={id + '-comparison-model'} value={comparisonModelId} onChange={event => setComparisonModelId(event.target.value)}><option value="">Choose another model</option>{comparisonModelId && !comparison && <option value={comparisonModelId}>{comparisonModelId === model.id ? 'Same as selected model · choose another' : 'Selected model unavailable'}</option>}{models.filter(item => item.id !== model.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {comparison ? <><WorkloadReportSelect game={game} id={id + '-secondary-report'} label="Saved comparison evidence" modelId={comparison.id} value={secondaryId} onChange={value => setComparisonReports(previous => ({ ...previous, [comparison.id]: value }))} />{secondaryProblem && <p className="workload-warning" role="status">{secondaryProblem}</p>}{evaluationAction(comparison, !!secondary)}</> : <p className="small-note" role={comparisonModelId ? 'status' : undefined}>{comparisonModelId === model.id ? 'This is now the selected model. Choose a different comparison version; your previous report choice is retained.' : comparisonModelId ? 'The selected comparison model is unavailable. Choose another exact version to continue.' : 'Choose an exact second version to inspect its paid report or fund its evaluation. A model can perform better on one slice and worse on another.'}</p>}
      </section>
    </div>
    {!primary && !secondary && <p className="workload-empty">The comparison fills in when paid evaluations finish. Each slice uses {WORKLOAD_EVALUATION_RULES.casesPerSlice} cases; evaluating changes no model capability.</p>}
    <WorkloadReportComparison game={game} primary={primary} secondary={secondary} />
  </section>;
}

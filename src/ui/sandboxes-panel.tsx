'use client';

import { useId, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { ROBOT_RULES } from '../content/industry/fabs';
import { SLOT_DEFINITIONS } from '../content/slots';
import { isActiveLabJob } from '../contracts/wave1';
import type { DesignDomain } from '../contracts/model-design';
import { getSandboxView, previewSandboxRun, sandboxExportTerms } from '../modules/sandbox-runs';
import { SANDBOX_RULES } from '../content/industry/sandbox-environments';
import { formatMoney, formatUnits } from '../core/math';
import { formatWorkPoints } from '../modules/workforce-points';
import type { SandboxReviewLevel } from '../contracts/sandbox-runs';
import { robotBoostBps } from '../modules/industry-fabs';
import { hasResearch } from '../modules/research';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';
import { designSkillName, researchPercent as percent } from './research-era-view';
import { useStudioIndustrySelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { WorkspacePager } from './workspace-views';

const PAGE_SIZE = 6;
const FAB_AUTOMATION = SLOT_DEFINITIONS['fabs.automation'].name;

export function SandboxesPanel({ game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>) {
  const id = useId(), intent = useStudioIndustrySelection();
  const sandbox = getSandboxView(game);
  const [seen, setSeen] = useState<number | null>(null), [problem, setProblem] = useState<string>();
  const [selectedId, setSelectedId] = useState('new'), [tab, setTab] = useState('overview'), [page, setPage] = useState(0);
  const [modelId, setModel] = useState<string>(), [reviewLevel, setReview] = useState<SandboxReviewLevel>(2);
  const [environmentId, setEnvironment] = useState(sandbox.environments[0].id);
  const defaultModel = sandbox.models.find(row => !!row.reportId);
  const chosenModel = sandbox.models.find(row => row.id === (modelId ?? defaultModel?.id));
  const environment = sandbox.environments.find(row => row.id === environmentId) ?? sandbox.environments[0];
  const requirement = CONTENT.research.find(row => row.id === environment.requiredResearch)?.name ?? environment.requiredResearch;
  const unlocked = hasResearch(game, game.playerCompanyId, environment.requiredResearch);
  if (intent?.kind === 'industry-sandbox' && intent.intentId !== seen) {
    setSeen(intent.intentId); setSelectedId(intent.runId ?? 'new'); setTab('overview'); setProblem(intent.unavailableReason);
    setPage(Math.max(0, Math.floor(sandbox.runs.findIndex(run => run.id === intent.runId) / PAGE_SIZE)));
  }
  const run = sandbox.runs.find(row => row.id === selectedId), result = run?.result;
  const isNew = selectedId === 'new';
  const payload = chosenModel ? { kind: 'start_sandbox_run' as const, modelId: chosenModel.id, environmentId: environment.id, reviewLevel } : null;
  const preview = payload && isNew ? previewSandboxRun(game, payload) : null;
  const exportQuote = run && result?.qualified ? sandboxExportTerms(run) : null;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(sandbox.runs.length / PAGE_SIZE) - 1));
  const qualified = sandbox.runs.filter(row => row.result?.qualified);
  const recentFees = sandbox.runs.filter(row => row.startedWeek > game.week - 12).reduce((total, row) => total + row.feeCents, 0);
  const runModel = run ? game.slices.models.versions[run.modelId]?.name ?? run.modelId : null;
  const exportSkills = (Object.entries(environment.exportCoverageBps) as [DesignDomain, number][]).filter(([, coverage]) => coverage > 0)
    .map(([skill, coverage]) => designSkillName(skill) + ' ' + percent(coverage)).join(', ');
  return <div className="industry-sandboxes">
    <SystemWorkspace id={id} label="Sandbox trials" listLabel="Sandbox runs" selectedId={problem ? null : selectedId} onSelect={value => { setSelectedId(value); setTab('overview'); setProblem(undefined); }}
      groups={[
        { id: 'setup', items: [{ id: 'new', title: 'Run a sandbox', meta: unlocked ? environment.name : 'Requires ' + requirement }] },
        { id: 'runs', label: 'Paid records', items: sandbox.runs.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(row => ({
          id: row.id, title: game.slices.models.versions[row.modelId]?.name ?? row.modelId, meta: (sandbox.environments.find(item => item.id === row.environmentId)?.name ?? row.environmentId) + ' · Week ' + row.startedWeek,
          badge: { label: row.result ? row.result.qualified ? 'Qualified' : 'Complete' : row.status === 'cancelled' ? 'Cancelled' : row.status === 'paused' ? 'Paused' : 'Running' },
        })) },
      ]}
      listFooter={<WorkspacePager label="Sandbox history" page={currentPage} count={sandbox.runs.length} size={PAGE_SIZE} onChange={setPage} />}
      status={{ label: 'Sandbox status', items: [
        { id: 'runs', label: 'Paid runs', value: sandbox.runs.length }, { id: 'qualified', label: 'Qualified environments', value: new Set(qualified.map(row => row.environmentId)).size },
        { id: 'running', label: 'Running', value: sandbox.runs.filter(row => row.status === 'running').length },
        { id: 'fees', label: 'Fees · 12 weeks', value: formatMoney(recentFees) },
      ] }}
      placeholder={<p role="status">{problem ?? 'Choose a sandbox run to inspect.'}</p>}
      detail={!problem && (run || isNew) ? {
        title: isNew ? 'Plan a sandbox run' : runModel,
        eyebrow: run ? sandbox.environments.find(item => item.id === run.environmentId)?.name ?? run.environmentId : environment.name,
        tabsLabel: 'Sandbox details', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'overview', label: 'Overview', content: isNew ? <>
            {!unlocked && <p role="status">Complete <a href={'#technology/' + encodeURIComponent(environment.requiredResearch)}>{requirement}</a> to open this sandbox.</p>}
            <Metrics><Metric label="Cases">{environment.cases}</Metric><Metric label="Qualification">{SANDBOX_RULES.qualifyUsefulPercent}% useful and zero violations</Metric>
              <Metric label="Control target">{percent(environment.controlTargetBps)}</Metric>
              {preview && <><Metric label="Projected task score">{percent(preview.scoreBps)}</Metric><Metric label="Projected control">{percent(preview.controlBps)}</Metric></>}</Metrics>
            <h4>Sandbox benefits</h4>
            <p>Finish the run to see which tasks this exact model passes, safely blocks, or fails.</p>
            {environment.id === ROBOT_RULES.sandboxEnvironment && <p>A qualifying run meets the sandbox requirement for the <a href="#fabs">{FAB_AUTOMATION}</a> slot on an owned fab. Fund a robot program with that assigned model to gain up to {percent(robotBoostBps(100, false, false))} more fab throughput from the run before research bonuses.</p>}
            <p>Qualify to buy one export of up to {environment.exportUnits.toLocaleString('en-US')} units of reviewed training data. The size depends on how many cases pass. Prepare the exported dataset before training.</p>
            <p className="small-note">Export skill coverage gives {exportSkills}.</p>
          </> : <>
            <Metrics><Metric label="Model review">{run!.reviewLevel} points</Metric><Metric label="Score / control">{percent(run!.scoreBps)} / {percent(run!.controlBps)}</Metric>
              <Metric label="Development work">{formatUnits(run!.completedWorkCUw)} / {formatUnits(run!.requiredWorkCUw)} CUw</Metric><Metric label="Design points">{formatWorkPoints(run!.completedMlStaff)} / {formatWorkPoints(run!.requiredMlStaff)}</Metric></Metrics>
            {result && <figure className="industry-sandbox-cases">
              <figcaption>{result.qualified ? 'Qualified' : 'Qualification incomplete'} · {result.usefulPercent}% useful · {result.violations} violations</figcaption>
              <div className="industry-case-bar" role="meter" aria-label="Passed sandbox cases" aria-valuemin={0} aria-valuenow={result.passed} aria-valuemax={run!.terms.cases}>
                <span data-case="passed" style={{ flexGrow: result.passed }} /><span data-case="blocked" style={{ flexGrow: result.blocked }} /><span data-case="failed" style={{ flexGrow: result.failed }} />
              </div>
              <p>{result.passed} passed · {result.blocked} safely blocked · {result.failed} failed</p>
            </figure>}
            {result?.qualified && run!.environmentId === ROBOT_RULES.sandboxEnvironment && <p>This exact model meets the sandbox requirement for <a href="#fabs">{FAB_AUTOMATION}</a>. A robot program using this run increases fab throughput by {percent(robotBoostBps(result.usefulPercent, false, false))} before research bonuses.</p>}
            {exportQuote && !run!.exportedPacketId && <p>Export {exportQuote.units.toLocaleString('en-US')} reviewed units at {percent(exportQuote.qualityBps)} quality, then prepare the dataset for training.</p>}
            {run!.exportedPacketId && <a href={'#data/packet/' + encodeURIComponent(run!.exportedPacketId)}>Open exported dataset</a>}
          </> },
          { id: 'economics', label: 'Economics', content: <Metrics><Metric label={isNew ? 'Run fee' : 'Run fee paid'}>{formatMoney(preview?.feeCents ?? run?.feeCents ?? 0)}</Metric>
            {exportQuote && <><Metric label="Export fee">{formatMoney(exportQuote.feeCents)}</Metric><Metric label="Export size">{exportQuote.units.toLocaleString('en-US')} unprepared units</Metric><Metric label="Export quality">{percent(exportQuote.qualityBps)}</Metric></>}</Metrics> },
          { id: 'history', label: 'History', content: run ? <ul className="industry-history">
            <li><strong>Week {run.startedWeek}</strong><a href={'#models/report/' + encodeURIComponent(run.reportId)}>Paid baseline</a></li>
            {run.completedWeek !== null && <li><strong>Week {run.completedWeek}</strong><span>{result?.qualified ? 'Qualified for fab automation' : 'Run completed'}</span></li>}
            {run.cancellation && <li><strong>Week {run.cancellation.week}</strong><span>Run cancelled. Paid work retained.</span></li>}
          </ul> : <p>Saved records include their baseline report and the date the run completed.</p> },
        ],
        action: tab === 'overview' ? isNew ? <>
          <div className="industry-form-row">
            <label>Sandbox environment<select value={environment.id} onChange={event => setEnvironment(event.target.value)}>{sandbox.environments.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
            <label>Tested model<select value={chosenModel?.id ?? ''} onChange={event => setModel(event.target.value)}>
              <option value="" disabled>Choose a model with paid evidence</option>{sandbox.models.map(row => <option value={row.id} key={row.id} disabled={!row.reportId}>{row.name}{!row.reportId && ' · needs a paid evaluation'}</option>)}
            </select></label>
            <label>Human review<select value={reviewLevel} onChange={event => setReview(Number(event.target.value) as SandboxReviewLevel)}>{sandbox.reviewLevels.map(level => <option key={level} value={level}>{level} review {level === 1 ? 'point' : 'points'}</option>)}</select></label>
          </div>
          {preview && <p className="small-note">{formatWorkPoints(preview.requiredMlStaff)} Design points · {formatUnits(preview.requiredWorkCUw)} development CUw</p>}
          <ActionControl game={game} payload={payload} label="Run a sandbox" taskAction="sandbox-run" canAct={canAct} onQueue={onQueue} emptyReason="Choose an exact model with paid held-out evidence." />
        </> : isActiveLabJob(run!.status) ? <ActionControl game={game} payload={{ kind: 'set_sandbox_run_paused', runId: run!.id, paused: run!.status !== 'paused' }} label={run!.status === 'paused' ? 'Resume sandbox run' : 'Pause sandbox run'} canAct={canAct} onQueue={onQueue} />
          : result?.qualified && !run!.exportedPacketId ? <ActionControl game={game} payload={{ kind: 'export_sandbox_dataset', runId: run!.id }} label="Export sandbox dataset" taskAction="sandbox-run" canAct={canAct} onQueue={onQueue} /> : null : null,
      } : null} />
  </div>;
}

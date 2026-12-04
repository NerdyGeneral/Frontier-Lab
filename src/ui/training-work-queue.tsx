'use client';

import { useId, useState } from 'react';
import type { PanelProps } from './panels';
import { isActiveLabJob } from '../contracts/wave1';
import { ActionControl, Metric, Metrics } from './components';
import { formatUnits } from '../core/math';
import { CONTENT } from '../content/catalog';
import { ReplayReceiptDetails } from './replay-training-controls';
import { TrainingCurriculumDetails } from './training-curriculum-controls';
import { TrainingTaskViews } from './training-task-views';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';
import { useStudioTaskActions } from './studio-interaction-context';
import { TrainingRunProgressView } from './training-insight-views';
import { DESIGN_SKILL_NAMES } from './model-design-insights';

type QueueView = 'active' | 'completed' | 'checkpoints';
const PAGE_SIZE = 4;

export function TrainingWorkQueue({ game, view, canAct, onQueue }: PanelProps) {
  const id = useId(), actions = useStudioTaskActions();
  const [tab, setTab] = useState<QueueView>('active');
  const [selectedIds, setSelectedIds] = useState<Partial<Record<QueueView, string>>>({});
  const [pages, setPages] = useState<Partial<Record<QueueView, number>>>({});
  const active = view.labJobs.filter(job => isActiveLabJob(job.status)), completed = view.labJobs.filter(job => !isActiveLabJob(job.status)).reverse();
  const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === game.playerCompanyId)
    .sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id));
  const entries = tab === 'checkpoints' ? runs.map(run => ({ id: run.id, name: game.slices.models.versions[run.outputModelId]?.name ?? run.plan?.recipeName ?? CONTENT.firstTraining.name,
    detail: `${formatUnits(run.completedWork)} / ${formatUnits(run.requiredWork)} CUw · ${run.status}` }))
    : (tab === 'active' ? active : completed).map(job => ({ id: job.id, name: job.title, detail: job.status === 'complete' ? 'Completed'
      : job.status === 'cancelled' ? 'Cancelled' : job.status === 'paused' ? 'Paused' : job.progressBps / 100 + '%' }));
  const selectedId = selectedIds[tab] ?? entries[0]?.id;
  if (selectedIds[tab] === undefined && selectedId) setSelectedIds(previous => ({ ...previous, [tab]: selectedId }));
  const selected = entries.find(entry => entry.id === selectedId);
  const page = Math.min(pages[tab] ?? 0, Math.max(0, Math.ceil(entries.length / PAGE_SIZE) - 1));
  const job = tab === 'checkpoints' ? undefined : view.labJobs.find(item => item.id === selectedId);
  const run = tab === 'checkpoints' ? runs.find(item => item.id === selectedId) : undefined;
  const output = run && game.slices.models.versions[run.outputModelId];
  const checkpoint = run?.checkpointModelId ? game.slices.models.versions[run.checkpointModelId] : undefined;
  return <section className="training-work-queue" aria-label="Lab work and saved runs">
    <WorkspaceTabs id={id} label="Lab work views" value={tab} onChange={setTab} items={[
      { id: 'active', label: 'In progress · ' + active.length }, { id: 'completed', label: 'History · ' + completed.length }, { id: 'checkpoints', label: 'Training records · ' + runs.length },
    ]} />
    {(['active', 'completed', 'checkpoints'] as const).filter(value => value !== tab).map(value => <div key={value} id={id + '-panel-' + value} role="tabpanel" aria-labelledby={id + '-tab-' + value} hidden />)}
    <div id={id + '-panel-' + tab} role="tabpanel" aria-labelledby={id + '-tab-' + tab} className="training-queue-layout">
      <div className="training-queue-index"><div role="group" aria-label="Choose a lab work record">{entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(entry =>
        <button key={entry.id} type="button" aria-pressed={selectedId === entry.id} onClick={() => setSelectedIds(previous => ({ ...previous, [tab]: entry.id }))}>
          <strong>{entry.name}</strong><span>{entry.detail}</span>
        </button>)}</div>
        <WorkspacePager label="Lab work records" page={page} count={entries.length} size={PAGE_SIZE} onChange={next => setPages(previous => ({ ...previous, [tab]: next }))} />
      </div>
      <div className="training-queue-detail">
        {!entries.length ? <p className="small-note">{tab === 'active' ? 'No lab project is running.' : tab === 'completed' ? 'No lab project has finished yet.' : 'Training work and saved checkpoints appear here as runs advance.'}</p>
          : !selected ? <p className="small-note" role="status">This record has moved out of the selected view. Choose a record to inspect it.</p>
            : <>
              <h3>{selected.name}</h3>
              {job && <><p className="small-note">{job.detail}</p>{job.status === 'cancelled' && <p className="small-note">Cancelled. Paid work and saved checkpoints are kept.</p>}{isActiveLabJob(job.status) && <>
                <progress value={job.progressBps} max={10000} aria-label={job.title + ' progress'} />
                {job.bottleneck && <p className="bottleneck" role="status">{job.bottleneck}</p>}
                {game.slices.models.trainingRuns[job.id] && <TrainingRunProgressView game={game} runId={job.id} showBar={false} />}
                <ActionControl game={game} payload={{ kind: 'set_job_paused', jobId: job.id, paused: job.status !== 'paused' }} label={(job.status === 'paused' ? 'Resume ' : 'Pause ') + job.title.toLowerCase()} canAct={canAct} onQueue={onQueue} compact />
              </>}</>}
              {run && <>
                <TrainingTaskViews label="Saved training record views" items={[
                  { id: 'progress', label: 'Progress', content: <TrainingRunProgressView game={game} runId={run.id} /> },
                  { id: 'work', label: 'Work & checkpoints', content: <><Metrics>
                    <Metric label="Effective work">{formatUnits(run.completedWork)} / {formatUnits(run.requiredWork)} CUw</Metric>
                    <Metric label="Physical work consumed">{formatUnits(run.physicalWork)} CUw</Metric><Metric label="Saved checkpoint">{formatUnits(run.checkpointWork)} CUw</Metric>
                    {run.plan?.deduplication && <><Metric label="Update budget before cleanup">{formatUnits(run.plan.deduplication.originalWorkCUw)} CUw</Metric><Metric label="Update work saved by cleanup">{formatUnits(run.plan.deduplication.savedWorkCUw)} CUw</Metric></>}
                    {run.plan?.teacher && <><Metric label="Teacher generation">{formatUnits(run.teacherWorkCompleted ?? 0)} / {formatUnits(run.plan.teacher.requiredWork)} serving CUw</Metric><Metric label="Teacher physical work">{formatUnits(run.teacherPhysicalWork ?? 0)} CUw</Metric><Metric label="Transfer domain">{DESIGN_SKILL_NAMES[run.plan.teacher.domain]}</Metric></>}
                  </Metrics><p className="small-note">Pausing keeps completed progress. Physical GPU use is tracked separately from effective training work.</p></> },
                  ...(run.plan?.replay ? [{ id: 'replay', label: 'Replay plan', content: <ReplayReceiptDetails replay={run.plan.replay} title="Saved replay plan" embedded /> }] : []),
                  ...(run.plan?.curriculum ? [{ id: 'curriculum', label: 'Curriculum', content: <TrainingCurriculumDetails curriculum={run.plan.curriculum} title="Saved curriculum plan" embedded /> }] : []),
                ]} />
                <div className="guide-actions">
                  {checkpoint?.companyId === game.playerCompanyId && actions && <button type="button" onClick={() => actions.evaluateModel(checkpoint.id)}>Inspect checkpoint</button>}
                  {output?.companyId === game.playerCompanyId && actions && <button type="button" onClick={() => actions.evaluateModel(output.id)}>Inspect saved model</button>}
                  {!checkpoint && !output && <p className="small-note">Checkpoint and final versions appear as the run advances.</p>}
                </div>
              </>}
            </>}
      </div>
    </div>
  </section>;
}

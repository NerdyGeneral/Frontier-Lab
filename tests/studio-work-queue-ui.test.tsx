import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StudioQueueRow } from '../src/core/studio-work-queue';
import { StudioWorkQueueGroups } from '../src/ui/studio-work-queue-groups';

test('the active queue separates blocked, ready and paused work with bounded lists', () => {
  const row = (id: string, phase: StudioQueueRow['phase']): StudioQueueRow => ({ phase, reason: 'Recorded reason', project: {
    id, title: id, kind: 'training', status: phase === 'blocked' ? 'blocked' : phase === 'running' ? 'working' : 'waiting',
    progressBps: 0, detail: 'Studio job', bottleneck: '', targetPanel: 'lab-projects', stationId: 'lab', startedWeek: 4,
  } });
  const html = renderToStaticMarkup(<StudioWorkQueueGroups blocked={Array.from({ length: 6 }, (_, index) => row(`blocked-${index}`, 'blocked'))}
    ready={[row('running-1', 'running')]} waiting={[row('paused-1', 'paused')]}
    renderRow={job => <a key={job.project.id} href={`#${job.project.id}`}>{job.project.title}</a>} />);
  assert.match(html, /aria-label="Blocked".*blocked-0.*blocked-3/);
  assert.match(html, /aria-label="Ready or running".*running-1/);
  assert.match(html, /aria-label="Waiting or paused".*paused-1/);
  assert.doesNotMatch(html, /blocked-4|blocked-5/);
});

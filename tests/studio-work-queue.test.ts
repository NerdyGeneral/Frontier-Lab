import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { advanceWeek, submitCommand } from '../src/core/engine';
import { getStudioView, type StudioProject } from '../src/core/studio';
import { getStudioQueuedChanges, getStudioQueueGroups, getStudioWorkQueue } from '../src/core/studio-work-queue';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { withPassiveWorkforce } from '../src/modules/workforce';
import { createPlayerOnlyState } from './fixtures/player-only';

test('delegated stages are grouped once, while unfinished cancelled or archived work remains reachable', () => {
  let game = withPassiveWorkforce(createPlayerOnlyState());
  const started = submitCommand(game, { kind: 'start_development_plan', name: 'Retained work',
    training: { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id },
    suiteId: 'basic-conversation-1', feeBudgetCents: 500_000, cashReserveCents: 0, deadlineWeek: 64,
  }, CONTENT, 'queue-grouping');
  assert.ok(started.accepted); game = started.state;
  const id = 'development-queue-grouping';
  let sawManagedStage = false;
  for (let week = 0; week < 20 && Object.values(game.slices.models.trainingRuns).length === 0; week++) {
    const next = advanceWeek(game); assert.ok(next.accepted); game = next.state;
    sawManagedStage ||= getStudioQueuedChanges(game).rows.some(row => row.plan?.id === id);
  }
  assert.equal(sawManagedStage, true, 'A delegated stage is marked as managed while it is queued.');
  const plan = game.slices.models.developmentPlans![id];
  assert.ok(plan.steps.length >= 2, 'The paid plan must have produced preparation and training jobs.');
  const working = getStudioWorkQueue(game, getStudioView(game).projects);
  assert.ok(working.planStageJobs[id].length >= 2);
  assert.ok(working.planStageJobs[id].some(job => job.status !== 'complete'));
  assert.ok(working.planStageJobs[id].every(job => !working.individualProjects.some(item => item.id === job.id)));

  const blockedJobs = getStudioView(game).projects.map(job => working.planStageJobs[id].some(stage => stage.id === job.id) && job.status !== 'complete'
    ? { ...job, status: 'blocked' as const, bottleneck: 'More development capacity needed' } : job);
  assert.ok(getStudioWorkQueue(game, blockedJobs).blockedPlanIds.has(id), 'A running plan retains attention for its resource-blocked child.');

  const cancelled = submitCommand(game, { kind: 'cancel_development_plan', planId: id }, CONTENT, 'stop-grouping');
  assert.ok(cancelled.accepted);
  const next = advanceWeek(cancelled.state); assert.ok(next.accepted); game = next.state;
  assert.equal(game.slices.models.developmentPlans![id].status, 'cancelled');
  const afterCancel = getStudioWorkQueue(game, getStudioView(game).projects);
  const unfinished = afterCancel.planStageJobs[id].filter(job => job.status !== 'complete');
  assert.ok(unfinished.length > 0);
  assert.equal(afterCancel.blockedPlanIds.has(id), false, 'Cancelled work returns to individual job attention.');
  for (const job of unfinished) assert.ok(afterCancel.individualProjects.some(item => item.id === job.id), job.id);
  for (const job of afterCancel.planStageJobs[id].filter(item => item.status === 'complete')) {
    assert.ok(!afterCancel.individualProjects.some(item => item.id === job.id), 'Finished stage history stays grouped.');
  }

  const ended = game.slices.models.developmentPlans![id];
  const archived = structuredClone(game);
  archived.slices.models.developmentPlanArchive = { [id]: {
    id, name: ended.name, companyId: ended.companyId, createdWeek: ended.createdWeek,
    endedWeek: game.week, archivedWeek: game.week, status: 'cancelled',
    feeSpentCents: ended.steps.reduce((total, step) => total + step.feeCents, 0),
    stageCommandIds: ended.steps.map(step => step.commandId),
  } };
  delete archived.slices.models.developmentPlans![id];
  const afterArchive = getStudioWorkQueue(archived, getStudioView(archived).projects);
  for (const job of unfinished) assert.ok(afterArchive.individualProjects.some(item => item.id === job.id), job.id);
  assert.equal(afterArchive.planStageJobs[id], undefined);
  assert.equal(game.slices.models.developmentPlans![id], ended, 'Queue projection does not alter the campaign.');
});

test('queue groups retain exact status, help routes and paid history', () => {
  let game = createPlayerOnlyState();
  const packetId = CONTENT.starterData.id;
  const queued = submitCommand(game, { kind: 'prepare_data', packetId }, CONTENT, 'queue-preparation');
  assert.ok(queued.accepted, queued.reason?.message);
  const started = advanceWeek(queued.state); assert.ok(started.accepted); game = started.state;
  const prep = getStudioView(game).projects.find(project => project.id === 'preparation-queue-preparation')!;
  assert.ok(prep);
  const saved = getStudioQueueGroups(game, [prep]);
  assert.equal(saved.ready[0]?.project.id, prep.id);
  assert.deepEqual(saved.ready[0]?.fee, { cents: CONTENT.preparation.feeCents, paid: true });

  const rows: StudioProject[] = [
    { ...prep, id: 'needs-compute', status: 'blocked', bottleneck: 'No development capacity is available after existing reservations.' },
    { ...prep, id: 'awaits-grant', status: 'blocked', bottleneck: 'Waiting for the next resource grant.' },
    { ...prep, id: 'paused-work', status: 'waiting', queuePhase: 'paused', bottleneck: 'Paused by you.' },
    { ...prep, status: 'blocked', bottleneck: 'Review the source before preparing this dataset.' },
    { ...prep, id: 'fab-batch-example', status: 'working', targetPanel: 'fabs', targetIntent: { kind: 'industry-fab', fabId: 'fab-example', batchId: 'fab-batch-example' } },
  ];
  const groups = getStudioQueueGroups(game, rows);
  assert.deepEqual(groups.blocked.map(row => row.project.id), ['needs-compute', prep.id]);
  assert.deepEqual(groups.waiting.map(row => row.phase), ['waiting', 'paused']);
  assert.equal(groups.waiting[0].reason, rows[1].bottleneck);
  assert.equal(groups.blocked[0].action?.href, '#planner');
  assert.deepEqual(resolveStudioHash(groups.blocked[1].action!.href!)?.intent, { kind: 'data', packetId });
  assert.deepEqual(resolveStudioHash(groups.ready[0].action!.href!)?.intent, rows[4].targetIntent);

  for (let week = 0; week < 8 && game.slices.data.preparationJobs[prep.id].status !== 'complete'; week++) {
    const next = advanceWeek(game); assert.ok(next.accepted); game = next.state;
  }
  const completed = getStudioQueueGroups(game, getStudioView(game).projects).completed.find(row => row.project.id === prep.id)!;
  assert.equal(completed.project.completedWeek, game.slices.data.preparationJobs[prep.id].completedWeek);
  assert.deepEqual(completed.fee, saved.ready[0].fee);
});

test('the queue keeps future reservations separate and links material blockers to the exact market', () => {
  const original = createPlayerOnlyState();
  const queued = submitCommand(original, { kind: 'prepare_data', packetId: CONTENT.starterData.id });
  assert.ok(queued.accepted);
  const game = queued.state, first = game.queuedCommands[0];
  game.queuedCommands.unshift({ ...first, id: 'future', issuedForWeek: game.week + 3, reservedCents: 100 });
  const summary = getStudioQueuedChanges(game);
  assert.equal(summary.nextWeek, game.week + 1);
  assert.equal(summary.due, 1);
  assert.equal(summary.reservedCents, CONTENT.preparation.feeCents);
  assert.deepEqual(summary.rows.map(row => row.command.id), [first.id, 'future']);
  assert.equal(summary.rows[0].plan, undefined);

  const site: StudioProject = { id: 'facility-test', title: 'Europe campus', kind: 'facility', status: 'blocked', progressBps: 0,
    detail: 'Site reservation', bottleneck: 'Needs 3 construction kits in Europe (0 in stock).', targetPanel: 'infrastructure', stationId: 'compute', startedWeek: game.week };
  game.slices.compute.facilities[site.id] = { id: site.id, companyId: game.playerCompanyId, name: site.title, region: 'europe',
    status: 'building', paused: false, stageIndex: 0, stages: [{ costCents: 100, paidCents: 100, requiredWeeks: 1, requiredStaff: 1,
      startedWeek: 0, paymentId: 'test-payment', elapsedWeeks: 0, completedStaff: 0, completedWeek: null }],
    slotsCU: 1, startedWeek: 0, readyWeek: null, lastBottleneck: site.bottleneck, materials: { region: 'europe', kits: 3, grantedWeek: null, purchase: null } };
  const [blocked] = getStudioQueueGroups(game, [site]).blocked;
  assert.deepEqual(resolveStudioHash(blocked.action!.href!)?.intent, { kind: 'industry-supply', view: 'markets', region: 'europe', commodity: 'kits' });
});

test('an eligible job can be cancelled from the queue and retains its paid history', () => {
  const original = createPlayerOnlyState();
  const queued = submitCommand(original, { kind: 'prepare_data', packetId: CONTENT.starterData.id }, CONTENT, 'queue-paid-preparation');
  assert.ok(queued.accepted, queued.reason?.message);
  const started = advanceWeek(queued.state, CONTENT, undefined, { recover: false });
  assert.ok(started.accepted, started.reason?.message);
  const id = 'preparation-queue-paid-preparation';
  const groups = getStudioQueueGroups(started.state, getStudioView(started.state).projects);
  const row = [...groups.ready, ...groups.waiting, ...groups.blocked].find(item => item.project.id === id);
  assert.ok(row?.cancellation);
  assert.deepEqual(row.cancellation, { kind: 'cancel_lab_job', jobId: id });
  assert.deepEqual(row.fee, { cents: CONTENT.preparation.feeCents, paid: true });

  const cancel = submitCommand(started.state, row.cancellation, CONTENT, 'queue-cancel-preparation');
  assert.ok(cancel.accepted, cancel.reason?.message);
  const settled = advanceWeek(cancel.state, CONTENT, undefined, { recover: false });
  assert.ok(settled.accepted, settled.reason?.message);
  assert.equal(settled.state.commandReceipts['queue-cancel-preparation'].status, 'accepted');
  const history = getStudioQueueGroups(settled.state, getStudioView(settled.state).projects).completed.find(item => item.project.id === id);
  assert.equal(history?.phase, 'cancelled');
  assert.equal(history.project.cancelledWeek, settled.state.week);
  assert.equal(history.project.progressBps, row.project.progressBps);
  assert.deepEqual(history.fee, row.fee);
  assert.equal(history.cancellation, undefined);
});

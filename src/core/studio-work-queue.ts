import type { CommandPayload, GameState } from '../contracts/types';
import { developmentPlanForCommand } from '../modules/development-plans';
import { manualModelOffline } from '../modules/world-model-availability';
import type { StudioProject } from './studio';

type QueuePhase = 'blocked' | 'running' | 'ready' | 'paused' | 'waiting' | 'complete' | 'cancelled';
export type StudioQueueCancellation = Extract<CommandPayload, { kind: 'cancel_lab_job' | 'cancel_research_job' | 'cancel_research_experiment'
  | 'cancel_fab_batch' | 'stop_release_canary' | 'discard_prepared_release' }>;
export interface StudioQueueRow {
  project: StudioProject;
  phase: QueuePhase;
  reason: string;
  action?: { label: string; href?: string };
  cancellation?: StudioQueueCancellation;
  fee?: { cents: number; paid: boolean };
}

function queueCancellation(game: GameState, project: StudioProject, phase: QueuePhase): StudioQueueCancellation | undefined {
  if (phase === 'complete' || phase === 'cancelled') return;
  const { data, industry, models, products, research, campaign } = game.slices;
  const id = project.id, companyId = game.playerCompanyId;
  const unfinished = (job: { companyId: string; status: string } | undefined) => job?.companyId === companyId
    && (job.status === 'running' || job.status === 'paused');
  if (unfinished(data.preparationJobs[id] ?? models.trainingRuns[id] ?? models.evaluationRuns[id] ?? models.sandboxRuns?.[id]))
    return { kind: 'cancel_lab_job', jobId: id };
  if (unfinished(research.projects[id] ?? research.modelResearch?.[id] ?? research.technologyTrials[id] ?? research.trials[id]))
    return { kind: 'cancel_research_job', jobId: id };
  if (unfinished(campaign.progression?.experiments[id])) return { kind: 'cancel_research_experiment', experimentId: id };
  const batch = industry.fabBatches[id];
  if (batch?.companyId === companyId && (batch.status === 'queued' || batch.status === 'fabricating')) return { kind: 'cancel_fab_batch', batchId: id };
  const canary = products.canaryReleases?.[id];
  if (canary?.companyId === companyId && (canary.status === 'scheduled' || canary.status === 'collecting')) return { kind: 'stop_release_canary', canaryId: id };
  if (project.kind === 'handover' || project.kind === 'rollback') {
    const releases = products.preparedReleases ?? {};
    const release = releases[id] ?? Object.values(releases).find(row => row.rollback?.id === id);
    if (release?.companyId !== companyId) return;
    const work = release.rollback && ['preparing', 'ready', 'scheduled'].includes(release.rollback.status) ? release.rollback : release;
    if (work.id === id && (work.status === 'preparing' || work.status === 'ready')) return { kind: 'discard_prepared_release', releaseId: release.id };
  }
}

const firstGrant = /^waiting for the next resource grant\.?$/i;

function savedProjectFee(game: GameState, id: string, paymentId: string | undefined): number | undefined {
  const { postedFacts } = game.slices.company;
  if (postedFacts[`${id}:setup`]) return game.slices.models.trainingRuns[id]?.plan?.feeCents;
  if (postedFacts[`${id}:fee`]) return game.slices.research.projects[id]?.feeCents ?? game.slices.research.technologyTrials[id]?.feeCents
    ?? game.slices.research.trials[id]?.feeCents ?? game.slices.campaign.progression?.experiments[id]?.terms.feeCents;
  const sandbox = game.slices.models.sandboxRuns?.[id];
  if (sandbox && postedFacts[sandbox.feeFactId]) return sandbox.feeCents;
  if (paymentId && postedFacts[paymentId]) return game.slices.industry.fabBatches[id]?.paidCents ?? game.slices.compute.chipBatches[id]?.purchaseCents;
  const rack = game.slices.compute.racks[id];
  if (rack && !rack.chipBatchId && !game.slices.compute.rivalRackSales?.[id] && postedFacts[`capital:${id.slice(5)}`]) return rack.purchaseCents;
}

function projectPhase(project: StudioProject): QueuePhase {
  if (project.status === 'complete') return project.queuePhase === 'cancelled' ? 'cancelled' : 'complete';
  if (project.queuePhase) return project.queuePhase;
  if (project.status === 'working') return 'running';
  if (project.status === 'blocked' && !firstGrant.test(project.bottleneck)) return 'blocked';
  return 'waiting';
}

function queueAction(game: GameState, project: StudioProject, phase: QueuePhase, reason: string): StudioQueueRow['action'] {
  if (project.targetIntent?.kind === 'industry-fab' && project.targetIntent.batchId) return {
    label: 'View fabrication batch', href: `#fabs/${encodeURIComponent(project.targetIntent.fabId)}/batch/${encodeURIComponent(project.targetIntent.batchId)}`,
  };
  if (phase === 'paused') return { label: 'Open pause controls' };
  if (phase === 'blocked') {
    if (/unpaid bills|arrears/i.test(reason)) return { label: 'Open cash recovery', href: '#business/loans' };
    if (/cash reserve|insufficient funds/i.test(reason)) return { label: 'Review finances', href: '#business' };
    const teacher = game.slices.models.trainingRuns[project.id]?.plan?.teacher;
    if (teacher && /offline/i.test(reason) && manualModelOffline(game, teacher.modelId))
      return { label: 'Review the offline teacher', href: `#fleet/model/${encodeURIComponent(teacher.modelId)}` };
    const site = game.slices.compute.facilities[project.id];
    if (site?.materials?.grantedWeek === null && site.stages[site.stageIndex]?.paidCents && /\bkits?\b/i.test(reason)) {
      return { label: 'Open the regional kit market', href: `#supply-chain/markets/${encodeURIComponent(site.materials.region)}/kits` };
    }
    if (site?.autoBuild) return { label: 'Review auto-build', href: '#sites/' + encodeURIComponent(site.id) };
    if (site?.region && /^fund /i.test(reason)) return { label: 'Review this construction stage', href: `#sites/${encodeURIComponent(site.id)}` };
    if (/fast fabric|site power|site cooling|infrastructure staff|fund .+ to continue construction/i.test(reason)) return { label: 'Review infrastructure', href: '#infrastructure' };
    if (/\bcompute\b|\bmemory\b|\bcapacity\b|\bstaff\b|\bpoints\b|\bsupervision\b/i.test(reason)) return { label: 'Review capacity', href: '#planner' };
  }
  if (phase !== 'blocked' && phase !== 'ready') return;
  const packet = game.slices.data.preparationJobs[project.id]?.packetId;
  if (packet) return { label: 'View dataset', href: `#data/packet/${encodeURIComponent(packet)}` };
  if (project.targetPanel === 'infrastructure') return { label: 'Open infrastructure', href: '#infrastructure' };
  if (project.targetPanel === 'research') {
    const researchId = game.slices.research.projects[project.id]?.researchId;
    return { label: 'Review research', href: researchId ? `#technology/${encodeURIComponent(researchId)}` : '#research' };
  }
  return { label: phase === 'ready' ? 'Open next step' : 'Review this job' };
}

export function getStudioQueuedChanges(game: GameState) {
  const nextWeek = game.week + 1;
  const rows = game.queuedCommands.filter(command => command.companyId === game.playerCompanyId)
    .sort((a, b) => a.issuedForWeek - b.issuedForWeek)
    .map(command => ({ command, plan: developmentPlanForCommand(game, command.id) }));
  const due = rows.filter(({ command }) => command.issuedForWeek === nextWeek);
  return { rows, nextWeek, due: due.length, reservedCents: due.reduce((total, { command }) => total + (command.reservedCents ?? 0), 0) };
}

/** Job rows retain recorded phases and fee facts. Pending grants and explicit
 * pauses have their own status, while actionable gates come from the owning job. */
export function getStudioQueueGroups(game: GameState, projects: readonly StudioProject[]) {
  const expenses = game.slices.company.ledger.filter(entry => entry.companyId === game.playerCompanyId && entry.kind === 'expense');
  const fees = new Map(expenses.filter(entry => entry.id === entry.sourceId + ':fee' || entry.id === entry.sourceId + ':setup'
    || entry.id.startsWith('capital:') && game.slices.compute.racks[entry.sourceId]).map(entry => [entry.sourceId, entry]));
  const byFact = new Map(expenses.map(entry => [entry.id, entry]));
  const blocked: StudioQueueRow[] = [], ready: StudioQueueRow[] = [], waiting: StudioQueueRow[] = [], completed: StudioQueueRow[] = [];
  for (const project of projects) {
    const phase = projectPhase(project);
    const reason = phase === 'paused' ? (/^paused|\bpaused\b/i.test(project.bottleneck) ? project.bottleneck : 'Paused. Completed work is kept.')
      : phase === 'blocked' ? project.bottleneck || 'Review this job’s requirements.'
        : phase === 'waiting' && (project.queuePhase === 'waiting' || firstGrant.test(project.bottleneck)) ? project.bottleneck || project.detail : project.detail;
    const action = queueAction(game, project, phase, reason);
    const cancellation = queueCancellation(game, project, phase);
    const paymentId = game.slices.industry.fabBatches[project.id]?.paymentFactId ?? game.slices.compute.chipBatches[project.id]?.paymentId
      ?? game.slices.models.sandboxRuns?.[project.id]?.feeFactId;
    const payment = paymentId ? byFact.get(paymentId) : undefined;
    const entry = payment?.sourceId === project.id ? payment : fees.get(project.id);
    const savedFee = entry ? undefined : savedProjectFee(game, project.id, paymentId);
    const fee = entry ? { cents: entry.amountCents, paid: entry.paidCents === entry.amountCents } : savedFee ? { cents: savedFee, paid: false } : undefined;
    const row = { project, phase, reason, ...(action ? { action } : {}), ...(fee ? { fee } : {}), ...(cancellation ? { cancellation } : {}) };
    if (phase === 'blocked') blocked.push(row);
    else if (phase === 'ready' || phase === 'running') ready.push(row);
    else if (phase === 'complete' || phase === 'cancelled') completed.push(row);
    else waiting.push(row);
  }
  return { blocked, ready, waiting, completed };
}

const stageJobIds = (commandIds: string[]) => new Set(commandIds.flatMap(id => [
  'preparation-' + id, 'training-' + id, 'evaluation-' + id,
]));

/** A delegated plan owns its stage jobs until it ends. Cancelled plans keep
 * their history, but unfinished paid jobs return to the ordinary work queue
 * so the player can resume them independently. Archiving must not hide work.
 */
export function getStudioWorkQueue(game: GameState, projects: StudioProject[]) {
  const planStageJobs: Record<string, StudioProject[]> = {};
  const grouped = new Set<string>();
  const blockedPlanIds = new Set<string>();
  const plans = Object.values(game.slices.models.developmentPlans ?? {})
    .filter(plan => plan.companyId === game.playerCompanyId);
  for (const plan of plans) {
    const ids = stageJobIds(plan.steps.map(step => step.commandId));
    const jobs = projects.filter(project => ids.has(project.id));
    planStageJobs[plan.id] = jobs;
    if (plan.status !== 'cancelled' && plan.status !== 'review' && jobs.some(project => project.status === 'blocked')) blockedPlanIds.add(plan.id);
    for (const project of jobs) {
      if (plan.status !== 'cancelled' || project.status === 'complete') grouped.add(project.id);
    }
  }
  for (const plan of Object.values(game.slices.models.developmentPlanArchive ?? {})) {
    if (plan.companyId !== game.playerCompanyId) continue;
    const ids = stageJobIds(plan.stageCommandIds);
    for (const project of projects) {
      if (ids.has(project.id) && project.status === 'complete') grouped.add(project.id);
    }
  }
  return { individualProjects: projects.filter(project => !grouped.has(project.id)), planStageJobs, blockedPlanIds };
}

import type { GameState } from '../contracts/types';
import type { StudioProject } from './studio';

type QueuePhase = 'blocked' | 'running' | 'ready' | 'paused' | 'waiting' | 'complete' | 'cancelled';
export interface StudioQueueRow {
  project: StudioProject;
  phase: QueuePhase;
  reason: string;
  action?: { label: string; href?: string };
  fee?: { cents: number; paid: boolean };
}

const firstGrant = /^waiting for the next resource grant\.?$/i;

function savedProjectFee(game: GameState, id: string, paymentId: string | undefined): number | undefined {
  const { postedFacts } = game.slices.company;
  if (postedFacts[`${id}:setup`]) return game.slices.models.trainingRuns[id]?.plan?.feeCents;
  if (postedFacts[`${id}:fee`]) return game.slices.research.projects[id]?.feeCents;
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
    if (/unpaid bills|cash reserve|arrears/i.test(reason)) return { label: 'Review finances', href: '#business' };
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
    const paymentId = game.slices.industry.fabBatches[project.id]?.paymentFactId ?? game.slices.compute.chipBatches[project.id]?.paymentId;
    const payment = paymentId ? byFact.get(paymentId) : undefined;
    const entry = payment?.sourceId === project.id ? payment : fees.get(project.id);
    const savedFee = entry ? undefined : savedProjectFee(game, project.id, paymentId);
    const fee = entry ? { cents: entry.amountCents, paid: entry.paidCents === entry.amountCents } : savedFee ? { cents: savedFee, paid: false } : undefined;
    const row = { project, phase, reason, ...(action ? { action } : {}), ...(fee ? { fee } : {}) };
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

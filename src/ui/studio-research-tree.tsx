'use client';

import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { ArrowRight, CheckCheck, Clock3, Compass, Cpu, Database, FlaskConical, Focus, GitBranch, Layers3, List, LockKeyhole, Network, Pause, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { CommandPayload, ComputePool, GameState, ResearchDefinition, ResearchViewItem, RoleAllocation } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { EFFICIENCY_RULES, SYSTEM_RULES, VARIANT_RULES } from '../content/wave4-research';
import { formatMoney, formatUnits, mulDiv } from '../core/index';
import { reservedCash } from '../core/selectors';
import { getCompatibleComputePools, getPoolMultiplierBps } from '../modules/compute-pools';
import { hasCapabilityEvaluation } from '../modules/model-runtime';
import { createResearchModule, getResearchView } from '../modules/research';
import { getAvailableRoleCapacity, STAFF_ROLES } from '../modules/workforce';
import { RivalResearchLicenseControl } from './rival-deal-controls';
import { ActionControl, isQueued } from './components';
import { SystemWorkspace } from './system-workspace';
import type { SystemWorkspaceListItem, SystemWorkspacePart, SystemWorkspaceTab } from './system-workspace';
import { getUiCommandPreview } from './command-preview';
import { DESIGN_RECIPES, TRAINING_WORKSPACES } from '../content/model-designs';
import { CUSTOMIZATION_RESEARCH, CUSTOMIZATION_RESEARCH_GROUPS, CUSTOMIZATION_RESEARCH_IDS, isCustomizationResearch } from '../content/model-customization-research';
import { researchApplicationLink } from './guide-links';
import { AI_SYSTEM_RESEARCH, AI_SYSTEM_RESEARCH_GROUPS, AI_SYSTEM_RESEARCH_IDS } from '../content/ai-systems';
import { useModelWorkspace } from './model-workspace-context';
import { developmentGoalName, developmentGoalResearch } from './development-goals';
import { humanizeDesignRequirement } from './model-design-insights';
import { BANKRUPT_MESSAGE, CRISIS_COMMAND_MESSAGE, inCashCrisis, isBankrupt, operationsSuspended } from '../core/cash-crisis';

export interface StudioResearchTreeProps {
  game: GameState;
  canAct: boolean;
  onQueue: (payload: CommandPayload) => void;
  onOpenPanel: (panelId: string, researchId?: string) => void;
  /** Accepted for older callers; discovery actions now stay in this workspace. */
  onOpenMethod?: (researchId: string) => void;
  submissionError?: string;
  /** Opens the custom editor, preserving any retained design draft. */
  onOpenDesigner?: () => void;
  /** Inspection stays available while the ordinary catalog remains gated. */
  catalogLock?: string | null;
  selection?: { intentId: number; researchId: string } | null;
}

const LANES = [
  { id: 'data', name: 'Data & learning', short: 'Data', icon: Database, ids: ['R2', 'R2A', 'R4', 'R4B', 'R4C', 'S1', 'S2', 'D1', 'D2', 'M8', 'M11', 'T1', 'T9', 'T7', 'T14'] },
  { id: 'evaluation', name: 'Evaluation & alignment', short: 'Evaluation', icon: FlaskConical, ids: ['R1', 'R1A', 'R1B', 'R5', 'R5A', 'R10A', 'S3', 'M12', 'M13', 'A9', 'A10', 'A11', 'A12', 'T10', 'G1', 'G2', 'T11'] },
  { id: 'models', name: 'Models & serving', short: 'Models', icon: Layers3, ids: ['R3', 'R3B', 'R7', 'R7A', 'R8', 'R8A', 'R8B', 'R13', 'R14', 'D4', 'D5', 'D6', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'A1', 'A2', 'A3', 'A4', 'T6', 'T2', 'T3', 'T4', 'T15', 'T8', 'T5', 'T12', 'T13', 'T16', 'T17'] },
  { id: 'agents', name: 'Retrieval & agents', short: 'Agents', icon: Network, ids: ['R6', 'R6A', 'R9', 'R9A', 'R10', 'R11', 'R11A', 'R15', 'D3', 'M9', 'M10', 'A5', 'A6', 'A7', 'A8'] },
  { id: 'operations', name: 'Operations & silicon', short: 'Operations', icon: Cpu, ids: ['R12', 'R12A', 'R16', 'S4', 'S5', 'S6'] },
] as const;
const CUSTOMIZATION_ICONS = { attention: Network, 'context-precision': Cpu, objectives: FlaskConical, behavior: Sparkles } as const;
const CUSTOMIZATION_LANES = CUSTOMIZATION_RESEARCH_GROUPS.map(group => ({ ...group, icon: CUSTOMIZATION_ICONS[group.id] }));
const SYSTEM_LANES = AI_SYSTEM_RESEARCH_GROUPS.map(group => ({ ...group, icon: group.id === 'experts' ? Network : group.id === 'stateful' ? Layers3 : FlaskConical }));
const isSystemResearch = (id: string) => (AI_SYSTEM_RESEARCH_IDS as readonly string[]).includes(id);
type ResearchScope = 'all' | 'customization' | 'systems';

type TreeStatus = ResearchViewItem['status'] | 'queued' | 'blocked';
type StatusFilter = 'all' | 'available' | 'active' | 'complete' | 'locked';
type DetailTab = 'benefits' | 'timing' | 'application' | 'path';
export const RESEARCH_PAGE_SIZE = 5;

/** The measured explorer leaves room for its pager; smaller viewports show fewer complete choices. */
export function getStudioResearchPageCapacity(height: number) {
  return Number.isFinite(height) && height > 0 ? Math.max(2, Math.min(RESEARCH_PAGE_SIZE, Math.floor((height - 48) / 76))) : RESEARCH_PAGE_SIZE;
}

/** Pagination is presentation only; every discovery remains reachable through search, pages and the map. */
export function getStudioResearchPage<T>(items: readonly T[], requestedPage: number, pageSize = RESEARCH_PAGE_SIZE) {
  const size = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : RESEARCH_PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(pageCount - 1, Math.max(0, Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 0));
  return { page, pageCount, start: page * size, items: items.slice(page * size, (page + 1) * size) };
}

type TreeNode = Omit<ResearchViewItem, 'status'> & { definition: ResearchDefinition; status: TreeStatus; gate: string | null; lane: number };
type Position = { x: number; y: number; row: number; lane: number };
type Estimate = { label: string; weeks: number | null; explanation: string; roleFte: number; weeklyWork: number; poolName: string | null };
type ResearchCapacity = { roles: RoleAllocation; pools: readonly ComputePool[]; researchCU: number; suspended: boolean };
type ApplicationState = { summary: string; detail: string; entries?: { name: string; status: string; staff?: string; work?: string; note?: string }[] };
const NODE_WIDTH = 188;
const NODE_HEIGHT = 124;
const LANE_WIDTH = 216;
const ROW_HEIGHT = 166;
const GRAPH_TOP = 24;
const STATUS_LABELS: Record<TreeStatus, string> = { planned: 'Planned', locked: 'Locked', available: 'Available', running: 'Researching', paused: 'Paused', pending: 'Ready next week', complete: 'Researched', queued: 'Start queued', blocked: 'Blocked' };
const laneFor = (id: string) => Math.max(0, LANES.findIndex(lane => (lane.ids as readonly string[]).includes(id)));
const percentage = (value: number, total: number) => Math.min(100, Math.max(0, Math.round(value / Math.max(1, total) * 100)));
const validateResearchCommand = createResearchModule(CONTENT).validateCommand!;
/** The research tree keeps its established class names; the shared frame comes from system-workspace.css. */
const RESEARCH_WORKSPACE_CLASSES: Partial<Record<SystemWorkspacePart, string>> = {
  root: 'research-tree research-viewport-workspace', body: 'research-tree-body', explorer: 'research-tree-explorer', listView: 'research-tree-list-view',
  list: 'research-decision-list', item: 'research-tree-list-card', itemButton: 'research-tree-list-select', itemCode: 'research-tree-list-id',
  detail: 'research-tree-details', detailHeader: 'research-tree-detail-heading', eyebrow: 'research-tree-selected-id', tabs: 'research-detail-tabs',
  content: 'research-tree-detail-content', panel: 'research-tree-detail-block', action: 'research-decision-action',
};

/** Read-only graph gates reuse the domain validator without cloning the whole save.
 * The selected action still receives the complete, authoritative engine preview. */
export function getStudioResearchTreeNodes(game: GameState): TreeNode[] {
  const companyId = game.playerCompanyId;
  const company = game.slices.company.companies[companyId];
  const uncommittedCash = company.cashCents - reservedCash(game, companyId);
  const queuedResearch = new Set(game.queuedCommands.flatMap(command => command.companyId === companyId && command.payload.kind === 'start_research' ? [command.payload.researchId] : []));
  return getResearchView(game, companyId, CONTENT).map(item => {
    const definition = CONTENT.research.find(definition => definition.id === item.id)!;
    const queued = queuedResearch.has(item.id);
    let gate: string | null = null;
    if (!item.project && item.status !== 'complete' && !queued) {
      const command = { id: 'preview', companyId, issuedForWeek: game.week + 1, payload: { kind: 'start_research', researchId: item.id } as const };
      gate = isBankrupt(company) ? BANKRUPT_MESSAGE
        : inCashCrisis(game, companyId) ? CRISIS_COMMAND_MESSAGE
        : validateResearchCommand(game, command, CONTENT)?.message
          ?? (item.feeCents > uncommittedCash ? 'You need more available cash. Other queued choices have already set some aside.' : null);
    }
    const status = queued ? 'queued' : item.status === 'available' && gate ? 'blocked' : item.status;
    return { ...item, definition, status, gate, lane: laneFor(item.id) };
  });
}

/** Each estimate considers one role in isolation. Competing projects can change
 * next week's grants, so this is a readiness explanation, not an admission gate. */
export function getStudioResearchCapacity(game: GameState): ResearchCapacity {
  const companyId = game.playerCompanyId;
  return {
    roles: Object.fromEntries(STAFF_ROLES.map(role => [role, getAvailableRoleCapacity(game, companyId, role)])) as RoleAllocation,
    pools: getCompatibleComputePools(game, companyId, { category: 'research', workloadKind: 'general' }, CONTENT),
    researchCU: game.slices.compute.fleets[companyId]?.allocation.research ?? 0,
    suspended: operationsSuspended(game, companyId),
  };
}

export function getStudioResearchReadiness(node: Pick<ResearchViewItem, 'role' | 'requiredWork' | 'requiredStaff' | 'project'>, capacity: ResearchCapacity) {
  const estimate = estimateResearch(node, capacity.roles, capacity.pools, capacity.researchCU, capacity.suspended);
  const staffRemaining = Math.max(0, (node.project?.requiredStaff ?? node.requiredStaff) - (node.project?.completedStaff ?? 0));
  const computeRemaining = Math.max(0, (node.project?.requiredWork ?? node.requiredWork) - (node.project?.completedWork ?? 0));
  const needsStaff = staffRemaining > 0 && capacity.roles[node.role] <= 0;
  const needsCompute = computeRemaining > 0 && (capacity.researchCU <= 0 || estimate.weeklyWork <= 0);
  const label = capacity.suspended ? 'Unpaid bills have stopped the lab'
    : needsStaff && needsCompute ? 'Needs staff and compute'
      : needsStaff ? 'Needs ' + WORK_POINT_LABELS[node.role] + ' points'
        : needsCompute ? capacity.researchCU <= 0 ? 'Needs research compute' : 'Needs suitable GPUs'
          : 'Resources assigned';
  return { estimate, staffRemaining, computeRemaining, needsStaff, needsCompute, ready: !capacity.suspended && !needsStaff && !needsCompute, label };
}

/** Catalog order within each dependency branch keeps the next link stable.
 * The result includes all ancestors once, with prerequisites before dependants. */
export function getStudioResearchPrerequisiteChain(nodes: readonly TreeNode[], researchId: string): TreeNode[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const visited = new Set<string>([researchId]);
  const chain: TreeNode[] = [];
  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = byId.get(id);
    if (!node) return;
    node.definition.requires.forEach(visit);
    chain.push(node);
  };
  byId.get(researchId)?.definition.requires.forEach(visit);
  return chain;
}

/** Dependencies determine vertical order; a lane never overlaps two cards. */
function graphLayout(nodes: readonly TreeNode[], laneCount: number = LANES.length) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const ranks = new Map<string, number>();
  const rank = (id: string, visiting = new Set<string>()): number => {
    if (ranks.has(id)) return ranks.get(id)!;
    if (visiting.has(id)) return 0;
    const next = new Set(visiting).add(id);
    const parents = byId.get(id)?.definition.requires.filter(parent => byId.has(parent)) ?? [];
    const value = parents.length ? Math.max(...parents.map(parent => rank(parent, next))) + 1 : 0;
    ranks.set(id, value);
    return value;
  };
  nodes.forEach(node => rank(node.id));
  const ordered = [...nodes].sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)! || a.lane - b.lane || a.id.localeCompare(b.id, undefined, { numeric: true }));
  const nextRow = Array.from({ length: laneCount }, () => 0);
  const positions = new Map<string, Position>();
  for (const node of ordered) {
    const parents = node.definition.requires.map(id => positions.get(id)).filter((position): position is Position => !!position);
    const row = Math.max(nextRow[node.lane], ...parents.map(parent => parent.row + 1), 0);
    positions.set(node.id, { lane: node.lane, row, x: node.lane * LANE_WIDTH + 14, y: GRAPH_TOP + row * ROW_HEIGHT });
    nextRow[node.lane] = row + 1;
  }
  return { positions, ordered: [...ordered].sort((a, b) => positions.get(a.id)!.row - positions.get(b.id)!.row || a.lane - b.lane), width: laneCount * LANE_WIDTH, height: Math.max(1, ...nextRow) * ROW_HEIGHT + GRAPH_TOP };
}

/** This is a solo, unassisted estimate, not a simulation of next week's grants. */
function estimateResearch(node: Pick<ResearchViewItem, 'role' | 'requiredWork' | 'requiredStaff' | 'project'>, roleCapacity: RoleAllocation, pools: readonly ComputePool[], researchCU: number, suspended: boolean): Estimate {
  const remainingWork = Math.max(0, node.requiredWork - (node.project?.completedWork ?? 0));
  const remainingStaff = Math.max(0, node.requiredStaff - (node.project?.completedStaff ?? 0));
  const roleFte = roleCapacity[node.role];
  let weeklyWork = 0;
  let poolName: string | null = null;
  for (const pool of pools) {
    const physical = Math.min(researchCU, pool.capacityCU);
    const single = pool.ownership === 'owned' ? Math.min(physical, pool.singleRackCU) : physical;
    const singleWork = mulDiv(single, getPoolMultiplierBps(pool, 'research', false, CONTENT, 'general'), 10_000);
    const connectedWork = pool.ownership === 'owned' && pool.rackCount > 1
      ? mulDiv(physical, getPoolMultiplierBps(pool, 'research', true, CONTENT, 'general'), 10_000) : 0;
    const capacity = Math.max(singleWork, connectedWork);
    if (capacity > weeklyWork) { weeklyWork = capacity; poolName = pool.name; }
  }
  const context = { roleFte, weeklyWork, poolName };
  if (suspended) return { ...context, weeks: null, label: 'Operations suspended', explanation: 'Unpaid bills have stopped the lab, so there is no finish estimate.' };
  if (remainingStaff > 0 && roleFte <= 0) return { ...context, weeks: null, label: 'No ' + WORK_POINT_LABELS[node.role] + ' points', explanation: 'Recruit a specialist who produces ' + WORK_POINT_LABELS[node.role] + ' points. New hires contribute after onboarding.' };
  if (remainingWork > 0 && researchCU <= 0) return { ...context, weeks: null, label: 'No research compute assigned', explanation: 'Assign some compute to research to see a finish estimate.' };
  if (remainingWork > 0 && weeklyWork <= 0) return { ...context, weeks: null, label: 'No suitable GPUs online', explanation: 'No suitable GPU pool is ready for this research. Check its capacity, staff, power, and cooling.' };
  const weeks = Math.max(remainingStaff > 0 ? Math.ceil(remainingStaff / roleFte) : 0, remainingWork > 0 ? Math.ceil(remainingWork / weeklyWork) : 0);
  return { ...context, weeks, label: weeks ? '≈' + weeks + ' work ' + (weeks === 1 ? 'week' : 'weeks') : 'Both meters complete', explanation: 'Estimate assumes this is your only project, using all available ' + WORK_POINT_LABELS[node.role].toLowerCase() + ' points and the best suitable GPU pool within your research limit. Other projects, queued changes, and research assistance may change the timing. The discovery unlocks the week after the work finishes.' };
}

export function getStudioResearchApplication(game: GameState, id: string): ApplicationState {
  const companyId = game.playerCompanyId;
  if (id === 'T5' || id === 'T16') return { summary: id === 'T5' ? 'Choose Neuro-symbolic in Architecture' : 'Enable Retrieval-native in Architecture',
    detail: 'Train a new foundation and pay for an evaluation. In Models, open Experimental work and submit a trial on that version. Accepted proof opens paid service.' };
  if (id === 'T12' || id === 'T17') return { summary: 'Open Experimental work in Models', detail: id === 'T12'
    ? 'Choose two evaluated versions from the same lineage and architecture. Test the merged version, then submit it for a technology trial to prove model merging.'
    : 'Choose a model with a discovered quirk. Edit it to create a separate version, then evaluate the edited model.' };
  if (id === 'T13') return { summary: 'Choose a transfer source in Advanced architecture', detail: 'For a new foundation, select one of your original models with a different backbone and weight-transfer rights. Conversion adds work and a fee.' };
  if (id === 'T14') return { summary: 'Choose a learning schedule or run option', detail: 'Efficient scheduling spends less compute with a wider forecast. Over-training spends more compute for a chance of a jump in the highest-weighted skill.' };
  if (id === 'G1') return { summary: 'Choose a charter in the model designer', detail: 'Open Learning & response style in a custom design. Pick a set of guiding principles, prepare reviewed behavior examples, and include an Align stage to train them.' };
  if (id === 'G2' || id === 'T11') {
    const audit = id === 'G2', suiteId = audit ? 'character-audit-1' : 'interpretability-probe-1';
    const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === companyId && report.suiteId === suiteId);
    return { summary: reports.length ? `${reports.length} saved ${audit ? 'character audits' : 'probes'}` : 'Choose in Evaluation suite', detail: audit
      ? 'Pay for a capability test on the exact version first, then select Character audit. Business customers and assured API buyers use its measured scores.'
      : 'Pay for a capability test on the exact version first, then select Interpretability probe. A probe narrows the character forecast and may reveal a quirk.' };
  }
  if (isSystemResearch(id)) {
    const definition = AI_SYSTEM_RESEARCH.find(item => item.id === id)!;
    const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === companyId && run.plan?.modelDesign?.system?.researchIds.includes(id));
    return { summary: runs.length ? `${runs.length} system designs · ${runs.filter(run => run.status === 'complete').length} completed` : 'Build a new AI foundation',
      detail: definition.description + ' Use the model designer to compare the operating cost, memory, retention and verification tradeoffs. A discovery unlocks a choice for future paid models.' };
  }
  if (isCustomizationResearch(id)) {
    const definition = CUSTOMIZATION_RESEARCH.find(item => item.id === id)!;
    const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === companyId && run.plan?.modelDesign && run.plan.methods.includes(id));
    return { summary: runs.length ? runs.length + ' custom designs · ' + runs.filter(run => run.status === 'complete').length + ' completed' : 'Choose in the model designer',
      detail: definition.description + ' Research unlocks the option. A new paid training run earns its effects; existing models keep their saved design.' };
  }
  const recipe = DESIGN_RECIPES.find(item => item.requiredResearch === id);
  const workspace = Object.values(TRAINING_WORKSPACES).find(item => item.researchId === id);
  if (recipe || workspace) {
    const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === companyId && run.plan?.methods.includes(id));
    const name = recipe?.name ?? workspace!.name;
    const detail = recipe?.description ?? (workspace!.detail + ' on adaptations and foundations. Choose this workspace when planning the run.');
    const usage = runs.length ? runs.length + (runs.length === 1 ? ' run' : ' runs') : 'Choose in Train a model';
    return { summary: name + ' · ' + usage, detail };
  }
  const methods = Object.entries(SYSTEM_RULES).filter(([, rule]) => rule.research === id);
  if (methods.length) {
    const rollouts = Object.values(game.slices.research.systemRollouts).filter(rollout => rollout.companyId === companyId && methods.some(([method]) => method === rollout.method));
    const installed = rollouts.filter(rollout => rollout.status === 'active').length;
    const assistant = id === 'R15' ? game.slices.fleet.assignments[companyId + ':research-assistant'] : undefined;
    const receipt = assistant ? game.slices.fleet.receipts[assistant.id] : undefined;
    return {
      summary: installed ? installed + ' system' + (installed === 1 ? '' : 's') + ' installed' : rollouts.length ? 'Installation in progress' : 'Separate installation required',
      detail: assistant ? `The Research assistant slot is ${assistant.status}.${receipt ? ` It supplied ${formatWorkPoints(receipt.outputUnits)} Research points in Week ${receipt.week}.` : ''}`
        : id === 'R15' ? 'Install this application, then assign an evaluated model to the Research assistant slot.' : 'Research unlocks these systems. Installing them takes additional staff work and compute.',
      entries: methods.map(([method, rule]) => {
        const rollout = rollouts.find(item => item.method === method);
        return { name: rule.name, status: !rollout ? 'Not installed' : rollout.status === 'active' ? 'Installed' : rollout.status === 'ready' ? 'Activates Week ' + rollout.readyWeek : 'Installing',
          staff: formatWorkPoints(rollout?.completedStaff ?? 0) + ' / ' + formatWorkPoints(rollout?.requiredStaff ?? rule.staff) + ' Design points',
          work: formatUnits(rollout?.completedWork ?? 0) + ' / ' + formatUnits(rollout?.requiredWork ?? rule.work) + ' development CUw',
          ...(rollout?.lastBottleneck ? { note: rollout.lastBottleneck } : {}) };
      }),
    };
  }
  const variantKind = Object.entries(VARIANT_RULES).find(([, rule]) => rule.research === id)?.[0];
  if (variantKind) {
    const runs = Object.values(game.slices.models.applicationRuns).filter(run => run.companyId === companyId && run.variant === variantKind);
    const completed = runs.filter(run => run.status === 'complete');
    const evaluated = completed.filter(run => hasCapabilityEvaluation(game, run.outputModelId));
    return { summary: completed.length + ' saved variants · ' + evaluated.length + ' evaluated', detail: (runs.length - completed.length) + ' projects still in progress. Test each new version before releasing it. Research leaves your live models as they are.' };
  }
  const efficiencyKind = Object.entries(EFFICIENCY_RULES).find(([, rule]) => rule.research === id)?.[0];
  if (efficiencyKind) {
    const installs = Object.values(game.slices.products.efficiencyInstalls).filter(item => item.companyId === companyId && item.kind === efficiencyKind);
    const current = installs.filter(item => {
      const product = game.slices.products.offers[item.productId];
      return item.status === 'active' && item.enabled && product && game.slices.products.deployments[product.deploymentId]?.modelId === item.modelId
        && (item.kind !== 'evidence-links' || Object.values(game.slices.products.retrievalInstalls).some(retrieval => retrieval.id === item.retrievalId && retrieval.productId === item.productId && retrieval.status === 'active'));
    });
    return { summary: current.length + ' installations in use', detail: installs.length + ' installations in total; ' + installs.filter(item => item.status !== 'active').length + ' still being built or waiting to activate. Each one works with the product and model it was built for.' };
  }
  if (id === 'R8B') {
    const installs = Object.values(game.slices.products.efficiencyInstalls).filter(item => item.companyId === companyId && item.kind === 'routing' && item.calibration);
    return { summary: installs.length + ' evidence-calibrated routing installations', detail: 'Compare paid reports for the exact primary and secondary model, choose a quality floor, then fund a routing installation. More secondary coverage can save serving work; stricter floors and unsupported workloads fall back to the primary. Both models remain in memory.' };
  }
  const suite = { R1: 'expanded-capabilities-1', R1A: 'behavior-cases-1', R1B: 'workload-slices-1', R10A: 'independent-holdouts-1' }[id];
  if (suite) {
    const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === companyId && report.suiteId === suite);
    const runs = Object.values(game.slices.models.evaluationRuns).filter(run => run.companyId === companyId && run.suiteId === suite && run.status !== 'complete');
    return { summary: reports.length + ' test reports · ' + runs.length + ' unfinished evaluations', detail: id === 'R1B'
      ? 'Fund 40 fixed cases on each of eight workload slices. Compare the exact model versions, useful answers, behavior and serving work before calibrating routing. Reports have a limited scope and do not improve a model or qualify a release.'
      : 'Run this test on a model to see how it performs on unfamiliar cases. Testing measures the model; training improves it.' };
  }
  if (id === 'R2') {
    const jobs = Object.values(game.slices.data.preparationJobs).filter(job => job.companyId === companyId && job.kind === 'curate');
    return { summary: jobs.filter(job => job.status === 'complete').length + ' curation jobs completed', detail: jobs.filter(job => job.status !== 'complete').length + ' curation jobs still in progress. Each revised dataset keeps its quality score and source history.' };
  }
  if (id === 'R6') {
    const installs = Object.values(game.slices.products.retrievalInstalls).filter(item => item.companyId === companyId);
    return { summary: installs.filter(item => item.status === 'active').length + ' active retrieval indexes', detail: installs.filter(item => item.status !== 'active').length + ' indexes still being built or waiting to activate. Each product needs its own upkeep and good source data.' };
  }
  if (['R9', 'R10', 'R11'].includes(id)) {
    const jobs = Object.values(game.slices.agents.jobs).filter(job => job.companyId === companyId && (id !== 'R10' || job.configuration.verification === 'independent') && (id !== 'R11' || job.configuration.mode === 'bounded'));
    return { summary: jobs.length + ' workflow jobs · ' + jobs.filter(job => job.status === 'complete').length + ' completed', detail: id === 'R10' ? 'These jobs use an independent checker. An agent saying it is done is different from a checked result that earns payment.' : id === 'R11' ? 'These jobs let the agent act within set limits. Each has its own model, allowed tools, step limit, and compute budget.' : 'Each workflow costs work points and compute, follows its tool permissions, and records what happened.' };
  }
  if (id === 'R12') {
    const contracts = Object.values(game.slices.products.commercialContracts).filter(contract => contract.companyId === companyId);
    return { summary: contracts.filter(contract => contract.status === 'active').length + ' active business contracts', detail: contracts.filter(contract => contract.status === 'building' || contract.status === 'ready').length + ' contracts being prepared for delivery. This discovery also unlocks facility projects and release preparation.' };
  }
  if (id === 'R16') {
    const designs = Object.values(game.slices.compute.chipDesigns).filter(design => design.companyId === companyId);
    return { summary: designs.length + ' chip designs · ' + designs.filter(design => design.status === 'validated').length + ' validated', detail: 'Design the chip, test a prototype, order production, then install it. Each step has its own cost.' };
  }
  if (id === 'R14') {
    const projects = Object.values(game.slices.compute.fabricProjects).filter(project => project.companyId === companyId);
    const active = projects.filter(project => project.status === 'active');
    const racks = Object.values(game.slices.compute.racks).filter(rack => rack.companyId === companyId && rack.status === 'installed' && active.some(project => project.location === rack.location));
    const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === companyId && run.plan?.methods.includes('R14'));
    return { summary: active.length + ' active fast-fabric projects · ' + racks.length + ' installed racks at those locations', detail: projects.filter(project => project.status !== 'active').length + ' network upgrades still in progress. ' + runs.length + ' sparse training runs recorded, ' + runs.filter(run => run.status === 'complete').length + ' completed. Each run still needs suitable GPUs and enough free capacity.' };
  }
  if (id === 'S1' || id === 'S2') {
    const jobs = Object.values(game.slices.data.syntheticJobs ?? {}).filter(job => job.companyId === companyId);
    const complete = jobs.filter(job => job.phase === 'complete').length;
    const waiting = jobs.filter(job => job.phase === 'awaiting-review').length;
    const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === companyId && run.recipeId === 'targeted-synthetic');
    return { summary: id === 'S1' ? jobs.length + ' teacher-generation ' + (jobs.length === 1 ? 'job' : 'jobs') + ' · ' + waiting + ' awaiting paid review' : complete + ' audited synthetic ' + (complete === 1 ? 'packet' : 'packets') + ' released', detail: (id === 'S2' ? runs.length + ' targeted synthetic training ' + (runs.length === 1 ? 'run' : 'runs') + ', ' + runs.filter(run => run.status === 'complete').length + ' completed. ' : '') + 'Generate cases, pay for review, remove overlap, then train a model. Each step has its own work and results. Research unlocks the process; it does not create the data.' };
  }
  if (id === 'S3') {
    const canaries = Object.values(game.slices.products.canaryReleases ?? {}).filter(item => item.companyId === companyId);
    return { summary: canaries.length + ' saved canaries · ' + canaries.filter(item => item.status === 'qualified').length + ' qualified for promotion', detail: 'Prepare a release, then test it on 1%, 5%, or 10% of eligible public requests. Set a minimum sample, compute budget, and stop rule. The old and new versions get separate test results. Research unlocks these controls; customers must still use the product.' };
  }
  if (id === 'S4') {
    const orders = Object.values(game.slices.products.privateApplianceOrders ?? {}).filter(item => item.companyId === companyId);
    return { summary: orders.length ? orders.filter(item => item.acceptedWeek !== null).length + ' accepted private appliance · ' + orders.filter(item => item.acceptedWeek === null).length + ' in delivery' : 'One named buyer · separate fabrication and delivery', detail: 'Cedar Records needs a qualified model and runtime plus two compatible accelerator racks. You earn the bundle payment when the customer accepts it. The license and ongoing support have their own terms.' };
  }
  if (id === 'S5') {
    const profiles = Object.values(game.slices.compute.facilitySpecializations ?? {}).filter(item => item.companyId === companyId);
    return { summary: profiles.filter(item => item.status === 'active').length + ' specialized sites · ' + profiles.filter(item => item.status === 'building' || item.status === 'ready').length + ' retrofits in progress', detail: 'Choose one site upgrade at a time: cheaper eligible customer service with less training capacity, or faster training across compatible racks with less serving capacity. A replacement takes effect after the upgrade work finishes.' };
  }
  if (id === 'S6') {
    const designs = Object.values(game.slices.compute.chipDesigns).filter(item => item.companyId === companyId && item.successor);
    return { summary: designs.length + ' successor designs · ' + designs.filter(item => item.status === 'validated').length + ' qualified', detail: 'Choose a qualified first-generation chip to build on. Add +1 MU per useful CU or +10% compatible throughput. Pay for the new design and prototype, then order chips to install or sell to an eligible buyer.' };
  }
  const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === companyId && run.plan?.methods.includes(id));
  return { summary: runs.length + ' training runs using this method · ' + runs.filter(run => run.status === 'complete').length + ' completed', detail: 'Each training plan lists the methods it uses. A new run still needs suitable data, staff, compute, and a test of the finished model.' };
}

function StatusIcon({ status }: { status: TreeStatus }) {
  const Icon = status === 'complete' ? CheckCheck : status === 'running' ? FlaskConical : status === 'paused' ? Pause : status === 'pending' || status === 'queued' ? Clock3 : status === 'available' ? Sparkles : LockKeyhole;
  return <Icon size={12} aria-hidden="true" />;
}

export function StudioResearchDesignerShortcut({ onOpenDesigner, onOpenPanel }: Pick<StudioResearchTreeProps, 'onOpenDesigner' | 'onOpenPanel'>) {
  return <button type="button" onClick={() => onOpenDesigner ? onOpenDesigner() : onOpenPanel('lab-projects')}>Open model designer</button>;
}

export function StudioResearchTree({ game, canAct, onQueue, onOpenPanel, onOpenDesigner, catalogLock, selection, submissionError }: StudioResearchTreeProps) {
  const uniqueId = useId().replaceAll(':', '');
  const developmentGoal = useModelWorkspace()?.developmentGoal;
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>());
  const detailRef = useRef<HTMLElement>(null);
  const explorerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ResearchScope>('all');
  const [laneFilter, setLaneFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [view, setView] = useState<'map' | 'list'>('list');
  const [listStart, setListStart] = useState(0);
  const [pageSize, setPageSize] = useState(RESEARCH_PAGE_SIZE);
  const [pathPage, setPathPage] = useState(0);
  const [applicationPage, setApplicationPage] = useState(0);
  const [mapZoom, setMapZoom] = useState(0.8);
  const [pathOnly, setPathOnly] = useState(false);
  useEffect(() => {
    const explorer = explorerRef.current;
    if (!explorer || typeof ResizeObserver === 'undefined') return;
    const update = () => setPageSize(getStudioResearchPageCapacity(explorer.clientHeight));
    const observer = new ResizeObserver(update); observer.observe(explorer); update();
    return () => observer.disconnect();
  }, []);
  const [listAnchorId, setListAnchorId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('benefits');
  const [lastFilterKey, setLastFilterKey] = useState('');
  const summaryNodes = useMemo(() => getStudioResearchTreeNodes(game), [game]);
  const [selectedId, setSelectedId] = useState(() => summaryNodes.find(node => node.status === 'running' || node.status === 'paused')?.id ?? summaryNodes.find(node => node.status === 'available')?.id ?? summaryNodes[0]?.id ?? 'R1');
  const [consumedSelection, setConsumedSelection] = useState<number | null>(null);
  if (selection && selection.intentId !== consumedSelection) {
    setConsumedSelection(selection.intentId);
    {
      setSelectedId(selection.researchId); setQuery(''); setLaneFilter('all'); setStatusFilter('all'); setDetailTab('benefits'); setPathPage(0); setApplicationPage(0); setListAnchorId(selection.researchId);
      setScope(isSystemResearch(selection.researchId) ? 'systems' : isCustomizationResearch(selection.researchId) ? 'customization' : 'all');
    }
  }
  const selectedSummary = summaryNodes.find(node => node.id === selectedId);
  const selectedPayload = useMemo<CommandPayload | null>(() => !selectedSummary || ['complete', 'pending'].includes(selectedSummary.status) ? null
    : selectedSummary.project ? { kind: 'set_research_paused', projectId: selectedSummary.project.id, paused: selectedSummary.status !== 'paused' }
      : { kind: 'start_research', researchId: selectedSummary.id }, [selectedSummary]);
  const selectedQuote = selectedPayload ? getUiCommandPreview(game, selectedPayload, CONTENT) : null;
  const selectedQueued = selectedPayload ? isQueued(game, selectedPayload) : false;
  const selected = useMemo(() => {
    if (!selectedSummary || !selectedQuote || selectedQueued) return selectedSummary;
    const status = !selectedSummary.project && selectedQuote.accepted ? 'available'
      : selectedSummary.status === 'available' && !selectedQuote.accepted ? 'blocked' : selectedSummary.status;
    return { ...selectedSummary, status, gate: selectedQuote.reason?.message ?? null };
  }, [selectedSummary, selectedQuote, selectedQueued]);
  const nodes = useMemo(() => selected ? summaryNodes.map(node => node.id === selected.id ? selected : node) : summaryNodes, [summaryNodes, selected]);
  const byId = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
  const capacity = useMemo(() => getStudioResearchCapacity(game), [game]);
  const readiness = useMemo(() => new Map(nodes.map(node => [node.id, getStudioResearchReadiness(node, capacity)])), [nodes, capacity]);
  const estimates = useMemo(() => new Map(nodes.map(node => [node.id, readiness.get(node.id)!.estimate])), [nodes, readiness]);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const displayLanes = scope === 'customization' ? CUSTOMIZATION_LANES : scope === 'systems' ? SYSTEM_LANES : LANES;
  const inScope = (id: string) => scope === 'all' || (scope === 'systems' ? isSystemResearch(id) : isCustomizationResearch(id));
  const displayLane = (node: TreeNode) => scope === 'customization'
    ? CUSTOMIZATION_LANES.find(lane => (lane.ids as readonly string[]).includes(node.id)) ?? LANES[node.lane]
    : scope === 'systems' ? SYSTEM_LANES.find(lane => (lane.ids as readonly string[]).includes(node.id)) ?? LANES[node.lane] : LANES[node.lane];
  const matches = nodes.filter(node => inScope(node.id)
    && (laneFilter === 'all' || displayLane(node).id === laneFilter)
    && (statusFilter === 'all' || statusFilter === 'available' && node.status === 'available' || statusFilter === 'active' && ['running', 'paused', 'queued', 'pending'].includes(node.status) || statusFilter === 'complete' && node.status === 'complete' || statusFilter === 'locked' && ['locked', 'blocked', 'planned'].includes(node.status))
    && (!normalizedQuery || [node.id, node.name, node.description, displayLane(node).name, WORK_POINT_LABELS[node.role]].join(' ').toLocaleLowerCase().includes(normalizedQuery)));
  const goalResearchIds = new Set<string>();
  const addGoalPath = (id: string) => { if (goalResearchIds.has(id)) return; goalResearchIds.add(id); byId.get(id)?.definition.requires.forEach(addGoalPath); };
  developmentGoalResearch(developmentGoal).forEach(addGoalPath);
  const filterKey = [scope, laneFilter, statusFilter, normalizedQuery].join('|');
  if (filterKey !== lastFilterKey) { setLastFilterKey(filterKey); setListStart(0); }
  const decisionOrder: Record<TreeStatus, number> = { running: 0, paused: 0, queued: 0, pending: 0, available: 1, blocked: 2, locked: 3, planned: 4, complete: 5 };
  const decisionMatches = [...matches].sort((a, b) => Number(goalResearchIds.has(b.id)) - Number(goalResearchIds.has(a.id)) || decisionOrder[a.status] - decisionOrder[b.status]);
  if (listAnchorId) {
    const index = decisionMatches.findIndex(node => node.id === listAnchorId);
    if (index >= 0) setListStart(index);
    setListAnchorId(null);
  }
  const list = getStudioResearchPage(decisionMatches, Math.floor(listStart / pageSize), pageSize);
  const matchIds = new Set(matches.map(node => node.id));
  const filtered = !!normalizedQuery || laneFilter !== 'all' || statusFilter !== 'all';
  const visibleIds = new Set(matchIds);
  const addPrerequisites = (id: string) => {
    for (const prerequisite of byId.get(id)?.definition.requires ?? []) if (!visibleIds.has(prerequisite)
      && inScope(prerequisite)) { visibleIds.add(prerequisite); addPrerequisites(prerequisite); }
  };
  matches.forEach(node => addPrerequisites(node.id));
  const pathIds = new Set(selected ? [selected.id, ...getStudioResearchPrerequisiteChain(nodes, selected.id).map(node => node.id), ...nodes.filter(node => node.definition.requires.includes(selected.id)).map(node => node.id)] : []);
  const layout = graphLayout(nodes.filter(node => visibleIds.has(node.id) && (!pathOnly || pathIds.has(node.id))).map(node => scope !== 'all'
    ? { ...node, lane: displayLanes.findIndex(lane => (lane.ids as readonly string[]).includes(node.id)) } : node), displayLanes.length);
  const successors = selected ? nodes.filter(node => node.definition.requires.includes(selected.id)) : [];
  const prerequisiteChain = selected ? getStudioResearchPrerequisiteChain(nodes, selected.id) : [];
  const prerequisiteIds = new Set([selected?.id, ...prerequisiteChain.map(node => node.id)]);
  const relatedIds = new Set([...prerequisiteIds, ...successors.map(node => node.id)]);
  const nextPrerequisite = prerequisiteChain.find(node => node.status !== 'complete');
  const collectionNodes = nodes.filter(node => inScope(node.id));
  const completed = collectionNodes.filter(node => node.status === 'complete').length;
  const active = collectionNodes.filter(node => ['running', 'paused', 'queued', 'pending'].includes(node.status)).length;
  const available = collectionNodes.filter(node => node.status === 'available').length;
  const application = selected ? getStudioResearchApplication(game, selected.id) : null;
  const applicationLink = selected ? researchApplicationLink(selected.id) : undefined;
  const estimate = selected ? estimates.get(selected.id)! : null;

  const focusNode = (id: string, clearFilters = false) => {
    if (clearFilters) { setQuery(''); setLaneFilter('all'); setStatusFilter('all'); }
    if (!inScope(id)) setScope('all');
    setSelectedId(id);
    setDetailTab('benefits'); setPathPage(0); setApplicationPage(0);
    setListAnchorId(id);
    requestAnimationFrame(() => {
      const mapNode = nodeRefs.current.get('map-' + id);
      const listNode = nodeRefs.current.get('list-' + id);
      const target = mapNode?.getClientRects().length ? mapNode : listNode ?? detailRef.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    });
  };
  const handleNodeKey = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const current = layout.positions.get(id);
    if (!current) return;
    const candidates = layout.ordered.filter(node => node.id !== id).map(node => ({ id: node.id, position: layout.positions.get(node.id)! }));
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
    const directional = candidates.filter(({ position }) => vertical ? position.lane === current.lane && (forward ? position.row > current.row : position.row < current.row) : forward ? position.lane > current.lane : position.lane < current.lane);
    directional.sort((a, b) => vertical ? Math.abs(a.position.row - current.row) - Math.abs(b.position.row - current.row) : Math.abs(a.position.lane - current.lane) - Math.abs(b.position.lane - current.lane) || Math.abs(a.position.row - current.row) - Math.abs(b.position.row - current.row));
    const target = event.key === 'Home' ? layout.ordered[0]?.id : event.key === 'End' ? layout.ordered[layout.ordered.length - 1]?.id : directional[0]?.id;
    event.preventDefault();
    if (target) focusNode(target);
  };
  const nodeDetail = (node: TreeNode) => {
    if (node.status === 'complete') return 'Ready to use';
    if (node.status === 'queued') return 'Starts at Week ' + (game.week + 1);
    if (node.status === 'pending') return 'Unlocks Week ' + (node.project?.availableWeek ?? game.week + 1);
    if (node.status === 'running' || node.status === 'paused') return Math.round(node.progressBps / 100) + '% combined research progress';
    if (node.status === 'locked') return node.definition.requires.length + (node.definition.requires.length === 1 ? ' prerequisite' : ' prerequisites') + ' · ' + formatMoney(node.feeCents);
    if (node.gate) return 'Review requirements · ' + formatMoney(node.feeCents);
    const timing = estimates.get(node.id)!;
    return formatMoney(node.feeCents) + ' · ' + (timing.weeks === null ? timing.label : '≈' + timing.weeks + 'w solo estimate');
  };

  if (!selected || !estimate || !application) return <section className="research-tree research-selection-unavailable" aria-label="Research pathways"><h2>This discovery is unavailable</h2><p role="status">The exact selected discovery is not in this catalogue. Choose a method to continue.</p><label>Research method<select value="" onChange={event => { if (event.target.value) focusNode(event.target.value, true); }}><option value="">Choose a discovery</option>{nodes.map(node => <option key={node.id} value={node.id}>{node.id} · {node.name}</option>)}</select></label></section>;
  const resources = readiness.get(selected.id)!;
  const directPrerequisites = new Set(selected.definition.requires);
  const orderedPath = [...prerequisiteChain].sort((a, b) => Number(directPrerequisites.has(b.id)) - Number(directPrerequisites.has(a.id)));
  const path = getStudioResearchPage(orderedPath, pathPage, 3);
  const applications = getStudioResearchPage(application.entries ?? [], applicationPage, 1);
  const showAvailable = () => { setQuery(''); setLaneFilter('all'); setStatusFilter('available'); };
  const toolbar = <>
    <div className="research-catalog-bar">
      <div className="research-tree-scope" role="group" aria-label="Research collection">
        <button type="button" aria-pressed={scope === 'all'} onClick={() => { setScope('all'); setQuery(''); setLaneFilter('all'); setStatusFilter('all'); }}><GitBranch size={15} aria-hidden="true" />All research<span>{nodes.length}</span></button>
        <button type="button" aria-pressed={scope === 'customization'} onClick={() => { setScope('customization'); setQuery(''); setLaneFilter('all'); setStatusFilter('all'); if (!isCustomizationResearch(selected.id)) { setSelectedId('M1'); setDetailTab('benefits'); } }}><SlidersHorizontal size={15} aria-hidden="true" />Model customization<span>{CUSTOMIZATION_RESEARCH_IDS.length}</span></button>
        <button type="button" aria-pressed={scope === 'systems'} onClick={() => { setScope('systems'); setQuery(''); setLaneFilter('all'); setStatusFilter('all'); if (!isSystemResearch(selected.id)) { setSelectedId('A1'); setDetailTab('benefits'); } }}><Network size={15} aria-hidden="true" />AI systems<span>{AI_SYSTEM_RESEARCH_IDS.length}</span></button>
      </div>
      <div className="research-catalog-counts" aria-label="Research status"><span><strong>{completed}</strong> researched</span><span><strong>{active}</strong> in progress</span><button type="button" onClick={showAvailable}><strong>{available}</strong> available</button></div>
      {scope !== 'all' && <StudioResearchDesignerShortcut onOpenDesigner={onOpenDesigner} onOpenPanel={onOpenPanel} />}<button type="button" className="research-programs-shortcut" aria-label="Open research programs" title="Programs develop architecture potential or test systems against harder workloads." onClick={() => onOpenPanel('research-programs')}>Programs<ArrowRight size={14} aria-hidden="true" /></button>
    </div>
    <div className="research-tree-tools">
      <label className="research-tree-search" htmlFor={uniqueId + '-search'}><Search size={16} aria-hidden="true" /><span className="research-tree-sr-only">Search research</span><input id={uniqueId + '-search'} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a method, role or idea…" /></label>
      <label className="research-tree-filter" htmlFor={uniqueId + '-lane'}><span className="research-tree-sr-only">Pathway</span><select id={uniqueId + '-lane'} value={laneFilter} onChange={event => setLaneFilter(event.target.value)}><option value="all">All pathways</option>{displayLanes.map(lane => <option key={lane.id} value={lane.id}>{lane.name}</option>)}</select></label>
      <label className="research-tree-filter" htmlFor={uniqueId + '-status'}><span className="research-tree-sr-only">Stage</span><select id={uniqueId + '-status'} value={statusFilter} onChange={event => setStatusFilter(event.target.value as StatusFilter)}><option value="all">All stages</option><option value="available">Available</option><option value="active">In progress</option><option value="complete">Researched</option><option value="locked">Locked or blocked</option></select></label>
      <div className="research-tree-view-toggle" role="group" aria-label="Research presentation"><button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={14} aria-hidden="true" />Choices</button><button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}><GitBranch size={14} aria-hidden="true" />Full map</button></div>
    </div>
    <div className="research-tree-context"><p role="status">{filtered ? matches.length + ' matching ' + (matches.length === 1 ? 'method' : 'methods') : scope === 'customization' ? CUSTOMIZATION_RESEARCH_IDS.length + ' methods across four design pathways' : scope === 'systems' ? '12 discoveries across three operating designs' : nodes.length + ' methods across five pathways'}{developmentGoal && <span className="research-objective-inline"> · <Compass size={13} aria-hidden="true" />{developmentGoalName(developmentGoal)} first</span>}</p><div>{filtered && <button type="button" onClick={() => { setQuery(''); setLaneFilter('all'); setStatusFilter('all'); }}>Clear filters</button>}<span className="research-catalog-help">Discoveries unlock choices; applications earn their effects.</span></div></div>
  </>;
  const mapView = <div className="research-tree-map-view">
    <div className="research-tree-map-legend"><span><i className="is-complete" />Researched</span><span><i className="is-available" />Available</span><span><i className="is-running" />In progress</span><span><i className="is-locked" />Locked</span><span className="research-tree-keyboard-note">Tab to a method · Arrow keys move · Enter selects</span></div>
    <p className="research-tree-sr-only" id={uniqueId + '-map-help'}>The diagram runs from top to bottom. Use Tab to reach each research button, or arrow keys to move within and between pathways. The Choices view includes every prerequisite as a text link. Selecting a method highlights its full prerequisite chain and immediate successors.</p>
    <div className="research-tree-map-scroll" ref={mapRef} tabIndex={0} role="region" aria-label="Research map pan area" aria-describedby={uniqueId + '-map-help'}>
      {matches.length === 0 ? <div className="research-tree-empty"><Search size={22} aria-hidden="true" /><strong>No matching research</strong><p>Try a method name, role, or a different stage.</p><button type="button" onClick={() => { setScope('all'); setQuery(''); setLaneFilter('all'); setStatusFilter('all'); }}>Show every method</button></div> : <>
        <div className="research-tree-scaled-map" style={{ zoom: mapZoom }}><div className="research-tree-lane-headings" style={{ width: layout.width, gridTemplateColumns: `repeat(${displayLanes.length}, ${LANE_WIDTH}px)` }}>{displayLanes.map((lane, index) => { const Icon = lane.icon; return <div key={lane.id} className={'research-tree-lane-heading lane-' + index}><Icon size={16} aria-hidden="true" /><span>{lane.name}<small>{nodes.filter(node => displayLane(node).id === lane.id && node.status === 'complete').length} / {nodes.filter(node => displayLane(node).id === lane.id).length} researched</small></span></div>; })}</div>
        <div className="research-tree-canvas" style={{ width: layout.width, height: layout.height }}>
          {displayLanes.map((lane, index) => <div key={lane.id} className={'research-tree-lane lane-' + index} style={{ left: index * LANE_WIDTH, width: LANE_WIDTH }} />)}
          <svg className="research-tree-edges" width={layout.width} height={layout.height} aria-hidden="true">
            <defs><marker id={uniqueId + '-arrow'} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 1 1 L 6 4 L 1 7" fill="none" stroke="context-stroke" strokeWidth="1.4" /></marker></defs>
            {layout.ordered.flatMap(node => node.definition.requires.map((parentId, edgeIndex) => {
              const from = layout.positions.get(parentId), to = layout.positions.get(node.id);
              if (!from || !to) return null;
              const selectedEdge = prerequisiteIds.has(node.id) && prerequisiteIds.has(parentId) || parentId === selected.id;
              const parentDone = byId.get(parentId)?.status === 'complete';
              const x1 = from.x + NODE_WIDTH / 2, y1 = from.y + NODE_HEIGHT;
              const x2 = to.x + NODE_WIDTH / 2 + (edgeIndex - (node.definition.requires.length - 1) / 2) * 12, y2 = to.y - 4;
              const bend = y1 + 13 + edgeIndex * 4;
              const gutter = from.lane < to.lane ? to.lane * LANE_WIDTH + 4 + edgeIndex * 3 : (to.lane + 1) * LANE_WIDTH - 4 - edgeIndex * 3;
              const path = from.lane === to.lane && to.row === from.row + 1 ? `M ${x1} ${y1} V ${bend} H ${x2} V ${y2}` : `M ${x1} ${y1} V ${bend} H ${gutter} V ${y2 - 12} H ${x2} V ${y2}`;
              return <path key={parentId + '-' + node.id} data-research-from={parentId} data-research-to={node.id} d={path} className={(selectedEdge ? 'is-selected ' : '') + (parentDone ? 'is-satisfied' : 'is-unmet')} markerEnd={'url(#' + uniqueId + '-arrow)'} />;
            }))}
          </svg>
          {layout.ordered.map(node => { const position = layout.positions.get(node.id)!; return <button key={node.id} type="button" ref={element => { if (element) nodeRefs.current.set('map-' + node.id, element); else nodeRefs.current.delete('map-' + node.id); }} className={'research-tree-node status-' + node.status + (selected.id === node.id ? ' is-selected' : '') + (relatedIds.has(node.id) && selected.id !== node.id ? ' is-related' : '') + (filtered && !matchIds.has(node.id) ? ' is-context' : '')} style={{ left: position.x, top: position.y, width: NODE_WIDTH, height: NODE_HEIGHT } as CSSProperties} aria-pressed={selected.id === node.id} aria-controls="research-tree-details" aria-label={node.id + ': ' + node.name + '. ' + STATUS_LABELS[node.status] + '. ' + nodeDetail(node)} title={nodeDetail(node)} onClick={() => { setSelectedId(node.id); setDetailTab('benefits'); setPathPage(0); setApplicationPage(0); }} onKeyDown={event => handleNodeKey(event, node.id)}><span className="research-tree-node-top"><span>{node.id}</span><span className={'research-tree-status status-' + node.status}><StatusIcon status={node.status} />{STATUS_LABELS[node.status]}</span></span><strong>{node.name}</strong><span className="research-tree-node-detail">{nodeDetail(node)}</span>{node.project && node.status !== 'complete' && <progress aria-label={node.name + ' combined research progress'} value={node.progressBps} max={10000} />}</button>; })}
        </div>
      </div></>}
    </div>
    <div className="research-tree-map-footer"><label><input type="checkbox" checked={pathOnly} onChange={event => setPathOnly(event.target.checked)} />Selected path only</label><div className="research-map-pan" role="group" aria-label="Pan research map"><button type="button" aria-label="Pan map up" onClick={() => mapRef.current?.scrollBy({ top: -180 })}>↑</button><button type="button" aria-label="Pan map down" onClick={() => mapRef.current?.scrollBy({ top: 180 })}>↓</button><button type="button" aria-label="Pan map left" onClick={() => mapRef.current?.scrollBy({ left: -180 })}>←</button><button type="button" aria-label="Pan map right" onClick={() => mapRef.current?.scrollBy({ left: 180 })}>→</button></div><button type="button" aria-label="Zoom out research map" disabled={mapZoom <= .4} onClick={() => setMapZoom(value => Math.max(.4, Math.round((value - .2) * 10) / 10))}>−</button><span>{Math.round(mapZoom * 100)}%</span><button type="button" aria-label="Zoom in research map" disabled={mapZoom >= 1.4} onClick={() => setMapZoom(value => Math.min(1.4, Math.round((value + .2) * 10) / 10))}>+</button><button type="button" onClick={() => focusNode(selected.id, true)}><Focus size={13} aria-hidden="true" />Find selected</button></div>
  </div>;
  const tabs: SystemWorkspaceTab[] = [
    { id: 'benefits', label: 'Overview', panelLabel: 'Discovery overview', panelClassName: 'research-decision-overview', content: <>
      <p>{selected.description}</p>
      <dl className="research-tree-facts research-decision-costs"><div><dt>Entry fee{selected.project ? ' · paid' : ''}</dt><dd>{formatMoney(selected.feeCents)}</dd></div><div><dt>{WORK_POINT_LABELS[selected.role]} work</dt><dd>{formatWorkPoints(selected.requiredStaff)} points</dd></div><div><dt>Research compute</dt><dd>{formatUnits(selected.requiredWork)} CUw</dd></div></dl>
      {selected.project && <div className="research-tree-meters"><label><span>{WORK_POINT_LABELS[selected.role]} work<strong>{formatWorkPoints(selected.project.completedStaff)} / {formatWorkPoints(selected.requiredStaff)}</strong></span><progress value={selected.project.completedStaff} max={selected.requiredStaff} aria-label={selected.name + ' point progress: ' + percentage(selected.project.completedStaff, selected.requiredStaff) + ' percent'} /></label><label><span>Research work<strong>{formatUnits(selected.project.completedWork)} / {formatUnits(selected.requiredWork)} CUw</strong></span><progress value={selected.project.completedWork} max={selected.requiredWork} aria-label={selected.name + ' compute work: ' + percentage(selected.project.completedWork, selected.requiredWork) + ' percent'} /></label></div>}
      {selected.status === 'complete' ? <p className="research-tree-unlocked"><CheckCheck size={15} aria-hidden="true" />{application.summary}</p> : selected.status === 'pending' ? <p className="research-tree-unlocked"><Clock3 size={15} aria-hidden="true" />Both meters complete. Unlocks in Week {selected.project?.availableWeek ?? game.week + 1}.</p> : selected.gate ? <p className="research-tree-gate"><LockKeyhole size={14} aria-hidden="true" />{humanizeDesignRequirement(selected.gate)}</p> : <p className="research-readiness-summary"><Clock3 size={14} aria-hidden="true" />{resources.label}. Both meters must finish; unlocks the following week.</p>}
      {selected.project?.lastBottleneck && !['complete', 'pending'].includes(selected.status) && <p className="research-tree-bottleneck">{selected.project.lastBottleneck}</p>}
      {nextPrerequisite && (selected.status === 'locked' || selected.status === 'blocked') && <button type="button" className="research-tree-next-prerequisite" data-research-target={nextPrerequisite.id} onClick={() => focusNode(nextPrerequisite.id, true)}><GitBranch size={16} aria-hidden="true" /><span>Next prerequisite: <strong>{nextPrerequisite.id} · {nextPrerequisite.name}</strong></span><ArrowRight size={15} aria-hidden="true" /></button>}
    </> },
    { id: 'timing', label: 'Resources', panelLabel: 'Research resources', panelClassName: 'research-tree-effort', content: <><h4>{estimate.label}{estimate.weeks !== null && estimate.weeks > 0 ? ' · solo estimate' : ''}</h4><p>{estimate.explanation}</p><dl className="research-resource-facts"><div><dt>{WORK_POINT_LABELS[selected.role]} output</dt><dd>{formatWorkPoints(estimate.roleFte)} points / week</dd></div><div><dt>Research allocation</dt><dd>{formatUnits(capacity.researchCU)} CU</dd></div><div><dt>Best compatible rate</dt><dd>{formatUnits(estimate.weeklyWork)} effective CUw / week</dd></div>{estimate.poolName && <div><dt>GPU pool</dt><dd>{estimate.poolName}</dd></div>}</dl><p className="research-tree-cost-note">Payroll and rented compute continue separately. Both research meters must finish.</p><div className="research-resource-actions"><button type="button" onClick={() => onOpenPanel('people')}>Review team output</button><button type="button" onClick={() => onOpenPanel('compute')}>Review compute</button></div></> },
    { id: 'application', label: 'Application', panelLabel: 'Discovery application', panelClassName: 'research-tree-application', content: <><h4>{application.summary}</h4><p>{application.detail}</p>{selected.status !== 'complete' && <p className="research-tree-application-gate">Unlock this discovery before using it.</p>}{applications.items.map(entry => <article key={entry.name} className="research-application-record"><strong>{entry.name} · {entry.status}</strong><p>{entry.staff}{entry.work ? ' · ' + entry.work : ''}</p>{entry.note && <p className="research-tree-bottleneck">{entry.note}</p>}</article>)}{applications.pageCount > 1 && <nav className="research-choice-pagination" aria-label="Application projects"><button type="button" disabled={!applications.page} onClick={() => setApplicationPage(applications.page - 1)}>Previous</button><span>{applications.page + 1} / {applications.pageCount}</span><button type="button" disabled={applications.page + 1 >= applications.pageCount} onClick={() => setApplicationPage(applications.page + 1)}>Next</button></nav>}{applicationLink && selected.status !== 'complete' && <button type="button" className="research-tree-open-application" onClick={() => onOpenPanel(applicationLink.href.slice(1), selected.id)}>{applicationLink.label}<ArrowRight size={15} aria-hidden="true" /></button>}{selected.id === 'R14' && <button type="button" className="research-tree-resource-link" onClick={() => onOpenPanel('lab-projects')}>Plan a sparse foundation<ArrowRight size={14} aria-hidden="true" /></button>}</> },
    { id: 'path', label: 'Path & requirements', panelLabel: 'Discovery path', content: <><h4>{directPrerequisites.size ? 'Finish all ' + directPrerequisites.size + ' direct prerequisites' : 'No earlier discoveries required'}</h4><p className="research-tree-cost-note">{prerequisiteChain.length} earlier discoveries in this path. Required discoveries become usable the week after completion.</p>{path.items.length ? <div className="research-tree-prerequisite-links">{path.items.map(node => <button type="button" key={node.id} onClick={() => focusNode(node.id, true)}><span>{node.id} · {node.name}</span><span>{directPrerequisites.has(node.id) ? 'Required · ' : 'Earlier step · '}{STATUS_LABELS[node.status]}</span><ArrowRight size={13} aria-hidden="true" /></button>)}</div> : <p>This discovery starts a new research path.</p>}{path.pageCount > 1 && <nav className="research-choice-pagination" aria-label="Prerequisite path pages"><button type="button" disabled={!path.page} onClick={() => setPathPage(path.page - 1)}>Previous</button><span>{path.start + 1}–{path.start + path.items.length} of {prerequisiteChain.length}</span><button type="button" disabled={path.page + 1 >= path.pageCount} onClick={() => setPathPage(path.page + 1)}>Next</button></nav>}{successors.length ? <label className="research-next-selector" htmlFor={uniqueId + '-successor'}>Opens the path to {successors.length} {successors.length === 1 ? 'discovery' : 'discoveries'}<select id={uniqueId + '-successor'} value="" onChange={event => { if (event.target.value) focusNode(event.target.value, true); }}><option value="">Choose a following discovery</option>{successors.map(node => <option key={node.id} value={node.id}>{node.id} · {node.name} · {STATUS_LABELS[node.status]}</option>)}</select></label> : <p className="research-tree-cost-note">This is the final discovery on this path. Put it to work in its application.</p>}</> },
  ];
  const listItems: SystemWorkspaceListItem[] = list.items.map(node => ({ id: node.id, code: node.id, title: node.name, meta: nodeDetail(node), className: 'status-' + node.status,
    badge: { label: STATUS_LABELS[node.status], icon: <StatusIcon status={node.status} />, className: 'research-tree-status status-' + node.status } }));
  // Called as a function so every slot stays in this component's element tree.
  return SystemWorkspace({
    id: uniqueId + '-research', label: 'Research pathways', view, attributes: { 'data-scope': scope }, classNames: RESEARCH_WORKSPACE_CLASSES,
    toolbar, alternateView: mapView, listLabel: 'Research choices', listReturnLabel: null,
    groups: [{ id: 'choices', items: listItems }], selectedId: selected.id,
    onSelect: id => { setSelectedId(id); setDetailTab('benefits'); setPathPage(0); setApplicationPage(0); },
    empty: <div className="research-tree-empty"><Search size={22} aria-hidden="true" /><strong>No matching research</strong><p>Try another name, role or stage.</p></div>,
    listFooter: matches.length > 0 ? <nav className="research-choice-pagination" aria-label="Research choice pages"><button type="button" disabled={list.page === 0} onClick={() => setListStart((list.page - 1) * pageSize)}>Previous</button><span role="status">{list.start + 1}–{list.start + list.items.length} of {matches.length}</span><button type="button" disabled={list.page + 1 >= list.pageCount} onClick={() => setListStart((list.page + 1) * pageSize)}>Next</button></nav> : null,
    bindItem: (id, element) => { if (element) nodeRefs.current.set('list-' + id, element); else nodeRefs.current.delete('list-' + id); },
    bindExplorer: element => { explorerRef.current = element; }, bindDetail: element => { detailRef.current = element; },
    detail: {
      id: 'research-tree-details', attributes: { 'data-research-method': selected.id }, eyebrow: <>{selected.id} · {displayLane(selected).name}</>, title: selected.name,
      badge: { label: STATUS_LABELS[selected.status], icon: <StatusIcon status={selected.status} />, className: 'research-tree-status status-' + selected.status },
      tabsLabel: 'Selected discovery details', tabs, activeTab: detailTab, onTabChange: id => setDetailTab(id as DetailTab),
      action: <>{submissionError && <p className="research-tree-submission-error" role="alert">{submissionError}</p>}{selected.status === 'complete' ? <p><strong>Discovery available.</strong> Using it is a separate project with its own costs and requirements.</p> : <p><strong>{formatMoney(selected.feeCents)}</strong> {selected.project ? 'entry fee paid' : selected.status === 'queued' ? 'reserved entry fee' : 'entry fee'} · <strong>{selected.status === 'pending' ? 'Ready next week' : estimate.label}</strong>{selected.status !== 'pending' && estimate.weeks !== null && estimate.weeks > 0 ? ' if working alone' : ''}</p>}
        {catalogLock ? <p className="research-tree-gate" role="status"><LockKeyhole size={14} aria-hidden="true" /><span><strong>Before funding research</strong>{catalogLock}</span></p> : selected.status === 'complete' && applicationLink ? <div className="research-decision-next-actions"><button type="button" className="research-tree-apply-method" data-research-application={selected.id} onClick={() => onOpenPanel(applicationLink.href.slice(1), selected.id)}>{applicationLink.label}<ArrowRight size={15} aria-hidden="true" /></button></div> : (selected.status === 'running' || selected.status === 'paused') && selected.project ? <ActionControl game={game} payload={{ kind: 'set_research_paused', projectId: selected.project.id, paused: selected.status !== 'paused' }} label={(selected.status === 'paused' ? 'Resume ' : 'Pause ') + selected.name.toLowerCase()} taskAction="research-method" canAct={canAct} onQueue={onQueue} /> : !['complete', 'pending'].includes(selected.status) && <ActionControl game={game} payload={{ kind: 'start_research', researchId: selected.id }} label={'Fund ' + selected.name.toLowerCase()} taskAction="research-method" canAct={canAct} onQueue={onQueue} />}
        {selected.status === 'complete' && !catalogLock && <RivalResearchLicenseControl key={selected.id} game={game} canAct={canAct} onQueue={onQueue} researchId={selected.id} />}</>,
    },
  });
}

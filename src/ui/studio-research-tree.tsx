'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ArrowRight, CheckCheck, Clock3, FlaskConical, LockKeyhole, Pause, Repeat2, Search, Sparkles, Target } from 'lucide-react';
import type { CommandPayload, ComputePool, GameState, ResearchDefinition, ResearchViewItem, RoleAllocation } from '../contracts/types';
import type { EraId, TechnologyTrackId } from '../contracts/research-eras';
import { isActiveLabJob } from '../contracts/wave1';
import { CONTENT } from '../content/catalog';
import { RESEARCH_ERAS, technologyOf } from '../content/research-eras';
import { PREFIX_CACHE, EFFICIENCY_RULES, SYSTEM_RULES, VARIANT_RULES } from '../content/wave4-research';
import { CHIP_GENERATION_RULES } from '../content/wave28-silicon';
import { DESIGN_RECIPES, TRAINING_WORKSPACES } from '../content/model-designs';
import { CUSTOMIZATION_RESEARCH, isCustomizationResearch } from '../content/model-customization-research';
import { AI_SYSTEM_RESEARCH, AI_SYSTEM_RESEARCH_IDS } from '../content/ai-systems';
import { formatMoney, formatUnits, mulDiv } from '../core/index';
import { reservedCash } from '../core/selectors';
import { BANKRUPT_MESSAGE, CRISIS_COMMAND_MESSAGE, inCashCrisis, isBankrupt, operationsSuspended } from '../core/cash-crisis';
import { getCompatibleComputePools, getPoolMultiplierBps } from '../modules/compute-pools';
import { hasCapabilityEvaluation } from '../modules/model-runtime';
import { createResearchModule, getResearchView } from '../modules/research';
import { findTechnologyTrialProof } from '../modules/technology-trials';
import { openResearchEra } from '../modules/research-gates';
import { getAvailableRoleCapacity, STAFF_ROLES } from '../modules/workforce';
import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import { ActionControl, isQueued } from './components';
import { getUiCommandPreview } from './command-preview';
import { researchApplicationLink } from './guide-links';
import { humanizeDesignRequirement } from './model-design-insights';
import { developmentGoalResearch } from './development-goals';
import { useModelWorkspace } from './model-workspace-context';
import { RivalResearchLicenseControl } from './rival-deal-controls';
import { ResearchEraGate, ResearchEraSelector, ResearchEvidence } from './research-era-selector';
import { ArchitectureProgramDetail, ARCHITECTURE_ROW_ID, getArchitectureProgramRows } from './architecture-program';
import { TechnologyTrialBlock } from './technology-trial-block';
import { useFitRows } from './fit-rows';

/** What a deep link asks the Discoveries list to show. `requestId` changes on
 * every request, also when the same discovery is asked for again. */
export interface DiscoverySelection {
  requestId: number;
  researchId?: string;
  era?: EraId;
  trialId?: string;
  /** `trial` scrolls to the Prove it block; `architecture` opens the program;
   * `trials` lists the discoveries that still need a trial. */
  focus?: 'trial' | 'architecture' | 'trials';
  unavailableReason?: string;
}

export interface StudioResearchTreeProps {
  initialFilter?:DiscoveryStatusFilter;
  game: GameState;
  canAct: boolean;
  onQueue: (payload: CommandPayload) => void;
  /** Follows a discovery's application link; `researchId` keeps the discovery chosen there. */
  onOpenPanel: (panelId: string, researchId?: string) => void;
  /** Inspection stays available while funding is gated. */
  catalogLock?: string | null;
  selection?: DiscoverySelection | null;
}

const LANES = [
  { id: 'data', name: 'Data & learning' },
  { id: 'evaluation', name: 'Evaluation & alignment' },
  { id: 'models', name: 'Models & serving' },
  { id: 'agents', name: 'Retrieval & agents' },
  { id: 'operations', name: 'Operations & silicon' },
] as const;
const TRACK_NAMES: Record<TechnologyTrackId, string> = { arch: 'Architecture', learn: 'Learning', reason: 'Reasoning', memory: 'Memory', vision: 'Vision', verify: 'Verification', hardware: 'Hardware', energy: 'Energy', auto: 'Automation', frontier: 'Frontier milestones', planet: 'Site operations' };
const isSystemResearch = (id: string) => (AI_SYSTEM_RESEARCH_IDS as readonly string[]).includes(id);

type TreeStatus = ResearchViewItem['status'] | 'queued' | 'blocked';
export type DiscoveryStatusFilter = 'all' | 'available' | 'active' | 'complete' | 'locked' | 'trial';
type TreeNode = Omit<ResearchViewItem, 'status' | 'lane'> & { definition: ResearchDefinition; status: TreeStatus; gate: string | null; lane: number };
type Estimate = { label: string; weeks: number | null; explanation: string; roleFte: number; weeklyWork: number; poolName: string | null };
type ResearchCapacity = { roles: RoleAllocation; pools: readonly ComputePool[]; researchCU: number; suspended: boolean };
type ApplicationState = { summary: string; detail: string; entries?: { name: string; status: string; staff?: string; work?: string; note?: string }[] };
export const DISCOVERY_STATUS_LABELS: Record<TreeStatus, string> = { locked: 'Locked', available: 'Available', running: 'Researching', paused: 'Paused', pending: 'Ready next week', complete: 'Researched', queued: 'Start queued', blocked: 'Blocked' };
const STATUS_LABELS = DISCOVERY_STATUS_LABELS;
const laneFor = (id: ResearchViewItem['lane']) => Math.max(0, LANES.findIndex(lane => lane.id === id));
const percentage = (value: number, total: number) => Math.min(100, Math.max(0, Math.round(value / Math.max(1, total) * 100)));
const validateResearchCommand = createResearchModule(CONTENT).validateCommand!;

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
    return { ...item, definition, status, gate, lane: laneFor(item.lane) };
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
        : id === 'R15' ? 'Install the research assistant under Team, then assign an evaluated model to it there.' : 'Research unlocks these systems. Installing them takes additional staff work and compute.',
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
    const runs = Object.values(game.slices.models.evaluationRuns).filter(run => run.companyId === companyId && run.suiteId === suite && isActiveLabJob(run.status));
    return { summary: reports.length + ' test reports · ' + runs.length + ' unfinished evaluations', detail: id === 'R1B'
      ? 'Fund 40 fixed cases on each of eight workload slices. Compare the exact model versions, useful answers, behavior and serving work before calibrating routing. Reports have a limited scope and do not improve a model or qualify a release.'
      : 'Run this test on a model to see how it performs on unfamiliar cases. Testing measures the model; training improves it.' };
  }
  if (id === 'R2') {
    const jobs = Object.values(game.slices.data.preparationJobs).filter(job => job.companyId === companyId && job.kind === 'curate');
    return { summary: jobs.filter(job => job.status === 'complete').length + ' curation jobs completed', detail: jobs.filter(job => isActiveLabJob(job.status)).length + ' curation jobs still in progress. Each revised dataset keeps its quality score and source history.' };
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
    return { summary: designs.length + ' successor designs · ' + designs.filter(item => item.status === 'validated').length + ' qualified', detail: 'Choose a qualified chip to build on, up to generation ' + CHIP_GENERATION_RULES.maximumGeneration + '. Add memory, speed or efficiency; each generation costs more and gains less. Pay for the new design and prototype, then order chips to install or sell to an eligible buyer.' };
  }
  const runs = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === companyId && run.plan?.methods.includes(id));
  return { summary: runs.length + ' training runs using this method · ' + runs.filter(run => run.status === 'complete').length + ' completed', detail: 'Each training plan lists the methods it uses. A new run still needs suitable data, staff, compute, and a test of the finished model.' };
}

export type DiscoveryRow = { kind: 'technology'; node: TreeNode } | { kind: 'architecture'; row: ReturnType<typeof getArchitectureProgramRows>[number] };
export interface DiscoveryGroup { id: string; name: string; rows: DiscoveryRow[] }

const ACTIVE: readonly TreeStatus[] = ['running', 'paused', 'queued', 'pending'];
const ORDER: Record<TreeStatus, number> = { running: 0, paused: 0, queued: 0, pending: 0, available: 1, blocked: 2, locked: 3, complete: 5 };

/** True when a discovery still waits on an accepted trial before it can be funded. */
export function needsTrial(game: GameState, node: Pick<ResearchViewItem, 'id' | 'trial'> & { status: string }) {
  return !!node.trial && node.status !== 'complete' && !findTechnologyTrialProof(game, game.playerCompanyId, node.id);
}

export function matchesDiscoveryStatus(game: GameState, node: TreeNode, filter: DiscoveryStatusFilter) {
  return filter === 'all' || (filter === 'available' && node.status === 'available') || (filter === 'active' && ACTIVE.includes(node.status))
    || (filter === 'complete' && node.status === 'complete') || (filter === 'locked' && (node.status === 'locked' || node.status === 'blocked'))
    || (filter === 'trial' && needsTrial(game, node));
}

function pathwayOf(node: Pick<TreeNode, 'id' | 'era' | 'track' | 'lane'>): { id: string; name: string } {
  if (node.era === 1) {
    if (isCustomizationResearch(node.id)) return { id: 'customization', name: 'Model customization' };
    if (isSystemResearch(node.id)) return { id: 'systems', name: 'AI systems' };
    return LANES[node.lane];
  }
  return node.track ? { id: 'track-' + node.track, name: TRACK_NAMES[node.track] } : LANES[node.lane];
}

/** The Discoveries list: one era (or every era while searching), grouped by
 * pathway, filtered by stage. The repeatable architecture program leads. */
export function getDiscoveryGroups(game: GameState, nodes: readonly TreeNode[], options: { era: EraId; query: string; status: DiscoveryStatusFilter; goalIds?: ReadonlySet<string> }): DiscoveryGroup[] {
  const query = options.query.trim().toLocaleLowerCase();
  const groups = new Map<string, DiscoveryGroup>();
  const architecture = getArchitectureProgramRows(game).filter(row => (options.status === 'all' ? row.id === ARCHITECTURE_ROW_ID
    : options.status === 'complete' ? row.status === 'done' : options.status === 'active' ? row.status === 'progress' : options.status === 'available' ? row.status === 'available' : options.status === 'locked' ? row.status === 'locked' : false)
    && (!query || 'architecture program repeatable'.includes(query) || row.title.toLocaleLowerCase().includes(query)));
  if (architecture.length) groups.set('architecture', { id: 'architecture', name: 'Architecture program', rows: architecture.map(row => ({ kind: 'architecture', row })) });
  const matches = nodes.filter(node => (query ? true : node.era === options.era) && matchesDiscoveryStatus(game, node, options.status)
    && (!query || [node.name, node.description, pathwayOf(node).name, WORK_POINT_LABELS[node.role], RESEARCH_ERAS[node.era].name].join(' ').toLocaleLowerCase().includes(query)));
  const goal = options.goalIds ?? new Set<string>();
  for (const node of [...matches].sort((a, b) => Number(goal.has(b.id)) - Number(goal.has(a.id)) || ORDER[a.status] - ORDER[b.status])) {
    const pathway = pathwayOf(node);
    const key = (query ? 'era' + node.era + ':' : '') + pathway.id;
    const name = query ? `Era ${node.era} · ${pathway.name}` : pathway.name;
    if (!groups.has(key)) groups.set(key, { id: key, name, rows: [] });
    groups.get(key)!.rows.push({ kind: 'technology', node });
  }
  return [...groups.values()];
}

/** Stage counts for the filter chips (one era, or every era while searching). */
export function getDiscoveryStatusCounts(game: GameState, nodes: readonly TreeNode[], era: EraId | 'all'): Record<DiscoveryStatusFilter, number> {
  const scope = era === 'all' ? nodes : nodes.filter(node => node.era === era);
  const count = (filter: DiscoveryStatusFilter) => scope.filter(node => matchesDiscoveryStatus(game, node, filter)).length;
  return { all: scope.length, available: count('available'), active: count('active'), complete: count('complete'), locked: count('locked'), trial: count('trial') };
}

/** Heights of one pathway heading and one discovery row in the desktop list. */
const GROUP_HEAD_PX = 24, DISCOVERY_ROW_PX = 36;

/** Cut the grouped list into pages no taller than `budgetPx`. A pathway that runs over a page
 * continues on the next one under the same heading, which keeps its full count. */
export function pageDiscoveryGroups(groups: readonly DiscoveryGroup[], budgetPx: number): { id: string; name: string; total: number; rows: DiscoveryRow[] }[][] {
  const pages: { id: string; name: string; total: number; rows: DiscoveryRow[] }[][] = [[]];
  let used = 0;
  for (const group of groups) for (const row of group.rows) {
    let page = pages[pages.length - 1], open = page[page.length - 1]?.id === group.id ? page[page.length - 1] : undefined;
    if (page.length && used + DISCOVERY_ROW_PX + (open ? 0 : GROUP_HEAD_PX) > budgetPx) { page = []; pages.push(page); used = 0; open = undefined; }
    if (!open) { open = { id: group.id, name: group.name, total: group.rows.length, rows: [] }; page.push(open); used += GROUP_HEAD_PX; }
    open.rows.push(row); used += DISCOVERY_ROW_PX;
  }
  return pages;
}
const discoveryRowId = (row: DiscoveryRow) => row.kind === 'technology' ? row.node.id : row.row.id;

const FILTERS: readonly { id: DiscoveryStatusFilter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'available', label: 'Available' }, { id: 'active', label: 'In progress' },
  { id: 'complete', label: 'Researched' }, { id: 'locked', label: 'Locked' }, { id: 'trial', label: 'Needs a trial' },
];

function StatusIcon({ status }: { status: TreeStatus }) {
  const Icon = status === 'complete' ? CheckCheck : status === 'running' ? FlaskConical : status === 'paused' ? Pause : status === 'pending' || status === 'queued' ? Clock3 : status === 'available' ? Sparkles : LockKeyhole;
  return <Icon size={12} aria-hidden="true" />;
}

function defaultEra(nodes: readonly TreeNode[], highest: EraId): EraId {
  const accessible = nodes.filter(node => node.era <= highest && ['available', 'running', 'paused', 'queued', 'pending'].includes(node.status));
  return Math.max(1, ...accessible.map(node => node.era)) as EraId;
}

const firstOfEra = (nodes: readonly TreeNode[], era: EraId) => {
  const group = nodes.filter(node => node.era === era);
  return group.find(node => node.status === 'running' || node.status === 'paused')?.id
    ?? group.find(node => node.status === 'available')?.id ?? group[0]?.id ?? '';
};

export function StudioResearchTree({ initialFilter, game, canAct, onQueue, onOpenPanel, catalogLock, selection }: StudioResearchTreeProps) {
  const uniqueId = useId().replaceAll(':', '');
  const developmentGoal = useModelWorkspace()?.developmentGoal;
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const detailRef = useRef<HTMLElement>(null);
  const trialRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<DiscoveryStatusFilter>(initialFilter??'all');
  const summaryNodes = useMemo(() => getStudioResearchTreeNodes(game), [game]);
  const openEra = openResearchEra(game, game.playerCompanyId);
  const [era, setEra] = useState(() => defaultEra(summaryNodes, openEra));
  const [selectedId, setSelectedId] = useState(() => firstOfEra(summaryNodes, era));
  const [highlightTrialId, setHighlightTrialId] = useState<string | undefined>();
  const [scrollRequest, setScrollRequest] = useState<{ target: 'row' | 'trial' | 'detail'; id: number } | null>(null);
  const [notice, setNotice] = useState('');
  const selectEra = (next: EraId) => { setEra(next); setSelectedId(firstOfEra(summaryNodes, next)); setQuery(''); setStatusFilter('all'); setNotice(''); };
  const [consumed, setConsumed] = useState<number | null>(null);
  if (selection && selection.requestId !== consumed) {
    setConsumed(selection.requestId);
    setNotice(selection.unavailableReason ?? '');
    setQuery('');
    const trial = selection.trialId ? game.slices.research.technologyTrials[selection.trialId] : undefined;
    const researchId = selection.researchId ?? trial?.researchId;
    const requested = researchId ? summaryNodes.find(node => node.id === researchId) : undefined;
    if (selection.focus === 'architecture') { setStatusFilter('all'); setSelectedId(ARCHITECTURE_ROW_ID); setScrollRequest({ target: 'detail', id: selection.requestId }); }
    else if (requested) {
      setEra(requested.era); setSelectedId(requested.id); setStatusFilter('all'); setHighlightTrialId(trial?.id);
      setScrollRequest({ target: selection.focus === 'trial' || trial ? 'trial' : 'row', id: selection.requestId });
    } else if (selection.era) selectEra(selection.era);
    else if (selection.focus === 'trials') {
      setStatusFilter('trial');
      const first = summaryNodes.filter(node => node.era <= openEra && needsTrial(game, node)).sort((a, b) => b.era - a.era)[0];
      if (first) { setEra(first.era); setSelectedId(first.id); }
    } else if (researchId) setNotice('That discovery is not in this catalogue. Choose another one.');
  }
  useEffect(() => {
    if (!scrollRequest) return;
    const frame = requestAnimationFrame(() => {
      const target = scrollRequest.target === 'trial' ? trialRef.current ?? detailRef.current : scrollRequest.target === 'row' ? rowRefs.current.get(selectedId) ?? detailRef.current : detailRef.current;
      target?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      if (scrollRequest.target !== 'row') detailRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollRequest, selectedId]);

  const architectureSelected = selectedId.startsWith('architecture:');
  const selectedSummary = architectureSelected ? undefined : summaryNodes.find(node => node.id === selectedId);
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
  const goalIds = useMemo(() => {
    const ids = new Set<string>();
    const add = (id: string) => { if (ids.has(id)) return; ids.add(id); byId.get(id)?.definition.requires.forEach(add); };
    developmentGoalResearch(developmentGoal).forEach(add);
    return ids;
  }, [developmentGoal, byId]);
  const groups = getDiscoveryGroups(game, nodes, { era, query, status: statusFilter, goalIds });
  // Use the same query and repeatable architecture rows as the page.
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(({ id }) => {
    const matches = getDiscoveryGroups(game, nodes, { era, query, status: id });
    return [id, matches.reduce((sum, group) => sum + group.rows.length, 0)];
  })) as Record<DiscoveryStatusFilter, number>, [game, nodes, era, query]);
  const rowCount = groups.reduce((total, group) => total + group.rows.length, 0);
  // A desktop window shows the part of the list that fits beside the detail, with a pager; elsewhere the whole list.
  const [listRef, listPx] = useFitRows<HTMLDivElement>({ rowPx: 1, reservePx: 46, fallback: 1_000_000, min: 3 * DISCOVERY_ROW_PX + GROUP_HEAD_PX, max: 1_000_000 });
  const pages = pageDiscoveryGroups(groups, listPx);
  const [listPage, setListPage] = useState(0);
  // The page follows the chosen discovery when it, the era, the filters or the window change; Previous and Next then move freely.
  const follow = [selectedId, era, query, statusFilter, listPx].join('|');
  const [followed, setFollowed] = useState('');
  if (follow !== followed) {
    setFollowed(follow);
    const home = Math.max(0, pages.findIndex(page => page.some(group => group.rows.some(row => discoveryRowId(row) === selectedId))));
    if (home !== listPage) setListPage(home);
  }
  const currentPage = Math.min(listPage, pages.length - 1);
  const rowsBefore = pages.slice(0, currentPage).reduce((total, page) => total + page.reduce((sum, group) => sum + group.rows.length, 0), 0);
  const rowsOnPage = pages[currentPage].reduce((sum, group) => sum + group.rows.length, 0);
  // The card shows the milestone that opens a locked era, or the one an open era ends in.
  const milestoneId = era >= 2 ? 'frontier' + (era > openEra ? era - 1 : era) : null;

  const focusNode = (id: string) => {
    const entry = byId.get(id);
    if (entry && entry.era !== era) setEra(entry.era);
    if (entry && !matchesDiscoveryStatus(game, entry, statusFilter)) setStatusFilter('all');
    setQuery(''); setSelectedId(id); setNotice(''); setHighlightTrialId(undefined);
    setScrollRequest(old => ({ target: 'row', id: (old?.id ?? 0) + 1 }));
    requestAnimationFrame(() => rowRefs.current.get(id)?.focus({ preventScroll: true }));
  };
  const rowDetail = (node: TreeNode) => {
    if (node.status === 'complete') return 'Ready to use';
    if (node.status === 'queued') return 'Starts Week ' + (game.week + 1);
    if (node.status === 'pending') return 'Unlocks Week ' + (node.project?.availableWeek ?? game.week + 1);
    if (node.status === 'running' || node.status === 'paused') return Math.round(node.progressBps / 100) + '% done';
    if (needsTrial(game, node)) return 'Needs a trial · ' + formatMoney(node.feeCents);
    if (node.status === 'locked') return node.missingPrerequisites.length ? node.missingPrerequisites.length + (node.missingPrerequisites.length === 1 ? ' prerequisite left' : ' prerequisites left') : 'Locked · ' + formatMoney(node.feeCents);
    if (node.gate) return 'Blocked · ' + formatMoney(node.feeCents);
    const estimate = getStudioResearchReadiness(node, capacity).estimate;
    return formatMoney(node.feeCents) + ' · ' + (estimate.weeks === null ? estimate.label : '≈' + estimate.weeks + ' wk');
  };

  const list = <div className="discovery-list" role="region" aria-label="Discoveries list" ref={listRef}>
    {rowCount ? pages[currentPage].map(group => <section key={group.id} className="discovery-group" aria-labelledby={uniqueId + '-' + group.id}>
      <h3 id={uniqueId + '-' + group.id}>{group.name}<span>{group.total}</span></h3>
      <ul>{group.rows.map(entry => {
        const id = entry.kind === 'technology' ? entry.node.id : entry.row.id;
        const status = entry.kind === 'technology' ? entry.node.status : entry.row.status === 'progress' ? 'running' : entry.row.status === 'done' ? 'complete' : entry.row.status;
        const title = entry.kind === 'technology' ? entry.node.name : entry.row.title;
        const meta = entry.kind === 'technology' ? rowDetail(entry.node) : entry.row.detail;
        return <li key={id}><button type="button" className={'discovery-row status-' + status} aria-current={id === selectedId ? 'true' : undefined}
          data-discovery={id} ref={element => { if (element) rowRefs.current.set(id, element); else rowRefs.current.delete(id); }}
          onClick={() => { setSelectedId(id); setHighlightTrialId(undefined); setNotice(''); }}>
          <span className="discovery-row-name">{entry.kind === 'architecture' && <Repeat2 size={13} aria-hidden="true" />}{title}{entry.kind === 'technology' && goalIds.has(id) && <Target size={12} aria-label="On your goal path" />}</span>
          <span className="discovery-row-meta">{meta}</span>
          <span className={'discovery-status status-' + status}><StatusIcon status={status} />{entry.kind === 'technology' ? STATUS_LABELS[entry.node.status] : entry.row.status === 'progress' ? 'In progress' : entry.row.status === 'done' ? 'Earned' : entry.row.status === 'locked' ? 'Locked' : 'Repeatable'}</span>
        </button></li>;
      })}</ul>
    </section>) : <div className="discovery-empty"><Search size={20} aria-hidden="true" /><strong>No matching discoveries</strong><p>Try another name or stage.</p>
      {(query || statusFilter !== 'all') && <button type="button" onClick={() => { setQuery(''); setStatusFilter('all'); }}>Clear filters</button>}</div>}
    {pages.length > 1 && <nav className="focused-view-pager discovery-pager" aria-label="Discoveries pages">
      <button type="button" disabled={currentPage === 0} onClick={() => setListPage(currentPage - 1)}>Previous</button>
      <span aria-live="polite">{rowsBefore + 1}–{rowsBefore + rowsOnPage} of {rowCount}</span>
      <button type="button" disabled={currentPage >= pages.length - 1} onClick={() => setListPage(currentPage + 1)}>Next</button>
    </nav>}
  </div>;

  const detail = architectureSelected
    ? <article className="discovery-detail" id="research-tree-details" tabIndex={-1} ref={detailRef} aria-label="Architecture program" data-research-method="architecture">
      <ArchitectureProgramDetail game={game} canAct={canAct && !catalogLock} onQueue={onQueue} rowId={selectedId} />
      {catalogLock && <p className="discovery-blocker" role="status"><LockKeyhole size={14} aria-hidden="true" />{catalogLock}</p>}
    </article>
    : selected ? <DiscoveryDetail game={game} canAct={canAct} onQueue={onQueue} onOpenPanel={onOpenPanel} catalogLock={catalogLock} node={selected}
      nodes={nodes} capacity={capacity} openEra={openEra} onFocus={focusNode} detailRef={detailRef} trialRef={trialRef} highlightTrialId={highlightTrialId} />
      : <article className="discovery-detail" id="research-tree-details" tabIndex={-1} ref={detailRef}><p role="status">Choose a discovery from the list.</p></article>;

  return <section className="discovery-screen" id="studio-research-tree" tabIndex={-1} aria-label="Discoveries" data-era={era}>
    <ResearchEraSelector era={era} openEra={openEra} rows={nodes} firstRequirement={openEra < 3 ? byId.get('frontier2')?.gate ?? null : null} onChange={selectEra} />
    {milestoneId && selectedId !== milestoneId && <ResearchEraGate game={game} era={era} openEra={openEra} onTechnology={focusNode} />}
    <div className="discovery-toolbar">
      <label className="discovery-search" htmlFor={uniqueId + '-search'}><Search size={15} aria-hidden="true" /><span className="discovery-sr-only">Search every era</span>
        <input id={uniqueId + '-search'} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search every era…" /></label>
      <div className="discovery-filters" role="group" aria-label="Stage">{FILTERS.map(filter => <button key={filter.id} type="button" aria-pressed={statusFilter === filter.id}
        onClick={() => setStatusFilter(filter.id)}>{filter.label}<span>{counts[filter.id]}</span></button>)}</div>
      <p className="discovery-count" role="status">{query.trim() ? `${rowCount} matching across every era` : `${rowCount} shown in ${RESEARCH_ERAS[era].name}`}</p>
    </div>
    {notice && <p className="discovery-blocker" role="status">{notice}</p>}
    <div className="discovery-body">{list}{detail}</div>
  </section>;
}

/** Explain when the first discoveries are useful. The authored description
 * above each hint remains the source for exact unlock rules and costs. */
const discoveryUse: Readonly<Record<string, string>> = {
  R1: 'Compare candidates before replacing the model behind a paying offer.',
  R1A: 'Investigate confident mistakes or unnecessary refusals before a launch.',
  R1B: 'Check whether a cheaper model handles everyday cases well enough for routing.',
  R2: 'Improve a dataset you expect to reuse across several training runs.',
  R3: 'Protect progress on long runs when interruptions would be expensive.',
  R4: 'Save training compute when you plan to adapt several existing models.',
  R5: 'Improve how a model responds when you have suitable feedback data.',
  R6: 'Ground a document service in a customer’s own index.',
  R7: 'Reduce serving demand for a popular offer. Retest the compressed version before switching.',
  R8: 'Keep a stronger model for difficult requests and move routine work to a cheaper one.',
  R9: 'Turn repeatable support tasks into a workflow with explicit approval steps.',
  R10: 'Bill for verified outcomes when a completed task matters more than the number of calls.',
  R11: 'Let agents choose steps when a fixed workflow is too rigid.',
  R12: 'Serve a private customer or plan a model release with less downtime.',
  R13: 'Use a strong teacher to train a smaller candidate for a high-volume plan.',
  R14: 'Explore larger foundation designs if your hardware can support them.',
  R15: 'Speed up research when staff time is scarce and compute is available.',
  R16: 'Use your serving history to compare custom hardware with your current fleet.',
};

function DiscoveryDetail({ game, canAct, onQueue, onOpenPanel, catalogLock, node, nodes, capacity, openEra, onFocus, detailRef, trialRef, highlightTrialId }: {
  game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void; onOpenPanel: StudioResearchTreeProps['onOpenPanel']; catalogLock?: string | null;
  node: TreeNode; nodes: readonly TreeNode[]; capacity: ResearchCapacity; openEra: EraId; onFocus: (id: string) => void;
  detailRef: RefObject<HTMLElement | null>; trialRef: RefObject<HTMLDivElement | null>; highlightTrialId?: string;
}) {
  const [loanFor,borrowFor]=useState('');
  const technology = technologyOf(node.id, CONTENT);
  const readiness = getStudioResearchReadiness(node, capacity), estimate = readiness.estimate;
  const chain = getStudioResearchPrerequisiteChain(nodes, node.id);
  const direct = new Set(node.definition.requires);
  const orderedChain = [...chain].sort((a, b) => Number(direct.has(b.id)) - Number(direct.has(a.id)));
  const successors = nodes.filter(entry => entry.definition.requires.includes(node.id));
  const required = orderedChain.filter(entry => direct.has(entry.id)), earlier = orderedChain.filter(entry => !direct.has(entry.id));
  const earlierOpen = earlier.filter(entry => entry.status !== 'complete').length;
  const chainRow = (entry: TreeNode) => <li key={entry.id}><button type="button" onClick={() => onFocus(entry.id)} data-research-target={entry.id}>
    <span>{entry.name}</span><span className={'discovery-status status-' + entry.status}><StatusIcon status={entry.status} />{direct.has(entry.id) ? 'Required · ' : 'Earlier · '}{STATUS_LABELS[entry.status]}{entry.era !== node.era && ' · Era ' + entry.era}</span><ArrowRight size={13} aria-hidden="true" /></button></li>;
  const application = getStudioResearchApplication(game, node.id);
  const link = researchApplicationLink(node.id);
  const trialGate = needsTrial(game, node);
  const milestoneEra = technology?.track === 'frontier' && technology.evidence?.report ? node.era : undefined;
  const pathway = pathwayOf(node).name;
  return <article className="discovery-detail" id="research-tree-details" tabIndex={-1} ref={detailRef as RefObject<HTMLElement>} aria-labelledby={'discovery-title-' + node.id} data-research-method={node.id}>
    <div className="discovery-detail-main">
    <header className="discovery-detail-header">
      <p className="discovery-eyebrow">{pathway} · Era {node.era} {RESEARCH_ERAS[node.era].name}</p>
      <h2 id={'discovery-title-' + node.id}>{node.name}</h2>
      <span className={'discovery-status status-' + node.status}><StatusIcon status={node.status} />{STATUS_LABELS[node.status]}</span>
    </header>
    <p>{node.description}</p>
    {node.status !== 'complete' && (discoveryUse[node.id] || link || successors.length > 0) && <p className="discovery-impact">
      {discoveryUse[node.id] ? <><strong>When to use it</strong> · {discoveryUse[node.id]} </> : link ? <><strong>After unlocking</strong> · {link.label}. </> : null}
      {successors.length > 0 && <>Opens a path to {successors.slice(0, 2).map(next => next.name).join(' and ')}{successors.length > 2 ? ' and ' + (successors.length - 2) + ' more' : ''}.</>}
    </p>}
    {technology && <ResearchEvidence technology={technology} />}

    <section className="discovery-fund" aria-label="Fund it">
      <h3>Fund it</h3>
      {node.status!=='complete'&&<ResearchPayback game={game} node={node}/>}
      <dl className="discovery-facts"><div><dt>Entry fee{node.project ? ' · paid' : ''}</dt><dd>{formatMoney(node.feeCents)}</dd></div><div><dt>{WORK_POINT_LABELS[node.role]} work</dt><dd>{formatWorkPoints(node.requiredStaff)} points</dd></div><div><dt>Research compute</dt><dd>{formatUnits(node.requiredWork)} CUw</dd></div><div><dt>Timing</dt><dd>{node.status === 'complete' ? 'Done' : node.status === 'pending' ? 'Ready next week' : estimate.label}</dd></div></dl>
      {node.project && node.status !== 'complete' && <div className="discovery-progress">
        <label htmlFor={'discovery-staff-' + node.id}>{WORK_POINT_LABELS[node.role]} work · {formatWorkPoints(node.project.completedStaff)} / {formatWorkPoints(node.requiredStaff)}</label>
        <progress id={'discovery-staff-' + node.id} value={node.project.completedStaff} max={node.requiredStaff} aria-valuetext={percentage(node.project.completedStaff, node.requiredStaff) + ' percent'} />
        <label htmlFor={'discovery-compute-' + node.id}>Research compute · {formatUnits(node.project.completedWork)} / {formatUnits(node.requiredWork)} CUw</label>
        <progress id={'discovery-compute-' + node.id} value={node.project.completedWork} max={node.requiredWork} aria-valuetext={percentage(node.project.completedWork, node.requiredWork) + ' percent'} />
      </div>}
      {node.status === 'complete' ? <p className="discovery-ok"><CheckCheck size={14} aria-hidden="true" />Researched. {application.summary}</p>
        : node.status === 'pending' ? <p className="discovery-ok"><Clock3 size={14} aria-hidden="true" />Both meters complete. Unlocks in Week {node.project?.availableWeek ?? game.week + 1}.</p>
          : node.gate ? <p className="discovery-blocker"><LockKeyhole size={14} aria-hidden="true" />{humanizeDesignRequirement(node.gate)}</p>
            : <p className="small-note">{readiness.label}. {estimate.explanation}</p>}
      {node.project?.lastBottleneck && !['complete', 'pending'].includes(node.status) && <p className="discovery-blocker">{node.project.lastBottleneck}</p>}
      {(readiness.needsStaff || readiness.needsCompute) && node.status !== 'complete' && <div className="discovery-actions">
        {readiness.needsStaff && <button type="button" onClick={() => onOpenPanel('people')}>Hire or assign staff</button>}
        {readiness.needsCompute && <button type="button" onClick={() => onOpenPanel('compute')}>Assign research compute</button>}</div>}
      {!catalogLock && node.status==='available' && readiness.needsCompute && <div className="ceo-option">
        <label><input type="checkbox" checked={loanFor===node.id} onChange={e=>borrowFor(e.target.checked?node.id:'')}/> Assign 1 idle CU until completion or cancellation</label>
        <p>No extra rental. A manual allocation takes over.</p>
      </div>}
      {catalogLock ? <p className="discovery-blocker"  role="status"><LockKeyhole size={14} aria-hidden="true" /><span><strong>Before funding research: </strong>{catalogLock}</span></p>
        : (node.status === 'running' || node.status === 'paused') && node.project ? <ActionControl game={game} payload={{ kind: 'set_research_paused', projectId: node.project.id, paused: node.status !== 'paused' }} label={(node.status === 'paused' ? 'Resume ' : 'Pause ') + node.name} taskAction="research-method" canAct={canAct} onQueue={onQueue} />
          : !['complete', 'pending'].includes(node.status) && <ActionControl game={game} payload={{ kind: 'start_research', researchId: node.id, ...(readiness.needsCompute&&loanFor===node.id?{idleCU:1}:{}) }} label={'Fund ' + node.name + (readiness.needsCompute&&loanFor===node.id?' and assign 1 CU':'')} taskAction="research-method" canAct={canAct} onQueue={onQueue} />}
    </section>
    </div>

    <div className="discovery-detail-side">
    {technology?.trial && <div ref={trialRef} className={trialGate ? 'discovery-trial-wrap is-needed' : 'discovery-trial-wrap'}>
      <TechnologyTrialBlock game={game} canAct={canAct && !catalogLock} onQueue={onQueue} researchId={node.id} highlightTrialId={highlightTrialId} />
    </div>}

    {milestoneEra && <ResearchEraGate game={game} era={milestoneEra} openEra={openEra} milestoneEra={milestoneEra} onTechnology={onFocus} />}

    <div className="discovery-detail-foot">
    <section className="discovery-path" aria-label="Prerequisites">
      <div className="discovery-path-part">
      <h3>{direct.size ? `Prerequisites (${direct.size} direct, ${chain.length} in all)` : 'Prerequisites'}</h3>
      {orderedChain.length ? <>
        {required.length > 0 && <ul className="discovery-jumps">{required.map(chainRow)}</ul>}
        {/* The full path can run to dozens of steps, so only what this discovery asks for directly is listed up front. */}
        {earlier.length > 0 && <details className="discovery-earlier">
          <summary>Earlier steps on the path · {earlier.length}{earlierOpen ? ` · ${earlierOpen} still to research` : ' · all researched'}</summary>
          <ul className="discovery-jumps">{earlier.map(chainRow)}</ul>
        </details>}
      </> : <p className="small-note">No earlier discoveries required.</p>}
      </div>
      {successors.length > 0 && <div className="discovery-path-part">
        <h3>Leads to</h3>
        <ul className="discovery-jumps">{successors.map(entry => <li key={entry.id}><button type="button" onClick={() => onFocus(entry.id)}><span>{entry.name}</span><span className={'discovery-status status-' + entry.status}><StatusIcon status={entry.status} />{STATUS_LABELS[entry.status]}</span><ArrowRight size={13} aria-hidden="true" /></button></li>)}</ul>
      </div>}
    </section>

    <section className="discovery-use" aria-label="How to use it">
      <h3>How to use it</h3>
      <p><strong>{application.summary}</strong></p>
      <p>{application.detail}</p>
      {application.entries?.map(entry => <p key={entry.name} className="small-note"><strong>{entry.name} · {entry.status}</strong> {entry.staff}{entry.work ? ' · ' + entry.work : ''}{entry.note && <> · {entry.note}</>}</p>)}
      {link && <button type="button" className="discovery-link-button" data-research-application={node.id} onClick={() => onOpenPanel(link.href.slice(1), node.id)}>{link.label}<ArrowRight size={14} aria-hidden="true" /></button>}
      {node.status === 'complete' && !catalogLock && <RivalResearchLicenseControl key={node.id} game={game} canAct={canAct} onQueue={onQueue} researchId={node.id} />}
    </section>
    </div>
    </div>
  </article>;
}

function ResearchPayback({game,node}:{game:GameState;node:TreeNode}){
  const id=game.playerCompanyId;
  const rate=CONTENT.opening.rentCentsPerCUWeek;
  const cost=node.feeCents+Math.ceil(node.requiredWork*rate/1e9);
  const weekly=Object.values(game.slices.products.lastUsage).reduce((n,u)=>{
    const p=game.slices.products.offers[u.productId];
    if(!p||p.companyId!==id||p.status!=='active'||u.week!==game.week)return n;
    return n+u.paidExecutedWork;
  },0);
  const value=Math.round(weekly*rate/1e9);
  const cache=node.id==='R8A';
  // Standard 500 input / 100 output requests spend half their work on input.
  const share=cache?.5*PREFIX_CACHE.reusedInputShareBps/10000*(1-PREFIX_CACHE.hitWorkBps/10000):.1;
  const saving=Math.round(value*share);
  const relevant=Object.values(game.slices.products.offers).filter(o=>o.companyId===id&&o.status==='active'&&o.kind!=='business-docs')
    .map(o=>({o,work:game.slices.products.lastUsage[o.id]?.paidExecutedWork??0})).sort((a,b)=>b.work-a.work)[0];
  const target=relevant?.o;
  const position=target?.position??game.slices.products.strategy?.position;
  const improvement=node.id==='R7'||node.id==='R8'||cache;
  return <p className="small-note">Entry and research compute at cloud rates · {formatMoney(cost)}.
    {target&&improvement&&relevant.work>0&&<> Largest paid workload · {target.name} ({formatMoney(Math.round(relevant.work*rate/1e9))}/week at cloud rates). {position==='efficiency'&&'Retest against the efficiency promise of 0.0004 CU-weeks per request.'} {node.id==='R7'&&'Compare compressed model quality and capacity in Offers before switching.'}</>}
    {saving>0&&(cache||node.id==='R8')&&<> {cache?'A warm prefix cache on standard requests could save about':'If routing saves 10% of paid work, that releases'} {formatMoney(saving)}/week at current traffic.
    Estimated payback · {Math.ceil(cost/saving)} weeks before installation and extra memory. Cash savings require returning rentals.</>}</p>;
}

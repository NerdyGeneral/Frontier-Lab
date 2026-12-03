import { isAISystemsResearch, isModelCustomizationResearch } from '../core/research-scopes';
import { MODEL_RESEARCH_COMMANDS, validateModelResearch, quoteModelResearch, applyModelResearch, modelResearchRequests, advanceModelResearch, resolveModelResearch, commitModelResearch } from './model-research';
import { formatWorkPoints, WORK_POINT_LABELS } from './workforce-points';
import type { DomainModule, DomainResult, GameCommand, GameContent, GameState, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import type { ResearchProject, ResearchSlice, ResearchViewItem } from '../contracts/wave2-lab';
import { CONTENT } from '../content/catalog';
import { STUDIO_RESEARCH_EVIDENCE } from '../content/training-studio-research';
import { checkedAdd, formatUnits, mulDiv, toUnits } from '../core/math';
import { SYSTEM_APPLICATION_COMMANDS, advanceSystemRollouts, applySystemApplication, commitSystemRollouts, quoteSystemApplication, resolveSystemRollouts, systemApplicationRequests, validateSystemApplication } from './applied-research';
import { hasCapabilityEvaluation, inheritedModelRights } from './model-runtime';
import { getComputePools } from './compute-pools';
import { getServingHistoryWeeks } from './chips';

import { applyRivalLicense, applyRivalLicenseProgress, quoteRivalLicense, validateRivalLicense } from './rival-deals';
import { operationsSuspended } from '../core/cash-crisis';
import { isPaidChallengeReport } from './model-challenges';
import { STUDIO_EXPERIMENT_COMMANDS, advanceStudioTrials, applyStudioExperimentCommand, availableExperimentDiscount, commitStudioTrials, discoverStudioExperiment,
  quoteStudioExperimentCommand, resolveStudioTrials, studioTrialRequests, validateStudioExperimentCommand } from './experiments';
import { isStudioExperimentId } from './experimental-models';

const workId = (id: string) => id + ':work';
function completedFor(state: Readonly<GameState>, companyId: string): readonly string[] {
  return state.slices.research.completedByCompany?.[companyId]
    ?? (companyId === state.playerCompanyId ? state.slices.research.completed : []);
}
export function hasResearch(state: Readonly<GameState>, companyId: string, researchId: string): boolean {
  return completedFor(state, companyId).includes(researchId);
}
export function researchEvidenceGate(state: Readonly<GameState>, companyId: string, researchId: string, content: GameContent = CONTENT): string | null {
  const models = Object.values(state.slices.models.versions).filter(model => model.companyId === companyId);
  if (researchId === 'R13') {
    const students = models.filter(model => model.family === 'compact' && model.architecture === 'dense' && !model.runtimeVariant);
    const qualified = models.some(teacher => hasCapabilityEvaluation(state, teacher.id) && inheritedModelRights(state, teacher.id, content).weights
      && students.some(student => Object.keys(teacher.capabilityBps).some(key => { const domain = key as keyof typeof teacher.capabilityBps; const anchor = student.foundationAnchor ?? content.seedModel.capabilityBps; return teacher.capabilityBps[domain] >= 6000 && teacher.capabilityBps[domain] >= anchor[domain] + 1000; })));
    if (!qualified) return 'Choose one of your tested teacher models with a license that allows model distribution. It needs at least 60 in one skill and a ten-point lead over a compact student’s starting score.';
  }
  if (researchId === 'R14') {
    const capacity = getComputePools(state, companyId, content).filter(pool => !pool.architectures || pool.architectures.includes('sparse')).reduce((sum, pool) => checkedAdd(sum, pool.capacityCU), 0);
    if (capacity < 16_000_000_000) return 'You need at least 16 compatible CU to research Sparse architecture. You will install the fast fabric network in a separate project afterward.';
  }
  if (researchId === 'R15' && !models.some(model => hasCapabilityEvaluation(state, model.id) && model.capabilityBps.coding >= 6500 && model.capabilityBps.tools >= 6000)) return 'Test a model with coding 65 and tool use 60 before researching assistance.';
  if (researchId === 'S5' && !Object.values(state.slices.compute.facilities).some(site => site.companyId === companyId && site.status === 'active')) return 'Finish opening a site you own before researching facility specialization.';
  if (researchId === 'S6' && !Object.values(state.slices.compute.hardwareSales ?? {}).some(sale => sale.companyId === companyId && sale.shippedWeek !== null && sale.shippedWeek <= state.week)) return 'Ship a verified accelerator order to a buyer before researching second-generation silicon.';
  if (researchId === 'R16' && getServingHistoryWeeks(state, companyId) < 8) return 'Use your GPUs to serve customers for eight weeks before researching chip feasibility.';
  const studio = STUDIO_RESEARCH_EVIDENCE[researchId];
  if (studio && !Object.values(state.slices.models.reports).some(report => report.companyId === companyId && !report.scenarioStart && report.week <= state.week
    && report.suiteId === studio.suiteId && (report.advancedCapabilities?.[studio.domain] ?? 0) >= studio.minimumBps
    && (researchId !== 'T5' || isPaidChallengeReport(state, report, state.week)))) return studio.message;
  return null;
}
function aliases(research: ResearchSlice, playerCompanyId: string): void {
  research.completed = [...(research.completedByCompany[playerCompanyId] ?? [])].sort();
  research.active = Object.values(research.projects).filter(project => project.companyId === playerCompanyId
    && !research.completed.includes(project.researchId)).map(project => project.researchId).sort();
}
function discoveryStaff(state: Readonly<GameState>, companyId: string, researchId: string, baseStaff: number, week: number) {
  const source = availableExperimentDiscount(state.slices.research, companyId, researchId, week);
  return { requiredStaff: source ? mulDiv(baseStaff, 10000 - source.failureTerms.staffDiscountBps, 10000, 'ceil') : baseStaff, source };
}
export function getResearchView(state: Readonly<GameState>, companyId: string, content: GameContent = CONTENT): ResearchViewItem[] {
  const discountedProjects = new Set(Object.values(state.slices.research.experiments).map(experiment => experiment.discount?.projectId));
  return content.research.map(definition => {
    const project = Object.values(state.slices.research.projects ?? {}).find(item => item.companyId === companyId && item.researchId === definition.id) ?? null;
    const missingPrerequisites = definition.requires.filter(id => !hasResearch(state, companyId, id));
    const evidenceGate = researchEvidenceGate(state, companyId, definition.id, content);
    if (evidenceGate) missingPrerequisites.push(evidenceGate);
    const available = definition.implemented;
    const status: ResearchViewItem['status'] = hasResearch(state, companyId, definition.id) ? 'complete'
      : project?.status === 'complete' ? 'pending' : project?.status ?? (!available ? 'planned' : missingPrerequisites.length ? 'locked' : 'available');
    const progressBps = project ? Math.min(10000, mulDiv(project.completedWork, 5000, project.requiredWork) + mulDiv(project.completedStaff, 5000, project.requiredStaff)) : 0;
    const baseStaff = toUnits(definition.staffWeeks);
    const requiredStaff = project ? discountedProjects.has(project.id) ? project.requiredStaff : baseStaff
      : discoveryStaff(state, companyId, definition.id, baseStaff, state.week + 1).requiredStaff;
    return {
      id: definition.id, name: definition.name, description: definition.description,
      ...(definition.parentId ? { parentId: definition.parentId } : {}),
      implemented: available, status, prerequisiteNames: definition.requires.map(id => content.research.find(item => item.id === id)?.name ?? id),
      missingPrerequisites, feeCents: definition.feeCents, requiredWork: definition.workCUw,
      requiredStaff, role: definition.role, progressBps, project,
    };
  });
}
function validate(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const company = state.slices.company.companies[command.companyId], p = command.payload;
  if (p.kind === 'license_research_to_rival' && company) return validateRivalLicense(state, command, content);
  if (!company) return { code: 'UNKNOWN_COMPANY', message: 'The company does not exist.' };
  if ((STUDIO_EXPERIMENT_COMMANDS as readonly string[]).includes(p.kind)) return validateStudioExperimentCommand(state, command);
  if ((MODEL_RESEARCH_COMMANDS as readonly string[]).includes(p.kind)) return validateModelResearch(state, command);
  if ((SYSTEM_APPLICATION_COMMANDS as readonly string[]).includes(p.kind)) return validateSystemApplication(state, command);
  if (p.kind === 'start_research') {
    if (operationsSuspended(state, company.id)) return { code: 'ARREARS', message: 'This lab has unpaid bills and cannot continue. Inspect or export this run, or start a new lab.' };
    const definition = content.research.find(item => item.id === p.researchId);
    // A program is offered when its content entry says it is implemented, so content can add one.
    if (!definition || !definition.implemented) return { code: 'NOT_READY', message: 'This discovery is not available yet.' };
    if (hasResearch(state, command.companyId, definition.id)) return { code: 'NO_IMPROVEMENT', message: 'You already know this method. Put it to work in a data, training, or testing project.' };
    if (Object.values(state.slices.research.projects ?? {}).some(item => item.companyId === command.companyId && item.researchId === definition.id)
      || state.queuedCommands.some(other => other.id !== command.id && other.companyId === command.companyId && other.payload.kind === 'start_research' && other.payload.researchId === definition.id)) {
      return { code: 'ALREADY_ACTIVE', message: 'This research is already running or queued. If it is paused, resume it to keep going.' };
    }
    const missing = definition.requires.filter(id => !hasResearch(state, command.companyId, id));
    if (missing.length) return { code: 'NOT_READY', message: `Complete ${missing.join(', ')} and wait until the following week to start this research.` };
    const evidenceGate = researchEvidenceGate(state, command.companyId, definition.id, content);
    if (evidenceGate) return { code: 'NOT_READY', message: evidenceGate };
    return;
  }
  if (p.kind === 'set_research_paused') {
    const project = state.slices.research.projects?.[p.projectId];
    if (!project || project.companyId !== command.companyId || typeof p.paused !== 'boolean') return { code: 'NOT_READY', message: 'Choose one of your unfinished research projects.' };
    if (project.status === 'complete') return { code: 'NO_IMPROVEMENT', message: 'This research has finished.' };
    if ((project.status === 'paused') === p.paused) return { code: 'ALREADY_ACTIVE', message: p.paused ? 'This project is already paused.' : 'This project is already running.' };
    return;
  }
  return { code: 'INVALID_COMMAND', message: 'This is not a research command.' };
}
function requests(state: Readonly<GameState>): WorkRequest[] {
  const ordinary: WorkRequest[] = Object.values(state.slices.research.projects ?? {}).filter(project => project.status === 'running').map(project => ({
    id: workId(project.id), companyId: project.companyId, taskId: project.id, category: 'research',
    normalizedWorkCUw: project.requiredWork - project.completedWork, memoryMU: 0, workloadKind: 'general', priority: 50, poolId: 'auto',
    staffDemand: [{ role: project.role, staffWeeks: project.requiredStaff - project.completedStaff }],
  }));
  return [...ordinary, ...modelResearchRequests(state), ...systemApplicationRequests(state), ...studioTrialRequests(state)];
}
function advance(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const research = structuredClone(state.slices.research);
  advanceSystemRollouts(research, ctx);
  advanceModelResearch(research, ctx);
  const ordinaryGrants: Record<string, number> = {};
  for (const project of Object.values(research.projects)) {
    if (project.status !== 'running') continue;
    const work = ctx.resources.computeGrants.find(grant => grant.requestId === workId(project.id))?.hardwareEffectiveCUw ?? 0;
    const staff = ctx.resources.staffGrants.find(grant => grant.requestId === workId(project.id))?.grants.find(grant => grant.role === project.role)?.staffWeeks ?? 0;
    if (work > project.requiredWork - project.completedWork || staff > project.requiredStaff - project.completedStaff) throw new Error('Research grant exceeds remaining work.');
    project.completedWork = checkedAdd(project.completedWork, work);
    project.completedStaff = checkedAdd(project.completedStaff, staff); project.lastProgress = work; ordinaryGrants[project.id] = staff;
    const reasons: string[] = [];
    if (project.completedWork < project.requiredWork && !work) reasons.push('Allocate research compute.');
    if (project.completedStaff < project.requiredStaff && !staff) reasons.push(`Generate ${WORK_POINT_LABELS[project.role]} points.`);
    project.lastBottleneck = reasons.join(' ');
  }
  advanceStudioTrials(research, ctx, ordinaryGrants);
  return { updates: { research } };
}

function applyResearchSlotEffects(research: ResearchSlice, state: Readonly<GameState>, week: number): void {
  for (const receipt of Object.values(state.slices.fleet.receipts)) {
    if (receipt.week !== week) continue;
    const assignment = state.slices.fleet.assignments[receipt.assignmentId];
    if (assignment.slotId !== 'research-assistant') continue;
    for (const effect of receipt.effects) {
      if (effect.kind !== 'research-staff') continue;
      const project = research.projects[effect.projectId];
      if (!project || project.companyId !== assignment.companyId || project.status !== 'running' || project.role !== 'research'
        || project.researchId === 'R15' || effect.staffWeeks > project.requiredStaff - project.completedStaff) {
        throw new Error('Research assistant effect exceeds its eligible research work.');
      }
      project.completedStaff = checkedAdd(project.completedStaff, effect.staffWeeks);
      project.assistanceStaff = checkedAdd(project.assistanceStaff ?? 0, effect.staffWeeks);
    }
  }
}
export function createResearchModule(content: GameContent): DomainModule {
  return {
    id: 'research', owns: ['research'], commandKinds: ['start_research', 'set_research_paused', 'license_research_to_rival', ...MODEL_RESEARCH_COMMANDS, ...SYSTEM_APPLICATION_COMMANDS, ...STUDIO_EXPERIMENT_COMMANDS],
    validateCommand: (state, command) => validate(state, command, content),
    quoteCommand(state, command) {
      const p = command.payload;
      if ((STUDIO_EXPERIMENT_COMMANDS as readonly string[]).includes(p.kind)) return quoteStudioExperimentCommand(state, command, content);
      if (p.kind === 'license_research_to_rival') return quoteRivalLicense(state, command, content);
      if ((MODEL_RESEARCH_COMMANDS as readonly string[]).includes(p.kind)) return quoteModelResearch(state, command);
      if ((SYSTEM_APPLICATION_COMMANDS as readonly string[]).includes(p.kind)) return quoteSystemApplication(command);
      if (p.kind !== 'start_research') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: 'This change takes effect next week. You keep completed research progress and do not pay the entry fee again.' };
      const definition = content.research.find(item => item.id === p.researchId)!;
      const { requiredStaff, source } = discoveryStaff(state, command.companyId, definition.id, toUnits(definition.staffWeeks), command.issuedForWeek);
      const discount = source ? ` Earlier Trial logs save ${source.failureTerms.staffDiscountBps / 100}% of the staff work on this discovery.` : '';
      return { upfrontCostCents: definition.feeCents, weeklyCostDeltaCents: 0, summary: `${definition.name}: ${formatWorkPoints(requiredStaff)} ${WORK_POINT_LABELS[definition.role]} points and ${formatUnits(definition.workCUw)} research CUw. Complete both point work and compute, then the discovery unlocks the following week.${discount}` };
    },
    applyCommand(state, command) {
      const p = command.payload;
      if ((STUDIO_EXPERIMENT_COMMANDS as readonly string[]).includes(p.kind)) return applyStudioExperimentCommand(state, command, content);
      if (p.kind === 'license_research_to_rival') return applyRivalLicense(state, command, content);
      if ((MODEL_RESEARCH_COMMANDS as readonly string[]).includes(p.kind)) return applyModelResearch(state, command);
      if ((SYSTEM_APPLICATION_COMMANDS as readonly string[]).includes(p.kind)) return applySystemApplication(state, command);
      const research = structuredClone(state.slices.research);
      research.projects ??= {}; research.completedByCompany ??= {};
      if (p.kind === 'start_research') {
        const definition = content.research.find(item => item.id === p.researchId)!;
        const baseStaff = toUnits(definition.staffWeeks);
        const { requiredStaff, source } = discoveryStaff(state, command.companyId, definition.id, baseStaff, state.week);
        const project: ResearchProject = {
          id: 'research-' + command.id, companyId: command.companyId, researchId: definition.id,
          startedWeek: state.week, requiredWork: definition.workCUw, completedWork: 0,
          requiredStaff, completedStaff: 0, role: definition.role,
          status: 'running', lastProgress: 0, lastBottleneck: 'Waiting for research compute and relevant staff.', feeCents: definition.feeCents,
        };
        if (source) research.experiments[`${source.companyId}:${source.researchId}`].discount = { projectId: project.id, requiredStaffBeforeDiscount: baseStaff };
        research.projects[project.id] = project; aliases(research, state.playerCompanyId);
        return { updates: { research }, facts: [{ id: project.id + ':fee', companyId: command.companyId, week: state.week, sourceId: project.id,
          category: 'operating', amountCents: project.feeCents, label: definition.name + ' research', kind: 'expense' },
          ...(isModelCustomizationResearch(definition.id) || isAISystemsResearch(definition.id) ? [{ id: `${project.id}:method:${definition.id}`, companyId: command.companyId,
            week: state.week, sourceId: project.id, category: 'operating' as const, amountCents: 0,
            label: definition.name + ' discovery authorization', kind: 'expense' as const }] : [])],
          messages: [{ companyId: command.companyId, category: 'project', message: `${definition.name} research started. Entry fee charged once; payroll and compute are separate.` }] };
      }
      if (p.kind === 'set_research_paused') {
        const project = research.projects[p.projectId]; project.status = p.paused ? 'paused' : 'running'; project.lastProgress = 0;
        project.lastBottleneck = p.paused ? 'Paused by you.' : 'Waiting for the next resource grant.';
        aliases(research, state.playerCompanyId);
        return { updates: { research }, messages: [{ companyId: command.companyId, category: 'project', message: `${p.paused ? 'Paused' : 'Resumed'} ${project.researchId}; its progress and fee were preserved.` }] };
      }
      return {};
    },
    handlers: {
      commit(state, ctx) {
        const research = structuredClone(state.slices.research), messages: NonNullable<DomainResult['messages']> = [];
        commitSystemRollouts(research, ctx.week);
        messages.push(...commitModelResearch(research, ctx.week));
        messages.push(...commitStudioTrials(research, state, ctx.week));
        for (const project of Object.values(research.projects)) {
          if (project.status !== 'complete' || project.availableWeek === undefined || project.availableWeek > ctx.week) continue;
          const known = research.completedByCompany[project.companyId] ??= [];
          if (known.includes(project.researchId)) continue;
          known.push(project.researchId); known.sort();
          const name = content.research.find(item => item.id === project.researchId)?.name ?? project.researchId;
          messages.push({ companyId: project.companyId, category: 'project', message: isStudioExperimentId(project.researchId)
            ? `${name} is available for internal prototypes. Prove it in a paid trial before release.`
            : `${name} is now available for new projects. Existing assets keep their saved requirements.` });
        }
        aliases(research, state.playerCompanyId);
        return { updates: { research }, messages };
      },
      reserve: state => ({ workRequests: requests(state) }),
      execute: advance,
      resolve(state, ctx) {
        const research = structuredClone(state.slices.research), messages: NonNullable<DomainResult['messages']> = [];
        applyResearchSlotEffects(research, state, ctx.week);
        const facts = applyRivalLicenseProgress(state, ctx, research);
        resolveSystemRollouts(research, ctx.week);
        messages.push(...resolveModelResearch(research, ctx.week));
        for (const project of Object.values(research.projects)) {
          if (project.status !== 'running' || project.completedWork < project.requiredWork || project.completedStaff < project.requiredStaff) continue;
          project.status = 'complete'; project.completedWeek = ctx.week; project.availableWeek = ctx.week + 1; project.lastBottleneck = '';
          discoverStudioExperiment(research, project, ctx);
          messages.push({ companyId: project.companyId, category: 'project', message: `${project.researchId} completed both research meters. Its method becomes available in week ${project.availableWeek}.` });
        }
        messages.push(...resolveStudioTrials(research, ctx));
        aliases(research, state.playerCompanyId);
        return { updates: { research }, messages, facts };
      },
    },
  };
}

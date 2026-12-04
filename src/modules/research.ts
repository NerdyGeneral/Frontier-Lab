import { findResearchProject, isOpenResearchJob, researchCancellationFactId } from './research-jobs';
import { isAISystemsResearch, isModelCustomizationResearch } from '../core/research-scopes';
import { MODEL_RESEARCH_COMMANDS, validateModelResearch, quoteModelResearch, applyModelResearch, modelResearchRequests, advanceModelResearch, resolveModelResearch, commitModelResearch } from './model-research';
import { formatWorkPoints, WORK_POINT_LABELS } from './workforce-points';
import type { DomainModule, DomainResult, GameCommand, GameContent, GameState, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import type { ResearchProject, ResearchSlice, ResearchViewItem } from '../contracts/wave2-lab';
import { CONTENT } from '../content/catalog';
import { isIndustryResearch, isSupplyResearch, isTechnologyDefinition, researchEraOf, researchLaneOf } from '../content/research-eras';
import { checkedAdd, formatUnits, mulDiv, toUnits } from '../core/math';
import { SYSTEM_APPLICATION_COMMANDS, advanceSystemRollouts, applySystemApplication, commitSystemRollouts, quoteSystemApplication, resolveSystemRollouts, systemApplicationRequests, validateSystemApplication } from './applied-research';
import { researchThroughput } from './era-technology-effects';
import { eraLockedReason, qualifyResearchGate, researchAssistantUpgrade, researchEvidenceGate, researchTierBottleneck } from './research-gates';

import { applyRivalLicense, applyRivalLicenseProgress, quoteRivalLicense, validateRivalLicense } from './rival-deals';
import { operationsSuspended } from '../core/cash-crisis';
import { STUDIO_EXPERIMENT_COMMANDS, advanceStudioTrials, applyStudioExperimentCommand, availableExperimentDiscount, commitStudioTrials, discoverStudioExperiment,
  quoteStudioExperimentCommand, resolveStudioTrials, studioTrialRequests, validateStudioExperimentCommand } from './experiments';
import { isStudioExperimentId } from './experimental-models';
import { advanceTechnologyTrials, applyTechnologyTrialCommand, quoteTechnologyTrialCommand, resolveTechnologyTrials,
  technologyTrialRequests, validateTechnologyTrialCommand } from './technology-trials';
import { applyPatentCommand, commitPatents, PATENT_COMMANDS, quotePatentCommand, resolvePatentLicences, validatePatentCommand } from './patents';
import { applyPriorConsortiumMatching } from './world-consortiums';

function researchJob(research: ResearchSlice, id: string) {
  for (const jobs of [research.projects, research.modelResearch, research.technologyTrials, research.trials]) {
    if (jobs && Object.hasOwn(jobs, id)) return jobs[id];
  }
}

const workId = (id: string) => id + ':work';
function isEraTrialCommand(state: Readonly<GameState>, payload: GameCommand['payload']): boolean {
  if (payload.kind === 'start_technology_trial') return !isStudioExperimentId(payload.researchId);
  return payload.kind === 'set_technology_trial_paused' && Object.hasOwn(state.slices.research.technologyTrials, payload.trialId);
}
function completedFor(state: Readonly<GameState>, companyId: string): readonly string[] {
  return state.slices.research.completedByCompany?.[companyId]
    ?? (companyId === state.playerCompanyId ? state.slices.research.completed : []);
}
export function hasResearch(state: Readonly<GameState>, companyId: string, researchId: string): boolean {
  return completedFor(state, companyId).includes(researchId);
}
export { researchEvidenceGate } from './research-gates';
function aliases(research: ResearchSlice, playerCompanyId: string): void {
  research.completed = [...(research.completedByCompany[playerCompanyId] ?? [])].sort();
  research.active = Object.values(research.projects).filter(project => project.companyId === playerCompanyId
    && project.status !== 'cancelled' && !research.completed.includes(project.researchId)).map(project => project.researchId).sort();
}
function discoveryStaff(state: Readonly<GameState>, companyId: string, researchId: string, baseStaff: number, week: number, staffFactorBps: number) {
  const beforeDiscount = mulDiv(baseStaff, staffFactorBps, 10_000, 'ceil');
  const source = availableExperimentDiscount(state.slices.research, companyId, researchId, week);
  return { requiredStaff: source ? mulDiv(beforeDiscount, 10_000 - source.failureTerms.staffDiscountBps, 10_000, 'ceil') : beforeDiscount,
    source, beforeDiscount };
}
export function getResearchView(state: Readonly<GameState>, companyId: string, content: GameContent = CONTENT): ResearchViewItem[] {
  const discountedProjects = new Set(Object.values(state.slices.research.experiments).map(experiment => experiment.discount?.projectId));
  const projects = new Map(Object.values(state.slices.research.projects).filter(project => project.companyId === companyId && project.status !== 'cancelled').map(project => [project.researchId, project]));
  const nextWeek = state.week + 1;
  const { researchStaffBps } = researchThroughput(state, companyId, nextWeek, content);
  return content.research.map(definition => {
    const project = projects.get(definition.id) ?? null;
    const technology = isTechnologyDefinition(definition) ? definition : undefined;
    const missingPrerequisites = definition.requires.filter(id => !hasResearch(state, companyId, id));
    const evidenceGate = researchEvidenceGate(state, companyId, definition.id, content);
    if (evidenceGate) missingPrerequisites.push(evidenceGate);
    const available = definition.implemented;
    const status: ResearchViewItem['status'] = hasResearch(state, companyId, definition.id) ? 'complete'
      : project?.status === 'complete' ? 'pending' : project && isOpenResearchJob(project.status) ? project.status : (!available ? 'planned' : missingPrerequisites.length ? 'locked' : 'available');
    const progressBps = project ? Math.min(10000, mulDiv(project.completedWork, 5000, project.requiredWork) + mulDiv(project.completedStaff, 5000, project.requiredStaff)) : 0;
    const baseStaff = toUnits(definition.staffWeeks);
    const requiredStaff = project ? discountedProjects.has(project.id) || project.staffFactorBps !== undefined ? project.requiredStaff : baseStaff
      : discoveryStaff(state, companyId, definition.id, baseStaff, nextWeek, researchStaffBps).requiredStaff;
    return {
      id: definition.id, name: definition.name, description: definition.description,
      ...(definition.parentId ? { parentId: definition.parentId } : {}),
      era: researchEraOf(definition), lane: researchLaneOf(definition), track: technology?.track ?? null,
      arrives: technology?.arrives ?? (isSupplyResearch(definition.id) ? '1.5' : isIndustryResearch(definition.id) ? '1.3' : '1.2'),
      ...(technology?.evidence ? { evidence: technology.evidence } : {}), ...(technology?.trial ? { trial: technology.trial } : {}),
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
  if (p.kind === 'cancel_research_job') {
    const job = researchJob(state.slices.research, p.jobId);
    if (!job || job.companyId !== company.id || !isOpenResearchJob(job.status)) {
      return { code: 'NOT_READY', message: 'Choose one of your running or paused research jobs.' };
    }
    if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === company.id
      && other.payload.kind === 'cancel_research_job' && other.payload.jobId === job.id)) {
      return { code: 'ALREADY_ACTIVE', message: 'Cancellation is already queued for this job.' };
    }
    return;
  }
  if (PATENT_COMMANDS.some(kind => kind === p.kind)) return validatePatentCommand(state, command, content);
  if (isEraTrialCommand(state, p)) return validateTechnologyTrialCommand(state, command, content);
  if ((STUDIO_EXPERIMENT_COMMANDS as readonly string[]).includes(p.kind)) return validateStudioExperimentCommand(state, command);
  if ((MODEL_RESEARCH_COMMANDS as readonly string[]).includes(p.kind)) return validateModelResearch(state, command);
  if ((SYSTEM_APPLICATION_COMMANDS as readonly string[]).includes(p.kind)) return validateSystemApplication(state, command);
  if (p.kind === 'start_research') {
    if (operationsSuspended(state, company.id)) return { code: 'ARREARS', message: 'This lab has unpaid bills and cannot continue. Inspect or export this run, or start a new lab.' };
    const definition = content.research.find(item => item.id === p.researchId);
    // A program is offered when its content entry says it is implemented, so content can add one.
    if (!definition || !definition.implemented) return { code: 'NOT_READY', message: 'This discovery is not available yet.' };
    const eraReason = eraLockedReason(state, command.companyId, researchEraOf(definition), content);
    if (eraReason) return { code: 'NOT_READY', message: eraReason };
    if (hasResearch(state, command.companyId, definition.id)) return { code: 'NO_IMPROVEMENT', message: 'You already know this method. Put it to work in a data, training, or testing project.' };
    if (findResearchProject(state.slices.research, command.companyId, definition.id)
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
    if (!isOpenResearchJob(project.status)) return { code: 'NO_IMPROVEMENT', message: 'This research has closed.' };
    if ((project.status === 'paused') === p.paused) return { code: 'ALREADY_ACTIVE', message: p.paused ? 'This project is already paused.' : 'This project is already running.' };
    return;
  }
  return { code: 'INVALID_COMMAND', message: 'This is not a research command.' };
}
function requests(state: Readonly<GameState>, content: GameContent): WorkRequest[] {
  const ordinary: WorkRequest[] = Object.values(state.slices.research.projects ?? {}).filter(project => project.status === 'running'
    && !researchTierBottleneck(state, project.companyId, project.eraGate?.tier ?? null, content)).map(project => ({
    id: workId(project.id), companyId: project.companyId, taskId: project.id, category: 'research',
    normalizedWorkCUw: project.requiredWork - project.completedWork, memoryMU: 0, workloadKind: 'general', priority: 50, poolId: 'auto',
    staffDemand: [{ role: project.role, staffWeeks: project.requiredStaff - project.completedStaff }],
  }));
  return [...ordinary, ...modelResearchRequests(state), ...systemApplicationRequests(state), ...studioTrialRequests(state), ...technologyTrialRequests(state)];
}
function advance(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const research = structuredClone(state.slices.research);
  advanceSystemRollouts(research, ctx);
  advanceModelResearch(research, ctx);
  const ordinaryGrants: Record<string, number> = {};
  for (const project of Object.values(research.projects)) {
    if (project.status !== 'running') continue;
    const hardware = researchTierBottleneck(state, project.companyId, project.eraGate?.tier ?? null, ctx.content);
    if (hardware) { project.lastProgress = 0; project.lastBottleneck = hardware; continue; }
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
  advanceTechnologyTrials(research, ctx);
  return { updates: { research } };
}

function applyResearchSlotEffects(research: ResearchSlice, state: Readonly<GameState>, week: number, content: GameContent): void {
  for (const receipt of Object.values(state.slices.fleet.receipts)) {
    if (receipt.week !== week) continue;
    const assignment = state.slices.fleet.assignments[receipt.assignmentId];
    if (assignment.slotId !== 'research-assistant') continue;
    const upgrade = researchAssistantUpgrade(state, assignment.companyId, assignment.modelId, week, content);
    for (const effect of receipt.effects) {
      if (effect.kind !== 'research-staff') continue;
      const project = research.projects[effect.projectId];
      if (!project || project.companyId !== assignment.companyId || project.status !== 'running' || project.role !== 'research'
        || project.researchId === 'R15' || effect.staffWeeks > project.requiredStaff - project.completedStaff) {
        throw new Error('Research assistant effect exceeds its eligible research work.');
      }
      project.completedStaff = checkedAdd(project.completedStaff, effect.staffWeeks);
      project.assistanceStaff = checkedAdd(project.assistanceStaff ?? 0, effect.staffWeeks);
      if (upgrade) project.assistantUpgrade ??= upgrade;
    }
  }
}
export function createResearchModule(content: GameContent): DomainModule {
  return {
    id: 'research', owns: ['research'], commandKinds: ['start_research', 'set_research_paused', 'cancel_research_job', 'license_research_to_rival', ...MODEL_RESEARCH_COMMANDS, ...SYSTEM_APPLICATION_COMMANDS, ...STUDIO_EXPERIMENT_COMMANDS, ...PATENT_COMMANDS],
    validateCommand: (state, command) => validate(state, command, content),
    quoteCommand(state, command) {
      const p = command.payload;
      if (PATENT_COMMANDS.some(kind => kind === p.kind)) return quotePatentCommand(state, command, content);
      if (isEraTrialCommand(state, p)) return quoteTechnologyTrialCommand(state, command, content);
      if ((STUDIO_EXPERIMENT_COMMANDS as readonly string[]).includes(p.kind)) return quoteStudioExperimentCommand(state, command, content);
      if (p.kind === 'license_research_to_rival') return quoteRivalLicense(state, command, content);
      if ((MODEL_RESEARCH_COMMANDS as readonly string[]).includes(p.kind)) return quoteModelResearch(state, command);
      if ((SYSTEM_APPLICATION_COMMANDS as readonly string[]).includes(p.kind)) return quoteSystemApplication(command);
      if (p.kind === 'cancel_research_job') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
        summary: 'Cancel next week. The job frees its resources and keeps its recorded progress and fees.' };
      if (p.kind !== 'start_research') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: 'This change takes effect next week. You keep completed research progress and do not pay the entry fee again.' };
      const definition = content.research.find(item => item.id === p.researchId)!;
      const { researchStaffBps } = researchThroughput(state, command.companyId, command.issuedForWeek, content);
      const { requiredStaff, source } = discoveryStaff(state, command.companyId, definition.id, toUnits(definition.staffWeeks), command.issuedForWeek, researchStaffBps);
      const logs = source ? ` Earlier Trial logs save ${source.failureTerms.staffDiscountBps / 100}% of the staff work on this discovery.` : '';
      const throughput = researchStaffBps !== 10_000 ? ` Experiment orchestration sets staff work to ${researchStaffBps / 100}% before any Trial log discount.` : '';
      return { upfrontCostCents: definition.feeCents, weeklyCostDeltaCents: 0, summary: `${definition.name}: ${formatWorkPoints(requiredStaff)} ${WORK_POINT_LABELS[definition.role]} points and ${formatUnits(definition.workCUw)} research CUw. Complete both point work and compute, then the discovery unlocks the following week.${throughput}${logs}` };
    },
    applyCommand(state, command) {
      const p = command.payload;
      if (PATENT_COMMANDS.some(kind => kind === p.kind)) return applyPatentCommand(state, command, content);
      if (isEraTrialCommand(state, p)) return applyTechnologyTrialCommand(state, command, content);
      if ((STUDIO_EXPERIMENT_COMMANDS as readonly string[]).includes(p.kind)) return applyStudioExperimentCommand(state, command, content);
      if (p.kind === 'license_research_to_rival') return applyRivalLicense(state, command, content);
      if ((MODEL_RESEARCH_COMMANDS as readonly string[]).includes(p.kind)) return applyModelResearch(state, command);
      if ((SYSTEM_APPLICATION_COMMANDS as readonly string[]).includes(p.kind)) return applySystemApplication(state, command);
      const research = structuredClone(state.slices.research);
      research.projects ??= {}; research.completedByCompany ??= {};
      if (p.kind === 'cancel_research_job') {
        const job = researchJob(research, p.jobId);
        if (!job) throw new Error('This research job no longer exists.');
        job.status = 'cancelled';
        job.cancellation = { week: state.week, commandId: command.id };
        job.lastProgress = 0;
        job.lastBottleneck = 'Cancelled. Recorded progress and fees were kept.';
        aliases(research, state.playerCompanyId);
        return { updates: { research }, facts: [{ id: researchCancellationFactId(job.id, command.id), companyId: command.companyId,
          week: state.week, sourceId: job.id, category: 'operating', amountCents: 0, label: 'Research job cancelled', kind: 'expense' }],
          messages: [{ companyId: command.companyId, category: 'project', message: job.lastBottleneck }] };
      }
      if (p.kind === 'start_research') {
        const definition = content.research.find(item => item.id === p.researchId)!;
        const baseStaff = toUnits(definition.staffWeeks);
        const { researchStaffBps: staffFactorBps } = researchThroughput(state, command.companyId, state.week, content);
        const { requiredStaff, source, beforeDiscount } = discoveryStaff(state, command.companyId, definition.id, baseStaff, state.week, staffFactorBps);
        const qualification = qualifyResearchGate(state, command.companyId, definition.id, content);
        const project: ResearchProject = {
          id: 'research-' + command.id, companyId: command.companyId, researchId: definition.id,
          startedWeek: state.week, requiredWork: definition.workCUw, completedWork: 0,
          requiredStaff, completedStaff: 0, role: definition.role,
          status: 'running', lastProgress: 0, lastBottleneck: 'Waiting for research compute and relevant staff.', feeCents: definition.feeCents,
          ...(qualification.proof ? { eraGate: qualification.proof } : {}),
          ...(qualification.trialId ? { technologyTrialId: qualification.trialId } : {}),
          ...(staffFactorBps !== 10_000 ? { staffFactorBps, staffBeforeFactor: baseStaff } : {}),
        };
        if (source) research.experiments[`${source.companyId}:${source.researchId}`].discount = { projectId: project.id, requiredStaffBeforeDiscount: beforeDiscount };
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
        applyPriorConsortiumMatching(state, research, ctx.week);
        commitSystemRollouts(research, ctx.week);
        messages.push(...commitModelResearch(research, ctx.week));
        messages.push(...commitStudioTrials(research, state, ctx.week));
        messages.push(...commitPatents(research, ctx.week));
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
      reserve: state => ({ workRequests: requests(state, content) }),
      execute: advance,
      resolve(state, ctx) {
        const research = structuredClone(state.slices.research), messages: NonNullable<DomainResult['messages']> = [];
        applyResearchSlotEffects(research, state, ctx.week, ctx.content);
        const facts = applyRivalLicenseProgress(state, ctx, research);
        const patentProgress = resolvePatentLicences(state, ctx, research, facts);
        facts.push(...patentProgress.facts);
        messages.push(...patentProgress.messages);
        resolveSystemRollouts(research, ctx.week);
        messages.push(...resolveModelResearch(research, ctx.week));
        for (const project of Object.values(research.projects)) {
          if (project.status !== 'running' || project.completedWork < project.requiredWork || project.completedStaff < project.requiredStaff) continue;
          const hardware = researchTierBottleneck(state, project.companyId, project.eraGate?.tier ?? null, ctx.content);
          if (hardware) { project.lastBottleneck = hardware; continue; }
          project.status = 'complete'; project.completedWeek = ctx.week; project.availableWeek = ctx.week + 1; project.lastBottleneck = '';
          discoverStudioExperiment(research, project, ctx);
          messages.push({ companyId: project.companyId, category: 'project', message: `${project.researchId} completed both research meters. Its method becomes available in week ${project.availableWeek}.` });
        }
        messages.push(...resolveStudioTrials(research, ctx));
        messages.push(...resolveTechnologyTrials(research, state, ctx));
        aliases(research, state.playerCompanyId);
        return { updates: { research }, messages, facts };
      },
    },
  };
}

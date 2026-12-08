import { datasetAvailableForNewWork } from './dataset-availability';
import { isTechnologyDefinition, technologyOf } from '../content/research-eras';
import { ERA_MODEL_SIZING, hardwareTierRule, type HardwareTierRule } from '../content/research-era-rules';
import { rivalResearchInterest } from '../content/rival-research-eras';
import type { RivalCampaign } from '../contracts/market-dynamics';
import type { EraId, TechnologyDefinition } from '../contracts/research-eras';
import type { CommandPayload, GameContent, GameState, ModelVersion, StaffRole } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { getRackCapacity, hasFastFabric } from './compute-pools';
import { getPaidFrontierReports } from './frontier-evaluation';
import { eraSizingForModel } from './era-sizing';
import { DEFAULT_MODEL_DESIGN, MODEL_DESIGN_FAMILIES } from './model-design';
import { getTrainingPreview } from './lab-planner';
import { isCapabilitySuite } from './evaluation-classification';
import { isPaidChallengeReport } from './model-challenges';
import { getResearchView, hasResearch } from './research';
import { getModelFamilyGate } from './model-research';
import { openResearchEra } from './research-gates';
import { patentFeeCents, patentId } from './patents';
import { getTechnologyTrialCandidates, previewTechnologyTrial } from './technology-trials';
import { getAvailableRoleCapacity } from './workforce';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;
const LARGE_WORKBENCH = 'Industrial intelligence foundation';
const BROAD_DATA = 'advanced-broad-1';
const ERA_CORPORA = ['frontier-stellar-corpus-1', 'frontier-planetary-observation-1', 'frontier-embodied-1', 'frontier-world-experience-1'];
/** Rivals build every hardware tier at one colocation location, so one site meets both the
 * single-location and total requirements. They do not design their own chips, so tiers that
 * need own-chip capacity (H5 and later) stop their era progress. */
const TIER_LOCATION = 'colocation';
/** Compute budgets for the era-sized foundations rivals fund at each gate. */
const ERA_FOUNDATION_BUDGET_CUW: Readonly<Record<EraId, number>> = { 1: 0, 2: 0, 3: 10_000, 4: 20_000, 5: 20_000, 6: 20_000, 7: 20_000 };

function workbenchName(eraSized: EraId) {
  return eraSized === 2 ? LARGE_WORKBENCH : `Era ${eraSized} frontier foundation`;
}

function needsResearchStaff(state: Readonly<GameState>, owner: string, role: StaffRole): boolean {
  const staffedWeek = Object.values(state.slices.company.staff).reduce((week, member) =>
    member.companyId === owner ? Math.max(week, member.readyWeek) : week, state.week);
  return getAvailableRoleCapacity(state, owner, role, staffedWeek) === 0;
}

export function proposeStalledRivalEraResearchStaff(state: Readonly<GameState>, owner: string, content: GameContent, propose: Propose): boolean {
  const projects = [...Object.values(state.slices.research.projects), ...Object.values(state.slices.research.technologyTrials)];
  const stalled = projects.find(project => project.companyId === owner && project.status === 'running'
    && project.completedStaff < project.requiredStaff && technologyOf(project.researchId, content)?.implemented
    && needsResearchStaff(state, owner, project.role));
  return !!stalled && propose({ kind: 'hire_staff', role: stalled.role }, 'Hired a specialist to continue its funded era research.', true);
}

function firstPatentCandidate(state: Readonly<GameState>, owner: string, technologies: readonly TechnologyDefinition[], budget: number) {
  const research = state.slices.research;
  const projects = Object.values(research.projects);
  return technologies.flatMap(technology => {
    const completed = projects.find(project => project.companyId === owner && project.researchId === technology.id
      && project.status === 'complete' && (project.availableWeek ?? Infinity) <= state.week);
    if (!completed || Object.hasOwn(research.patents, patentId(owner, technology.id))
      || projects.some(project => project.companyId !== owner && project.researchId === technology.id
        && project.status === 'complete' && (project.completedWeek ?? Infinity) < (completed.completedWeek ?? Infinity))) return [];
    return budget > 10 * patentFeeCents(technology.feeCents) ? [technology] : [];
  }).sort((a, b) => a.feeCents - b.feeCents || a.id.localeCompare(b.id))[0];
}

function prepareFabricSite(state: Readonly<GameState>, owner: string, content: GameContent, propose: Propose, rule: HardwareTierRule): boolean {
  const compute = state.slices.compute;
  if (rule.minimumOwnChipCU > 0) return false;
  const requiredCU = Math.max(rule.minimumCU, rule.minimumTotalCU);
  const racks = Object.values(compute.racks).filter(rack => rack.companyId === owner && rack.location === TIER_LOCATION)
    .sort((a, b) => a.id.localeCompare(b.id));
  const installedCU = racks.filter(rack => rack.status === 'installed').reduce((total, rack) => total + getRackCapacity(rack, content), 0);
  if (installedCU >= requiredCU && hasFastFabric(state, owner, TIER_LOCATION)) return false;
  // Keep a spare operations team for installations after the live racks are staffed.
  const requiredStaff = Math.ceil(requiredCU / content.infrastructure.rackCU) * content.infrastructure.colocationStaffPerRack + U;
  const staffing = Object.values(state.slices.company.staff).filter(staff => staff.companyId === owner && staff.role === 'infrastructure')
    .reduce((total, staff) => total + staff.assignedFte, 0);
  if (staffing < requiredStaff && propose({ kind: 'hire_staff', role: 'infrastructure' }, 'Hired operations staff for its fabric site.', true)) return true;
  const available = racks.find(rack => rack.status === 'inventory' || rack.status === 'parked');
  if (installedCU < requiredCU && available) {
    const payload: CommandPayload = available.status === 'parked' ? { kind: 'set_rack_parked', rackId: available.id, parked: false }
      : { kind: 'install_rack', rackId: available.id };
    if (propose(payload, 'Commissioned a funded rack for its research fabric site.', true)) return true;
  }
  const incomingCU = racks.reduce((total, rack) => total + getRackCapacity(rack, content), 0);
  if (incomingCU < requiredCU) {
    // Later tiers train era-sized models in the same pool, so they buy the most memory per CU.
    const hardware = [...content.hardware].sort(rule.tier === 'H2' ? (a, b) => a.purchaseCentsPerCU - b.purchaseCentsPerCU || a.id.localeCompare(b.id)
      : (a, b) => b.memoryMUPerCU - a.memoryMUPerCU || a.purchaseCentsPerCU - b.purchaseCentsPerCU || a.id.localeCompare(b.id))[0];
    if (hardware && propose({ kind: 'order_rack', hardwareId: hardware.id, location: TIER_LOCATION }, `Ordered a rack toward the hardware tier ${rule.tier} requirement.`, true)) return true;
  }
  return installedCU >= requiredCU && !hasFastFabric(state, owner, TIER_LOCATION)
    && propose({ kind: 'install_fast_fabric', location: TIER_LOCATION }, 'Funded fast fabric for its installed research racks.', true);
}

function proposeFrontierEvidence(state: Readonly<GameState>, owner: string, live: ModelVersion, content: GameContent, propose: Propose, eraSized: EraId): boolean {
  const reports = Object.values(state.slices.models.reports);
  const paidBaseline = (model: ModelVersion) => reports.some(report => report.modelId === model.id && isCapabilitySuite(report.suiteId)
    && isPaidChallengeReport(state, report, state.week));
  const sized = Object.values(state.slices.models.versions).filter(model => {
    if (model.companyId !== owner || model.scenarioStart || eraSizingForModel(model) < eraSized) return false;
    const training = model.trainingRunId ? state.slices.models.trainingRuns[model.trainingRunId] : undefined;
    return !training || model.runtimeVariant || model.status === 'released' || (training.status === 'complete' && training.outputModelId === model.id);
  }).sort((a, b) => a.id.localeCompare(b.id));
  const frontier = getPaidFrontierReports(state, owner);
  for (const model of sized) {
    const hasFrontier = frontier.some(report => report.modelId === model.id);
    if (hasFrontier) continue;
    if (!paidBaseline(model)) {
      if (propose({ kind: 'evaluate_model', modelId: model.id, suiteId: 'expanded-capabilities-1' }, 'Funded the independent capability baseline for its era-sized model.', true)) return true;
    } else if (propose({ kind: 'evaluate_model', modelId: model.id, suiteId: 'frontier-capability-1' }, 'Commissioned a Frontier capability report on its own era-sized model.', true)) return true;
  }
  const name = workbenchName(eraSized);
  if (Object.values(state.slices.models.trainingRuns).some(run => run.companyId === owner && run.plan?.modelDesign?.spec.name === name
    && run.status !== 'cancelled')) return false;
  const parameterMillions = ERA_MODEL_SIZING.find(row => row.era === eraSized)!.minimumMillions;
  const family = parameterMillions <= MODEL_DESIGN_FAMILIES.large.maxMillions ? 'large' as const : 'frontier' as const;
  if (getModelFamilyGate(state, owner, family)) return propose({ kind: 'start_model_research' }, 'Funded architecture research toward its era-sized foundation.', true);
  // Larger era-sized models need more evidence, so later milestones license the largest cross-domain corpus they can.
  const corpora = eraSized === 2 ? [BROAD_DATA] : [...ERA_CORPORA, BROAD_DATA];
  const owned = Object.values(state.slices.data.packets).filter(item => item.companyId === owner && corpora.includes(item.catalogId ?? ''))
    .sort((a, b) => corpora.indexOf(a.catalogId ?? '') - corpora.indexOf(b.catalogId ?? '') || a.id.localeCompare(b.id));
  const usable = owned.filter(item => datasetAvailableForNewWork(state, owner, item.id));
  const unprepared = usable.find(item => !item.prepared);
  if (unprepared) return propose({ kind: 'prepare_data', packetId: unprepared.id }, 'Prepared its broad corpus before funding the era-sized model.', true);
  const best = corpora.find(catalogId => !owned.some(item => item.catalogId === catalogId)
    && propose({ kind: 'buy_data', catalogId }, 'Licensed a broad corpus for its next research era.', true));
  if (best) return true;
  const packet = usable[0];
  if (!packet) return false;
  const packetIds = usable.map(item => item.id);
  const payload: Extract<CommandPayload, { kind: 'start_training' }> = {
    kind: 'start_training', baseModelId: live.id, packetId: packet.id, ...(packetIds.length > 1 ? { packetIds } : {}), recipeId: 'custom-model-foundation',
    modelDesign: { ...structuredClone(DEFAULT_MODEL_DESIGN), name, mode: 'foundation', family, parameterMillions,
      computeBudgetCUw: family === 'large' ? MODEL_DESIGN_FAMILIES.large.defaultComputeCUw : ERA_FOUNDATION_BUDGET_CUW[eraSized] * U,
      dataMix: { conversation: 15, documents: 15, coding: 15, tools: 15, reasoning: 15, longContext: 15, multimodal: 10 } },
  };
  const preview = getTrainingPreview(state, owner, payload, content);
  if (preview.reason) return false;
  const fleet = state.slices.compute.fleets[owner];
  if (preview.memoryMU > fleet.memoryMU && fleet.cloudCU < content.firstSale.maxCloudCU)
    return propose({ kind: 'set_cloud_capacity', cu: Math.min(content.firstSale.maxCloudCU, fleet.cloudCU + 8 * U) },
      'Reserved paid memory for an era-sized model foundation.', true);
  return propose(payload, eraSized === 2 ? 'Funded a Large foundation for the Industrial intelligence milestone.'
    : `Funded an era-${eraSized}-sized foundation for its next research milestone.`, true);
}

export function proposeRivalResearchEraStep(state: Readonly<GameState>, owner: string, live: ModelVersion, campaign: RivalCampaign,
  content: GameContent, budget: number, propose: Propose): boolean {
  const technologies = content.research.filter(isTechnologyDefinition).filter(technology => technology.implemented);
  if (technologies.length === 0) return false;
  const patent = firstPatentCandidate(state, owner, technologies, budget);
  if (patent && propose({ kind: 'file_patent', researchId: patent.id }, `Filed a patent on ${patent.name}.`, true)) return true;
  const options = getResearchView(state, owner, content);
  const statusById = new Map(options.map(item => [item.id, item.status]));
  const proposeStaffed = (payload: CommandPayload, role: StaffRole, label: string) => needsResearchStaff(state, owner, role)
    ? propose({ kind: 'hire_staff', role }, 'Hired a specialist for its next research era project.', true)
    : propose(payload, label, true);
  // The next milestone: frontier2 opens era 3 and so on; frontier7 completes the tree.
  const gate = technologyOf(`frontier${openResearchEra(state, owner)}`, content);
  if (gate && statusById.get(gate.id) === 'available'
    && proposeStaffed({ kind: 'start_research', researchId: gate.id }, gate.role, `Funded the ${gate.name} milestone with its report and fabric site.`)) return true;
  const evidence = gate?.evidence?.report, tier = gate?.evidence?.hardwareTier;
  if (campaign.kind === 'quality-leadership' && gate && evidence?.eraSized && tier && !hasResearch(state, owner, gate.id)
    && gate.requires.every(id => hasResearch(state, owner, id))) {
    const eraSized = evidence.eraSized;
    const reported = getPaidFrontierReports(state, owner).some(report => report.frontier.eraSized >= eraSized
      && report.frontier.averageBps >= evidence.minAverageBps && (!evidence.qualified || report.frontier.qualified));
    // From era 3 on the era-sized foundation trains on the owned tier, so the hardware comes first.
    if (reported || eraSized >= 3) {
      if (prepareFabricSite(state, owner, content, propose, hardwareTierRule(tier))) return true;
    }
    if (!reported && proposeFrontierEvidence(state, owner, live, content, propose, eraSized)) return true;
  }
  const known = new Set(state.slices.research.completedByCompany[owner] ?? []);
  const relevant = technologies.filter(technology => technology.id !== gate?.id && !known.has(technology.id)
    && technology.feeCents <= budget && rivalResearchInterest(campaign.tactics?.focus, technology.track))
    .sort((a, b) => a.feeCents - b.feeCents || a.id.localeCompare(b.id));
  for (const technology of relevant) {
    if (statusById.get(technology.id) === 'available'
      && proposeStaffed({ kind: 'start_research', researchId: technology.id }, technology.role, `Funded ${technology.name} for its research strategy.`)) return true;
  }
  for (const technology of relevant) {
    if (!technology.trial || statusById.get(technology.id) !== 'locked' || !technology.requires.every(id => known.has(id))) continue;
    const candidates = getTechnologyTrialCandidates(state, technology.id, owner, content)
      .filter(candidate => candidate.baselineReportId && !candidate.usedMethods.controlled)
      .sort((a, b) => (b.expectedBps ?? 0) - (a.expectedBps ?? 0) || a.modelId.localeCompare(b.modelId));
    for (const candidate of candidates) {
      const payload = { kind: 'start_technology_trial', researchId: technology.id, modelId: candidate.modelId, method: 'controlled' } as const;
      const quote = previewTechnologyTrial(state, payload, owner, content);
      if (quote.accepted && quote.probabilityBps === 10_000
        && proposeStaffed(payload, technology.role, `Funded a Controlled trial for ${technology.name} with its evaluated specialist.`)) return true;
    }
  }
  if (campaign.kind === 'quality-leadership' && gate && !known.has(gate.id)) {
    const missing = new Set<string>();
    const addMissing = (id: string) => {
      if (known.has(id) || missing.has(id)) return;
      missing.add(id);
      content.research.find(definition => definition.id === id)?.requires.forEach(addMissing);
    };
    gate.requires.forEach(addMissing);
    const next = options.filter(item => item.status === 'available' && item.feeCents <= budget && missing.has(item.id))
      .sort((a, b) => a.feeCents - b.feeCents || a.id.localeCompare(b.id))[0];
    if (next && proposeStaffed({ kind: 'start_research', researchId: next.id }, next.role, `Funded ${next.name} on the path to the next research era.`)) return true;
  }
  // The older campaign priorities never choose R1B. Every tactic is interested in
  // verification, so let an idle rival clear that prerequisite once it can afford the suite.
  const verification = options.find(item => item.id === 'verify2');
  const workload = options.find(item => item.id === 'R1B');
  if (relevant.some(technology => technology.id === 'verify2') && verification?.status === 'locked'
    && verification.missingPrerequisites.length === 1 && verification.missingPrerequisites[0] === 'R1B'
    && workload?.status === 'available' && workload.feeCents <= budget) {
    return proposeStaffed({ kind: 'start_research', researchId: workload.id }, workload.role, 'Funded Workload-slice evaluation to unlock the Frontier capability suite.');
  }
  return false;
}

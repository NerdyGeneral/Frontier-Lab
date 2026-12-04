import { datasetAvailableForNewWork } from './dataset-availability';
import { isTechnologyDefinition, technologyOf } from '../content/research-eras';
import { H2_RULE } from '../content/research-era-rules';
import { rivalResearchInterest } from '../content/rival-research-eras';
import type { RivalCampaign } from '../contracts/market-dynamics';
import type { TechnologyDefinition } from '../contracts/research-eras';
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
import { patentFeeCents, patentId } from './patents';
import { getTechnologyTrialCandidates, previewTechnologyTrial } from './technology-trials';
import { getAvailableRoleCapacity } from './workforce';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;
const LARGE_WORKBENCH = 'Industrial intelligence foundation';
const BROAD_DATA = 'advanced-broad-1';
const H2_LOCATION = 'colocation';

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

function prepareFabricSite(state: Readonly<GameState>, owner: string, content: GameContent, propose: Propose): boolean {
  const compute = state.slices.compute;
  const requiredCU = H2_RULE.minimumCU;
  const racks = Object.values(compute.racks).filter(rack => rack.companyId === owner && rack.location === H2_LOCATION)
    .sort((a, b) => a.id.localeCompare(b.id));
  const installedCU = racks.filter(rack => rack.status === 'installed').reduce((total, rack) => total + getRackCapacity(rack, content), 0);
  if (installedCU >= requiredCU && hasFastFabric(state, owner, H2_LOCATION)) return false;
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
    const hardware = [...content.hardware].sort((a, b) => a.purchaseCentsPerCU - b.purchaseCentsPerCU || a.id.localeCompare(b.id))[0];
    if (hardware && propose({ kind: 'order_rack', hardwareId: hardware.id, location: H2_LOCATION }, 'Ordered a rack toward the Industrial intelligence hardware requirement.', true)) return true;
  }
  return installedCU >= requiredCU && propose({ kind: 'install_fast_fabric', location: H2_LOCATION }, 'Funded fast fabric for its installed research racks.', true);
}

function proposeFrontierEvidence(state: Readonly<GameState>, owner: string, live: ModelVersion, content: GameContent, propose: Propose): boolean {
  const reports = Object.values(state.slices.models.reports);
  const paidBaseline = (model: ModelVersion) => reports.some(report => report.modelId === model.id && isCapabilitySuite(report.suiteId)
    && isPaidChallengeReport(state, report, state.week));
  const sized = Object.values(state.slices.models.versions).filter(model => {
    if (model.companyId !== owner || model.scenarioStart || eraSizingForModel(model) < 2) return false;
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
  if (Object.values(state.slices.models.trainingRuns).some(run => run.companyId === owner && run.plan?.modelDesign?.spec.name === LARGE_WORKBENCH)) return false;
  const editions = Object.values(state.slices.data.packets).filter(item => item.companyId === owner && item.catalogId === BROAD_DATA);
  const packet = editions.find(item => datasetAvailableForNewWork(state, owner, item.id));
  if (!packet) return !editions.length && propose({ kind: 'buy_data', catalogId: BROAD_DATA }, 'Licensed a broad corpus for its next research era.', true);
  if (!packet.prepared) return propose({ kind: 'prepare_data', packetId: packet.id }, 'Prepared its broad corpus before funding the era-sized model.', true);
  const payload: Extract<CommandPayload, { kind: 'start_training' }> = {
    kind: 'start_training', baseModelId: live.id, packetId: packet.id, recipeId: 'custom-model-foundation',
    modelDesign: { ...structuredClone(DEFAULT_MODEL_DESIGN), name: LARGE_WORKBENCH, mode: 'foundation', family: 'large', parameterMillions: 64_000,
      computeBudgetCUw: MODEL_DESIGN_FAMILIES.large.defaultComputeCUw,
      dataMix: { conversation: 15, documents: 15, coding: 15, tools: 15, reasoning: 15, longContext: 15, multimodal: 10 } },
  };
  const preview = getTrainingPreview(state, owner, payload, content);
  if (preview.reason) return false;
  const fleet = state.slices.compute.fleets[owner];
  if (preview.memoryMU > fleet.memoryMU && fleet.cloudCU < content.firstSale.maxCloudCU)
    return propose({ kind: 'set_cloud_capacity', cu: Math.min(content.firstSale.maxCloudCU, fleet.cloudCU + 8 * U) },
      'Reserved paid memory for an era-sized model foundation.', true);
  return propose(payload, 'Funded a Large foundation for the Industrial intelligence milestone.', true);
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
  const gate = technologyOf('frontier2', content);
  if (gate && statusById.get(gate.id) === 'available'
    && proposeStaffed({ kind: 'start_research', researchId: gate.id }, gate.role, 'Funded the Industrial intelligence milestone with its report and fabric site.')) return true;
  if (campaign.kind === 'quality-leadership' && gate && !hasResearch(state, owner, gate.id) && gate.requires.every(id => hasResearch(state, owner, id))) {
    if (getPaidFrontierReports(state, owner).some(report => report.frontier.eraSized >= 2
      && report.frontier.averageBps >= (gate.evidence?.report?.minAverageBps ?? 4000))) {
      if (prepareFabricSite(state, owner, content, propose)) return true;
    } else if (proposeFrontierEvidence(state, owner, live, content, propose)) return true;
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

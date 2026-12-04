import { CLOUD_RULES } from '../content/industry/cloud-market';
import type { CloudTemplate } from '../content/industry/cloud-market';
import { RIVAL_INDUSTRY_RULES as RULES, RIVAL_INDUSTRY_SLOTS } from '../content/industry/rival-industry';
import { RIVAL_SLOT_RULES } from '../content/rival-parity';
import { SLOT_DEFINITIONS } from '../content/slots';
import { slotAssignmentId } from '../contracts/fleet';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CommandPayload, ComputePool, GameCommand, GameState, HardwareRack, ModuleContext, WorkRequest } from '../contracts/types';
import { mulDiv } from '../core/math';
import { facilityWorkClass, getComputePools, getInfrastructureOperatingStaff, getPoolWorkCapacityCU, poolSupportsWorkload, workloadPoolMultiplierBps } from './compute-pools';
import { cloudTemplate, cloudTenderProblem } from './industry-cloud';
import { validateEnergyCommand } from './industry-energy';
import { activeChipLicense, licensedChipProductionTerms } from './industry-licensing';
import { quoteReliabilityCommand, validateReliabilityCommand } from './industry-reliability';
import { isIndustryActive } from './industry-state';
import { isPaidChallengeReport } from './model-challenges';
import { hasResearch, researchEvidenceGate } from './research';
import { buyerBudget } from './rival-deals';
import { slotCorruptionBps, slotDimensions, slotEligibility, slotFitBps, slotUnlockReason } from './slot-math';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;
type SparePool = { poolId: string; usableCU: number; idleCU: number };
const inference = { category: 'serving' as const, workloadKind: 'inference' as const };
const training = { category: 'serving' as const, workloadKind: 'training' as const };

/** Measure real serving headroom after products, funded work and fixed tenders. Opportunistic spot work can yield to a new tender. */
export function rivalIdleOwnedPool(state: Readonly<GameState>, companyId: string, ctx: ModuleContext, grantPools?: readonly ComputePool[]): SparePool | undefined {
  if (!state.slices.markets.rivals[companyId] || !hasResearch(state, companyId, 'IND6') || !Object.values(state.slices.compute.racks)
    .some(rack => rack.companyId === companyId && rack.status === 'installed')) return undefined;
  const fleet = state.slices.compute.fleets[companyId];
  const requests = new Map(ctx.resources.requests.filter(request => request.companyId === companyId && !request.id.startsWith('cloud-spot:'))
    .map(request => [request.id, request]));
  const poolUsage = new Map<string, { reserved: number; inference: number; training: number; memory: number }>();
  let servingReserved = 0;
  for (const grant of ctx.resources.computeGrants) {
    const request = requests.get(grant.requestId);
    if (!request) continue;
    const reserved = mulDiv(grant.physicalCUw, 10_000 + (request.headroomBps ?? 0), 10_000, 'ceil');
    if (request.category === 'serving') servingReserved += reserved;
    const used = poolUsage.get(grant.poolId) ?? { reserved: 0, inference: 0, training: 0, memory: 0 };
    used.reserved += reserved;
    const workClass = facilityWorkClass(request);
    if (workClass === 'serving') used.inference += reserved;
    if (workClass === 'training') used.training += reserved;
    used.memory += grant.memoryMU - (grant.sharedMemoryMU ?? 0);
    poolUsage.set(grant.poolId, used);
  }
  const serving = Math.max(0, fleet.allocation.serving - servingReserved);
  const pools = grantPools ?? getComputePools(state, companyId, ctx.content, ctx.resources.staffGrants);
  return pools.flatMap(pool => {
    if (pool.ownership !== 'owned' || pool.capacityCU <= 0) return [];
    const used = poolUsage.get(pool.id) ?? { reserved: 0, inference: 0, training: 0, memory: 0 };
    const memoryCU = Math.max(0, mulDiv(Math.max(0, pool.memoryMU - used.memory), U, CLOUD_RULES.memoryMUPerCU));
    const inferenceCapacity = poolSupportsWorkload(pool, inference) ? getPoolWorkCapacityCU(pool, inference) - used.inference : 0;
    const trainingCapacity = poolSupportsWorkload(pool, training) ? getPoolWorkCapacityCU(pool, training) - used.training : 0;
    return [{ poolId: pool.id, usableCU: pool.capacityCU,
      idleCU: Math.max(0, Math.min(serving, pool.capacityCU - used.reserved, Math.max(inferenceCapacity, trainingCapacity), memoryCU)) }];
  }).sort((a, b) => b.idleCU - a.idleCU || a.poolId.localeCompare(b.poolId))[0];
}

function cloudWorkload(template?: CloudTemplate): WorkRequest['modelFit'] {
  return { precision: template?.precision === 'fp8' ? 'int8' : template?.precision === 'int4' ? 'int4' : 'full', context: 'standard', experts: 0 };
}

function proposeCloudStep(state: Readonly<GameState>, companyId: string, ctx: ModuleContext, propose: Propose): boolean {
  const account = state.slices.industry.companies[companyId];
  if (!account) return false;
  const recent = account.history.slice(-RULES.idleWeeks);
  const poolId = recent.at(-1)?.spareOwnedPool?.poolId;
  if (!poolId || recent.length < RULES.idleWeeks || !recent.every((row, index) => row.week === ctx.week - RULES.idleWeeks + 1 + index
    && row.spareOwnedPool?.poolId === poolId && row.spareOwnedPool.idleCU > mulDiv(row.spareOwnedPool.usableCU, RULES.idleShareBps, 10_000))) return false;
  const idleCU = Math.min(...recent.map(row => row.spareOwnedPool!.idleCU));
  const pool = getComputePools(state, companyId, ctx.content).find(candidate => candidate.id === poolId && candidate.capacityCU > 0);
  if (!pool) return false;
  const offer = account.spotOffer;
  const available = Math.min(idleCU, pool.capacityCU);
  const deliverable = (request: typeof inference | typeof training, template?: CloudTemplate) => {
    const workload = { ...request, modelFit: cloudWorkload(template) };
    return poolSupportsWorkload(pool, workload) ? mulDiv(Math.min(available, getPoolWorkCapacityCU(pool, workload)),
      workloadPoolMultiplierBps(pool, workload, false, ctx.content), 10_000) : 0;
  };
  const spotStepCU = U / 4;
  const maxCU = Math.floor(Math.min(available, deliverable(inference), CLOUD_RULES.maxSpotOfferCU) / spotStepCU) * spotStepCU;
  const priceCents = mulDiv(CLOUD_RULES.spotBenchmarkCentsPerCUWeek, RULES.spotOfferBps, 10_000);
  if (maxCU > 0 && (!offer || offer.poolId !== poolId || offer.priceCents !== priceCents)
    && propose({ kind: 'set_cloud_spot_offer', poolId, maxCU, priceCents }, 'Offered consistently idle owned compute on the spot market.')) return true;
  const tenders = Object.values(state.slices.industry.cloud.tenders).flatMap(tender => {
    const template = cloudTemplate(tender.templateId);
    return template && template.cu <= available && template.cu <= deliverable(template.workloadKind === 'training' ? training : inference, template)
      && !cloudTenderProblem(state, companyId, tender.id, poolId, ctx.content) ? [{ tender, template }] : [];
  }).sort((a, b) => a.template.cu - b.template.cu || a.tender.id.localeCompare(b.tender.id));
  return tenders.some(({ tender }) => propose({ kind: 'accept_cloud_tender', tenderId: tender.id, poolId }, 'Accepted the smallest tender that fits consistently idle owned compute.'));
}

function assignedInfrastructure(state: Readonly<GameState>, owner: string): number {
  return (state.slices.company.founderAssignments[owner]?.infrastructure ?? 0)
    + Object.values(state.slices.company.staff).filter(member => member.companyId === owner && member.role === 'infrastructure')
      .reduce((total, member) => total + member.assignedFte, 0);
}

function canStaffNewWork(state: Readonly<GameState>, owner: string, ctx: ModuleContext): boolean {
  return assignedInfrastructure(state, owner) > getInfrastructureOperatingStaff(state, owner, ctx.content);
}

function procureLicensedRacks(state: Readonly<GameState>, owner: string, ctx: ModuleContext, budget: number, propose: Propose): boolean {
  const batches = Object.values(state.slices.compute.chipBatches).filter(batch => batch.companyId === owner && batch.licenseId);
  const inventory = batches.flatMap(batch => batch.rackIds.map(id => state.slices.compute.racks[id]))
    .filter(rack => rack?.status === 'inventory').sort((a, b) => a.id.localeCompare(b.id))[0];
  if (inventory) {
    return canStaffNewWork(state, owner, ctx)
      ? propose({ kind: 'install_rack', rackId: inventory.id }, 'Started commissioning its paid licensed accelerator rack.', true)
      : propose({ kind: 'hire_staff', role: 'infrastructure' }, 'Hired operations staff to commission a licensed accelerator rack.', true);
  }
  if (batches.reduce((sum, batch) => sum + batch.racks, 0) >= RULES.maxLicensedRacks
    || batches.some(batch => ctx.week + 1 - batch.orderedWeek < RULES.licenseOrderIntervalWeeks)) return false;
  const designs = Object.values(state.slices.compute.chipDesigns).filter(design => design.companyId !== owner && design.status === 'validated'
    && activeChipLicense(state, design, owner, ctx.week + 1)).map(design => ({ design,
      price: licensedChipProductionTerms(design, 1, ctx.content.infrastructure.rackCU, 'standard').costCents }))
    .filter(order => budget >= RULES.investmentReserveMultiple * order.price)
    .sort((a, b) => a.price - b.price || a.design.id.localeCompare(b.design.id));
  return designs.some(({ design }) => propose({ kind: 'order_chip_batch', designId: design.id, racks: 1, location: 'colocation', foundry: 'standard' },
    'Ordered a funded accelerator rack under its active chip licence.', true));
}

function proposeIndustrySlot(state: Readonly<GameState>, owner: string, ctx: ModuleContext, propose: Propose): boolean {
  const fleet = state.slices.compute.fleets[owner], spareServing = Math.max(0, fleet.allocation.serving - fleet.lastWork.serving);
  if (!spareServing) return false;
  const slots = RIVAL_INDUSTRY_SLOTS.filter(id => !state.slices.fleet.assignments[slotAssignmentId(owner, id)] && !slotUnlockReason(state, owner, id));
  if (!slots.length) return false;
  const reports = Object.values(state.slices.models.reports).filter(report => report.companyId === owner && report.suiteId === 'expanded-capabilities-1'
    && isPaidChallengeReport(state, report, ctx.week));
  for (const slotId of slots) {
    const slot = SLOT_DEFINITIONS[slotId];
    const allowance = mulDiv(spareServing, RIVAL_SLOT_RULES.maxShareOfSpareServingBps, 10_000);
    const scaleCU = Math.min(slot.scale.defaultCU, Math.floor(allowance / slot.scale.stepCU) * slot.scale.stepCU);
    if (scaleCU < slot.scale.minCU) continue;
    const best = reports.filter(report => !slotEligibility(state, owner, slotId, report.modelId, report.id)).map(report => {
      const model = state.slices.models.versions[report.modelId];
      return { report, fitBps: slotFitBps(slot, slotDimensions(state, model), slotCorruptionBps(state, model.id)) };
    }).sort((a, b) => b.fitBps - a.fitBps || a.report.id.localeCompare(b.report.id))[0];
    if (best && best.fitBps >= RIVAL_SLOT_RULES.minFitBps && propose({ kind: 'assign_model_slot', slotId, modelId: best.report.modelId, reportId: best.report.id,
      scaleCU, oversightBps: RIVAL_SLOT_RULES.oversightBps }, `Assigned its paid evaluated model as ${slot.name.toLowerCase()}.`, true)) return true;
  }
  return false;
}

function proposeIndustryResearch(state: Readonly<GameState>, owner: string, ctx: ModuleContext, installed: number, budget: number, propose: Propose): boolean {
  const priority = installed >= RULES.resaleMinimumRacks ? ['IND1', 'IND6'] : ['IND1'];
  const industry = priority.find(id => !hasResearch(state, owner, id));
  if (!industry) return false;
  const content = ctx.content;
  const sites = Object.values(state.slices.compute.facilities).filter(site => site.companyId === owner);
  const siteCost = content.infrastructure.stages.reduce((total, stage) => total + stage.costCents, 0);
  if (industry === 'IND1' && !sites.length && !hasResearch(state, owner, 'S5') && budget < siteCost * RULES.investmentReserveMultiple) return false;
  const dependencies = new Set<string>();
  const include = (id: string) => {
    if (dependencies.has(id) || hasResearch(state, owner, id)) return;
    dependencies.add(id);
    content.research.find(row => row.id === id)?.requires.forEach(include);
  };
  include(industry);
  const discovery = content.research.find(row => dependencies.has(row.id) && row.implemented && row.feeCents <= budget
    && row.requires.every(id => hasResearch(state, owner, id)) && !researchEvidenceGate(state, owner, row.id, content));
  if (discovery) {
    if (discovery.role === 'infrastructure' && !canStaffNewWork(state, owner, ctx)) {
      return propose({ kind: 'hire_staff', role: 'infrastructure' }, 'Funded operations staffing for its industrial research program.', true);
    }
    return propose({ kind: 'start_research', researchId: discovery.id }, `Funded ${discovery.name} for its operating hardware.`, true);
  }
  if (!dependencies.has('S5') || !hasResearch(state, owner, 'S4')) return false;
  if (sites.some(site => site.status === 'active')) return false;
  const site = sites.find(candidate => candidate.status === 'building' && !candidate.paused);
  if (site) {
    if (!canStaffNewWork(state, owner, ctx)) return propose({ kind: 'hire_staff', role: 'infrastructure' }, 'Funded staffing to finish its paid engineering site.', true);
    if (!site.stages[site.stageIndex]?.paidCents) return propose({ kind: 'fund_facility_stage', facilityId: site.id }, 'Funded the next stage of its owned engineering site.', true);
    return false;
  }
  if (sites.length) return false;
  if (!canStaffNewWork(state, owner, ctx)) return propose({ kind: 'hire_staff', role: 'infrastructure' }, 'Funded operations staffing before starting its owned engineering site.', true);
  return propose({ kind: 'start_facility' }, 'Funded one standard engineering site to qualify for industrial operations.', true);
}

export function proposeRivalIndustryStep(state: Readonly<GameState>, companyId: string, ctx: ModuleContext, budget: number,
  allowResearch: boolean, propose: Propose): boolean {
  const installed = Object.values(state.slices.compute.racks).filter(rack => rack.companyId === companyId && rack.status === 'installed');
  const account = state.slices.industry.companies[companyId];
  const issuedForWeek = ctx.week + 1;
  const command = (payload: CommandPayload): GameCommand => ({ id: `rival-industry-preview-${companyId}-${ctx.week}`, companyId, issuedForWeek, payload });
  if (isIndustryActive(state, companyId) && installed.length && account) {
    const energy = { kind: 'sign_energy_contract', termWeeks: RULES.electricityTermWeeks } as const;
    if (state.slices.industry.energy.nextSpotBps >= RULES.electricityThresholdBps && !validateEnergyCommand(state, command(energy), ctx.content)
      && propose(energy, 'Fixed the electricity rate after a high spot quote.')) return true;
    const funds = Math.min(budget, buyerBudget(state, companyId, ctx.content, ctx.facts));
    const condition = (rack: HardwareRack) => state.slices.industry.condition[`rack:${rack.id}`]?.conditionBps ?? 10_000;
    const worn = installed.filter(rack => condition(rack) < RULES.overhaulThresholdBps)
      .sort((a, b) => condition(a) - condition(b) || a.id.localeCompare(b.id));
    for (const rack of worn) {
      const overhaul = { kind: 'start_overhaul', assetKey: `rack:${rack.id}` } as const;
      const candidate = command(overhaul);
      if (!validateReliabilityCommand(state, candidate, ctx.content)
        && funds >= RULES.investmentReserveMultiple * quoteReliabilityCommand(state, candidate, ctx.content).upfrontCostCents
        && propose(overhaul, 'Scheduled an overhaul of the most worn affordable rack.')) return true;
    }
    if (proposeCloudStep(state, companyId, ctx, propose)) return true;
  }
  const hasLicensedHardware = Object.values(state.slices.industry.chipLicenses).some(license => license.licenseeId === companyId)
    || Object.values(state.slices.compute.chipBatches).some(batch => batch.companyId === companyId && batch.licenseId !== undefined);
  if (hasLicensedHardware) {
    const licensedBudget = Math.min(budget, buyerBudget(state, companyId, ctx.content, ctx.facts));
    if (procureLicensedRacks(state, companyId, ctx, licensedBudget, propose)) return true;
  }
  if (!installed.length) return false;
  if (proposeIndustrySlot(state, companyId, ctx, propose)) return true;
  return allowResearch && proposeIndustryResearch(state, companyId, ctx, installed.length, budget, propose);
}

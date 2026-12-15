import { has } from './expansion-projects';
import { CONTENT } from '../content/catalog';
import { standardHardware } from '../content/retired-ids';
import { getRegionalSiteTerms, siteClassDefinition } from '../content/facility-regions';
import type { SiteClassId } from '../content/industry/world-regions';
import { RESOURCE_SCALE } from '../contracts/types';
import type { ComputePool, GameContent, GameState, HardwareDefinition, HardwareRack, StaffGrant, WorkCategory } from '../contracts/types';
import type { ChipDesign, ModelFit, WorkloadCompatibility } from '../contracts/wave4-hardware';
import { CHIP_FIT_RULES, CONTEXT_MEMORY_PER_CU, EXPERT_FIT_BPS, PRECISION_FIT_BPS } from '../content/industry/chip-fit';
import { CHIP_RULES, chipDesignValues, chipNativeExperts, chipNativePrecision } from '../content/wave4-hardware';
import { chipLicenseCoversBatch } from './industry-licensing';
import type { FacilityWorkRequest } from '../contracts/wave28-facilities';
import { checkedAdd, formatUnits, mulDiv, toUnits } from '../core/math';
import { getWorkforce } from './workforce';
import { fabPowerUnitsAtSite } from './industry-fab-capacity';
import { getRackOnlineCU, isAssetOfflineForOverhaul } from './industry-reliability';
import { getActiveFacilityRetrofitEffects } from './facility-retrofits';
import { facilityPoolSpecialization, getFacilitySpecializationAtWeek } from './facility-specialization';
import { eraOperationsModifiers, poolsLinked } from './era-technology-effects';

export const GENERAL_CLOUD_POOL = 'general-cloud';
const installed = (rack: HardwareRack) => rack.status === 'installed' || rack.status === 'parked';

export function infrastructureOperationsId(companyId: string): string { return `infrastructure:${companyId}:operations`; }

export function getSiteOperatingStaff(installedCU: number, content: GameContent, siteClass?: SiteClassId): number {
  const { siteBaseStaff, siteStaffPer16CU } = content.infrastructure;
  const standard = checkedAdd(siteBaseStaff, mulDiv(installedCU, siteStaffPer16CU, 16 * RESOURCE_SCALE));
  return mulDiv(standard, siteClassDefinition(siteClass).siteStaffBps, 10_000);
}

export function getResourceCoverage(available: number, demand: number): number {
  return demand ? Math.min(RESOURCE_SCALE, mulDiv(available, RESOURCE_SCALE, demand)) : RESOURCE_SCALE;
}

/** The useful capacity the rack was bought with. A later change to the rack or hardware
 * tables applies only to racks bought after it. */
export function getRackCapacity(rack: HardwareRack, _content?: GameContent): number {
  return rack.usableCU;
}

/** The rack space a rack occupies at a site, fixed at purchase. A standard rack fills its
 * whole capacity; a custom rack fills the footprint its production batch attempted, even
 * when its yield gives fewer useful CU. */
export function getRackFootprintCU(state: Readonly<GameState>, rack: HardwareRack): number {
  const batch = rack.chipBatchId ? state.slices.compute.chipBatches?.[rack.chipBatchId] : undefined;
  return batch && batch.racks > 0 ? Math.floor(batch.attemptedCU / batch.racks) : rack.usableCU;
}

/** Custom profiles are derived from the paid, qualified design rather than editable rack stats. */
export function getRackHardware(state: Readonly<GameState>, rack: HardwareRack, content: GameContent = CONTENT): HardwareDefinition {
  if (!rack.chipDesignId) {
    const standard = standardHardware(content, rack.hardwareId);
    if (!standard) throw new Error('Rack hardware is missing from content.');
    return standard;
  }
  const design = state.slices.compute.chipDesigns?.[rack.chipDesignId];
  const originalOwner = state.slices.compute.rivalRackSales?.[rack.id]?.sellerId ?? rack.companyId;
  const batch = rack.chipBatchId ? state.slices.compute.chipBatches?.[rack.chipBatchId] : undefined;
  if (!design || design.status !== 'validated' || (design.companyId !== originalOwner
    && (!batch || batch.companyId !== originalOwner || !chipLicenseCoversBatch(state, batch, design)))) throw new Error('Custom rack has no qualified owned or licensed chip design.');
  const values = chipDesignValues(design);
  return { id: rack.hardwareId, name: design.name, purchaseCentsPerCU: values.purchaseCentsPerCU,
    cloudCentsPerCUWeek: 0, variableCentsPerCUw: values.variableCentsPerCUw,
    memoryMUPerCU: values.memoryMUPerCU, trainingMultiplier: values.trainingBps / 10_000,
    servingMultiplier: values.servingBps / 10_000, powerPerCU: values.powerPerCU };
}

export function hasFastFabric(state: Readonly<GameState>, companyId: string, location: string): boolean {
  return Object.values(state.slices.compute.fabricProjects ?? {}).some(project => project.companyId === companyId
    && project.location === location && project.status === 'active');
}

export function poolSupportsWorkloadKind(pool: ComputePool, request: WorkloadCompatibility & { category?: WorkCategory }): boolean {
  const architecture = request.modelArchitecture ?? 'dense';
  const workload = request.workloadKind ?? (request.category === 'serving' ? 'inference' : 'general');
  if ((request.requiresFastFabric || architecture === 'sparse') && !pool.fastFabric) return false;
  if (pool.architectures && !pool.architectures.includes(architecture)) return false;
  return !pool.workloads || pool.workloads.includes(workload);
}

type ChipFitProfile = Pick<ComputePool, 'chipPrecision' | 'chipExperts' | 'chipMemoryMUPerCU'>;

/** Explicitly specialized designs use fit. Earlier chip specifications and generic designs retain 1:1 placement. */
export function chipFitProfile(design: ChipDesign): ChipFitProfile {
  if (design.spec.precision === undefined && design.spec.experts === undefined) return {};
  return { chipPrecision: chipNativePrecision(design.spec), chipExperts: chipNativeExperts(design.spec),
    chipMemoryMUPerCU: chipDesignValues(design).memoryMUPerCU };
}

function singleModelChipFit(pool: ChipFitProfile, fit: ModelFit | undefined) {
  if (pool.chipPrecision === undefined) return { fitBps: 10_000, precisionBps: 10_000, contextBps: 10_000, expertsBps: 10_000, weakest: null } as const;
  const precisionBps = PRECISION_FIT_BPS[pool.chipPrecision][fit?.precision ?? 'full'];
  const contextBps = Math.min(10_000, mulDiv(pool.chipMemoryMUPerCU!, 10_000, CONTEXT_MEMORY_PER_CU[fit?.context ?? 'standard']));
  const expertsBps = EXPERT_FIT_BPS[pool.chipExperts!][fit?.experts ?? 0];
  const fitBps = mulDiv(mulDiv(precisionBps, contextBps, 10_000), expertsBps, 10_000);
  const lowest = Math.min(precisionBps, contextBps, expertsBps);
  const weakest = lowest === 10_000 ? null : lowest === precisionBps ? 'precision' : lowest === contextBps ? 'context' : 'experts';
  return { fitBps, precisionBps, contextBps, expertsBps, weakest } as const;
}

type WorkloadFit = Pick<WorkloadCompatibility, 'modelFit' | 'secondaryModelFit'>;
export function chipFitDetails(pool: ChipFitProfile, request: WorkloadFit) {
  const primary = singleModelChipFit(pool, request.modelFit);
  if (!request.secondaryModelFit || pool.chipPrecision === undefined) return primary;
  const secondary = singleModelChipFit(pool, request.secondaryModelFit);
  return secondary.fitBps < primary.fitBps ? secondary : primary;
}

export function chipFitBps(pool: ChipFitProfile, request: WorkloadFit): number {
  return chipFitDetails(pool, request).fitBps;
}

export function poolSupportsWorkload(pool: ComputePool, request: WorkloadCompatibility & { category?: WorkCategory }): boolean {
  return poolSupportsWorkloadKind(pool, request) && (pool.chipPrecision === undefined || chipFitBps(pool, request) >= CHIP_FIT_RULES.minimumFitBps);
}

export function getCompatibleComputePools(state: Readonly<GameState>, companyId: string,
  request: WorkloadCompatibility & { category?: WorkCategory }, content: GameContent = CONTENT, staffGrants?: readonly StaffGrant[]): ComputePool[] {
  return getComputePools(state, companyId, content, staffGrants).filter(pool => poolSupportsWorkload(pool, request));
}

export function getInstalledOwnedCU(state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT): number {
  return Object.values(state.slices.compute.racks).filter(rack => rack.companyId === companyId && installed(rack))
    .reduce((total, rack) => checkedAdd(total, getRackCapacity(rack, content)), 0);
}

export function getInfrastructureOperatingStaff(state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT): number {
  const c = content.infrastructure;
  const racks = Object.values(state.slices.compute.racks).filter(rack => rack.companyId === companyId && installed(rack));
  let required = racks.filter(rack => rack.location === 'colocation').length * c.colocationStaffPerRack;
  for (const site of Object.values(state.slices.compute.facilities)) {
    if (site.companyId !== companyId || site.status !== 'active') continue;
    const siteCU = racks.filter(rack => rack.location === site.id).reduce((sum, rack) => checkedAdd(sum, getRackCapacity(rack, content)), 0);
    required = checkedAdd(required, getSiteOperatingStaff(siteCU, content, site.siteClass));
  }
  for (const fabric of Object.values(state.slices.compute.fabricProjects ?? {})) {
    if (fabric.companyId === companyId && fabric.status === 'active') required = checkedAdd(required, CHIP_RULES.fabricOperatingStaff);
  }
  required = checkedAdd(required, getActiveFacilityRetrofitEffects(state, companyId).operatingStaff);
  return required;
}

function operatingCoverage(state: Readonly<GameState>, companyId: string, content: GameContent, staffGrants?: readonly StaffGrant[]): number {
  const required = getInfrastructureOperatingStaff(state, companyId, content);
  if (!required) return RESOURCE_SCALE;
  const available = staffGrants === undefined
    ? getWorkforce(state, companyId).capacity.infrastructure
    : staffGrants.find(grant => grant.requestId === infrastructureOperationsId(companyId))?.grants
      .find(grant => grant.role === 'infrastructure')?.staffWeeks ?? 0;
  return getResourceCoverage(available, required);
}

/** Power/cooling apply to nonparked racks, independently of staff coverage. */
export function getSiteEnvelope(state: Readonly<GameState>, facilityId: string, content: GameContent = CONTENT) {
  const racks = Object.values(state.slices.compute.racks).filter(rack => rack.location === facilityId && rack.status === 'installed'
    && !isAssetOfflineForOverhaul(state, `rack:${rack.id}`));
  const coolingDemand = racks.reduce((sum, rack) => {
    const hardware = getRackHardware(state, rack, content);
    return checkedAdd(sum, mulDiv(getRackCapacity(rack, content), toUnits(hardware.powerPerCU), RESOURCE_SCALE));
  }, 0);
  const powerDemand = checkedAdd(coolingDemand, fabPowerUnitsAtSite(state, facilityId));
  const site = state.slices.compute.facilities[facilityId], companyId = site?.companyId;
  const terms = getRegionalSiteTerms(content.infrastructure, site?.region, site?.siteClass);
  const extensions = companyId ? getActiveFacilityRetrofitEffects(state, companyId, facilityId) : null;
  // Era operations research raises the owner's site envelopes; companies without it keep the regional terms.
  const research = companyId ? eraOperationsModifiers(state, companyId, state.week, content) : null;
  const powerLimit = mulDiv(Math.max(terms.powerUnits, extensions?.powerUnits ?? 0), research?.sitePowerBps ?? 10_000, 10_000);
  const coolingLimit = mulDiv(Math.max(terms.coolingUnits, extensions?.coolingUnits ?? 0), research?.siteCoolingBps ?? 10_000, 10_000);
  const powerCoverage = getResourceCoverage(powerLimit, powerDemand);
  const coolingCoverage = getResourceCoverage(coolingLimit, coolingDemand);
  return { powerDemand, coolingDemand, powerLimit, coolingLimit, powerCoverage, coolingCoverage };
}

/** Names the lowest coverage. Ties favor power, then cooling, then staff. */
export function bindingLimitMessage(staffCoverage: number, powerCoverage: number, coolingCoverage: number, capacityCU: number, maintenanceAvailabilityBps = 10_000): string {
  const maintenanceCoverage = mulDiv(maintenanceAvailabilityBps, RESOURCE_SCALE, 10_000);
  const tightest = Math.min(staffCoverage, powerCoverage, coolingCoverage, maintenanceCoverage);
  if (tightest >= RESOURCE_SCALE) return '';
  if (powerCoverage === tightest) return 'The site power envelope limits active capacity. Park equipment or use another site.';
  if (coolingCoverage === tightest) return 'The site cooling envelope limits active capacity. Park equipment or use another site.';
  if (staffCoverage === tightest) return `Infrastructure staff coverage limits this pool to ${formatUnits(capacityCU)} CU.`;
  return `Paid overhauls limit this pool to ${formatUnits(capacityCU)} CU.`;
}

/** A job must fit one connected pool; cloud, sites and hardware classes do not lend memory to each other,
 * except owned pools behind fast fabric once the company has researched linked memory pools. */
export function getComputePools(
  state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT,
  staffGrants?: readonly StaffGrant[],
): ComputePool[] {
  const fleet = state.slices.compute.fleets[companyId];
  if (!fleet) return [];
  const general = content.hardware.find(item => item.id === 'general')!;
  const pools: ComputePool[] = [{
    id: GENERAL_CLOUD_POOL, companyId, name: 'General cloud', ownership: 'cloud', location: 'cloud', hardwareId: 'general',
    nominalCU: fleet.cloudCU, capacityCU: fleet.cloudCU,
    memoryMU: mulDiv(fleet.cloudCU, general.memoryMUPerCU, RESOURCE_SCALE),
    rackCount: 1, singleRackCU: fleet.cloudCU, singleRackMemoryMU: mulDiv(fleet.cloudCU, general.memoryMUPerCU, RESOURCE_SCALE),
    trainingBps:companyId===state.playerCompanyId&&has(state.slices.products.expansion,'cluster',state.week)?12500:10000, servingBps: 10_000, variableCentsPerCUw: 0,
    staffCoverageBps: 10_000, powerCoverageBps: 10_000, coolingCoverageBps: 10_000,
    bottleneck: fleet.cloudCU ? '' : 'No general cloud capacity is reserved.',
  }];
  const groups = new Map<string, HardwareRack[]>();
  for (const rack of Object.values(state.slices.compute.racks).sort((a, b) => a.id.localeCompare(b.id))) {
    if (rack.companyId !== companyId || !installed(rack)) continue;
    const id = `owned:${rack.location}:${rack.hardwareId}`;
    const group = groups.get(id) ?? []; group.push(rack); groups.set(id, group);
  }
  const staffCoverage = operatingCoverage(state, companyId, content, staffGrants);
  for (const [id, racks] of groups) {
    const first = racks[0];
    const hardware = getRackHardware(state, first, content);
    const chip = first.chipDesignId ? state.slices.compute.chipDesigns?.[first.chipDesignId] : undefined;
    const site = first.location === 'colocation' ? undefined : state.slices.compute.facilities[first.location];
    const commissioned = first.location === 'colocation' || site?.status === 'active';
    const specialization = site && commissioned ? getFacilitySpecializationAtWeek(state, site.id) : null;
    const installedRacks = racks.filter(rack => rack.status === 'installed');
    const live = installedRacks.map(rack => ({ rack, onlineCU: getRackOnlineCU(state, rack) })).filter(entry => entry.onlineCU > 0);
    const liveRacks = live.length;
    const envelope = site ? getSiteEnvelope(state, site.id, content)
      : { powerCoverage: RESOURCE_SCALE, coolingCoverage: RESOURCE_SCALE };
    const siteCoverage = Math.min(envelope.powerCoverage, envelope.coolingCoverage);
    const availability = commissioned ? mulDiv(siteCoverage, staffCoverage, RESOURCE_SCALE) : 0;
    // Capacity and memory come from what each rack was bought with, not today's tables.
    const installedCU = installedRacks.reduce((sum, rack) => checkedAdd(sum, getRackCapacity(rack)), 0);
    const liveCU = live.reduce((sum, entry) => checkedAdd(sum, entry.onlineCU), 0);
    const liveMemoryMU = live.reduce((sum, entry) => checkedAdd(sum, entry.rack.memoryMU), 0);
    const largestRackCU = Math.max(0, ...live.map(entry => entry.onlineCU));
    const maintenanceAvailabilityBps = installedCU ? mulDiv(liveCU, 10000, installedCU) : 10000;
    const capacityCU = mulDiv(liveCU, availability, RESOURCE_SCALE);
    const memoryMU = liveCU ? mulDiv(capacityCU, liveMemoryMU, liveCU) : 0;
    const singleRackMemoryMU = Math.max(0, ...live.map(({ rack }) => rack.usableCU
      ? mulDiv(mulDiv(rack.usableCU, availability, RESOURCE_SCALE), rack.memoryMU, rack.usableCU) : 0));
    const bottleneck = !commissioned ? 'Waiting for site commissioning.'
      : !installedRacks.length ? 'All racks in this pool are parked; installed upkeep continues.'
        : !liveRacks ? 'All installed racks in this pool are offline for overhaul.'
          : bindingLimitMessage(staffCoverage, envelope.powerCoverage, envelope.coolingCoverage, capacityCU, maintenanceAvailabilityBps);
    pools.push({
      id, companyId, name: `${hardware.name} · ${site?.name ?? 'Colocation'}`, ownership: 'owned', location: first.location, hardwareId: first.hardwareId,
      nominalCU: racks.reduce((sum, rack) => checkedAdd(sum, getRackCapacity(rack)), 0), capacityCU, memoryMU, rackCount: liveRacks,
      singleRackCU: liveRacks ? mulDiv(largestRackCU, availability, RESOURCE_SCALE) : 0,
      singleRackMemoryMU: liveRacks ? singleRackMemoryMU : 0,
      trainingBps: Math.round(hardware.trainingMultiplier * 10_000), servingBps: Math.round(hardware.servingMultiplier * 10_000),
      variableCentsPerCUw: hardware.variableCentsPerCUw,
      staffCoverageBps: mulDiv(staffCoverage, 10_000, RESOURCE_SCALE),
      powerCoverageBps: mulDiv(envelope.powerCoverage, 10_000, RESOURCE_SCALE), coolingCoverageBps: mulDiv(envelope.coolingCoverage, 10_000, RESOURCE_SCALE),
      bottleneck,
      ...(maintenanceAvailabilityBps < 10000 ? { conditionPerformanceBps: maintenanceAvailabilityBps } : {}),
      ...(hasFastFabric(state, companyId, first.location) ? { fastFabric: true, ...fabricBonus(state, companyId, content) } : {}),
      ...(chip ? { architectures: [chip.spec.architecture], workloads: [chip.spec.target], ...chipFitProfile(chip) } : {}),
      ...(specialization ? { specialization: facilityPoolSpecialization(specialization) } : {}),
    });
  }
  const fabric = pools.filter(pool => pool.ownership === 'owned' && pool.fastFabric && pool.memoryMU > 0);
  if (fabric.length > 1 && poolsLinked(state, companyId, state.week, content)) {
    const total = fabric.reduce((sum, pool) => checkedAdd(sum, pool.memoryMU), 0);
    for (const pool of fabric) pool.linkedMemoryMU = total - pool.memoryMU;
  }
  return pools;
}

/** The memory a job hosted in this pool can draw on: the pool's own and, for work other than
 * serving, what its linked pools hold. */
export function poolWorkMemoryMU(pool: ComputePool, category: WorkCategory = 'development'): number {
  return category === 'serving' ? pool.memoryMU : checkedAdd(pool.memoryMU, pool.linkedMemoryMU ?? 0);
}

function fabricBonus(state: Readonly<GameState>, companyId: string, content: GameContent) {
  const { fabricDeltaBps } = eraOperationsModifiers(state, companyId, state.week, content);
  return fabricDeltaBps > 0 ? { fabricBonusBps: fabricDeltaBps } : {};
}

export function usesCrossRackTraining(pool: ComputePool, category: WorkCategory, physicalCUw: number, memoryMU: number): boolean {
  // A workspace larger than a linked pool borrows memory from the others, so it always runs across the fabric.
  return pool.ownership === 'owned' && category !== 'serving'
    && ((pool.rackCount > 1 && (physicalCUw > pool.singleRackCU || memoryMU > pool.singleRackMemoryMU))
      || (pool.linkedMemoryMU !== undefined && memoryMU > pool.memoryMU));
}

export function getPoolMultiplierBps(pool: ComputePool, category: WorkCategory, crossRack: boolean, content: GameContent = CONTENT, workloadKind?: WorkloadCompatibility['workloadKind']): number {
  // Standard GPUs retain their original category conversion. A custom inference
  // chip may also execute an evaluation call charged to development allocation.
  const inference = pool.workloads ? workloadKind === 'inference' || (!workloadKind && category === 'serving') : category === 'serving';
  const hardware = inference ? pool.servingBps : pool.trainingBps;
  const ordinary = crossRack && category !== 'serving' && pool.ownership === 'owned' && !(pool.workloads && inference)
    ? mulDiv(hardware, pool.fastFabric ? Math.min(10_000, CHIP_RULES.fabricCrossRackBps + (pool.fabricBonusBps ?? 0)) : content.infrastructure.crossRackTrainingBps, 10_000) : hardware;
  return crossRack && category !== 'serving' && pool.ownership === 'owned' && workloadKind === 'training'
    && (!pool.workloads || pool.workloads.includes('training')) && pool.specialization?.profile === 'training'
    ? mulDiv(ordinary, pool.specialization.crossRackTrainingBps, 10_000) : ordinary;
}

export function applyChipFitToMultiplier(multiplierBps: number, fitBps: number | undefined): number {
  return fitBps === undefined ? multiplierBps : mulDiv(multiplierBps, fitBps, 10_000);
}

export function workloadPoolMultiplierBps(pool: ComputePool, request: WorkloadCompatibility & { category: WorkCategory }, crossRack: boolean, content: GameContent = CONTENT): number {
  return applyChipFitToMultiplier(getPoolMultiplierBps(pool, request.category, crossRack, content, request.workloadKind),
    pool.chipPrecision === undefined ? undefined : chipFitBps(pool, request));
}

/** Explicit training keeps its physical identity even if a caller uses another
 * allocation category. Inference includes ordinary serving and paid inference
 * work charged to development/research; other work receives neither benefit. */
export function facilityWorkClass(request: FacilityWorkRequest): 'serving' | 'training' | 'general' {
  return request.workloadKind === 'training' ? 'training'
    : request.category === 'serving' || request.workloadKind === 'inference' ? 'serving' : 'general';
}

export function getPoolWorkCapacityCU(pool: ComputePool, request: FacilityWorkRequest): number {
  if (pool.ownership !== 'owned' || !pool.specialization) return pool.capacityCU;
  const kind = facilityWorkClass(request), factor = kind === 'training' ? pool.specialization.trainingCapacityBps
    : kind === 'serving' ? pool.specialization.servingCapacityBps : 10000;
  return mulDiv(pool.capacityCU, factor, 10000);
}

export function getPoolWorkCostRate(pool: ComputePool, request: FacilityWorkRequest): number {
  return pool.ownership === 'owned' && pool.specialization && facilityWorkClass(request) === 'serving'
    ? mulDiv(pool.variableCentsPerCUw, pool.specialization.servingVariableCostBps, 10000) : pool.variableCentsPerCUw;
}

function historicalOwnedLocation(poolId: string, hardwareId: string): string | null {
  if (!poolId.startsWith('owned:')) return null;
  const suffix = ':' + hardwareId;
  if (!poolId.endsWith(suffix) || poolId.length <= 'owned:'.length + suffix.length) throw new Error('Owned pool and captured hardware identity disagree.');
  return poolId.slice('owned:'.length, -suffix.length);
}

export function getHistoricalPoolWorkCostRate(state: Readonly<GameState>, poolId: string, hardwareId: string, week: number,
  baseRateCentsPerCUw: number, request: FacilityWorkRequest): number {
  const location = historicalOwnedLocation(poolId, hardwareId), profile = location ? getFacilitySpecializationAtWeek(state, location, week) : null;
  return profile && facilityWorkClass(request) === 'serving'
    ? mulDiv(baseRateCentsPerCUw, facilityPoolSpecialization(profile).servingVariableCostBps, 10000) : baseRateCentsPerCUw;
}

/** baseMultiplierBps already includes the ordinary hardware and fabric cost. */
export function getHistoricalPoolTrainingMultiplier(state: Readonly<GameState>, poolId: string, hardwareId: string, week: number,
  baseMultiplierBps: number, crossRack: boolean, request: FacilityWorkRequest): number {
  const location = historicalOwnedLocation(poolId, hardwareId), profile = location ? getFacilitySpecializationAtWeek(state, location, week) : null;
  return crossRack && request.category !== 'serving' && facilityWorkClass(request) === 'training' && profile?.profile === 'training'
    ? mulDiv(baseMultiplierBps, facilityPoolSpecialization(profile).crossRackTrainingBps, 10000) : baseMultiplierBps;
}

/** Fixed owned costs only; cloud reservation and payroll are separate company costs. */
export function getInfrastructureBaseCost(state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT): number {
  const c = content.infrastructure;
  let cost = 0;
  for (const rack of Object.values(state.slices.compute.racks)) {
    if (rack.companyId !== companyId || !installed(rack)) continue;
    cost = checkedAdd(cost, rack.location === 'colocation' ? c.colocationCentsPerRackWeek
      : mulDiv(getRackCapacity(rack, content), c.ownedMaintenanceCentsPerCUWeek, RESOURCE_SCALE));
  }
  for (const fabric of Object.values(state.slices.compute.fabricProjects ?? {})) {
    if (fabric.companyId === companyId && fabric.status === 'active') cost = checkedAdd(cost, CHIP_RULES.fabricFixedCentsPerWeek);
  }
  for (const site of Object.values(state.slices.compute.facilities)) {
    if (site.companyId === companyId && site.status === 'active') cost = checkedAdd(cost, getRegionalSiteTerms(c, site.region, site.siteClass).fixedCentsPerWeek);
  }
  cost = checkedAdd(cost, getActiveFacilityRetrofitEffects(state, companyId).weeklyCents);
  return cost;
}

export function synchronizeFleetCapacity(state: Readonly<GameState>, companyId: string, content: GameContent, staffGrants?: readonly StaffGrant[]) {
  const pools = getComputePools(state, companyId, content, staffGrants);
  return { ownedCU: getInstalledOwnedCU(state, companyId, content), memoryMU: pools.reduce((sum, pool) => checkedAdd(sum, pool.memoryMU), 0) };
}

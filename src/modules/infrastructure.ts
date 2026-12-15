import { newSiteBuild, sitePlanSummary, siteRackProgress } from './site-build';
import { formatWorkPoints } from './workforce-points';
import { CONTENT } from '../content/catalog';
import { FACILITY_REGIONS, getRegionalConstructionStages, getRegionalSiteTerms, isFacilityRegion, regionalEnergyTerms, siteClassDefinition } from '../content/facility-regions';
import { INDUSTRY_SITE_LIMITS } from '../content/industry/world-regions';
import type { SiteClassId } from '../content/industry/world-regions';
import { CHIP_RULES } from '../content/wave4-hardware';
import type { MaterialRequest } from '../contracts/supply';
import { RESOURCE_SCALE } from '../contracts/types';
import type {
  CommandQuote, ComputeSlice, DomainResult, GameCommand, GameContent, GameState,
  HardwareRack, LedgerFact, ModuleContext, Rejection, WorkRequest,
} from '../contracts/types';
import type { FacilityProject, FacilityRegionId } from '../contracts/wave2-infrastructure';
import { checkedAdd, formatMoney, formatUnits, mulDiv, toUnits } from '../core/math';
import {
  getComputePools, getInfrastructureBaseCost, getInfrastructureOperatingStaff, getInstalledOwnedCU,
  getRackCapacity, getRackHardware, getResourceCoverage, getSiteEnvelope, getSiteOperatingStaff, hasFastFabric, infrastructureOperationsId, synchronizeFleetCapacity,
} from './compute-pools';
import { getAvailableRoleCapacity, getWorkforce } from './workforce';
import { activeRackRelocation, committedRackSlotsCU } from './rack-relocation';
import { committedCompanyRackCount } from './industry-fab-capacity';
import { getActiveFacilityRetrofitEffects } from './facility-retrofits';
import { hasResearch } from './research';
import { constructionKitCount, constructionMaterialLabel, materialDiscountCents } from './construction-materials';
import { companyMaterialStock, orderMaterialsSummary, planOrderMaterials, supplyActiveSinceWeek } from './industry-supply';

export { getComputePools, getInfrastructureBaseCost } from './compute-pools';
export const INFRASTRUCTURE_COMMANDS = ['order_rack', 'install_rack', 'set_rack_parked', 'start_facility', 'set_site_automation', 'fund_facility_stage', 'set_facility_paused'] as const;
export function canBuildRegionalFacility(state: Readonly<GameState>, companyId = state.playerCompanyId): boolean {
  return Object.values(state.slices.compute.facilities).some(site => site.companyId === companyId && site.status === 'active');
}

/** Estimate the on-site portion using the same coverage rules as installed hardware. */
export function getRegionalFacilityForecast(state: Readonly<GameState>, region: FacilityRegionId | undefined, hardwareId: string, rackCount: number,
  content: GameContent = CONTENT, siteClass?: SiteClassId, includeMaterials = true) {
  const c = content.infrastructure, terms = getRegionalSiteTerms(c, region, siteClass);
  const hardware = content.hardware.find(item => item.id === hardwareId) ?? content.hardware[0];
  const nominalCU = Math.min(c.siteSlotsCU * siteClassDefinition(siteClass).slotsMultiplier, rackCount * c.rackCU);
  const utilityDemand = mulDiv(nominalCU, toUnits(hardware.powerPerCU), RESOURCE_SCALE);
  const requiredStaff = getSiteOperatingStaff(nominalCU, content, siteClass);
  const totalStaff = checkedAdd(getInfrastructureOperatingStaff(state, state.playerCompanyId, content), requiredStaff);
  const availableStaff = getAvailableRoleCapacity(state, state.playerCompanyId, 'infrastructure', state.week + 1);
  const utilityCoverage = Math.min(getResourceCoverage(terms.powerUnits, utilityDemand), getResourceCoverage(terms.coolingUnits, utilityDemand));
  const staffCoverage = getResourceCoverage(availableStaff, totalStaff);
  const usableCU = mulDiv(nominalCU, mulDiv(utilityCoverage, staffCoverage, RESOURCE_SCALE), RESOURCE_SCALE);
  const stages = getRegionalConstructionStages(c, region, siteClass);
  const constructionCents = stages.reduce((total, stage) => total + stage.costCents, 0);
  const materials = facilityMaterialClaim(state, state.playerCompanyId, region, constructionCents, state.week + 1);
  const materialsPlan = facilityMaterialsPlan(state, state.playerCompanyId, region, stages, includeMaterials, state.week + 1);
  // Shown as the optional discount; construction never waits for kits.
  return { ...terms, usableCU, requiredStaff, utilityDemand,
    memoryMU: mulDiv(usableCU, hardware.memoryMUPerCU, RESOURCE_SCALE),
    constructionCents, ...(materials ? { materials } : {}), ...(materialsPlan ? { materialsPlan } : {}),
    constructionWeeks: stages.reduce((total, stage) => total + stage.elapsedWeeks, 0) };
}
const reject = (code: Rejection['code'], message: string): Rejection => ({ code, message });
const installed = (rack: HardwareRack) => rack.status === 'installed' || rack.status === 'parked';
const rackWorkId = (id: string) => `${id}:installation`;
const siteWorkId = (id: string) => `${id}:construction`;
const facilityMaterialsId = (id: string) => 'facility-materials:' + id;

function facilityMaterialClaim(state: Readonly<GameState>, companyId: string, region: FacilityRegionId | undefined, feeCents: number, week: number): FacilityProject['materials'] {
  if (supplyActiveSinceWeek(state, companyId, week) === null) return undefined;
  return { region: regionalEnergyTerms(region).worldRegion, kits: constructionKitCount(feeCents), grantedWeek: null, purchase: null };
}

/** Kits are optional: stock first, then, when the order includes materials, the market shortfall if it saves money. */
function facilityMaterialsPlan(state: Readonly<GameState>, companyId: string, region: FacilityRegionId | undefined,
  stages: readonly { costCents: number }[], include: boolean, week: number) {
  const total = stages.reduce((sum, stage) => sum + stage.costCents, 0);
  const claim = facilityMaterialClaim(state, companyId, region, total, week);
  return claim && planOrderMaterials(state, { companyId, region: claim.region, kind: 'kits', quantity: claim.kits, week, include,
    withoutCents: total, discountCents: facilityKitDiscountCents(stages, claim.kits) });
}

/** The claim a new site saves: only when its kits are covered, with the shortfall the order may buy. */
function orderedFacilityClaim(state: Readonly<GameState>, companyId: string, region: FacilityRegionId | undefined,
  stages: readonly { costCents: number }[], include: boolean, week: number): FacilityProject['materials'] {
  const plan = facilityMaterialsPlan(state, companyId, region, stages, include, week);
  if (!plan?.used) return undefined;
  return { region: plan.region, kits: plan.quantity, grantedWeek: null, purchase: plan.bought ? { units: plan.bought, unitCents: plan.unitCents } : null };
}

/** Kits delivered to a site lower the price of its last stage, which is always unfunded when they arrive. */
function facilityKitDiscountCents(stages: readonly { costCents: number }[], kits: number): number {
  return materialDiscountCents('kits', kits, stages[stages.length - 1].costCents);
}


function awaitingFacilityMaterials(site: FacilityProject) {
  return site.status === 'building' && !site.paused && site.stages[site.stageIndex]?.paidCents > 0 && site.materials?.grantedWeek === null;
}

export function getWaitingFacilityMaterialClaim(state: Readonly<GameState>, companyId = state.playerCompanyId) {
  const site = Object.values(state.slices.compute.facilities).filter(site => site.companyId === companyId && awaitingFacilityMaterials(site))
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!site?.materials) return undefined;
  const { region, kits } = site.materials;
  return { siteId: site.id, siteName: site.name, region, kits, stock: companyMaterialStock(state, companyId, region, 'kits') };
}

export function facilityMaterialRequests(state: Readonly<GameState>): MaterialRequest[] {
  return Object.values(state.slices.compute.facilities).filter(awaitingFacilityMaterials).map(site => ({
    id: facilityMaterialsId(site.id), companyId: site.companyId, consumerId: site.id, region: site.materials!.region,
    kind: 'kits', quantity: site.materials!.kits, priority: 10,
  }));
}

function own<T>(records: Record<string, T>, id: unknown): T | undefined {
  return typeof id === 'string' && Object.hasOwn(records, id) ? records[id] : undefined;
}
function matchingQueued(state: Readonly<GameState>, command: GameCommand, predicate: (other: GameCommand) => boolean) {
  return state.queuedCommands.filter(other => other.id !== command.id && other.companyId === command.companyId && predicate(other));
}
// Closed cost reports are immutable. Infrastructure only writes current assets.
function infrastructureCopy(compute:ComputeSlice):ComputeSlice {
  const {costReports,...assets}=compute;
  return {...structuredClone(assets),...(costReports?{costReports}:{})};
}
function computeState(state: Readonly<GameState>, compute: ComputeSlice): Readonly<GameState> {
  return { ...state, slices: { ...state.slices, compute } };
}
export function syncInfrastructureFleets(state: Readonly<GameState>, compute: ComputeSlice, content: GameContent): void {
  const snapshot = computeState(state, compute);
  for (const fleet of Object.values(compute.fleets)) Object.assign(fleet, synchronizeFleetCapacity(snapshot, fleet.companyId, content));
}

export function validateInfrastructureCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const p = command.payload, c = content.infrastructure;
  if (p.kind === 'order_rack') {
    if (!content.hardware.some(item => item.id === p.hardwareId)) {
      return reject('NOT_READY', 'Choose a listed standard rack. Order custom silicon through a qualified chip design.');
    }
    const site = own(state.slices.compute.facilities, p.location);
    if (p.location !== 'colocation' && (!site || site.companyId !== command.companyId)) return reject('NOT_READY', 'Choose colocation or one of your construction sites.');
    if (committedCompanyRackCount(state, command.companyId, command.id) >= c.maxRacksPerCompany)
      return reject('CAPACITY_EXCEEDED', 'This company has reached its rack order limit.');
    if (site) {
      // Existing racks keep the footprint they were bought with; the site keeps the space it was built with.
      const committed = committedRackSlotsCU(state, command.companyId, site.id, content, command.id);
      if (checkedAdd(committed, c.rackCU) > site.slotsCU) return reject('CAPACITY_EXCEEDED', 'All accelerator slots at this site are already installed or committed to incoming racks.');
    }
    return;
  }
  if (p.kind === 'install_rack' || p.kind === 'set_rack_parked') {
    const rack = own(state.slices.compute.racks, p.rackId);
    if (!rack || rack.companyId !== command.companyId) return reject('NOT_READY', 'Choose one of your hardware racks.');
    if (p.kind === 'install_rack') {
      if (state.slices.compute.rivalRackSales?.[rack.id]?.settled === false || matchingQueued(state, command, other => other.payload.kind === 'sell_rack_to_rival' && other.payload.rackId === rack.id).length) return reject('ALREADY_ACTIVE', 'This rack is committed to a rival sale.');
      if (rack.status !== 'inventory') return reject('NOT_READY', 'Installation begins after the rack has arrived in inventory.');
      if (matchingQueued(state, command, other => other.payload.kind === 'install_rack' && other.payload.rackId === rack.id).length) return reject('ALREADY_ACTIVE', 'Installation is already queued for this rack.');
      return;
    }
    if (typeof p.parked !== 'boolean') return reject('INVALID_COMMAND', 'Choose whether this installed rack should be parked.');
    if (activeRackRelocation(state, rack.id) || matchingQueued(state, command, other => other.payload.kind === 'start_rack_relocation' && other.payload.rackId === rack.id).length) return reject('NOT_READY', 'This rack is committed to a paid relocation. Finish commissioning before changing its operating state.');
    if (!installed(rack)) return reject('NOT_READY', 'Finish installation before parking or reactivating a rack.');
    if ((rack.status === 'parked') === p.parked) return reject('ALREADY_ACTIVE', p.parked ? 'This rack is already parked.' : 'This rack is already active.');
    return;
  }
  if (p.kind === 'set_site_automation') {
    const site = own(state.slices.compute.facilities, p.facilityId);
    if (!site || command.companyId !== state.playerCompanyId || site.companyId !== command.companyId)
      return reject('NOT_READY', 'Choose one of your owned sites.');
    if (matchingQueued(state, command, other => other.payload.kind === 'set_site_automation' && other.payload.facilityId === site.id).length)
      return reject('ALREADY_ACTIVE', 'A change to this site plan is already queued.');
    if (!p.plan) return site.autoBuild ? undefined : reject('NOT_READY', 'Auto-build is already off.');
    const progress = siteRackProgress(state, site, content);
    if (!content.hardware.some(h => h.id === p.plan?.hardwareId)) return reject('INVALID_COMMAND', 'Choose a standard rack.');
    if (p.plan.target > progress.maximum) return reject('CAPACITY_EXCEEDED', 'The target exceeds available rack space.');
    if (site.status === 'active' && progress.installed >= p.plan.target)
      return reject('NO_IMPROVEMENT', 'This site already meets the target.');
    return;
  }
  if (p.kind === 'start_facility') {
    if (p.autoBuild) {
      if (command.companyId !== state.playerCompanyId || !content.hardware.some(h => h.id === p.autoBuild?.hardwareId))
        return reject('INVALID_COMMAND', 'Choose a standard rack for your site.');
      if (p.autoBuild.target * c.rackCU > c.siteSlotsCU * siteClassDefinition(p.siteClass).slotsMultiplier)
        return reject('CAPACITY_EXCEEDED', 'The target exceeds available rack space.');
    }
    if (p.region !== undefined && !isFacilityRegion(p.region)) return reject('INVALID_COMMAND', 'Choose a candidate region from the map.');
    if ((p.region || p.siteClass === 'campus') && !canBuildRegionalFacility(state, command.companyId)) return reject('NOT_READY', 'Commission your first owned data center before expanding.');
    if (p.siteClass === 'campus' && !hasResearch(state, command.companyId, 'IND9')) return reject('NOT_READY', 'Complete Campus engineering before building a campus.');
    const existing = Object.values(state.slices.compute.facilities).filter(site => site.companyId === command.companyId);
    const queued = matchingQueued(state, command, other => other.payload.kind === 'start_facility');
    if (existing.length + queued.length >= c.maxFacilitiesPerCompany) return reject('CAPACITY_EXCEEDED', 'This company has reached the site limit.');
    if (p.region) {
      const region = regionalEnergyTerms(p.region).worldRegion;
      const reserved = existing.filter(site => regionalEnergyTerms(site.region).worldRegion === region).length
        + queued.filter(other => other.payload.kind === 'start_facility'
          && regionalEnergyTerms(other.payload.region).worldRegion === region).length;
      if (reserved >= INDUSTRY_SITE_LIMITS.maxSitesPerRegionPerCompany)
        return reject('CAPACITY_EXCEEDED', 'This company has reserved all its sites in this region.');
    }
    return;
  }
  if (p.kind === 'fund_facility_stage' || p.kind === 'set_facility_paused') {
    const site = own(state.slices.compute.facilities, p.facilityId);
    if (!site || site.companyId !== command.companyId) return reject('NOT_READY', 'Choose one of your facility projects.');
    if (site.status !== 'building') return reject('NO_IMPROVEMENT', 'Construction is complete; the site is commissioning or already operational.');
    if (p.kind === 'set_facility_paused') {
      if (typeof p.paused !== 'boolean') return reject('INVALID_COMMAND', 'Choose whether construction should be paused.');
      if (site.paused === p.paused) return reject('ALREADY_ACTIVE', p.paused ? 'Construction is already paused.' : 'Construction is already running.');
      return;
    }
    if (site.stages[site.stageIndex]?.paidCents) return reject('ALREADY_ACTIVE', 'The current construction stage is already funded.');
    if (site.stageIndex > 0 && site.stages[site.stageIndex - 1]?.completedWeek === null) return reject('NOT_READY', 'The preceding construction stage must finish first.');
    if (matchingQueued(state, command, other => other.payload.kind === 'fund_facility_stage' && other.payload.facilityId === site.id).length) return reject('ALREADY_ACTIVE', 'This stage payment is already queued.');
    return;
  }
  return reject('INVALID_COMMAND', 'This is not an infrastructure command.');
}

export function quoteInfrastructureCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): CommandQuote {
  const p = command.payload, c = content.infrastructure;
  if (p.kind === 'order_rack') {
    const hardware = content.hardware.find(item => item.id === p.hardwareId)!;
    const purchase = mulDiv(c.rackCU, hardware.purchaseCentsPerCU, RESOURCE_SCALE);
    const memory = mulDiv(c.rackCU, hardware.memoryMUPerCU, RESOURCE_SCALE);
    return { upfrontCostCents: purchase, weeklyCostDeltaCents: 0,
      summary: `Order ${formatUnits(c.rackCU)} ${hardware.name.toLowerCase()} CU / ${formatUnits(memory)} MU for ${formatMoney(purchase)}. Delivery takes ${c.deliveryWeeks} weeks, followed by ${formatWorkPoints(c.installationStaffWeeks)} Operations points of installation. Inventory supplies no compute.` };
  }
  if (p.kind === 'install_rack') {
    const rack = state.slices.compute.racks[p.rackId];
    const fixed = rack.location === 'colocation' ? c.colocationCentsPerRackWeek : mulDiv(getRackCapacity(rack, content), c.ownedMaintenanceCentsPerCUWeek, RESOURCE_SCALE);
    return { upfrontCostCents: 0, weeklyCostDeltaCents: fixed,
      summary: `Install this rack using ${formatWorkPoints(rack.requiredInstallStaff)} Operations points. Once installed, upkeep is ${formatMoney(fixed)}/week plus actual owned GPU usage; site commissioning and operating staff gate usable capacity.` };
  }
  if (p.kind === 'set_rack_parked') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: p.parked ? 'Park this rack next week. It stops supplying compute and releases power/cooling demand; installed upkeep continues.' : 'Reactivate this rack next week, subject to site power, cooling, and operating staff.' };
  if (p.kind === 'set_site_automation') {
    const site = state.slices.compute.facilities[p.facilityId];
    return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: p.plan
      ? sitePlanSummary(p.plan, content, siteRackProgress(state, site, content).committed, site.status === 'building')
      : 'Cancel the next automatic step at ' + site.name + '. Paid work and deliveries continue.' };
  }
  if (p.kind === 'start_facility') {
    const stages = getRegionalConstructionStages(c, p.region, p.siteClass), terms = getRegionalSiteTerms(c, p.region, p.siteClass);
    const total = stages.reduce((sum, stage) => sum + stage.costCents, 0);
    const weeks = stages.reduce((sum, stage) => sum + stage.elapsedWeeks, 0);
    const staff = stages.reduce((sum, stage) => sum + stage.staffWeeks, 0);
    const site = siteClassDefinition(p.siteClass);
    const slots = formatUnits(c.siteSlotsCU * site.slotsMultiplier);
    const name = p.region ? `${FACILITY_REGIONS[p.region].name} ${site.name.toLowerCase()} (${slots} CU in rack slots)` : `a ${site.name.toLowerCase()} with ${slots} CU in rack slots`;
    const materials = facilityMaterialsPlan(state, command.companyId, p.region, stages, p.includeMaterials === true, command.issuedForWeek);
    const kits = materials?.bought ? ` The kits are bought this week and take ${formatMoney(materials.discountCents)} off the final stage.` : materials?.used ? ` The kits take ${formatMoney(materials.discountCents)} off the final stage.` : '';
    return { upfrontCostCents: stages[0].costCents, weeklyCostDeltaCents: 0,
      summary: `Reserve ${name} for ${formatMoney(stages[0].costCents)} now. Six separately funded stages total ${formatMoney(total)}, ${weeks} elapsed weeks and ${formatWorkPoints(staff)} Operations points. Commissioned site overhead is ${formatMoney(terms.fixedCentsPerWeek)}/week.${p.autoBuild ? ' ' + sitePlanSummary(p.autoBuild, content) : ' Hardware is separate.'}${orderMaterialsSummary(materials)}${kits}` };
  }
  if (p.kind === 'fund_facility_stage') {
    const site = state.slices.compute.facilities[p.facilityId], stage = site.stages[site.stageIndex];
    return { upfrontCostCents: stage.costCents, weeklyCostDeltaCents: 0,
      summary: `Fund ${site.name}: ${stageName(site, site.stageIndex, c)} for ${formatMoney(stage.costCents)}. Completion needs ${stage.requiredWeeks} elapsed weeks and ${formatWorkPoints(stage.requiredStaff)} Operations points. Both meters must finish.` };
  }
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: p.kind === 'set_facility_paused' && p.paused ? 'Pause construction next week. Elapsed and staff-work progress stop together.' : 'Resume construction next week, retaining all paid stages and completed work.' };
}

/** A stage's display name. Stage terms are stored on the site; only the name comes from the table. */
function stageName(site: { region?: FacilityRegionId; siteClass?: SiteClassId }, index: number, c: GameContent['infrastructure']): string {
  return getRegionalConstructionStages(c, site.region, site.siteClass)[index]?.name ?? `Construction stage ${index + 1}`;
}

function capitalFact(command: GameCommand, state: Readonly<GameState>, sourceId: string, amountCents: number, label: string): LedgerFact {
  return { id: `capital:${command.id}`, companyId: command.companyId, week: state.week, sourceId, category: 'capital', amountCents, label, kind: 'expense' };
}

export function applyInfrastructureCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): DomainResult {
  const next = infrastructureCopy(state.slices.compute), p = command.payload, c = content.infrastructure;
  const facts: LedgerFact[] = [], schedule: NonNullable<DomainResult['schedule']> = [];
  let message = '';
  if (p.kind === 'order_rack') {
    const hardware = content.hardware.find(item => item.id === p.hardwareId)!;
    const id = `rack-${command.id}`, purchaseCents = mulDiv(c.rackCU, hardware.purchaseCentsPerCU, RESOURCE_SCALE);
    const memoryMU = mulDiv(c.rackCU, hardware.memoryMUPerCU, RESOURCE_SCALE);
    // Capacity, memory and installation work are fixed now; later table changes apply only to new racks.
    next.racks[id] = { id, companyId: command.companyId, hardwareId: p.hardwareId, location: p.location, status: 'ordered',
      orderedWeek: state.week, arrivalWeek: state.week + c.deliveryWeeks, installationStartedWeek: null, completedInstallStaff: 0, readyWeek: null, installedWeek: null,
      purchaseCents, lastBottleneck: 'Delivery is pending; this hardware supplies no capacity.',
      usableCU: c.rackCU, memoryMU, requiredInstallStaff: c.installationStaffWeeks };
    schedule.push({ id: `delivery:${command.id}`, companyId: command.companyId, dueWeek: state.week + c.deliveryWeeks, kind: 'equipment_delivery',
      targetId: id, quantityCU: c.rackCU, memoryMU });
    facts.push(capitalFact(command, state, id, purchaseCents, `${hardware.name}: eight-CU rack purchase`));
    const build = next.facilities[p.location]?.autoBuild;
    if (build?.pending === command.id) build.ordersLeft--;
    message = `${hardware.name} rack ordered. Arrival is week ${state.week + c.deliveryWeeks}.${build?.pending === command.id ? ' Auto-build will schedule installation.' : ''}`;
  } else if (p.kind === 'install_rack') {
    const rack = next.racks[p.rackId]; rack.status = 'installing'; rack.installationStartedWeek = state.week; rack.lastBottleneck = 'Waiting for infrastructure staff to install this rack.';
    delete next.fleets[command.companyId].inventory[rack.id];
    message = 'Rack installation started. Operating capacity begins after the installation boundary and any site commissioning.';
  } else if (p.kind === 'set_rack_parked') {
    const rack = next.racks[p.rackId]; rack.status = p.parked ? 'parked' : 'installed';
    rack.lastBottleneck = p.parked ? 'Parked; installed upkeep continues.' : '';
    message = p.parked ? 'Rack parked. Power and cooling demand were released; installed upkeep continues.' : 'Rack reactivated, subject to site and operating-staff limits.';
  } else if (p.kind === 'set_site_automation') {
    const site = next.facilities[p.facilityId];
    if (p.plan) site.autoBuild = newSiteBuild(p.plan, content, siteRackProgress(state, site, content).committed);
    else delete site.autoBuild;
    message = site.name + (p.plan ? ' · Auto-build enabled.' : ' · Auto-build stopped.');
  } else if (p.kind === 'start_facility') {
    const id = `facility-${command.id}`;
    const count = Object.values(next.facilities).filter(site => site.companyId === command.companyId).length;
    const stages = getRegionalConstructionStages(c, p.region, p.siteClass);
    const materials = orderedFacilityClaim(state, command.companyId, p.region, stages, p.includeMaterials === true, state.week);
    const siteLabel = p.siteClass === 'campus' ? 'Campus' : 'Site';
    const name = p.region ? `${FACILITY_REGIONS[p.region].name} · ${siteLabel} ${count + 1}` : `${siteLabel} ${count + 1}`;
    // The whole build plan is fixed at reservation: each stage's price, weeks and staff work, and the rack space.
    next.facilities[id] = { id, companyId: command.companyId, name, ...(p.region ? { region: p.region } : {}),
      ...(p.siteClass ? { siteClass: p.siteClass } : {}), ...(materials ? { materials } : {}), status: 'building', paused: false, stageIndex: 0,
      stages: stages.map((stage, i) => ({ costCents: stage.costCents, requiredWeeks: stage.elapsedWeeks, requiredStaff: stage.staffWeeks,
        paidCents: i === 0 ? stage.costCents : 0, paymentId: i === 0 ? `capital:${command.id}` : null, startedWeek: i === 0 ? state.week : null, elapsedWeeks: 0, completedStaff: 0, completedWeek: null })),
      slotsCU: c.siteSlotsCU * siteClassDefinition(p.siteClass).slotsMultiplier, startedWeek: state.week, readyWeek: null, lastBottleneck: 'Site reservation is funded; elapsed time and infrastructure work are required.' };
    facts.push(capitalFact(command, state, id, stages[0].costCents, `${name}: ${stages[0].name}`));
    if (p.autoBuild) next.facilities[id].autoBuild = newSiteBuild(p.autoBuild, content);
    message = p.autoBuild ? name + ' reserved with auto-build.' : `${next.facilities[id].name} reserved. Later stages each require a separate payment after their predecessor completes.`;
  } else if (p.kind === 'fund_facility_stage') {
    const site = next.facilities[p.facilityId], stage = site.stages[site.stageIndex], name = stageName(site, site.stageIndex, c);
    stage.paidCents = stage.costCents; stage.paymentId = `capital:${command.id}`; stage.startedWeek = state.week;
    site.lastBottleneck = `${name} is funded; waiting for elapsed time and infrastructure work.`;
    facts.push(capitalFact(command, state, site.id, stage.costCents, `${site.name}: ${name}`));
    message = `${site.name}: ${name} funded for ${formatMoney(stage.costCents)}.`;
  } else if (p.kind === 'set_facility_paused') {
    const site = next.facilities[p.facilityId]; site.paused = p.paused;
    site.lastBottleneck = p.paused ? 'Construction paused; paid work and elapsed progress are retained.' : 'Construction resumed.';
    message = `${site.name} construction ${p.paused ? 'paused' : 'resumed'}.`;
  }
  syncInfrastructureFleets(state, next, content);
  const fleet = next.fleets[command.companyId];
  fleet.occupiedMemoryMU = 0; fleet.lastReservedMemoryMU = 0; fleet.reservedCU = 0; fleet.lastGrants = []; fleet.lastBottleneck = '';
  return { updates: { compute: next }, facts, schedule, messages: [{ category: 'project', companyId: command.companyId, message }] };
}

export function infrastructureCommit(state: Readonly<GameState>, context: ModuleContext): DomainResult {
  const next = infrastructureCopy(state.slices.compute), messages: NonNullable<DomainResult['messages']> = [];
  const due = state.scheduled.filter(item => item.kind === 'equipment_delivery' && item.dueWeek === context.week);
  for (const item of due) {
    const fleet = next.fleets[item.companyId];
    if (!fleet.deliveredEquipmentIds.includes(item.targetId)) {
      fleet.inventory[item.targetId] = { cu: item.quantityCU ?? 0, memoryMU: item.memoryMU ?? 0, arrivedWeek: context.week };
      fleet.deliveredEquipmentIds.push(item.targetId);
      const rack = next.racks[item.targetId];
      if (rack) { rack.status = 'inventory'; rack.lastBottleneck = 'Delivered; start installation to turn inventory into usable hardware.'; }
      messages.push({ category: 'delivery', companyId: item.companyId, message: `Equipment ${item.targetId} arrived in inventory. It needs installation before use.` });
    }
  }
  for (const rack of Object.values(next.racks)) {
    if (rack.status === 'installing' && rack.readyWeek !== null && rack.readyWeek <= context.week) {
      rack.status = 'installed'; rack.installedWeek = context.week; rack.lastBottleneck = '';
      messages.push({ category: 'delivery', companyId: rack.companyId, message: `${getRackHardware(state, rack, context.content).name} rack installation is complete. Site and operating-staff constraints now determine usable capacity.` });
    }
  }
  for (const site of Object.values(next.facilities)) {
    if (site.status === 'commissioning' && site.readyWeek !== null && site.readyWeek <= context.week) {
      site.status = 'active'; site.lastBottleneck = '';
      messages.push({ category: 'project', companyId: site.companyId, message: `${site.name} commissioned. Fixed site costs now begin; installed hardware is still required for compute.` });
    }
  }
  syncInfrastructureFleets(state, next, context.content);
  for (const fleet of Object.values(next.fleets)) {
    fleet.occupiedMemoryMU = 0; fleet.lastReservedMemoryMU = 0; fleet.reservedCU = 0; fleet.lastGrants = []; fleet.lastBottleneck = '';
  }
  return { updates: { compute: next }, fulfilledScheduleIds: due.map(item => item.id), messages };
}

export function infrastructureRequests(state: Readonly<GameState>, content: GameContent): WorkRequest[] {
  const requests: WorkRequest[] = [];
  const request = (id: string, companyId: string, taskId: string, staffWeeks: number, priority: number): WorkRequest => ({
    id, companyId, taskId, category: 'development', normalizedWorkCUw: 0, memoryMU: 0, poolId: 'auto', priority,
    staffDemand: [{ role: 'infrastructure', staffWeeks }],
  });
  for (const companyId of Object.keys(state.slices.compute.fleets)) {
    const required = getInfrastructureOperatingStaff(state, companyId, content);
    if (required) requests.push(request(infrastructureOperationsId(companyId), companyId, 'infrastructure-operations', required, 0));
  }
  for (const rack of Object.values(state.slices.compute.racks)) {
    if (rack.status === 'installing' && rack.readyWeek === null) requests.push(request(rackWorkId(rack.id), rack.companyId, rack.id,
      Math.max(0, rack.requiredInstallStaff - rack.completedInstallStaff), 10));
  }
  for (const site of Object.values(state.slices.compute.facilities)) {
    if (site.status !== 'building' || site.paused) continue;
    const stage = site.stages[site.stageIndex];
    if (stage.paidCents) requests.push(request(siteWorkId(site.id), site.companyId, site.id, Math.max(0, stage.requiredStaff - stage.completedStaff), 15));
  }
  return requests;
}

export function advanceInfrastructure(state: Readonly<GameState>, context: ModuleContext): ComputeSlice {
  const next = infrastructureCopy(state.slices.compute), c = context.content.infrastructure;
  const staff = (id: string) => context.resources.staffGrants.find(grant => grant.requestId === id)?.grants.find(grant => grant.role === 'infrastructure')?.staffWeeks ?? 0;
  const materials = new Map(context.resources.materialGrants?.map(grant => [grant.requestId, grant.quantity]));
  for (const rack of Object.values(next.racks)) {
    if (rack.status !== 'installing' || rack.readyWeek !== null) continue;
    const progress = Math.min(rack.requiredInstallStaff - rack.completedInstallStaff, staff(rackWorkId(rack.id)));
    rack.completedInstallStaff = checkedAdd(rack.completedInstallStaff, progress);
    rack.lastBottleneck = progress ? '' : 'No infrastructure staff remain after operating coverage and earlier installations.';
  }
  for (const site of Object.values(next.facilities)) {
    if (site.status !== 'building' || site.paused) continue;
    const stage = site.stages[site.stageIndex];
    if (!stage.paidCents) { site.lastBottleneck = site.autoBuild ? 'Awaiting auto-build payment.' : `Fund ${stageName(site, site.stageIndex, c)} to continue construction.`; continue; }
    if (site.materials?.grantedWeek === null) {
      // Kits are optional: delivered kits discount the unfunded final stage; otherwise the claim lapses and work goes on.
      const last = site.stages[site.stages.length - 1];
      if (materials.get(facilityMaterialsId(site.id)) === site.materials.kits && last.paidCents === 0 && site.stages.length > 1) {
        last.costCents -= facilityKitDiscountCents(site.stages, site.materials.kits);
        site.materials.grantedWeek = context.week;
      } else delete site.materials;
    }
    stage.elapsedWeeks = Math.min(stage.requiredWeeks, stage.elapsedWeeks + 1);
    stage.completedStaff = checkedAdd(stage.completedStaff, Math.min(stage.requiredStaff - stage.completedStaff, staff(siteWorkId(site.id))));
    site.lastBottleneck = stage.completedStaff < stage.requiredStaff ? 'Construction is waiting for infrastructure staff work.'
      : stage.elapsedWeeks < stage.requiredWeeks ? 'Staff work is complete; the construction critical path still requires elapsed weeks.' : '';
  }
  return next;
}

export function resolveInfrastructure(state: Readonly<GameState>, context: ModuleContext): DomainResult {
  const next = infrastructureCopy(state.slices.compute), c = context.content.infrastructure, messages: NonNullable<DomainResult['messages']> = [];
  for (const rack of Object.values(next.racks)) {
    if (rack.status === 'installing' && rack.readyWeek === null && rack.completedInstallStaff >= rack.requiredInstallStaff) {
      rack.readyWeek = context.week + 1; rack.lastBottleneck = `Installation complete; hardware becomes installed at week ${rack.readyWeek}.`;
      messages.push({ category: 'project', companyId: rack.companyId, message: 'Rack installation work finished. The rack enters service at the next weekly boundary, subject to site commissioning and operating coverage.' });
    }
  }
  for (const site of Object.values(next.facilities)) {
    if (site.status !== 'building' || site.paused) continue;
    if (site.materials?.grantedWeek === context.week) messages.push({ category: 'project', companyId: site.companyId,
      message: `${site.name} used ${constructionMaterialLabel(site.materials.region, 'kits', site.materials.kits)}, lowering the price of its final stage.` });
    const stage = site.stages[site.stageIndex], name = stageName(site, site.stageIndex, c);
    if (stage.paidCents !== stage.costCents || stage.elapsedWeeks < stage.requiredWeeks || stage.completedStaff < stage.requiredStaff) continue;
    stage.completedWeek = context.week; site.stageIndex++;
    if (site.stageIndex === site.stages.length) {
      site.status = 'commissioning'; site.readyWeek = context.week + 1; site.lastBottleneck = 'Acceptance complete; commissioning occurs at the next weekly boundary.';
    } else site.lastBottleneck = site.autoBuild ? 'Awaiting auto-build payment.' : `Fund ${stageName(site, site.stageIndex, c)} to begin the next stage.`;
    messages.push({ category: 'project', companyId: site.companyId, message: `${site.name}: ${name} complete. ${site.lastBottleneck}` });
  }
  return { updates: { compute: next }, messages };
}

/** Stable, presentation-ready infrastructure view; all price formulas stay in this module. */
export function getInfrastructureView(state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT) {
  const c = content.infrastructure, pools = getComputePools(state, companyId, content);
  const racks = Object.values(state.slices.compute.racks).filter(rack => rack.companyId === companyId).map(rack => {
    const hardware = getRackHardware(state, rack, content), rackCU = getRackCapacity(rack, content);
    return { ...rack, name: hardware.name, locationName: rack.location === 'colocation' ? 'Colocation' : state.slices.compute.facilities[rack.location]?.name ?? 'Unknown site',
      cu: rackCU, memoryMU: rack.memoryMU,
      installationProgressBps: rack.requiredInstallStaff ? mulDiv(rack.completedInstallStaff, 10_000, rack.requiredInstallStaff) : 10_000,
      fixedCostCents: !installed(rack) ? 0 : rack.location === 'colocation' ? c.colocationCentsPerRackWeek : mulDiv(rackCU, c.ownedMaintenanceCentsPerCUWeek, RESOURCE_SCALE) };
  });
  const facilities = Object.values(state.slices.compute.facilities).filter(site => site.companyId === companyId).map(site => {
    const terms = getRegionalSiteTerms(c, site.region, site.siteClass);
    const definition = site.stages[site.stageIndex], paidCents = site.stages.reduce((sum, stage) => sum + stage.paidCents, 0);
    const totalCost = site.stages.reduce((sum, stage) => sum + stage.costCents, 0);
    const siteRacks = racks.filter(rack => rack.location === site.id);
    const envelope = getSiteEnvelope(state, site.id, content);
    return { ...site, stageName: definition ? stageName(site, site.stageIndex, c) : site.status === 'active' ? 'Operational' : 'Commissioning',
      stageCostCents: definition?.costCents ?? 0, stageWeeks: definition?.requiredWeeks ?? 0, stageStaffWeeks: definition?.requiredStaff ?? 0,
      paidCents, remainingCostCents: totalCost - paidCents,
      elapsedWeeks: site.stages.reduce((sum, stage) => sum + stage.elapsedWeeks, 0), requiredWeeks: site.stages.reduce((sum, stage) => sum + stage.requiredWeeks, 0),
      completedStaff: site.stages.reduce((sum, stage) => sum + stage.completedStaff, 0), requiredStaff: site.stages.reduce((sum, stage) => sum + stage.requiredStaff, 0),
      installedCU: siteRacks.filter(installed).reduce((sum, rack) => checkedAdd(sum, getRackCapacity(rack, content)), 0),
      activeCU: pools.filter(pool => pool.location === site.id).reduce((sum, pool) => sum + pool.capacityCU, 0),
      powerDemand: envelope.powerDemand, coolingDemand: envelope.coolingDemand, powerLimit: envelope.powerLimit, coolingLimit: envelope.coolingLimit,
      fixedCostCents: (site.status === 'active' ? terms.fixedCentsPerWeek : 0) + siteRacks.reduce((sum, rack) => sum + rack.fixedCostCents, 0)
        + (hasFastFabric(state, companyId, site.id) ? CHIP_RULES.fabricFixedCentsPerWeek : 0)
        + getActiveFacilityRetrofitEffects(state, companyId, site.id).weeklyCents,
      canFund: site.status === 'building' && !site.stages[site.stageIndex].paidCents };
  });
  const operatingStaffRequired = getInfrastructureOperatingStaff(state, companyId, content);
  return { racks, facilities, pools, nominalOwnedCU: getInstalledOwnedCU(state, companyId, content),
    usableOwnedCU: pools.filter(pool => pool.ownership === 'owned').reduce((sum, pool) => sum + pool.capacityCU, 0),
    operatingStaffRequired, operatingStaffAvailable: Math.min(operatingStaffRequired, getWorkforce(state, companyId).capacity.infrastructure),
    weeklyFixedCents: getInfrastructureBaseCost(state, companyId, content),
    lastVariableCents: state.slices.company.ledger.filter(entry => entry.companyId === companyId && entry.week === state.week && entry.sourceId === 'owned-gpu-work').reduce((sum, entry) => sum + entry.amountCents, 0),
  };
}

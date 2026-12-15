import {validSitePlan} from '../contracts/wave2-infrastructure';
import { RESOURCE_SCALE } from '../contracts/types';
import { standardHardware } from '../content/retired-ids';
import type { GameContent, GameState } from '../contracts/types';
import { getInstalledOwnedCU, getRackFootprintCU, getRackHardware } from '../modules/compute-pools';
import { checkedAdd, checkedInteger, mulDiv } from './math';
import { inboundRackRelocations } from '../modules/rack-relocation';
import { supplyActiveSinceWeek } from '../modules/industry-supply';
import { isFacilityRegion, regionalEnergyTerms } from '../content/facility-regions';

const check = (value: unknown, message: string): void => { if (!value) throw new Error(message); };
function record(value: unknown, label: string): void { check(!!value && typeof value === 'object' && !Array.isArray(value), `${label} must be a record.`); }
function identifier(value: unknown, label: string): void {
  check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value)
    && !['__proto__', 'prototype', 'constructor'].includes(value), `${label} is invalid.`);
}
function note(value: unknown): void { check(typeof value === 'string' && value.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(value), 'Infrastructure explanation is invalid.'); }

/** Hard limits on what any content version may allow (content validation caps the live
 * tables at these), so lowering a table value never invalidates a save. */
const MAX_RACKS_PER_COMPANY = 160, MAX_SITES_PER_COMPANY = 10, MAX_CONSTRUCTION_STAGES = 16;
/** Cloud memory per reserved CU in this version. The fleet bound uses the larger of this and
 * today's table, so a later cut does not invalidate the memory a save already recorded. */
const CLOUD_MEMORY_PER_CU_FLOOR = 2 * RESOURCE_SCALE;

/** Stored costs and requirements, paid-stage provenance and independent construction/delivery meters.
 * Each site and rack keeps what it was bought with; nothing here is compared with today's tables. */
export function assertWave2InfrastructureState(state: GameState, content: GameContent): void {
  const { compute, company } = state.slices, c = content.infrastructure;
  record(compute.racks, 'Hardware racks'); record(compute.facilities, 'Facility projects');
  const paidIds = new Set<string>();
  const past = (week: number, label: string) => { checkedInteger(week, label); check(week <= state.week, `${label} is in the future.`); };
  const payment = (id: string, companyId: string, sourceId: string, amount: number) => {
    identifier(id, 'Capital payment');
    check(!paidIds.has(id), 'An infrastructure capital payment was reused.'); paidIds.add(id);
    check(company.postedFacts[id] === true, 'Infrastructure capital work has no settled payment.');
    const entry = company.ledger.find(item => item.id === id);
    if (entry) check(entry.companyId === companyId && entry.sourceId === sourceId && entry.category === 'capital'
      && entry.kind === 'expense' && entry.amountCents === amount && entry.unpaidCents === 0, 'Infrastructure capital payment does not match its project.');
  };
  const companyIds = new Set(Object.keys(company.companies));
  for (const [id, site] of Object.entries(compute.facilities)) {
    record(site, 'Facility'); identifier(id, 'Facility ID'); check(site.id === id && companyIds.has(site.companyId), 'Facility identity or ownership is invalid.');
    check(typeof site.name === 'string' && site.name.trim().length > 0 && site.name.length <= 48, 'Facility name is invalid.');
    check(site.region === undefined || isFacilityRegion(site.region), 'Facility region is invalid.');
    check(site.siteClass === undefined || site.siteClass === 'campus', 'Facility class is invalid.');
    if (site.region !== undefined || site.siteClass === 'campus') {
      check(Object.values(compute.facilities).some(previous => previous.id !== id && previous.companyId === site.companyId
        && previous.status === 'active' && previous.readyWeek !== null && previous.readyWeek <= site.startedWeek), 'Regional expansion requires an earlier commissioned site.');
    }
    check(['building', 'commissioning', 'active'].includes(site.status) && typeof site.paused === 'boolean', 'Facility status is invalid.');
    past(site.startedWeek, 'Facility start'); checkedInteger(site.stageIndex, 'Facility stage'); note(site.lastBottleneck);
    checkedInteger(site.slotsCU, 'Facility rack space');
    check(site.slotsCU > 0 && site.slotsCU <= 256 * RESOURCE_SCALE, 'Facility rack space is invalid.');
    check(Array.isArray(site.stages) && site.stages.length > 0 && site.stages.length <= MAX_CONSTRUCTION_STAGES && site.stageIndex <= site.stages.length, 'Facility stage sequence is invalid.');
    if(site.autoBuild!==undefined){
      const p=site.autoBuild;
      check(site.companyId===state.playerCompanyId&&validSitePlan(p)&&content.hardware.some(h=>h.id===p.hardwareId)
       &&Number.isSafeInteger(p.ordersLeft)&&p.ordersLeft>=0&&p.ordersLeft<=p.target
       &&Number.isSafeInteger(p.unitPriceCents)&&p.unitPriceCents>=0
       &&(p.blocked===undefined||typeof p.blocked==='string'&&p.blocked.length<=300)
       &&(p.pending===undefined||typeof p.pending==='string'&&/^site-auto-[0-9]+$/.test(p.pending)&&state.queuedCommands.some(q=>{
         if(q.id!==p.pending||q.companyId!==site.companyId)return false;
         const a=q.payload;
         return a.kind==='fund_facility_stage'?a.facilityId===id:a.kind==='order_rack'?a.location===id&&a.hardwareId===p.hardwareId&&p.ordersLeft>0
           :a.kind==='install_rack'&&compute.racks[a.rackId]?.location===id;
       })), 'Invalid site automation.');
    }
    const claim = site.materials;
    check(claim === undefined || supplyActiveSinceWeek(state, site.companyId, site.startedWeek) !== null, 'Facility claimed kits before supply markets.');
    if (claim !== undefined) {
      record(claim, 'Facility materials');
      checkedInteger(claim.kits, 'Facility kit quantity');
      check(Object.keys(claim).sort().join() === 'grantedWeek,kits,purchase,region' && claim.kits > 0
        && claim.region === regionalEnergyTerms(site.region).worldRegion, 'Facility kit claim has invalid quantity or region.');
      const purchase = claim.purchase;
      if (purchase !== null) record(purchase, 'Facility kit purchase');
      check(purchase === null || Object.keys(purchase).sort().join() === 'unitCents,units'
        && Number.isSafeInteger(purchase.units) && purchase.units > 0 && purchase.units <= claim.kits
        && Number.isSafeInteger(purchase.unitCents) && purchase.unitCents > 0, 'Facility kit purchase allowance is invalid.');
      const first = site.stages[0];
      if (claim.grantedWeek === null) check(site.status === 'building' && site.stageIndex === 0 && first.elapsedWeeks === 0 && first.completedStaff === 0,
        'Facility construction cannot advance while its kits are missing.');
      else {
        past(claim.grantedWeek, 'Facility material grant');
        check(claim.grantedWeek >= site.startedWeek && first.elapsedWeeks <= state.week - claim.grantedWeek + 1
          && (first.completedWeek === null || first.completedWeek >= claim.grantedWeek + first.requiredWeeks - 1), 'Facility progress predates its kit grant.');
      }
    }
    for (let index = 0; index < site.stages.length; index++) {
      const stage = site.stages[index]; record(stage, 'Facility stage');
      for (const amount of [stage.costCents, stage.requiredWeeks, stage.requiredStaff, stage.paidCents, stage.elapsedWeeks, stage.completedStaff]) checkedInteger(amount, 'Facility stage meter');
      check(stage.costCents > 0 && stage.requiredWeeks > 0, 'Facility stage requirements are invalid.');
      const definition = { elapsedWeeks: stage.requiredWeeks, staffWeeks: stage.requiredStaff };
      check(stage.elapsedWeeks <= definition.elapsedWeeks && stage.completedStaff <= definition.staffWeeks, 'Facility stage progress exceeds its stored requirement.');
      if (stage.paidCents === 0) {
        check(stage.paymentId === null && stage.startedWeek === null && stage.elapsedWeeks === 0 && stage.completedStaff === 0 && stage.completedWeek === null,
          'An unfunded stage cannot advance or contain a payment.');
        check(index >= site.stageIndex, 'An earlier facility stage is unfunded.');
        continue;
      }
      check(stage.paidCents === stage.costCents && stage.paymentId !== null, 'Facility stage payment differs from its stored cost.');
      payment(stage.paymentId!, site.companyId, site.id, stage.costCents);
      check(stage.startedWeek !== null, 'Funded facility stage has no start boundary.'); past(stage.startedWeek!, 'Stage start');
      check(index <= site.stageIndex, 'A later construction stage began before its predecessor.');
      check(stage.elapsedWeeks <= state.week - stage.startedWeek! + 1, 'Construction received more elapsed weeks than have passed.');
      if (index === 0) check(stage.startedWeek === site.startedWeek, 'Site reservation does not match the facility start.');
      else check(site.stages[index - 1].completedWeek !== null && stage.startedWeek! > site.stages[index - 1].completedWeek!, 'Construction stages overlap their critical path.');
      if (index < site.stageIndex) {
        check(stage.elapsedWeeks === definition.elapsedWeeks && stage.completedStaff === definition.staffWeeks && stage.completedWeek !== null, 'A preceding facility stage has unfinished work.');
        past(stage.completedWeek!, 'Stage completion');
        check(stage.completedWeek! >= stage.startedWeek! + definition.elapsedWeeks - 1, 'A construction stage finished before its elapsed requirement.');
      } else check(stage.completedWeek === null, 'The current construction stage already has a completion boundary.');
    }
    if (site.status === 'building') {
      check(site.stageIndex < site.stages.length && site.readyWeek === null, 'An unfinished facility has a commissioning boundary.');
    } else {
      check(site.stageIndex === site.stages.length && !site.paused && site.readyWeek !== null, 'Completed facility has an invalid construction state.');
      const finished = site.stages.at(-1)!.completedWeek!;
      check(site.readyWeek === finished + 1, 'Facility commissioning must follow acceptance at the next boundary.');
      if (site.status === 'commissioning') check(site.readyWeek === state.week + 1, 'Facility commissioning is overdue or too distant.');
      else past(site.readyWeek!, 'Site commissioning');
    }
    // Each rack fills the footprint it was bought with; the site holds the space it was built with.
    let slots = 0;
    for (const rack of Object.values(compute.racks)) if (rack.location === site.id) slots = checkedAdd(slots, getRackFootprintCU(state, rack));
    for (const project of inboundRackRelocations(state, site.companyId, site.id)) {
      const rack = compute.racks[project.rackId]; if (rack) slots = checkedAdd(slots, getRackFootprintCU(state, rack));
    }
    check(slots <= site.slotsCU, 'Facility accelerator slots are oversold by installed or incoming racks.');
  }
  for (const [id, rack] of Object.entries(compute.racks)) {
    record(rack, 'Hardware rack'); identifier(id, 'Rack ID'); check(rack.id === id && companyIds.has(rack.companyId), 'Rack identity or ownership is invalid.');
    check(['ordered', 'inventory', 'installing', 'installed', 'parked'].includes(rack.status), 'Rack status is invalid.');
    const custom = rack.chipDesignId !== undefined;
    for (const amount of [rack.usableCU, rack.memoryMU, rack.requiredInstallStaff]) checkedInteger(amount, 'Rack capacity or installation requirement');
    check(rack.usableCU > 0, 'Rack capacity is invalid.');
    if (!custom) {
      check(!!standardHardware(content, rack.hardwareId), 'Rack hardware class is not executable.');
      check(rack.chipBatchId === undefined, 'A standard rack cannot declare custom production evidence.');
    } else {
      check(!!rack.chipBatchId, 'Custom hardware is missing its production batch.');
      // The design must still be owned and qualified; its tables are not re-read for capacity.
      getRackHardware(state, rack, content);
      check(rack.usableCU <= getRackFootprintCU(state, rack), 'Custom capacity exceeds the purchased rack footprint.');
    }
    const rackCU = rack.usableCU;
    check(rack.location === 'colocation' || compute.facilities[rack.location]?.companyId === rack.companyId, 'Rack placement refers to a missing or foreign site.');
    past(rack.orderedWeek, 'Rack order'); checkedInteger(rack.arrivalWeek, 'Rack arrival'); checkedInteger(rack.completedInstallStaff, 'Installation work');
    checkedInteger(rack.purchaseCents, 'Rack purchase'); note(rack.lastBottleneck);
    if (custom) {
      // Silicon validation independently checks the production terms, including fab setup.
      const batch = compute.chipBatches[rack.chipBatchId!];
      check(batch?.orderedWeek === rack.orderedWeek && batch.arrivalWeek === rack.arrivalWeek
        && rack.purchaseCents === (batch.fabrication?.unitCents ?? batch.purchaseCents / batch.racks),
      'Custom rack delivery or purchase differs from its production batch.');
    } else {
      check(rack.arrivalWeek > rack.orderedWeek, 'Rack delivery does not follow its order.');
      check(rack.purchaseCents > 0, 'Rack purchase price is invalid.');
    }
    check(rack.completedInstallStaff <= rack.requiredInstallStaff, 'Rack installation work exceeds its requirement.');
    check(id.startsWith('rack-'), 'Hardware rack is missing its purchase command identity.');
    if (!custom) payment(`capital:${id.slice(5)}`, compute.rivalRackSales?.[id]?.sellerId ?? rack.companyId, id, rack.purchaseCents);
    const fleet = compute.fleets[rack.companyId], deliveries = state.scheduled.filter(item => item.kind === 'equipment_delivery' && item.targetId === id);
    if (rack.status === 'ordered') {
      check(rack.arrivalWeek > state.week && deliveries.length === 1 && !fleet.deliveredEquipmentIds.includes(id) && !fleet.inventory[id], 'Ordered rack has an invalid delivery state.');
      const delivery = deliveries[0];
      check(delivery.companyId === rack.companyId && delivery.dueWeek === rack.arrivalWeek && delivery.quantityCU === rackCU
        && delivery.memoryMU === rack.memoryMU, 'Rack delivery quantities do not match the purchased rack.');
    } else check(rack.arrivalWeek <= state.week && fleet.deliveredEquipmentIds.includes(id) && deliveries.length === 0, 'Delivered rack has missing or repeated delivery evidence.');
    if (rack.status === 'inventory') {
      const stock = fleet.inventory[id];
      check(stock && stock.cu === rackCU && stock.memoryMU === rack.memoryMU
        && stock.arrivedWeek === rack.arrivalWeek, 'Delivered rack inventory does not match its hardware.');
    } else check(!fleet.inventory[id], 'A rack cannot be installed and counted as loose inventory.');
    if (rack.status === 'ordered' || rack.status === 'inventory') {
      check(rack.installationStartedWeek === null && rack.completedInstallStaff === 0 && rack.readyWeek === null && rack.installedWeek === null, 'Uninstalled inventory has installation progress.');
    } else {
      check(rack.installationStartedWeek !== null, 'Installation has no start boundary.'); past(rack.installationStartedWeek!, 'Installation start');
      check(rack.installationStartedWeek! > rack.arrivalWeek, 'Installation cannot start before delivered inventory is available to plan.');
      if (rack.status === 'installing') {
        check(rack.installedWeek === null, 'An unfinished installation has an installed date.');
        if (rack.readyWeek === null) check(rack.completedInstallStaff < rack.requiredInstallStaff, 'Finished installation has no next-boundary activation.');
        else check(rack.completedInstallStaff === rack.requiredInstallStaff && rack.readyWeek === state.week + 1
          && rack.readyWeek > rack.installationStartedWeek!, 'Installation activation boundary is invalid.');
      } else {
        check(rack.completedInstallStaff === rack.requiredInstallStaff && rack.readyWeek !== null && rack.installedWeek === rack.readyWeek,
          'Installed rack does not have complete installation evidence.');
        past(rack.installedWeek!, 'Rack installation'); check(rack.installedWeek! > rack.installationStartedWeek!, 'A rack became usable in its installation week.');
      }
    }
  }
  for (const companyId of companyIds) {
    const racks = Object.values(compute.racks).filter(rack => rack.companyId === companyId), sites = Object.values(compute.facilities).filter(site => site.companyId === companyId);
    check(racks.length <= Math.max(c.maxRacksPerCompany, MAX_RACKS_PER_COMPANY) && sites.length <= Math.max(c.maxFacilitiesPerCompany, MAX_SITES_PER_COMPANY),
      'Company infrastructure exceeds its supported collection limits.');
    const fleet = compute.fleets[companyId]; checkedInteger(fleet.variableCostCarry, 'Variable cost carry');
    check(fleet.variableCostCarry < RESOURCE_SCALE, 'Owned GPU cost carry exceeds its denominator.');
    // Installed racks keep the capacity they were bought with.
    check(fleet.ownedCU === getInstalledOwnedCU(state, companyId, content), 'Owned fleet capacity does not reconcile with installed racks.');
    // Memory can never exceed the stored memory of installed, nonparked racks at commissioned
    // locations plus the reserved cloud; staff, power and cooling can only lower it.
    const cloudPerCU = Math.max(content.hardware.find(item => item.id === 'general')?.memoryMUPerCU ?? 0, CLOUD_MEMORY_PER_CU_FLOOR);
    let maximumMemory = mulDiv(fleet.cloudCU, cloudPerCU, RESOURCE_SCALE);
    for (const rack of racks) {
      const site = rack.location === 'colocation' ? undefined : compute.facilities[rack.location];
      if (rack.status === 'installed' && (rack.location === 'colocation' || site?.status === 'active')) maximumMemory = checkedAdd(maximumMemory, rack.memoryMU);
    }
    check(fleet.memoryMU <= maximumMemory, 'Fleet memory exceeds commissioned, nonparked hardware and cloud memory.');
  }
}

import { ROBOT_RULES } from '../content/industry/fabs';
import { regionalEnergyTerms } from '../content/facility-regions';
import type { WorldRegionId } from '../content/industry/world-regions';
import type { CommodityId } from '../contracts/supply';
import type { ChipBatch } from '../contracts/wave4-hardware';
import type { GameState, LedgerFact } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { fabBatchFeeId, fabBuildFeeId, fabType, robotProgramFeeId } from '../modules/industry-fabs';
import { stockKey, supplyActiveSinceWeek } from '../modules/industry-supply-stock';
import { checkedAdd, mulDiv } from './math';

const MAX_ROBOT_HISTORY = 12;
// Structural limits for saved fabrication records. Fabs, batches and robot programmes keep the
// terms they were bought with; these are generous bounds that no rebalance of the fab tables would
// cross, not today's caps.
const MAX_RACKS_PER_BATCH = 10_000;
const MAX_FABS_PER_COMPANY = 64;
const MAX_OPEN_BATCHES_PER_FAB = 1_000;
const MAX_BATCHES_KEPT_PER_COMPANY = 1_000;
const MAX_ROBOT_PROGRAM_WEEKS = 520;
const count = (value: unknown, max = Number.MAX_SAFE_INTEGER, min = 0): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const contains = (value: unknown, prefix: string): value is string => typeof value === 'string' && value.startsWith(prefix)
  && value.length > prefix.length && value.length <= 160;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertRetainedMaterialConsumption(state: GameState): void {
  const { industry, compute } = state.slices;
  const totals = new Map<string, number>();
  const include = (companyId: string, region: WorldRegionId, kind: CommodityId, quantity: number) => {
    const key = stockKey(companyId, region, kind);
    totals.set(key, checkedAdd(totals.get(key) ?? 0, quantity));
  };
  for (const site of Object.values(compute.facilities)) {
    if (site.materials?.grantedWeek != null) include(site.companyId, site.materials.region, 'kits', site.materials.kits);
  }
  for (const fab of Object.values(industry.fabs)) {
    if (fab.materials) include(fab.companyId, regionalEnergyTerms(compute.facilities[fab.siteId]?.region).worldRegion, 'kits', fab.materials.kits);
  }
  for (const batch of Object.values(industry.fabBatches)) {
    if (batch.substrate) include(batch.companyId, batch.substrate.region, 'substrate', batch.substrate.units);
  }
  for (const [key, quantity] of totals) {
    check(quantity <= (industry.supply?.stocks[key]?.consumed ?? 0), 'Construction or fabrication materials exceed the regional warehouse consumption.');
  }
}

function payment(state: GameState, ledger: ReadonlyMap<string, LedgerFact>, key: string, factId: string, owner: string, week: number,
  amount: number, category: LedgerFact['category']): void {
  const fact = ledger.get(factId);
  check(state.slices.company.postedFacts[factId] === true && (!fact || fact.sourceId === key && fact.companyId === owner && fact.week === week
    && fact.amountCents === amount && fact.kind === 'expense' && fact.category === category), 'Fabrication is missing its original paid charge.');
}

/** The mirror keeps a compact standalone receipt when Industry prunes terminal job history. */
export function assertFabMirror(state: GameState, key: string, batch: ChipBatch, producedRacks: Set<string>): void {
  const { industry, compute, company } = state.slices, receipt = batch.fabrication;
  const source = industry.fabBatches[batch.fabBatchId!], design = compute.chipDesigns[batch.designId];
  const arrival = batch.arrivalWeek, command = state.commandReceipts[key.slice('chip-batch-'.length)];
  check(contains(key, 'chip-batch-') && key === batch.id && key === batch.fabBatchId && receipt && !Object.hasOwn(batch, 'foundry')
    && Object.hasOwn(company.companies, batch.companyId) && industry.fabs[receipt.fabId]?.companyId === batch.companyId
    && design?.companyId === batch.companyId && design.status === 'validated' && design.prototypeRun?.readyWeek !== null
    && design.prototypeRun !== null && design.prototypeRun.readyWeek! < batch.orderedWeek && command?.status === 'accepted' && command.week === batch.orderedWeek,
  'Fab mirror has no paid local production admission.');
  check(batch.status === 'delivered' && count(batch.orderedWeek, state.week, 1) && count(receipt.completedWeek, state.week, batch.orderedWeek)
    && arrival === receipt.completedWeek + 1 && arrival <= state.week && batch.deliveredWeek === arrival
    && (batch.location === 'colocation' || compute.facilities[batch.location]?.companyId === batch.companyId), 'Fab mirror has invalid delivery terms.');
  check(count(batch.racks, MAX_RACKS_PER_BATCH, 1) && Array.isArray(batch.rackIds) && batch.rackIds.length === batch.racks
    && count(batch.attemptedCU, Number.MAX_SAFE_INTEGER, 1) && batch.attemptedCU % batch.racks === 0
    && count(batch.yieldBps, 10_000, 1) && count(receipt.memoryMUPerCU, Number.MAX_SAFE_INTEGER, 1)
    && count(receipt.unitCents, Number.MAX_SAFE_INTEGER, 1) && count(receipt.setupCents, Number.MAX_SAFE_INTEGER, 1)
    && count(receipt.referenceUnitCents, Number.MAX_SAFE_INTEGER, receipt.unitCents)
    && batch.purchaseCents === receipt.unitCents * batch.racks + receipt.setupCents && batch.paymentId === fabBatchFeeId(key),
  'Fab mirror has inconsistent production cost or geometry.');
  const footprint = batch.attemptedCU / batch.racks, rackCU = mulDiv(footprint, batch.yieldBps, 10000);
  check(batch.usableCU === rackCU * batch.racks, 'Fab mirror changed the paid silicon yield.');
  if (source) check(source.status === 'complete' && source.companyId === batch.companyId && source.designId === batch.designId
    && source.racks === batch.racks && source.paidCents === batch.purchaseCents && source.orderedWeek === batch.orderedWeek
    && source.completedWeek === receipt.completedWeek && source.paymentFactId === batch.paymentId && source.location === batch.location
    && source.fabId === receipt.fabId && source.unitCents === receipt.unitCents && source.setupCents === receipt.setupCents
    && source.referenceUnitCents === receipt.referenceUnitCents && source.yieldBps === batch.yieldBps
    && source.rackFootprintCU === footprint && source.memoryMUPerCU === receipt.memoryMUPerCU, 'Fab mirror differs from the completed production order.');
  batch.rackIds.forEach((id, index) => {
    check(id === `rack-${key.slice('chip-batch-'.length)}-${index + 1}` && !producedRacks.has(id), 'Fab rack inventory was duplicated.');
    producedRacks.add(id);
    const rack = compute.racks[id], sale = compute.rivalRackSales?.[id];
    check(rack && (sale?.sellerId ?? rack.companyId) === batch.companyId && rack.chipDesignId === design.id && rack.chipBatchId === key && rack.hardwareId === design.id
      && (sale?.originalLocation ?? rack.purchaseLocation ?? rack.location) === batch.location && rack.orderedWeek === batch.orderedWeek && rack.arrivalWeek === arrival
      && rack.status !== 'ordered' && rack.usableCU === rackCU && rack.memoryMU === mulDiv(rackCU, receipt.memoryMUPerCU, U)
      && rack.purchaseCents === receipt.unitCents && rack.referencePurchaseCents === receipt.referenceUnitCents,
    'Fab-built rack differs from the paid production receipt.');
  });
}

export function assertIndustryFabs(state: GameState): void {
  const { industry, company, compute, models } = state.slices;
  if (!Object.keys(industry.fabs).length && !Object.keys(industry.fabBatches).length && !Object.keys(industry.robotPrograms).length) {
    assertRetainedMaterialConsumption(state);
    return;
  }
  const ledger = new Map(company.ledger.map(fact => [fact.id, fact])), names = new Set<string>();
  const fabsByCompany = new Map<string, number>(), liveBatches = new Map<string, number>(), historyByCompany = new Map<string, number>();
  const openPrograms = new Set<string>(), robotHistory = new Map<string, number>();
  for (const [key, fab] of Object.entries(industry.fabs)) {
    const site = compute.facilities[fab.siteId], command = state.commandReceipts[key.slice('fab-'.length)];
    check(contains(key, 'fab-') && key === fab.id && Object.hasOwn(company.companies, fab.companyId) && !!fabType(fab.type)
      && typeof fab.name === 'string' && fab.name.trim() === fab.name && fab.name.length > 0 && fab.name.length <= 48
      && !/[\u0000-\u001f\u007f]/.test(fab.name) && site?.companyId === fab.companyId && site.status === 'active'
      && count(fab.startedWeek, state.week, 1) && command?.status === 'accepted' && command.week === fab.startedWeek,
    'Fabrication line has no paid construction at an owned active site.');
    check(count(fab.siteSlotsCU, site.slotsCU, 1) && count(fab.buildPaidCents, Number.MAX_SAFE_INTEGER, 1)
      && fab.buildFactId === fabBuildFeeId(key) && count(fab.buildWeeksRequired, 500, 1)
      && count(fab.buildElapsedWeeks, fab.buildWeeksRequired) && count(fab.buildStaffRequired, Number.MAX_SAFE_INTEGER, 1)
      && count(fab.buildStaffCompleted, fab.buildStaffRequired) && typeof fab.paused === 'boolean' && count(fab.workCarry, 120000),
    'Fabrication line has invalid frozen construction or work progress.');
    check(fab.materials === undefined || supplyActiveSinceWeek(state, fab.companyId, fab.startedWeek) !== null, 'Fab construction used kits before supply markets.');
    if (fab.materials !== undefined) check(!!fab.materials && Object.keys(fab.materials).sort().join() === 'consumedWeek,kits'
      && count(fab.materials.kits, Number.MAX_SAFE_INTEGER, 1) && fab.materials.consumedWeek === fab.startedWeek, 'Fab construction kit receipt is invalid.');
    payment(state, ledger, key, fab.buildFactId, fab.companyId, fab.startedWeek, fab.buildPaidCents, 'capital');
    const finished = fab.buildElapsedWeeks === fab.buildWeeksRequired && fab.buildStaffCompleted === fab.buildStaffRequired;
    check(fab.status === 'active' ? finished && count(fab.readyWeek, state.week, fab.startedWeek + fab.buildWeeksRequired - 1)
      : fab.status === 'building' && !finished && fab.readyWeek === null && fab.lastWeek === null, 'Fabrication line claimed construction before both meters completed.');
    const fabName = JSON.stringify([fab.companyId, fab.name.toLowerCase()]);
    check(!names.has(fabName), 'One company has duplicate fab names.');
    names.add(fabName);
    const owned = (fabsByCompany.get(fab.companyId) ?? 0) + 1;
    check(owned <= MAX_FABS_PER_COMPANY, 'Company has filled its fabrication line limit.');
    fabsByCompany.set(fab.companyId, owned);
    for (const [designId, racks] of Object.entries(fab.completedRacksByDesign)) {
      check(compute.chipDesigns[designId]?.companyId === fab.companyId && count(racks, Number.MAX_SAFE_INTEGER, 1), 'Fab learning has an invalid design or rack count.');
    }
    if (fab.lastOrder !== null) check(compute.chipDesigns[fab.lastOrder.designId]?.companyId === fab.companyId && (fab.lastOrder.location === 'colocation'
      || compute.facilities[fab.lastOrder.location]?.companyId === fab.companyId), 'Fab scheduling points to a foreign design or destination.');
    if (fab.lastWeek) {
      const last = fab.lastWeek;
      check(count(last.week, state.week, fab.readyWeek ?? state.week) && count(last.workAvailable, 1_000_000)
        && count(last.workUsed, last.workAvailable) && count(last.robotBoostBps, 10_000)
        && count(last.conditionPerformanceBps, 10000) && typeof last.bottleneck === 'string', 'Fab weekly production meter is inconsistent.');
    }
  }
  for (const [key, batch] of Object.entries(industry.fabBatches)) {
    const fab = industry.fabs[batch.fabId], design = compute.chipDesigns[batch.designId], command = state.commandReceipts[key.slice('chip-batch-'.length)];
    check(contains(key, 'chip-batch-') && key === batch.id && fab?.companyId === batch.companyId && fab.status === 'active'
      && design?.companyId === batch.companyId && design.status === 'validated' && command?.status === 'accepted' && command.week === batch.orderedWeek
      && count(batch.orderedWeek, state.week, fab.readyWeek ?? state.week) && (batch.location === 'colocation'
        || compute.facilities[batch.location]?.companyId === batch.companyId), 'Fab batch has invalid paid admission or destination.');
    check(count(batch.racks, MAX_RACKS_PER_BATCH, 1) && count(batch.yieldBps, 10_000, 1)
      && count(batch.rackFootprintCU, Number.MAX_SAFE_INTEGER, 1) && count(batch.memoryMUPerCU, Number.MAX_SAFE_INTEGER, 1)
      && count(batch.unitCents, Number.MAX_SAFE_INTEGER, 1) && count(batch.setupCents, Number.MAX_SAFE_INTEGER, 1)
      && count(batch.referenceUnitCents, Number.MAX_SAFE_INTEGER, batch.unitCents) && batch.paidCents === batch.unitCents * batch.racks + batch.setupCents
      && batch.paymentFactId === fabBatchFeeId(key) && count(batch.workRequired, Number.MAX_SAFE_INTEGER, 1) && count(batch.workDone, batch.workRequired),
    'Fab batch has inconsistent unit cost, yield, footprint, or work.');
    check(batch.substrate === undefined || supplyActiveSinceWeek(state, batch.companyId, batch.orderedWeek) !== null, 'Fab batch used substrate before supply markets.');
    if (batch.substrate !== undefined) check(!!batch.substrate && Object.keys(batch.substrate).sort().join() === 'region,units'
      && count(batch.substrate.units, Number.MAX_SAFE_INTEGER, 1) && batch.substrate.units % batch.racks === 0
      && batch.substrate.region === regionalEnergyTerms(compute.facilities[fab.siteId].region).worldRegion, 'Fab batch substrate receipt is invalid.');
    payment(state, ledger, key, batch.paymentFactId, batch.companyId, batch.orderedWeek, batch.paidCents, 'capital');
    const mirror = compute.chipBatches[key], finished = batch.workDone === batch.workRequired;
    if (batch.status === 'complete') {
      check(finished && count(batch.completedWeek, state.week, batch.orderedWeek) && (batch.completedWeek === state.week || mirror?.fabBatchId === key)
        && (fab.completedRacksByDesign[batch.designId] ?? 0) >= batch.racks, 'Completed fab batch is missing work, learning, or the next-week inventory mirror.');
    } else check(!mirror && batch.completedWeek === null && !finished && (batch.status === 'cancelled' || batch.status === 'queued' && batch.workDone === 0
      || batch.status === 'fabricating' && batch.workDone > 0), 'Unfinished fab batch has conflicting work or delivery.');
    if (batch.status === 'queued' || batch.status === 'fabricating') {
      const active = (liveBatches.get(fab.id) ?? 0) + 1;
      check(active <= MAX_OPEN_BATCHES_PER_FAB, 'Fabrication line exceeds its open batch limit.');
      liveBatches.set(fab.id, active);
    } else if (batch.status === 'cancelled' || batch.completedWeek !== state.week) {
      const history = (historyByCompany.get(batch.companyId) ?? 0) + 1;
      check(history <= MAX_BATCHES_KEPT_PER_COMPANY, 'Fabrication batch history exceeds its archived limit.');
      historyByCompany.set(batch.companyId, history);
    }
  }
  for (const batch of Object.values(compute.chipBatches)) if (batch.fabBatchId !== undefined) {
    payment(state, ledger, batch.id, batch.paymentId, batch.companyId, batch.orderedWeek, batch.purchaseCents, 'capital');
  }
  for (const [key, program] of Object.entries(industry.robotPrograms)) {
    const fab = industry.fabs[program.fabId], run = models.sandboxRuns?.[program.sandboxRunId], command = state.commandReceipts[key.slice('robot-'.length)];
    check(contains(key, 'robot-') && key === program.id && fab?.companyId === program.companyId && fab.status === 'active'
      && run?.companyId === program.companyId && run.modelId === program.modelId && run.status === 'complete' && run.result?.qualified
      && run.environmentId === ROBOT_RULES.sandboxEnvironment && run.completedWeek !== null && run.completedWeek < program.startWeek
      && command?.status === 'accepted' && command.week === program.startWeek && count(program.startWeek, state.week, fab.readyWeek ?? state.week),
    'Robot program lost the exact qualified sandbox or paid admission.');
    check(count(program.boostBps, 10_000) && count(program.termWeeks, MAX_ROBOT_PROGRAM_WEEKS, 1)
      && count(program.weeksRun, program.termWeeks) && count(program.feeCents, Number.MAX_SAFE_INTEGER, 1)
      && program.paymentFactId === robotProgramFeeId(key) && typeof program.suspendedReason === 'string', 'Robot program has invalid frozen terms.');
    payment(state, ledger, key, program.paymentFactId, program.companyId, program.startWeek, program.feeCents, 'operating');
    const suspension = program.lastSuspension;
    if (suspension !== undefined) check(suspension && count(suspension.week, program.endedWeek ?? state.week, program.startWeek)
      && typeof suspension.reason === 'string' && suspension.reason.length > 0 && suspension.reason.length <= 512,
    'Robot program has invalid suspension evidence.');
    if (program.status === 'active' || program.status === 'suspended') {
      check(!openPrograms.has(fab.id) && program.endedWeek === null && program.weeksRun < program.termWeeks
        && (program.status === 'suspended') === !!program.suspendedReason && (program.status !== 'suspended' || !!suspension),
      'Fabrication line has duplicate or ended robot programs.');
      openPrograms.add(fab.id);
    } else {
      check((program.status === 'complete' || program.status === 'cancelled') && (program.status === 'complete') === (program.weeksRun === program.termWeeks)
        && count(program.endedWeek, state.week, program.startWeek + Math.max(0, program.weeksRun - 1)) && !program.suspendedReason,
      'Robot program ended before its required work or cancel date.');
      const history = (robotHistory.get(program.companyId) ?? 0) + 1;
      check(history <= MAX_ROBOT_HISTORY, 'Robot program archive exceeds its company limit.');
      robotHistory.set(program.companyId, history);
    }
  }
  assertRetainedMaterialConsumption(state);
}

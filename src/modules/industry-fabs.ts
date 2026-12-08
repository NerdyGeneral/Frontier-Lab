import { CONTENT } from '../content/catalog';
import { regionalEnergyTerms } from '../content/facility-regions';
import { FAB_RULES, FAB_TYPES, ROBOT_RULES } from '../content/industry/fabs';
import type { FabTypeDefinition } from '../content/industry/fabs';
import { INDUSTRY_RESEARCH_EFFECTS } from '../content/industry/industry-research';
import { INDUSTRY_SLOT_EFFECTS } from '../content/industry/industry-slots';
import type { CommodityId } from '../content/supply/commodities';
import { chipDesignValues, chipNativeExperts, chipNativePrecision } from '../content/wave4-hardware';
import type { AutomationId, SlotAssignment } from '../contracts/fleet';
import type { FabBatch, IndustryCommand, IndustrySlice, OwnedFab, RobotProgram } from '../contracts/industry';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CommandPayload, CommandQuote, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import type { ChipDesign } from '../contracts/wave4-hardware';
import { operationsSuspended } from '../core/cash-crisis';
import { formatMoney, formatUnits, mulDiv } from '../core/math';
import { getResourceCoverage, getSiteEnvelope } from './compute-pools';
import { eraOperationsModifiers } from './era-technology-effects';
import { constructionKitCount, fabSubstrateUnits, materialDiscountCents } from './construction-materials';
import { observeComputeReservation } from './compute-reservation-view';
import { researchKnownAt } from './era-technology-effects';
import { committedCompanyRackCount } from './industry-fab-capacity';
import { assetPerformanceBps } from './industry-reliability';
import { getIndustrySlot } from './industry-slots';
import { companyMaterialStock, consumeSupplyStock, orderMaterialsSummary, planOrderMaterials, recordMaterialPurchase, supplyActiveSinceWeek } from './industry-supply';
import type { OrderMaterialsPlan } from './industry-supply';
import { committedRackSlotsCU } from './rack-relocation';
import { formatWorkPoints } from './workforce-points';

export const FAB_COMMANDS = ['build_fab', 'set_fab_paused', 'order_fab_batch', 'cancel_fab_batch', 'start_robot_program', 'cancel_robot_program'] as const;
export const fabBatchId = (commandId: string) => 'chip-batch-' + commandId;
export const fabBuildFeeId = (id: string) => 'fab-build:' + id;
export const fabBatchFeeId = (id: string) => 'fab-batch:' + id;
export const robotProgramFeeId = (id: string) => 'robot-program:' + id;
export const fabType = (type: unknown) => FAB_TYPES.find(item => item.id === type);

const BPS = 10000;
const ROBOT_ARCHIVE_LIMIT = 12;
const reject = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });
const fabId = (commandId: string) => 'fab-' + commandId;
const programId = (commandId: string) => 'robot-' + commandId;
const opsId = (id: string) => 'fab-ops:' + id;
const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);
const liveBatch = (batch: FabBatch) => batch.status === 'queued' || batch.status === 'fabricating';
const liveProgram = (program: RobotProgram) => program.status === 'active' || program.status === 'suspended';
const batchOrder = (a: FabBatch, b: FabBatch) => a.orderedWeek - b.orderedWeek || byId(a, b);
const cleanName = (value: string) => value.trim().toLowerCase();
const isValidName = (value: string) => value.trim().length > 0 && value.trim().length <= 48 && !/[\u0000-\u001f\u007f]/.test(value);

function ownsFab(state: Readonly<GameState>, companyId: string, id: string) {
  const fab = state.slices.industry.fabs[id];
  return fab?.companyId === companyId ? fab : undefined;
}

function activeProgram(state: Readonly<GameState>, id: string) {
  return Object.values(state.slices.industry.robotPrograms).find(program => program.fabId === id && liveProgram(program));
}

export function fabLearningBps(completedRacks: number) {
  return FAB_RULES.learningSteps.findLast(([count]) => count <= completedRacks)?.[1] ?? 0;
}

export function fabOrderTerms(type: FabTypeDefinition, design: Pick<ChipDesign, 'spec' | 'successor' | 'qualifiedYieldBps' | 'designFeeCents'>, racks: number, rackFootprintCU: number,
  completedRacks: number, qualityBps: number, researchYieldBps = 0) {
  const values = chipDesignValues(design), effects = INDUSTRY_SLOT_EFFECTS['fabs.yield-controller'];
  const signedBonus = (qualityBps < 0 ? -1 : 1) * mulDiv(Math.abs(qualityBps), qualityBps < 0 ? effects.penaltyBps : effects.yieldBonusBps, BPS);
  const yieldBps = Math.min(FAB_RULES.maxYieldBps, (design.qualifiedYieldBps ?? 0) + type.yieldBonusBps + fabLearningBps(completedRacks) + signedBonus + researchYieldBps);
  const referenceUnitCents = mulDiv(rackFootprintCU, values.purchaseCentsPerCU, U);
  const unitCents = mulDiv(referenceUnitCents, FAB_RULES.ownedPriceBps, BPS, 'ceil');
  const setupCents = Math.max(FAB_RULES.minSetupCents, mulDiv(design.designFeeCents, FAB_RULES.setupBps, BPS));
  return { yieldBps, referenceUnitCents, unitCents, setupCents, paidCents: racks * unitCents + setupCents,
    rackFootprintCU, memoryMUPerCU: values.memoryMUPerCU };
}

export function fabWeeklyWork(racksPerWeek: number, staffBps: number, conditionBps: number, siteBps: number, boostBps: number, carry: number, researchBps = BPS): number {
  const normal = mulDiv(mulDiv(racksPerWeek * FAB_RULES.workPerRack, researchBps, BPS), staffBps * conditionBps * siteBps, BPS ** 3);
  return mulDiv(normal, BPS + boostBps, BPS) + carry;
}

export function robotBoostBps(usefulPercent: number, ind10: boolean, ind11: boolean): number {
  const bonuses = INDUSTRY_RESEARCH_EFFECTS.robotBoostBps;
  return Math.min(ROBOT_RULES.capBps, ROBOT_RULES.baseBps + usefulPercent * ROBOT_RULES.perUsefulPointBps
    + (ind10 ? bonuses.IND10 : 0) + (ind11 ? bonuses.IND11 : 0));
}

function robotAssignment(state: Readonly<GameState>, fab: OwnedFab) {
  return Object.values(state.slices.fleet.assignments).find(slot => slot.companyId === fab.companyId && slot.slotId === 'fabs.automation'
    && slot.siteId === fab.id && slot.status === 'active');
}

type FabOrder = Extract<IndustryCommand, { kind: 'order_fab_batch' }>;
function materialClaim(state: Readonly<GameState>, companyId: string, siteId: string, kind: CommodityId, quantity: number, week: number) {
  if (supplyActiveSinceWeek(state, companyId, week) === null) return undefined;
  const region = regionalEnergyTerms(state.slices.compute.facilities[siteId]?.region).worldRegion;
  return { kind, quantity, region, stock: companyMaterialStock(state, companyId, region, kind) };
}

/** Materials are optional: a claim is used only when regional stock covers all of it. */
function stocked<T extends ReturnType<typeof materialClaim>>(claim: T): T | undefined {
  return claim && claim.stock >= claim.quantity ? claim : undefined;
}

/** Batch terms with the substrate discount applied to each rack when substrate in stock is used. */
function withSubstrate(terms: ReturnType<typeof fabOrderTerms>, racks: number, materials: ReturnType<typeof materialClaim>): ReturnType<typeof fabOrderTerms> {
  const used = stocked(materials);
  if (!used) return terms;
  const unitCents = terms.unitCents - materialDiscountCents('substrate', used.quantity / racks, terms.unitCents);
  return { ...terms, unitCents, paidCents: racks * unitCents + terms.setupCents };
}

export function getFabBuildMaterials(state: Readonly<GameState>, siteId: string, type: FabTypeDefinition, companyId = state.playerCompanyId, week = state.week + 1) {
  return materialClaim(state, companyId, siteId, 'kits', constructionKitCount(type.buildCents), week);
}

function fabBatchMaterials(state: Readonly<GameState>, companyId: string, fab: OwnedFab, design: ChipDesign, racks: number, week: number) {
  return materialClaim(state, companyId, fab.siteId, 'substrate', fabSubstrateUnits(design, racks), week);
}

function orderRejection(state: Readonly<GameState>, p: FabOrder, companyId: string, content: GameContent, excludeCommandId?: string): Rejection | undefined {
  const fab = ownsFab(state, companyId, p.fabId);
  if (!fab || fab.status !== 'active') return reject('Choose one of your completed fabrication lines.');
  if (operationsSuspended(state, companyId)) return reject('Settle unpaid bills before funding a batch.', 'ARREARS');
  const design = state.slices.compute.chipDesigns[p.designId], type = fabType(fab.type)!;
  if (!design || design.companyId !== companyId || design.status !== 'validated' || design.qualifiedYieldBps === null) return reject('Choose an owned validated chip design.');
  if ((design.successor && !type.allowsSuccessors) || !type.allowedPrecisions.includes(chipNativePrecision(design.spec))
    || !type.allowedExperts.includes(chipNativeExperts(design.spec))) return reject('This fabrication line does not support this chip’s generation, native precision or expert routing.');
  if (!Number.isSafeInteger(p.racks) || p.racks < FAB_RULES.minRacksPerBatch || p.racks > FAB_RULES.maxRacksPerBatch) {
    return reject('Order between one and sixteen rack footprints.', 'INVALID_COMMAND');
  }
  const queued = state.queuedCommands.filter(command => command.id !== excludeCommandId && command.companyId === companyId
    && command.payload.kind === 'order_fab_batch' && command.payload.fabId === fab.id);
  if (queued.some(command => command.payload.kind === 'order_fab_batch' && command.payload.designId === p.designId
    && command.payload.location === p.location && command.payload.racks === p.racks)) return reject('This fabrication order is already queued.', 'ALREADY_ACTIVE');
  const live = Object.values(state.slices.industry.fabBatches).filter(batch => batch.fabId === fab.id && liveBatch(batch)).length;
  if (live + queued.length >= FAB_RULES.maxQueuedBatchesPerFab) return reject('This line has eight open batch orders.', 'CAPACITY_EXCEEDED');
  const destination = state.slices.compute.facilities[p.location];
  if (p.location !== 'colocation' && destination?.companyId !== companyId) return reject('Choose colocation or a site your company owns.');
  if (committedCompanyRackCount(state, companyId, excludeCommandId) + p.racks > content.infrastructure.maxRacksPerCompany) {
    return reject('This company has reserved its rack limit, including incoming batches.', 'CAPACITY_EXCEEDED');
  }
  if (destination && committedRackSlotsCU(state, companyId, p.location, content, excludeCommandId) + p.racks * content.infrastructure.rackCU > destination.slotsCU) {
    return reject('The destination has insufficient rack space after existing reservations.', 'CAPACITY_EXCEEDED');
  }
  return undefined;
}

/** Build price and materials: stock first, then, when the order includes materials, the market shortfall if it saves money. */
export function fabBuildPlan(state: Readonly<GameState>, p: { siteId: string; includeMaterials?: boolean }, type: FabTypeDefinition,
  companyId: string, week: number): { priceCents: number; materials: OrderMaterialsPlan | undefined } {
  const claim = getFabBuildMaterials(state, p.siteId, type, companyId, week);
  const materials = claim && planOrderMaterials(state, { companyId, region: claim.region, kind: 'kits', quantity: claim.quantity, week,
    include: p.includeMaterials === true, withoutCents: type.buildCents, discountCents: materialDiscountCents('kits', claim.quantity, type.buildCents) });
  return { priceCents: materials?.used ? type.buildCents - materials.discountCents : type.buildCents, materials };
}

function orderTerms(state: Readonly<GameState>, p: FabOrder, fab: OwnedFab, type: FabTypeDefinition, design: ChipDesign, content: GameContent, week: number) {
  const full = baseOrderTerms(state, p, fab, type, design, content);
  const claim = fabBatchMaterials(state, fab.companyId, fab, design, p.racks, week);
  if (!claim) return { terms: full, materials: undefined };
  const covered = withSubstrate(full, p.racks, { ...claim, stock: claim.quantity });
  const materials = planOrderMaterials(state, { companyId: fab.companyId, region: claim.region, kind: claim.kind, quantity: claim.quantity, week,
    include: p.includeMaterials === true, withoutCents: full.paidCents, discountCents: full.paidCents - covered.paidCents });
  return { terms: materials?.used ? covered : full, materials };
}

function baseOrderTerms(state: Readonly<GameState>, p: FabOrder, fab: OwnedFab, type: FabTypeDefinition, design: ChipDesign, content: GameContent) {
  return fabOrderTerms(type, design, p.racks, content.infrastructure.rackCU, fab.completedRacksByDesign[design.id] ?? 0,
    getIndustrySlot(state, fab.companyId, 'fabs.yield-controller', fab.id)?.qBps ?? 0,
    eraOperationsModifiers(state, fab.companyId, state.week, content).fabYieldDeltaBps);
}

function pendingBatch(p: FabOrder, companyId: string, commandId: string, orderedWeek: number, terms: ReturnType<typeof fabOrderTerms>): FabBatch {
  const id = fabBatchId(commandId);
  return { ...terms, id, companyId, fabId: p.fabId, designId: p.designId, racks: p.racks, location: p.location, paymentFactId: fabBatchFeeId(id),
    orderedWeek, workRequired: p.racks * FAB_RULES.workPerRack, workDone: 0, status: 'queued', completedWeek: null };
}

function estimateFabArrival(state: Readonly<GameState>, fab: OwnedFab, batch: FabBatch, commandId: string, content: GameContent) {
  const due = state.queuedCommands.filter(command => command.companyId === batch.companyId && command.id !== commandId && command.issuedForWeek <= batch.orderedWeek);
  const cancellations = new Set(due.flatMap(command => command.payload.kind === 'cancel_fab_batch' ? [command.payload.batchId] : []));
  const existing = Object.values(state.slices.industry.fabBatches).filter(row => row.fabId === fab.id && liveBatch(row)
    && !cancellations.has(row.id) && batchOrder(row, batch) < 0);
  const pendingWork = due.reduce((total, command) => {
    if (command.payload.kind !== 'order_fab_batch' || command.payload.fabId !== fab.id) return total;
    const week = Math.max(state.week, command.issuedForWeek);
    return week < batch.orderedWeek || week === batch.orderedWeek && fabBatchId(command.id).localeCompare(batch.id) < 0
      ? total + command.payload.racks * FAB_RULES.workPerRack : total;
  }, 0);
  const workAhead = existing.reduce((sum, row) => sum + row.workRequired - row.workDone, pendingWork);
  const paused = due.reduce((status, command) => command.payload.kind === 'set_fab_paused' && command.payload.fabId === fab.id ? command.payload.paused : status, fab.paused);
  if (paused || operationsSuspended(state, batch.companyId)) return { workAhead, estimatedArrivalWeek: null };
  const industry = structuredClone(state.slices.industry);
  industry.fabs[fab.id].paused = paused;
  for (const id of cancellations) if (industry.fabBatches[id]) industry.fabBatches[id].status = 'cancelled';
  industry.fabBatches[batch.id] = batch;
  const snapshot = { ...state, week: batch.orderedWeek, slices: { ...state.slices, industry } };
  try {
    const observed = observeComputeReservation(snapshot, batch.companyId, content);
    if (observed) {
      advanceFabs(snapshot, industry, { week: batch.orderedWeek, phase: 'execute', content, facts: [],
        resources: { requests: observed.requests, staffGrants: observed.staffGrants, computeGrants: observed.grants },
        random: { draw: () => { throw new Error('The fabrication estimate cannot advance the random stream.'); } } });
      const weeklyWork = industry.fabs[fab.id].lastWeek?.workAvailable ?? 0;
      if (weeklyWork > 0) return { workAhead, estimatedArrivalWeek: batch.orderedWeek + Math.ceil((workAhead + batch.workRequired) / weeklyWork) };
    }
  } catch { /* Preserve paid terms if a legacy resource frame cannot be projected. */ }
  return { workAhead, estimatedArrivalWeek: null };
}

export function getFabOrderQuote(state: Readonly<GameState>, payload: Omit<FabOrder, 'kind'>, companyId = state.playerCompanyId, content = CONTENT,
  commandId = 'command-' + state.nextId, orderWeek = state.week + 1): {
    accepted: boolean;
    reason: Rejection | undefined;
    terms: ReturnType<typeof fabOrderTerms> | null;
    estimatedArrivalWeek: number | null;
    workAhead: number;
    materials?: NonNullable<ReturnType<typeof fabBatchMaterials>>;
    /** The batch price with and without the substrate discount, whichever applies now. */
    withStockCents?: number;
    withoutStockCents?: number;
    /** Where the substrate comes from and what buying it with the order costs. */
    materialsPlan?: OrderMaterialsPlan;
  } {
  const p = { ...payload, kind: 'order_fab_batch' as const };
  const reason = orderRejection(state, p, companyId, content, commandId);
  const fab = ownsFab(state, companyId, p.fabId), type = fabType(fab?.type), design = state.slices.compute.chipDesigns[p.designId];
  if (!fab || !type || !design || design.companyId !== companyId || !Number.isSafeInteger(p.racks) || p.racks < 1 || p.racks > FAB_RULES.maxRacksPerBatch) {
    return { accepted: false, reason, terms: null, estimatedArrivalWeek: null, workAhead: 0 };
  }
  const materials = fabBatchMaterials(state, companyId, fab, design, p.racks, orderWeek);
  const full = baseOrderTerms(state, p, fab, type, design, content), { terms, materials: materialsPlan } = orderTerms(state, p, fab, type, design, content, orderWeek);
  const prices = materials ? { withStockCents: withSubstrate(full, p.racks, { ...materials, stock: materials.quantity }).paidCents, withoutStockCents: full.paidCents } : {};
  const timing = reason ? { workAhead: 0, estimatedArrivalWeek: null }
    : estimateFabArrival(state, fab, pendingBatch(p, companyId, commandId, Math.max(state.week, orderWeek), terms), commandId, content);
  return { accepted: !reason, reason, terms, ...timing, ...(materials ? { materials, ...prices } : {}), ...(materialsPlan ? { materialsPlan } : {}) };
}

export function getFabView(state: Readonly<GameState>, companyId = state.playerCompanyId) {
  const { fabs, fabBatches, robotPrograms } = state.slices.industry;
  return { fabs: Object.values(fabs).filter(fab => fab.companyId === companyId).sort(byId),
    batches: Object.values(fabBatches).filter(batch => batch.companyId === companyId).sort((a, b) => batchOrder(b, a)),
    programs: Object.values(robotPrograms).filter(program => program.companyId === companyId).sort((a, b) => b.startWeek - a.startWeek || byId(a, b)),
    types: FAB_TYPES };
}

export function validateFabCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const { payload: p, companyId } = command;
  if (p.kind === 'order_fab_batch') return orderRejection(state, p, companyId, content, command.id);
  const remaining = state.queuedCommands.filter(other => other.id !== command.id && other.companyId === companyId);
  if (p.kind === 'set_fab_paused') {
    const fab = ownsFab(state, companyId, p.fabId);
    if (!fab) return reject('Choose one of the company’s fabrication lines.');
    if (fab.paused === p.paused || remaining.some(other => other.payload.kind === p.kind && other.payload.fabId === p.fabId)) {
      return reject('This fabrication line already has this state or a pending change.', 'ALREADY_ACTIVE');
    }
    if (!p.paused && operationsSuspended(state, companyId)) return reject('Settle unpaid bills before resuming fabrication.', 'ARREARS');
    return;
  }
  if (p.kind === 'cancel_fab_batch') {
    const batch = state.slices.industry.fabBatches[p.batchId];
    if (!batch || batch.companyId !== companyId || !liveBatch(batch)) return reject('Choose one of your unfinished fab batches.');
    if (remaining.some(other => other.payload.kind === p.kind && other.payload.batchId === p.batchId)) return reject('Cancellation is already queued.', 'ALREADY_ACTIVE');
    return;
  }
  if (p.kind === 'cancel_robot_program') {
    const program = state.slices.industry.robotPrograms[p.programId];
    if (!program || program.companyId !== companyId || !liveProgram(program)) return reject('Choose one of your unfinished robot programs.');
    if (remaining.some(other => other.payload.kind === p.kind && other.payload.programId === p.programId)) return reject('Cancellation is already queued.', 'ALREADY_ACTIVE');
    return;
  }
  if (operationsSuspended(state, companyId)) return reject('Settle unpaid bills before funding fabrication.', 'ARREARS');
  if (p.kind === 'build_fab') {
    const type = fabType(p.type);
    if (!type || !researchKnownAt(state, companyId, type.requiredResearch)) return reject(`Complete ${type?.requiredResearch ?? 'the required research'} before building this fab.`);
    const site = state.slices.compute.facilities[p.siteId];
    if (site?.companyId !== companyId || site.status !== 'active') return reject('Choose an active site your company owns.');
    if (!isValidName(p.name)) return reject('Use a fab name between 1 and 48 characters without control characters.', 'INVALID_NAME');
    const owned = Object.values(state.slices.industry.fabs).filter(fab => fab.companyId === companyId);
    const queued = remaining.filter(other => other.payload.kind === 'build_fab');
    if (owned.some(fab => cleanName(fab.name) === cleanName(p.name)) || queued.some(other => other.payload.kind === 'build_fab'
      && cleanName(other.payload.name) === cleanName(p.name))) return reject('This company already has a fab with that name.', 'ALREADY_ACTIVE');
    if (owned.length + queued.length >= FAB_RULES.maxFabsPerCompany) return reject('This company has reached its fab limit.', 'CAPACITY_EXCEEDED');
    if (committedRackSlotsCU(state, companyId, site.id, content, command.id) + FAB_RULES.siteSlotsCU[type.id] > site.slotsCU) {
      return reject('The fab needs more unreserved rack space at this site.', 'CAPACITY_EXCEEDED');
    }
    return;
  }
  if (p.kind === 'start_robot_program') {
    if (!researchKnownAt(state, companyId, ROBOT_RULES.requiredResearch)) return reject('Complete Factory sandbox qualification (IND7) to fund a robot program.');
    const fab = ownsFab(state, companyId, p.fabId), run = state.slices.models.sandboxRuns?.[p.sandboxRunId];
    if (!fab || fab.status !== 'active') return reject('Choose one of your completed fabrication lines.');
    if (!ROBOT_RULES.programWeeks.includes(p.termWeeks)) return reject('Choose a 4, 8, 12, or 26 week term.', 'INVALID_COMMAND');
    if (activeProgram(state, fab.id) || remaining.some(other => other.payload.kind === p.kind && other.payload.fabId === fab.id)) {
      return reject('This fab already has an unfinished or queued robot program.', 'ALREADY_ACTIVE');
    }
    if (!run || run.companyId !== companyId || run.environmentId !== ROBOT_RULES.sandboxEnvironment || run.status !== 'complete' || !run.result?.qualified
      || robotAssignment(state, fab)?.modelId !== run.modelId) return reject('Use a qualified factory run by the exact model assigned to this fab’s automation slot.');
    return;
  }
  return reject('Choose a fabrication line, batch or robot command.', 'INVALID_COMMAND');
}

function boostForRun(state: Readonly<GameState>, companyId: string, sandboxRunId: string) {
  return robotBoostBps(state.slices.models.sandboxRuns![sandboxRunId].result!.usefulPercent,
    researchKnownAt(state, companyId, 'IND10'), researchKnownAt(state, companyId, 'IND11'));
}

export function quoteFabCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): CommandQuote {
  const p = command.payload;
  if (p.kind === 'build_fab') {
    const type = fabType(p.type)!;
    const { priceCents, materials } = fabBuildPlan(state, p, type, command.companyId, command.issuedForWeek);
    return { upfrontCostCents: priceCents + (materials?.materialsCents ?? 0), weeklyCostDeltaCents: type.upkeepCentsPerWeek,
      summary: `${type.name} occupies ${formatUnits(FAB_RULES.siteSlotsCU[type.id])} CU of rack space. Allow at least ${type.buildWeeks} weeks and ${formatWorkPoints(type.buildStaffWeeks)} Operations points. Commissioning starts weekly upkeep, half priced by the energy index.${orderMaterialsSummary(materials)}` };
  }
  if (p.kind === 'order_fab_batch') {
    const id = command.id === 'preview' ? 'command-' + state.nextId : command.id;
    const quote = getFabOrderQuote(state, p, command.companyId, content, id, command.issuedForWeek), terms = quote.terms!;
    return { upfrontCostCents: terms.paidCents + (quote.materialsPlan?.materialsCents ?? 0), weeklyCostDeltaCents: 0,
      summary: `${p.racks} racks at ${formatMoney(terms.unitCents)} each, ${formatMoney(terms.setupCents)} setup, ${(terms.yieldBps / 100).toFixed(2)}% fixed yield. ${quote.estimatedArrivalWeek === null ? 'Inventory delivery depends on productive fabrication time.' : `Estimated inventory delivery in Week ${quote.estimatedArrivalWeek}.`}${orderMaterialsSummary(quote.materialsPlan)}` };
  }
  if (p.kind === 'start_robot_program') {
    return { upfrontCostCents: p.termWeeks * ROBOT_RULES.feeCentsPerWeek, weeklyCostDeltaCents: 0,
      summary: `Prepay ${p.termWeeks} operating weeks for ${boostForRun(state, command.companyId, p.sandboxRunId) / 100}% more fab throughput. The assigned model still needs its normal serving capacity.` };
  }
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: p.kind === 'set_fab_paused'
    ? p.paused ? 'Pause this line while retaining its work. Upkeep continues.' : 'Resume fabrication using the paid queue.'
    : 'Cancel the remaining work. Paid fees are retained.' };
}

function expense(state: Readonly<GameState>, command: GameCommand, id: string, sourceId: string,
  amountCents: number, label: string, category: LedgerFact['category']): LedgerFact {
  return { id, sourceId, companyId: command.companyId, week: state.week, kind: 'expense', category, amountCents, label };
}

/** Buy the planned shortfall with the order, then consume everything the order uses. Returns the purchase charge, if any. */
function takeOrderMaterials(industry: IndustrySlice, plan: OrderMaterialsPlan, companyId: string, week: number, commandId: string, consumerId: string): LedgerFact[] {
  const facts = plan.bought ? [recordMaterialPurchase(industry, { companyId, region: plan.region, kind: plan.kind, quantity: plan.bought,
    unitCents: plan.unitCents, week, commandId }, 'Materials bought with the order')] : [];
  consumeSupplyStock(industry, { companyId, region: plan.region, kind: plan.kind, quantity: plan.quantity, week, consumerId });
  return facts;
}

/** The materials discount is part of the order's own charge; its label records the amount. */
const discountLabel = (plan: OrderMaterialsPlan | undefined) => plan ? ` (materials discount ${formatMoney(plan.discountCents)})` : '';

export function applyFabCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): DomainResult {
  const { payload: p, companyId } = command, industry = structuredClone(state.slices.industry);
  const facts: LedgerFact[] = [];
  if (p.kind === 'build_fab') {
    const type = fabType(p.type)!, id = fabId(command.id), buildFactId = fabBuildFeeId(id);
    const { priceCents, materials: plan } = fabBuildPlan(state, p, type, companyId, state.week);
    const materials = plan?.used ? plan : undefined;
    if (materials) facts.push(...takeOrderMaterials(industry, materials, companyId, state.week, command.id, id));
    industry.fabs[id] = { id, companyId, name: p.name.trim(), type: p.type, siteId: p.siteId, status: 'building', paused: false,
      ...(materials ? { materials: { kits: materials.quantity, consumedWeek: state.week } } : {}),
      startedWeek: state.week, readyWeek: null, buildPaidCents: priceCents, buildFactId, buildElapsedWeeks: 0,
      buildWeeksRequired: type.buildWeeks, buildStaffCompleted: 0, buildStaffRequired: type.buildStaffWeeks,
      siteSlotsCU: FAB_RULES.siteSlotsCU[type.id], completedRacksByDesign: {}, lastOrder: null, workCarry: 0, lastWeek: null };
    facts.push(expense(state, command, buildFactId, id, priceCents, p.name.trim() + ': fab construction' + discountLabel(materials), 'capital'));
  } else if (p.kind === 'set_fab_paused') industry.fabs[p.fabId].paused = p.paused;
  else if (p.kind === 'order_fab_batch') {
    const fab = industry.fabs[p.fabId], design = state.slices.compute.chipDesigns[p.designId];
    const { terms, materials: plan } = orderTerms(state, p, fab, fabType(fab.type)!, design, content, state.week);
    const batch = pendingBatch(p, companyId, command.id, state.week, terms);
    const materials = plan?.used ? plan : undefined;
    if (materials) {
      facts.push(...takeOrderMaterials(industry, materials, companyId, state.week, command.id, batch.id));
      batch.substrate = { region: materials.region, units: materials.quantity };
    }
    industry.fabBatches[batch.id] = batch;
    fab.lastOrder = { designId: p.designId, location: p.location };
    facts.push(expense(state, command, batch.paymentFactId, batch.id, terms.paidCents, fab.name + ': rack fabrication' + discountLabel(materials), 'capital'));
  } else if (p.kind === 'cancel_fab_batch') industry.fabBatches[p.batchId].status = 'cancelled';
  else if (p.kind === 'start_robot_program') {
    const run = state.slices.models.sandboxRuns![p.sandboxRunId], id = programId(command.id), paymentFactId = robotProgramFeeId(id);
    const feeCents = p.termWeeks * ROBOT_RULES.feeCentsPerWeek;
    industry.robotPrograms[id] = { id, companyId, fabId: p.fabId, sandboxRunId: run.id, modelId: run.modelId,
      boostBps: boostForRun(state, companyId, run.id), termWeeks: p.termWeeks, startWeek: state.week, weeksRun: 0, endedWeek: null,
      feeCents, paymentFactId, status: 'active', suspendedReason: '' };
    facts.push(expense(state, command, paymentFactId, id, feeCents, industry.fabs[p.fabId].name + ': robot program', 'operating'));
  } else if (p.kind === 'cancel_robot_program') {
    const program = industry.robotPrograms[p.programId];
    program.status = 'cancelled';
    program.endedWeek = state.week;
    program.suspendedReason = '';
  } else return {};
  return { updates: { industry }, facts };
}

export function fabRequests(state: Readonly<GameState>): WorkRequest[] {
  const hasQueue = new Set(Object.values(state.slices.industry.fabBatches).filter(liveBatch).map(batch => batch.fabId));
  const requests: WorkRequest[] = [];
  for (const fab of Object.values(state.slices.industry.fabs).sort(byId)) {
    if (fab.paused || operationsSuspended(state, fab.companyId)) continue;
    const construct = fab.status === 'building', type = fabType(fab.type)!;
    if (!construct && (!hasQueue.has(fab.id) || !assetPerformanceBps(state, 'fab:' + fab.id, state.week))) continue;
    const staffWeeks = construct ? Math.min(U, fab.buildStaffRequired - fab.buildStaffCompleted) : type.operatingHardwareStaff;
    if (!staffWeeks) continue;
    requests.push({ id: construct ? fabBuildFeeId(fab.id) : opsId(fab.id), taskId: fab.id, companyId: fab.companyId,
      category: 'development', normalizedWorkCUw: 0, memoryMU: 0, poolId: 'auto', priority: construct ? 17 : 16,
      staffDemand: [{ role: construct ? 'infrastructure' : 'hardware', staffWeeks }] });
  }
  return requests;
}

function robotState(state: Readonly<GameState>, fab: OwnedFab, program: RobotProgram): string {
  const assignment = robotAssignment(state, fab);
  if (assignment?.modelId !== program.modelId) return 'Reassign the same qualified model to resume this program.';
  if (state.slices.fleet.receipts[assignment.id]?.week !== state.week || !getIndustrySlot(state, fab.companyId, 'fabs.automation', fab.id, state.week)?.funded) {
    return 'The assigned model did not receive enough serving capacity for automation.';
  }
  return '';
}

export function advanceFabs(state: Readonly<GameState>, industry: IndustrySlice, ctx: ModuleContext): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  const grants = new Map(ctx.resources.staffGrants.map(grant => [grant.requestId, grant.grants]));
  const programs = new Map(Object.values(industry.robotPrograms).filter(liveProgram).map(program => [program.fabId, program]));
  const siteEnvelopes = new Map<string, ReturnType<typeof getSiteEnvelope>>();
  for (const fab of Object.values(industry.fabs).sort(byId)) {
    const paused = fab.paused || operationsSuspended(state, fab.companyId), type = fabType(fab.type)!;
    if (fab.status === 'building') {
      if (paused) continue;
      fab.buildElapsedWeeks = Math.min(fab.buildWeeksRequired, fab.buildElapsedWeeks + 1);
      fab.buildStaffCompleted += grants.get(fabBuildFeeId(fab.id))?.find(grant => grant.role === 'infrastructure')?.staffWeeks ?? 0;
      if (fab.buildElapsedWeeks === fab.buildWeeksRequired && fab.buildStaffCompleted === fab.buildStaffRequired) {
        fab.status = 'active';
        fab.readyWeek = ctx.week;
        messages.push({ companyId: fab.companyId, category: 'delivery', message: `${fab.name} finished construction and can accept fabrication orders.` });
      }
      continue;
    }
    const queue = Object.values(industry.fabBatches).filter(batch => batch.fabId === fab.id && liveBatch(batch)).sort(batchOrder);
    const performance = assetPerformanceBps(state, 'fab:' + fab.id, ctx.week);
    const program = programs.get(fab.id);
    const suspension = program ? robotState(state, fab, program) : '';
    const boost = program && !suspension ? program.boostBps : 0;
    const staffed = grants.get(opsId(fab.id))?.find(grant => grant.role === 'hardware')?.staffWeeks ?? 0;
    const staffing = mulDiv(getResourceCoverage(staffed, type.operatingHardwareStaff), BPS, U);
    let envelope = siteEnvelopes.get(fab.siteId);
    if (queue.length && !envelope) { envelope = getSiteEnvelope(state, fab.siteId, ctx.content); siteEnvelopes.set(fab.siteId, envelope); }
    const site = envelope ? mulDiv(Math.min(envelope.powerCoverage, envelope.coolingCoverage), BPS, U) : BPS;
    const work = !paused && performance && queue.length ? fabWeeklyWork(type.rateRacksPerWeek, staffing, performance, site, boost, fab.workCarry,
      eraOperationsModifiers(state, fab.companyId, ctx.week, ctx.content).fabWorkBps) : 0;
    let left = work;
    for (const batch of queue) {
      if (!left) break;
      const applied = Math.min(left, batch.workRequired - batch.workDone);
      left -= applied;
      batch.workDone += applied;
      if (batch.workDone === batch.workRequired) {
        batch.status = 'complete';
        batch.completedWeek = ctx.week;
        const completed = fab.completedRacksByDesign[batch.designId] ?? 0;
        fab.completedRacksByDesign[batch.designId] = completed + batch.racks;
        messages.push({ companyId: fab.companyId, category: 'delivery', message: `${fab.name} completed ${batch.racks} rack${batch.racks === 1 ? '' : 's'} at ${batch.yieldBps / 100}% yield. Inventory arrives next week.` });
      } else batch.status = 'fabricating';
    }
    fab.workCarry = queue.some(liveBatch) ? left : 0;
    const bottleneck = paused ? 'Fabrication is paused.' : !queue.length ? 'No batch is queued.' : !performance ? 'Offline for overhaul.'
      : !staffing ? 'Waiting for Hardware staff.' : site < BPS ? 'The site power or cooling envelope limits fabrication.' : '';
    fab.lastWeek = { week: ctx.week, workAvailable: work, workUsed: work - left, robotBoostBps: boost, conditionPerformanceBps: performance, bottleneck };
  }
  return messages;
}

export function resolveFabs(state: Readonly<GameState>, industry: IndustrySlice, ctx: ModuleContext): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const program of Object.values(industry.robotPrograms).filter(liveProgram).sort(byId)) {
    const fab = industry.fabs[program.fabId], reason = robotState(state, fab, program);
    if (reason) {
      if (program.status !== 'suspended') {
        program.lastSuspension = { week: ctx.week, reason };
        messages.push({ companyId: program.companyId, category: 'project', message: `${fab.name} robot program suspended. ${reason}` });
      }
      program.status = 'suspended';
      program.suspendedReason = reason;
      continue;
    }
    program.status = 'active';
    program.suspendedReason = '';
    program.weeksRun++;
    if (program.weeksRun < program.termWeeks) continue;
    program.status = 'complete';
    program.endedWeek = ctx.week;
    messages.push({ companyId: program.companyId, category: 'project', message: `${fab.name} finished its ${program.termWeeks}-week robot program.` });
  }
  for (const companyId of Object.keys(industry.companies)) {
    const history = Object.values(industry.fabBatches).filter(batch => batch.companyId === companyId && !liveBatch(batch)).sort((a, b) => batchOrder(b, a));
    // Retain everything still waiting for the compute-side inventory mirror.
    for (const batch of history.slice(FAB_RULES.maxCompletedBatchesKept)) {
      if (batch.status === 'cancelled' || state.slices.compute.chipBatches[batch.id]) delete industry.fabBatches[batch.id];
    }
    const programs = Object.values(industry.robotPrograms).filter(program => program.companyId === companyId && !liveProgram(program))
      .sort((a, b) => (b.endedWeek ?? 0) - (a.endedWeek ?? 0) || byId(a, b));
    for (const program of programs.slice(ROBOT_ARCHIVE_LIMIT)) delete industry.robotPrograms[program.id];
  }
  return messages;
}

export function fabUpkeepEntries(state: Readonly<GameState>) {
  return Object.values(state.slices.industry?.fabs ?? {}).filter(fab => fab.status === 'active').sort(byId).map(fab => ({
    fabId: fab.id, companyId: fab.companyId, siteId: fab.siteId, upkeepCents: fabType(fab.type)!.upkeepCentsPerWeek,
  }));
}

export function fabAutomationCandidate(state: GameState, assignment: SlotAssignment, automationId: AutomationId): CommandPayload | undefined {
  const scope = assignment.siteId;
  const fab = scope ? ownsFab(state, assignment.companyId, scope) : undefined;
  if (!fab || fab.status !== 'active' || fab.paused) return;
  if (automationId === 'fab-batch-scheduling' && fab.lastOrder) {
    const remaining = Object.values(state.slices.industry.fabBatches).filter(batch => batch.fabId === fab.id && liveBatch(batch))
      .reduce((sum, batch) => sum + batch.workRequired - batch.workDone, 0);
    if (remaining > (fab.lastWeek?.workAvailable ?? 0) || state.queuedCommands.some(command => command.payload.kind === 'order_fab_batch'
      && command.payload.fabId === fab.id)) return;
    return { kind: 'order_fab_batch', fabId: fab.id, ...fab.lastOrder, racks: fabType(fab.type)!.rateRacksPerWeek * 2, includeMaterials: true };
  }
  if (automationId === 'robot-program-renewal' && !activeProgram(state, fab.id)) {
    const previous = Object.values(state.slices.industry.robotPrograms).filter(program => program.fabId === fab.id)
      .sort((a, b) => b.startWeek - a.startWeek || byId(a, b))[0];
    if (previous?.status === 'complete' && previous.modelId === assignment.modelId) {
      return { kind: 'start_robot_program', fabId: fab.id, sandboxRunId: previous.sandboxRunId, termWeeks: previous.termWeeks };
    }
  }
}

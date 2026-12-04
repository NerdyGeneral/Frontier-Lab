import { CLOUD_RULES, CLOUD_TEMPLATES, SPOT_DEMAND_TABLE } from '../content/industry/cloud-market';
import type { CloudTemplate } from '../content/industry/cloud-market';
import type { CloudContract, IndustrySlice } from '../contracts/industry';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import { operationsSuspended } from '../core/cash-crisis';
import { checkedAdd, formatMoney, formatUnits, mulDiv } from '../core/math';
import { getComputePools } from './compute-pools';
import { emptyIndustryCompany } from './industry-state';
import { hasResearch } from './research';
import { getIndustrySlot } from './industry-slots';

export function cloudTemplate(id: string): CloudTemplate | undefined {
  return CLOUD_TEMPLATES.find(row => row.id === id);
}

export function spotDemandFactorBps(priceCents: number): number {
  const ratio = mulDiv(priceCents, 10_000, CLOUD_RULES.spotBenchmarkCentsPerCUWeek);
  const index = SPOT_DEMAND_TABLE.findIndex(([threshold]) => ratio < threshold);
  if (index === 0) return SPOT_DEMAND_TABLE[0][1];
  if (index === -1) return SPOT_DEMAND_TABLE.at(-1)![1];
  const [low, highFactor] = SPOT_DEMAND_TABLE[index - 1];
  const [high, lowFactor] = SPOT_DEMAND_TABLE[index];
  return highFactor - mulDiv(highFactor - lowFactor, ratio - low, high - low, 'ceil');
}

export function cloudSpotPotential(industry: Readonly<IndustrySlice>, week: number): number {
  if (industry.cloud.openedWeek == null || week < industry.cloud.openedWeek) return 0;
  const intervals = Math.floor((week - industry.cloud.openedWeek) / CLOUD_RULES.tenderEpochWeeks);
  return Math.min(CLOUD_RULES.spotPotentialCapCU, CLOUD_RULES.spotPotentialBaseCU + intervals * CLOUD_RULES.spotPotentialGrowthCUPer4Weeks);
}

function ownedPool(state: Readonly<GameState>, companyId: string, poolId: string, content: GameContent) {
  return getComputePools(state, companyId, content).find(pool => pool.id === poolId && pool.ownership === 'owned');
}

export function cloudTenderProblem(state: Readonly<GameState>, companyId: string, tenderId: string, poolId: string, content: GameContent,
  issuedForWeek = state.week + 1, commandId?: string): Rejection | undefined {
  if (!hasResearch(state, companyId, 'IND6')) return { code: 'NOT_READY', message: 'Complete Compute resale before selling time on owned hardware.' };
  const tender = state.slices.industry.cloud.tenders[tenderId];
  const template = tender && cloudTemplate(tender.templateId);
  if (!tender || !template || issuedForWeek > tender.expiresWeek) return { code: 'NOT_READY', message: 'This tender has expired. Choose a current offer.' };
  if (tender.claimedBy || state.queuedCommands.some(other => other.id !== commandId && other.payload.kind === 'accept_cloud_tender'
    && other.payload.tenderId === tenderId)) return { code: 'ALREADY_ACTIVE', message: 'This tender has already been claimed.' };
  if (!hasResearch(state, companyId, template.requiredResearch)) return { code: 'NOT_READY', message: 'Complete the required industry research before accepting this tender.' };
  const pool = ownedPool(state, companyId, poolId, content);
  if (!pool) return { code: 'NOT_READY', message: 'Choose one of your connected owned compute pools.' };
  if (template.precision !== null && template.precision !== (pool.chipPrecision ?? 'bf16')) return { code: 'NOT_READY', message: `This tender requires native ${template.precision.toUpperCase()} hardware.` };
  const memory = pool.chipMemoryMUPerCU ?? content.hardware.find(row => row.id === pool.hardwareId)?.memoryMUPerCU
    ?? (pool.singleRackCU > 0 ? mulDiv(pool.singleRackMemoryMU, U, pool.singleRackCU) : 0);
  if (memory < template.minMemoryMUPerCU) return { code: 'MISSING_MEMORY', message: 'This pool has too little native memory per CU for the tender.' };
  const active = Object.values(state.slices.industry.cloudContracts).filter(contract => contract.companyId === companyId && contract.status === 'active');
  const queued = state.queuedCommands.filter(other => other.id !== commandId && other.companyId === companyId && other.payload.kind === 'accept_cloud_tender');
  if (active.length + queued.length >= CLOUD_RULES.maxActiveContractsPerCompany) return { code: 'CAPACITY_EXCEEDED', message: 'This lab has reached its active compute contract limit.' };
  const reserved = active.filter(contract => contract.poolId === poolId).reduce((total, contract) => total + contract.cu, 0)
    + queued.reduce((total, other) => {
      if (other.payload.kind !== 'accept_cloud_tender' || other.payload.poolId !== poolId) return total;
      const nextTender = state.slices.industry.cloud.tenders[other.payload.tenderId];
      return total + (cloudTemplate(nextTender?.templateId)?.cu ?? 0);
    }, 0);
  if (pool.nominalCU - reserved < template.cu) return { code: 'CAPACITY_EXCEEDED', message: 'The owned pool has too little uncommitted capacity for this tender.' };
}

export function validateCloudCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const { payload, companyId } = command;
  if (payload.kind === 'accept_cloud_tender') return cloudTenderProblem(state, companyId, payload.tenderId, payload.poolId, content, command.issuedForWeek, command.id);
  if (payload.kind !== 'set_cloud_spot_offer') return { code: 'INVALID_COMMAND', message: 'Choose a compute market action.' };
  if (!hasResearch(state, companyId, 'IND6')) return { code: 'NOT_READY', message: 'Complete Compute resale first.' };
  if (payload.usePlanner && !getIndustrySlot(state, companyId, 'sites.capacity-planner')?.assignment.automation['cloud-spot-pricing'])
    return { code: 'NOT_READY', message: 'Enable spot pricing on the capacity planner before handing over this offer.' };
  if (payload.maxCU && !ownedPool(state, companyId, payload.poolId, content)) return { code: 'NOT_READY', message: 'Choose a connected owned pool for the spot offer.' };
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === companyId && other.payload.kind === payload.kind))
    return { code: 'ALREADY_ACTIVE', message: 'A change to the spot offer is already queued.' };
  const current = state.slices.industry.companies[companyId]?.spotOffer;
  if (payload.maxCU ? current?.maxCU === payload.maxCU && current.priceCents === payload.priceCents && current.poolId === payload.poolId
    && current.setBy === (payload.usePlanner ? 'slot' : 'player') : !current)
    return { code: 'NO_IMPROVEMENT', message: 'This order does not change the spot offer.' };
}

export function quoteCloudCommand(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const { payload } = command;
  if (payload.kind === 'accept_cloud_tender') {
    const template = cloudTemplate(state.slices.industry.cloud.tenders[payload.tenderId].templateId)!;
    const full = mulDiv(template.cu, template.rateCentsPerCUWeek, U);
    return { upfrontCostCents: 0, weeklyCostDeltaCents: -full,
      summary: `Reserve ${formatUnits(template.cu)} owned CU for ${template.termWeeks} weeks at ${formatMoney(full)} per fully delivered week. The work draws from serving allocation after your own products. Misses cost 25% of a week’s fee, and two in a row end the contract with an additional 50% penalty.` };
  }
  if (payload.kind === 'set_cloud_spot_offer') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: payload.maxCU ? `Offer up to ${formatUnits(payload.maxCU)} owned CU at ${formatMoney(payload.priceCents)} per CU-week. Lower offers clear first. Reserved compute costs money even without a buyer.` : 'Withdraw the standing compute offer.' };
  throw new Error('Expected a compute market command.');
}

export function applyCloudCommand(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const { payload, companyId } = command;
  const industry = structuredClone(state.slices.industry);
  if (payload.kind === 'accept_cloud_tender') {
    const tender = industry.cloud.tenders[payload.tenderId], template = cloudTemplate(tender.templateId)!;
    const id = `compute-contract:${command.id}`;
    tender.claimedBy = companyId;
    industry.cloudContracts[id] = {
      id, tenderId: tender.id, templateId: template.id, companyId, poolId: payload.poolId,
      cu: template.cu, rateCentsPerCUWeek: template.rateCentsPerCUWeek, termWeeks: template.termWeeks,
      precision: template.precision, workloadKind: template.workloadKind,
      startWeek: state.week + 1, weeksServed: 0, consecutiveMisses: 0, misses: 0,
      earnedCents: 0, penaltyCents: 0, status: 'active', endedWeek: null, last: null,
    };
  } else if (payload.kind === 'set_cloud_spot_offer') {
    const account = industry.companies[companyId] ??= emptyIndustryCompany(companyId);
    account.spotOffer = payload.maxCU ? { priceCents: payload.priceCents, maxCU: payload.maxCU, poolId: payload.poolId,
      setBy: payload.usePlanner ? 'slot' : 'player' } : null;
  }
  return { updates: { industry } };
}

const tenantRequestId = (id: string) => `cloud-tenant:${id}`;
const spotRequestId = (companyId: string) => `cloud-spot:${companyId}`;
function tenantRequest(id: string, companyId: string, poolId: string, cu: number, priority: number,
  workloadKind: 'inference' | 'training', precision: CloudTemplate['precision']): WorkRequest {
  return { id, companyId, poolId, taskId: id, priority, category: 'serving', workloadKind,
    normalizedWorkCUw: cu, memoryMU: mulDiv(cu, CLOUD_RULES.memoryMUPerCU, U), headroomBps: 0,
    modelFit: { precision: precision === 'fp8' ? 'int8' : precision === 'int4' ? 'int4' : 'full', context: 'standard', experts: 0 } };
}

export function cloudWorkRequests(state: Readonly<GameState>, ctx: ModuleContext): WorkRequest[] {
  const requests: WorkRequest[] = [];
  for (const contract of Object.values(state.slices.industry.cloudContracts)) {
    if (contract.status !== 'active' || contract.startWeek > ctx.week || operationsSuspended(state, contract.companyId)) continue;
    requests.push(tenantRequest(tenantRequestId(contract.id), contract.companyId, contract.poolId, contract.cu,
      CLOUD_RULES.requestPriority, contract.workloadKind, contract.precision));
  }
  for (const { companyId, spotOffer } of Object.values(state.slices.industry.companies)) {
    if (!spotOffer || operationsSuspended(state, companyId)) continue;
    requests.push(tenantRequest(spotRequestId(companyId), companyId, spotOffer.poolId, spotOffer.maxCU,
      CLOUD_RULES.requestPriority + 1, 'inference', null));
  }
  return requests;
}

function settleContract(contract: CloudContract, deliveredCU: number, week: number): LedgerFact[] {
  const revenue = mulDiv(deliveredCU, contract.rateCentsPerCUWeek, U);
  const full = mulDiv(contract.cu, contract.rateCentsPerCUWeek, U);
  const missed = deliveredCU < contract.cu;
  contract.weeksServed++;
  contract.consecutiveMisses = missed ? contract.consecutiveMisses + 1 : 0;
  if (missed) contract.misses++;
  const terminate = contract.consecutiveMisses >= CLOUD_RULES.consecutiveMissesToTerminate;
  const penalty = missed ? mulDiv(full, CLOUD_RULES.missPenaltyBps + (terminate ? CLOUD_RULES.terminationPenaltyBps : 0), 10000) : 0;
  if (terminate || contract.weeksServed >= contract.termWeeks) {
    contract.status = terminate ? 'terminated' : 'complete';
    contract.endedWeek = week;
  }
  contract.earnedCents = checkedAdd(contract.earnedCents, revenue);
  contract.penaltyCents = checkedAdd(contract.penaltyCents, penalty);
  contract.last = { week, deliveredCU, revenueCents: revenue, penaltyCents: penalty };
  const common = { sourceId: contract.id, companyId: contract.companyId, week };
  const facts: LedgerFact[] = [];
  if (revenue) facts.push({ ...common, id: `cloud-revenue:${contract.id}:${week}`, category: 'revenue', amountCents: revenue, label: 'Compute tender revenue', kind: 'receipt' });
  if (penalty) facts.push({ ...common, id: `cloud-penalty:${contract.id}:${week}`, category: 'operating', amountCents: penalty, label: 'Compute tender missed capacity', kind: 'expense' });
  return facts;
}

export function settleCloudMarket(industry: IndustrySlice, ctx: ModuleContext): LedgerFact[] {
  const facts: LedgerFact[] = [];
  const grants = new Map(ctx.resources.computeGrants.map(grant => [grant.requestId, grant]));
  for (const contract of Object.values(industry.cloudContracts)) {
    if (contract.status !== 'active' || contract.startWeek > ctx.week) continue;
    const delivered = Math.min(contract.cu, grants.get(tenantRequestId(contract.id))?.hardwareEffectiveCUw ?? 0);
    facts.push(...settleContract(contract, delivered, ctx.week));
  }
  const potentialCU = cloudSpotPotential(industry, ctx.week);
  if (potentialCU) {
    const offers = Object.values(industry.companies).flatMap(({ companyId, spotOffer }) => spotOffer ? [{ companyId, ...spotOffer }] : [])
      .sort((a, b) => a.priceCents - b.priceCents || a.companyId.localeCompare(b.companyId));
    const sold: NonNullable<IndustrySlice['cloud']['lastSpot']>['sold'] = {};
    let cleared = 0;
    for (const offer of offers) {
      const demandCU = mulDiv(potentialCU, spotDemandFactorBps(offer.priceCents), 10000);
      const deliveredCU = grants.get(spotRequestId(offer.companyId))?.hardwareEffectiveCUw ?? 0;
      const cu = Math.max(0, Math.min(offer.maxCU, deliveredCU, demandCU - cleared));
      sold[offer.companyId] = { cu, priceCents: offer.priceCents };
      cleared += cu;
      const revenue = mulDiv(cu, offer.priceCents, U);
      if (revenue) facts.push({ id: `cloud-spot:${offer.companyId}:${ctx.week}`, companyId: offer.companyId, week: ctx.week,
        sourceId: spotRequestId(offer.companyId), category: 'revenue', amountCents: revenue, label: 'Spot compute sales', kind: 'receipt' });
    }
    industry.cloud.lastSpot = { week: ctx.week, potentialCU, sold };
  }
  for (const companyId of new Set(Object.values(industry.cloudContracts).map(contract => contract.companyId))) {
    const rows = Object.values(industry.cloudContracts).filter(contract => contract.companyId === companyId);
    const closed = rows.filter(contract => contract.endedWeek !== null).sort((a, b) => a.endedWeek! - b.endedWeek! || a.id.localeCompare(b.id));
    for (const contract of closed.slice(0, Math.max(0, rows.length - CLOUD_RULES.maxContractHistoryPerCompany))) delete industry.cloudContracts[contract.id];
  }
  return facts;
}

export function updateCloudTenders(state: Readonly<GameState>, industry: IndustrySlice, week: number): void {
  if (industry.cloud.openedWeek === null && Object.keys(state.slices.company.companies).some(id => hasResearch(state, id, 'IND6')))
    industry.cloud.openedWeek = week + 1;
  if (industry.cloud.openedWeek === null) return;
  const epoch = Math.floor(week / CLOUD_RULES.tenderEpochWeeks);
  if (Object.values(industry.cloud.tenders)[0]?.epoch === epoch) return;
  const expiresWeek = (epoch + 1) * CLOUD_RULES.tenderEpochWeeks;
  industry.cloud.tenders = Object.fromEntries(CLOUD_TEMPLATES.map(template => {
    const id = `cloud-${epoch}-${template.id}`;
    return [id, { id, templateId: template.id, epoch, expiresWeek, claimedBy: null }];
  }));
}

import { regionalEnergyTerms } from '../content/facility-regions';
import { ENERGY_RULES } from '../content/industry/energy-market';
import type { ModelServingAmounts, ModelServingBinding, ModelServingCost, ModelServingCostLine, ModelServingCostRecord } from '../contracts/model-serving-costs';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { ComputePool, GameState, ModuleContext } from '../contracts/types';
import { checkedAdd, mulDiv } from '../core/math';
import { largestRemainders } from './compute-costs';
import { getPoolWorkCostRate } from './compute-pools';
import { companyEnergyBasisBps, ENERGY_CARRY_DENOMINATOR, ownedWorkNonEnergyShareBps, ownedWorkNumerator } from './industry-energy';

const BPS = 10_000;
const emptyAmounts = (): ModelServingAmounts => ({ physicalCUw: 0, cloudCents: 0, ownedWorkCents: 0, electricityCents: 0, totalCents: 0 });

function addAmounts(target: ModelServingAmounts, entry: ModelServingAmounts): void {
  target.physicalCUw = checkedAdd(target.physicalCUw, entry.physicalCUw);
  target.cloudCents = checkedAdd(target.cloudCents, entry.cloudCents);
  target.ownedWorkCents = checkedAdd(target.ownedWorkCents, entry.ownedWorkCents);
  target.electricityCents = checkedAdd(target.electricityCents, entry.electricityCents);
  target.totalCents = checkedAdd(target.totalCents, entry.totalCents);
}

export function getModelServingCost(state: Readonly<GameState>, modelId: string): ModelServingCost | null {
  const record = state.slices.compute.modelServingCosts;
  if (!record || record.week !== state.week || state.slices.models.versions[modelId]?.companyId !== record.companyId) return null;
  const workloads: ModelServingCostLine[] = [], sharedWorkloads: ModelServingCostLine[] = [], amounts = emptyAmounts();
  for (const line of record.lines) {
    if (!line.modelIds.includes(modelId)) continue;
    if (line.modelIds.length > 1) sharedWorkloads.push(line);
    else {
      workloads.push(line);
      addAmounts(amounts, line);
    }
  }
  return { week: record.week, modelId, ...amounts, workloads, sharedWorkloads };
}

/** Reuse the company meter's exact grants and tariffs without generating any new charge. */
export function recordModelServingCosts(state: Readonly<GameState>, ctx: ModuleContext, grantedPools: readonly ComputePool[]): ModelServingCostRecord {
  const companyId = state.playerCompanyId, week = ctx.week;
  const requestById = new Map(ctx.resources.requests.filter(request => request.companyId === companyId).map(request => [request.id, request]));
  const grants = ctx.resources.computeGrants.filter(grant => grant.physicalCUw > 0 && requestById.has(grant.requestId));
  if (!grants.some(grant => requestById.get(grant.requestId)?.servingModels?.modelIds.length)) return { companyId, week, lines: [] };
  const pools = new Map(grantedPools.map(pool => [pool.id, pool]));
  const settledFacts = new Map(ctx.facts.filter(fact => fact.companyId === companyId && fact.week === week).map(fact => [fact.id, fact]));
  const charge = (suffix: string) => {
    const id = `${companyId}:${suffix}:${week}`, found = settledFacts.get(id);
    if (found && (found.kind !== 'expense' || !Object.hasOwn(state.slices.company.postedFacts, id))) throw new Error('Model serving cost lost its settled ledger charge.');
    return found?.amountCents ?? 0;
  };
  const cloudRent = charge('cloud-rent'), ownedVariable = charge('owned-variable'), electricity = charge('energy');
  const cloud = grantedPools.find(pool => pool.ownership === 'cloud');
  const nonEnergyShare = ownedWorkNonEnergyShareBps(state, companyId, week);
  const energyBill = state.slices.industry.companies[companyId]?.energyBills.at(-1);
  const indexBps = energyBill?.week === week ? energyBill.indexBps : 0;
  const cloudRows: { id: string; numerator: bigint }[] = [], ownedRows: { id: string; numerator: bigint }[] = [], energyRows: { id: string; numerator: bigint }[] = [];
  const tagged = new Map<string, { binding: ModelServingBinding; physicalCUw: number }>();
  for (const grant of grants) {
    const request = requestById.get(grant.requestId)!;
    const pool = pools.get(grant.poolId);
    if (!pool) throw new Error('A serving cost grant lost its original connected pool.');
    const id = request.id;
    if (request.category === 'serving' && request.servingModels?.modelIds.length) {
      tagged.set(id, { binding: request.servingModels, physicalCUw: grant.physicalCUw });
    }
    if (pool.ownership === 'cloud') {
      const reservedCUw = mulDiv(grant.physicalCUw, BPS + (request.headroomBps ?? 0), BPS, 'ceil');
      cloudRows.push({ id, numerator: BigInt(cloudRent) * BigInt(reservedCUw) });
      continue;
    }
    const raw = ownedWorkNumerator(grant.physicalCUw, getPoolWorkCostRate(pool, request));
    ownedRows.push({ id, numerator: raw * BigInt(nonEnergyShare) });
    if (tagged.has(id) && nonEnergyShare !== BPS) {
      if (!indexBps) throw new Error('Owned model serving lost its settled electricity tariff.');
      const { energyBasisBps } = regionalEnergyTerms(state.slices.compute.facilities[pool.location]?.region);
      const basisBps = companyEnergyBasisBps(state, companyId, energyBasisBps, week, ctx.content);
      energyRows.push({ id, numerator: raw * BigInt(ENERGY_RULES.ownedWorkEnergyShareBps) * BigInt(basisBps) * BigInt(indexBps) });
    }
  }
  const cloudAttribution = largestRemainders(cloudRows, BigInt(cloud?.nominalCU || 1));
  const ownedAttribution = largestRemainders(ownedRows, BigInt(U) * BigInt(BPS));
  const energyAttribution = largestRemainders(energyRows, ENERGY_CARRY_DENOMINATOR);
  if (cloudAttribution.whole > cloudRent || ownedAttribution.whole > ownedVariable || energyAttribution.whole > electricity) {
    throw new Error('Model serving attribution exceeds the settled compute or electricity charge.');
  }

  const lines = new Map<string, ModelServingCostLine>();
  for (const [requestId, { binding, physicalCUw }] of tagged) {
    const key = JSON.stringify([binding.kind, binding.sourceId, binding.modelIds]);
    const row = lines.get(key) ?? { ...binding, ...emptyAmounts() };
    const cloudCents = cloudAttribution.cents.get(requestId) ?? 0;
    const ownedWorkCents = ownedAttribution.cents.get(requestId) ?? 0;
    const electricityCents = energyAttribution.cents.get(requestId) ?? 0;
    addAmounts(row, { physicalCUw, cloudCents, ownedWorkCents, electricityCents,
      totalCents: checkedAdd(checkedAdd(cloudCents, ownedWorkCents), electricityCents) });
    lines.set(key, row);
  }
  return { companyId, week, lines: [...lines.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.sourceId.localeCompare(b.sourceId) || a.modelIds.join(',').localeCompare(b.modelIds.join(','))) };
}

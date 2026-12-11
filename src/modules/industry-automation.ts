import { paidServiceBps } from './tier-rules';
import { CLOUD_RULES, SPOT_DEMAND_TABLE } from '../content/industry/cloud-market';
import { INDUSTRY_SLOT_EFFECTS } from '../content/industry/industry-slots';
import type { AutomationId, SlotAssignment } from '../contracts/fleet';
import type { CommandPayload, GameContent, GameState } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { mulDiv } from '../core/math';
import { drawOnce } from '../core/random';
import { getComputePools } from './compute-pools';
import { cloudSpotPotential, cloudTemplate, cloudTenderProblem, spotDemandFactorBps } from './industry-cloud';
import { getIndustryEnergyView } from './industry-energy';
import { fabAutomationCandidate } from './industry-fabs';
import { getIndustrySlot } from './industry-slots';

function energyOrder(state: GameState, owner: string, renew: boolean): CommandPayload | undefined {
  const { contract, offers } = getIndustryEnergyView(state, owner);
  if (renew && (!contract || contract.endWeek !== state.week + 1)) return;
  if (!renew && contract && contract.endWeek > state.week + 1) return;
  const threshold = renew ? 300 : 0;
  const offered = offers.filter(offer => !offer.reason && (!renew || offer.termWeeks === contract?.termWeeks)
    && offer.rateBps < offer.seasonalMeanBps + threshold)
    .sort((a, b) => (a.rateBps - a.seasonalMeanBps) - (b.rateBps - b.seasonalMeanBps) || a.termWeeks - b.termWeeks)[0];
  if (offered) return { kind: 'sign_energy_contract', termWeeks: offered.termWeeks };
}

function capacityOrder(state: GameState, owner: string, content: GameContent, automation: AutomationId): CommandPayload | undefined {
  const fleet = state.slices.compute.fleets[owner], allocation = fleet.allocation;
  if (automation === 'compute-allocation') {
    const underServed = Object.values(state.slices.products.lastUsage).some(usage => usage.week === state.week
      && state.slices.products.offers[usage.productId]?.companyId === owner && paidServiceBps(usage) < 9500);
    const spare = fleet.cloudCU + fleet.ownedCU - allocation.serving - allocation.development - allocation.research;
    if (underServed && spare >= U / 4) return { kind: 'allocate_compute', ...allocation, serving: allocation.serving + Math.min(spare, 4 * U) };
    return;
  }
  const industry = state.slices.industry;
  const demand = mulDiv(fleet.lastWork.serving, 10000 + INDUSTRY_SLOT_EFFECTS['sites.capacity-planner'].slaHeadroomBps, 10000, 'ceil');
  const pools = getComputePools(state, owner, content).filter(pool => pool.ownership === 'owned')
    .map(pool => ({ pool, spare: Math.max(0, pool.capacityCU - demand) }))
    .sort((a, b) => b.spare - a.spare || a.pool.id.localeCompare(b.pool.id));
  if (automation === 'cloud-tender-acceptance') {
    const tenders = Object.values(industry.cloud.tenders).filter(row => !row.claimedBy && row.expiresWeek > state.week)
      .sort((a, b) => (cloudTemplate(a.templateId)?.cu ?? 0) - (cloudTemplate(b.templateId)?.cu ?? 0) || a.id.localeCompare(b.id));
    for (const tender of tenders) {
      const needed = cloudTemplate(tender.templateId)?.cu ?? 0;
      const choice = pools.find(({ pool, spare }) => spare >= needed && !cloudTenderProblem(state, owner, tender.id, pool.id, content));
      if (choice) return { kind: 'accept_cloud_tender', tenderId: tender.id, poolId: choice.pool.id };
    }
    return;
  }
  const current = industry.companies[owner]?.spotOffer;
  if (current?.setBy === 'player') return;
  const choice = pools[0];
  if (!choice) return;
  const maxCU = Math.floor(Math.min(choice.spare, CLOUD_RULES.maxSpotOfferCU) / (U / 4)) * (U / 4);
  if (!maxCU) return;
  const q = Math.max(0, getIndustrySlot(state, owner, 'sites.capacity-planner')?.qBps ?? 0);
  const uncertainty = mulDiv(INDUSTRY_SLOT_EFFECTS['sites.capacity-planner'].spotForecastErrorAtZeroBps, 10000 - q, 10000);
  const forecastAdjustment = Math.round((2 * drawOnce(state.seed, `industry:spot-forecast:${owner}:${state.week}`) - 1) * uncertainty);
  const potential = mulDiv(cloudSpotPotential(industry, state.week + 1), 10000 + forecastAdjustment, 10000);
  if (!potential) return;
  const prices = SPOT_DEMAND_TABLE.map(([ratio]) => mulDiv(ratio, CLOUD_RULES.spotBenchmarkCentsPerCUWeek, 10000));
  const best = prices.map(price => {
    const sold = Math.min(maxCU, mulDiv(potential, spotDemandFactorBps(price), 10000));
    const margin = mulDiv(sold, price, U) - mulDiv(maxCU - sold, choice.pool.variableCentsPerCUw, U);
    return { price, margin };
  }).sort((a, b) => b.margin - a.margin || a.price - b.price)[0];
  if (best.margin > 0 && (current?.poolId !== choice.pool.id || current.maxCU !== maxCU || current.priceCents !== best.price))
    return { kind: 'set_cloud_spot_offer', poolId: choice.pool.id, priceCents: best.price, maxCU, usePlanner: true };
}

export function industryAutomationCandidate(state: GameState, assignment: SlotAssignment, automationId: AutomationId, content: GameContent): CommandPayload | undefined {
  switch (automationId) {
    case 'fab-batch-scheduling': case 'robot-program-renewal':
      return fabAutomationCandidate(state, assignment, automationId);
    case 'energy-contract-renewal': case 'energy-spot-switch':
      return energyOrder(state, assignment.companyId, automationId === 'energy-contract-renewal');
    case 'cloud-tender-acceptance': case 'cloud-spot-pricing': case 'compute-allocation':
      return capacityOrder(state, assignment.companyId, content, automationId);
    default:
      return;
  }
}

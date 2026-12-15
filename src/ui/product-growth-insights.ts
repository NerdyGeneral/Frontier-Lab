import { weakestServiceBps } from '../modules/tier-rules';
import type { GameState } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { MARKET_SEGMENTS } from '../content/wave2-market';
import { formatMoney, formatUnits } from '../core/math';
import { getCompatibleComputePools } from '../modules/compute-pools';
import { pairedModelExecutionHints } from '../modules/model-runtime';
import type { getProductView } from '../modules/products';
import { operationsSuspended } from '../core/cash-crisis';

export const CONSUMER_PRICE_BENCHMARKS = (() => {
  const prices = MARKET_SEGMENTS.filter(segment => segment.market === 'consumer').map(segment => segment.referencePriceCents);
  return { minimumCents: Math.min(...prices), maximumCents: Math.max(...prices) };
})();

/** Read existing paid/admission records. This neither predicts conversions nor
 * treats a whole-fleet CU total as a guarantee that one request can be placed. */
import {queuedFleet} from '../modules/capacity-protection';
export function getProductGrowthInsights(state: Readonly<GameState>, current: ReturnType<typeof getProductView>) {
  state=queuedFleet(state);
  const product = current.product, companyId = product.companyId;
  const fleet = state.slices.compute.fleets[companyId];
  const cohorts = state.slices.markets.cohorts.filter(cohort => cohort.productId === product.id && cohort.companyId === companyId);
  const newTrials = state.slices.markets.trials.filter(trial => trial.productId === product.id && trial.companyId === companyId && trial.createdWeek === state.week)
    .reduce((total, trial) => total + trial.count, 0);
  const newSubscribers = cohorts.filter(cohort => cohort.activeWeek === state.week + 1).reduce((total, cohort) => total + cohort.count, 0);
  const retainedSubscribers = cohorts.filter(cohort => cohort.activeWeek <= state.week).reduce((total, cohort) => total + cohort.count, 0);
  const lastUsage = current.usage?.week === state.week ? current.usage : null;
  const departedSubscribers = state.slices.markets.movements?.[product.id]?.lost ?? (lastUsage ? Math.max(0, lastUsage.paidAccounts - retainedSubscribers) : null);
  const pools = getCompatibleComputePools(state, companyId, { ...pairedModelExecutionHints(current.primaryModel, current.secondary), category: 'serving' }, CONTENT)
    .sort((a, b) => b.memoryMU - a.memoryMU || a.id.localeCompare(b.id));
  const largestPool = pools[0] ?? null;
  const recordedConstraint = lastUsage ? fleet.lastGrants.find(grant => grant.requestId === 'serve:' + product.id)?.reason || null : null;
  // The figures describe this offer's baseline demand. A live test, other jobs,
  // shared allocations and actual placement can impose additional constraints.
  const memoryConstraint = !largestPool ? 'No compatible connected GPU pool is available for this model.'
    : current.memory > largestPool.memoryMU ? `Baseline demand needs ${formatUnits(current.memory)} MU; the largest compatible pool has ${formatUnits(largestPool.memoryMU)} MU. Memory from separate pools cannot be combined.`
      : current.memory === largestPool.memoryMU ? 'Baseline demand fills the largest compatible memory pool. Additional trials need more memory.' : null;
  const priceAboveEveryConsumerBenchmark = product.kind === 'basic-chat' && current.contract.weeklyPriceCents > CONSUMER_PRICE_BENCHMARKS.maximumCents;
  const priceNotice = priceAboveEveryConsumerBenchmark
    ? `${formatMoney(current.contract.weeklyPriceCents)} per account exceeds every consumer segment’s ${formatMoney(CONSUMER_PRICE_BENCHMARKS.minimumCents)}–${formatMoney(CONSUMER_PRICE_BENCHMARKS.maximumCents)} weekly price benchmark. Higher prices reduce trial conversion and add price-related churn.` : null;
  const constraint = product.status === 'paused' ? 'Customer service and new trials are paused for this offer.'
    : product.status === 'deploying' ? 'Finish deployment before this offer can admit trials.'
      : operationsSuspended(state, companyId) ? 'Unpaid bills have suspended this company’s operations.'
        : recordedConstraint ? `Week ${state.week} serving constraint: ${recordedConstraint}` : memoryConstraint;
  return { newTrials, newSubscribers, departedSubscribers, lastPaidAccounts: lastUsage?.paidAccounts ?? null,
    fulfillmentBps: lastUsage ? weakestServiceBps(lastUsage) : null, nextWeekSubscribers: current.accounts,
    servingAllocationCU: fleet.allocation.serving, requestedWorkCUw: current.forecastWork,
    memoryNeededMU: current.memory, largestPoolMemoryMU: largestPool?.memoryMU ?? 0, largestPoolName: largestPool?.name ?? null,
    constraint, priceNotice, priceAboveEveryConsumerBenchmark };
}

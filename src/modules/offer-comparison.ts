import { rememberFor } from '../core/canonical';
import { offerWeek } from './offer-results';
import { getOfferGrowthLimit } from './offer-insights';
import { weakestServiceBps } from './tier-rules';
import { CONTENT } from '../content/catalog';
import type { CommandPayload, GameState } from '../contracts/types';
import { getGameView } from '../core/selectors';
import { advanceWeek, submitCommand } from '../core/engine';
import type { SimulationClient } from '../persistence/simulation-client';
import { projectQueuedCompute } from './compute-allocation-fit';
import { RESOURCE_SCALE as U } from '../contracts/types';

export function servingComparisonChange(game: GameState, rent: boolean): CommandPayload | null {
  const fleet = game.slices.compute.fleets[game.playerCompanyId];
  const queued = projectQueuedCompute(game, game.playerCompanyId);
  const { serving, development, research } = queued.allocation;
  if (rent) return { kind: 'apply_studio_plan', commands: [
    { kind: 'set_cloud_capacity', cu: queued.cloudCU + U },
    { kind: 'allocate_compute', serving: serving + U, development, research },
  ] };
  const spare = fleet.ownedCU + queued.cloudCU - serving - development - research;
  const fromResearch = Math.min(research, Math.max(0, U - spare));
  const fromDevelopment = Math.max(0, U - spare - fromResearch);
  return fromDevelopment <= development
    ? { kind: 'allocate_compute', serving: serving + U, development: development - fromDevelopment, research: research - fromResearch }
    : null;
}

export type Horizon = 2 | 4 | 8 | 13;
export interface ForecastInput { offerId: string; change: CommandPayload; weeks: Horizon; additional?: CommandPayload[] }

/** Compare the two paths from exactly the same boundary. Keep simulated states local. */
export async function forecastPaths(game: GameState, { offerId, change, weeks,additional=[] }: ForecastInput, signal?: AbortSignal) {
  if (![2, 4, 8, 13].includes(weeks)) throw new Error('Choose a 2, 4, 8 or 13 week comparison.');
  const queued = submitCommand(game, change, CONTENT);
  if (!queued.accepted) throw new Error(queued.reason?.message ?? 'This change could not be scheduled.');
  const commands=[queued.commandId];
  let proposedState=queued.state;
  for(const command of additional){
    const result=submitCommand(proposedState,command,CONTENT);
    if(!result.accepted)throw new Error(result.reason?.message??'One of these changes is unavailable.');
    commands.push(result.commandId);
    proposedState=result.state;
  }
  const before = game.slices.company.companies[game.playerCompanyId];
  function researchSummary(state: GameState) {
    return Object.values(state.slices.research.projects).flatMap(project => {
      const prior = game.slices.research.projects[project.id];
      if (project.companyId !== game.playerCompanyId || prior?.status === 'complete' || project.status === 'cancelled'
        || (prior?.status === 'paused' && project.status === 'paused')) return [];
      const work = project.completedWork - (prior?.completedWork ?? 0);
      const name = CONTENT.research.find(item => item.id === project.researchId)?.name ?? project.researchId;
      const blocked = !work && project.completedWork < project.requiredWork;
      return [{ id: project.id, name, work, blocked, finish: project.completedWeek ?? null, available: project.availableWeek ?? null,
        progress: Math.floor(100 * project.completedWork / Math.max(1, project.requiredWork)) }];
    });
  }
  async function measure(start: GameState, alternative: boolean) {
    let state = start, minPaidService = 10000, totalTrials = 0, trainingWork = 0, bills = 0, sawPaid = false, profit = 0;
    let researchWork = 0, workSaved = 0, accounts = 0, fallbackWeeks = 0, exitCount = 0, downgrades = 0;
    let starter: number | null = null, pro: number | null = null, quality: number | null = null;
    let regionalMisses=0,regionalAccounts=0,regionalNet=0;
    const cumulative: number[] = [];
    for (let index = 0; index < weeks; index++) {
      if (signal) await new Promise<void>(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
      if (!tick.accepted) throw new Error(tick.reason?.message ?? 'The forecast could not settle this week.');
      state = tick.state;
      if (alternative && index === 0)for(const commandId of commands)if(commandId && state.commandReceipts[commandId]?.status !== 'accepted')
        throw new Error(state.commandReceipts[commandId]?.reason?.message ?? 'The change did not apply in the forecast.');
      const regional=state.slices.products.expansion?.history?.at(-1);
      if(regional&&regional.week===state.week){
        regionalMisses+=regional.requested-regional.served;
        regionalAccounts=regional.accounts;
        regionalNet+=regional.revenue-regional.costs;
      }
      const usage = state.slices.products.lastUsage[offerId];
      if (usage?.week === state.week && usage.paidAccounts) {
        sawPaid = true;
        minPaidService = Math.min(minPaidService, weakestServiceBps(usage));
        if (usage.plans?.starter.accounts) starter = Math.min(starter ?? 10000, usage.plans.satisfactionBps);
        if (usage.plans?.pro.accounts) pro = Math.min(pro ?? 10000, usage.plans.pro.fulfillmentBps);
        if (usage.plans?.fallback) fallbackWeeks++;
        quality = Math.min(quality ?? 10000, 10000 - usage.errorBps);
        workSaved += usage.plans?.service?.workSaved ?? 0;
      }
      const movement = state.slices.markets.movements?.[offerId];
      exitCount += movement?.priceExits ?? 0;
      downgrades += movement?.priceDowngrades ?? 0;
      const totals = offerWeek(state, state.slices.markets, offerId);
      bills += totals.bills;
      accounts = totals.accounts;
      profit += totals.profit;
      totalTrials += totals.trials;
      researchWork += state.slices.compute.fleets[game.playerCompanyId].lastWork.research;
      cumulative.push(profit);
      trainingWork += state.slices.compute.fleets[game.playerCompanyId].lastWork.development;
    }
    const company = state.slices.company.companies[game.playerCompanyId];
    const fleet = state.slices.compute.fleets[game.playerCompanyId];
    const evaluations=Object.values(state.slices.models.evaluationRuns).filter(e=>e.companyId===game.playerCompanyId&&e.status==='complete'&&(e.completedWeek??0)>game.week).length;
    return { evaluations,regionalAccounts,regionalNet,regionalMisses,minPaidService: sawPaid ? minPaidService : null, totalTrials, trainingWork, bills, trainingWeeks: getGameView(state, CONTENT).trainingForecastWeeks,
      cash: company.cashCents - before.cashCents, arrears: company.arrearsCents ?? 0, serving: fleet.allocation.serving, training: fleet.allocation.development,
      research: fleet.allocation.research, researchWork, projects: researchSummary(state), starter, pro, quality, exitCount, downgrades,
      workSaved, fallbackWeeks, profit, accounts, cumulative,
      workPerThousand: (state.slices.products.lastUsage[offerId]?.meter?.paidRequestWork ?? 0) * 1000 || null,
      slots: getOfferGrowthLimit(state, offerId)?.limits.find(limit => limit.id === 'capacity')?.trialsPerWeek ?? null };
  }
  // Only the worker owns a deeply frozen input. Interactive, cancellable
  // comparisons must never reuse an aborted or mutable path.
  const baseline = () => measure(game, false);
  const { cumulative, ...current } = await (signal ? baseline() : rememberFor(game, 'forecast:' + weeks + ':' + offerId, baseline));
  const { cumulative: proposed, ...alternative } = await measure(proposedState, true);
  // Equal profits before first conversion don't constitute payback.
  const differences = proposed.map((value, i) => value - cumulative[i]);
  const payback = differences.findIndex((delta, i) => (delta > 0 || (delta === 0 && differences.slice(0, i).some(v => v < 0))) && differences.slice(i).every(v => v >= 0));
  const gap = differences.at(-1)!, runRate = (gap - (differences.at(-3) ?? 0)) / 2;
  const modelPayback = change.kind !== 'upgrade_product' ? undefined : { gap, runRate, projectedWeek:
    payback >= 0 ? game.week + payback + 1 : gap < 0 && runRate > 0 ? game.week + weeks + Math.ceil(-gap / runRate) : null };
  return { current, alternative, ...(modelPayback ? { modelPayback } : {}), breakEvenWeek: payback < 0 ? null : game.week + payback + 1,
    unchangedProfit: differences.every(d => d === 0), weeks };
}
export type Forecast = Awaited<ReturnType<typeof forecastPaths>>;
export async function compareOfferChange(game: GameState, offerId: string, change: CommandPayload, signal: AbortSignal, simulation?: SimulationClient, weeks: Horizon = 2,additional?:CommandPayload[]): Promise<Forecast> {
  const input = { offerId, change, weeks,...(additional?.length?{additional}:{}) };
  signal.throwIfAborted();
  const reply = await simulation?.request(game, 'forecast', input);
  signal.throwIfAborted();
  if (reply?.error) throw new Error(reply.error);
  return reply?.forecast ?? forecastPaths(game, input, signal);
}

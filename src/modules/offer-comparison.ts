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

export type Horizon = 2 | 4 | 8;
export interface ForecastInput { offerId: string; change: CommandPayload; weeks: Horizon }

/** Compare the two paths from exactly the same boundary. Keep simulated states local. */
export async function forecastPaths(game: GameState, { offerId, change, weeks }: ForecastInput, signal?: AbortSignal) {
  if (![2, 4, 8].includes(weeks)) throw new Error('Choose a 2, 4 or 8 week comparison.');
  const queued = submitCommand(game, change, CONTENT);
  if (!queued.accepted) throw new Error(queued.reason?.message ?? 'This change could not be scheduled.');
  const commandId = queued.commandId;
  const before = game.slices.company.companies[game.playerCompanyId];
  const accounts = (s: GameState) => s.slices.markets.cohorts.reduce((total, c) => total + (c.productId === offerId ? c.count : 0), 0);
  async function measure(start: GameState, alternative: boolean) {
    let state = start, minPaidService = 10000, totalTrials = 0, trainingWork = 0, bills = 0, sawPaid = false, profit = 0;
    const cumulative: number[] = [];
    for (let index = 0; index < weeks; index++) {
      if (signal) await new Promise<void>(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
      if (!tick.accepted) throw new Error(tick.reason?.message ?? 'The forecast could not settle this week.');
      state = tick.state;
      if (alternative && index === 0 && commandId && state.commandReceipts[commandId]?.status !== 'accepted')
        throw new Error(state.commandReceipts[commandId]?.reason?.message ?? 'The change did not apply in the forecast.');
      const usage = state.slices.products.lastUsage[offerId];
      if (usage?.paidAccounts) {
        sawPaid = true;
        minPaidService = Math.min(minPaidService, usage.fulfillmentBps);
      }
      bills += usage?.billedCents ?? 0;
      for (const t of state.slices.markets.trials) if (t.productId === offerId && t.createdWeek === state.week) totalTrials += t.count;
      for (const fact of state.slices.company.ledger) {
        if (fact.companyId !== state.playerCompanyId || fact.week !== state.week || fact.category === 'capital' || fact.category === 'financing' || (fact.kind === 'receipt' && fact.category !== 'revenue')) continue;
        profit += fact.kind === 'expense' ? -fact.amountCents : fact.amountCents;
      }
      cumulative.push(profit);
      trainingWork += state.slices.compute.fleets[game.playerCompanyId].lastWork.development;
    }
    const company = state.slices.company.companies[game.playerCompanyId];
    const fleet = state.slices.compute.fleets[game.playerCompanyId];
    return { minPaidService: sawPaid ? minPaidService : null, totalTrials, trainingWork, bills, trainingWeeks: getGameView(state, CONTENT).trainingForecastWeeks,
      cash: company.cashCents - before.cashCents, arrears: company.arrearsCents ?? 0, serving: fleet.allocation.serving, training: fleet.allocation.development,
      profit, accounts: accounts(state), cumulative };
  }
  const { cumulative, ...current } = await measure(game, false);
  const { cumulative: proposed, ...alternative } = await measure(queued.state, true);
  // Equal profits before first conversion don't constitute payback.
  const differences = proposed.map((value, i) => value - cumulative[i]);
  const payback = differences.findIndex((delta, i) => (delta > 0 || (delta === 0 && differences.slice(0, i).some(v => v < 0))) && differences.slice(i).every(v => v >= 0));
  return { current, alternative, breakEvenWeek: payback < 0 ? null : game.week + payback + 1,
    unchangedProfit: differences.every(d => d === 0), weeks };
}
export type Forecast = Awaited<ReturnType<typeof forecastPaths>>;
export async function compareOfferChange(game: GameState, offerId: string, change: CommandPayload, signal: AbortSignal, simulation?: SimulationClient, weeks: Horizon = 2): Promise<Forecast> {
  const input = { offerId, change, weeks };
  signal.throwIfAborted();
  const reply = await simulation?.request(game, 'forecast', input);
  signal.throwIfAborted();
  if (reply?.error) throw new Error(reply.error);
  return reply?.forecast ?? forecastPaths(game, input, signal);
}

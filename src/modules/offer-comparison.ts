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

export async function compareOfferChange(game: GameState, offerId: string, change: CommandPayload, signal: AbortSignal, simulation?: SimulationClient) {
  const queued = submitCommand(game, change, CONTENT);
  if (!queued.accepted) throw new Error(queued.reason?.message ?? 'This change could not be scheduled.');
  const commandId = queued.commandId;
  const before = game.slices.company.companies[game.playerCompanyId];
  async function measure(start: GameState, alternative: boolean) {
    let state = start, minPaidService = 10000, totalTrials = 0, trainingWork = 0, bills = 0, sawPaid = false;
    for (let index = 0; index < 2; index++) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (signal.aborted) throw new DOMException('Preview cancelled.', 'AbortError');
      const reply = await simulation?.request(state, 'forecast');
      if (signal.aborted) throw new DOMException('Preview cancelled.', 'AbortError');
      if (reply?.error) throw new Error(reply.error);
      const tick = reply?.result ?? advanceWeek(state, CONTENT, undefined, { recover: false });
      if (!tick.accepted) throw new Error(tick.reason?.message ?? 'The forecast could not settle this week.');
      state = tick.state;
      if (alternative && commandId && state.commandReceipts[commandId]?.status !== 'accepted')
        throw new Error(state.commandReceipts[commandId]?.reason?.message ?? 'The change did not apply in the forecast.');
      const usage = state.slices.products.lastUsage[offerId];
      if (usage?.paidAccounts) {
        sawPaid = true;
        minPaidService = Math.min(minPaidService, usage.fulfillmentBps);
      }
      bills += usage?.billedCents ?? 0;
      const renewed = state.slices.markets.trials.filter(trial => trial.productId === offerId && trial.createdWeek === state.week);
      totalTrials += renewed.reduce((sum, trial) => sum + trial.count, 0);
      trainingWork += state.slices.compute.fleets[game.playerCompanyId].lastWork.development;
    }
    const company = state.slices.company.companies[game.playerCompanyId];
    const fleet = state.slices.compute.fleets[game.playerCompanyId];
    return { minPaidService: sawPaid ? minPaidService : null, totalTrials, trainingWork, bills, trainingWeeks: getGameView(state, CONTENT).trainingForecastWeeks,
      cash: company.cashCents - before.cashCents, arrears: company.arrearsCents ?? 0, serving: fleet.allocation.serving, training: fleet.allocation.development };
  }
  const current = await measure(game, false);
  return { current, alternative: await measure(queued.state, true) };
}

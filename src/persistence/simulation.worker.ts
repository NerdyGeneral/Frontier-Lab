import { nextAdmissions, type Admissions } from '../modules/admission-outlook';
import { freezeDeep } from '../core/canonical';
import { forecastPaths, type Forecast, type ForecastInput } from '../modules/offer-comparison';
import type { GameState, TickResult } from '../contracts/types';
import { advanceWeek } from '../core/engine';
import { assertSnapshotCapacity, serializeState } from '../core/snapshot';

export type SimulationRequest = { id: number; kind: 'week' | 'snapshot' | 'forecast' | 'admissions'; input?: ForecastInput } & ({ state: GameState } | { reuse: number });
export type SimulationReply = { id: number; admissions?: Admissions; forecast?: Forecast; result?: TickResult; snapshot?: string; error?: string; capacityExceeded?: boolean; missingState?: boolean };
const context = self as unknown as {
  onmessage: ((event: MessageEvent<SimulationRequest>) => void) | null;
  postMessage: (reply: SimulationReply) => void;
};
let retained: { id: number; state: GameState } | undefined;
context.onmessage = async ({ data }) => {
  try {
    const state = 'state' in data ? data.state : retained?.id === data.reuse ? retained.state : undefined;
    if (!state) {
      context.postMessage({ id: data.id, missingState: true });
      return;
    }
    if (data.kind==='admissions') {
      const admissions=nextAdmissions(freezeDeep(state));
      retained={id:data.id,state};
      context.postMessage({id:data.id,admissions});
      return;
    }
    if (data.kind === 'forecast') {
      if (!data.input) throw new Error('Missing forecast options.');
      const forecast = await forecastPaths(freezeDeep(state), data.input);
      retained = { id: data.id, state };
      context.postMessage({ id: data.id, forecast });
      return;
    }
    if (data.kind === 'snapshot') {
      context.postMessage({ id: data.id, snapshot: serializeState(state, undefined, { compress: true }) });
      return;
    }
    const result = advanceWeek(state, undefined, undefined, { recover: data.kind === 'week' });
    if (result.accepted && data.kind === 'week') {
      try { assertSnapshotCapacity(result.state); }
      catch (error) {
        context.postMessage({ id: data.id, capacityExceeded: true, error: error instanceof Error ? error.message : 'The next week could not be checked for saving.' });
        return;
      }
    }
    if (result.accepted) retained = { id: data.id, state: result.state };
    context.postMessage({ id: data.id, result });
  } catch (error) {
    context.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'The background task failed.' });
  }
};

import type { GameState, TickResult } from '../contracts/types';
import { advanceWeek } from '../core/engine';
import { assertSnapshotCapacity, serializeState } from '../core/snapshot';

export type SimulationRequest = { id: number; kind: 'week' | 'snapshot' | 'forecast' } & ({ state: GameState } | { reuse: number });
export type SimulationReply = { id: number; result?: TickResult; snapshot?: string; error?: string; capacityExceeded?: boolean; missingState?: boolean };
const context = self as unknown as {
  onmessage: ((event: MessageEvent<SimulationRequest>) => void) | null;
  postMessage: (reply: SimulationReply) => void;
};
let retained: { id: number; state: GameState } | undefined;
context.onmessage = ({ data }) => {
  try {
    const state = 'state' in data ? data.state : retained?.id === data.reuse ? retained.state : undefined;
    if (!state) {
      context.postMessage({ id: data.id, missingState: true });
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

import type { GameState } from '../contracts/types';
import type { SimulationReply, SimulationRequest } from './simulation.worker';

interface Operation {
  onReply: (value?: SimulationReply) => void;
  state: GameState;
  kind: SimulationRequest['kind'];
  input?: SimulationRequest['input'];
}

export class SimulationClient {
  private worker: Worker | undefined;
  private id = 0;
  private pending = new Map<number, Operation>();
  private retained: { state: GameState; id: number } | undefined;
  private unavailable = false;

  prewarm() {
    if (this.worker || this.unavailable || typeof Worker === 'undefined') return;
    const fail = () => { this.unavailable = true; this.close(); };
    try {
      this.worker = new Worker(new URL('./simulation.worker.ts', import.meta.url));
      this.worker.onmessage = ({ data }: MessageEvent<SimulationReply>) => {
        const operation = this.pending.get(data.id);
        if (!operation) return;
        if (data.missingState) {
          this.send(data.id, { state: operation.state, id: data.id, kind: operation.kind, input: operation.input });
          return;
        }
        this.pending.delete(data.id);
        if (data.result?.accepted) this.retained = { id: data.id, state: data.result.state };
        if (data.forecast || data.admissions) this.retained = { id: data.id, state: operation.state };
        operation.onReply(data);
      };
      this.worker.onerror = fail;
      this.worker.onmessageerror = fail;
    } catch { fail(); }
  }

  request(state: GameState, kind: SimulationRequest['kind'], input?: SimulationRequest['input']): Promise<SimulationReply | undefined> | undefined {
    this.prewarm();
    if (!this.worker) return;
    const id = ++this.id;
    return new Promise(resolve => {
      this.pending.set(id, { onReply: resolve, state, kind, input });
      const request = input ? { id, kind, input } : { id, kind };
      this.send(id, this.retained?.state === state ? { ...request, reuse: this.retained.id } : { ...request, state });
    });
  }

  private send(id: number, message: SimulationRequest) {
    try { this.worker!.postMessage(message); }
    catch {
      this.pending.get(id)?.onReply(undefined);
      this.unavailable = true;
      this.close();
    }
  }

  close() {
    this.worker?.terminate();
    this.worker = undefined;
    this.retained = undefined;
    for (const operation of this.pending.values()) operation.onReply(undefined);
    this.pending.clear();
  }
}

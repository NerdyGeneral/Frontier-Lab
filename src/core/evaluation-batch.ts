import type { GameCommand } from '../contracts/types';
import { BASIC_SUITE } from '../modules/lab-evaluation';

export function evaluationBatchMembers(command: GameCommand): GameCommand[] {
  if (command.payload.kind !== 'queue_model_evaluations') return [];
  return command.payload.evaluations.map(({ modelId, suiteId }, index) => ({
    id: `${command.id}:evaluation:${index}`, companyId: command.companyId, issuedForWeek: command.issuedForWeek,
    payload: { kind: 'evaluate_model', modelId, suiteId },
  }));
}

export function queuedEvaluationInBatch(command: GameCommand, queue: readonly GameCommand[]): boolean {
  const { payload } = command;
  return payload.kind === 'evaluate_model' && queue.some(other => other.companyId === command.companyId
    && other.payload.kind === 'queue_model_evaluations' && other.payload.evaluations.some(pair =>
      pair.modelId === payload.modelId && pair.suiteId === (payload.suiteId ?? BASIC_SUITE)));
}

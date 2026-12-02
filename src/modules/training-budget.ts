import { RESOURCE_SCALE as U, type GameState, type Rejection } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import { advanceWeek, submitCommand } from '../core/engine';
import { getTrainingPreview, type TrainingOptions } from './lab-planner';
import { modelDesignShapeRejection } from './model-design';

export const TRAINING_BUDGET_HORIZON = 12;

export interface TrainingBudgetPoint {
  budgetCUw: number;
  skillBps: number;
  feeCents: number;
  nominalWeeks: number | null;
  options: TrainingOptions;
}

export function getTrainingBudgetPoints(game: GameState, spec: ModelDesignSpec, baseModelId: string, packetIds: string[]): TrainingBudgetPoint[] {
  if (modelDesignShapeRejection(spec) || !game.slices.models.versions[baseModelId] || !packetIds.length) return [];

  const companyId = game.playerCompanyId;
  const allocation = game.slices.compute.fleets[companyId]?.allocation.development ?? 0;
  const weights = Object.entries(spec.dataMix).filter(([, weight]) => weight > 0) as [keyof ModelDesignSpec['dataMix'], number][];
  const totalWeight = weights.reduce((sum, [, weight]) => sum + weight, 0);
  const budgets = new Set([spec.computeBudgetCUw, ...[.25, .5, 2, 4].map(multiplier =>
    Math.min(50000, Math.max(1, Math.round(spec.computeBudgetCUw / U * multiplier))) * U)]);

  return [...budgets].sort((a, b) => a - b).flatMap(budgetCUw => {
    const options: TrainingOptions = {
      baseModelId, packetId: packetIds[0], packetIds, recipeId: `custom-model-${spec.mode}`,
      modelDesign: { ...spec, computeBudgetCUw: budgetCUw },
    };
    const forecast = getTrainingPreview(game, companyId, options);
    if (!forecast.corpus.distinctUnits) return [];
    const skills = { ...forecast.capabilityRange.minimum, ...forecast.advancedCapabilityRange?.minimum };
    const skillBps = Math.round(weights.reduce((sum, [domain, weight]) => sum + (skills[domain] ?? 0) * weight, 0) / totalWeight);
    return [{ budgetCUw, skillBps, feeCents: forecast.feeCents, options,
      nominalWeeks: allocation ? Math.ceil((forecast.workCUw + forecast.checkpointOverheadWork) / allocation) : null }];
  });
}

export type TrainingBudgetProjection = { status: 'finished'; week: number; elapsed: number }
  | { status: 'horizon'; reason?: string }
  | { status: 'blocked'; reason: Rejection };

/** Run the existing scheduler on the hypothetical submission. Each yield lets
 * the browser paint and lets the caller stop when inputs change. */
export function* projectTrainingBudgetFinish(game: GameState, options: TrainingOptions): Generator<number, TrainingBudgetProjection> {
  const submitted = submitCommand(game, { kind: 'start_training', ...options });
  if (!submitted.accepted || !submitted.commandId) return { status: 'blocked', reason: submitted.reason ?? { code: 'NOT_READY', message: 'This training plan cannot be queued.' } };

  const commandId = submitted.commandId;
  const runId = 'training-' + commandId;
  let projected = submitted.state;
  for (let elapsed = 1; elapsed <= TRAINING_BUDGET_HORIZON; elapsed++) {
    const tick = advanceWeek(projected);
    if (!tick.accepted) return { status: 'blocked', reason: tick.reason ?? { code: 'INVARIANT_FAILED', message: 'The projected week could not settle.' } };
    projected = tick.state;
    const receipt = projected.commandReceipts[commandId];
    if (receipt?.status === 'rejected') return { status: 'blocked', reason: receipt.reason ?? { code: 'NOT_READY', message: 'The projected training order did not start.' } };
    if (projected.slices.models.trainingRuns[runId]?.status === 'complete') return { status: 'finished', week: projected.week, elapsed };
    yield elapsed;
  }
  return { status: 'horizon', reason: projected.slices.models.trainingRuns[runId]?.lastBottleneck || undefined };
}

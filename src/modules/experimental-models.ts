import { STUDIO_EXPERIMENT_IDS, STUDIO_EXPERIMENT_RULES as RULES, STUDIO_EXPERIMENTS } from '../content/training-studio-experiments';
import type { DesignDomain } from '../contracts/model-design';
import type { StudioExperiment, StudioExperimentId, StudioExperimentStatus, StudioExperimentUse } from '../contracts/studio-experiments';
import type { GameState, Rejection } from '../contracts/types';
import { mulDiv } from '../core/math';

export function isStudioExperimentId(id: unknown): id is StudioExperimentId {
  return typeof id === 'string' && (STUDIO_EXPERIMENT_IDS as readonly string[]).includes(id);
}

export const studioExperimentKey = (companyId: string, researchId: StudioExperimentId): string => `${companyId}:${researchId}`;

function studioExperiment(state: Readonly<GameState>, companyId: string, researchId: StudioExperimentId, atWeek: number): StudioExperiment | undefined {
  const experiment = state.slices.research.experiments?.[studioExperimentKey(companyId, researchId)];
  return experiment && experiment.drawnWeek < atWeek ? experiment : undefined;
}

export function studioExperimentStatus(state: Readonly<GameState>, companyId: string, researchId: StudioExperimentId, atWeek = state.week): StudioExperimentStatus | 'locked' {
  const experiment = studioExperiment(state, companyId, researchId, atWeek);
  if (!experiment) return 'locked';
  if (experiment.provenWeek !== null && experiment.provenWeek <= atWeek) return 'proven';
  return experiment.failedWeek !== null && experiment.failedWeek <= atWeek ? 'failed' : 'prototype';
}

/** Frozen terms of the admitted design. The public selection uses a separate status selector. */
export function studioExperimentUse(state: Readonly<GameState>, companyId: string, researchId: StudioExperimentId, asForecastBps: number,
  atWeek = state.week, metric: DesignDomain = STUDIO_EXPERIMENTS[researchId].metric): StudioExperimentUse | null {
  const experiment = studioExperiment(state, companyId, researchId, atWeek);
  if (!experiment) return null;
  return { researchId, metric, scaleBps: experiment.failedWeek !== null && experiment.failedWeek <= atWeek ? experiment.failureScaleBps : experiment.outcomeScaleBps,
    proven: studioExperimentStatus(state, companyId, researchId, atWeek) === 'proven', thresholdBps: mulDiv(asForecastBps, RULES.thresholdRatioBps, 10000) };
}

export function unprovenModelExperiments(state: Readonly<GameState>, modelId: string): StudioExperimentId[] {
  const model = state.slices.models.versions[modelId];
  if (!model) return [];
  const uses = model.modelDesign?.studio.experimental ?? [];
  return uses.filter(use => studioExperimentStatus(state, model.companyId, use.researchId) !== 'proven').map(use => use.researchId);
}

export function prototypeReleaseRejection(state: Readonly<GameState>, modelId: string): Rejection | undefined {
  if (unprovenModelExperiments(state, modelId).length > 0)
    return { code: 'NOT_READY', message: 'Prove this design in a trial before customers use it.' };
}

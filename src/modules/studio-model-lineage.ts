import type { GameState, ModelVersion } from '../contracts/types';

export const studioModelExperimentJobId = (commandId: string) => 'studio-model-experiment:' + commandId;

export function studioModelExperimentForOutput(state: Readonly<GameState>, modelId: string) {
  return modelId.startsWith('model-') ? state.slices.models.studioModelExperiments?.[studioModelExperimentJobId(modelId.slice('model-'.length))] : undefined;
}

export function studioModelExperimentParentIds(state: Readonly<GameState>, model: ModelVersion): string[] {
  const operation = studioModelExperimentForOutput(state, model.id);
  return operation?.status === 'complete' ? operation.terms.inputs.map(input => input.modelId) : [];
}

/** A merge has no training stages of its own. An edit or deployment format keeps its source's stage history. */
export function studioModelCharacterWorkSource(state: Readonly<GameState>, modelId: string): ModelVersion | undefined {
  const model = state.slices.models.versions[modelId];
  if (!model) return undefined;
  if (model.runtimeVariant) return studioModelCharacterWorkSource(state, model.runtimeVariant.sourceModelId);
  const operation = studioModelExperimentForOutput(state, model.id);
  if (operation?.terms.kind === 'merge') return undefined;
  return operation?.terms.kind === 'edit' ? studioModelCharacterWorkSource(state, operation.terms.inputs[0].modelId) : model;
}

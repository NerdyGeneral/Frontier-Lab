import type { ModelServingBinding, ModelServingWorkKind } from '../contracts/model-serving-costs';

export function servingModelBinding(kind: ModelServingWorkKind, sourceId: string, label: string, ...modelIds: (string | null | undefined)[]): ModelServingBinding {
  return { kind, sourceId, label, modelIds: [...new Set(modelIds.filter((id): id is string => !!id))].sort() };
}

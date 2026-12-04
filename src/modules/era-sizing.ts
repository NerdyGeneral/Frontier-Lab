import { ERA_MODEL_SIZING } from '../content/research-era-rules';
import type { EraId } from '../contracts/research-eras';
import type { ModelVersion } from '../contracts/types';

/** Size comes from the exact saved design, including designs carried into adaptations. */
export function eraSizingForModel(model: ModelVersion): 0 | EraId {
  const spec = model.modelDesign?.spec;
  if (!spec) return 0;
  const { parameterMillions, architecture } = spec;
  return ERA_MODEL_SIZING.find(row => parameterMillions >= row.minimumMillions
    || (row.contextK !== undefined && architecture.contextK >= row.contextK)
    || row.backbones?.includes(architecture.backbone))?.era ?? 1;
}

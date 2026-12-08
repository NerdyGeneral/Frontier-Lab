import { RESOURCE_SCALE as U } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import { DESIGN_DOMAINS, MODEL_DESIGN_FAMILIES } from '../modules/model-design';

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const int = (value: unknown, minimum: number, maximum: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
/** Largest saved design numbers any version may have admitted; generous structural bounds. */
const MAX_DESIGN_MILLIONS = 1_000_000_000, MAX_DESIGN_BUDGET_CUW = 1_000_000 * U;

/** The structure of a saved design. Which layer, head, context, stage, charter, slot and pass
 * options may be chosen is an admission rule (modelDesignShapeRejection): it ran when the run was
 * accepted and is not run again, so a rebalanced option list cannot reject a saved run. */
export function savedDesignShape(spec: ModelDesignSpec | undefined): boolean {
  if (!isRecord(spec)) return false;
  const keys = ['architecture', 'character', 'computeBudgetCUw', 'curriculum', 'dataMix', 'family', 'mode', 'name', 'parameterMillions', 'run', 'sparsityBps',
    ...(Object.hasOwn(spec, 'customization') ? ['customization'] : []), ...(Object.hasOwn(spec, 'system') ? ['system'] : [])];
  const dataMix = spec.dataMix as unknown;
  return Object.keys(spec).sort().join() === keys.sort().join() && typeof spec.name === 'string' && spec.name.trim().length > 0 && spec.name.length <= 160
    && ['foundation', 'adaptation'].includes(spec.mode) && Object.hasOwn(MODEL_DESIGN_FAMILIES, spec.family)
    && int(spec.parameterMillions, 1, MAX_DESIGN_MILLIONS) && int(spec.sparsityBps, 0, 10_000) && int(spec.computeBudgetCUw, 1, MAX_DESIGN_BUDGET_CUW)
    && isRecord(dataMix) && Object.keys(dataMix).sort().join() === [...DESIGN_DOMAINS].sort().join() && Object.values(dataMix).every(value => int(value, 0, 10_000))
    && Object.values(dataMix).some(value => (value as number) > 0)
    && isRecord(spec.architecture) && isRecord(spec.character) && isRecord(spec.run) && isRecord(spec.curriculum)
    && Array.isArray(spec.curriculum.stages) && spec.curriculum.stages.length > 0 && spec.curriculum.stages.every(isRecord)
    && (spec.customization === undefined || isRecord(spec.customization)) && (spec.system === undefined || isRecord(spec.system));
}

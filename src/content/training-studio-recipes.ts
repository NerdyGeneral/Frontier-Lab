import type { ModelDesignSpec } from '../contracts/model-design';
import type { StudioStageSpec } from '../contracts/training-studio';

type RecipeStage = Pick<StudioStageSpec, 'kind' | 'shareBps'>;

export const STAGE_FOUR_RECIPES = {
  distillation: {
    foundation: [{ kind: 'broad', shareBps: 8000 }, { kind: 'compress', shareBps: 2000 }],
    adaptation: [{ kind: 'broad', shareBps: 8000 }, { kind: 'compress', shareBps: 2000 }],
  },
  reinforced: {
    foundation: [{ kind: 'broad', shareBps: 6500 }, { kind: 'reinforce', shareBps: 2500 }, { kind: 'red-team', shareBps: 1000 }],
    adaptation: [{ kind: 'broad', shareBps: 6000 }, { kind: 'reinforce', shareBps: 3000 }, { kind: 'red-team', shareBps: 1000 }],
  },
} as const satisfies Record<string, Record<ModelDesignSpec['mode'], readonly RecipeStage[]>>;

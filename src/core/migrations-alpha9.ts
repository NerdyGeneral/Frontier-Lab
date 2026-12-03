import type { GameState } from '../contracts/types';
import { backfillAlpha9Experiments } from './migrations-alpha9-experiments';
import { backfillAlpha9StudioDesign } from './migrations-alpha9-studio-design';
import { backfillStudioModelExperiments } from './migrations-alpha9-studio-model-experiments';
import { backfillAlpha9NativeStores } from './migrations-alpha9-native-store';

/** Fill new fields from the released alpha.8 records. Register the independent
 * backfills here and close this list when a playable alpha.9 build is released. */
export const ALPHA_9_BACKFILLS: readonly ((state: GameState) => void)[] = [backfillAlpha9Experiments, backfillAlpha9StudioDesign, backfillStudioModelExperiments, backfillAlpha9NativeStores];

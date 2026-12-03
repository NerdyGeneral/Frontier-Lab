import type { GameState } from '../contracts/types';
import { backfillAlpha11Finance } from './migrations-alpha11-finance';
import { backfillAlpha11Fleet } from './migrations-alpha11-fleet';
import { backfillAlpha11OperationsWork } from './migrations-alpha11-operations';
import { backfillAlpha11OperationalData } from './migrations-alpha11-operational-data';

/** Add only fields introduced after alpha.10. Close this list when alpha.11 ships. */
export const ALPHA_11_BACKFILLS: readonly ((state: GameState) => void)[] = [backfillAlpha11Fleet, backfillAlpha11Finance, backfillAlpha11OperationsWork, backfillAlpha11OperationalData];

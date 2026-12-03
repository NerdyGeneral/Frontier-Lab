import type { GameState } from '../contracts/types';
import { backfillAlpha7LearningSchedule } from './migrations-alpha7-learning-schedule';
import { backfillAlpha7StageTerms } from './migrations-alpha7-stage-terms';
import { backfillSyntheticGenerations } from './migrations-alpha7-synthetic';

/** What the 1.0.0-alpha.6 to 1.0.0-alpha.7 step fills in. A playable 1.0.0-alpha.6
 * build has been given out, so its step is closed: every saved field added after it
 * is filled here. Each piece of work adds one function, kept in its own file
 * (migrations-alpha7-<name>.ts), that fills its new fields in place using the alpha.6
 * formulas and tables. A function must be safe to run on a state that holds none of the
 * records it cares about, and must not depend on the order of the others.
 *
 * A released version's step never changes. Once a build with this version has been
 * given to a player, new saved fields need the next version and a new list. */
export const ALPHA_7_BACKFILLS: readonly ((state: GameState) => void)[] = [
  backfillAlpha7LearningSchedule,
  backfillAlpha7StageTerms,
  backfillSyntheticGenerations,
];

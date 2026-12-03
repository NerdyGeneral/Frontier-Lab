import type { GameState } from '../contracts/types';
import { backfillAlpha6Leftovers } from './migrations-alpha6-leftovers';
import { backfillStudioStage3 } from './migrations-alpha6-studio';

/** What the 1.0.0-alpha.5 to 1.0.0-alpha.6 step fills in. A playable 1.0.0-alpha.5
 * build has been given out, so its step is closed: every saved field added after it
 * is filled here. Each piece of work adds one function, kept in its own file
 * (migrations-alpha6-<name>.ts), that fills its new fields in place using the alpha.5
 * formulas and tables. A function must be safe to run on a state that holds none of the
 * records it cares about, and must not depend on the order of the others.
 *
 * A released version's step never changes. Once a build with this version has been
 * given to a player, new saved fields need the next version and a new list. */
export const ALPHA_6_BACKFILLS: readonly ((state: GameState) => void)[] = [
  backfillStudioStage3, // Training studio stage 3: backbones, attention share, stored serving terms
  backfillAlpha6Leftovers, // Validator audit leftovers: stored terms that were still read from today's tables
];

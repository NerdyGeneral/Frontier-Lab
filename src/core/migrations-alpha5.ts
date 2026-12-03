import type { GameState } from '../contracts/types';
import { backfillAlpha5Briefs } from './migrations-alpha5-briefs';
import { backfillAlpha5Campaign } from './migrations-alpha5-campaign';
import { backfillAlpha5Releases } from './migrations-alpha5-releases';
import { backfillStudioStage2 } from './migrations-alpha5-studio';

/** What the 1.0.0-alpha.4 to 1.0.0-alpha.5 step fills in. A playable 1.0.0-alpha.4
 * build has been given out, so its step is closed: every saved field added after it
 * is filled here. Each piece of work adds one function, kept in its own file
 * (migrations-alpha5-<name>.ts), that fills its new fields in place using the alpha.4
 * formulas and tables. A function must be safe to run on a state that holds none of the
 * records it cares about, and must not depend on the order of the others.
 *
 * A released version's step never changes. Once a build with this version has been
 * given to a player, new saved fields need the next version and a new list. */
export const ALPHA_5_BACKFILLS: readonly ((state: GameState) => void)[] = [
  backfillAlpha5Briefs, // Batch D2: customer and systems briefs, development plans
  backfillAlpha5Releases, // Batch E2: release operations and canary
  backfillAlpha5Campaign, // Batch H: campaign and progression
  backfillStudioStage2, // Training studio stage 2: run choices, red-team and replay stages
];

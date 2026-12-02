import type { GameState } from '../contracts/types';
import { backfillEvaluationEvidence } from './migrations-alpha3-evidence';
import { backfillAlpha3Infrastructure } from './migrations-alpha3-infrastructure';
import { backfillAlpha3Lab } from './migrations-alpha3-lab';
import { backfillStudioStage1 } from './migrations-alpha4-studio';

/** What the 1.0.0-alpha.3 to 1.0.0-alpha.4 step fills in. Version alpha.4 stores, on each
 * record, values that validators used to recompute from today's content tables (see
 * docs/validator-audit/PLAN.md). Each validator batch adds one function here, kept in
 * its own file, that fills its new fields in place using the formulas of the version
 * before. (Those files are named migrations-alpha3-*: alpha.3 itself added no saved
 * fields, so its saves have the same shape as alpha.2.) Order: by batch letter. A
 * function must be safe to run on a state that holds none of the records it cares about.
 *
 * A released version's step never changes. Once a build with this version has been
 * given to a player, new saved fields need the next version and a new list. */
export const ALPHA_4_BACKFILLS: readonly ((state: GameState) => void)[] = [
  backfillEvaluationEvidence, // Batch A: evaluation evidence and policy
  backfillAlpha3Lab, // Batch B: data, training plans, evaluation runs, research
  backfillAlpha3Infrastructure, // Batch C: compute, infrastructure, silicon
  backfillStudioStage1, // Training studio stage 1: stages, network shape, context steps, caution
];

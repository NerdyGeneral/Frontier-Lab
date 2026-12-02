import type { GameState } from '../contracts/types';
import { backfillEvaluationEvidence } from './migrations-alpha3-evidence';
import { backfillAlpha3Infrastructure } from './migrations-alpha3-infrastructure';
import { backfillAlpha3Lab } from './migrations-alpha3-lab';

/** What the 1.0.0-alpha.2 to 1.0.0-alpha.3 step fills in. Version alpha.3 stores, on each
 * record, values that validators used to recompute from today's content tables (see
 * docs/validator-audit/PLAN.md). Each validator batch adds one function here, kept in
 * its own file, that fills its new fields on an alpha.2 state in place, using the
 * alpha.2 formulas. Order: by batch letter. A function must be safe to run on a state
 * that holds none of the records it cares about. */
export const ALPHA_3_BACKFILLS: readonly ((state: GameState) => void)[] = [
  backfillEvaluationEvidence, // Batch A: evaluation evidence and policy
  backfillAlpha3Lab, // Batch B: data, training plans, evaluation runs, research
  backfillAlpha3Infrastructure, // Batch C: compute, infrastructure, silicon
];

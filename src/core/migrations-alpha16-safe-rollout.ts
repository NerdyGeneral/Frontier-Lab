import type { ReleaseRehearsal } from '../contracts/wave9-rehearsals';
import type { GameState } from '../contracts/types';

/** Release comparisons saved before alpha.16 were started on their own: no safe rollout carries
 * them forward, so their `autoAdvance` choice is false. */
export function backfillSafeRolloutChoice(state: GameState): void {
  for (const rehearsal of Object.values(state.slices.products?.releaseRehearsals ?? {})) {
    if ((rehearsal as Partial<ReleaseRehearsal>).autoAdvance === undefined) rehearsal.autoAdvance = false;
  }
}

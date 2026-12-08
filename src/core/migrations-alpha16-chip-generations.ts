import type { GameState } from '../contracts/types';
import type { ChipSuccessorImprovement } from '../contracts/wave4-hardware';

/** Before chip generations beyond 2, every successor was generation 2 and had one
 * upgrade. Its lineage is that one upgrade. Values already stored are kept. */
export function backfillChipSuccessorLineage(state: GameState): void {
  const designs = state.slices?.compute?.chipDesigns;
  if (!designs || typeof designs !== 'object') return;
  for (const design of Object.values(designs)) {
    const successor = design?.successor as (Omit<NonNullable<typeof design.successor>, 'lineage'> & { lineage?: ChipSuccessorImprovement[] }) | undefined;
    if (!successor || typeof successor !== 'object' || Object.hasOwn(successor, 'lineage')) continue;
    successor.lineage = [successor.improvement];
  }
}

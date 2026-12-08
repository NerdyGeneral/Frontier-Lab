import { RESOURCE_SCALE } from '../contracts/types';

/** How allocations shrink when a company's usable compute falls below what it has allocated.
 *
 * The groups are cut in turn. Within a group the cut is shared in proportion to each
 * allocation, in whole steps of `stepUnits`; the units left over after the whole steps go
 * one step at a time to the category with the largest unrounded share, ties in group order.
 * Serving is the last group, so live customers lose capacity only when development and
 * research are already at zero. */
export const CAPACITY_FIT_RULES = {
  reductionGroups: [['development', 'research'], ['serving']] as const,
  stepUnits: RESOURCE_SCALE,
} as const;

/** Commands that change a company's rented capacity. In a week's queue they apply after
 * every other change, so an allocation change queued for the same week applies first. */
export const CAPACITY_CHANGE_KINDS = ['set_cloud_capacity', 'set_batch_capacity'] as const;

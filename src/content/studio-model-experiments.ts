import { RESOURCE_SCALE as U } from '../contracts/types';

/** Paid model operations from training studio sections 9.2 and 12.4. */
export const MERGE_RULES = { researchId: 'T12', feeBaseCents: 25_000, feePerBillionCents: 2_000, workCUw: 2 * U,
  gapLossBps: 2500, maximumInterferenceBps: 400, quirkChanceIncreaseBps: 2000 } as const;
export const EDIT_RULES = { researchId: 'T17', feeCents: 50_000, workCUw: 2 * U, maximumSkillLossBps: 150, replacementQuirkChanceBps: 2000 } as const;

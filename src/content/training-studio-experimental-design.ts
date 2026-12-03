import { RESOURCE_SCALE as U } from '../contracts/types';

export const RETRIEVAL_NATIVE = {
  researchId: 'T16', effects: { residentMemoryBps: 6000, hardwareServingBps: 7500, computeIntensityBps: 8500, skillBps: { documents: 10600 } },
  targetBps: { reasoning: 8500, coding: 9000 }, confidentErrorBps: 6000,
  storeMemoryMU: 2 * U, upkeepStaff: U / 4,
} as const;

export const TRANSFER_RULES = { researchId: 'T13', anchorShareBps: 5000, charterShareBps: 5000, workBps: 11500, feeBps: 11000 } as const;

export const OVER_TRAINING = { researchId: 'T14', extraWorkBps: 5000, jumpChanceBps: 3000, jumpBps: 600 } as const;

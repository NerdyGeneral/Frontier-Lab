import type { AssuranceBuyerId, AssuranceCharacterRequirements } from '../contracts/wave13-assurance';
import type { BusinessConductRule } from '../contracts/wave3-commerce';

/** Training studio design §6.7. A balance change applies only to future admissions. */
export const BUSINESS_CONDUCT_RULES: Readonly<Partial<Record<string, BusinessConductRule>>> = {
  'aster-services': { minimumAlignmentBps: 7500, premiumBps: 600 },
  'northline-operations': { minimumAlignmentBps: 8000, premiumBps: 800 },
  'meridian-analysis': { minimumAlignmentBps: 8500, premiumBps: 1000 },
};

export const ASSURANCE_CHARACTER_RULES: Readonly<Record<AssuranceBuyerId, AssuranceCharacterRequirements>> = {
  'continuity-systems': { minimumAlignmentBps: 6500, minimumRobustnessBps: null },
  'sentinel-services': { minimumAlignmentBps: 7500, minimumRobustnessBps: 7000 },
};

export const AGENT_CHARACTER_RULES = {
  overreach: { offset: 17000, minimumBps: 6000, maximumBps: 14000 },
  approvalReview: { offset: 15000, minimumBps: 6000, maximumBps: 12000 },
  planner: { strategyThresholdBps: 6000, divisor: 2 },
} as const;

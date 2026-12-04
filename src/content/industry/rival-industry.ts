import type { IndustrySlotId } from '../../contracts/fleet';

export const RIVAL_INDUSTRY_RULES = {
  electricityThresholdBps: 11_500,
  electricityTermWeeks: 26,
  overhaulThresholdBps: 5000,
  investmentReserveMultiple: 4,
  idleShareBps: 2500,
  idleWeeks: 4,
  spotOfferBps: 9500,
  licenseOrderIntervalWeeks: 8,
  maxLicensedRacks: 4,
  resaleMinimumRacks: 4,
} as const;

export const RIVAL_INDUSTRY_SLOTS: readonly IndustrySlotId[] = ['energy.grid-dispatcher', 'hardware.maintenance-planner', 'sites.capacity-planner'];

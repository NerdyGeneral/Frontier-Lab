import type { IndustryCompanyState, IndustrySlice } from '../contracts/industry';
import type { GameState } from '../contracts/types';
import { energyMarketForSeed } from './industry-energy';

export function emptyIndustrySlice(seed: string, week: number): IndustrySlice {
  return {
    companies: {},
    fabs: {},
    fabBatches: {},
    energy: energyMarketForSeed(seed, week),
    condition: {},
    overhauls: {},
    cloud: { openedWeek: null, tenders: {}, lastSpot: null },
    cloudContracts: {},
    robotPrograms: {},
    chipLicenses: {},
  };
}

export function emptyIndustryCompany(companyId: string): IndustryCompanyState {
  return {
    companyId,
    activeSinceWeek: null,
    energyContract: null,
    energyBills: [],
    energyCarry: '0',
    overhaulThresholdBps: null,
    spotOffer: null,
    history: [],
    profitStreak: 0,
    slotStreak: 0,
    actIICompletedWeek: null,
    actIIICompletedWeek: null,
  };
}

export function isIndustryActive(state: Readonly<GameState>, companyId: string, week = state.week): boolean {
  const start = state.slices.industry.companies[companyId]?.activeSinceWeek;
  return start != null && start <= week;
}

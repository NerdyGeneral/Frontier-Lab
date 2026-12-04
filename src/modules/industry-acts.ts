import type { IndustrySlice } from '../contracts/industry';
import type { GameState } from '../contracts/types';
import { isBankrupt } from '../core/cash-crisis';
import { getIndustrySlot, isIndustrySlot } from './industry-slots';
import { emptyIndustryCompany } from './industry-state';
import { hasResearch } from './research';

export function isActComplete(state: Readonly<GameState>, act: 'II' | 'III', companyId = state.playerCompanyId): boolean {
  const company = state.slices.industry.companies[companyId];
  return (act === 'II' ? company?.actIICompletedWeek : company?.actIIICompletedWeek) != null;
}

export function homeSceneAltitude(state: Readonly<GameState>): 'studio' | 'campus' | 'region-map' {
  if (state.slices.world?.unlockedWeek != null) return 'region-map';
  return isActComplete(state, 'II') || Object.values(state.slices.compute.facilities).some(site =>
    site.companyId === state.playerCompanyId && site.status === 'active') ? 'campus' : 'studio';
}

export function updateIndustryActs(state: Readonly<GameState>, industry: IndustrySlice, week: number): void {
  const selling = new Set(Object.values(state.slices.products.offers).filter(offer => offer.status === 'active').map(offer => offer.companyId));
  const campusOwners = new Set(Object.values(state.slices.compute.facilities).filter(site => site.status === 'active' && site.siteClass === 'campus').map(site => site.companyId));
  const assignments = Object.values(state.slices.fleet.assignments);
  const industryOwners = Object.values(state.slices.company.companies).filter(company => !isBankrupt(company));
  for (const company of industryOwners) {
    const owner = company.id;
    const profited = selling.has(owner) && company.lastWeek.revenueCents > company.lastWeek.operatingExpenseCents;
    const ready = hasResearch(state, owner, 'IND1') || Object.values(state.slices.research.projects).some(project =>
      project.companyId === owner && project.researchId === 'IND1' && project.status === 'complete' && project.availableWeek === week + 1);
    if (!industry.companies[owner] && !profited && !ready && week + 1 < 260) continue;
    const row = industry.companies[owner] ??= emptyIndustryCompany(owner);
    row.profitStreak = profited ? Math.min(13, row.profitStreak + 1) : 0;
    if (row.profitStreak >= 13) row.actIICompletedWeek ??= week;
    if (row.actIICompletedWeek !== null || ready || week + 1 >= 260) row.activeSinceWeek ??= week + 1;
    const operatingCampus = campusOwners.has(owner) && assignments.filter(assignment => assignment.companyId === owner
      && isIndustrySlot(assignment.slotId) && (getIndustrySlot(state, owner, assignment.slotId, assignment.siteId ?? undefined, week)?.qBps ?? 0) > 0).length >= 2;
    row.slotStreak = operatingCampus ? Math.min(4, row.slotStreak + 1) : 0;
    if (row.slotStreak >= 4) row.actIIICompletedWeek ??= week;
  }
}

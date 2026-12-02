import type { GameState } from '../../src/contracts/types';
import { CRISIS_WEEKS } from '../../src/core/cash-crisis';

/** Put a company past its recovery window: bills unpaid and the run ended this week.
 * This is the state in which the player's operations are suspended. */
export function makeBankrupt(state: GameState, companyId: string = state.playerCompanyId, arrearsCents = 100): void {
  const company = state.slices.company.companies[companyId];
  company.arrearsCents = arrearsCents;
  company.crisis = { sinceWeek: state.week - CRISIS_WEEKS, deadlineWeek: state.week };
  company.bankruptWeek = state.week;
}

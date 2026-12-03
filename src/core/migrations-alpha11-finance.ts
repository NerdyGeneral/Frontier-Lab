import { emptyCompanyFinance } from '../contracts/finance';
import type { GameState } from '../contracts/types';

export function backfillAlpha11Finance(state: GameState): void {
  for (const company of Object.values(state.slices.company.companies)) company.finance ??= emptyCompanyFinance();
}

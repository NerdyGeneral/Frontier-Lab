import type { GameState } from '../contracts/types';

/** Saves before equity buybacks existed hold none: every company starts with an empty buyback history. */
export function backfillEquityBuybacks(state: GameState): void {
  for (const company of Object.values(state.slices.company?.companies ?? {})) {
    if (company?.finance && !Array.isArray(company.finance.buybacks)) company.finance.buybacks = [];
  }
}

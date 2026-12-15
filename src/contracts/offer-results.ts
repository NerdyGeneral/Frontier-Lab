/** Money entries are signed cents. Switches and ordinary churn after service
 * affect the next invoice. Price reviews occur before this week's service. */
export interface CancellationReasons {
  price: number; service: number; limits: number; quality: number; trust: number; turnover: number;
}

export interface OfferMovement {
  /** Estimated shares of post-service cancellations, excluding pre-bill price exits. */
  reasons?: CancellationReasons;
  week: number; gained: number; lost: number; upgraded: number; downgraded: number;
  priceExits: number; priceDowngrades: number; expired: number;
  net: number; extras: number; credits: number;
  nextCancellations: number; nextSwitches: number;
  bridge?: { previous: number; newAccounts: number; cancellations: number; switches: number; price: number; extras: number; credits: number };
}

export interface ForecastTotals {
  accounts: number; bills: number; cash: number; profit: number; trials: number;
}
export interface OfferExpectation {
  offerId: string; weeks: 2 | 4 | 8 | 13; projected: ForecastTotals;
}
export interface OfferReview extends OfferExpectation {
  commandId: string; start: number; startCash: number; actual: ForecastTotals; through: number;
}

export interface PriceReview { previous: number; newAccounts: number; exits: Record<string, number>; downgrades: number }

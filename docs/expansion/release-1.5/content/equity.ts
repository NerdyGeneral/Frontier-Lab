/**
 * Release 1.5: equity blocks in suppliers, governance policies and dividends.
 *
 * Source: Standalone R1.14A (engine.js L1009-L1022): 25% blocks; asset value = cash +
 * floor(stock * price * cost * .6 + raw * mineUnit) + floor((2 * turnover + capital * .5) *
 * min(1, (reserve + raw) / (publicRaw * 104))); buy at ceil(value * shares * 1.1), sell at
 * floor(value * shares * .9); control above 50%; capital contribution = one week of
 * turnover (controller only); policies retain / balanced / distribute; quarterly (13-week)
 * dividends limited by cumulative earnings and cash above 4 weeks of turnover (5 while an
 * expansion is commissioning); holder receives floor(amount * stake / 100).
 * Changes: holders are any companies (player and rivals) instead of the player alone; the
 * outside market holds the remainder and is the only counterparty for trades.
 */
export const EQUITY_RULES = {
  blockPercents: [25, 50, 75, 100] as const,
  buyPremiumBps: 11_000,
  sellDiscountBps: 9_000,
  inventoryValueBps: 6_000,
  plantTurnoverWeeks: 2,
  plantCapitalBps: 5_000,
  plantLifeWeeks: 104,
  controlAbovePercent: 50,
  policies: ['retain', 'balanced', 'distribute'] as const,
  defaultPolicy: 'balanced' as const,
  dividendPeriodWeeks: 13,
  reserveTurnoverWeeks: 4,
  reserveTurnoverWeeksWhileExpanding: 5,
  /** Receipts kept per supplier (trades, contributions, policy changes, dividends). */
  eventsKept: 24,
} as const;

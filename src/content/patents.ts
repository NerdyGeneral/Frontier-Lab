/** Non-exclusive patent filing and standing royalties. */
export const PATENT_RULES = {
  feeBps: 4000,
  minFeeCents: 50_000,
  termWeeks: 156,
  /** Weekly royalty = max(minRoyaltyCents, min(fee x royaltyFeeBps, buyer budget x royaltyBudgetBps)), fixed at signing. */
  royaltyFeeBps: 400,
  royaltyBudgetBps: 30,
  minRoyaltyCents: 8_000,
  /** A licence lasts at most this many weeks (and never past the patent's expiry). */
  maxLicenceWeeks: 8,
  /** A licence lets the licensee add this share of its grants to a project on the licensed technology. */
  progressBonusBps: 5000,
  /**
   * A rival accepts only when the royalties over the whole term are at most this share of what
   * finishing the research itself would cost it: the entry fee if still unpaid, plus the
   * remaining staff work at its own salaries and the remaining compute work at the cloud rate.
   */
  maxShareOfOwnCostBps: 5000,
  /** A project this far through both its compute and staff work is about to finish; a licence buys nothing. */
  nearCompleteBps: 7500,
} as const;

/** Limits shared by patent and chip licences, for every licensee (player and rivals alike). */
export const ROYALTY_RULES = {
  /** All royalties a licensee owes in a week, including a new licence, may take at most this
   * share of its other weekly base cost (rent, overhead, payroll, upkeep, debt service). */
  maxShareOfWeeklyCostBps: 2500,
  /** After a licensee defaults on a royalty, it signs no new patent or chip licence for this many weeks. */
  defaultCooldownWeeks: 26,
} as const;

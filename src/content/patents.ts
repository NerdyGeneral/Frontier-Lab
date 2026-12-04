/** Non-exclusive patent filing and standing royalties. */
export const PATENT_RULES = {
  feeBps: 4000,
  minFeeCents: 50_000,
  termWeeks: 156,
  royaltyFeeBps: 800,
  royaltyBudgetBps: 30,
  minRoyaltyCents: 8_000,
  maxLicenceWeeks: 26,
  budgetCoverMultiple: 4,
  progressBonusBps: 5000,
} as const;

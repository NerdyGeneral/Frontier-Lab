/**
 * Release 1.3: licensing a chip design to a rival.
 *
 * Source: Standalone chipLicenseQuote / settleChipLicenses (engine.js L593-L603):
 * fee per week = max(50, min(design fee * .045, rival cash * .002)), 26-week term,
 * defaults when the rival cannot pay, uniqueness by (designId, rivalId).
 * Changed: a rival signs only as a rational buyer (see chipLicenseBuyerRejection) and, after a
 * missed royalty, signs no new licence until the shared ROYALTY_RULES cool-down has passed.
 * Fixed flaw: the Standalone keys uniqueness on a design whose identity is its *name*,
 * so renamed clones of one specification could each be licensed to the same rival
 * (clone farming). Here uniqueness is (fingerprint, licensee) where the fingerprint
 * hashes the engineering identity only (spec + successor improvement + parent
 * fingerprint), never the name, the design id or the owning company.
 */
export const CHIP_LICENSE_RULES = {
  /** Shortened from the Standalone 26 weeks so a full term stays well under the cost of designing the chip. */
  termWeeks: 12,
  /** Weekly royalty = max(minRoyaltyCents, min(design fee * feeShareBps / 10000, licensee cash * cashShareBps / 10000)), fixed at signing. */
  minRoyaltyCents: 5_000,
  feeShareBps: 450,
  cashShareBps: 20,
  /** A licensee must hold at least this much uncommitted cash (rival-deals buyerBudget) at signing. */
  minLicenseeBudgetCents: 500_000,
  /** The design must have at least one delivered batch (foundry or owned fab). */
  requiresDeliveredBatch: true,
  /** A licensee may order foundry batches of the licensed fingerprint at the standard price plus this premium. */
  licenseeFoundryPremiumBps: 1_000,
  /** A rival accepts only when the royalties over the whole term are at most this share of what
   * designing the chip itself would cost (design fee, engineering staff and research compute). */
  maxShareOfOwnDesignCostBps: 5_000,
  maxActiveLicensesPerCompany: 8,
  maxLicenseHistoryPerCompany: 32,
} as const;

/**
 * Release 1.5: Living World regional access, disruption and continuity agreements.
 *
 * Source: Standalone worldConditions (engine.js L1131-L1141): crisisLoss =
 * clamp((100 - stability) * .0012, 0, .12), energyLoss = clamp((spot - 11000)/65000, 0, .08),
 * availability = access * (1 - disruption * (agreement ? .5 : 1)); continuityFee =
 * ceil(1000 + 1.5 * regional upkeep) for 13 weeks (L895-L896, L1153-L1158, WORLD_AGREEMENT_TERM 13);
 * living-world-test.cjs and world-registry-test.cjs PASS lines (log L547-L564).
 * New: seeded regional events, so that disruption exists before the 1.6 world crises and
 * war that drive it in the Standalone; access is a hook that 1.4 (sanctions) and 1.6 (war)
 * write, 10000 in 1.5.
 */
export const LIVING_WORLD_RULES = {
  continuity: {
    termWeeks: 13,
    feeBaseCents: 25_000,                 // Standalone 1000 dollars at 25 cents
    /** fee += regional weekly upkeep * feeUpkeepBps / 10000 (Standalone 1.5 x upkeep). */
    feeUpkeepBps: 15_000,
    /** Agreements halve non-territorial disruption; they never raise access. */
    protectionBps: 5_000,
  },
  disruption: {
    maxBps: 2_000,
    /** Crisis loss hook: (10000 - stabilityBps) * 12 / 100, capped 1200. stabilityBps is written by 1.6; 10000 until then. */
    crisisPerStabilityPointBps: 12, crisisCapBps: 1_200,
  },
  events: {
    /** Each week, each region without an active event starts one when draw('region-event:<region>:<week>') * 10000 < chanceBps. */
    chanceBps: 150,
    /** severity = minSeverityBps + floor(draw('region-event-size:...') * spreadBps) */
    minSeverityBps: 400, severitySpreadBps: 1_100,
    /** duration = minWeeks + floor(draw('region-event-length:...') * spreadWeeks) */
    minWeeks: 2, spreadWeeks: 5,
    kinds: ['grid instability', 'heat wave', 'port congestion', 'flooding', 'labour action'] as const,
    eventsKept: 40,
  },
  /** A change of availability of at least this much posts a Results entry and journal line. */
  noticeChangeBps: 1_000,
} as const;

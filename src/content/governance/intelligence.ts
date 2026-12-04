/**
 * Release 1.4 — rival intelligence (Market → Market & rivals → Intelligence). New design: the Standalone's
 * "rival operational intelligence" (engine.js L3217, rival-intelligence-test.cjs) is about rivals deploying
 * models in support roles; here intelligence is information about what rivals have slotted and certified,
 * which the design doc (section 8) calls "information worth paying for".
 * Destination: src/content/world-intelligence.ts.
 */
import type { IntelTopic } from './types';

export const INTEL_RULES = {
  /** Points per week = floor(basePointsPerWeek × C(analystFit)/10000); an empty slot gives emptySlotPoints from commercial staff. */
  basePointsPerWeek: 4,
  emptySlotPoints: 1,
  maxStoredPoints: 40,
  /** Reported numbers are shown as a range ± band, band = clamp((10000 − fit)/4, 250, 2500) bps. */
  bandDivisor: 4, minBandBps: 250, maxBandBps: 2500,
  deliveryWeeks: 1,
  /** Reports older than this are marked stale in the UI (still kept until evicted). */
  staleAfterWeeks: 8,
  maxReportsPerCompany: 24,
  /** A rival's report on the player is detected when the player's analyst fit ≥ the rival analyst's fit. */
  detectOnEqualFit: true,
} as const;

export const INTEL_TOPICS: Readonly<Record<IntelTopic, { name: string; points: number; feeCents: number; reveals: string }>> = {
  fleet: { name: 'Fleet survey', points: 6, feeCents: 150_000, reveals: 'Every slot the rival has filled, the model in it and its fit, as ranges.' },
  governance: { name: 'Compliance file', points: 4, feeCents: 100_000, reveals: 'The rival’s certificates, latest governance audit ranges and models above 50 corruption.' },
  roadmap: { name: 'Roadmap estimate', points: 8, feeCents: 200_000, reveals: 'The rival’s current campaign, queued training and the week it next plans.' },
  tender: { name: 'Bid estimate', points: 5, feeCents: 120_000, reveals: 'The rival’s bid price range and model fit for one open tender.' },
};

import type { StudioTrialMethod, StudioTrialResult } from '../contracts/studio-experiments';

/** True when a saved trial result follows from its frozen terms and its deterministic draw. The
 * draw and the accept rule are replayed; the ceiling on an observed score is a rule that may be
 * rebalanced, so an observation below its raw draw is accepted as clamped by the ceiling of its day. */
export function storedTrialResultMatches(result: StudioTrialResult | null | undefined, expectedBps: number, thresholdBps: number,
  uncertaintyBps: number, method: StudioTrialMethod, draw: number): boolean {
  if (!result || typeof result !== 'object') return false;
  const { observedBps, lowerBps, accepted, outcome } = result;
  if (!Number.isSafeInteger(observedBps) || observedBps < 0 || observedBps > 10_000) return false;
  const raw = expectedBps + Math.floor(draw * (2 * uncertaintyBps + 1)) - uncertaintyBps;
  const drawn = observedBps === Math.max(0, raw) || (observedBps > 0 && observedBps < raw);
  const expectedAccepted = method !== 'pilot' && lowerBps >= thresholdBps;
  return drawn && lowerBps === Math.max(0, observedBps - uncertaintyBps) && accepted === expectedAccepted
    && outcome === (accepted ? 'accepted' : observedBps + uncertaintyBps < thresholdBps ? 'negative' : 'inconclusive');
}

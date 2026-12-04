import type { RivalTactic } from '../contracts/market-dynamics';
import type { TechnologyTrackId } from '../contracts/research-eras';

export const RIVAL_TRACK_INTEREST: Readonly<Record<RivalTactic, readonly TechnologyTrackId[]>> = {
  efficiency: ['arch', 'hardware', 'learn', 'verify'],
  reliability: ['verify', 'learn', 'memory', 'reason'],
  reach: ['reason', 'vision', 'memory', 'auto', 'verify'],
};

export function rivalResearchInterest(tactic: RivalTactic | undefined, track: TechnologyTrackId): boolean {
  return RIVAL_TRACK_INTEREST[tactic ?? 'reliability'].includes(track);
}

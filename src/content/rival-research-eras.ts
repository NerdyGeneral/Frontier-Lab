import type { RivalTactic } from '../contracts/market-dynamics';
import type { TechnologyTrackId } from '../contracts/research-eras';

export const RIVAL_TRACK_INTEREST: Readonly<Record<RivalTactic, readonly TechnologyTrackId[]>> = {
  efficiency: ['arch', 'hardware', 'learn', 'verify', 'energy'],
  reliability: ['verify', 'learn', 'memory', 'reason', 'auto'],
  reach: ['reason', 'vision', 'memory', 'auto', 'verify', 'planet'],
};

export function rivalResearchInterest(tactic: RivalTactic | undefined, track: TechnologyTrackId): boolean {
  return RIVAL_TRACK_INTEREST[tactic ?? 'reliability'].includes(track);
}

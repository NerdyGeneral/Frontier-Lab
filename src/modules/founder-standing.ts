import { FOUNDER_STANDING_RULES, INVESTOR_PRESSURE_RULES } from '../content/finance';
import type { GameState } from '../contracts/types';
import { founderStandingWeightBps } from '../core/finance';
import { mulDiv } from '../core/math';

export interface FounderStanding {
  endingsEarned: number;
  ambitionsEarned: number;
  /** Achievement points before ownership weighting. */
  achievementPoints: number;
  founderOwnershipBps: number;
  /** Multiplier applied to the points: floor + (1 - floor) x ownership. */
  weightBps: number;
  /** The weighted standing shown for the run. */
  standingPoints: number;
  /** The most the same achievements could score with full ownership. */
  fullOwnershipPoints: number;
  investorPressureApplies: boolean;
}

/**
 * The player's founder standing: earned endings and company ambitions, weighted by founder
 * ownership. Read-only; ownership is the live stake, so a buyback raises it and a round lowers it.
 */
export function getFounderStanding(state: Readonly<GameState>, companyId = state.playerCompanyId): FounderStanding {
  const campaign = state.slices.campaign;
  const endingsEarned = Object.keys(campaign.endings ?? {}).length;
  const ambitionsEarned = companyId === state.playerCompanyId ? Object.keys(campaign.progression?.ambitions ?? {}).length : 0;
  const counted = companyId === state.playerCompanyId ? endingsEarned : 0;
  const achievementPoints = counted * FOUNDER_STANDING_RULES.endingPoints + ambitionsEarned * FOUNDER_STANDING_RULES.ambitionPoints;
  const founderOwnershipBps = state.slices.company.companies[companyId]?.founderOwnershipBps ?? 10000;
  const weightBps = founderStandingWeightBps(founderOwnershipBps);
  return { endingsEarned: counted, ambitionsEarned, achievementPoints, founderOwnershipBps, weightBps,
    standingPoints: mulDiv(achievementPoints, weightBps, 10000), fullOwnershipPoints: achievementPoints,
    investorPressureApplies: founderOwnershipBps < INVESTOR_PRESSURE_RULES.founderBelowBps };
}

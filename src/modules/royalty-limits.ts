import { ROYALTY_RULES } from '../content/patents';
import type { GameContent, GameState, Rejection } from '../contracts/types';
import { checkedAdd, formatMoney, mulDiv } from '../core/math';
import { getWeeklyBaseCost } from '../core/selectors';
import { royaltyCommitmentCents } from './recurring-commitments';

/** The last week in which a company missed a patent or chip royalty, or null. */
export function lastRoyaltyDefaultWeek(state: Readonly<GameState>, licenseeId: string): number | null {
  let last: number | null = null;
  for (const licence of Object.values(state.slices.research.patentLicences ?? {})) {
    if (licence.licenseeId === licenseeId && licence.status === 'defaulted') last = Math.max(last ?? 0, licence.startWeek + licence.weeksElapsed - 1);
  }
  for (const licence of Object.values(state.slices.industry?.chipLicenses ?? {})) {
    if (licence.licenseeId === licenseeId && licence.status === 'defaulted') last = Math.max(last ?? 0, licence.startWeek + licence.weeksPaid);
  }
  return last;
}

/** Rules every new royalty-bearing licence must meet for its licensee, whoever offers it. */
export function royaltyLimitRejection(state: Readonly<GameState>, licenseeId: string, royaltyCents: number, startWeek: number,
  content: GameContent): Rejection | undefined {
  const defaulted = lastRoyaltyDefaultWeek(state, licenseeId);
  if (defaulted !== null && startWeek < defaulted + ROYALTY_RULES.defaultCooldownWeeks) {
    return { code: 'NOT_READY', message: `This licensee missed a royalty in Week ${defaulted}. It can sign a new licence from Week ${defaulted + ROYALTY_RULES.defaultCooldownWeeks}.` };
  }
  const owed = royaltyCommitmentCents(state, licenseeId, startWeek);
  const otherCost = Math.max(0, getWeeklyBaseCost(state, content, licenseeId, startWeek) - owed);
  const limit = mulDiv(otherCost, ROYALTY_RULES.maxShareOfWeeklyCostBps, 10_000);
  if (checkedAdd(owed, royaltyCents) > limit) {
    return { code: 'CAPACITY_EXCEEDED', message: `All royalties together may take at most ${ROYALTY_RULES.maxShareOfWeeklyCostBps / 100}% of the licensee’s other weekly costs (${formatMoney(limit)} a week; ${formatMoney(owed)} is already owed).` };
  }
}

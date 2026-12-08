import type { GameState } from '../contracts/types';
import { StudioLockNote } from './studio-lock-note';

/** What opens the World workspace, in the player's words. The engine opens it the
 * week after Act III completes: an active campus with two industry model slots
 * doing better than the default for four weeks in a row (`updateIndustryActs`). */
export const WORLD_UNLOCK_RULE = 'World opens when you finish Act III: run an active campus with two industry model slots that beat the default for four weeks in a row.';

const REQUIRED_WEEKS = 4;

export interface WorldUnlockStatus {
  unlocked: boolean;
  /** One plain sentence on where the player stands. */
  progress: string;
  /** Where the next step is done. */
  link: { href: string; label: string };
}

/** Where a locked lab stands on the way to World. Pure: reads the saved industry row. */
export function getWorldUnlockStatus(game: Readonly<GameState>): WorldUnlockStatus {
  const owner = game.playerCompanyId;
  if (game.slices.world?.unlockedWeek != null) return { unlocked: true, progress: 'World is open.', link: { href: '#world-governments', label: 'Open Jurisdictions' } };
  const industry = game.slices.industry?.companies?.[owner];
  if (industry?.actIIICompletedWeek != null) return { unlocked: false, progress: `Act III is complete. World opens at the next weekly boundary.`,
    link: { href: '#campus', label: 'Open your campus' } };
  const campus = Object.values(game.slices.compute.facilities).some(site => site.companyId === owner && site.status === 'active' && site.siteClass === 'campus');
  if (!campus) return { unlocked: false, progress: 'You do not run an active campus yet. Research Campus construction, choose a region and finish building one.',
    link: { href: '#sites', label: 'Plan a campus' } };
  const streak = Math.min(REQUIRED_WEEKS, industry?.slotStreak ?? 0);
  return { unlocked: false, progress: `Your campus is running. ${streak} of ${REQUIRED_WEEKS} weeks done with two industry model slots that beat the default.`,
    link: { href: '#campus', label: 'Assign industry model slots' } };
}

/** Where the lab stands on the way to World, and a link to the next step. */
export function WorldUnlockProgress({ game }: { game: Readonly<GameState> }) {
  const status = getWorldUnlockStatus(game);
  return <p className="world-unlock-progress">{status.progress} <a href={status.link.href}>{status.link.label}</a></p>;
}

/** The locked World page: what opens World, where the lab stands, and where to do the next step. Studio's
 * workspace header already states the rule, so a Studio screen passes `showRule={false}`. */
export function WorldLockedNote({ game, showRule = true }: { game: Readonly<GameState>; showRule?: boolean }) {
  return <div className="world-locked">
    {showRule && <StudioLockNote status>{WORLD_UNLOCK_RULE}</StudioLockNote>}
    <WorldUnlockProgress game={game} />
  </div>;
}

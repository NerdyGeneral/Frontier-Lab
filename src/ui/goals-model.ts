import { CONTENT } from '../content/catalog';
import { CHAPTER_REWARDS } from '../content/company-progression';
import { CHAPTERS } from '../content/strategic-variety';
import type { ChapterId } from '../contracts/strategic-variety';
import type { GameState } from '../contracts/types';
import { getCampaignView } from '../modules/campaign';
import { assessChapter } from '../modules/chapters';
import { assessConnectedChapter, connectedChapterDefinition, getCompanyAmbitionView } from '../modules/company-progression';
import { companyChapterEarnedWeek } from '../modules/progression-state';
import { campaignActionLinks, type GuideLink } from './guide-links';

/* Pure selectors for Company → Goals: chapters, specialist paths and long-term
 * ambitions as one list each, and the one next step to put at the top. */

export interface GoalCriterion { id: string; label: string; met: boolean; current?: string; target?: string; detail?: string; links: readonly GuideLink[] }
export interface GoalView {
  id: string;
  kind: 'chapter' | 'path' | 'ambition';
  name: string;
  description: string;
  earnedWeek: number | null;
  streak: number;
  weeks: number;
  /** "Pinned" or "Current focus" for the chapter the player chose. */
  focus: string | null;
  criteria: readonly GoalCriterion[];
  /** The first unmet requirement, or what to keep doing. */
  next: string | null;
  reward: string | null;
  /** The chapter can be pinned (or focused) now. */
  pinnable: boolean;
}

const CHAPTER_IDS = Object.keys(CHAPTERS) as ChapterId[];

/** Where a chapter requirement is worked on. Chapter criteria carry only a label, so this reads it. */
export function chapterCriterionLinks(label: string): readonly GuideLink[] {
  if (/fulfil/i.test(label)) return [{ href: '#capacity', label: 'Check serving capacity' }];
  if (/evaluation/i.test(label)) return [{ href: '#models', label: 'Evaluate a model' }];
  if (/trained|custom|skills|frontier model|low-cost|efficient/i.test(label)) return [{ href: '#lab-projects', label: 'Develop a model' }];
  if (/surplus|margin|profit/i.test(label)) return [{ href: '#business', label: 'Review costs in Finances' }];
  if (/billed|paid|service|customer|product|contract|commission/i.test(label)) return [{ href: '#product', label: 'Open your offers' }];
  return [];
}

export function selectChapterGoals(game: Readonly<GameState>): GoalView[] {
  const connected = !!game.slices.campaign.progression, chapters = game.slices.campaign.chapters, active = chapters?.active ?? null;
  return CHAPTER_IDS.map(id => {
    const earnedWeek = companyChapterEarnedWeek(game, id);
    const definition = connected ? connectedChapterDefinition(id) : CHAPTERS[id];
    const assessment = connected ? assessConnectedChapter(game, id) : assessChapter(game, id);
    const streak = earnedWeek !== null ? definition.weeks : connected ? game.slices.campaign.progression!.chapters[id]?.progress.length ?? 0 : id === active ? chapters?.streak ?? 0 : 0;
    const missing = assessment.criteria.find(criterion => !criterion.met)?.label;
    const tracking = assessment.productName ? `Tracking ${assessment.productName}. ` : '';
    return { id, kind: 'chapter' as const, name: definition.title, description: definition.description, earnedWeek, streak, weeks: definition.weeks,
      focus: id === active ? connected ? 'Pinned' : 'Current focus' : null,
      criteria: assessment.criteria.map(criterion => ({ ...criterion, id: criterion.label, links: chapterCriterionLinks(criterion.label) })),
      next: earnedWeek !== null ? null : tracking + (missing ?? 'All requirements met. Keep delivering reliable paid work to finish the streak.'),
      reward: connected ? CHAPTER_REWARDS[id].name + ': ' + CHAPTER_REWARDS[id].description : null,
      pinnable: earnedWeek === null && id !== active };
  });
}

export function selectPathGoals(game: Readonly<GameState>): GoalView[] {
  return getCompanyAmbitionView(game).map(ambition => ({ id: ambition.id, kind: 'path' as const, name: ambition.name, description: ambition.description,
    earnedWeek: ambition.earnedWeek, streak: ambition.earnedWeek !== null ? ambition.weeks : ambition.streak, weeks: ambition.weeks, focus: null,
    criteria: ambition.criteria.map(criterion => ({ ...criterion, links: campaignActionLinks(criterion.id) })),
    next: ambition.earnedWeek !== null ? null : ambition.criteria.find(criterion => !criterion.met)?.label ?? 'All requirements met. Sustain them through the remaining weeks.',
    reward: 'Earning any specialist path opens the frontier stage of systems research.', pinnable: false }));
}

export function selectAmbitionGoals(game: Readonly<GameState>): GoalView[] {
  return getCampaignView(game, CONTENT).routes.map(route => ({ id: route.id, kind: 'ambition' as const, name: route.name, description: route.description,
    earnedWeek: route.achievedWeek, streak: route.achievedWeek !== null ? route.requiredWeeks : route.streak, weeks: route.requiredWeeks, focus: null,
    criteria: route.criteria.map(criterion => ({ ...criterion, links: campaignActionLinks(criterion.id) })),
    next: route.achievedWeek !== null ? null : route.criteria.find(criterion => !criterion.met)?.label ?? 'All requirements met. Hold these results to finish the streak.',
    reward: null, pinnable: false }));
}

export interface GoalsNextStep { goal: GoalView; requirement: string; link: GuideLink | null }

/** The one thing to do next: the pinned (or first unearned) chapter's first unmet
 * requirement; once every chapter is earned, the first unearned ambition's. */
export function selectGoalsNextStep(game: Readonly<GameState>, chapters = selectChapterGoals(game), ambitions = selectAmbitionGoals(game)): GoalsNextStep | null {
  const goal = chapters.find(item => item.focus && item.earnedWeek === null) ?? chapters.find(item => item.earnedWeek === null)
    ?? ambitions.find(item => item.earnedWeek === null);
  if (!goal) return null;
  const missing = goal.criteria.find(criterion => !criterion.met);
  return { goal, requirement: goal.next ?? '', link: missing?.links[0] ?? null };
}

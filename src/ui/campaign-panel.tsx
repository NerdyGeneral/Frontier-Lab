'use client';

import {LegacyGoals} from './studio-direction';
import { useRef, useState, type ReactNode } from 'react';
import { getFounderStanding } from '../modules/founder-standing';
import { ActionControl, Section } from './components';
import type { PanelProps } from './panels';
import { CompanyWorldPanel } from './company-progression-panel';
import { selectAmbitionGoals, selectChapterGoals, selectGoalsNextStep, selectPathGoals, type GoalsNextStep, type GoalView } from './goals-model';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';
import { useTabForHashLinks } from './screen-tab-links';
import { SideDetailList } from './side-detail-list';

/** The tabs of Company → Goals, left to right. */
export const GOALS_TABS = [
  { id: 'chapters', title: 'Chapters' }, { id: 'paths', title: 'Specialist paths' },
  { id: 'ambitions', title: 'Long-term ambitions' }, { id: 'conditions', title: 'Campaign conditions' },
] as const;
export type GoalsTab = (typeof GOALS_TABS)[number]['id'];
export const goalsPartId = (tab: GoalsTab) => 'goals-' + tab;
/** The tab the page opens on: the one that holds the next step. That is an ambition once every chapter is earned. */
export const goalsTabFor = (next: GoalsNextStep | null): GoalsTab => next?.goal.kind === 'ambition' ? 'ambitions' : 'chapters';

/** One goal's line in the list: its name, how far it is and its streak. */
function GoalLine({ goal }: { goal: GoalView }) {
  const met = goal.criteria.filter(criterion => criterion.met).length;
  const status = goal.earnedWeek !== null ? 'Earned · Week ' + goal.earnedWeek : goal.streak + ' / ' + goal.weeks + ' weeks' + (goal.focus ? ' · ' + goal.focus : '');
  return <span className="goal-line" data-goal-id={goal.id} data-earned={goal.earnedWeek !== null || undefined}>
    <span className="goal-line-name"><strong>{goal.name}</strong><small>{goal.earnedWeek !== null ? 'Earned' : met + ' of ' + goal.criteria.length + ' requirements met'}</small></span>
    <span className="goal-line-status">{status}</span>
    <progress value={goal.streak} max={goal.weeks} aria-label={goal.name + ' consecutive qualifying weeks'} />
  </span>;
}

/** Everything about one goal: every requirement, the reward and the pin action. */
function GoalDetail({ goal, action }: { goal: GoalView; action?: ReactNode }) {
  return <div className="goal-row-body">
    <p className="small-note">{goal.description}</p>
    {goal.next && <p className="company-goal-next"><strong>Next requirement</strong><span>{goal.next}</span></p>}
    <ul className="campaign-criteria company-goal-criteria">{goal.criteria.map(criterion => <li key={criterion.id} data-criterion-id={criterion.id}>
      <div className="criterion-heading"><span><span aria-hidden="true">{criterion.met ? '✓' : '·'}</span><span className="visually-hidden">{criterion.met ? 'Met: ' : 'Still needed: '}</span> {criterion.label}</span>{criterion.current !== undefined && <span>{criterion.current} / {criterion.target}</span>}</div>
      {criterion.detail && <p className="small-note">{criterion.detail}</p>}
      {!criterion.met && criterion.links.length > 0 && <p className="guide-actions">{criterion.links.map(link => <a key={link.href} href={link.href}>{link.label}</a>)}</p>}
    </li>)}</ul>
    {goal.reward && <p className="small-note"><strong>{goal.earnedWeek !== null ? 'Earned benefit' : 'Benefit'}.</strong> {goal.reward}</p>}
    {action && <div className="company-goal-action">{action}</div>}
  </div>;
}

/** The goals of one tab as a list, with the chosen goal's requirements beside it. It opens on
 * `opens` (the goal that holds the next step) or, without one, on the first goal. */
function GoalList({ label, goals, opens, action, note }: { label: string; goals: readonly GoalView[]; opens?: string; action?: (goal: GoalView) => ReactNode;
  /** How this kind of goal works, under the list. */
  note: ReactNode }) {
  const [chosen, setChosen] = useState<string | null>();
  const fallback = goals.some(goal => goal.id === opens) ? opens! : goals[0]?.id ?? null;
  const selectedId = chosen === undefined || (chosen !== null && !goals.some(goal => goal.id === chosen)) ? fallback : chosen;
  return <SideDetailList label={label} className="goal-list" items={goals} idOf={goal => goal.id} selectedId={selectedId} onSelect={setChosen}
    foot={<p className="small-note goal-list-note">{note}</p>} detailId={goal => 'goal-' + goal.kind + '-' + goal.id} row={goal => <GoalLine goal={goal} />} detail={goal => <GoalDetail goal={goal} action={action?.(goal)} />} />;
}

/** One tab of the page. Its heading and count repeat the tab, so only screen readers get them. */
function Part({ id, count, active, children }: { id: GoalsTab; count?: string; active: boolean; children: ReactNode }) {
  return <section className="goals-part" {...screenPanel(goalsPartId(id), active)}>
    <header className="visually-hidden"><h3 id={goalsPartId(id) + '-title'}>{GOALS_TABS.find(item => item.id === id)!.title}</h3>{count && <span>{count}</span>}</header>
    {children}
  </section>;
}

/** Company → Goals: the next step on top, then one row of tabs: chapters, specialist paths and
 * long-term ambitions each as a list with the chosen goal's requirements beside it, and the campaign conditions. */
export function CampaignPanel({ game, canAct, onQueue }: PanelProps) {
  const chapters = selectChapterGoals(game), paths = selectPathGoals(game), ambitions = selectAmbitionGoals(game);
  const next = selectGoalsNextStep(game, chapters, ambitions);
  const standing = getFounderStanding(game), connected = !!game.slices.campaign.progression;
  const tally = (goals: readonly GoalView[]) => goals.filter(goal => goal.earnedWeek !== null).length + ' of ' + goals.length;
  // The count each part's heading carried, now shown on its tab.
  const counts: Record<GoalsTab, string | undefined> = {
    chapters: tally(chapters) + ' earned', paths: paths.length ? tally(paths) + ' earned' : 'Not started', ambitions: tally(ambitions) + ' earned', conditions: undefined,
  };
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useScreenTab<GoalsTab>(goalsTabFor(next), null);
  useTabForHashLinks(rootRef, id => GOALS_TABS.find(item => goalsPartId(item.id) === id)?.id ?? null, setTab);
  return <Section title="Goals" id="campaign" className="company-goals-page">
    <div className="company-goals" ref={rootRef}><LegacyGoals game={game}/>
      {next ? <section className="goals-next-step" aria-labelledby="goals-next-title">
        <span className="studio-eyebrow">YOUR NEXT STEP</span>
        <h3 id="goals-next-title">{next.goal.name}</h3>
        <p>{next.requirement}</p>
        <p className="goals-next-meta">{next.goal.streak} of {next.goal.weeks} qualifying weeks{next.link && <> · <a href={next.link.href}>{next.link.label}</a></>}</p>
      </section> : <section className="goals-next-step" aria-label="Your next step"><p>Every chapter and ambition is earned. Your company keeps running.</p></section>}

      <ScreenTabs label="Goals" className="goals-tabs" value={tab} onChange={setTab} panelId={goalsPartId}
        tabs={GOALS_TABS.map(item => ({ id: item.id, label: counts[item.id] ? <>{item.title}<small>{counts[item.id]}</small></> : item.title }))} />

      <Part id="chapters" count={counts.chapters} active={tab === 'chapters'}>
        <GoalList label="Chapters" goals={chapters} opens={next?.goal.id} note={connected ? 'Every chapter tracks your results in the background; pin one to guide your next decision. Each week needs a qualified, evaluated model delivering paid work. Qualifying model replacements and changes of focus keep your progress; a missed week resets an unfinished streak, and earned chapters stay.'
          : 'Focus on one chapter; only the current focus earns progress. Missing a requirement resets the unfinished streak; earned chapters stay.'}
          action={goal => goal.pinnable ? <ActionControl game={game} payload={{ kind: 'select_chapter', chapterId: goal.id as never }} label={connected ? 'Pin this goal' : 'Focus on this chapter'} canAct={canAct} onQueue={onQueue} compact /> : undefined} />
      </Part>

      <Part id="paths" count={counts.paths} active={tab === 'paths'}>
        {paths.length ? <GoalList label="Specialist paths" goals={paths} note="Efficient services, private delivery, verified work and hardware. Meet every requirement in the same week for the weeks shown; all are tracked automatically." />
          : <p className="small-note">Specialist paths become available when this campaign starts company progression.</p>}
      </Part>

      <Part id="ambitions" count={tally(ambitions) + ' endings earned'} active={tab === 'ambitions'}>
        <GoalList label="Long-term ambitions" goals={ambitions} opens={next?.goal.id} note={<>Founder standing: {standing.standingPoints} points ({standing.achievementPoints} earned × {(standing.weightBps / 100).toFixed(2)}% for your ownership). Meet every goal for the weeks shown in a row; endings you earn stay unlocked.</>} />
      </Part>

      <Part id="conditions" active={tab === 'conditions'}>
        <CompanyWorldPanel game={game} />
      </Part>
    </div>
  </Section>;
}

'use client';

import { useState } from 'react';
import type { ChapterId } from '../contracts/strategic-variety';
import { CHAPTERS } from '../content/strategic-variety';
import { CHAPTER_REWARDS } from '../content/company-progression';
import { assessChapter } from '../modules/chapters';
import { assessConnectedChapter, connectedChapterDefinition } from '../modules/company-progression';
import { companyChapterEarnedWeek } from '../modules/progression-state';
import { ActionControl, Section } from './components';
import type { PanelProps } from './panels';
import { CompanyGoalDetail } from './company-goal-detail';

export function ChapterPanel(props: PanelProps) {
  return props.game.slices.campaign.progression ? <ConnectedChapterPanel {...props} /> : <LegacyChapterPanel {...props} />;
}

function ConnectedChapterPanel({ game, canAct, onQueue }: PanelProps) {
  const progression = game.slices.campaign.progression!, ids = Object.keys(CHAPTERS) as ChapterId[];
  const remaining = ids.filter(id => companyChapterEarnedWeek(game, id) === null), pinned = game.slices.campaign.chapters?.active;
  const [choice, setChoice] = useState<string>(pinned ?? remaining[0] ?? 'first-product');
  const selected = ids.find(id => id === choice);
  const definition = selected ? connectedChapterDefinition(selected) : undefined;
  const assessment = selected ? assessConnectedChapter(game, selected) : undefined;
  const earnedWeek = selected ? companyChapterEarnedWeek(game, selected) : null;
  const streak = selected && definition ? earnedWeek !== null ? definition.weeks : progression.chapters[selected]?.progress.length ?? 0 : 0;
  return <Section title="Company chapters" id="chapters" className="company-chapter-workspace">
    <div className="company-goal-toolbar"><label className="line-control wide-select" htmlFor="company-chapter">Inspect chapter<select id="company-chapter" value={choice} onChange={event => setChoice(event.target.value)}>
      {!selected && <option value={choice}>Selected chapter unavailable</option>}
      {ids.map(id => <option key={id} value={id}>{connectedChapterDefinition(id).title}{companyChapterEarnedWeek(game, id) !== null ? ' · Earned' : pinned === id ? ' · Pinned' : ''}</option>)}
    </select></label><p className="small-note">{ids.length - remaining.length} / {ids.length} chapters earned{pinned ? ' · Pinned: ' + connectedChapterDefinition(pinned).title : ''}</p></div>
    {selected && definition && assessment ? <CompanyGoalDetail goalId={selected} name={definition.title} description={definition.description}
      status={earnedWeek !== null ? `Earned · Week ${earnedWeek}` : `${streak} / ${definition.weeks} weeks${pinned === selected ? ' · Pinned' : ''}`}
      streak={streak} weeks={definition.weeks} requirementLabel="Chapter requirements" criteria={assessment.criteria.map(criterion => ({ ...criterion, id: criterion.label }))}
      nextRequirement={earnedWeek !== null ? undefined : (assessment.productName ? `Tracking ${assessment.productName}. ` : '') + (assessment.criteria.find(criterion => !criterion.met)?.label ?? 'All requirements met. Keep delivering reliable paid work.')}
      reward={<p className="small-note"><strong>{earnedWeek !== null ? 'Permanent benefit' : 'Earn this benefit'} · {CHAPTER_REWARDS[selected].name}.</strong> {CHAPTER_REWARDS[selected].description}</p>}
      action={earnedWeek === null ? <ActionControl game={game} payload={{ kind: 'select_chapter', chapterId: selected }} label="Pin this goal" canAct={canAct} onQueue={onQueue} extraDisabled={selected === pinned} compact /> : undefined}
      rules={<><p className="small-note">Every chapter tracks your results in the background. Pin a goal to guide your next decision. Qualifying model replacements and changes of focus preserve the company’s progress.</p><p className="small-note">Each week needs a qualified evaluated model delivering paid work. A newer qualified model or another qualifying customer service can continue the company streak. A missed operating requirement resets an unfinished streak; earned chapters remain.</p></>} />
      : <p className="small-note" role="status">This exact chapter is unavailable. Select a known chapter to inspect or pin it.</p>}
  </Section>;
}

function LegacyChapterPanel({ game, canAct, onQueue }: PanelProps) {
  const chapters = game.slices.campaign.chapters, ids = Object.keys(CHAPTERS) as ChapterId[];
  const active = chapters?.active, available = ids.filter(id => !chapters?.completed[id]);
  const [selection, setSelection] = useState<string>(active ?? available[0] ?? ids[0]);
  const selected = ids.find(id => id === selection), definition = selected ? CHAPTERS[selected] : undefined;
  const earned = selected ? chapters?.completed[selected] : undefined;
  const assessment = selected ? assessChapter(game, selected) : undefined;
  const streak = earned && definition ? definition.weeks : selected === active ? chapters?.streak ?? 0 : 0;
  return <Section title="Your next chapter" id="chapters" className="company-chapter-workspace">
    <div className="company-goal-toolbar"><label className="line-control wide-select" htmlFor="company-chapter">Inspect chapter<select id="company-chapter" value={selection} onChange={event => setSelection(event.target.value)}>
      {!selected && <option value={selection}>Selected chapter unavailable</option>}
      {ids.map(id => <option key={id} value={id}>{CHAPTERS[id].title}{chapters?.completed[id] ? ' · Earned' : active === id ? ' · Current focus' : ''}</option>)}
    </select></label><p className="small-note">{Object.keys(chapters?.completed ?? {}).length} / {ids.length} chapters earned · Current focus: {active ? CHAPTERS[active].title : 'Choose a chapter'}</p></div>
    {selected && definition && assessment ? <CompanyGoalDetail goalId={selected} name={definition.title} description={definition.description}
      status={earned ? `Earned · Week ${earned.completedWeek}` : `${streak} / ${definition.weeks} weeks${selected === active ? ' · Current focus' : ''}`}
      streak={streak} weeks={definition.weeks} requirementLabel="Chapter requirements" criteria={assessment.criteria.map(criterion => ({ ...criterion, id: criterion.label }))}
      nextRequirement={earned ? undefined : (assessment.productName ? `Tracking ${assessment.productName}. ` : '') + (assessment.criteria.find(criterion => !criterion.met)?.label ?? 'All requirements met. Keep this product and model operating to complete the streak.')}
      reward={earned ? <p className="small-note">Earned permanently. Choose another chapter whenever you are ready.</p> : undefined}
      action={!earned ? <ActionControl game={game} payload={{ kind: 'select_chapter', chapterId: selected }} label="Focus on this chapter" canAct={canAct} onQueue={onQueue} extraDisabled={selected === active} compact /> : undefined}
      rules={<><p className="small-note">Pick one goal to focus your lab. The game records qualifying weeks automatically; earned chapters remain in this campaign’s save.</p><ul className="small-note">{definition.requirements.map(requirement => <li key={requirement}>{requirement}</li>)}</ul><p className="small-note">Use the same product and model for the consecutive weeks. Missing a requirement resets only the unfinished streak. Only the current focus earns progress under these campaign rules.</p></>} />
      : <p className="small-note" role="status">This exact chapter is unavailable. Select a known chapter to inspect or focus on it.</p>}
  </Section>;
}

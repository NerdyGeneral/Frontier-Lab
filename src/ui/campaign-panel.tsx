'use client';

import { useId, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { getCampaignView } from '../modules/campaign';
import { getFounderStanding } from '../modules/founder-standing';
import { Section } from './components';
import type { PanelProps } from './panels';
import { campaignActionLinks } from './guide-links';
import { ChapterPanel } from './chapter-panel';
import { CompanySpecialistAmbitions, CompanyWorldPanel } from './company-progression-panel';
import { CompanyGoalDetail } from './company-goal-detail';
import { WorkspaceTabs } from './workspace-views';

type CampaignSection = 'chapters' | 'specialist' | 'ambitions' | 'conditions';
const CAMPAIGN_VIEWS: readonly { id: CampaignSection; label: string }[] = [{ id: 'chapters', label: 'Chapters' }, { id: 'specialist', label: 'Specialist paths' }, { id: 'ambitions', label: 'Long-term ambitions' }, { id: 'conditions', label: 'Conditions' }];

export function CampaignPanel(props: PanelProps) {
  const { game } = props, id = useId();
  const [view, setView] = useState<CampaignSection>('chapters');
  return <Section title="Chapters and company ambitions" id="campaign" className="company-progression-workspace">
    <WorkspaceTabs id={id} label="Company progression views" items={CAMPAIGN_VIEWS} value={view} onChange={setView} />
    <div id={id + '-panel-chapters'} role="tabpanel" aria-labelledby={id + '-tab-chapters'} tabIndex={0} hidden={view !== 'chapters'}><ChapterPanel {...props} /></div>
    <div id={id + '-panel-specialist'} role="tabpanel" aria-labelledby={id + '-tab-specialist'} tabIndex={0} hidden={view !== 'specialist'}><CompanySpecialistAmbitions game={game} /></div>
    <div id={id + '-panel-ambitions'} role="tabpanel" aria-labelledby={id + '-tab-ambitions'} tabIndex={0} hidden={view !== 'ambitions'}><CampaignAmbitions game={game} /></div>
    <div id={id + '-panel-conditions'} role="tabpanel" aria-labelledby={id + '-tab-conditions'} tabIndex={0} hidden={view !== 'conditions'}><CompanyWorldPanel game={game} /></div>
  </Section>;
}

export function CampaignAmbitions({ game }: Pick<PanelProps, 'game'>) {
  const campaign = getCampaignView(game, CONTENT), standing = getFounderStanding(game);
  const [selection, setSelection] = useState<string>(() => campaign.routes.find(route => route.achievedWeek === null)?.id ?? campaign.routes[0]?.id ?? '');
  const selected = campaign.routes.find(route => route.id === selection);
  const achieved = selected?.achievedWeek !== null && selected?.achievedWeek !== undefined;
  return <div className="company-ambitions-workspace">
    <div className="company-goal-toolbar"><label className="line-control wide-select" htmlFor="company-ending">Long-term ambition<select id="company-ending" value={selection} onChange={event => setSelection(event.target.value)}>
      {!selected && <option value={selection}>Selected ambition unavailable</option>}
      {campaign.routes.map(route => <option key={route.id} value={route.id}>{route.name}{route.achievedWeek !== null ? ' · Earned' : ''}</option>)}
    </select></label><p className="small-note">{campaign.completedCount} / {campaign.routes.length} endings earned · Founder standing {standing.standingPoints} points ({standing.achievementPoints} × {(standing.weightBps / 100).toFixed(2)}% ownership weighting)</p></div>
    {selected ? <CompanyGoalDetail goalId={selected.id} name={selected.name} description={selected.description}
      status={achieved ? 'Earned · Week ' + selected.achievedWeek : selected.streak + ' / ' + selected.requiredWeeks + ' weeks'}
      streak={achieved ? selected.requiredWeeks : selected.streak} weeks={selected.requiredWeeks}
      criteria={selected.criteria.map(criterion => ({ ...criterion, links: campaignActionLinks(criterion.id) }))}
      nextRequirement={achieved ? undefined : selected.criteria.find(criterion => !criterion.met)?.label ?? 'All requirements met. Hold these results to finish the streak.'}
      reward={achieved ? <p className="small-note">This ending is unlocked. Keep running your company and work toward the other ambitions.</p> : undefined}
      rules={<><p className="small-note">The original three ambitions track your results automatically at the end of each week.</p><p className="small-note">Meet every goal for {selected.requiredWeeks} weeks in a row. Missing a goal resets an unfinished streak. Endings you have already earned stay unlocked.</p><p className="small-note">Requirements show your current company. A previously earned ending retains its original achievement week even if current results change.</p></>} />
      : <p className="small-note" role="status">This exact ambition is unavailable. Select a recorded ambition to inspect its requirements.</p>}
  </div>;
}

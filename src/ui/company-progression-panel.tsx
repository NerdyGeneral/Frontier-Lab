'use client';

import { useState } from 'react';
import { COMPANY_ORIGIN_LEGACIES } from '../content/company-progression';
import { getCompanyAmbitionView, getCompanyWorld } from '../modules/company-progression';
import type { PanelProps } from './panels';
import { CompanyGoalDetail } from './company-goal-detail';

export function CompanyWorldPanel({ game }: Pick<PanelProps, 'game'>) {
  const world = getCompanyWorld(game);
  if (!world) return <p className="small-note">This campaign has no recorded world conditions. Its existing campaign rules and progress remain in effect.</p>;
  const origin = COMPANY_ORIGIN_LEGACIES[game.slices.campaign.origin ?? 'garage'];
  return <article className="project-row company-world-view" aria-label="World conditions and founding advantage">
    <div className="project-heading"><h3>{world.name}</h3><span>Campaign conditions</span></div>
    <p className="small-note">{world.description}</p>
    <h4>Founding advantage · {origin.name}</h4><p className="small-note">{origin.description}</p>
    <p className="small-note">These conditions stay fixed for this campaign. A different campaign seed can favor another business path. Existing customers and market populations are unchanged.</p>
  </article>;
}

export function CompanySpecialistAmbitions({ game }: Pick<PanelProps, 'game'>) {
  const ambitions = getCompanyAmbitionView(game);
  const [choice, setSelection] = useState<string | null>(() => ambitions.find(ambition => ambition.earnedWeek === null)?.id ?? ambitions[0]?.id ?? null);
  const selection = choice ?? ambitions.find(ambition => ambition.earnedWeek === null)?.id ?? ambitions[0]?.id ?? '';
  const selected = ambitions.find(ambition => ambition.id === selection);
  if (!ambitions.length) return <p className="small-note">Specialist company paths become available when this campaign initializes company progression. Existing chapters and long-term ambitions remain available.</p>;
  return <div className="company-specialist-workspace">
    <div className="company-goal-toolbar"><label className="line-control wide-select" htmlFor="company-ambition">Specialist path<select id="company-ambition" value={selection} onChange={event => setSelection(event.target.value)}>
      {!selected && <option value={selection}>Selected path unavailable</option>}
      {ambitions.map(ambition => <option key={ambition.id} value={ambition.id}>{ambition.name}{ambition.earnedWeek !== null ? ' · Earned' : ''}</option>)}
    </select></label><p className="small-note">{ambitions.filter(ambition => ambition.earnedWeek !== null).length} / {ambitions.length} specialist paths earned</p></div>
    {selected ? <CompanyGoalDetail goalId={selected.id} name={selected.name} description={selected.description}
      status={selected.earnedWeek !== null ? `Earned · Week ${selected.earnedWeek}` : `${selected.streak} / ${selected.weeks} weeks`}
      streak={selected.earnedWeek !== null ? selected.weeks : selected.streak} weeks={selected.weeks} criteria={selected.criteria}
      nextRequirement={selected.earnedWeek !== null ? undefined : selected.criteria.find(criterion => !criterion.met)?.label ?? 'All requirements met. Sustain the company through the remaining weeks.'}
      reward={<p className="small-note"><strong>Systems research benefit.</strong> Earning any company path opens the frontier stage of systems research.</p>}
      rules={<><p className="small-note">These additional paths recognize efficient services, private delivery, verified work and hardware. All track delivered outcomes automatically.</p><p className="small-note">Meet every requirement in the same week for {selected.weeks} consecutive weeks. A missed requirement resets an unfinished streak. Earned company paths stay unlocked.</p></>} />
      : <p className="small-note" role="status">This exact specialist path is unavailable. Select a recorded path to inspect its requirements.</p>}
  </div>;
}

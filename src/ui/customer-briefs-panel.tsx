'use client';

import { useId, useState } from 'react';
import { CONNECTED_COMPANY_CONTENT_VERSION } from '../core/connected-company-version';

import { CUSTOMER_BRIEFS } from '../content/customer-briefs';
import { OPTIONAL_BRIEF_IDS, type CustomerBrief } from '../contracts/customer-briefs';
import { formatMoney } from '../core/math';
import { briefTargetText, getBriefModelProgress } from '../modules/customer-briefs';
import { getSpecialistBriefCandidate, isSpecialistBrief } from '../modules/specialist-briefs';
import { AI_SYSTEMS_CONTENT_VERSION } from '../core/ai-systems-version';
import { GAMEPLAY_POLISH_CONTENT_VERSION } from '../core/gameplay-polish-version';
import { SystemsBriefsPanel } from './systems-briefs-panel';
import { ActionControl, Section } from './components';
import type { PanelProps } from './panels';
import { WorkspaceTabs, WorkspacePager } from './workspace-views';
import type { BriefWorkspaceView } from './systems-briefs-panel';
import { activeSystemsBrief } from '../modules/systems-briefs';

export function deliveryLink(brief: CustomerBrief, props: PanelProps) {
  if (isSpecialistBrief(brief.id)) return { href: '#compute', label: 'Reserve the client’s serving capacity' };
  if (brief.id === 'launch-window' || brief.id === 'lean-service') return { href: '#compute', label: 'Manage compute capacity' };
  if (brief.id === 'research-sprint') return { href: '#research', label: 'Choose a research project' };
  const { view, game } = props;
  if (brief.id === 'consultancy-pilot' && !view.progress.dataReady) return { href: '#data', label: 'Prepare pilot data' };
  const progress = getBriefModelProgress(game, brief);
  if (!progress.trained.size) return { href: '#lab-projects', label: 'Design the training run' };
  return brief.id === 'consultancy-pilot' && progress.tested.size > 0
    ? { href: '#product', label: 'Launch Basic Chat' } : { href: '#models', label: 'Test the new model' };
}

export function CustomerBriefsPanel(props: PanelProps) {
  const { game, canAct, onQueue } = props;
  const id = useId();
  const [page, setPage] = useState<BriefWorkspaceView>('offers');
  const [selectedOffer, setSelectedOffer] = useState('');
  const [historyPage, setHistoryPage] = useState(0);
  const records = game.slices.campaign.customerBriefs ?? {};
  const active = Object.values(records).find(b => b.status === 'active');
  const systemsActive = activeSystemsBrief(game);
  const closed = Object.values(records).filter(b => b.status !== 'active').sort((a, b) => b.finishedWeek! - a.finishedWeek!);
  const earned = game.slices.company.companies[game.playerCompanyId].earnedRevenueCents > 0;
  const offers = OPTIONAL_BRIEF_IDS.filter(id => records[id]?.status !== 'completed'
    && (!isSpecialistBrief(id) || [GAMEPLAY_POLISH_CONTENT_VERSION, AI_SYSTEMS_CONTENT_VERSION, CONNECTED_COMPANY_CONTENT_VERSION].includes(game.contentVersion)));
  const chosenOffer = offers.find(id => id === selectedOffer) ?? offers[0];
  const shownHistoryPage = Math.min(historyPage, Math.max(0, Math.ceil(closed.length / 6) - 1));
  function activeCard(brief: CustomerBrief) {
    const def = CUSTOMER_BRIEFS[brief.id], target = briefTargetText(game, brief.id, brief), next = deliveryLink(brief, props);
    return <article className="project-row campaign-route" aria-label="Active customer brief">
      <div className="project-heading"><strong>{def.title}</strong><span>Due Week {brief.deadlineWeek}</span></div>
      <p>{def.client} · {formatMoney(def.feeCents)} on delivery</p>
      <p className="small-note">{def.terms}</p>
      {target && <p className="small-note">{target}</p>}
      {def.qualifyingWeeks > 1 && <><strong>{brief.qualifyingWeeks} / {def.qualifyingWeeks} consecutive weeks</strong>
        <progress value={brief.qualifyingWeeks} max={def.qualifyingWeeks} aria-label="Consecutive qualifying weeks" /></>}
      <p role="status">{brief.feedback}</p>
      <p className="guide-actions"><a href={next.href}>{next.label}</a>{brief.id === 'lean-service' && <a href="#business-commitments">Check client renewal</a>}</p>
    </article>;
  }
  function offer(id: typeof OPTIONAL_BRIEF_IDS[number]) {
    const def = CUSTOMER_BRIEFS[id];
    const candidate = isSpecialistBrief(id) ? getSpecialistBriefCandidate(game, id) : null;
    return <article key={id} className="project-row campaign-route">
      <div className="project-heading"><strong>{def.title}</strong><span>{formatMoney(def.feeCents)} · {def.weeks} weeks</span></div>
      <p className="small-note">{def.client}</p><p>{def.terms}</p>
      <p className="small-note">{def.advice}</p>
      {isSpecialistBrief(id) && <>
        <p className="small-note">{candidate ? briefTargetText(game, id, candidate) : 'No tested model meets every requirement yet. Build toward this target before accepting the client workload.'}</p>
        <p className="guide-actions"><a href="#lab-projects">Design a specialist</a><a href="#models">Inspect models and tests</a></p>
      </>}
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'accept_customer_brief', briefId: id }}
        label={(records[id]?.status === 'expired' ? 'Retry ' : 'Accept ') + def.title} compact />
    </article>;
  }
  return <Section title="Customer briefs" id="customer-briefs" className="customer-briefs-workspace focused-views">
    {(active || systemsActive) && <aside className="brief-active-status" aria-label="Active commission status">
      {active && <div><strong>{CUSTOMER_BRIEFS[active.id].title} · Due Week {active.deadlineWeek}</strong><p className="small-note" role="status">{active.feedback}</p></div>}
      {systemsActive && <div><strong>{systemsActive.terms.client} · Due Week {systemsActive.deadlineWeek}</strong><p className="small-note" role="status">{systemsActive.feedback}</p></div>}
      <button type="button" onClick={() => setPage('active')}>Open active work</button>
    </aside>}
    <WorkspaceTabs id={id} label="Customer briefs" items={[{ id: 'offers', label: 'Available work' }, { id: 'active', label: 'Active work' }, { id: 'relationships', label: 'Relationships' }, { id: 'history', label: 'Delivery history' }]} value={page} onChange={setPage} />
    {(['offers', 'active', 'relationships', 'history'] as const).map(view => <div key={view} className={view === 'offers' ? 'brief-offers-layout' : undefined} role="tabpanel" tabIndex={0} id={id + '-panel-' + view} aria-labelledby={id + '-tab-' + view} hidden={page !== view}>
      <SystemsBriefsPanel game={game} canAct={canAct} onQueue={onQueue} view={view} />
      {view === 'offers' && <section className="campaign-commission-picker"><h3>Campaign commissions</h3>
        {active ? <p className="small-note">A campaign commission is underway. Check Active work for its progress and next action.</p> : earned && chosenOffer ? <>
          <p className="small-note">Choose one commission at a time. The first delivery week is Week {game.week + 1}. The client pays on completion. Missed optional briefs can be tried again.</p>
          <label className="line-control wide-select" htmlFor={id + '-campaign-offer'}>Compare a commission<select id={id + '-campaign-offer'} value={chosenOffer} onChange={event => setSelectedOffer(event.target.value)}>{offers.map(offerId => <option key={offerId} value={offerId}>{CUSTOMER_BRIEFS[offerId].title} · {formatMoney(CUSTOMER_BRIEFS[offerId].feeCents)}</option>)}</select></label>
          {offer(chosenOffer)}
        </> : <p className="small-note">{earned ? 'All available commissions have been delivered.' : 'Make your first sale to receive customer commissions.'}</p>}
      </section>}
      {view === 'active' && <section><h3>Campaign commission</h3>{active ? activeCard(active) : <p className="small-note">No active campaign commission. Choose one under Available work.</p>}</section>}
      {view === 'history' && <section><h3>Campaign delivery history · {closed.length}</h3>{!closed.length && <p className="small-note">No completed or expired campaign commissions yet.</p>}<ul className="campaign-criteria">
        {closed.slice(shownHistoryPage * 6, shownHistoryPage * 6 + 6).map(brief => <li key={brief.id}><strong>{CUSTOMER_BRIEFS[brief.id].title}</strong>{' · Week ' + brief.finishedWeek + ' · '}
          {brief.status === 'completed' ? formatMoney(CUSTOMER_BRIEFS[brief.id].feeCents) + ' received' : 'Expired · no fee earned'}<p className="small-note">{brief.feedback}</p></li>)}
      </ul><WorkspacePager label="Campaign deliveries" page={shownHistoryPage} count={closed.length} onChange={setHistoryPage} /></section>}
    </div>)}
  </Section>;
}

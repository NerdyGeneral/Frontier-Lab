import type { GameState } from '../contracts/types';
import type { StudioPanelId } from '../core/studio-tasks';
import { MARKET_OPPORTUNITY_RULES, RIVAL_CAMPAIGN_RULES, RIVAL_TACTIC_RULES } from '../content/market-dynamics';
import { SEGMENT_BY_ID } from '../content/wave2-market';
import { formatMoney } from '../core/math';
import { getMarketOpportunityView } from '../modules/market-opportunities';
import { RIVAL_SYSTEMS_RULES } from '../modules/rival-systems';
import { CompanyWorldPanel } from './company-progression-panel';

export interface MarketDynamicsPanelProps {
  game: GameState;
  onNavigate?: (panel: StudioPanelId) => void;
}

/** The same announced window is used by the compact workspace and the legacy
 * briefing. Navigation opens an existing editor; it never funds an action. */
export function MarketOpportunityPanel({ game, onNavigate, compactEmpty = false }: MarketDynamicsPanelProps & { compactEmpty?: boolean }) {
  const view = getMarketOpportunityView(game), opportunity = view.active ?? view.upcoming;
  if (compactEmpty && !opportunity) return <section className="market-window-strip" aria-label="Buying opportunity status"><strong>No buying window active.</strong><span>{game.slices.markets.opportunityCalendar
    ? `Windows are announced ${MARKET_OPPORTUNITY_RULES.noticeWeeks} weeks ahead. Eligible offers participate automatically.`
    : 'This campaign uses its recorded market rules without a buying-window calendar.'}</span></section>;
  if (!game.slices.markets.opportunityCalendar) return <section className="market-opportunity-section"><h3>Buying opportunities</h3><p className="small-note">This campaign uses its recorded market rules without a buying-window calendar. Review customer needs and qualified offers to plan your next move.</p></section>;
  const responsePanel: StudioPanelId = opportunity?.segmentIds.includes('developers') ? 'developer-api'
    : opportunity?.segmentIds.includes('business') ? 'business-commitments' : 'product';
  return <section className="market-opportunity-section">
    <h3>Buying opportunities</h3>
    <p className="small-note">Buying windows are announced {MARKET_OPPORTUNITY_RULES.noticeWeeks} weeks ahead. You can prepare for one or keep your current strategy; participation is automatic for eligible offers.</p>
    {opportunity ? <article className="market-opportunity-card">
      <div className="asset-summary"><strong>{opportunity.name}</strong><span>{opportunity.status === 'active' ? 'Open now' : `Opens in ${opportunity.startsWeek - game.week} weeks`}</span></div>
      <p><strong>Weeks {opportunity.startsWeek}–{opportunity.endsWeek}</strong> · {opportunity.segmentIds.map(id => SEGMENT_BY_ID[id].name).join(' and ')}</p>
      <p>{opportunity.description}</p>
      <p className="small-note"><strong>{(opportunity.demandMultiplierBps / 10000).toFixed(2).replace(/0$/, '')}× the normal shopping rate</strong> among available customers. This raises opportunities for trials, not guaranteed sales. Qualification, competition, reach and available serving capacity still apply.</p>
      <p className="small-note">{opportunity.response}</p>
      <div className="market-dynamics-actions">{onNavigate ? <><button type="button" onClick={() => onNavigate(responsePanel)}>Review your offer</button><button type="button" onClick={() => onNavigate('compute')}>Check serving capacity</button></> : <><a href={'#' + responsePanel}>Review your offer</a><a href="#compute">Check serving capacity</a></>}</div>
    </article> : <p className="small-note">No buying window is active. {view.nextAnnouncementWeek !== null ? `The next opportunity is announced in Week ${view.nextAnnouncementWeek}.` : 'Keep developing your current offer.'}</p>}
  </section>;
}

export function RivalCampaignDetails({ game, companyId }: { game: GameState; companyId: string }) {
  const rival = game.slices.markets.rivals[companyId];
  if (!rival) return <p className="small-note" role="status">This rival is unavailable. Select another company to inspect its published plans.</p>;
  const campaign = rival.campaign, definition = campaign ? RIVAL_CAMPAIGN_RULES[campaign.kind] : null;
  const tactic = campaign?.tactics ? RIVAL_TACTIC_RULES[campaign.tactics.focus] : null;
  const decision = campaign?.lastDecision;
  const activity = decision && !rival.publicActivity.includes(decision) ? decision : rival.publicActivity;
  const additionalActivity = decision && activity === decision && !decision.includes(rival.publicActivity) ? rival.publicActivity : null;
  return <article className="rival-campaign-card">
    <div className="asset-summary"><strong>{game.slices.company.companies[rival.companyId].name}</strong><span>{rival.withdrawn ? 'Operations suspended' : campaign?.status === 'protecting-cash' ? 'Protecting cash' : campaign?.status === 'completed' ? 'Objective reached' : 'In progress'}</span></div>
    <h4>{campaign?.systems ? RIVAL_SYSTEMS_RULES[campaign.systems.focus].name : definition?.name ?? 'Preparing a strategy'}</h4>
    {campaign && <p className="small-note">{SEGMENT_BY_ID[campaign.targetSegment].name} · Review in Week {campaign.reviewWeek}{campaign.priceTargetCents !== null ? ` · Reference bill target ${formatMoney(campaign.priceTargetCents)}` : ''}</p>}
    {definition && <p className="small-note"><strong>{definition.name}.</strong> {definition.description}</p>}
    {campaign?.systems && <p className="small-note">{RIVAL_SYSTEMS_RULES[campaign.systems.focus].description}</p>}
    {tactic && <p className="small-note"><strong>Approach: {tactic.name}.</strong> {tactic.description}</p>}
    <p className="small-note">{activity}</p>
    {additionalActivity && <p className="small-note"><strong>Latest public activity.</strong> {additionalActivity}</p>}
  </article>;
}

/** Preserve the full standalone briefing for callers outside the market workspace. */
export function MarketDynamicsPanel({ game, onNavigate }: MarketDynamicsPanelProps) {
  if (!game.slices.markets.opportunityCalendar) return null;
  return <section className="market-dynamics-panel" aria-label="Market opportunities and rival plans">
    <CompanyWorldPanel game={game} />
    <MarketOpportunityPanel game={game} onNavigate={onNavigate} />
    <h3>Rival plans</h3>
    <p className="small-note">These are announced intentions, with review dates rather than promised completion dates. Rivals fund the same research, training, testing and delivery work that you do.</p>
    <div className="rival-campaign-list">{Object.values(game.slices.markets.rivals).map(rival => <RivalCampaignDetails game={game} companyId={rival.companyId} key={rival.companyId} />)}</div>
    <p className="small-note">You can compete on price, improve the offer, serve another audience, or keep a profitable niche. No response is required each week.</p>
  </section>;
}

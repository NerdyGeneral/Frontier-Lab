'use client';

import { modelAvailableForNewWork } from '../modules/model-library';
import { useEffect, useId, useState } from 'react';
import type { GameState } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { BUSINESS_BY_ID } from '../content/wave3-commerce';
import { TRUST_PACING } from '../content/wave5-balance';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { EVIDENCE_LINKS } from '../content/wave6-evidence';
import { formatMoney } from '../core/index';
import { getMarketView } from '../modules/markets';
import { getProductView } from '../modules/products';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { MarketOpportunityPanel, RivalCampaignDetails } from './market-dynamics-panel';
import { RivalIntelligenceWorkspace } from './world-intelligence-panel';
import { useStudioLaunchSelection, useStudioWorldSelection } from './studio-interaction-context';
import { getMarketOpportunityView } from '../modules/market-opportunities';
import { CompanyWorldPanel } from './company-progression-panel';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

type ProductDetails = ReturnType<typeof getProductView>;
const count = (amount: number) => amount.toLocaleString('en-US');
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const ownEvaluatedModels = (game: GameState) => Object.values(game.slices.models.versions).filter(model => modelAvailableForNewWork(game, game.playerCompanyId, model.id)
  && Object.values(game.slices.models.reports).some(report => report.companyId === game.playerCompanyId && report.modelId === model.id && isCapabilitySuite(report.suiteId)));

/** Replaces the model of a Business Documents offer (Customers & contracts). Basic Chat and Developer API offers change models on Products → Offers. */
export function ReplaceModel({ game, canAct, onQueue, current }: PanelProps & { current: ProductDetails }) {
  const candidates = ownEvaluatedModels(game);
  const [modelId, setModelId] = useState(current.model.id);
  const launch = useStudioLaunchSelection(), selection = (launch?.productKind ?? 'basic-chat') === current.product.kind ? launch : null;
  const [appliedIntent, setAppliedIntent] = useState<number | null>(null), [explicitSelection, setExplicitSelection] = useState(false);
  const [reportId, setReportId] = useState<string | undefined>(), [selectionProblem, setSelectionProblem] = useState<string | undefined>();
  const incoming = !!selection && selection.intentId !== appliedIntent, requestedId = incoming ? selection.modelId : modelId;
  const requestedReport = incoming ? selection.reportId : reportId;
  const model = candidates.find(item => item.id === requestedId) ?? (incoming || explicitSelection ? undefined : candidates[0]);
  const report = requestedReport ? game.slices.models.reports[requestedReport] : undefined;
  const problem = (incoming ? selection.unavailableReason : selectionProblem)
    ?? (!model && (incoming || explicitSelection) ? 'The chosen replacement is unavailable or has not completed its capability evaluation. Choose a model explicitly.' : undefined)
    ?? (requestedReport && (!report || report.modelId !== model?.id || report.companyId !== game.playerCompanyId || !isCapabilitySuite(report.suiteId)) ? 'The selected report does not belong to this tested model. Choose a replacement explicitly.' : undefined);
  useEffect(() => {
    if (!incoming) return;
    setModelId(selection.modelId ?? ''); setReportId(selection.reportId); setSelectionProblem(selection.unavailableReason); setExplicitSelection(true); setAppliedIntent(selection.intentId);
  }, [incoming, selection]);
  return <div>{problem && <p className="bottleneck" role="status">{problem}</p>}<label className="line-control wide-select" htmlFor={current.product.id + '-replacement'}>Replacement model<select id={current.product.id + '-replacement'} value={model?.id ?? ''} onChange={event => { setModelId(event.target.value); setReportId(undefined); setSelectionProblem(undefined); setExplicitSelection(true); }} disabled={!canAct || !candidates.length}>{!model && <option value="">Choose a tested replacement</option>}{candidates.map(item => <option key={item.id} value={item.id}>{item.name} · {item.family}</option>)}</select></label>
    <ActionControl game={game} payload={model && !problem ? { kind: 'upgrade_product', productId: current.product.id, modelId: model.id } : null} label="Deploy replacement model" canAct={canAct} onQueue={onQueue} extraDisabled={model?.id === current.model.id} emptyReason={problem} />
    <p className="small-note">Deployment takes 20 Design points and pauses service until the replacement is ready. Subscriptions receive service credits during the gap.</p>
  </div>;
}

type ProductModelArea = 'release' | 'efficiency';

/** The Business Documents model area's two choices. */
export function ProductModelChoices({ id, value, onChange }: { id: string; value: ProductModelArea; onChange: (value: ProductModelArea) => void }) {
  const items: { id: ProductModelArea; label: string }[] = [{ id: 'release', label: 'Model & release' }, { id: 'efficiency', label: 'Serving efficiency' }];
  return <div className="product-model-choices" role="group" aria-label="Model controls">{items.map((item, index) => <button type="button" key={item.id}
    id={id + '-model-choice-' + item.id} aria-controls={id + '-model-' + item.id} aria-pressed={value === item.id}
    onClick={() => onChange(item.id)} onKeyDown={event => {
      const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (index + 1) % items.length
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (index + items.length - 1) % items.length : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault(); onChange(items[next].id); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
    }}>{item.label}</button>)}</div>;
}

type MarketRival = ReturnType<typeof getMarketView>['rivals'][number];

/** Public offers are matched to the same ordered sources as getMarketView so
 * inspection retains a stable offer ID when another release becomes public. */
function MarketRivalRecord({ game, rival }: { game: GameState; rival: MarketRival }) {
  const id = useId();
  const [chosenOffers, setChosenOffers] = useState<Record<string, string>>({});
  const [contractPages, setContractPages] = useState<Record<string, number>>({});
  const sources = Object.values(game.slices.products.offers).filter(offer => offer.companyId === rival.companyId
    && game.slices.models.versions[offer.publicModelId ?? game.slices.products.deployments[offer.deploymentId]?.modelId]?.status === 'released');
  const offers = rival.products.map((offer, index) => ({ ...offer, id: sources[index].id }));
  const chosenId = chosenOffers[rival.companyId] ?? offers[0]?.id ?? '';
  const selected = offers.find(offer => offer.id === chosenId);
  const page = Math.min(contractPages[rival.companyId] ?? 0, Math.max(0, Math.ceil(rival.commitments.length / 4) - 1));
  return <div className="market-rival-record">
    <div className="market-workspace-columns">
      <section className="market-workspace-card"><h3>Plan and public activity</h3><RivalCampaignDetails game={game} companyId={rival.companyId} />
        <p className="small-note">Review dates are announced intentions, not promised completion dates. Rivals fund staff, compute, research and delivery under the same operating rules.</p>
      </section>
      <section className="market-workspace-card"><h3>Published offers</h3>
        {offers.length || chosenId ? <label className="market-record-picker" htmlFor={id + '-offer'}>Public offer<select id={id + '-offer'} value={chosenId} onChange={event => setChosenOffers(previous => ({ ...previous, [rival.companyId]: event.target.value }))}>
          {chosenId && !selected && <option value={chosenId}>Selected offer unavailable</option>}
          {offers.map(offer => <option key={offer.id} value={offer.id}>{offer.name} · {offer.kind === 'developer-api' ? 'API' : offer.kind === 'business-docs' ? 'Documents' : 'Chat'}</option>)}
        </select></label> : <p className="small-note">No released public offer is visible for this company.</p>}
        {selected ? <div className="market-published-offer" data-market-offer={selected.id}>
          <p className="market-record-title"><strong>{selected.model}</strong><span>{selected.status === 'active' ? 'Active offer' : selected.status === 'paused' ? 'Paused offer' : 'Deployment in progress'}</span></p>
          <Metrics><Metric label={selected.kind === 'developer-api' ? 'Reference API bill' : 'Published subscription'}>{formatMoney(selected.priceCents)} / week</Metric>
            <Metric label="Accounts">{count(selected.accounts)}</Metric><Metric label="Included requests">{count(selected.allowance)} / week</Metric>
            <Metric label="Last delivered">{selected.serviceBps !== undefined ? percent(selected.serviceBps) : 'Not reported'}</Metric>
            <Metric label="Conversation / documents">{selected.capabilityBps.conversation / 100} / {selected.capabilityBps.documents / 100}</Metric>
            <Metric label="Coding / tools">{selected.capabilityBps.coding / 100} / {selected.capabilityBps.tools / 100}</Metric><Metric label="Reliability">{percent(selected.reliabilityBps)}</Metric></Metrics>
        </div> : chosenId ? <p className="small-note" role="status">The selected public offer is unavailable. Choose another published offer to inspect its terms.</p> : null}
      </section>
    </div>
    <section className="market-workspace-card market-rival-contracts"><h3>Business commitments <span>{rival.commitments.length}</span></h3>
      {rival.commitments.length ? <><div className="market-table-scroll"><table className="compact-table"><caption>{rival.name} · signed delivery and renewal terms</caption><thead><tr><th scope="col">Customer</th><th scope="col">Delivery</th><th scope="col">Status</th></tr></thead><tbody>{rival.commitments.slice(page * 4, (page + 1) * 4).map(contract => <tr key={contract.id}>
        <th scope="row">{BUSINESS_BY_ID[contract.customerId].name}</th><td>{contract.contractKind === 'customer-hosted' ? 'Buyer-hosted license' : 'Private deployment'}</td><td>{contract.status === 'active' ? `Term ${contract.termIndex} · ends Week ${contract.termEndsWeek}` : 'Delivery in progress'}</td>
      </tr>)}</tbody></table></div><WorkspacePager label="Rival commitments" page={page} count={rival.commitments.length} size={4} onChange={value => setContractPages(previous => ({ ...previous, [rival.companyId]: value }))} /></> : <p className="small-note">No building or active private-delivery commitments are public for this rival.</p>}
    </section>
  </div>;
}

export function MarketPanel(props: PanelProps) {
  const { game } = props, intent = useStudioWorldSelection();
  const intelligenceAvailable = game.slices.world.unlockedWeek !== null;
  const id = useId();
  const [view, setView] = useState<'overview' | 'customers' | 'rivals' | 'trust' | 'intelligence'>('overview');
  const [seenIntel, setSeenIntel] = useState<number | null>(null), [visitedIntel, setVisitedIntel] = useState(false);
  if (intelligenceAvailable && intent?.kind === 'world-intelligence' && intent.intentId !== seenIntel) {
    setSeenIntel(intent.intentId); setView('intelligence'); setVisitedIntel(true);
  }
  const [segmentId, setSegmentId] = useState('regular');
  const [rivalId, setRivalId] = useState<string | undefined>();
  const market = getMarketView(game, CONTENT);
  const opportunityView = getMarketOpportunityView(game), opportunity = opportunityView.active ?? opportunityView.upcoming;
  const segment = market.segments.find(item => item.id === segmentId)!;
  const selectedRivalId = rivalId ?? market.rivals[0]?.companyId ?? '';
  const rival = market.rivals.find(item => item.companyId === selectedRivalId);
  const ownRank = segment.contenders.findIndex(offer => offer.companyId === game.playerCompanyId);
  const responsePanel = segment.market === 'developer' ? 'developer-api' : segment.market === 'business' ? 'business-commitments' : 'product';
  return <Section title="Market and rivals" id="market"><div className="market-workspace">
    <div className="market-status-strip" aria-label="Current market status"><span>Company trust <strong>{percent(market.trustBps)}</strong></span><span>Public accounts <strong>{count(market.segments.reduce((sum, item) => sum + item.yours, 0))}</strong></span>
      <span>{opportunity ? <><strong>{opportunity.name}</strong> · {opportunity.status === 'active' ? `Open through Week ${opportunity.endsWeek}` : `Opens Week ${opportunity.startsWeek}`}</> : opportunityView.nextAnnouncementWeek !== null ? `Next window announced Week ${opportunityView.nextAnnouncementWeek}` : 'No announced buying window'}</span>
    </div>
    <WorkspaceTabs id={id} label="Market views" value={view} onChange={next => { setView(next); if (next === 'intelligence') setVisitedIntel(true); }} items={[
      { id: 'overview', label: 'Overview' }, { id: 'customers', label: 'Customers' }, { id: 'rivals', label: 'Rivals' }, { id: 'trust', label: 'Trust & conditions' },
      ...(intelligenceAvailable ? [{ id: 'intelligence' as const, label: 'Intelligence' }] : []),
    ]} />
    <div className="market-workspace-view" role="tabpanel" id={id + '-panel-overview'} aria-labelledby={id + '-tab-overview'} hidden={view !== 'overview'} tabIndex={0}>
      <div className="market-overview-layout">
        <div className={opportunity ? 'market-workspace-card market-overview-opportunity' : 'market-overview-empty'}><MarketOpportunityPanel game={game} compactEmpty /></div>
        <section className="market-workspace-card market-overview-customers"><header className="market-overview-heading"><h3>Customer markets</h3><p className="small-note">Choose a segment to inspect its needs and qualified suppliers.</p></header>
          <div className="market-table-scroll"><table className="compact-table market-population-table"><caption className="visually-hidden">Finite customers · your accounts and available demand</caption><thead><tr><th scope="col">Segment</th><th scope="col">Population</th><th scope="col">Yours</th><th scope="col">Available</th><th scope="col">Your offer</th></tr></thead><tbody>{market.segments.map(item => <tr key={item.id}>
            <th scope="row"><button type="button" className="market-segment-link" onClick={() => { setSegmentId(item.id); setView('customers'); }}>{item.name.replace(' consumers', '')}</button></th><td>{count(item.population)}</td><td>{count(item.yours)}</td><td>{count(item.outside)}</td><td>{item.eligible ? 'Qualifies' : 'Not qualified'}</td>
          </tr>)}</tbody></table></div>
          <p className="small-note">Available customers exclude current subscribers, trials, signed business commitments and customers returning next week.</p>
        </section>
      </div>
      <p className="market-latest-note"><strong>Latest market update.</strong> {market.lastExplanation}</p>
    </div>
    <div className="market-workspace-view" role="tabpanel" id={id + '-panel-customers'} aria-labelledby={id + '-tab-customers'} hidden={view !== 'customers'} tabIndex={0}>
      <label className="market-record-picker" htmlFor={id + '-segment'}>Customer segment<select id={id + '-segment'} value={segmentId} onChange={event => setSegmentId(event.target.value)}>{market.segments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <div className="market-workspace-columns">
        <section className="market-workspace-card"><h3>{segment.name}</h3><p className="market-qualification">{segment.eligible ? 'Your offer qualifies for this segment' : 'Your offer does not currently qualify'}{ownRank >= 0 && <span>Rank {ownRank + 1} of {segment.contenders.length} qualified suppliers</span>}</p>
          <Metrics><Metric label="Your accounts">{count(segment.yours)}</Metric><Metric label="Available / total">{count(segment.outside)} / {count(segment.population)}</Metric><Metric label="All paying / trial accounts">{count(segment.paying)} / {count(segment.trials)}</Metric>{segment.market === 'business' && <Metric label="Contracts · all suppliers">{count(segment.committed)}</Metric>}<Metric label="Returning next week">{count(segment.returning)}</Metric></Metrics>
          <div className="market-table-scroll"><table className="compact-table market-offer-ranking"><caption>Qualified suppliers · current customer shortlist</caption><thead><tr><th scope="col">Rank</th><th scope="col">Supplier</th></tr></thead><tbody>{segment.contenders.map((offer, index) => <tr key={offer.companyId} data-player={offer.companyId === game.playerCompanyId || undefined}><td>{index + 1}</td><th scope="row">{offer.name}{offer.companyId === game.playerCompanyId && <span> · Your company</span>}</th></tr>)}</tbody></table></div>
          {!segment.contenders.length && <p className="small-note">No supplier currently qualifies. The market is open to an eligible offer.</p>}
        </section>
        <section className="market-workspace-card"><h3>Needs and workload</h3><Metrics><Metric label={segment.market === 'developer' ? 'Reference bill' : 'Reference budget'}>{formatMoney(segment.referencePriceCents)} / week</Metric><Metric label={segment.market === 'consumer' ? 'Typical exchanges' : 'Typical requests'}>{count(segment.exchanges)} / week</Metric>
          {segment.minConversationBps > 0 && <Metric label="Conversation requirement">{segment.minConversationBps / 100}</Metric>}{segment.minDocumentsBps > 0 && <Metric label="Document requirement">{segment.minDocumentsBps / 100}</Metric>}{segment.minCodingBps > 0 && <Metric label="Coding requirement">{segment.minCodingBps / 100}</Metric>}<Metric label="Reliability requirement">{percent(segment.minReliabilityBps)}</Metric><Metric label="Execution-error tolerance">{percent(segment.errorToleranceBps)}</Metric></Metrics>
          <p className="small-note">{segment.market === 'developer' ? 'Developer accounts form a separate market. API usage is billed by executed tokens.' : segment.market === 'business' ? 'Businesses form a separate market. Research Retrieval for Business Documents, then Enterprise operations for private deployments and buyer-hosted licenses. Their delivery and support terms are managed under Business contracts.' : 'Quality, service, price, allowance and company trust affect who joins and who stays.'}</p>
          <div className="market-dynamics-actions"><a href={'#' + responsePanel}>Review your offer</a><a href="#compute">Check serving capacity</a></div>
        </section>
      </div>
      <p className="small-note">Budget shoppers and developers give extra weight to the bill. Larger buyers favor task fit and reliability. Recent paid fulfillment affects the shortlist. Reach and available capacity still limit trial offers.</p>
      {segment.market === 'business' && <p className="small-note">An eligible alternative can weaken generic business renewals. Named agreements stay with the signed supplier through delivery and renewal under their own terms.</p>}
    </div>
    <div className="market-workspace-view" role="tabpanel" id={id + '-panel-rivals'} aria-labelledby={id + '-tab-rivals'} hidden={view !== 'rivals'} tabIndex={0}>
      <label className="market-record-picker" htmlFor={id + '-rival'}>Rival company<select id={id + '-rival'} value={selectedRivalId} onChange={event => setRivalId(event.target.value)}>
        {!market.rivals.length && !selectedRivalId && <option value="">No public rivals</option>}{selectedRivalId && !rival && <option value={selectedRivalId}>Selected rival unavailable</option>}{market.rivals.map(item => <option key={item.companyId} value={item.companyId}>{item.name} · {item.withdrawn ? 'Withdrawn' : item.style === 'frontier' ? 'Frontier research' : item.style === 'efficient' ? 'Low-cost API' : 'Enterprise licensing'}</option>)}
      </select></label>
      {rival ? <MarketRivalRecord game={game} rival={rival} /> : <p className="small-note" role="status">{selectedRivalId ? 'The selected rival is unavailable. Choose another public company.' : 'This campaign has no public rival companies to inspect.'}</p>}
      <p className="small-note">You can compete on price, improve the offer, serve another audience, or keep a profitable niche. No response is required each week.</p>
    </div>
    <div className="market-workspace-view" role="tabpanel" id={id + '-panel-trust'} aria-labelledby={id + '-tab-trust'} hidden={view !== 'trust'} tabIndex={0}>
      <div className="market-workspace-columns">
        <section className="market-workspace-card"><h3>How trust changes</h3><p className="small-note">Trust changes once per company per week on the 0–100 scale. Adding products does not multiply the weekly gain.</p>
          <Metrics><Metric label="Good paid-service week">+{(TRUST_PACING.goodWeekBps / 100).toFixed(2)} points</Metric><Metric label="All paid models reduce confident errors">+{(TRUST_PACING.calibratedGoodWeekBps / 100).toFixed(2)} points</Metric><Metric label="Poor paid-service week">−{(TRUST_PACING.poorWeekLossBps / 100).toFixed(2)} points</Metric></Metrics>
          <p className="small-note">Gains require actual paid service that meets fulfillment and reliability checks. The larger gain requires reduced confident-error tendency on every paid product’s model. Check delivered service and <a href="#models">model behavior</a>.</p>
          <p className="small-note">An active document evidence checker also needs source support for at least {EVIDENCE_LINKS.trustSupportFloorBps / 100}% of completed requests. Withheld answers add customer friction.</p>
        </section>
        <section className="market-workspace-card"><h3>Campaign conditions</h3><CompanyWorldPanel game={game} /><p className="small-note">The market remains finite. A buying window changes the shopping rate among available customers; it does not add customers or guarantee sales.</p></section>
      </div>
    </div>
    {intelligenceAvailable && <div className="market-workspace-view" role="tabpanel" id={id + '-panel-intelligence'} aria-labelledby={id + '-tab-intelligence'} hidden={view !== 'intelligence'} tabIndex={0}>
      {visitedIntel && <RivalIntelligenceWorkspace {...props} />}
    </div>}
  </div></Section>;
}

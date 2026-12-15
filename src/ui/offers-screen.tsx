'use client';

import {useContext} from 'react';
import {CompanyRequest} from './headquarters';
import { DIRECTIVES, type Directive, POSITIONS, type Position } from '../contracts/strategy';
import { promises,positionLabels } from '../modules/company-strategy';
import { ServiceExposure } from './service-exposure';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, ArrowUpRight } from 'lucide-react';
import type { GameState, ProductOffer } from '../contracts/types';
import { weakestServiceBps } from '../modules/tier-rules';
import { CONTENT } from '../content/catalog';
import { formatMoney, formatUnits } from '../core/math';
import type { StudioIntent, StudioPanelId } from '../core/studio-tasks';
import { activeSafeRollout } from '../core/safe-rollout';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { feedbackResearchReady } from '../modules/feedback';
import { getOfferDemandBreakdown, getOfferGrowthLimit, type GrowthLimit, type OfferGrowthLimit } from '../modules/offer-insights';
import { activePreparedRelease } from '../modules/prepared-releases';
import { getProductView } from '../modules/products';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics } from './components';
import { AssuredApiPanel } from './assured-api-panel';
import { nextProInvite } from '../modules/offer-access';
import { OfferAccessControls } from './offer-access-controls';
import { OfferComparison } from './offer-comparison';
import { BatchInferencePanel } from './batch-inference-panel';
import { FeedbackPanel } from './feedback-panel';
import { FeedbackReviewPanel } from './feedback-review-panel';
import { ChangeModel, latestSafeRollout, ReleaseWork, SafeRolloutProgress } from './offer-change-model';
import { ConsumerSessions, FeatureForm, ownEvaluatedModels, ProductBillingRules, ProductInvoiceHistory, ProductUsageMeter, productName, TermsForm,
  type PlayerProductKind, type ProductDetails } from './offer-forms';
import type { PanelProps } from './panels';
import { useFitRows } from './fit-rows';
import { ProductControlSectionsProvider } from './product-control-section';
import { ProductEfficiencyControls } from './product-efficiency-controls';
import { getGameSectionVisibility } from './guide-links';
import { getProductGrowthInsights } from './product-growth-insights';
import { ProductStrategyControls } from './product-strategy-controls';
import { ProductWorkloadControls, RetireProductControl } from './product-workload-controls';
import { RuntimeGuardrailsPanel } from './runtime-guardrails-panel';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';
import { StudioPrivateAppliance } from './studio-appliance-desk';
import { useStudioLaunchSelection, useStudioResearchApplicationSelection, useStudioTaskActions } from './studio-interaction-context';
import type { StudioSectionScreenProps } from './studio-section-screens';

import { type Admissions, nextAdmissions } from '../modules/admission-outlook';
import { SimulationClient } from '../persistence/simulation-client';
import { productProfit } from '../modules/product-profit';
import { Lifecycle, Cohorts } from './product-lifecycle';
import { ProfitPart, RetentionPart } from './offer-operations';
export type OfferTab = 'cohorts' | 'forecasts' | 'profit' | 'retention' | 'lifecycle' | 'overview' | 'plans' | 'settings' | 'billing' | 'model' | 'efficiency' | 'feedback';
export type OffersPart = 'offers' | 'selected' | 'new' | 'appliances';
export const OFFERS_PART_ANCHOR: Record<OffersPart, string> = { offers: 'offers-all', selected: 'offers-selected', new: 'offers-new', appliances: 'offers-appliances' };
/** The tabs of the Offers screen. The selected offer opens inside the table, so it has no tab of its own. */
export type OffersTab = Exclude<OffersPart, 'selected'>;
export const OFFERS_TABS: readonly { id: OffersTab; label: string }[] = [{ id: 'offers', label: 'All offers' }, { id: 'new', label: 'New offer' }, { id: 'appliances', label: 'Private appliances' }];
export const offersTabFor = (part: OffersPart): OffersTab => part === 'selected' ? 'offers' : part;
const OFFER_TABS: {id: OfferTab; label:string}[] = [
  {id:'overview',label:'Overview'},{id:'plans',label:'Plans'},{id:'model',label:'Models'},
  {id:'retention',label:'Customers'},{id:'profit',label:'Financials'},
];
const sections:Partial<Record<OfferTab,[OfferTab,string][]>>={
  plans:[['plans','Price & access'],['settings','Settings'],['lifecycle','Migration & retirement']],
  model:[['model','Releases'],['efficiency','Efficiency & routing']],
  retention:[['retention','Retention'],['cohorts','Cohorts'],['feedback','Feedback']],
  profit:[['profit','Profit'],['billing','Billing'],['forecasts','Forecasts']],
};
const primaryFor=(tab:OfferTab) => OFFER_TABS.find(t=>t.id===tab || sections[t.id]?.some(([id])=>id===tab))?.id ?? 'overview';

function useAdmissions(game: GameState, active:boolean) {
  const [result,show]=useState<{game: GameState; rows:Admissions|null}>();
  const [client]=useState(()=>new SimulationClient());
  useEffect(()=>()=>client.close(),[client]);
  useEffect(()=>{
    if(!active || typeof window==='undefined')return;
    let current=true;
    const timer=window.setTimeout(async()=>{
      try {
        const reply=await client.request(game,'admissions');
        if(!current)return;
        if(reply?.error) throw new Error(reply.error);
        const rows=reply?.admissions ?? nextAdmissions(game);
        if(current) show({game,rows});
      }catch{ if(current)show({game,rows:null}); }
    },60);
    return ()=>{current=false;window.clearTimeout(timer);};
  },[game,active,client]);
  return result?.game===game ? result.rows : undefined;
}
const PLAYER_KINDS: PlayerProductKind[] = ['basic-chat', 'developer-api'];
/** The height of one offer's row in the table on a desktop window. */
const OFFER_ROW_PX = 38;

const count = (amount: number) => amount.toLocaleString('en-US');
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';

/** Where a request lands: an offer and its tab, the new-offer form, or the appliance part. */
export interface OffersRequest { part: OffersPart; offerId: string | null; tab: OfferTab; newKind: PlayerProductKind; candidateId: string | null }

export function playerOffers(game: GameState): ProductOffer[] {
  return Object.values(game.slices.products.offers).filter(offer => offer.companyId === game.playerCompanyId && (PLAYER_KINDS as string[]).includes(offer.kind))
    .sort((a, b) => Number(a.retiredWeek !== undefined) - Number(b.retiredWeek !== undefined) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

const liveOfKind = (game: GameState, kind?: PlayerProductKind) => playerOffers(game).filter(offer => offer.retiredWeek === undefined && (!kind || offer.kind === kind));

/** The offer whose model work is under way, for release and rollout links. */
function releaseOffer(game: GameState): ProductOffer | undefined {
  const live = liveOfKind(game);
  return live.find(offer => activeSafeRollout(game, offer.id) || activePreparedRelease(game, offer.id)) ?? live[0];
}

/** Map an old panel id or deep link onto the part of the Offers screen it used to open. */
export function offersRequestFor(game: GameState, requestedPanel: StudioPanelId | null, intent: StudioIntent | null): OffersRequest | null {
  const offerRequest = (offerId: string, tab: OfferTab, candidateId: string | null = null): OffersRequest => ({ part: 'selected', offerId, tab, newKind: 'basic-chat', candidateId });
  const newOffer = (kind: PlayerProductKind): OffersRequest => ({ part: 'new', offerId: null, tab: 'overview', newKind: kind, candidateId: null });
  if (intent?.kind === 'product-candidate' || intent?.kind === 'product-replacement') {
    const offer = game.slices.products.offers[intent.productId];
    if (offer?.companyId === game.playerCompanyId && offer.retiredWeek === undefined) return offerRequest(offer.id, 'model', intent.kind === 'product-candidate' ? intent.candidateId : null);
  }
  if (intent?.kind === 'first-launch') {
    const chat = liveOfKind(game, 'basic-chat')[0];
    return chat ? offerRequest(chat.id, 'model', intent.candidateId) : newOffer('basic-chat');
  }
  if (intent?.kind === 'task' && intent.task === 'manage-basic-chat') {
    const chat = liveOfKind(game, 'basic-chat')[0];
    if (chat) return offerRequest(chat.id, 'settings');
  }
  if (intent?.kind === 'task' && intent.task === 'launch-basic-chat' && !liveOfKind(game, 'basic-chat').length) return newOffer('basic-chat');
  if (requestedPanel === 'release-desk' || (intent?.kind === 'task' && intent.task === 'release-decision')) {
    const offer = releaseOffer(game);
    return offer ? offerRequest(offer.id, 'model') : { part: 'appliances', offerId: null, tab: 'overview', newKind: 'basic-chat', candidateId: null };
  }
  if (requestedPanel === 'developer-api' || requestedPanel === 'product') {
    const kind: PlayerProductKind = requestedPanel === 'developer-api' ? 'developer-api' : 'basic-chat';
    const offer = liveOfKind(game, kind)[0];
    return offer ? offerRequest(offer.id, 'overview') : newOffer(kind);
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Rows

interface OfferRow { admissions?: Admissions[string] | null; margin?:number; offer: ProductOffer; details: ProductDetails; growth: OfferGrowthLimit | null; modelName: string; revenueCents: number | null; servingCents: number | null }

function offerRows(game: GameState, only?: string): OfferRow[] {
  const costs = game.slices.compute.modelServingCosts;
  const weekCosts = costs && costs.week === game.week && costs.companyId === game.playerCompanyId ? costs.lines : null;
  return playerOffers(game).filter(offer => !only || offer.id === only).map(offer => {
    const details = getProductView(game, offer.id, CONTENT);
    const usage = details.usage?.week === game.week ? details.usage : null;
    return { offer, details, margin:productProfit(game,offer)?.contribution, growth: offer.retiredWeek === undefined ? getOfferGrowthLimit(game, offer.id, CONTENT) : null,
      modelName: game.slices.models.versions[game.slices.products.deployments[offer.deploymentId]?.modelId]?.name ?? 'No model',
      revenueCents: usage ? usage.billedCents : null,
      servingCents: weekCosts && usage ? weekCosts.filter(line => line.sourceId === offer.id).reduce((sum, line) => sum + line.totalCents, 0) : null };
  });
}

/** The limit that binds next week, with the numbers it is measured in. */
export function bindingLimit(growth: OfferGrowthLimit | null): GrowthLimit | null {
  if (!growth) return null;
  const id = growth.nextWeek.binding ?? growth.lastWeek.binding;
  return growth.limits.find(limit => limit.id === id) ?? null;
}

/** Current ceilings and observed admissions are distinct from a simulated forecast. */
export function growthLimitSentence(growth: OfferGrowthLimit, limit: GrowthLimit): string {
  if (limit.id==='price-value') return 'Initial interest · '+count(limit.trialsPerWeek??0)+' before overflow';
  if (limit.id==='signup-limit' && limit.label==='Service protection') return 'Trials held for paid service';
  if (limit.id === 'capacity') return 'Serving capacity · ' + count(limit.trialsPerWeek ?? 0) + ' spare trial slots';
  if (limit.id === 'signup-limit') return limit.trialsPerWeek ? 'Signup cap · ' + count(limit.trialsPerWeek) + ' new trials a week' : 'Signups closed';
  if (limit.id === 'model-gate') return 'Model gate: the model qualifies for no customer segment.';
  if (limit.id === 'market-size') return `Market size: ${count(limit.trialsPerWeek ?? 0)} people left to reach.`;
  return `${limit.label} · up to ${count(limit.trialsPerWeek ?? 0)} prospective trials (${count(growth.lastWeek.trials)} admitted last week)`;
}

/** "Hire one commercial staff member adds 22 trials a week ($… upfront, $… a week)". */
export function growthFixSentence(limit: GrowthLimit): string | null {
  const fix = limit.fix;
  if (!fix) return null;
  const costs = [fix.upfrontCents ? formatMoney(fix.upfrontCents) + ' to hire' : null, fix.weeklyCents ? formatMoney(fix.weeklyCents) + ' a week' : null].filter(Boolean);
  return fix.action + (fix.liftsTrialsPerWeek ? ` to reach up to ${count(fix.liftsTrialsPerWeek)} more shoppers a week` : '')
    + (fix.restoresCU ? ` (restores ${formatUnits(fix.restoresCU)} CU)` : '') + (costs.length ? ` · ${costs.join(', ')}` : '') + '.';
}

function statusLabel(offer: ProductOffer) {
  return offer.retiredWeek !== undefined ? 'Retired week ' + offer.retiredWeek : offer.status === 'deploying' ? 'Deploying' : offer.status === 'paused' ? 'Paused' : 'Live';
}

// ---------------------------------------------------------------------------------------------
// Selected offer parts

/** `belowPx` is the height of whatever the page shows under the open offer, so a paged list inside it can stop above that. */
type OfferPartProps = PanelProps & { row: OfferRow; onTab: (tab: OfferTab) => void; onOpenPanel: (panel: StudioPanelId) => void; belowPx?: number };

function GrowthFix({ limit, onTab, onOpenPanel }: { limit: GrowthLimit; onTab: (tab: OfferTab) => void; onOpenPanel: (panel: StudioPanelId) => void }) {
  const actions = useStudioTaskActions();
  const sentence = growthFixSentence(limit);
  if (!sentence) return null;
  const hire = (role: 'commercial' | 'infrastructure') => actions?.hireStaff ? actions.hireStaff(role, sentence) : onOpenPanel('people');
  const button = limit.id === 'reach' ? { label: 'Hire commercial staff', run: () => hire('commercial') }
    : limit.id === 'capacity' ? (limit.fix?.restoresCU ? { label: 'Hire infrastructure staff', run: () => hire('infrastructure') } : { label: 'Open capacity', run: () => onOpenPanel('compute') })
      : limit.id === 'price-value' ? { label: 'Open plans', run: () => onTab('plans') }
        : limit.id === 'model-gate' ? { label: 'Change model', run: () => onTab('model') } : null;
  return <p className="offer-growth-fix">{sentence} {button && <button type="button" className="offer-link-button" onClick={button.run}>{button.label}</button>}</p>;
}

function OfferActivity({ game, offer }: { game: GameState; offer: ProductOffer }) {
  const activity = game.slices.markets.movements?.[offer.id];
  const review = game.slices.markets.reviews?.findLast(r => r.offerId === offer.id && (r.through > r.start || game.queuedCommands.some(c => c.id === r.commandId)));
  const chat = offer.kind === 'basic-chat';
  const bridge = activity?.bridge;
  const previous = !bridge && activity ? game.slices.products.invoices.find(row => row.productId === offer.id && row.week === activity.week - 1) : null;
  const priorBill = bridge?.previous ?? previous?.amountCents;
  const signed = (n: number) => (n > 0 ? '+' : '') + formatMoney(n);
  return <>
    {activity && <section className="offer-movement" aria-label="Subscriber changes">
      <div><strong>Week {activity.week}</strong> <span>+{count(activity.gained)} new</span>{chat && <><span>{count(activity.upgraded)} upgraded</span>
        <span>{count(activity.downgraded)} downgraded</span></>}<span>{count(activity.lost)} left</span><span>{count(activity.expired)} trials expired</span></div>
      {!!(activity.priceExits || activity.priceDowngrades) && <p className="small-note">{chat
        ? <>Before the new price took effect, {count(activity.priceExits)} left and {count(activity.priceDowngrades)} moved to Starter. Both are counted above.</>
        : <>{count(activity.priceExits)} declined the rate before billing. These exits are counted above.</>}</p>}
      {activity.reasons && <details className="offer-more">
        <summary>Why customers left · {count(activity.lost - activity.priceExits)} after service</summary>
        <p className="small-note">Estimated from this week’s cancellation rates. Excludes customers who declined a price before service.</p>
        <dl className="offer-bridge">
          {([
            ['Price', activity.reasons.price], ['Service shortfall', activity.reasons.service], ['Request limits', activity.reasons.limits],
            ['Answer quality', activity.reasons.quality], ['Low trust', activity.reasons.trust], ['Ordinary turnover and competition', activity.reasons.turnover],
          ] as const).filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{count(value)}</dd></div>)}
        </dl>
      </details>}
      {priorBill !== undefined && <details className="offer-more">
        <summary>Why revenue changed · {signed(activity.net - priorBill)}</summary>
        <dl className="offer-bridge">
          <div><dt>Previous bill</dt><dd>{formatMoney(priorBill)}</dd></div>
          {bridge && ([
            ['New subscribers', bridge.newAccounts], ['Cancellations', bridge.cancellations], ['Plan changes', bridge.switches],
            ['Price changes', bridge.price], ['Change in extras', bridge.extras], ['Change in credits', bridge.credits],
          ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{signed(value)}</dd></div>)}
          {previous && <>
            <div><dt>Change before credits</dt><dd>{signed(activity.net + activity.credits - previous.grossCents)}</dd></div>
            <div><dt>Change in credits</dt><dd>{signed(previous.creditsCents - activity.credits)}</dd></div>
          </>}
          <div><dt>This bill</dt><dd>{formatMoney(activity.net)}</dd></div>
        </dl>
        <p className="small-note">{bridge ? 'Conversions and invitations after service affect the next bill. Price reviews happen before service.'
          : 'The previous invoice has no subscriber movement history. The full breakdown starts next week.'}</p>
      </details>}
    </section>}
    {review && <p className="small-note">{review.through === review.start + review.weeks
      ? 'Week ' + review.through + ' forecast review · Lab profit ' + formatMoney(review.projected.profit) + ' forecast, ' + formatMoney(review.actual.profit) + ' actual. See Results for the breakdown.'
      : 'Tracking through Week ' + (review.start + review.weeks) + ' · ' + (review.through - review.start) + ' of ' + review.weeks + ' weeks complete.'}</p>}
  </>;
}

function ProductPromise({game,offer,canAct,onQueue}:{offer:ProductOffer}&Pick<OfferPartProps,'game'|'canAct'|'onQueue'>){
 const policy=game.slices.products.strategy,base=policy?.position??'general';
 const [directive,manage]=useState<Directive>(offer.directive??'manual');
 const objectives:Record<Directive,[string,Position,string]>={
   manual:['Manual',base,'Use the normal acquisition forecast and lab service floor.'],
   leader:['Market leader','affordability','Favor affordable pricing. Capacity automation accepts a 50% longer acquisition payback.'],
   margin:['Profit maximizer','efficiency','Reward efficient serving. Require acquisition to pay back in half the usual time.'],
   premium:['Premium service','capability','Reward model quality and hold trials below 99% paid fulfillment.'],
   access:['Mass adoption','affordability','Favor affordability and allow 25% longer payback on new trials.'],
   enterprise:['Enterprise standard','reliability','Reward reliability and hold trials after any missed paid service.']
 };
 const [value,change]=useState<Position|'inherit'>(offer.position??'inherit');
 const choice=value==='inherit'?base:value;
 const factors=getOfferDemandBreakdown(game,offer.id)?.segments.filter(q=>q.eligible).map(q=>q.factors.find(f=>f.id==='position'))??[];
 const met=factors.filter(f=>f&&f.bps>10000).length;
 return <details className="offer-more"><summary>{objectives[offer.directive??'manual'][0]} · Product identity · {positionLabels[offer.position??base]}{!offer.position?' · company default':''}
 {factors.some(Boolean)&&' · '+met+'/'+factors.length+' eligible segments match'}</summary>
 <div className="global-inline"><label>Product objective <select value={directive} onChange={e=>{
   const next=e.target.value as Directive;manage(next);change(next==='manual'?'inherit':objectives[next][1]);
 }}>{DIRECTIVES.map(k=><option value={k} key={k}>{objectives[k][0]}</option>)}</select></label><label>Promise <select value={value} onChange={e=>change(e.target.value as typeof value)}>
 <option value="inherit">Follow company · {positionLabels[base]}</option>
 {POSITIONS.map(k=><option value={k} key={k}>{positionLabels[k]}</option>)}</select></label>
 <ActionControl compact game={game} canAct={canAct} onQueue={onQueue} label="Set product identity" extraDisabled={value===(offer.position??'inherit')&&directive===(offer.directive??'manual')}
 payload={{kind:'set_market_strategy',productId:offer.id,directive,inherit:value==='inherit',goal:policy?.goal??'growth',position:choice}}/></div>
 <p>{objectives[directive][2]} Prices and models stay under your control.</p><p>{promises[choice]} {choice!=='general'&&'Conversion rises 8% for segments where you deliver the promise and falls 12% where you miss it.'}</p>
 </details>
}
function OverviewPart({ game, row, onTab, onOpenPanel, canAct, onQueue }: OfferPartProps) {
  const { offer, details, growth } = row;
  const insights = getProductGrowthInsights(game, details);
  const demand = useMemo(() => getOfferDemandBreakdown(game, offer.id, CONTENT), [game, offer.id]);
  const limit = bindingLimit(growth);
  const usage = details.usage;
  const plans = usage?.plans;
  const spare = growth?.limits.find(item => item.id === 'capacity')?.trialsPerWeek;
  const wanted = demand?.segments.reduce((sum, segment) => sum + (segment.eligible ? segment.shoppers : 0), 0);
  const isApi = offer.kind === 'developer-api';
  return <div className="offer-part" data-offer-part="overview">
    {insights.constraint&&<p className="bottleneck" role="status" data-product-growth="constraint">{insights.constraint}</p>}
    {offer.status==='active'&&offer.kind!=='business-docs'&&<ProductPromise key={offer.id+offer.position+offer.directive} {...{game,offer,canAct,onQueue}}/>}
    <Metrics>
      <Metric label={isApi ? 'Developer accounts next week' : 'Subscribed accounts next week'}>{count(details.accounts)}</Metric>
      <Metric label={'Expected trials · W'+(game.week+1)}>{row.admissions ? count(row.admissions.total) : row.admissions===null?'Unavailable':'Calculating…'}</Metric>
      <Metric label={'Billed revenue' + (usage ? ' · week ' + usage.week : '')}>{usage ? formatMoney(usage.billedCents) : 'None yet'}</Metric>
      <Metric label={plans ? "Lowest plan fulfillment" : "Requests completed"}>{usage ? percent(weakestServiceBps(usage)) : 'None yet'}</Metric>
    </Metrics>
    <details className="offer-more"><summary>Demand and trial capacity</summary>
      <Metrics>
        <Metric label="Trials already queued">{count(details.trialAccounts)}</Metric>
        <Metric label="Potential shoppers">{wanted === undefined ? '—' : count(wanted)}</Metric>
        <Metric label="Spare trial slots">{spare == null ? '—' : count(spare) + (spare >= 5000 ? '+' : '')}</Metric>
      </Metrics>
      <p className="small-note">The next week includes queued changes, competing offers, returning customers and overflow. Spare slots assume the most likely customer mix.</p>
    </details>
    <OfferActivity game={game} offer={offer} />
    {offer.proInviteStart !== undefined && <p className="small-note">Automatic Pro invitations · Next check in Week {nextProInvite(offer.proInviteStart, game.week + 1)}</p>}
    {plans && <section className="tier-results">
      <table className="compact-table"><caption>Paid service by plan · Week {usage!.week}</caption>
        <thead><tr><th scope="col">Plan</th><th scope="col">Model</th><th scope="col">Accounts</th><th scope="col">{plans.service ? "Served / allowed" : "Served / requested"}</th><th scope="col">{plans.service ? "Included filled" : "Fulfilled"}</th><th scope="col">Credits</th><th scope="col">Revenue</th></tr></thead>
        <tbody>{(['starter', 'pro'] as const).map(id => {
          const tier = plans[id];
          return <tr key={id}><th scope="row">{id === 'starter' ? 'Starter' : 'Pro'}</th>
            <td>{tier.accounts ? game.slices.models.versions[tier.modelId]?.name ?? tier.modelId : '—'}</td><td>{count(tier.accounts)}</td>
            <td>{count(tier.served)} / {count(tier.requests)}</td><td>{tier.requests ? percent(tier.fulfillmentBps) : '—'}</td>
            <td>{formatMoney(tier.creditsCents)}</td><td>{formatMoney(tier.billedCents)}</td></tr>;
        })}</tbody>
      </table>
      {plans.service && plans.starter.accounts > 0 && <p className="small-note"><strong>Starter</strong> · {count(plans.service.wanted)} wanted · {count(plans.service.included)} included · {count(plans.service.optional)} optional · {count(plans.starter.requests)} allowed · {count(plans.starter.served)} delivered</p>}
      {plans.service && (plans.fallback || plans.service.workSaved > 0) && <p className="small-note">
        Compact routing saved {formatUnits(plans.service.workSaved)} CUw of requested work.
        {plans.fallback && <> Estimated regular-answer accuracy · {percent(plans.service.primaryQualityBps)} on the primary, {percent(plans.service.qualityBps)} on fallback.</>}
      </p>}
      <p className="small-note">{plans.fallback && 'Automatic fallback used. '}{plans.starter.accounts > 0 &&
        <>Starter satisfaction {percent(plans.satisfactionBps)} · {count(usage?.starterBill?.rateLimitedRequests ?? 0)} requests limited ({count(plans.throttled)} from throttling) · {count(plans.overageRequests)} extras billed for {formatMoney(plans.overageCents)}</>}</p>
    </section>}
    {!plans && usage?.starterBill && <p className="small-note">Starter · {count(usage.starterBill.accounts)} paying · {count(usage.starterBill.rateLimitedRequests)} requests above plan limit · {formatMoney(usage.starterBill.grossCents)} before credits.</p>}
    {offer.trialLimit !== undefined && <p className="small-note">{offer.trialLimit === 0 ? 'New signups closed. Current customers continue receiving service.' : 'Up to ' + count(offer.trialLimit) + ' new trials each week.'}</p>}
    {offer.status === 'active' && <OfferComparison key={offer.id} game={game} offer={offer} canAct={canAct} onQueue={onQueue} />}
    <div className="offer-overview-columns"><div className="offer-overview-limits">
    {growth && limit && <section className="offer-growth" aria-label="Growth limited by" data-growth-limit={limit.id}>
      <h4>Growth factors</h4>
      <p className="offer-growth-sentence"><strong>{growthLimitSentence(growth, limit)}</strong>{limit.id !== 'signup-limit' && <>. {limit.detail}</>}</p>
      <GrowthFix limit={limit} onTab={onTab} onOpenPanel={onOpenPanel} />
      <details className="offer-growth-all"><summary>All limits</summary>
        <ul>{growth.limits.map(item => <li key={item.id} data-binding={item.id === limit.id || undefined}><strong>{item.label}</strong>{item.id==='price-value' ? ' · '+count(item.trialsPerWeek??0)+' initial choices before overflow' : item.trialsPerWeek !== null ? ` · ${count(item.trialsPerWeek)} trials a week` : ''}. {item.detail}</li>)}</ul>
      </details>
    </section>}
    <div className="hq-links"><a href="#opportunity/margin">Design a cheaper model <ArrowUpRight size={13} aria-hidden="true"/></a><a href="#opportunity/leader">Beat a rival <ArrowUpRight size={13} aria-hidden="true"/></a></div>
    {insights.priceNotice && <p className="small-note" data-product-growth="price">{insights.priceNotice}</p>}
    <p className="small-note">Serving next week: {formatUnits(details.forecastWork)} CUw requested, {formatUnits(details.memory)} MU memory; largest compatible pool {formatUnits(insights.largestPoolMemoryMU)} MU.</p>
    </div>
    {demand && <section className="offer-demand" aria-label="Demand by customer segment">
      <h4>Demand by customer segment</h4>
      {demand.segments.some(segment => segment.segmentId === 'professional' && segment.eligible) &&
        <p className="small-note">Professional customers can join. Trial places follow each group’s demand. At 98% fulfillment or better, error rates below 10% reduce ordinary cancellations by up to 30%.</p>}
      <div className="table-scroll"><table className="compact-table offer-demand-table">
        <caption className="visually-hidden">Shoppers, share and conversion for each segment</caption>
        <thead><tr><th scope="col">Segment</th><th scope="col">Shoppers</th><th scope="col">Your share</th><th scope="col">Expected trials</th><th scope="col">Trial to paid</th><th scope="col">Last week</th></tr></thead>
        <tbody>{demand.segments.map(segment => <tr key={segment.segmentId} data-eligible={segment.eligible}>
          <th scope="row">{segment.name}</th>
          {segment.eligible ? <><td data-label="Shoppers">{count(segment.shoppers)}</td><td data-label="Your share">{percent(segment.shareBps)}</td>
            <td data-label="Expected trials">{row.admissions ? count(row.admissions.segments[segment.segmentId]??0) : '—'}</td><td data-label="Trial to paid">{percent(segment.conversionBps)}</td>
            <td data-label="Last week">{count(segment.lastWeek.trials)} trials · {count(segment.lastWeek.converted)} paid</td></>
            : <td colSpan={5} className="small-note">{segment.ineligibleReason}</td>}
        </tr>)}</tbody>
      </table></div>
      {demand.segments.filter(segment => segment.eligible).map(segment => <details key={segment.segmentId} className="offer-factors">
        <summary>Why {percent(segment.conversionBps)} of {segment.name} trials pay</summary>
        <p className="small-note">{segment.competitor ? segment.competitor.name+' has a preference score of '+count(segment.competitor.score)+' against your '+count(segment.competitor.yours)+'. '+segment.competitor.advantage+'.' : 'No other eligible lab is accepting trials.'} Initial interest · {segment.expectedTrials} trials before unused places are redistributed.</p>
        <ul>{segment.factors.map(factor => <li key={factor.id} data-weak={factor.bps < 10000 || undefined}><span>{factor.label}</span><strong>{factor.id === 'base' ? percent(factor.bps) : '×' + (factor.bps / 10000).toFixed(2)}</strong></li>)}</ul>
        <p className="small-note">Rivals hold {percent(segment.rivalPressureBps)} of this segment’s shopper weight. Your offers here split one share; this offer keeps {percent(segment.ownSplitBps)} of it.</p>
      </details>)}
    </section>}
    </div>
  </div>;
}

function PlansPart(props: OfferPartProps) {
  const { game, row: { offer, details }, canAct, onQueue } = props;
  return <div className="offer-part offer-plans" data-offer-part="plans">
    <section className="plan-block" aria-labelledby={offer.id + '-terms'}>
      <h4 id={offer.id + '-terms'}>{offer.kind === 'basic-chat' ? 'Pro price and terms' : 'Price and terms'}</h4>
      <TermsForm key={[offer.id, details.contract.weeklyPriceCents, details.contract.allowance].join(':')} {...props} kind={offer.kind as PlayerProductKind} current={details} />
    </section>
    {offer.status === 'deploying' ? <p className="small-note">Signup controls open after deployment.</p>
      : <OfferAccessControls key={JSON.stringify([offer.id, offer.trialLimit, offer.starter, offer.tierPolicy, offer.proInviteStart, offer.planInvitation])} game={game} offer={offer} canAct={canAct} onQueue={onQueue} />}
  </div>;
}

function SettingsPart(props: OfferPartProps) {
  const { game, canAct, onQueue, row, onTab } = props;
  const { offer, details } = row;
  const isApi = offer.kind === 'developer-api';
  const researched = game.slices.research.completedByCompany[game.playerCompanyId] ?? [];
  const guardrails = researched.includes('R1A') && researched.includes('R5') || Object.values(game.slices.products.runtimeGuardrails ?? {}).some(item => item.productId === offer.id);
  const deploying = offer.status === 'deploying';
  return <div className="offer-part offer-settings" data-offer-part="settings">
    <div className="offer-settings-column">
      <button type="button" className="offer-link-button" onClick={() => onTab('plans')}>Manage prices and signups in Plans</button>
      <section aria-labelledby={offer.id + '-status'} className="offer-status-actions" data-interrupt={offer.status === 'active' || undefined}><h4 id={offer.id + '-status'}>Pause or retire</h4><ServiceExposure game={game} offer={offer.id} links />
        {deploying ? <p className="small-note">Pausing opens when deployment finishes.</p>
          : <ActionControl game={game} payload={{ kind: 'set_product_paused', productId: offer.id, paused: offer.status !== 'paused' }} label={offer.status === 'paused' ? 'Resume ' + offer.name : 'Pause ' + offer.name} canAct={canAct} onQueue={onQueue} compact />}
        {offer.status === 'paused' ? <><p className="small-note">Service and new trials are paused. Cloud, payroll and installed hardware bills continue.</p><RetireProductControl {...props} product={offer} /></>
          : !deploying && <p className="small-note">Pausing interrupts paid service and current trials. Close signups in Plans to keep serving existing customers.</p>}
      </section>
    </div>
    <div className="offer-settings-column">
      <ProductWorkloadControls key={offer.id + '-workload'} {...props} product={offer} />
      <details className="offer-more"><summary>Responses{isApi ? '' : ' and conversation history'}</summary>
        <FeatureForm key={offer.id + '-features'} {...props} current={details} />
        {!isApi && (deploying ? <p className="small-note">History choices open when deployment finishes.</p> : <ConsumerSessions key={offer.id + ':' + (offer.sessionProfile ?? 'off')} {...props} current={details} />)}
      </details>
      <details className="offer-more"><summary>Runtime guardrails</summary>
        {guardrails ? <RuntimeGuardrailsPanel {...props} productId={offer.id} /> : <p className="small-note">Research Behavior cases (R1A) and Preference tuning (R5) to add runtime guardrails. <a href="#research">Review research</a>.</p>}</details>
      {isApi && <details className="offer-more"><summary>Assured contracts</summary><AssuredApiPanel {...props} productId={offer.id} /></details>}
      {isApi && <details className="offer-more"><summary>Batch inference</summary><BatchInferencePanel {...props} productId={offer.id} /></details>}
    </div>
    <section className="offer-settings-audience" aria-labelledby={offer.id + '-audience-heading'}><h4 id={offer.id + '-audience-heading'}>Audience</h4>
      {deploying ? <p className="small-note">Audience choices open when deployment finishes.</p>
        : <ProductStrategyControls {...props} key={offer.id + '-strategy'} productId={offer.id} onOpenServingEfficiency={() => onTab('efficiency')} />}</section>
  </div>;
}

/** Usage, billing rules and every saved invoice of one offer. */
function BillingPart({ game, row, belowPx = 0 }: OfferPartProps) {
  const { offer, details } = row;
  // A desktop window shows as many invoices as fit under the usage meter; elsewhere a page is four.
  const [historyRef, pageSize] = useFitRows<HTMLDivElement>({ rowPx: 29, reservePx: 130 + belowPx, fallback: 4, min: 4, max: 24 });
  const isApi = offer.kind === 'developer-api';
  const invoices = game.slices.products.invoices.filter(invoice => invoice.productId === offer.id && invoice.companyId === game.playerCompanyId);
  return <div className="offer-part offer-billing" data-offer-part="billing">
    <section aria-labelledby={offer.id + '-billing'}><h4 id={offer.id + '-billing'} className="visually-hidden">Billing</h4>
      <ProductUsageMeter current={details} isApi={isApi} /><ProductBillingRules isApi={isApi} />
    </section>
    <div ref={historyRef}><ProductInvoiceHistory key={offer.id + '-invoices'} invoices={invoices} size={pageSize} /></div>
  </div>;
}

/** One offer's Billing page on its own, for checks that need only Billing. */
export function OfferBillingPart(props: PanelProps & { offerId: string; onOpenPanel: (panel: StudioPanelId) => void }) {
  const row = offerRows(props.game, props.offerId)[0];
  return row ? <BillingPart {...props} row={row} onTab={() => undefined} /> : null;
}

/** One offer's Settings page on its own, for links and checks that need only Settings. */
export function OfferSettingsPart(props: PanelProps & { offerId: string; tab?: 'plans' | 'settings'; onOpenPanel: (panel: StudioPanelId) => void }) {
  const row = offerRows(props.game, props.offerId)[0];
  const Part = props.tab === 'plans' ? PlansPart : SettingsPart;
  return row ? <Part {...props} row={row} onTab={() => undefined} /> : null;
}

function ModelPart(props: OfferPartProps & { candidateId: string | null; onCandidate: (id: string | null) => void }) {
  const { game, canAct, onQueue, row, candidateId, onCandidate } = props;
  const { offer, details } = row;
  const rollout = latestSafeRollout(game, offer.id);
  const recent = rollout && (rollout.stage !== 'switched' && rollout.stage !== 'stopped' || (game.slices.products.releaseRehearsals?.[rollout.rehearsalId]?.availableWeek ?? 0) >= game.week - 4);
  const deployment = game.slices.products.deployments[offer.deploymentId];
  return <div className="offer-part" data-offer-part="model">
    {offer.status === 'deploying' && deployment && <p className="small-note" role="status">Deploying: {formatWorkPoints(deployment.completedStaff)} of {formatWorkPoints(deployment.requiredStaff)} Design points{deployment.readyWeek !== null ? ', live in week ' + deployment.readyWeek : ''}. {deployment.lastBottleneck}</p>}
    {rollout && recent && <SafeRolloutProgress game={game} canAct={canAct} onQueue={onQueue} status={rollout} />}
    <ReleaseWork game={game} canAct={canAct} onQueue={onQueue} offer={offer} />
    <div className="offer-model-columns">
      <p className="offer-current-model">Serving now: <strong>{details.model.name}</strong> · conversation {details.model.capabilityBps.conversation / 100} · coding {details.model.capabilityBps.coding / 100} · reliability {details.model.reliabilityBps / 100} · {formatUnits(details.model.residentMU)} MU</p>
      {offer.status !== 'deploying' && <ChangeModel game={game} canAct={canAct} onQueue={onQueue} offer={offer} candidateId={candidateId} onCandidate={onCandidate} belowPx={(props.belowPx ?? 0) + 58} />}
      <p className="small-note offer-model-side">Serving cost is tuned in this offer’s <button type="button" className="offer-link-button" onClick={() => props.onTab('efficiency')}>Efficiency</button> tab. Support and monitoring model slots are set in <a href="#fleet">Projects → Models</a>.</p>
    </div>
  </div>;
}

/** Request routing and the prefix cache for one offer. */
function EfficiencyPart(props: OfferPartProps) {
  const { game, row: { offer } } = props;
  const researched = game.slices.research.completedByCompany[game.playerCompanyId] ?? [];
  const efficiency = researched.includes('R8') || researched.includes('R8A') || Object.values(game.slices.products.efficiencyInstalls ?? {}).some(item => item.productId === offer.id);
  return <div className="offer-part offer-efficiency" data-offer-part="efficiency">
    <section id={offer.id + '-efficiency'} aria-labelledby={offer.id + '-efficiency-heading'}><h4 id={offer.id + '-efficiency-heading'} className="visually-hidden">Serving efficiency</h4>
      {efficiency ? <ProductEfficiencyControls {...props} productId={offer.id} /> : <p className="small-note">Research Request routing (R8) or Prefix cache (R8A) to serve this offer more cheaply. <a href="#research">Review research</a>.</p>}
    </section>
  </div>;
}

function FeedbackPart(props: OfferPartProps) {
  const { game, row } = props;
  const available = feedbackResearchReady(game, game.playerCompanyId) || Object.values(game.slices.data.feedbackStudies ?? {}).some(study => study.productId === row.offer.id);
  return <div className="offer-part offer-feedback" data-offer-part="feedback">
    {available ? <><FeedbackPanel {...props} productId={row.offer.id} /><FeedbackReviewPanel {...props} productId={row.offer.id} /></>
      : <p className="small-note">Research Preference tuning (R5) to run paid feedback studies with this offer’s customers. <a href="#research">Review research</a>.</p>}
  </div>;
}

function SelectedOffer(props: PanelProps & { onOpenAutomation?:()=>void; row: OfferRow; tab: OfferTab; onTab: (tab: OfferTab) => void; candidateId: string | null; onCandidate: (id: string | null) => void; onOpenPanel: (panel: StudioPanelId) => void; belowPx?: number }) {
  const { row, tab, onTab } = props;
  const { offer, details } = row;
  const [visited,remember]=useState<OfferTab[]>([]);
  if((tab==='plans'||tab==='settings')&&!visited.includes(tab))remember([...visited,tab]);
  const primary=primaryFor(tab);
  const tabId = (id: OfferTab) => offer.id + '-tab-' + id;
  if (offer.retiredWeek !== undefined) return <div className="offer-selected" id={OFFERS_PART_ANCHOR.selected} data-selected-offer={offer.id}>
    <p className="small-note">{details.model.name}. This retired offer has no customers. Its terms and {props.game.slices.products.invoices.filter(invoice => invoice.productId === offer.id).length} invoices stay for review.</p>
    <ProductInvoiceHistory invoices={props.game.slices.products.invoices.filter(invoice => invoice.productId === offer.id && invoice.companyId === props.game.playerCompanyId)} />
  </div>;
  return <ProductControlSectionsProvider value={true}><div className="offer-selected" id={OFFERS_PART_ANCHOR.selected} data-selected-offer={offer.id}>
    <div className="offer-nav"><div className="offer-tabs" role="tablist" aria-label={offer.name}>{OFFER_TABS.map(item => <button key={item.id} type="button" role="tab" id={tabId(item.id)} aria-selected={primary === item.id} aria-controls={offer.id + '-panel'} tabIndex={primary === item.id ? 0 : -1}
      onClick={() => onTab(item.id)} onKeyDown={event => {
        const index = OFFER_TABS.findIndex(entry => entry.id === primary), step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        event.preventDefault(); const next = OFFER_TABS[(index + step + OFFER_TABS.length) % OFFER_TABS.length]; onTab(next.id);
        if (typeof document !== 'undefined') document.getElementById(tabId(next.id))?.focus();
      }}>{item.label}</button>)}
      </div><button className="ops-shortcut" type="button" onClick={props.onOpenAutomation??(()=>props.onOpenPanel('compute'))}>Automation <ArrowUpRight size={14} aria-hidden="true"/></button></div>
    <div role="tabpanel" id={offer.id + '-panel'} aria-labelledby={tabId(primary)} tabIndex={0} className="offer-tabpanel">
      {sections[primary] && <div className="offer-choices" role="group" aria-label="Choose details">{sections[primary]!.map(([id,label])=>
        <button type="button" key={id} aria-pressed={tab===id} onClick={()=>onTab(id)}>{label}</button>)}</div>}
      {tab==='forecasts' && <OfferComparison game={props.game} offer={offer} canAct={props.canAct} onQueue={props.onQueue} expanded />}
      {tab==='cohorts' && <Cohorts game={props.game} offer={offer} />}
      {tab==='lifecycle' && <Lifecycle {...props} offer={offer}/>}
      {offer.transition && tab!=='lifecycle' && <p className="bottleneck">Notice through Week {offer.transition.due}. {offer.transition.hold}<button type="button" className="offer-link-button" onClick={()=>onTab('lifecycle')}>Review notice</button></p>}
      {tab === 'profit' && <ProfitPart {...props} offer={offer} />}
      {tab === 'retention' && <RetentionPart {...props} offer={offer} />}
      {tab === 'overview' && <OverviewPart {...props} />}
      {visited.includes('plans')&&<div hidden={tab!=='plans'}><PlansPart {...props}/></div>}
      {visited.includes('settings')&&<div hidden={tab!=='settings'}><SettingsPart {...props}/></div>}
      {tab === 'billing' && <BillingPart {...props} />}
      {tab === 'model' && <ModelPart {...props} />}
      {tab === 'efficiency' && <EfficiencyPart {...props} />}
      {tab === 'feedback' && <FeedbackPart {...props} />}
    </div>
  </div></ProductControlSectionsProvider>;
}

// ---------------------------------------------------------------------------------------------
// Screen

function OffersTable({ rows, selectedId, onSelect, renderDetail }: { rows: OfferRow[]; selectedId: string | null; onSelect: (id: string) => void; renderDetail: (row: OfferRow) => ReactNode }) {
  return <div className="table-scroll offers-table-wrap"><table className="compact-table offers-table">
    <caption className="visually-hidden">All offers</caption>
    <thead><tr><th scope="col">Offer</th><th scope="col">Model</th><th scope="col">Price</th><th scope="col">Accounts</th><th scope="col">Revenue</th><th scope="col" title="Estimated contribution after service, staffing and campaigns">Est. margin</th><th scope="col">Trials · last / next</th><th scope="col">Growth factors</th></tr></thead>
    {rows.map(row => {
      const { offer, details, growth } = row, open = offer.id === selectedId, limit = bindingLimit(growth);
      const margin=row.margin??null;
      return <tbody key={offer.id} data-offer-row={offer.id} data-open={open || undefined}>
        <tr className="offers-row">
          <th scope="row"><button type="button" className="offer-row-button" aria-expanded={open} aria-controls={open ? OFFERS_PART_ANCHOR.selected : undefined} onClick={() => onSelect(offer.id)}>
            {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}<span>{offer.name}</span></button>
            <small className="offer-kind">{productName(offer.kind as PlayerProductKind)} · <span data-status={offer.retiredWeek !== undefined ? 'retired' : offer.status}>{statusLabel(offer)}</span></small></th>
          <td data-label="Model">{row.modelName}</td>
          <td data-label="Price">{formatMoney(details.contract.weeklyPriceCents)}{offer.kind === 'developer-api' ? ' / 600 requests' : ' / week'}</td>
          <td data-label="Accounts">{count(details.accounts)}{details.usage ? <small> · {count(details.usage.paidAccounts)} billed</small> : null}</td>
          <td data-label="Revenue">{row.revenueCents === null ? '—' : formatMoney(row.revenueCents)}</td>
          <td data-label="Margin">{margin === null ? '—' : formatMoney(margin)}</td>
          <td data-label="Trials this week">{growth ? count(growth.lastWeek.trials)+' / '+(row.admissions ? count(row.admissions.total) : '—') : '—'}</td>
          <td data-label="Growth limited by" data-growth-limit={limit?.id}>{growth && limit ? growthLimitSentence(growth, limit) : '—'}</td>
        </tr>
        {open && <tr className="offers-detail-row"><td colSpan={8}>{renderDetail(row)}</td></tr>}
      </tbody>;
    })}
  </table></div>;
}

function NewOffer(props: PanelProps & { kind: PlayerProductKind; onKind: (kind: PlayerProductKind) => void; firstOffer: boolean }) {
  const { game, view, kind, onKind, firstOffer } = props;
  const launch = useStudioLaunchSelection();
  const apiOpen = !!getGameSectionVisibility(game, view).developerApi || liveOfKind(game, 'developer-api').length > 0;
  const shown = kind === 'developer-api' && !apiOpen ? 'basic-chat' : kind;
  const ready = view.progress.trained || ownEvaluatedModels(game).length > 0 || (shown === 'basic-chat' && !!launch);
  return <div className="offer-new">
    <div className="offer-choice-row" role="group" aria-label="Kind of offer">{PLAYER_KINDS.map(item => <button key={item} type="button" aria-pressed={shown === item}
      disabled={item === 'developer-api' && !apiOpen} onClick={() => onKind(item)}>{productName(item)}</button>)}</div>
    {!apiOpen && <p className="small-note">Make your first sale to unlock the Developer API.</p>}
    <p className="small-note">{shown === 'developer-api' ? 'Serve developers through a metered API. The model needs a separate capability report, coding 50 and reliability 80.'
      : firstOffer ? 'Launch a tested conversation model, attract trial users and turn them into paying customers.' : 'Each offer keeps its own customers, price and model.'}</p>
    {firstOffer && shown === 'basic-chat' && <Metrics><Metric label="Waiting for first access">{count(game.slices.markets.waitlistRemaining)}</Metric></Metrics>}
    {ready ? <TermsForm key={shown} {...props} kind={shown} /> : <p className="planned-note">Test your first model, then launch it.</p>}
  </div>;
}

const FOLLOWED_HANDOFFS = new WeakSet<object>();

/** Products → Offers: one row of tabs. Every offer in one table with the chosen offer in place,
 * the new-offer form, and private appliances. Every part stays mounted. */
export function OffersScreen(props: StudioSectionScreenProps) {
  const { game, canAct, onQueue, requestedPanel, intent, requestId, onOpenPanel } = props;
  const launch = useStudioLaunchSelection();
  const application = useStudioResearchApplicationSelection();
  const request=useContext(CompanyRequest);
  const pricing=request?.key==='pricing/'+props.focusOffer && request?.week===game.week;
  const initial=props.focusOffer?{offerId:props.focusOffer,tab:pricing?'plans' as const:'overview' as const,part:'selected' as const,candidateId:null,newKind:'basic-chat' as const}:offersRequestFor(game,requestedPanel,intent);
  const [selectedId, setSelectedId] = useState<string | null>(() => initial?.offerId ?? liveOfKind(game)[0]?.id ?? null);
  const [tab, setTab] = useState<OfferTab>(initial?.tab ?? 'overview');
  const [newKind, setNewKind] = useState<PlayerProductKind>(initial?.newKind ?? 'basic-chat');
  const [candidates, setCandidates] = useState<Record<string, string | null>>(() => initial?.offerId && initial.candidateId ? { [initial.offerId]: initial.candidateId } : {});
  const [target, setTarget] = useState<{ part: OffersPart; anchor?: string } | null>(() => initial && initial.part !== 'offers' ? { part: initial.part } : null);
  const [jump, setJump] = useState(0);
  const [seenRequest, setSeenRequest] = useState(requestId);
  // The screen remounts on every visit; a handoff it has already followed is not followed again.
  const [seenLaunch, setSeenLaunch] = useState<number | null>(() => launch && FOLLOWED_HANDOFFS.has(launch) ? launch.intentId : null);
  const [seenApplication, setSeenApplication] = useState<number | null>(() => application && FOLLOWED_HANDOFFS.has(application) ? application.intentId : null);
  useEffect(() => {
    if (launch && seenLaunch === launch.intentId) FOLLOWED_HANDOFFS.add(launch);
    if (application && seenApplication === application.intentId) FOLLOWED_HANDOFFS.add(application);
  }, [launch, seenLaunch, application, seenApplication]);
  const [handoffProblem, setHandoffProblem] = useState<string | null>(null);
  // With nothing to list yet, a plain visit opens the new-offer form instead of an empty table.
  const home: OffersPart = playerOffers(game).length ? 'offers' : 'new';
  // A link, task or handoff opens the tab that holds its part; after that the tab is the player's to change.
  const [screenTab, setScreenTab] = useScreenTab<OffersTab>(offersTabFor(target?.part ?? home), jump);
  // The appliance desk is built the first time its tab opens, then stays mounted like the other parts.
  const [newOpened, setNewOpened] = useState(screenTab === 'new');
  if (screenTab === 'new' && !newOpened) setNewOpened(true);
  const [appliancesOpened, setAppliancesOpened] = useState(screenTab === 'appliances');
  if (screenTab === 'appliances' && !appliancesOpened) setAppliancesOpened(true);

  const apply = (request: OffersRequest) => {
    if (request.offerId) { setSelectedId(request.offerId); setTab(request.tab); }
    if (request.part === 'new') setNewKind(request.newKind);
    if (request.offerId && request.candidateId) setCandidates(current => ({ ...current, [request.offerId!]: request.candidateId }));
    setTarget({ part: request.part }); setJump(value => value + 1);
  };
  if (requestId !== seenRequest) {
    setSeenRequest(requestId);
    const request = initial;
    // A plain visit opens the first tab and leaves the page at the top.
    if (request) apply(request); else { setTarget(null); setJump(value => value + 1); }
  }
  // A launch or replacement handoff: open the named offer's Model tab with the model chosen,
  // or the new-offer form when no offer of that kind exists yet.
  if (launch && launch.intentId !== seenLaunch) {
    setSeenLaunch(launch.intentId);
    const kind = (launch.productKind === 'developer-api' ? 'developer-api' : 'basic-chat') as PlayerProductKind;
    // A Basic Chat handoff does not take over a request for the Developer API, or the reverse.
    const otherKind = requestedPanel === (kind === 'basic-chat' ? 'developer-api' : 'product') || (launch.productKind !== undefined && !(PLAYER_KINDS as string[]).includes(launch.productKind));
    const named = launch.productId ? game.slices.products.offers[launch.productId] : undefined;
    const offer = named?.companyId === game.playerCompanyId && named.retiredWeek === undefined ? named : launch.productId ? undefined : liveOfKind(game, kind)[0];
    if (otherKind) { /* followed by its own destination */ }
    else if (launch.offerDraft) apply({ part: 'new', offerId: null, tab: 'overview', newKind: 'basic-chat', candidateId: null });
    else if (offer) {
      const report = launch.reportId ? game.slices.models.reports[launch.reportId] : undefined;
      const mismatch = !!launch.reportId && (!report || report.modelId !== launch.modelId || report.companyId !== game.playerCompanyId || !isCapabilitySuite(report.suiteId));
      setHandoffProblem(launch.unavailableReason ?? (mismatch ? 'The chosen report does not belong to this tested model. Choose a replacement below.' : null));
      apply({ part: 'selected', offerId: offer.id, tab: 'model', newKind: kind, candidateId: mismatch ? null : launch.modelId });
    }
    else if (!launch.productId) apply({ part: 'new', offerId: null, tab: 'overview', newKind: kind, candidateId: null });
  }
  if (application?.researchId === 'R8B' && application.intentId !== seenApplication) {
    setSeenApplication(application.intentId);
    const named = application.productId ? game.slices.products.offers[application.productId] : undefined;
    const usable = named?.retiredWeek === undefined && named?.companyId === game.playerCompanyId;
    const offer = usable ? named : application.productId ? undefined : liveOfKind(game, application.productKind as PlayerProductKind)[0];
    if (application.productId && !usable) setHandoffProblem('The requested product is unavailable. Choose an available offer explicitly to continue.');
    if (offer) { setSelectedId(offer.id); setTab('efficiency'); setTarget({ part: 'selected', anchor: offer.id + '-efficiency' }); setJump(value => value + 1); }
  }
  useEffect(() => {
    if (!target || typeof document === 'undefined') return;
    (target.anchor && document.getElementById(target.anchor) || document.getElementById(OFFERS_PART_ANCHOR[target.part]))?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [target, jump]);

  const base=useMemo(()=>offerRows(game),[game]);
  const outlook=useAdmissions(game,screenTab==='offers' && base.some(r=>r.offer.status==='active'));
  const rows:OfferRow[] = base.map(r=>({...r, admissions:outlook===null?null:outlook?.[r.offer.id]}));
  const live = rows.filter(row => row.offer.retiredWeek === undefined), retired = rows.filter(row => row.offer.retiredWeek !== undefined);
  // A newly created offer opens in place, so a launch lands on the offer it made.
  const liveIds = live.map(row => row.offer.id).join(' ');
  const [knownIds, setKnownIds] = useState(liveIds);
  if (liveIds !== knownIds) {
    const known = new Set(knownIds.split(' ')), created = live.find(row => !known.has(row.offer.id));
    setKnownIds(liveIds);
    if (created) { setSelectedId(created.offer.id); setTab('overview'); setScreenTab('offers'); }
  }
  const unknownLaunchTarget = launch?.productId && launch.intentId === seenLaunch && !rows.some(row => row.offer.id === launch.productId && row.offer.retiredWeek === undefined)
    && (launch.productKind === 'basic-chat' || launch.productKind === 'developer-api');
  const select = (id: string) => { setSelectedId(current => current === id ? null : id); setTab('overview'); };
  // Under an open live offer the page still shows the offers listed after it and the retired-offers row.
  const belowPx = (row: OfferRow) => row.offer.retiredWeek !== undefined ? 0 : (live.length - 1 - live.indexOf(row)) * OFFER_ROW_PX + (retired.length ? 52 : 0);
  const detail = (row: OfferRow) => <SelectedOffer {...props} row={row} tab={tab} onTab={setTab} onOpenPanel={onOpenPanel} belowPx={belowPx(row)}
    candidateId={candidates[row.offer.id] ?? null} onCandidate={id => { setHandoffProblem(null); setCandidates(current => ({ ...current, [row.offer.id]: id })); }} />;
  return <section className="offers-screen" aria-labelledby="offers-title">
    <h2 id="offers-title" className="visually-hidden">Offers</h2>
    <ScreenTabs label="Offers" tabs={OFFERS_TABS} value={screenTab} onChange={setScreenTab} panelId={id => OFFERS_PART_ANCHOR[id]}>
      <p className="offers-tabs-note">Est. margin includes compute, staffing and outreach. Next week assumes no further changes. {props.onMarkets&&<button className="offer-link-button" type="button" onClick={()=>props.onMarkets?.()}>Global markets ↗</button>}</p>
    </ScreenTabs>
    {unknownLaunchTarget && <p className="workload-warning" role="status">The requested offer is no longer available. Choose an offer below.</p>}
    {handoffProblem && <p className="workload-warning" role="status">{handoffProblem}</p>}
    <section className="sites-section offers-part" {...screenPanel(OFFERS_PART_ANCHOR.offers, screenTab === 'offers')}>
      <h3 id="offers-all-heading" className="visually-hidden">All offers</h3>
      {live.length ? <OffersTable rows={live} selectedId={selectedId} onSelect={select} renderDetail={detail} />
        : <p className="small-note">No offers yet. <button type="button" className="offer-link-button" onClick={() => setScreenTab('new')}>Create your first offer</button></p>}
      {retired.length > 0 && <details className="offer-more offers-retired"><summary>Retired offers ({retired.length})</summary>
        <OffersTable rows={retired} selectedId={selectedId} onSelect={select} renderDetail={detail} /></details>}
    </section>
    <section className="sites-section offers-part" {...screenPanel(OFFERS_PART_ANCHOR.new, screenTab === 'new')}>
      <h3 id="offers-new-heading" className="visually-hidden">New offer</h3>
      {newOpened && <NewOffer {...props} kind={newKind} onKind={setNewKind} firstOffer={!rows.length} />}
    </section>
    <section className="sites-section offers-part offers-appliances" {...screenPanel(OFFERS_PART_ANCHOR.appliances, screenTab === 'appliances')}>
      <h3 id="offers-appliances-heading" className="visually-hidden">Private appliances</h3>
      <p className="small-note">Sell a model with its own hardware to one buyer.</p>
      {appliancesOpened && <StudioPrivateAppliance game={game} canAct={canAct} onQueue={onQueue} onOpenPanel={panel => onOpenPanel(panel as StudioPanelId)} />}
    </section>
  </section>;
}

export default OffersScreen;

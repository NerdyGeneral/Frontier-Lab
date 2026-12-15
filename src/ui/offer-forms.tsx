'use client';

import { useEffect, useState } from 'react';
import type { CommandPayload, GameState, ProductFeatures, ProductKind } from '../contracts/types';
import type { ConsumerSessionProfile } from '../contracts/wave18-sessions';
import type { ProductWorkloadId } from '../contracts/product-workloads';
import {OfferComparison} from './offer-comparison';
import { CommercialPricePreview } from './commercial-price-preview';
import { CONTENT } from '../content/catalog';
import { DEFAULT_FEATURES, SEGMENT_BY_ID } from '../content/wave2-market';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import { formatMoney, formatUnits } from '../core/index';
import { SESSION_PROFILES } from '../modules/consumer-sessions';
import { projectQueuedCompute } from '../modules/compute-allocation-fit';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { modelAvailableForNewWork } from '../modules/model-library';
import { getModelReleaseGates } from '../modules/model-scorecard';
import { previewOfferOverlap } from '../modules/offer-insights';
import { getProductView, productDemand, requestMeter } from '../modules/products';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, parseFixed, parseWhole } from './components';
import type { PanelProps } from './panels';
import { CONSUMER_PRICE_BENCHMARKS } from './product-growth-insights';
import { ProductWorkloadPicker } from './product-workload-controls';
import { StudioDecisionLayout } from './studio-decision-layout';
import { useStudioLaunchSelection, useStudioTaskActions } from './studio-interaction-context';

export type ProductDetails = ReturnType<typeof getProductView>;
export type PlayerProductKind = Extract<ProductKind, 'basic-chat' | 'developer-api'>;
export const productName = (kind: PlayerProductKind) => kind === 'developer-api' ? 'Developer API' : 'Basic Chat';
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const count = (amount: number) => amount.toLocaleString('en-US');
export const ownEvaluatedModels = (game: GameState) => Object.values(game.slices.models.versions).filter(model => modelAvailableForNewWork(game, game.playerCompanyId, model.id)
  && Object.values(game.slices.models.reports).some(report => report.companyId === game.playerCompanyId && report.modelId === model.id && isCapabilitySuite(report.suiteId)));

/** Before creating another offer: which customer segments it shares with the company's offers
 * and how many new trials a week it adds once reach and shoppers are split. */
export function OfferOverlapPreview({ game, kind, modelId, priceCents, allowance, workload }: {
  game: GameState; kind: PlayerProductKind; modelId: string; priceCents: number; allowance: number; workload: ProductWorkloadId;
}) {
  const overlap = previewOfferOverlap(game, game.playerCompanyId, { productKind: kind, modelId, priceCents, allowance, workload }, CONTENT);
  if (!overlap) return null;
  const shared = overlap.overlaps.filter(item => item.sharedSegments.length);
  const segmentName = (id: string) => SEGMENT_BY_ID[id as keyof typeof SEGMENT_BY_ID]?.name.replace(' consumers', '') ?? id;
  return <section className="offer-overlap" aria-label="Overlap with your offers" data-offer-overlap="">
    <h4>Overlap with your offers</h4>
    <p className="offer-overlap-headline"><strong>{overlap.trialsPerWeek.netNew >= 0 ? '+' : ''}{count(overlap.trialsPerWeek.netNew)} trials a week</strong> for the company: {count(overlap.trialsPerWeek.before)} now, {count(overlap.trialsPerWeek.after)} with this offer, before capacity limits.</p>
    <p className="small-note">This offer would reach {overlap.draftSegments.length ? overlap.draftSegments.map(segmentName).join(', ') : 'no customer segment with this model'}.</p>
    {shared.length ? <ul className="offer-overlap-list">{shared.map(item => <li key={item.offerId}><strong>{item.offerName}</strong> shares {item.sharedSegments.length} of {overlap.draftSegments.length} segments ({item.sharedSegments.map(segmentName).join(', ')}). Offers that share segments split your reach.</li>)}</ul>
      : <p className="small-note">It shares no customer segment with your existing offers.</p>}
  </section>;
}

/** Price, allowance and, for a new offer, its model, name and workload. */
export function TermsForm({ game, canAct, onQueue, kind, current }: PanelProps & { kind: PlayerProductKind; current?: ProductDetails }) {
  const isApi = kind === 'developer-api';
  const launchSelection = useStudioLaunchSelection();
  const taskActions = useStudioTaskActions();
  const firstOffer = !Object.values(game.slices.products.offers).some(item => item.companyId === game.playerCompanyId);
  const servingCU = !current && !isApi ? projectQueuedCompute(game, game.playerCompanyId).allocation.serving : null;
  const needsServing = servingCU === 0;
  const selection = !current && (launchSelection?.productKind ?? 'basic-chat') === kind && !launchSelection?.productId ? launchSelection : null;
  const draft = selection?.offerDraft;
  const candidates = ownEvaluatedModels(game);
  // The default is the newest tested model that can serve this kind of offer.
  const preferred = [...candidates].reverse().find(item => getModelReleaseGates(game, item.id, CONTENT).filter(gate => gate.productKind === kind).every(gate => gate.passed)) ?? candidates[candidates.length - 1];
  const [price, setPrice] = useState(draft?.price ?? String((current?.contract.weeklyPriceCents ?? (isApi ? SEGMENT_BY_ID.developers.referencePriceCents : CONTENT.firstSale.defaultPriceCents)) / 100));
  const [allowance, setAllowance] = useState(draft?.allowance ?? String(current?.contract.allowance ?? (isApi ? SEGMENT_BY_ID.developers.exchanges : CONTENT.firstSale.defaultAllowance)));
  const [modelId, setModelId] = useState(preferred?.id ?? '');
  const [offerName, setOfferName] = useState(draft?.offerName ?? '');
  const [workload, setWorkload] = useState<ProductWorkloadId>(draft?.workload ?? 'general');
  const [appliedIntent, setAppliedIntent] = useState<number | null>(null);
  const [explicitSelection, setExplicitSelection] = useState(false);
  const [reportId, setReportId] = useState<string | undefined>();
  const [selectionProblem, setSelectionProblem] = useState<string | undefined>();
  const incoming = selection !== null && selection.intentId !== appliedIntent;
  const requestedId = incoming ? selection.modelId : modelId;
  const requestedReportId = incoming ? selection.reportId : reportId;
  const model = candidates.find(item => item.id === requestedId)
    ?? (incoming || explicitSelection ? undefined : preferred);
  const reports = model ? Object.values(game.slices.models.reports).filter(report => report.companyId === game.playerCompanyId
    && report.modelId === model.id && isCapabilitySuite(report.suiteId)) : [];
  // An explicit report is evidence for this exact handoff. Missing, unrelated or
  // non-capability evidence cannot silently become a different report.
  const report = requestedReportId ? reports.find(item => item.id === requestedReportId)
    : reports.find(item => item.basicChatEligible) ?? reports[0];
  const problem = !current ? (incoming ? selection.unavailableReason : selectionProblem)
    ?? (!model && (incoming || explicitSelection) ? 'This model is unavailable or has not passed a separate capability test. Choose another model for launch.' : undefined)
    ?? (requestedReportId && !report ? 'This capability report is missing or belongs to another model. Choose a model to review its launch test results.' : undefined)
    ?? (!isApi && requestedReportId && report && !report.basicChatEligible ? 'This report does not meet the Basic Chat launch requirements. Choose a model and review its latest qualifying results.' : undefined)
    : undefined;
  useEffect(() => {
    if (!incoming) return;
    setModelId(selection.modelId ?? ''); setReportId(selection.reportId);
    setSelectionProblem(selection.unavailableReason); setExplicitSelection(!selection.offerDraft || !!selection.modelId);
    setAppliedIntent(selection.intentId);
  }, [incoming, selection]);
  const chooseModel = (id: string) => {
    setModelId(id); setReportId(undefined); setSelectionProblem(undefined); setExplicitSelection(true);
  };
  const cents = parseFixed(price, 2), limit = parseWhole(allowance);
  const payload: CommandPayload | null = cents === null || limit === null ? null : current
    ? { kind: 'set_product_terms', productId: current.product.id, priceCents: cents, allowance: limit }
    : model && !problem ? { kind: 'deploy_product', productKind: kind, modelId: model.id, priceCents: cents, allowance: limit, features: { ...DEFAULT_FEATURES },
      ...({ workload, ...(offerName.trim() ? { name: offerName.trim() } : {}) }) } : null;
  const changed = !current || cents !== current.contract.weeklyPriceCents || limit !== current.contract.allowance;
  const counter=current&&Object.values(game.slices.products.offers).filter(o=>o.companyId!==game.playerCompanyId&&o.kind===kind&&o.status==='active'&&(o.lastPriceCutWeek??-10)>game.week-4).sort((a,b)=>b.lastPriceCutWeek!-a.lastPriceCutWeek!)[0];
  const [dismissedCut,ignoreCut]=useState('');
  const competingPrice=counter&&game.slices.products.contracts[counter.contractId]?.weeklyPriceCents;
  const existingOffers = Object.values(game.slices.products.offers).some(item => item.companyId === game.playerCompanyId && item.retiredWeek === undefined);
  const reviewCapacity = () => {
    if (needsServing && taskActions?.openLaunchCapacity) {
      taskActions.openLaunchCapacity({ offerName, price, allowance, workload }, requestedId || model?.id || null, requestedReportId);
    } else taskActions?.reviewResources();
  };
  return <div className="product-terms">
    {counter&&competingPrice&&dismissedCut!==counter.id+counter.lastPriceCutWeek&&<div className="ceo-option">
      <strong>{counter.name} cut its price to {formatMoney(competingPrice)}</strong>
      <p>Compare the new price with your current plan before changing a bill.</p>
      <div className="global-inline"><button type="button" onClick={()=>setPrice(String(competingPrice/100))}>Match in draft</button>
        <button type="button" onClick={()=>taskActions?.reviewResources()}>Improve service</button>
        <button type="button" onClick={()=>ignoreCut(counter.id+counter.lastPriceCutWeek)}>Maintain strategy</button></div></div>}
    <StudioDecisionLayout className="studio-launch-task"  summaryLabel={current ? 'Price change' : 'Launch cost and requirements'} summary={<>
    {!current && !isApi && model && <div className="studio-journey-callout">
      <p className="small-heading">{model.name}</p>
      {report ? <p className="small-note">{EVALUATION_SUITES.find(suite => suite.id === (report.suiteId ?? 'basic-conversation-1'))?.name ?? 'Capability evaluation'} · Week {report.week} · {report.basicChatEligible ? 'Basic Chat capability requirements met' : 'Basic Chat capability requirements not met'}.</p>
        : <p className="small-note">Choose a capability report for this model.</p>}
      <Metrics><Metric label="Conversation / reliability">{model.capabilityBps.conversation / 100} / {model.reliabilityBps / 100}</Metric><Metric label="Deployment effort">{formatWorkPoints(CONTENT.firstSale.deploymentStaff)} Design points</Metric><Metric label="Model memory">{formatUnits(model.residentMU)} MU</Metric></Metrics>
      <p className="small-note">Launching needs Design points and a compatible GPU pool with enough memory. Once live, free trials and paying customers share serving compute and use extra memory.</p>
    </div>}
    {!current && model && !problem && existingOffers && cents !== null && limit !== null && <OfferOverlapPreview game={game} kind={kind} modelId={model.id} priceCents={cents} allowance={limit} workload={workload} />}
    {servingCU !== null && <p className={needsServing ? 'bottleneck' : 'small-note'}>
      <strong>Serving next week: {formatUnits(servingCU)} CU.</strong>{needsServing && ' Basic Chat needs serving compute before customers can try it.'}
    </p>}
    {current&&changed&&payload&&<OfferComparison game={game} offer={current.product} canAct={canAct} onQueue={onQueue} draft={payload} expanded title="Forecast this price and allowance"/>}
    {isApi && <CommercialPricePreview kind="developer-api" current={current} model={model} cents={cents} limit={limit} />}
    {current && !isApi && cents !== null && cents > current.contract.weeklyPriceCents && <p className="workload-warning">Subscribers review the increase before billing. Some may leave or choose an affordable Starter plan. Signed Starter prices stay fixed.</p>}
    <ActionControl game={game} payload={payload} label={current ? 'Update price and allowance' : 'Deploy ' + productName(kind)} taskAction={!current && !isApi ? 'launch-basic-chat' : undefined} canAct={canAct} onQueue={onQueue}
      extraDisabled={!changed || needsServing} emptyReason={problem ?? (!model && !current ? 'Complete a separate capability test before launching.' : undefined)} />
    {!current && !isApi && taskActions && <div className="studio-journey-actions"><button type="button" className="studio-surface-button" onClick={reviewCapacity}>{needsServing ? 'Set serving compute' : 'Review people and compute'}</button></div>}
    {needsServing && !taskActions && <a href="#capacity">Set serving compute</a>}
    {!current && <p className="small-note">This change starts in Week {game.week + 1}. {firstOffer ? 'Finish deployment to open ' + productName(kind) + '. You earn your first sale when a customer moves from a trial to paid service.' : 'Finish deployment to open this offer. New subscribers begin paying after their trial.'}</p>}
    </>}>
    {problem && <p className="bottleneck" role="status">{problem}</p>}
    {!current && candidates.length > 0 && candidates.length < 4 && <div className="offer-choice-field" role="group" aria-label={problem ? 'Choose a model to launch' : 'Launch model'}>
      <span className="offer-choice-label">{isApi ? 'Model' : problem ? 'Choose a model to launch' : 'Launch model'}</span>
      <div className="offer-choice-row">{candidates.map(item => <button key={item.id} type="button" aria-pressed={!problem && model?.id === item.id} disabled={!canAct} onClick={() => chooseModel(item.id)}>
        {item.name}<small>{isApi ? 'coding ' + item.capabilityBps.coding / 100 : 'conversation ' + item.capabilityBps.conversation / 100} · reliability {item.reliabilityBps / 100}</small></button>)}</div>
    </div>}
    {!current && (candidates.length === 0 || candidates.length >= 4) && <label className="line-control wide-select" htmlFor={kind + '-deploy-model'}>{isApi ? 'Model' : problem ? 'Choose a model to launch' : 'Launch model'}<select id={kind + '-deploy-model'} value={problem ? '' : model?.id ?? ''} onChange={event => chooseModel(event.target.value)} disabled={!canAct || !candidates.length}>{(!model || problem) && <option value="">{candidates.length ? 'Choose a tested model' : 'Evaluate a model first'}</option>}{candidates.map(item => <option key={item.id} value={item.id}>{item.name} · {isApi ? 'coding ' + item.capabilityBps.coding / 100 : 'conversation ' + item.capabilityBps.conversation / 100} · reliability {item.reliabilityBps / 100}</option>)}</select></label>}
    {!current && <><label className="line-control" htmlFor={kind + '-offer-name'}>Offer name<input id={kind + '-offer-name'} maxLength={48} value={offerName} placeholder={productName(kind)} onChange={event => setOfferName(event.target.value)} disabled={!canAct} /></label>
      <ProductWorkloadPicker game={game} value={workload} onChange={setWorkload} modelId={model?.id} id={kind + '-new-workload'} disabled={!canAct} /></>}
    <label className="line-control" htmlFor={(current?.product.id ?? kind) + '-price'}>{isApi ? 'Reference bill / 600 requests' : 'Price / account / week'}<span className="unit-input"><span>$</span><input id={(current?.product.id ?? kind) + '-price'} type="number" inputMode="decimal" min="1" max={isApi ? 1000 : 100} step="0.25" value={price} onChange={event => setPrice(event.target.value)} disabled={!canAct} /></span></label>
    <label className="line-control" htmlFor={(current?.product.id ?? kind) + '-allowance'}>{isApi ? 'Request limit / account / week' : 'Exchanges / account / week'}<input id={(current?.product.id ?? kind) + '-allowance'} type="number" inputMode="numeric" min="25" max={isApi ? 5000 : 500} step="25" value={allowance} onChange={event => setAllowance(event.target.value)} disabled={!canAct} /></label>
    <p className="small-note">{isApi ? 'Reference bill range: $1–$1,000; request limit: 25–5,000 per account per week. Bill only executed paid tokens; internal reasoning uses the output rate. Total revenue depends on usage.' : <>Basic Chat allows $1–$100 and 25–500 exchanges <strong>per account per week</strong>. Total revenue grows with paying accounts; unserved work receives credits. Consumer price benchmarks are {formatMoney(CONSUMER_PRICE_BENCHMARKS.minimumCents)}–{formatMoney(CONSUMER_PRICE_BENCHMARKS.maximumCents)} per week.</>}</p>
    </StudioDecisionLayout>
  </div>;
}

export function FeatureForm({ game, canAct, onQueue, current }: PanelProps & { current: ProductDetails }) {
  const [features, setFeatures] = useState<ProductFeatures>({ ...current.features });
  const meter = requestMeter(current.model, features);
  const changed = (Object.keys(features) as (keyof ProductFeatures)[]).some(key => features[key] !== current.features[key]);
  return <div className="feature-form"><div className="product-feature-options">
    <label className="checkbox-control"><input type="checkbox" checked={features.memory} disabled={!canAct} onChange={event => setFeatures(value => ({ ...value, memory: event.target.checked }))} /><span>Conversation memory</span></label>
    <p className="small-note">Adds 100 input tokens before context scaling. Regular, heavy and professional consumers gain 5% conversion and 25% lower baseline churn.</p>
    <label className="checkbox-control"><input type="checkbox" checked={features.extendedContext} disabled={!canAct} onChange={event => setFeatures(value => ({ ...value, extendedContext: event.target.checked }))} /><span>Extended context</span></label>
    <p className="small-note">2× input tokens and 4× session memory; professional and developer work gains 5 effective task-score points.</p>
    <label className="checkbox-control"><input type="checkbox" checked={features.deepReasoning} disabled={!canAct} onChange={event => setFeatures(value => ({ ...value, deepReasoning: event.target.checked }))} /><span>Deep reasoning</span></label>
    <p className="small-note">Adds 200 internal tokens and 10 effective task-score points. These product options do not retrain the model.</p>
    </div><div className="product-feature-decision"><div className="training-preview"><Metrics><Metric label="Input / output / internal tokens">{meter.inputTokens} / {meter.outputTokens} / {meter.internalTokens}</Metric><Metric label="Baseline work / request">{formatUnits(meter.work)} CUw</Metric><Metric label="Peak memory / active account">{formatUnits(meter.sessionMemory)} MU</Metric></Metrics></div>
    <ActionControl game={game} payload={{ kind: 'set_product_features', productId: current.product.id, features }} label="Apply product options" canAct={canAct} onQueue={onQueue} extraDisabled={!changed} />
  </div></div>;
}

const HISTORY_CHOICES: { id: ConsumerSessionProfile | 'off'; label: string }[] = [
  { id: 'off', label: 'Off' }, { id: 'brief', label: 'Brief · up to 400 tokens' }, { id: 'extended', label: 'Extended · up to 1,200 tokens' },
];

export function ConsumerSessions({ game, canAct, onQueue, current }: PanelProps & { current: ProductDetails }) {
  const [draft, setDraft] = useState<ConsumerSessionProfile | 'off' | null>(null);
  const active = current.product.sessionProfile ?? 'off', choice = draft ?? active;
  const offered = { ...current.product };
  if (choice === 'off') delete offered.sessionProfile;
  else offered.sessionProfile = choice;
  const nextWeek = game.week + 1;
  const planned = choice === active ? current : productDemand(game, offered, CONTENT, nextWeek);
  const returning = planned.segments.reduce((sum, row) => sum + (row.sessionHistory?.accounts ?? 0), 0);
  const exchanges = planned.segments.reduce((sum, row) => sum + row.requestedExchanges, 0);
  const stateless = { ...offered };
  delete stateless.sessionProfile;
  const baseline = choice === 'off' ? planned : productDemand(game, stateless, CONTENT, nextWeek);
  const baseExchanges = baseline.segments.reduce((sum, row) => sum + row.requestedExchanges, 0);
  const rules = choice === 'off' ? null : SESSION_PROFILES[choice];
  return <div className="product-history-card">
    <div className="offer-choice-row" role="group" aria-label="History length">{HISTORY_CHOICES.map(item => <button type="button" key={item.id} aria-pressed={choice === item.id} disabled={!canAct} onClick={() => setDraft(item.id)}>{item.label}</button>)}</div>
    <p className="small-note">{rules ? <>Returning paid accounts: up to {(rules.repeatBps - 10000) / 100}% more exchanges within their allowance and {rules.churnReliefBps / 100}% lower baseline churn with full service.</> : 'Keep past conversations for returning paid accounts. Saved history uses extra serving compute and memory.'}</p>
    <Metrics><Metric label="Returning paid accounts">{count(returning)}</Metric><Metric label="Paid exchanges / without history">{count(exchanges)} / {count(baseExchanges)}</Metric>
      <Metric label="History tokens / paid exchange">{count(planned.retainedInput)} tokens</Metric><Metric label="Extra work / connected memory">{formatUnits(planned.paidWork - baseline.paidWork)} CUw / {formatUnits(planned.historyMemory)} MU</Metric></Metrics>
    <p className="small-note">Week {nextWeek}: current-account estimate; new accounts start fresh. Turning history off clears it next week; no service can also erase it.</p>
    <ActionControl game={game} payload={{ kind: 'set_consumer_sessions', productId: current.product.id, profile: choice }} label="Set conversation history" canAct={canAct} onQueue={onQueue} extraDisabled={choice === active} />
  </div>;
}

export function ProductBillingRules({ isApi }: { isApi: boolean }) {
  return <p className="small-note product-billing-rules">{isApi ? 'The reference bill for 600 requests sets input and output token rates. Bill only executed paid tokens; reasoning uses the output rate. The allowance caps requests per account.' : 'Subscriptions bill per account per week. The allowance limits use; unserved work earns proportional service credits.'} New subscribers pay the following week; free trials use shared compute without paying.</p>;
}

/** Every retained invoice is reachable. New weekly invoices cannot replace an
 * older page while it is being inspected. This is presentation state only. */
export function ProductInvoiceHistory({ invoices, size = 4 }: { invoices: GameState['slices']['products']['invoices']; /** Invoices on one page. */ size?: number }) {
  const [anchor, setAnchor] = useState<string>();
  const rows = invoices.slice().reverse();
  const start = anchor === undefined ? 0 : rows.findIndex(invoice => invoice.id === anchor);
  return <div className="product-invoice-history"><h5>Invoice history <span className="product-management-caption">{invoices.length} saved records</span></h5>
    {start < 0 ? <p className="small-note" role="status">The exact invoice that anchored this page is no longer retained in the save. <button type="button" onClick={() => setAnchor(undefined)}>Show latest invoices</button></p>
      : rows.length ? <div className="table-scroll"><table className="compact-table"><thead><tr><th scope="col">Week</th><th scope="col">Accounts</th><th scope="col">Credits</th><th scope="col">Net bill</th></tr></thead><tbody>{rows.slice(start, start + size).map(invoice => <tr key={invoice.id} data-invoice-id={invoice.id}><th scope="row">{invoice.week}</th><td>{count(invoice.accounts)}</td><td>{formatMoney(invoice.creditsCents)}</td><td>{formatMoney(invoice.amountCents)}</td></tr>)}</tbody></table></div>
        : <p className="small-note">Invoices begin when converted accounts enter a paid week.</p>}
    {start >= 0 && rows.length > size && <nav className="focused-view-pager" aria-label="Product invoice pages"><button type="button" disabled={start === 0} onClick={() => setAnchor(rows[Math.max(0, start - size)]?.id)}>Newer</button><span aria-live="polite">{start + 1}–{Math.min(rows.length, start + size)} of {rows.length}</span><button type="button" disabled={start + size >= rows.length} onClick={() => setAnchor(rows[start + size]?.id)}>Older</button></nav>}
  </div>;
}

export function ProductUsageMeter({ current, isApi }: { current: ProductDetails; isApi: boolean }) {
  const usage = current.usage;
  return <div className="product-usage-view" aria-label="Product usage meter"><h5>{usage ? 'Usage · Week ' + usage.week : 'Usage'}</h5>
    {usage ? <Metrics>
        <Metric label="Work · requested / served">{formatUnits(usage.requestedWork)} / {formatUnits(usage.executedWork)} CUw</Metric><Metric label="Requests and exchanges served">{count(usage.exchanges)}</Metric>
        {usage.behavior && <><Metric label="Confident-error rate">{percent(usage.behavior.confidentErrorBps)}</Metric><Metric label="False-refusal rate">{percent(usage.behavior.falseRefusalBps)}</Metric></>}
        <Metric label={isApi ? 'Gross token bill' : 'Gross subscription bill'}>{formatMoney(usage.grossBillCents)}</Metric>{!isApi && <Metric label="Service credits">{formatMoney(usage.creditsCents)}</Metric>}
        {usage.tokens && <><Metric label="Paid tokens · input / output / internal">{count(usage.tokens.inputTokens)} / {count(usage.tokens.outputTokens)} / {count(usage.tokens.internalTokens)}</Metric><Metric label="Owned GPU running cost">{formatMoney(usage.tokens.ownedVariableCostCents)}</Metric></>}
        {isApi && <><Metric label="Input / million tokens">{formatMoney(current.inputPriceCentsPerMillion)}</Metric><Metric label="Output and internal / million">{formatMoney(current.outputPriceCentsPerMillion)}</Metric></>}
      </Metrics> : <p className="small-note">The first completed service week creates a usage record.</p>}
  </div>;
}

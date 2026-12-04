'use client';

import { modelAvailableForNewWork } from '../modules/model-library';
import { formatWorkPoints } from '../modules/workforce-points';
import { useEffect, useId, useRef, useState } from 'react';
import type { CommandPayload, GameState, ProductFeatures, ProductKind } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { DEFAULT_FEATURES, SEGMENT_BY_ID } from '../content/wave2-market';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import { BUSINESS_BY_ID } from '../content/wave3-commerce';
import { TRUST_PACING } from '../content/wave5-balance';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { EVIDENCE_LINKS } from '../content/wave6-evidence';
import { formatMoney, formatUnits } from '../core/index';
import { getMarketView } from '../modules/markets';
import type { ConsumerSessionProfile } from '../contracts/wave18-sessions';
import { SESSION_PROFILES } from '../modules/consumer-sessions';
import { getProductView, productDemand, requestMeter } from '../modules/products';
import { ActionControl, Metric, Metrics, parseFixed, parseWhole, Section } from './components';
import type { PanelProps } from './panels';
import { ProductEfficiencyControls } from './applied-research-panel';
import { MarketOpportunityPanel, RivalCampaignDetails } from './market-dynamics-panel';
import { RivalIntelligenceWorkspace } from './world-intelligence-panel';
import { useStudioWorldSelection } from './studio-interaction-context';
import { getMarketOpportunityView } from '../modules/market-opportunities';
import { CompanyWorldPanel } from './company-progression-panel';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';
import { ModelSlotCard } from './model-slot-card';
import { ProductStrategyControls } from './product-strategy-controls';
import { ReleaseOperationsControls } from './release-operations-controls';
import { FeedbackPanel } from './feedback-panel';
import { FeedbackReviewPanel } from './feedback-review-panel';
import { feedbackResearchReady } from '../modules/feedback';
import { RuntimeGuardrailsPanel } from './runtime-guardrails-panel';
import { AssuredApiPanel } from './assured-api-panel';
import { BatchInferencePanel } from './batch-inference-panel';
import { useStudioLaunchSelection, useStudioResearchApplicationSelection, useStudioTaskActions, useStudioTaskMode } from './studio-interaction-context';
import { StudioDecisionLayout } from './studio-decision-layout';
import type { ProductWorkloadId } from '../contracts/product-workloads';
import { ProductPortfolioPicker, ProductWorkloadControls, ProductWorkloadPicker, RetireProductControl } from './product-workload-controls';
import { ProductControlSectionsProvider } from './product-control-section';
import { CONSUMER_PRICE_BENCHMARKS, getProductGrowthInsights } from './product-growth-insights';

type ProductDetails = ReturnType<typeof getProductView>;
type PlayerProductKind = Extract<ProductKind, 'basic-chat' | 'developer-api'>;
const productName = (kind: PlayerProductKind) => kind === 'developer-api' ? 'Developer API' : 'Basic Chat';
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const count = (amount: number) => amount.toLocaleString('en-US');
const ownEvaluatedModels = (game: GameState) => Object.values(game.slices.models.versions).filter(model => modelAvailableForNewWork(game, game.playerCompanyId, model.id)
  && Object.values(game.slices.models.reports).some(report => report.companyId === game.playerCompanyId && report.modelId === model.id && isCapabilitySuite(report.suiteId)));

function TermsForm({ game, canAct, onQueue, kind, current }: PanelProps & { kind: PlayerProductKind; current?: ProductDetails }) {
  const isApi = kind === 'developer-api';
  const launchSelection = useStudioLaunchSelection();
  const taskActions = useStudioTaskActions();
  const firstOffer = !Object.values(game.slices.products.offers).some(item => item.companyId === game.playerCompanyId);
  const focusedLaunch = useStudioTaskMode() === 'launch-basic-chat' && !isApi && !current && firstOffer;
  const selection = !current && (launchSelection?.productKind ?? 'basic-chat') === kind ? launchSelection : null;
  const candidates = ownEvaluatedModels(game);
  const [price, setPrice] = useState(String((current?.contract.weeklyPriceCents ?? (isApi ? SEGMENT_BY_ID.developers.referencePriceCents : CONTENT.firstSale.defaultPriceCents)) / 100));
  const [allowance, setAllowance] = useState(String(current?.contract.allowance ?? (isApi ? SEGMENT_BY_ID.developers.exchanges : CONTENT.firstSale.defaultAllowance)));
  const [modelId, setModelId] = useState(candidates[candidates.length - 1]?.id ?? '');
  const [offerName, setOfferName] = useState('');
  const [workload, setWorkload] = useState<ProductWorkloadId>('general');
  const [appliedIntent, setAppliedIntent] = useState<number | null>(null);
  const [explicitSelection, setExplicitSelection] = useState(false);
  const [reportId, setReportId] = useState<string | undefined>();
  const [selectionProblem, setSelectionProblem] = useState<string | undefined>();
  const incoming = selection !== null && selection.intentId !== appliedIntent;
  const requestedId = incoming ? selection.modelId : modelId;
  const requestedReportId = incoming ? selection.reportId : reportId;
  const model = candidates.find(item => item.id === requestedId)
    ?? (incoming || explicitSelection ? undefined : candidates[candidates.length - 1]);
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
    setSelectionProblem(selection.unavailableReason); setExplicitSelection(true);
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
  return <div className="product-terms">
    <StudioDecisionLayout focused={focusedLaunch} className="studio-launch-task" summaryLabel="Launch cost and requirements" summary={<>
    {!current && !isApi && model && <div className="studio-journey-callout">
      <p className="small-heading">{model.name}</p>
      {report ? <p className="small-note">{EVALUATION_SUITES.find(suite => suite.id === (report.suiteId ?? 'basic-conversation-1'))?.name ?? 'Capability evaluation'} · Week {report.week} · {report.basicChatEligible ? 'Basic Chat capability requirements met' : 'Basic Chat capability requirements not met'}.</p>
        : <p className="small-note">Choose a capability report for this model.</p>}
      <Metrics><Metric label="Conversation / reliability">{model.capabilityBps.conversation / 100} / {model.reliabilityBps / 100}</Metric><Metric label="Deployment effort">{formatWorkPoints(CONTENT.firstSale.deploymentStaff)} Design points</Metric><Metric label="Model memory">{formatUnits(model.residentMU)} MU</Metric></Metrics>
      <p className="small-note">Launching needs Design points and a compatible GPU pool with enough memory. Once live, free trials and paying customers share serving compute and use extra memory. Review the costs and launch requirements below.</p>
    </div>}
    <ActionControl game={game} payload={payload} label={current ? 'Update price and allowance' : 'Deploy ' + productName(kind)} taskAction={!current && !isApi ? 'launch-basic-chat' : undefined} canAct={canAct} onQueue={onQueue} emptyReason={problem ?? (!model && !current ? 'Complete a separate capability test before launching.' : undefined)} />
    {!current && !isApi && taskActions && <div className="studio-journey-actions"><button type="button" className="studio-surface-button" onClick={taskActions.reviewResources}>Review people and compute</button></div>}
    {!current && !isApi && <p className="small-note">This change starts in Week {game.week + 1}. {firstOffer ? 'Finish deployment to open Basic Chat. You earn your first sale when a customer moves from a trial to paid service.' : 'Finish deployment to open this offer. New subscribers begin paying after their trial.'}</p>}
    </>}>
    {problem && <p className="bottleneck" role="status">{problem}</p>}
    {!current && <label className="line-control wide-select" htmlFor={kind + '-deploy-model'}>{isApi ? 'Model' : problem ? 'Choose a model to launch' : 'Launch model'}<select id={kind + '-deploy-model'} value={problem ? '' : model?.id ?? ''} onChange={event => chooseModel(event.target.value)} disabled={!canAct || !candidates.length}>{(!model || problem) && <option value="">{candidates.length ? 'Choose a tested model' : 'Evaluate a model first'}</option>}{candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    {!current && <><label className="line-control" htmlFor={kind + '-offer-name'}>Offer name<input id={kind + '-offer-name'} maxLength={48} value={offerName} placeholder={productName(kind)} onChange={event => setOfferName(event.target.value)} disabled={!canAct} /></label>
      <ProductWorkloadPicker game={game} value={workload} onChange={setWorkload} modelId={model?.id} id={kind + '-new-workload'} disabled={!canAct} /></>}
    <label className="line-control" htmlFor={kind + '-price'}>{isApi ? 'Reference bill / 600 requests' : 'Price / account / week'}<span className="unit-input"><span>$</span><input id={kind + '-price'} type="number" inputMode="decimal" min="1" max={isApi ? 1000 : 100} step="0.25" value={price} onChange={event => setPrice(event.target.value)} disabled={!canAct} /></span></label>
    <label className="line-control" htmlFor={kind + '-allowance'}>{isApi ? 'Request limit / account / week' : 'Exchanges / account / week'}<input id={kind + '-allowance'} type="number" inputMode="numeric" min="25" max={isApi ? 5000 : 500} step="25" value={allowance} onChange={event => setAllowance(event.target.value)} disabled={!canAct} /></label>
    <p className="small-note">{isApi ? 'Reference bill range: $1–$1,000; request limit: 25–5,000 per account per week. Bill only executed paid tokens; internal reasoning uses the output rate. Total revenue depends on usage.' : <>Basic Chat allows $1–$100 and 25–500 exchanges <strong>per account per week</strong>. Total revenue grows with paying accounts; unserved work receives credits. Consumer price benchmarks are {formatMoney(CONSUMER_PRICE_BENCHMARKS.minimumCents)}–{formatMoney(CONSUMER_PRICE_BENCHMARKS.maximumCents)} per week.</>}</p>
    </StudioDecisionLayout>
  </div>;
}

function FeatureForm({ game, canAct, onQueue, current }: PanelProps & { current: ProductDetails }) {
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

function ConsumerSessions({ game, canAct, onQueue, current }: PanelProps & { current: ProductDetails }) {
  const [draft, setDraft] = useState<ConsumerSessionProfile | 'off' | null>(null);
  const active = current.product.sessionProfile ?? 'off', choice = draft ?? active;
  const offered = { ...current.product };
  if (choice === 'off') delete offered.sessionProfile;
  else offered.sessionProfile = choice;
  const nextWeek = game.week + 1;
  const planned = choice === active ? current : productDemand(game, offered, CONTENT, nextWeek);
  const returning = planned.segments.reduce((sum, row) => sum + (row.sessionHistory?.accounts ?? 0), 0);
  const exchanges = planned.segments.reduce((sum, row) => sum + row.requestedExchanges, 0);
  const baseExchanges = planned.segments.reduce((sum, row) => sum + row.accounts * Math.min(SEGMENT_BY_ID[row.segmentId].exchanges, planned.contract.allowance), 0);
  const rules = choice === 'off' ? null : SESSION_PROFILES[choice];
  return <section className="product-management-card product-history-card" aria-labelledby={current.product.id + '-history-heading'}><h3 id={current.product.id + '-history-heading'}>Conversation history <span className="product-management-caption">{active === 'off' ? 'Off' : active === 'brief' ? 'Brief' : 'Extended'}</span></h3>
    <div className="product-history-grid"><div className="product-history-options">
    <label className="line-control wide-select" htmlFor="chat-session-profile">History length<select id="chat-session-profile" value={choice} onChange={event => setDraft(event.target.value as typeof choice)} disabled={!canAct}>
      <option value="off">Off</option><option value="brief">Brief history · up to 400 tokens</option><option value="extended">Extended history · up to 1,200 tokens</option>
    </select></label>
    <p className="small-note">{rules ? <>Returning paid accounts: up to {(rules.repeatBps - 10000) / 100}% more exchanges within their allowance and {rules.churnReliefBps / 100}% lower baseline churn with full service.</> : 'Keep past conversations for returning paid accounts. Saved history uses extra serving compute and memory.'}</p>
    </div><div className="product-history-results"><Metrics><Metric label="Returning paid accounts">{count(returning)}</Metric><Metric label="Paid exchanges / without history">{count(exchanges)} / {count(baseExchanges)}</Metric>
      <Metric label="History tokens / paid exchange">{count(planned.retainedInput)} tokens</Metric><Metric label="Extra work / connected memory">{formatUnits(planned.paidWork - baseExchanges * planned.meter.work)} CUw / {formatUnits(planned.historyMemory)} MU</Metric></Metrics>
    </div></div><p className="small-note">Week {nextWeek}: current-account estimate; new accounts start fresh. Turning history off clears it next week; no service can also erase it.</p>
    <ActionControl game={game} payload={{ kind: 'set_consumer_sessions', productId: current.product.id, profile: choice }} label="Set conversation history" canAct={canAct} onQueue={onQueue} extraDisabled={choice === active} />
  </section>;
}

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

export type ProductManagementSection = 'overview' | 'settings' | 'model' | 'billing' | 'services' | 'feedback' | 'slots';

/** Navigation stays enabled for observers. All associated forms remain mounted. */
export function ProductSectionTabs({ id, value, onChange, isApi = false, feedback = false, slots = false }: {
  id: string; value: ProductManagementSection; onChange: (value: ProductManagementSection) => void; isApi?: boolean; feedback?: boolean; slots?: boolean;
}) {
  const sections: { id: ProductManagementSection; label: string }[] = [
    { id: 'overview', label: 'Overview' }, { id: 'settings', label: 'Settings' },
    { id: 'model', label: 'Model' }, { id: 'billing', label: 'Billing' },
    ...(isApi ? [{ id: 'services' as const, label: 'API services' }] : []),
    ...(feedback ? [{ id: 'feedback' as const, label: 'Feedback' }] : []),
    ...(slots ? [{ id: 'slots' as const, label: 'Model slot' }] : []),
  ];
  return <div className="product-management-tabs" role="tablist" aria-label="Product management">
    {sections.map((section, index) => <button type="button" key={section.id} role="tab" id={id + '-tab-' + section.id}
      aria-controls={id + '-panel-' + section.id} aria-selected={value === section.id} tabIndex={value === section.id ? 0 : -1}
      onClick={() => onChange(section.id)} onKeyDown={event => {
        const next = event.key === 'ArrowRight' ? (index + 1) % sections.length : event.key === 'ArrowLeft' ? (index + sections.length - 1) % sections.length
          : event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault(); onChange(sections[next].id);
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
      }}>{section.label}</button>)}
  </div>;
}

export type ProductSettingsArea = 'price' | 'audience' | 'responses' | 'guardrails';
export type ProductModelArea = 'replacement' | 'release' | 'efficiency';

export function ProductSettingsChoices({ id, value, onChange, isApi = false }: {
  id: string; value: ProductSettingsArea; onChange: (value: ProductSettingsArea) => void; isApi?: boolean;
}) {
  const choices: { id: ProductSettingsArea; label: string }[] = [
    { id: 'price', label: 'Offer & price' }, { id: 'audience', label: 'Audience' },
    { id: 'responses', label: isApi ? 'Responses' : 'Responses & history' }, { id: 'guardrails', label: 'Guardrails' },
  ];
  return <div className="product-settings-choices" role="group" aria-label="Settings area">
    {choices.map((choice, index) => <button type="button" key={choice.id} id={id + '-settings-choice-' + choice.id}
      aria-pressed={value === choice.id} aria-controls={id + '-settings-' + choice.id}
      onClick={() => onChange(choice.id)} onKeyDown={event => {
        const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (index + 1) % choices.length
          : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (index + choices.length - 1) % choices.length
          : event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault(); onChange(choices[next].id);
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
      }}>{choice.label}</button>)}
  </div>;
}

function ProductBillingRules({ isApi, compact = false }: { isApi: boolean; compact?: boolean }) {
  return <section className={(compact ? 'product-billing-context' : 'product-management-card') + ' product-billing-rules'} aria-label={isApi ? 'API billing rules' : 'Consumer billing rules'}>
    <h3>{isApi ? 'API billing rules' : 'Consumer billing rules'}</h3>
    <p className="small-note">{isApi ? 'The reference bill for 600 requests sets input and output token rates. Bill only executed paid tokens; reasoning uses the output rate. The allowance caps requests per account.' : 'Subscriptions bill per account per week. The allowance limits use; unserved work earns proportional service credits.'} New subscribers pay the following week; free trials use shared compute without paying.</p>
    {!compact && <p className="small-note">The game uses fictional token, GPU, and currency units.</p>}
  </section>;
}

type ProductModelChoicesProps = { id: string } & (
  | { separateReplacement: true; value: ProductModelArea; onChange: (value: ProductModelArea) => void }
  | { separateReplacement?: false; value: 'release' | 'efficiency'; onChange: (value: 'release' | 'efficiency') => void }
);

export function ProductModelChoices(props: ProductModelChoicesProps) {
  const { id, value } = props;
  const items: { id: ProductModelArea; label: string }[] = props.separateReplacement
    ? [{ id: 'replacement', label: 'Replacement' }, { id: 'release', label: 'Release' }, { id: 'efficiency', label: 'Serving efficiency' }]
    : [{ id: 'release', label: 'Model & release' }, { id: 'efficiency', label: 'Serving efficiency' }];
  const choose = (next: ProductModelArea) => { if (props.separateReplacement) props.onChange(next); else if (next !== 'replacement') props.onChange(next); };
  return <div className="product-model-choices" role="group" aria-label="Model controls">{items.map((item, index) => <button type="button" key={item.id}
    id={id + '-model-choice-' + item.id} aria-controls={id + '-model-' + item.id} aria-pressed={value === item.id}
    onClick={() => choose(item.id)} onKeyDown={event => {
      const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (index + 1) % items.length
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (index + items.length - 1) % items.length : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault(); choose(items[next].id); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
    }}>{item.label}</button>)}</div>;
}

/** Every retained invoice is reachable. New weekly invoices cannot replace an
 * older page while it is being inspected. This is presentation state only. */
export function ProductInvoiceHistory({ invoices }: { invoices: GameState['slices']['products']['invoices'] }) {
  const [anchor, setAnchor] = useState<string>();
  const rows = invoices.slice().reverse(), size = 4;
  const start = anchor === undefined ? 0 : rows.findIndex(invoice => invoice.id === anchor);
  return <section className="product-management-card product-invoice-history"><h3>Invoice history <span className="product-management-caption">{invoices.length} saved records</span></h3>
    {start < 0 ? <p className="small-note" role="status">The exact invoice that anchored this page is no longer retained in the save. <button type="button" onClick={() => setAnchor(undefined)}>Show latest invoices</button></p>
      : rows.length ? <div className="table-scroll"><table className="compact-table"><thead><tr><th scope="col">Week</th><th scope="col">Invoice</th><th scope="col">Accounts</th><th scope="col">Credits</th><th scope="col">Net bill</th></tr></thead><tbody>{rows.slice(start, start + size).map(invoice => <tr key={invoice.id} data-invoice-id={invoice.id}><th scope="row">{invoice.week}</th><td className="product-invoice-identity">{invoice.id}</td><td>{count(invoice.accounts)}</td><td>{formatMoney(invoice.creditsCents)}</td><td>{formatMoney(invoice.amountCents)}</td></tr>)}</tbody></table></div>
        : <p className="small-note">Invoices begin when converted accounts enter a paid week.</p>}
    {start >= 0 && rows.length > size && <nav className="focused-view-pager" aria-label="Product invoice pages"><button type="button" disabled={start === 0} onClick={() => setAnchor(rows[Math.max(0, start - size)]?.id)}>Newer</button><span aria-live="polite">{start + 1}–{Math.min(rows.length, start + size)} of {rows.length}</span><button type="button" disabled={start + size >= rows.length} onClick={() => setAnchor(rows[start + size]?.id)}>Older</button></nav>}
  </section>;
}

function ProductUsageMeter({ current, isApi }: { current: ProductDetails; isApi: boolean }) {
  const usage = current.usage;
  return <section className="product-usage-view" aria-label="Product usage meter"><h3>{usage ? 'Usage meter · Week ' + usage.week : 'Usage meter'}</h3>
    {usage ? <><Metrics>
        <Metric label="Work · requested / served">{formatUnits(usage.requestedWork)} / {formatUnits(usage.executedWork)} CUw</Metric><Metric label="Requests and exchanges served">{count(usage.exchanges)}</Metric>
        {usage.behavior && <><Metric label="Confident-error rate">{percent(usage.behavior.confidentErrorBps)}</Metric><Metric label="False-refusal rate">{percent(usage.behavior.falseRefusalBps)}</Metric></>}
        <Metric label={isApi ? 'Gross token bill' : 'Gross subscription bill'}>{formatMoney(usage.grossBillCents)}</Metric>{!isApi && <Metric label="Service credits">{formatMoney(usage.creditsCents)}</Metric>}
        {usage.tokens && <><Metric label="Paid tokens · input / output / internal">{count(usage.tokens.inputTokens)} / {count(usage.tokens.outputTokens)} / {count(usage.tokens.internalTokens)}</Metric><Metric label="Owned GPU running cost">{formatMoney(usage.tokens.ownedVariableCostCents)}</Metric></>}
        {isApi && <><Metric label="Input / million tokens">{formatMoney(current.inputPriceCentsPerMillion)}</Metric><Metric label="Output and internal / million">{formatMoney(current.outputPriceCentsPerMillion)}</Metric></>}
      </Metrics><p className="small-note">Work measures effective requests served; physical GPU work depends on hardware efficiency.</p></> : <><p className="small-note">The first completed service week creates a usage record.</p>{isApi && <Metrics><Metric label="Input / million tokens">{formatMoney(current.inputPriceCentsPerMillion)}</Metric><Metric label="Output and internal / million">{formatMoney(current.outputPriceCentsPerMillion)}</Metric></Metrics>}</>}
  </section>;
}

function ProductSection(props: PanelProps & { kind: PlayerProductKind }) {
  const { game, view, canAct, onQueue, kind } = props;
  const launchSelection = useStudioLaunchSelection();
  const taskMode = useStudioTaskMode();
  const applicationSelection = useStudioResearchApplicationSelection();
  const [selectedOfferId, setSelectedOfferId] = useState('');
  const [consumedLaunchIntent, setConsumedLaunchIntent] = useState<number | null>(null);
  const [consumedApplicationIntent, setConsumedApplicationIntent] = useState<number | null>(null);
  const [applicationTargetId, setApplicationTargetId] = useState<string | undefined>();
  const workspaceId = useId();
  const [workspaceSection, setWorkspaceSection] = useState<ProductManagementSection>('overview');
  const [slotsVisited, setSlotsVisited] = useState(false);
  const [settingsArea, setSettingsArea] = useState<ProductSettingsArea>('price');
  const [modelArea, setModelArea] = useState<ProductModelArea>('replacement');
  const [apiService, setApiService] = useState<'contracts' | 'batch'>('contracts');
  const portfolio = Object.values(game.slices.products.offers).filter(item => item.companyId === game.playerCompanyId);
  const products = portfolio.filter(item => item.kind === kind);
  const knownOfferIds = useRef(new Set(products.map(item => item.id)));
  // A hidden retained form can skip both the queue and settlement renders. Use
  // committed offer IDs, not onQueue (which Studio's command provider bypasses).
  // Multiple launches follow the first new offer in the engine's commit order.
  const createdOffer = products.find(item => !knownOfferIds.current.has(item.id) && item.retiredWeek === undefined);
  const selectedLiveProduct = products.find(item => item.id === selectedOfferId && item.retiredWeek === undefined) ?? products.find(item => item.retiredWeek === undefined);
  const matchingLaunch = !!launchSelection && (launchSelection.productKind ?? 'basic-chat') === kind;
  const incomingLaunch = matchingLaunch && launchSelection.intentId !== consumedLaunchIntent;
  const handoffOfferId = selectedLiveProduct?.id ?? 'new';
  const launchOfferId = incomingLaunch ? launchSelection.productId ?? handoffOfferId : handoffOfferId;
  const incomingApplication = applicationSelection?.researchId === 'R8B' && applicationSelection.productKind === kind && applicationSelection.intentId !== consumedApplicationIntent;
  const applicationWins = incomingApplication && (!incomingLaunch || applicationSelection.intentId > launchSelection.intentId);
  const applicationOfferId = incomingApplication ? applicationSelection.productId ?? handoffOfferId : handoffOfferId;
  useEffect(() => {
    if (!incomingApplication) return;
    if (applicationWins) { setSelectedOfferId(applicationOfferId); setApplicationTargetId(applicationSelection.productId); setWorkspaceSection(applicationOfferId === 'new' ? 'overview' : 'model'); setModelArea('efficiency'); }
    setConsumedApplicationIntent(applicationSelection.intentId);
  }, [incomingApplication, applicationWins, applicationOfferId, applicationSelection]);
  useEffect(() => {
    if (incomingLaunch) {
      if (!applicationWins) { setSelectedOfferId(launchOfferId); setApplicationTargetId(launchSelection.productId); setWorkspaceSection(launchOfferId === 'new' ? 'overview' : 'model'); setModelArea('replacement'); }
      setConsumedLaunchIntent(launchSelection.intentId);
    }
  }, [incomingLaunch, applicationWins, launchOfferId, launchSelection]);
  useEffect(() => {
    knownOfferIds.current = new Set(products.map(item => item.id));
    if (!incomingLaunch && selectedOfferId === 'new' && createdOffer) setSelectedOfferId(createdOffer.id);
  }, [products, createdOffer, incomingLaunch, selectedOfferId]);
  const chooseOffer = (id: string) => {
    // Choosing New is an explicit draft, even immediately after another launch.
    knownOfferIds.current = new Set(products.map(item => item.id)); setSelectedOfferId(id); setApplicationTargetId(undefined); setWorkspaceSection('overview');
  };
  const effectiveOfferId = applicationWins ? applicationOfferId : incomingLaunch ? launchOfferId : selectedOfferId === 'new' && createdOffer ? createdOffer.id : selectedOfferId;
  const exactApplicationTarget = applicationWins ? applicationSelection.productId : incomingLaunch ? launchSelection.productId : applicationTargetId;
  const unavailableApplication = exactApplicationTarget && !products.some(item => item.id === exactApplicationTarget && item.retiredWeek === undefined);
  const product = effectiveOfferId === 'new' ? undefined : products.find(item => item.id === effectiveOfferId) ?? products.find(item => item.retiredWeek === undefined) ?? products[0];
  const current = product ? getProductView(game, product.id, CONTENT) : undefined;
  const growth = current ? getProductGrowthInsights(game, current) : null;
  const deployment = product ? game.slices.products.deployments[product.deploymentId] : undefined;
  const referenceStore = current?.model.modelDesign?.studio.retrievalNative;
  const referenceUpkeep = referenceStore && Object.values(game.slices.products.studioNativeStores)
    .find(store => store.productId === product?.id && store.modelId === current?.model.id && store.week === game.week);
  const usage = current?.usage;
  const isApi = kind === 'developer-api';
  const focusedFirstLaunch = taskMode === 'launch-basic-chat' && !isApi && !current && portfolio.length === 0;
  const invoices = game.slices.products.invoices.filter(invoice => invoice.productId === product?.id && invoice.companyId === game.playerCompanyId);
  const feedbackAvailable = !!product && (feedbackResearchReady(game, game.playerCompanyId)
    || Object.values(game.slices.data.feedbackStudies ?? {}).some(study => study.productId === product.id));
  const activeSection = (incomingLaunch || incomingApplication) && current ? 'model' : workspaceSection === 'feedback' && !feedbackAvailable ? 'overview' : workspaceSection;
  const activeModelArea = applicationWins ? 'efficiency' : incomingLaunch ? 'replacement' : modelArea;
  const researched = game.slices.research.completedByCompany[game.playerCompanyId] ?? [];
  const releaseAvailable = researched.includes('R12') || Object.values(game.slices.products.releaseRehearsals ?? {}).some(item => item.productId === product?.id) || Object.values(game.slices.products.preparedReleases ?? {}).some(item => item.productId === product?.id);
  const guardrailsAvailable = researched.includes('R1A') && researched.includes('R5') || Object.values(game.slices.products.runtimeGuardrails ?? {}).some(item => item.productId === product?.id);
  const efficiencyAvailable = researched.includes('R8') || researched.includes('R8A') || Object.values(game.slices.products.efficiencyInstalls ?? {}).some(item => item.productId === product?.id);
  if (unavailableApplication) return <Section title={productName(kind)} id={isApi ? 'developer-api' : 'product'}>
    <p className="workload-warning" role="status">The requested product is unavailable. Choose an available offer explicitly to continue.</p>
    <label className="workload-field" htmlFor={workspaceId + '-unavailable-offer'}>Available offers<select id={workspaceId + '-unavailable-offer'} value="" onChange={event => chooseOffer(event.target.value)}><option value="">Choose an offer</option>{products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="new">Create a new offer</option></select></label>
  </Section>;
  if (product?.retiredWeek !== undefined && current) return <Section title={productName(kind)} id={isApi ? 'developer-api' : 'product'}>
    <ProductPortfolioPicker game={game} kind={kind} value={product.id} onChange={chooseOffer} />
    <h4>{product.name} · Retired Week {product.retiredWeek}</h4><p className="small-note">{current.model.name}. This archived offer has no remaining customers. Its model, terms and {invoices.length} saved invoices remain available for review.</p>
    <Metrics><Metric label="Last weekly revenue">{formatMoney(current.usage?.billedCents ?? 0)}</Metric><Metric label="Last subscription price">{formatMoney(current.contract.weeklyPriceCents)}</Metric></Metrics>
    <ProductInvoiceHistory key={product.id + '-invoices'} invoices={invoices} />
  </Section>;
  return <Section title={productName(kind)} id={isApi ? 'developer-api' : 'product'} className={current && product ? 'product-hosted-workspace' : ''}>
    <ProductPortfolioPicker game={game} kind={kind} value={product?.id ?? 'new'} onChange={chooseOffer} />
    {current && product ? <ProductControlSectionsProvider value={true}><div className="product-management-workspace" key={product.id}>
      <header className="product-management-header">
        <div className="product-management-identity"><div className="product-management-title"><h3>{product.name}</h3><span className="product-status" data-status={product.status}>{product.status === 'deploying' ? 'Deploying' : product.status === 'paused' ? 'Paused' : 'Live'}</span></div>
          <p className="small-note">{current.model.name} <span aria-hidden="true">·</span> {productName(kind)}</p>
        </div>
        {product.status !== 'deploying' && <div className="product-management-status-actions" aria-label="Product status actions">
          <ActionControl game={game} payload={{ kind: 'set_product_paused', productId: product.id, paused: product.status !== 'paused' }} label={product.status === 'paused' ? 'Resume ' + product.name : 'Pause ' + product.name} canAct={canAct} onQueue={onQueue} compact />
        </div>}
      </header>
      <div className="product-management-kpis" hidden={activeSection !== 'overview'}><Metrics>
        <Metric label={isApi ? 'Developer accounts / next week' : 'Subscribed accounts / next week'}>{count(current.accounts)}</Metric>
        <Metric label="Trials / next week">{count(current.trialAccounts)}</Metric>
        <Metric label={isApi ? 'Reference bill / 600 requests' : 'Price / account / week'}>{formatMoney(current.contract.weeklyPriceCents)}</Metric>
        <Metric label={isApi ? 'Requests / account / week' : 'Exchanges / account / week'}>{count(current.contract.allowance)}</Metric>
      </Metrics></div>
      {product.status === 'paused' && <p className="product-management-notice" role="status">Customer service and acquisition are paused. Cloud, payroll, and installed hardware bills continue.</p>}
      {product.status === 'deploying' && deployment && <div className="product-management-notice deployment-status" role="status"><Metrics><Metric label="Design deployment work">{formatWorkPoints(deployment.completedStaff)} / {formatWorkPoints(deployment.requiredStaff)} points</Metric>{deployment.readyWeek !== null && <Metric label="Activates">Week {deployment.readyWeek}</Metric>}</Metrics>{deployment.lastBottleneck && <p className="bottleneck">{deployment.lastBottleneck}</p>}</div>}
      <ProductSectionTabs id={workspaceId} value={activeSection} onChange={section => { setWorkspaceSection(section); if (section === 'slots') setSlotsVisited(true); }} isApi={isApi} feedback={feedbackAvailable} slots />

      <div className="product-management-panel" role="tabpanel" id={workspaceId + '-panel-overview'} aria-labelledby={workspaceId + '-tab-overview'} hidden={activeSection !== 'overview'} tabIndex={0}>
        <div className="product-management-grid">
          <section className="product-management-card"><h3>{usage ? 'Customer service · Week ' + usage.week : 'Customer service'}</h3>
            {usage ? <><Metrics><Metric label="Billed revenue">{formatMoney(usage.billedCents)}</Metric><Metric label="Billed accounts">{count(usage.paidAccounts)}</Metric><Metric label="Customer requests completed">{percent(usage.fulfillmentBps)}</Metric><Metric label="Technical errors">{percent(usage.errorBps)}</Metric><Metric label="Physical serving work">{formatUnits(usage.tokens?.physicalWork ?? usage.executedWork)} CUw</Metric></Metrics>
              {growth && <p className="small-note" data-product-growth="movement">Week {game.week}: {count(growth.newTrials)} new trials · {count(growth.newSubscribers)} subscriptions start next week{growth.departedSubscribers !== null ? ' · ' + count(growth.departedSubscribers) + ' left' : ''}.</p>}
              <button type="button" className="product-management-link" onClick={() => setWorkspaceSection('billing')}>View usage and invoices</button></>
              : <p className="small-note">Service results appear after the product runs for a week. Converted customers begin paying in the following week.</p>}
          </section>
          <section className="product-management-card"><h3>Serving demand · Week {game.week + 1}</h3><Metrics><Metric label="Baseline requested work">{formatUnits(current.forecastWork)} CUw</Metric><Metric label="Shared serving allocation">{formatUnits(growth?.servingAllocationCU ?? 0)} CU</Metric><Metric label="Memory needed / largest compatible pool">{formatUnits(current.memory)} / {formatUnits(growth?.largestPoolMemoryMU ?? 0)} MU</Metric></Metrics>
            {referenceStore && <p className="small-note">Reference store uses {formatUnits(referenceStore.storeMemoryMU)} MU and {formatWorkPoints(referenceStore.upkeepStaff)} Data points per week.
              {referenceUpkeep && ` Week ${referenceUpkeep.week} upkeep received ${formatWorkPoints(referenceUpkeep.grantedStaff)} of ${formatWorkPoints(referenceUpkeep.requiredStaff)} points.`}</p>}
            <p className={'small-note' + (growth?.constraint ? ' bottleneck' : '')} role={growth?.constraint ? 'status' : undefined} data-product-growth={growth?.constraint ? 'constraint' : growth?.priceNotice ? 'price' : 'factors'}>{growth?.constraint ?? growth?.priceNotice ?? 'New trials depend on reach, model fit, price, service, trust and competing offers.'}</p>
            <p className="small-note">{CONTENT.firstSale.servingHeadroomBps / 100}% compute headroom; one compatible memory pool. Other jobs and live tests share these resources.</p>
          </section>
        </div>
      </div>

      <div className="product-management-panel" role="tabpanel" id={workspaceId + '-panel-settings'} aria-labelledby={workspaceId + '-tab-settings'} hidden={activeSection !== 'settings'} tabIndex={0}>
        <ProductSettingsChoices id={workspaceId} value={settingsArea} onChange={setSettingsArea} isApi={isApi} />
        <div className="product-settings-view product-paired-settings product-settings-commercial" id={workspaceId + '-settings-price'} role="region" aria-labelledby={workspaceId + '-settings-choice-price'} hidden={settingsArea !== 'price'} tabIndex={0}>
          <section className="product-management-card product-settings-price"><h3>Price and allowance</h3><TermsForm key={product.id + '-terms'} {...props} current={current} /><div className="product-offer-retirement"><RetireProductControl {...props} product={product} /></div></section>
          <div className="product-management-card product-settings-offer"><ProductWorkloadControls key={product.id + '-workload-controls'} {...props} product={product} /></div>
        </div>
        <div className="product-settings-view product-settings-audience" id={workspaceId + '-settings-audience'} role="region" aria-labelledby={workspaceId + '-settings-choice-audience'} hidden={settingsArea !== 'audience'} tabIndex={0}>
          {product.status !== 'deploying' ? <div className="product-management-card"><ProductStrategyControls {...props} productId={product.id} key={product.id + '-strategy'} onOpenServingEfficiency={() => { setWorkspaceSection('model'); setModelArea('efficiency'); }} /></div> : <p className="small-note">Audience choices become available when this offer finishes deployment.</p>}
        </div>
        <div className={'product-settings-view product-settings-responses' + (!isApi ? ' product-paired-settings' : '')} id={workspaceId + '-settings-responses'} role="region" aria-labelledby={workspaceId + '-settings-choice-responses'} hidden={settingsArea !== 'responses'} tabIndex={0}>
          <section className="product-management-card"><h3>Conversation and reasoning</h3><FeatureForm key={product.id + '-features'} {...props} current={current} /></section>
          {!isApi && (product.status !== 'deploying' ? <ConsumerSessions key={product.id + ':' + (product.sessionProfile ?? 'off')} {...props} current={current} /> : <section className="product-management-card"><h3>Conversation history</h3><p className="small-note">History choices become available when this offer finishes deployment.</p></section>)}
        </div>
        <div className="product-settings-view product-settings-guardrails" id={workspaceId + '-settings-guardrails'} role="region" aria-labelledby={workspaceId + '-settings-choice-guardrails'} hidden={settingsArea !== 'guardrails'} tabIndex={0}>
          {guardrailsAvailable ? <RuntimeGuardrailsPanel {...props} productId={product.id} /> : <p className="small-note">Research Behavior cases (R1A) and Preference tuning (R5) before implementing runtime guardrails. <a href="#research">Review research</a>.</p>}
        </div>
      </div>

      <div className="product-management-panel" role="tabpanel" id={workspaceId + '-panel-model'} aria-labelledby={workspaceId + '-tab-model'} hidden={activeSection !== 'model'} tabIndex={0}>
        <ProductModelChoices id={workspaceId} value={activeModelArea} onChange={setModelArea} separateReplacement />
        <div className="product-model-view" id={workspaceId + '-model-replacement'} role="region" aria-labelledby={workspaceId + '-model-choice-replacement'} hidden={activeModelArea !== 'replacement'} tabIndex={0}>
          <section className="product-management-card product-model-replacement"><div><h3>Replace the live model</h3><p className="small-note">Currently serving: <strong>{current.model.name}</strong>. Choose a separately tested model for this offer.</p></div><ReplaceModel key={product.id + '-replacement'} {...props} current={current} /></section>
        </div>
        <div className="product-model-view" id={workspaceId + '-model-release'} role="region" aria-labelledby={workspaceId + '-model-choice-release'} hidden={activeModelArea !== 'release'} tabIndex={0}>
          {releaseAvailable ? <ReleaseOperationsControls {...props} productId={product.id} /> : <p className="small-note">Research Enterprise operations (R12) to compare models on a paid rehearsal and prepare a handover while your current model keeps serving. <a href="#research">Review research</a>.</p>}
        </div>
        <div className="product-model-view" id={workspaceId + '-model-efficiency'} role="region" aria-labelledby={workspaceId + '-model-choice-efficiency'} hidden={activeModelArea !== 'efficiency'} tabIndex={0}>
          {efficiencyAvailable ? <ProductEfficiencyControls {...props} productId={product.id} /> : <p className="small-note">Research Request routing (R8) or Prefix cache (R8A) to improve serving efficiency. <a href="#research">Review research</a>.</p>}
        </div>
      </div>

      <div className="product-management-panel" role="tabpanel" id={workspaceId + '-panel-billing'} aria-labelledby={workspaceId + '-tab-billing'} hidden={activeSection !== 'billing'} tabIndex={0}>
        <div className="product-billing-workspace">
          <section className="product-management-card product-billing-summary"><ProductUsageMeter current={current} isApi={isApi} /><ProductBillingRules isApi={isApi} compact /></section>
          <ProductInvoiceHistory key={product.id + '-invoices'} invoices={invoices} />
        </div>
      </div>

      {isApi && <div className="product-management-panel" role="tabpanel" id={workspaceId + '-panel-services'} aria-labelledby={workspaceId + '-tab-services'} hidden={activeSection !== 'services'} tabIndex={0}>
        <div className="product-service-choices" role="group" aria-label="API service workflow"><button type="button" aria-pressed={apiService === 'contracts'} onClick={() => setApiService('contracts')}>Assured contracts</button><button type="button" aria-pressed={apiService === 'batch'} onClick={() => setApiService('batch')}>Batch inference</button></div>
        <div className="product-service-panel" hidden={apiService !== 'contracts'}><AssuredApiPanel {...props} productId={product.id} /></div>
        <div className="product-service-panel" hidden={apiService !== 'batch'}><BatchInferencePanel {...props} productId={product.id} /></div>
      </div>}
      {feedbackAvailable && <div className="product-management-panel" role="tabpanel" id={workspaceId + '-panel-feedback'} aria-labelledby={workspaceId + '-tab-feedback'} hidden={activeSection !== 'feedback'} tabIndex={0}>
        <div className="product-management-grid"><FeedbackPanel {...props} productId={product.id} /><FeedbackReviewPanel {...props} productId={product.id} /></div>
      </div>}
      <div className="product-management-panel" role="tabpanel" id={workspaceId + '-panel-slots'} aria-labelledby={workspaceId + '-tab-slots'} hidden={activeSection !== 'slots'} tabIndex={0}>
        {slotsVisited && <><p className="small-note">These two slots support eligible products across your company.</p><div className="fleet-product-slots">
          <ModelSlotCard {...props} slotId="support-agent" /><ModelSlotCard {...props} slotId="service-monitor" />
        </div></>}
      </div>
    </div></ProductControlSectionsProvider> : <>
      {!isApi && portfolio.length === 0 && <div className="studio-first-launch-overview" hidden={focusedFirstLaunch}><Metrics><Metric label="Waiting for first access">{game.slices.markets.waitlistRemaining}</Metric><Metric label="Subscribed accounts">0</Metric></Metrics></div>}
      <p className="small-note" hidden={focusedFirstLaunch}>{portfolio.length > 0 ? `Create ${products.length ? 'another' : 'a'} ${productName(kind)} offer. Choose its model, price and customer workload. Existing offers keep their own customers and terms.` : isApi ? 'Serve developers through a metered API. The model needs a held-out capability report, coding 50, and reliability 80.' : 'Launch a tested conversation model, attract trial users, and turn them into paying customers.'}</p>
      {view.progress.trained || ownEvaluatedModels(game).length > 0 || (!isApi && launchSelection) ? <TermsForm {...props} /> : <p className="planned-note">Test your first model, then launch it.</p>}
      {isApi && <BatchInferencePanel {...props} />}
      <ProductBillingRules isApi={isApi} />
    </>}
  </Section>;
}

export function ProductPanel(props: PanelProps) { return <ProductSection {...props} kind="basic-chat" />; }
export function DeveloperApiPanel(props: PanelProps) { return <ProductSection {...props} kind="developer-api" />; }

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

'use client';

import { PRIVATE_APPLIANCE_BUYER } from '../content/wave27-appliance';
import { servingCost, staffCost } from '../modules/product-profit';
import { modelAvailableForNewWork } from '../modules/model-library';
import { formatWorkPoints } from '../modules/workforce-points';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { CommandPayload } from '../contracts/types';
import type { RenewalBid, BusinessView, CommercialContract, CommercialContractKind, RetrievalInstallation } from '../contracts/wave3-commerce';
import { CommercialPricePreview } from './commercial-price-preview';
import { CONTENT } from '../content/catalog';
import { DEFAULT_FEATURES, SEGMENT_BY_ID } from '../content/wave2-market';
import { BUSINESS_BY_ID, COMMERCE_RULES } from '../content/wave3-commerce';
import { formatMoney, formatUnits } from '../core/index';
import { enterpriseTerms } from '../modules/enterprise-terms';
import { getAvailableRoleCapacity } from '../modules/workforce';
import { newContract, getBusinessView, quoteEnterpriseDeal, renewalQuote } from '../modules/business';
import { getProductView } from '../modules/products';
import { ActionControl, Metric, Metrics, parseFixed, parseWhole, Section } from './components';
import type { PanelProps } from './panels';
import { ProductModelChoices, ReplaceModel } from './product-panels';
import { ProductEfficiencyControls } from './product-efficiency-controls';
import { ProductStrategyControls } from './product-strategy-controls';
import { ReleaseOperationsControls } from './release-operations-controls';
import { EvidencePanel } from './evidence-panel';
import type { ProductWorkloadId } from '../contracts/product-workloads';
import { PRODUCT_WORKLOADS } from '../content/product-workloads';
import { ProductPortfolioPicker, ProductWorkloadControls, ProductWorkloadPicker, RetireProductControl } from './product-workload-controls';
import { useStudioLaunchSelection, useStudioResearchApplicationSelection } from './studio-interaction-context';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { ProductControlSectionsProvider } from './product-control-section';

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const count = (amount: number) => amount.toLocaleString('en-US');
const KIND_NAME: Record<CommercialContractKind, string> = { 'private-hosted': 'Private deployment', 'customer-hosted': 'Customer-hosted license' };
export type BusinessWorkspacePage = 'overview' | 'offer' | 'retrieval' | 'model' | 'billing' | 'contracts';
const BUSINESS_PAGES: { id: BusinessWorkspacePage; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'offer', label: 'Offer settings' },
  { id: 'retrieval', label: 'Retrieval & evidence' }, { id: 'model', label: 'Model' },
  { id: 'billing', label: 'Billing' }, { id: 'contracts', label: 'Contracts' },
];

export function BusinessWorkspaceTabs({ id, value, onChange }: { id: string; value: BusinessWorkspacePage; onChange: (value: BusinessWorkspacePage) => void }) {
  return <div className="business-workspace-tabs" role="tablist" aria-label="Business service views">{BUSINESS_PAGES.map((page, index) => <button type="button" key={page.id}
    role="tab" id={id + '-tab-' + page.id} aria-controls={id + '-panel-' + page.id} aria-selected={value === page.id} tabIndex={value === page.id ? 0 : -1}
    onClick={() => onChange(page.id)} onKeyDown={event => {
      const next = event.key === 'ArrowRight' ? (index + 1) % BUSINESS_PAGES.length : event.key === 'ArrowLeft' ? (index + BUSINESS_PAGES.length - 1) % BUSINESS_PAGES.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? BUSINESS_PAGES.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault(); onChange(BUSINESS_PAGES[next].id);
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    }}>{page.label}</button>)}</div>;
}

function BusinessViewChoices<T extends string>({ label, value, choices, onChange }: { label: string; value: T; choices: { id: T; label: string }[]; onChange: (value: T) => void }) {
  return <div className="business-view-choices" role="group" aria-label={label}>{choices.map(choice => <button key={choice.id} type="button" aria-pressed={choice.id === value} onClick={() => onChange(choice.id)}>{choice.label}</button>)}</div>;
}

export function BusinessPagination({ label, page, count: total, size, onChange }: { label: string; page: number; count: number; size: number; onChange: (page: number) => void }) {
  const pages = Math.ceil(total / size), current = Math.min(page, Math.max(0, pages - 1));
  if (pages <= 1) return null;
  return <nav className="business-pagination" aria-label={label + ' pages'}><button type="button" onClick={() => onChange(current - 1)} disabled={current === 0} aria-label={'Previous ' + label.toLowerCase() + ' page'}>Previous</button>
    <span aria-live="polite">{current * size + 1}–{Math.min((current + 1) * size, total)} of {total}</span>
    <button type="button" onClick={() => onChange(current + 1)} disabled={current >= pages - 1} aria-label={'Next ' + label.toLowerCase() + ' page'}>Next</button></nav>;
}

function PacketSelect({ business, value, onChange, disabled, id }: { business: BusinessView; value: string; onChange: (value: string) => void; disabled: boolean; id: string }) {
  return <label className="line-control wide-select" htmlFor={id}>Prepared source data<select id={id} value={value} onChange={event => onChange(event.target.value)} disabled={disabled || !business.packets.length}>{!business.packets.length && <option value="">Prepare eligible hosted-use data</option>}{business.packets.map(packet => <option key={packet.id} value={packet.id}>{packet.name} · quality {packet.qualityBps / 100}</option>)}</select></label>;
}

function RetrievalStatus({ installation }: { installation: RetrievalInstallation }) {
  return <section className="business-card retrieval-status"><h3>Document retrieval <span className="status-inline">{installation.status}</span></h3><Metrics>
    {installation.status !== 'active' && <Metric label="Design installation effort">{formatWorkPoints(installation.completedStaff)} / {formatWorkPoints(installation.requiredStaff)} points</Metric>}
    {installation.readyWeek !== null && installation.status !== 'active' && <Metric label="Index available">Week {installation.readyWeek}</Metric>}
    <Metric label="Source freshness">{percent(installation.lastFreshnessBps)}</Metric><Metric label="Data upkeep / required">{formatWorkPoints(installation.lastUpkeepGranted)} / {formatWorkPoints(installation.lastUpkeepRequired)} points / week</Metric>
  </Metrics>{installation.lastBottleneck && <p className="bottleneck">{installation.lastBottleneck}</p>}<h4>Source quality and query costs</h4><Metrics><Metric label="Source quality">{installation.evidence.qualityBps / 100}</Metric><Metric label="Document coverage">{percent(installation.evidence.documentCoverageBps)}</Metric><Metric label="Maximum task-score bonus">+{installation.evidence.documentBonusBps / 100}</Metric><Metric label="Added input tokens / query">{installation.evidence.extraInputTokens}</Metric><Metric label="Lookup work / query">{formatUnits(installation.evidence.lookupWorkCUw)} CUw</Metric><Metric label="Resident index memory">{formatUnits(installation.evidence.indexMemoryMU)} MU</Metric></Metrics><p className="small-note">The index keeps the data selected at installation. Data points keep it fresh each week; queries use extra tokens and serving compute.</p></section>;
}

function InstallRetrieval(props: PanelProps & { business: BusinessView; productId: string }) {
  const { game, canAct, onQueue, business, productId } = props;
  const [packetId, setPacketId] = useState(business.packets[0]?.id ?? '');
  const packet = business.packets.find(item => item.id === packetId) ?? business.packets[0];
  return <div><PacketSelect business={business} value={packet?.id ?? ''} onChange={setPacketId} disabled={!canAct} id={productId + '-retrieval-packet'} />
    {packet && <p className="small-note">Document coverage {percent(packet.documentCoverageBps)}; up to +{packet.documentBonusBps / 100} document skill points while the source stays fresh.</p>}
    <p className="small-note">Installation takes {formatWorkPoints(COMMERCE_RULES.retrievalInstallStaff)} Design points. Upkeep needs {formatWorkPoints(COMMERCE_RULES.retrievalDataStaffPerOrganization)} Data points / week per organization; each query adds tokens and lookup work.</p>
    <ActionControl game={game} payload={packet ? { kind: 'install_retrieval', productId, packetId: packet.id } : null} label="Install retrieval index" canAct={canAct} onQueue={onQueue} emptyReason="Prepare an owned dataset with hosted-use rights before installing retrieval." />
  </div>;
}

function BusinessDocumentTerms(props: PanelProps & { business: BusinessView; productId?: string }) {
  const { game, canAct, onQueue, business, productId } = props;
  const current = productId ? getProductView(game, productId, CONTENT) : undefined;
  const candidates = business.models.filter(model => model.evaluated && modelAvailableForNewWork(game, game.playerCompanyId, model.id));
  const launchSelection = useStudioLaunchSelection();
  const selection = !current && launchSelection?.productKind === 'business-docs' ? launchSelection : null;
  const [modelId, setModelId] = useState(candidates[candidates.length - 1]?.id ?? '');
  const [appliedIntent, setAppliedIntent] = useState<number | null>(null), [explicitSelection, setExplicitSelection] = useState(false);
  const [reportId, setReportId] = useState<string | undefined>(), [selectionProblem, setSelectionProblem] = useState<string | undefined>();
  const [offerName, setOfferName] = useState(''), [workload, setWorkload] = useState<ProductWorkloadId>('general');
  const [price, setPrice] = useState(String((current?.contract.weeklyPriceCents ?? SEGMENT_BY_ID.business.referencePriceCents) / 100));
  const [allowance, setAllowance] = useState(String(current?.contract.allowance ?? SEGMENT_BY_ID.business.exchanges));
  const incoming = !!selection && selection.intentId !== appliedIntent;
  const selectedId = incoming ? selection.modelId : modelId, selectedReportId = incoming ? selection.reportId : reportId;
  const model = candidates.find(item => item.id === selectedId) ?? (incoming || explicitSelection ? undefined : candidates[candidates.length - 1]);
  const report = selectedReportId ? game.slices.models.reports[selectedReportId] : undefined;
  const selectionError = !current ? (incoming ? selection.unavailableReason : selectionProblem)
    ?? (!model && (incoming || explicitSelection) ? 'The chosen model is unavailable or lacks its own capability evaluation. Choose a tested model explicitly.' : undefined)
    ?? (selectedReportId && (!report || report.companyId !== game.playerCompanyId || report.modelId !== model?.id || !isCapabilitySuite(report.suiteId)) ? 'The chosen report does not prove this exact model. Choose a model explicitly to review its current evidence.' : undefined) : undefined;
  useEffect(() => {
    if (!incoming) return;
    setModelId(selection.modelId ?? ''); setReportId(selection.reportId); setSelectionProblem(selection.unavailableReason);
    setExplicitSelection(true); setAppliedIntent(selection.intentId);
  }, [incoming, selection]);
  const chooseModel = (id: string) => { setModelId(id); setReportId(undefined); setSelectionProblem(undefined); setExplicitSelection(true); };
  const cents = parseFixed(price, 2), limit = parseWhole(allowance);
  const payload: CommandPayload | null = cents === null || limit === null ? null : current
    ? { kind: 'set_product_terms', productId: current.product.id, priceCents: cents, allowance: limit }
    : model && !selectionError ? { kind: 'deploy_product', productKind: 'business-docs', modelId: model.id, priceCents: cents, allowance: limit, features: { ...DEFAULT_FEATURES },
      ...({ workload, ...(offerName.trim() ? { name: offerName.trim() } : {}) }) } : null;
  return <div className="product-terms">
    {selectionError && <p className="bottleneck" role="status">{selectionError}</p>}
    {!current && <label className="line-control wide-select" htmlFor="business-documents-model">Model<select id="business-documents-model" value={model?.id ?? ''} onChange={event => chooseModel(event.target.value)} disabled={!canAct || !candidates.length}>{!model && <option value="">Choose a tested model</option>}{candidates.map(item => <option key={item.id} value={item.id}>{item.name} · documents {item.documentsBps / 100}</option>)}</select></label>}
    {!current && <><label className="line-control" htmlFor="business-new-offer-name">Offer name<input id="business-new-offer-name" value={offerName} placeholder="Business Documents" maxLength={48} onChange={event => setOfferName(event.target.value)} disabled={!canAct} /></label><ProductWorkloadPicker game={game} value={workload} onChange={setWorkload} modelId={model?.id} id="business-new-workload" disabled={!canAct} /></>}
    <label className="line-control" htmlFor="business-documents-price">Price / organization / week<span className="unit-input"><span>$</span><input id="business-documents-price" type="number" inputMode="decimal" min="1" max="1000" step="1" value={price} onChange={event => setPrice(event.target.value)} disabled={!canAct} /></span></label>
    <label className="line-control" htmlFor="business-documents-allowance">Included queries<input id="business-documents-allowance" type="number" inputMode="numeric" min="25" max="5000" step="25" value={allowance} onChange={event => setAllowance(event.target.value)} disabled={!canAct} /></label>
    <CommercialPricePreview kind="business-docs" current={current} model={model && game.slices.models.versions[model.id]} cents={cents} limit={limit} />
    <ActionControl game={game} payload={payload} label={current ? 'Update business subscription' : 'Deploy Business Documents'} canAct={canAct} onQueue={onQueue} emptyReason={!model ? 'Complete a separate capability test before launching.' : undefined} />
    <p className="small-note">Business subscriptions run on your company’s GPUs. Launching takes 20 Design points. Missed queries earn customers proportional credits. Free trials use resources before customers start paying.</p>
  </div>;
}

function BusinessDocuments(props: PanelProps & { business: BusinessView }) {
  const { game, canAct, onQueue, business } = props;
  const id = useId();
  const [selectedOfferId, setSelectedOfferId] = useState(business.products.length ? '' : 'new');
  const [page, setPage] = useState<BusinessWorkspacePage>('overview');
  const [modelArea, setModelArea] = useState<'release' | 'efficiency'>('release');
  const knownOfferIds = useRef(new Set(business.products.map(product => product.id)));
  const launchSelection = useStudioLaunchSelection();
  const [consumedLaunchIntent, setConsumedLaunchIntent] = useState<number | null>(null);
  const applicationSelection = useStudioResearchApplicationSelection();
  const [consumedApplicationIntent, setConsumedApplicationIntent] = useState<number | null>(null);
  const [applicationTargetId, setApplicationTargetId] = useState<string | undefined>();
  const selectedLiveProduct = business.products.find(product => product.id === selectedOfferId && game.slices.products.offers[product.id].retiredWeek === undefined)
    ?? business.products.find(product => game.slices.products.offers[product.id].retiredWeek === undefined);
  const matchingLaunch = launchSelection?.productKind === 'business-docs';
  const incomingLaunch = matchingLaunch && launchSelection.intentId !== consumedLaunchIntent;
  const handoffOfferId = selectedLiveProduct?.id ?? 'new';
  const incomingApplication = applicationSelection?.researchId === 'R8B' && applicationSelection.productKind === 'business-docs' && applicationSelection.intentId !== consumedApplicationIntent;
  const applicationWins = incomingApplication && (!incomingLaunch || applicationSelection.intentId > launchSelection.intentId);
  const applicationOfferId = incomingApplication ? applicationSelection.productId ?? handoffOfferId : handoffOfferId;
  useEffect(() => {
    if (!incomingApplication) return;
    if (applicationWins) { setSelectedOfferId(applicationOfferId); setApplicationTargetId(applicationSelection.productId); setPage(applicationOfferId === 'new' ? 'offer' : 'model'); setModelArea('efficiency'); }
    setConsumedApplicationIntent(applicationSelection.intentId);
  }, [incomingApplication, applicationWins, applicationOfferId, applicationSelection]);
  const createdOffer = business.products.find(product => !knownOfferIds.current.has(product.id) && game.slices.products.offers[product.id].retiredWeek === undefined);
  useEffect(() => {
    if (!incomingLaunch) return;
    if (!applicationWins) { setSelectedOfferId(handoffOfferId); setApplicationTargetId(undefined); setPage(handoffOfferId === 'new' ? 'offer' : 'model'); setModelArea('release'); }
    setConsumedLaunchIntent(launchSelection.intentId);
  }, [incomingLaunch, applicationWins, handoffOfferId, launchSelection]);
  useEffect(() => {
    knownOfferIds.current = new Set(business.products.map(product => product.id));
    if (!incomingLaunch && selectedOfferId === 'new' && createdOffer) { setSelectedOfferId(createdOffer.id); setPage('overview'); }
  }, [business.products, incomingLaunch, selectedOfferId, createdOffer]);
  const chooseOffer = (offerId: string) => {
    // Follow committed offers, including when a retained workbench skipped the
    // queue render. Explicit New or an existing-offer choice always wins.
    knownOfferIds.current = new Set(business.products.map(product => product.id));
    setSelectedOfferId(offerId); setApplicationTargetId(undefined); setPage(offerId === 'new' ? 'offer' : 'overview');
  };
  const effectiveOfferId = applicationWins ? applicationOfferId : incomingLaunch ? handoffOfferId : selectedOfferId === 'new' && createdOffer ? createdOffer.id : selectedOfferId;
  const exactApplicationTarget = applicationWins ? applicationSelection.productId : incomingLaunch ? undefined : applicationTargetId;
  const unavailableApplication = exactApplicationTarget && !business.products.some(item => item.id === exactApplicationTarget);
  const item = effectiveOfferId === 'new' ? undefined : business.products.find(product => product.id === effectiveOfferId)
    ?? business.products.find(product => game.slices.products.offers[product.id].retiredWeek === undefined) ?? business.products[0];
  const current = item ? getProductView(game, item.id, CONTENT) : undefined;
  const changes = item && game.slices.markets.movements?.[item.id];
  const product = current?.product, retired = product?.retiredWeek !== undefined;
  const deployment = product ? game.slices.products.deployments[product.deploymentId] : undefined;
  const offerProps = { ...props, canAct: canAct && !retired };
  const activePage = incomingLaunch || incomingApplication ? current ? 'model' : 'offer' : selectedOfferId === 'new' && createdOffer ? 'overview' : page;
  const activeModelArea = applicationWins ? 'efficiency' : incomingLaunch ? 'release' : modelArea;
  if (unavailableApplication) return <div><p className="workload-warning" role="status">The requested Business Documents offer is unavailable. Choose an available offer explicitly to continue.</p><label className="workload-field" htmlFor={id + '-unavailable-offer'}>Available offers<select id={id + '-unavailable-offer'} value="" onChange={event => chooseOffer(event.target.value)}><option value="">Choose an offer</option>{business.products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="new">Create a new offer</option></select></label></div>;
  const panel = (name: BusinessWorkspacePage, children: ReactNode) => <div key={name} className="business-workspace-panel" id={id + '-panel-' + name} role="tabpanel" aria-labelledby={id + '-tab-' + name} hidden={activePage !== name} tabIndex={0}>{children}</div>;
  const needsOffer = <section className="business-card"><h3>Choose a public subscription</h3><p className="small-note">Launch Business Documents to manage its model, retrieval and customer service. Signed customer contracts have their own settings in Contracts.</p><button type="button" onClick={() => setPage('offer')}>Set up Business Documents</button></section>;
  return <ProductControlSectionsProvider value={true}><div className="business-management-workspace">
    <ProductPortfolioPicker game={game} kind="business-docs" value={item?.id ?? 'new'} onChange={chooseOffer} />
    <header className="business-workspace-header"><div><p className="business-eyebrow">Public subscription</p><h3>{product?.name ?? 'New Business Documents offer'}</h3><p className="small-note">{current ? current.model.name : 'A shared subscription for business organizations, with your own model and prepared source data.'}</p></div>
      {product && <div className="business-status-actions"><span className="business-status">{retired ? 'Retired · Week ' + product.retiredWeek : product.status === 'deploying' ? 'Deploying' : product.status === 'paused' ? 'Paused' : 'Live'}</span>
        {!retired && product.status !== 'deploying' && <><ActionControl game={game} payload={{ kind: 'set_product_paused', productId: product.id, paused: product.status !== 'paused' }} label={(product.status === 'paused' ? 'Resume ' : 'Pause ') + product.name} canAct={canAct} onQueue={onQueue} compact /><RetireProductControl {...props} product={product} /></>}
      </div>}
    </header>
    {current ? <div className="business-workspace-kpis"><Metrics><Metric label="Subscribed organizations">{count(current.accounts)}</Metric><Metric label="Organization trials">{count(current.trialAccounts)}</Metric><Metric label="Subscription / week">{formatMoney(current.contract.weeklyPriceCents)}</Metric><Metric label="Included queries">{count(current.contract.allowance)} / organization</Metric></Metrics></div>
      : <p className="small-note">{business.committedOrganizations} signed customer contracts · {business.outsideOrganizations} organizations outside all offers.</p>}
    {retired && <p className="business-workspace-notice" role="status">This offer is retired. Its saved terms, model, usage and invoice history remain available; editing is disabled.</p>}
    {product?.status === 'paused' && !retired && <p className="business-workspace-notice" role="status">This public offer is paused. Signed customer contracts keep their own service terms; shared infrastructure bills continue.</p>}
    {product?.status === 'deploying' && deployment && <div className="business-workspace-notice" role="status"><p>Design deployment work: {formatWorkPoints(deployment.completedStaff)} / {formatWorkPoints(deployment.requiredStaff)} points.{deployment.readyWeek !== null ? ' Available Week ' + deployment.readyWeek + '.' : ''}</p>{deployment.lastBottleneck && <p className="bottleneck">{deployment.lastBottleneck}</p>}</div>}
    <BusinessWorkspaceTabs id={id} value={activePage} onChange={setPage} />
    {panel('overview', <div className="business-workspace-grid">
      {current ? <section className="business-card"><h3>{current.usage ? 'Public subscription · Week ' + current.usage.week : 'Public subscription service'}</h3>
        {changes && <p className="small-note">Week {changes.week} · {changes.gained} joined · {changes.lost} left{changes.priceExits > 0 && <> · {changes.priceExits} of those declined the price before billing</>}</p>}
        {current.usage ? <Metrics><Metric label="Paid demand fulfilled">{percent(current.usage.fulfillmentBps)}</Metric><Metric label="Technical execution errors">{percent(current.usage.errorBps)}</Metric><Metric label="Physical GPU work">{formatUnits(current.usage.tokens?.physicalWork ?? current.usage.executedWork)} CUw</Metric><Metric label="Gross bill">{formatMoney(current.usage.grossBillCents)}</Metric><Metric label="Service credits">{formatMoney(current.usage.creditsCents)}</Metric><Metric label="Net bill">{formatMoney(current.usage.billedCents)}</Metric></Metrics> : <p className="small-note">The first completed service week will create a usage report. New subscribers begin paying the following week.</p>}<button type="button" className="business-text-action" onClick={() => setPage('billing')}>View invoices</button></section> : needsOffer}
      <section className="business-card"><h3>Resource commitments</h3>{current && <Metrics><Metric label="Public offer · next-week work">{formatUnits(current.forecastWork)} CUw</Metric><Metric label="Public resident and session memory">{formatUnits(current.memory)} MU</Metric></Metrics>}<Metrics><Metric label="Signed customer contracts">{business.committedOrganizations}</Metric><Metric label="Private baseline work reserved">{formatUnits(business.reservedWorkCUw)} CUw</Metric><Metric label="Private connected memory reserved">{formatUnits(business.reservedMemoryMU)} MU</Metric><Metric label="Required Data upkeep">{formatWorkPoints(business.requiredDataStaff)} points / week</Metric><Metric label="Required Business support">{formatWorkPoints(business.requiredSupportStaff)} points / week</Metric></Metrics><p className="small-note">Private deployments reserve serving headroom. Licenses run on customer GPUs. Reducing compute, Data or support staff can cause missed service.</p><button type="button" className="business-text-action" onClick={() => setPage('contracts')}>Manage signed contracts</button></section>
    </div>)}
    {panel('offer', current && product ? <div className="business-workspace-grid"><div className="business-workspace-column"><section className="business-card"><h3>Subscription price and allowance</h3><BusinessDocumentTerms key={product.id + '-terms'} {...offerProps} productId={product.id} /></section>{!retired && <div className="business-card"><ProductWorkloadControls key={product.id + '-identity'} {...offerProps} product={product} /></div>}</div>{!retired && product.status !== 'deploying' && <div className="business-card"><ProductStrategyControls key={product.id + '-strategy'} {...offerProps} productId={product.id} onOpenServingEfficiency={() => { setPage('model'); setModelArea('efficiency'); }} /></div>}</div>
      : <section className="business-card business-new-offer"><h3>Launch Business Documents</h3>{business.research.retrieval ? <><p className="small-note">Use a tested model with Documents 55 and Reliability 90. Install retrieval separately after launch.</p><BusinessDocumentTerms key="new-business-offer" {...props} /></> : <p className="planned-note">Research Retrieval (R6) to launch Business Documents and search prepared source data.</p>}</section>)}
    {panel('retrieval', current && item ? <div className="business-workspace-grid">{item.installation ? <RetrievalStatus installation={item.installation} /> : <section className="business-card"><h3>Install a retrieval index</h3><InstallRetrieval key={item.id + '-retrieval'} {...offerProps} productId={item.id} /></section>}<EvidencePanel {...offerProps} productId={item.id} /></div> : needsOffer)}
    {panel('model', current && item ? <><ProductModelChoices id={id} value={activeModelArea} onChange={setModelArea} />
      <div id={id + '-model-release'} aria-labelledby={id + '-model-choice-release'} hidden={activeModelArea !== 'release'}><section className="business-card business-model-choice"><div><h3>Replace the subscription model</h3><p className="small-note">Currently serving: <strong>{current.model.name}</strong>. This changes the public offer; signed private deployments and licenses keep their agreed model.</p></div><ReplaceModel key={item.id + '-replacement'} {...offerProps} current={current} /></section><div className="business-model-operations"><ReleaseOperationsControls {...offerProps} productId={item.id} /></div></div>
      <div id={id + '-model-efficiency'} aria-labelledby={id + '-model-choice-efficiency'} hidden={activeModelArea !== 'efficiency'}><ProductEfficiencyControls {...offerProps} productId={item.id} /></div></> : needsOffer)}
    {panel('billing', <BusinessBilling {...props} productId={product?.id} />)}
    {panel('contracts', <BusinessContractWorkspace {...props} />)}
  </div></ProductControlSectionsProvider>;
}

function BusinessContractForm(props: PanelProps & { business: BusinessView }) {
  const { game, canAct, onQueue, business } = props;
  const [customerId, setCustomerId] = useState(business.board.find(customer => customer.available)?.id ?? '');
  const [expanded, setExpanded] = useState(false);
  const [chosenKind, setChosenKind] = useState<CommercialContractKind>('private-hosted');
  const candidates = business.models.filter(model => model.evaluated && modelAvailableForNewWork(game, game.playerCompanyId, model.id));
  const [modelId, setModelId] = useState(candidates[candidates.length - 1]?.id ?? '');
  const [packetId, setPacketId] = useState(business.packets[0]?.id ?? '');
  const [workload, setWorkload] = useState<ProductWorkloadId>('general');
  const customer = business.board.find(item => item.id === customerId) ?? business.board.find(item => item.available) ?? business.board[0];
  const contractKind = customer?.kinds.includes(chosenKind) ? chosenKind : customer?.kinds[0] ?? chosenKind;
  const model = candidates.find(item => item.id === modelId) ?? candidates[candidates.length - 1];
  const packet = business.packets.find(item => item.id === packetId) ?? business.packets[0];
  const hosted = contractKind === 'private-hosted';
  const quote = customer && quoteEnterpriseDeal(game, customer, { contractKind, expanded, workload, modelId: model?.id }, game.week + 1);
  const terms = quote?.terms, baseWeeklyCents = quote?.baseWeeklyCents ?? 0, weeklyCents = quote?.weeklyPriceCents ?? 0;
  const auditedAlignmentBps = model?.auditedAlignmentBps ?? null;
  const availableSupport = getAvailableRoleCapacity(game, game.playerCompanyId, 'commercial', game.week + 1);
  const pending = new Map<string, number>();
  for (const command of game.queuedCommands) {
    const p = command.payload;
    if (command.companyId === game.playerCompanyId && p.kind === 'sign_business_contract' && BUSINESS_BY_ID[p.customerId]) {
      pending.set(p.customerId, enterpriseTerms(BUSINESS_BY_ID[p.customerId], p.contractKind, p.expanded).supportStaffPerWeek);
    }
  }
  const addDraft = customer?.available && !pending.has(customer.id);
  if (addDraft && terms) pending.set(customer.id, terms.supportStaffPerWeek);
  const support = [...pending.values()].reduce((sum, points) => sum + points, business.requiredSupportStaff);
  const payload: CommandPayload | null = customer && model && (!hosted || packet)
    ? { kind: 'sign_business_contract', customerId: customer.id, modelId: model.id, contractKind, ...(expanded ? { expanded: true } : {}), ...(hosted && packet ? { packetId: packet.id } : {}),
      ...({ workload }) } : null;
  let contribution=null;
  if(payload&&terms){
    try {
      const deal=newContract(game,{id:'contract-preview',companyId:game.playerCompanyId,issuedForWeek:game.week+1,payload},CONTENT);
      const delivery=Math.round(deal.reservedWorkCUw*CONTENT.opening.rentCentsPerCUWeek/1e9)
        +staffCost(game,'commercial',deal.supportStaffPerWeek)+staffCost(game,'data',deal.dataStaffPerWeek);
      contribution=(weeklyCents-delivery)*customer.termWeeks-terms.setupFeeCents;
    } catch { /* Missing retrieval evidence is explained in the signing control. */ }
  }
  return <div className="business-contract-form">
    <div className="business-workspace-grid"><section className="business-card"><h4>Customer and delivery</h4><a href="#opportunity/contract">Develop a document model ↗</a>
    <label className="line-control wide-select" htmlFor="business-customer">Customer<select id="business-customer" value={customer?.id ?? ''} onChange={event => setCustomerId(event.target.value)} disabled={!canAct || !business.board.length}>{business.board.map(item => <option key={item.id} value={item.id}>{item.name}{!item.available ? ' · unavailable' : ''}</option>)}</select></label>
    {customer && <><p className="small-note">{customer.description}</p>{!customer.available && <p className="bottleneck">{customer.unavailableReason}</p>}
      <div className="line-control business-contract-kind" role="group" aria-label="Delivery" id="business-contract-kind"><span>Delivery</span><div className="business-view-choices">{customer.kinds.map(kind => <button type="button" key={kind} data-contract-kind={kind} aria-pressed={contractKind === kind} disabled={!canAct} onClick={() => setChosenKind(kind)}>{KIND_NAME[kind]}</button>)}</div></div>
      <div className="line-control business-contract-kind" role="group" aria-label="Contract scope"><span>Scope</span>
        <div className="business-view-choices">
          <button type="button" disabled={!canAct} aria-pressed={!expanded} onClick={() => setExpanded(false)}>Team</button>
          <button type="button" disabled={!canAct} aria-pressed={expanded} onClick={() => setExpanded(true)}>Company-wide</button>
        </div>
      </div>
      <Metrics><Metric label="Weekly contract price">{formatMoney(weeklyCents)}</Metric><Metric label="Initial term">{customer.termWeeks} weeks</Metric><Metric label="Service / support required">{percent(terms.slaBps)}</Metric><Metric label={customer.domain === 'documents' ? 'Minimum documents / reliability' : 'Minimum coding / reliability'}>{terms.minimumScoreBps / 100} / {terms.minimumReliabilityBps / 100}</Metric>{hosted && <Metric label="Committed queries / week">{count(terms.weeklyRequests)}</Metric>}</Metrics>
      {customer.conductRule && <p className="small-note">Conduct premium {percent(customer.conductRule.premiumBps)} with audited alignment of at least {customer.conductRule.minimumAlignmentBps / 100}.
        {weeklyCents > baseWeeklyCents ? ` This model earns an extra ${formatMoney(weeklyCents - baseWeeklyCents)} a week.`
          : auditedAlignmentBps !== null ? ` This model scored ${auditedAlignmentBps / 100}.` : ' Run a Character audit on the model in the Test station to show its alignment.'}</p>}</>}
    </section><section className="business-card"><h4>Model and customer workload</h4>
    <label className="line-control wide-select" htmlFor="business-contract-model">Contract model<select id="business-contract-model" value={model?.id ?? ''} onChange={event => setModelId(event.target.value)} disabled={!canAct || !candidates.length}>{!candidates.length && <option value="">Evaluate an owned model first</option>}{candidates.map(item => <option key={item.id} value={item.id}>{item.name} · {item.family}</option>)}</select></label>
    {model && <p className="small-note">Documents {model.documentsBps / 100}, coding {model.codingBps / 100}, reliability {model.reliabilityBps / 100}. Rights: hosted use {model.hosted ? 'allowed' : 'restricted'}; weight distribution {model.weights ? 'allowed' : 'restricted'}.</p>}
    <ProductWorkloadPicker game={game} value={workload} onChange={setWorkload} modelId={model?.id} id="private-contract-workload" disabled={!canAct} />
    <p className="small-note">{PRODUCT_WORKLOADS[workload].privatePriceBps > 10000 &&
      <>This workload adds {(PRODUCT_WORKLOADS[workload].privatePriceBps - 10000) / 100}% to the base fee. </>}
      The model must qualify before signing. The fee and workload stay fixed through renewal.</p>
    {hosted && <><PacketSelect business={business} value={packet?.id ?? ''} onChange={setPacketId} disabled={!canAct} id="business-contract-packet" />{packet && <p className="small-note">The private index uses this dataset, giving up to +{packet.documentBonusBps / 100} document-task points at full freshness.</p>}</>}
    </section></div><section className="business-card business-contract-quote" aria-label="Contract cost and requirements">
    {terms && <div aria-live="polite">
      <Metrics>
        <Metric label="Setup cost">{formatMoney(terms.setupFeeCents)}</Metric>
        <Metric label="First term after setup">{formatMoney(weeklyCents * customer.termWeeks - terms.setupFeeCents)}</Metric>
        <Metric label="Delivery">{formatWorkPoints(terms.requiredDeliveryStaff)} Design points</Metric>
        <Metric label="Weekly support">{formatWorkPoints(terms.supportStaffPerWeek)} Business points</Metric>
      </Metrics>
      {contribution!==null&&<p className="ceo-option"><strong>Estimated term contribution · {formatMoney(contribution)}</strong><br/>After setup, reserved work at cloud rates and allocated support and data payroll. Assumes full delivery. New hires, integration time and service credits may lower this.</p>}
      <p className="small-note">First term assumes full service and excludes payroll and compute. {hosted
        ? 'Your GPUs serve the queries. Index upkeep needs ' + formatWorkPoints(terms.dataStaffPerWeek) + ' Data points a week.'
        : 'The customer supplies the GPUs.'}</p>
      <p className={support > availableSupport ? 'bottleneck' : 'small-note'}>{addDraft ? 'Including this deal and queued contracts, support needs' : 'Signed and queued contracts need'} {formatWorkPoints(support)} of {formatWorkPoints(availableSupport)} Business points per week.
        {support > availableSupport ? ' Add coverage before delivery to avoid credits or termination.' : ' Remaining points can go to other work.'}</p>
    </div>}
    <ActionControl game={game} payload={payload} label={hosted ? 'Sign private deployment' : 'Sign customer-hosted license'} canAct={canAct} onQueue={onQueue} emptyReason={!model ? 'Complete a separate capability test before signing.' : hosted && !packet ? 'Prepare source data with hosted-use rights for the private index.' : undefined} />
    <p className="small-note">Billing begins after delivery. Missed service earns credits for the customer. Enable renewal to keep qualifying deals.</p>
    </section>
  </div>;
}

function RenewalEditor({ game, canAct, onQueue, contract, business }: Omit<PanelProps, 'view'> & { contract: CommercialContract; business: BusinessView }) {
  const draft = contract.proposal;
  const [modelId, choose] = useState(draft?.modelId ?? contract.modelId);
  const [expanded, expand] = useState(draft?.expanded ?? !!contract.expanded);
  const [dedicated, addSupport] = useState(draft?.dedicated ?? !!contract.amendment?.dedicated);
  const [adjustment, adjust] = useState<RenewalBid['adjustment']>(draft?.adjustment ?? 0);
  const bid = { modelId, expanded, dedicated, adjustment };
  const q = renewalQuote(game, contract, bid);
  const models = business.models.filter(m => m.evaluated && modelAvailableForNewWork(game, game.playerCompanyId, m.id));
  const saved = draft && draft.adjustment === adjustment && draft.modelId === modelId && draft.dedicated === dedicated && draft.expanded === expanded;
  return <section className="offer-ops" aria-label="Negotiate renewal">
    <div className="op-heading"><h4>Next term · Week {contract.termEndsWeek}</h4><span>{percent(q.average)} average service · {contract.termWeeksServed} weeks delivered</span></div>
    <div className="op-columns">
      <section><h4>New terms</h4>
        <fieldset className="op-rules" disabled={!canAct}>
          <label className="line-control">Renewal model<select value={modelId} onChange={e => choose(e.target.value)}>
            {!models.some(m => m.id === modelId) && <option value={modelId}>Unavailable model</option>}
            {models.map(m => <option key={m.id} value={m.id}>{m.name} · {m.family}</option>)}</select></label>
          <label><input type="checkbox" disabled={!!contract.expanded} checked={expanded} onChange={e=>expand(e.target.checked)} /> Company-wide coverage</label>
          <label><input type="checkbox" checked={dedicated} onChange={e=>addSupport(e.target.checked)} /> Dedicated support · +20% base fee, 5 more Business points</label>
          <p className="small-note">From term three, 99.5% service opens a +15% bid. Qualified rival bids still limit the renewal price.</p>
          <label className="line-control">Price vs. list<select value={adjustment} onChange={e=>adjust(Number(e.target.value) as RenewalBid['adjustment'])}>
            {([-5,0,5,10,15] as const).map(n => <option value={n} key={n}>{n === 0 ? 'List price' : (n > 0 ? '+' : '') + n + '%'}</option>)}</select></label>
        </fieldset>
        <p className="small-note">{q.continued ? 'No new setup or delivery. Service continues.' : 'New delivery needs ' + formatWorkPoints(q.delivery) + ' Design points. Billing pauses until delivery finishes.'} The old terms remain in force through Week {contract.termEndsWeek! - 1}.</p>
      </section>
      <section><h4>Buyer response</h4>
        <dl className="op-ledger">{[
          ['Weekly bid',formatMoney(q.weeklyCents)],['Buyer limit',formatMoney(q.maximum)],['Setup at renewal',formatMoney(q.setupCents)],
          ['Support / week',formatWorkPoints(q.support) + ' Business points'],['Service promise',percent(q.sla)],
          ['Hosting', q.requests ? count(q.requests) + ' requests / week' : 'Customer GPUs'],
        ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <p className="small-note">{q.competing ? q.competing.name + ' bids ' + formatMoney(q.competing.cents) + '/week. The buyer allows an 8% switching margin before audit premiums.' : 'No qualified rival bid.'} The buyer checks service and competing bids again at renewal.</p>
        <ActionControl game={game} canAct={canAct} onQueue={onQueue} label="Submit renewal offer" compact
          payload={saved ? null : {kind:'propose_renewal', contractId:contract.id, bid}} emptyReason="These terms are already proposed."/>
      </section>
    </div>
    {draft && <ActionControl game={game} canAct={canAct} onQueue={onQueue} label="Withdraw renewal offer" compact payload={{kind:'propose_renewal', contractId:contract.id, bid:null}}/>}
  </section>;
}

function BusinessContractRow({ game, canAct, onQueue, contract, business }: PanelProps & { contract: CommercialContract; business: BusinessView }) {
  const customer = BUSINESS_BY_ID[contract.customerId];
  const model = business.models.find(item => item.id === contract.modelId);
  const usage = contract.lastUsage, hosted = contract.contractKind === 'private-hosted';
  const active = contract.status !== 'expired' && contract.status !== 'terminated';
  const [view, setView] = useState<'service' | 'terms' | 'negotiate'>('service');
  const canNegotiate = contract.status === 'active' && contract.customerId !== PRIVATE_APPLIANCE_BUYER.id;
  const costs = usage && usage.week === game.week && servingCost(game, contract.id);
  const labor = usage ? staffCost(game,'commercial',usage.supportStaffGranted) + staffCost(game,'data',usage.dataStaffGranted) : 0;
  return <article className="business-contract" aria-label={customer.name + ' ' + KIND_NAME[contract.contractKind]}>
    <header className="business-contract-header"><div><h3>{customer.name}</h3><p className="small-note">{KIND_NAME[contract.contractKind]}{contract.expanded && ' · Company-wide'} · {model?.name ?? 'Contract model'}</p></div><span className="business-status">{contract.status}</span></header>
    {contract.status === 'building' && <><p className="small-note">Design delivery: {formatWorkPoints(contract.completedDeliveryStaff)} / {formatWorkPoints(contract.requiredDeliveryStaff)} points.</p><progress value={contract.completedDeliveryStaff} max={contract.requiredDeliveryStaff} aria-label={customer.name + ' delivery effort'} /></>}
    {contract.status === 'ready' && contract.readyWeek !== null && <p className="small-note">Delivery complete. Service begins Week {contract.readyWeek}.</p>}
    <div className="business-contract-summary"><Metrics><Metric label="Weekly price">{formatMoney(contract.weeklyPriceCents)}</Metric><Metric label="Term ends at">{contract.termEndsWeek !== null ? 'Week ' + contract.termEndsWeek : 'Starts after delivery'}</Metric><Metric label="Renewal">{contract.autoRenew ? 'Enabled' : 'Ends at term'}</Metric></Metrics>
      {active && <ActionControl game={game} payload={{ kind: 'set_business_renewal', contractId: contract.id, renew: !contract.autoRenew }} label={(contract.autoRenew ? 'Do not renew · ' : 'Enable renewal · ') + customer.name} canAct={canAct} onQueue={onQueue} compact />}
    </div>
    {contract.lastBottleneck && <p className="bottleneck" role="status">{contract.lastBottleneck}</p>}
    {active && <p className="small-note">{contract.proposal
      ? 'Proposed ' + formatMoney(contract.proposal.weeklyCents) + '/week at renewal. Disabling renewal withdraws the offer.'
      : contract.amendment?.dedicated ? 'Dedicated support included. Renewal applies to the next term.' : 'Renewal changes the next term. The current delivery and service commitment must still be completed.'}</p>}
    {costs && usage && <p className="small-note">Week {usage.week} · {formatMoney(usage.billedCents - costs.cents - labor)} estimated contribution after {formatMoney(costs.cents)} compute and {formatMoney(labor)} staffing. Setup excluded.</p>}
    <BusinessViewChoices label={customer.name + ' contract details'} value={!canNegotiate && view === 'negotiate' ? 'service' : view} onChange={setView} choices={[{ id: 'service', label: 'Service & resources' }, { id: 'terms', label: 'Terms & payments' }, ...(canNegotiate ? [{ id: 'negotiate' as const, label: 'Negotiate renewal' }] : [])]} />
    {canNegotiate && view === 'negotiate' && <RenewalEditor key={contract.generation} game={game} canAct={canAct} onQueue={onQueue} contract={contract} business={business} />}
    <div className="business-workspace-grid" hidden={view === 'terms' || canNegotiate && view === 'negotiate'}>
      <section className="business-card"><h4>{usage ? (hosted ? 'Service' : 'Support') + ' · Week ' + usage.week : 'Service record'}</h4>{usage ? <><Metrics><Metric label="Delivered service">{percent(usage.serviceBps)}</Metric><Metric label="Service target">{percent(contract.slaBps)}</Metric><Metric label="Credits">{formatMoney(usage.creditsCents)}</Metric><Metric label="Net bill">{formatMoney(usage.billedCents)}</Metric><Metric label="Gross weekly bill">{formatMoney(usage.grossCents)}</Metric></Metrics><p className="small-note">{usage.explanation}</p></> : <p className="small-note">Payments and service measurements begin after delivery is complete.</p>}</section>
      <section className="business-card"><h4>{hosted ? 'Reserved resources and usage' : 'Customer-hosted support'}</h4><Metrics>{hosted ? <><Metric label="Hosted baseline work reserved">{formatUnits(contract.reservedWorkCUw)} CUw</Metric><Metric label="Connected memory reserved">{formatUnits(contract.reservedMemoryMU)} MU</Metric></> : <><Metric label="Runtime compute">Customer GPUs</Metric><Metric label="Weekly support need">{formatWorkPoints(contract.supportStaffPerWeek)} Business points / week</Metric></>}
        {usage && <>{hosted && <><Metric label="Effective work / demand">{formatUnits(usage.executedWorkCUw)} / {formatUnits(usage.requestedWorkCUw)} CUw</Metric><Metric label="Physical GPU work">{formatUnits(usage.physicalWorkCUw)} CUw</Metric><Metric label="Input / output tokens">{count(usage.inputTokens)} / {count(usage.outputTokens)}</Metric><Metric label="Data upkeep / needed">{formatWorkPoints(usage.dataStaffGranted)} / {formatWorkPoints(usage.dataStaffRequired)} points / week</Metric><Metric label="Source freshness">{percent(usage.freshnessBps)}</Metric>{usage.technicalErrorBps !== null && <Metric label="Technical execution errors">{percent(usage.technicalErrorBps)}</Metric>}</>}<Metric label="Support / needed">{formatWorkPoints(usage.supportStaffGranted)} / {formatWorkPoints(usage.supportStaffRequired)} points / week</Metric></>}
      </Metrics>{!hosted && <p className="small-note">The customer uses its own GPUs. Your company pays for delivery and support work.</p>}</section>
    </div>
    <div className="business-workspace-grid" hidden={view !== 'terms'}>
      <section className="business-card"><h4>Contract payments</h4><Metrics><Metric label="Company setup cost">{formatMoney(contract.setupFeeCents)}</Metric><Metric label="Term duration">{contract.termWeeks} weeks</Metric><Metric label="Served in current term">{contract.termWeeksServed} weeks</Metric><Metric label="Consecutive breach weeks">{contract.breachWeeks}</Metric><Metric label="Total revenue">{formatMoney(contract.lifetimeBilledCents)}</Metric><Metric label="Total credits">{formatMoney(contract.lifetimeCreditsCents)}</Metric>
        {contract.expanded && <Metric label="Delivery scope">Company-wide</Metric>}
        {contract.conductPremium && <Metric label="Signed conduct premium">+{formatMoney(contract.weeklyPriceCents - contract.conductPremium.baseWeeklyCents)} / week · {percent(contract.conductPremium.premiumBps)}</Metric>}
      </Metrics></section>
      <section className="business-card"><h4>Signed service terms</h4><Metrics><Metric label="Hosted / weight rights">{contract.rights.hosted ? 'Yes' : 'No'} / {contract.rights.weights ? 'Yes' : 'No'}</Metric>{hosted && <><Metric label="Committed queries">{count(contract.weeklyRequests)} / week</Metric><Metric label="Serving headroom">{percent(contract.servingHeadroomBps)}</Metric><Metric label="Data staff needed">{formatWorkPoints(contract.dataStaffPerWeek)} points / week</Metric></>}</Metrics>{contract.evidence && <p className="small-note">Index quality when signed {contract.evidence.qualityBps / 100}, document coverage {percent(contract.evidence.documentCoverageBps)}, maximum document bonus +{contract.evidence.documentBonusBps / 100}.</p>}<p className="small-note">The contract keeps the model and source data chosen when signed. Missed service earns credits; repeated failures can end the contract.</p></section>
    </div>
  </article>;
}

function BusinessContractList({ contracts, label, ...props }: PanelProps & { business: BusinessView; contracts: CommercialContract[]; label: string }) {
  const [page, setPage] = useState(0);
  const selected = Math.min(page, Math.max(0, contracts.length - 1));
  return <div className="business-contract-list"><BusinessPagination label={label} page={selected} count={contracts.length} size={1} onChange={setPage} />
    {!contracts.length && <p className="small-note">{label === 'Active contracts' ? 'No active customer contracts. Review the contract board to choose a customer and delivery model.' : 'Ended customer contracts will appear here.'}</p>}
    {contracts.map((contract, index) => <div className="business-contract-record" key={contract.id} hidden={index !== selected}><BusinessContractRow {...props} contract={contract} /></div>)}
  </div>;
}

function BusinessContractWorkspace(props: PanelProps & { business: BusinessView }) {
  const contracts = props.business.contracts.filter(contract => contract.companyId === props.game.playerCompanyId);
  const active = contracts.filter(contract => contract.status !== 'expired' && contract.status !== 'terminated');
  const ended = contracts.filter(contract => contract.status === 'expired' || contract.status === 'terminated').slice().reverse();
  const [view, setView] = useState<'active' | 'new' | 'history'>('active');
  return <section className="business-contract-workspace" aria-label="Signed customer contracts"><p className="small-note">Private deployments and customer-hosted licenses are separate from your public subscription. Their signed model, data and terms remain fixed.</p>
    <BusinessViewChoices label="Customer contract views" value={view} onChange={setView} choices={[{ id: 'active', label: 'Active contracts · ' + active.length }, { id: 'new', label: 'New contract' }, { id: 'history', label: 'History · ' + ended.length }]} />
    <div hidden={view !== 'active'}><BusinessContractList {...props} contracts={active} label="Active contracts" /></div>
    <div hidden={view !== 'new'}>{props.business.research.enterprise ? <><h3>Contract and license board</h3><BusinessContractForm {...props} /></> : <p className="planned-note">Research Enterprise operations (R12) to sign reserved private deployments or supported customer-hosted licenses.</p>}</div>
    <div hidden={view !== 'history'}><BusinessContractList {...props} contracts={ended} label="Contract history" /></div>
  </section>;
}

type BusinessInvoiceRow = { id: string; week: number; creditsCents: number; amountCents: number; label: string; detail?: string };
function BusinessInvoiceTable({ rows, label, secondColumn }: { rows: BusinessInvoiceRow[]; label: string; secondColumn: string }) {
  const [page, setPage] = useState(0), size = 8;
  const selected = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  const visible = rows.slice(selected * size, (selected + 1) * size);
  return <section className="business-card"><h3>{label}</h3><BusinessPagination label={label} page={selected} count={rows.length} size={size} onChange={setPage} />
    {visible.length ? <div className="table-scroll"><table className="compact-table"><thead><tr><th scope="col">Week</th><th scope="col">{secondColumn}</th><th scope="col">Credits</th><th scope="col">Net bill</th></tr></thead><tbody>{visible.map(invoice => <tr key={invoice.id}><td>{invoice.week}</td><td>{invoice.label}{invoice.detail && <span className="table-subline">{invoice.detail}</span>}</td><td>{formatMoney(invoice.creditsCents)}</td><td>{formatMoney(invoice.amountCents)}</td></tr>)}</tbody></table></div> : <p className="small-note">Invoices appear after customers receive paid service.</p>}
  </section>;
}

function BusinessBilling({ game, business, productId }: PanelProps & { business: BusinessView; productId?: string }) {
  const [view, setView] = useState<'subscription' | 'contracts'>(productId ? 'subscription' : 'contracts');
  const publicInvoices = game.slices.products.invoices.filter(invoice => invoice.companyId === game.playerCompanyId && invoice.productId === productId).slice().sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const contractInvoices = business.invoices.filter(invoice => invoice.companyId === game.playerCompanyId).slice().sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  return <section aria-label="Business billing"><BusinessViewChoices label="Invoice type" value={view} onChange={setView} choices={[{ id: 'subscription', label: 'Public subscription' }, { id: 'contracts', label: 'Customer contracts' }]} />
    <div hidden={view !== 'subscription'}>{productId ? <><BusinessInvoiceTable key={productId} label="Subscription invoices" secondColumn="Accounts" rows={publicInvoices.map(invoice => ({ ...invoice, label: count(invoice.accounts) }))} /><p className="small-note">Subscriptions bill each organization weekly. Unserved queries receive proportional credits. Trials share compute but generate no revenue.</p></> : <p className="small-note">Choose an existing public offer to inspect its invoices, including retired offers.</p>}</div>
    <div hidden={view !== 'contracts'}><BusinessInvoiceTable label="Customer contract invoices" secondColumn="Customer" rows={contractInvoices.map(invoice => ({ ...invoice, label: BUSINESS_BY_ID[invoice.customerId].name, detail: KIND_NAME[invoice.contractKind] }))} /><p className="small-note">Private and licensed services keep their signed payment terms. Credits reflect missed service or support.</p></div>
  </section>;
}

export function BusinessCommitmentsPanel(props: PanelProps) {
  const business = getBusinessView(props.game, CONTENT, props.game.playerCompanyId);
  return <Section title="Business services" id="business-commitments"><BusinessDocuments {...props} business={business} /></Section>;
}

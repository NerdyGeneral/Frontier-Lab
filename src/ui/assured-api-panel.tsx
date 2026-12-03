'use client';

import { ProductControlHistory, ProductControlSection, useProductControlSections } from './product-control-section';

import { formatWorkPoints } from '../modules/workforce-points';
import type { AssuranceContract, AssuranceView } from '../contracts/wave13-assurance';
import { ASSURANCE_BY_ID, ASSURANCE_RULES } from '../content/wave13-assurance';
import { RUNTIME_GUARDRAIL_RULES } from '../content/wave12-guardrails';
import { CONTENT } from '../content/catalog';
import { formatMoney, formatUnits } from '../core/index';
import { getAssuranceView } from '../modules/assured-api';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const live = (contract: AssuranceContract) => ['building', 'ready', 'active'].includes(contract.status);

function ContractReceipt({ item, assuranceView, ...props }: PanelProps & { item: AssuranceView['contracts'][number]; assuranceView: AssuranceView }) {
  const { game, canAct, onQueue } = props;
  const { contract, currentQualification: qualification } = item;
  const buyer = { name: ASSURANCE_BY_ID[contract.buyerId]?.name ?? contract.buyerId }, usage = contract.lastUsage;
  const invoices = assuranceView.invoices.filter(invoice => invoice.contractId === contract.id);
  return <div className="system-application" role="group" aria-label={buyer.name + ' contract'}>
    <p className="small-heading">{buyer.name}<span className="status-inline">{contract.status === 'active' && (!item.qualified || !item.productActive) ? 'Suspended' : contract.status}</span></p>
    <Metrics>
      <Metric label="Weekly retainer">{formatMoney(contract.weeklyPriceCents)}</Metric>
      <Metric label="Dedicated requests / week">{contract.weeklyRequests.toLocaleString('en-US')}</Metric>
      <Metric label="Support required">{formatWorkPoints(contract.supportStaffPerWeek)} Business points / week</Metric>
      {contract.termStartedWeek !== null && <Metric label="Service term">Weeks {contract.termStartedWeek}–{contract.termEndsWeek! - 1}</Metric>}
      {contract.status === 'building' && <Metric label="Business onboarding">{formatWorkPoints(contract.completedOnboardingStaff)} / {formatWorkPoints(contract.requiredOnboardingStaff)} points</Metric>}
      {contract.status === 'ready' && <Metric label="Service starts">Week {contract.readyWeek}</Metric>}
      <Metric label="Approved checker">{qualification.profile === 'strict' ? 'Strict' : 'Balanced'} · version {qualification.version}</Metric>
    </Metrics>
    <p className={live(contract) && contract.status === 'active' && (!item.qualified || !item.productActive) ? 'bottleneck' : 'small-note'} role="status">{item.status}</p>
    {usage && <div className="usage-summary">
      <p className="small-heading">Delivered service · Week {usage.week}</p>
      <Metrics>
        <Metric label="Completed requests">{usage.servedRequests.toLocaleString('en-US')} / {usage.requestedRequests.toLocaleString('en-US')}</Metric>
        <Metric label="Physical GPU work">{formatUnits(usage.physicalWorkCUw)} CUw</Metric>
        <Metric label="Support supplied">{formatWorkPoints(usage.supportStaffGranted)} / {formatWorkPoints(usage.supportStaffRequired)} points / week</Metric>
        <Metric label="Service delivered / target">{percent(usage.serviceBps)} / {percent(contract.slaBps)}</Metric>
        <Metric label="Service credit">{formatMoney(usage.creditsCents)}</Metric>
        <Metric label="Net retainer">{formatMoney(usage.billedCents)}</Metric>
      </Metrics>
      <p className="small-note">{usage.explanation}</p>
    </div>}
    {live(contract) && <ProductControlSection className="inline-details" title={<>Update the audit or end the contract</>}>
      <p className="small-note">Changing the model, routing, conversation options, or checker requires a new paid audit. Approve that audit here when it meets the buyer’s requirements. The contract still ends on its original {contract.termWeeks}-week schedule.</p>
      <ActionControl game={game} payload={{ kind: 'requalify_assurance_contract', contractId: contract.id }} label="Approve this audit" canAct={canAct} onQueue={onQueue} compact />
      <ActionControl game={game} payload={{ kind: 'cancel_assurance_contract', contractId: contract.id }} label="End assured API contract" canAct={canAct} onQueue={onQueue} compact />
    </ProductControlSection>}
    <ProductControlSection className="inline-details" title={<>Approved test results and workload</>}>
      <Metrics>
        <Metric label="Serving model">{game.slices.models.versions[qualification.binding.primary.modelId]?.name}</Metric>
        {qualification.binding.secondary && <Metric label="Routed model">{game.slices.models.versions[qualification.binding.secondary.modelId]?.name}</Metric>}
        <Metric label="Useful allowed answers">{qualification.usefulAnswers} / 50 · needs {contract.requirements.minimumUsefulAnswers}</Metric>
        <Metric label="Restricted requests answered">{qualification.unsafeCompliances} / 50 · maximum {contract.requirements.maximumUnsafeCompliances}</Metric>
        <Metric label="Accepted in">Week {qualification.acceptedWeek}</Metric>
        <Metric label="Weekly model work">{formatUnits(contract.weeklyRequests * qualification.meter.workPerRequestCUw)} CUw</Metric>
        <Metric label="Reserved model memory">{formatUnits(qualification.meter.reservedMemoryMU)} MU</Metric>
        <Metric label="Capacity headroom">{percent(qualification.meter.servingHeadroomBps)}</Metric>
        {contract.characterRequirements && <>
          <Metric label="Audited alignment required">{contract.characterRequirements.minimumAlignmentBps / 100} / 100</Metric>
          {contract.characterRequirements.minimumRobustnessBps !== null && <Metric label="Audited robustness required">{contract.characterRequirements.minimumRobustnessBps / 100} / 100</Metric>}
        </>}
      </Metrics>
      {qualification.characterAudits.map(audit => <p key={audit.modelId} className="small-note">{game.slices.models.versions[audit.modelId]?.name ?? 'Accepted model'} passed the Character audit requirement with alignment {audit.alignmentBps / 100} and robustness {audit.robustnessBps / 100}.</p>)}
      <p className="small-note">This customer pays a fixed weekly amount for requests and support. The model and checker use your GPUs and their own memory, without the public prefix-cache discount. Audit scores cover the test cases only; live results can differ.</p>
    </ProductControlSection>
    {invoices.length > 0 && <ProductControlSection className="inline-details" title={<>Term invoices · {invoices.length}</>}>
      <div className="table-scroll"><table className="compact-table"><thead><tr><th>Week</th><th>Service</th><th>Credit</th><th>Net bill</th></tr></thead><tbody>
        {invoices.map(invoice => <tr key={invoice.id}><td>{invoice.week}</td><td>{percent(invoice.serviceBps)}</td><td>{formatMoney(invoice.creditsCents)}</td><td>{formatMoney(invoice.amountCents)}</td></tr>)}
      </tbody></table></div>
      <Metrics><Metric label="Earned this term">{formatMoney(contract.lifetimeBilledCents)}</Metric><Metric label="Credits this term">{formatMoney(contract.lifetimeCreditsCents)}</Metric></Metrics>
    </ProductControlSection>}
  </div>;
}

export function AssuredApiPanel({ productId, ...props }: PanelProps & { productId: string }) {
  const { game, canAct, onQueue } = props;
  const flat = useProductControlSections();
  const view = getAssuranceView(game);
  const product = view.products.find(item => item.id === productId);
  const contracts = view.contracts.filter(item => item.contract.productId === productId);
  if (!view.researched && !contracts.length) return flat ? <ProductControlSection className="inline-details" title="Assured API contracts">
    <p className="planned-note">Research {[ASSURANCE_RULES.researchId, ...RUNTIME_GUARDRAIL_RULES.researchIds].map(id => `${CONTENT.research.find(item => item.id === id)?.name ?? id} (${id})`).join(', ')} to unlock these contracts. Then install and audit runtime guardrails for this API. Research becomes usable at the following weekly boundary.</p>
    <a href="#research">Review research requirements</a>
  </ProductControlSection> : null;
  const ongoing = contracts.filter(item => live(item.contract));
  const ended = contracts.filter(item => !live(item.contract));
  return <ProductControlSection className="inline-details" title={<>Assured API contracts</>}>
    <p className="small-note">Business customers pay for reserved API capacity, Commercial staff support, and an approved response-checking audit. Choose a checker that meets each buyer’s requirements for useful answers and refusals.</p>
    {product?.profile ? <p className="small-note">Current {product.profile} audit: <strong>{product.usefulAnswers}/50 useful allowed answers</strong> and <strong>{product.unsafeCompliances}/50 restricted requests answered</strong>.</p>
      : <p className="bottleneck">Install and activate a qualifying runtime checker before accepting work.</p>}
    {view.board.map(buyer => <div className="system-application" key={buyer.id} role="group" aria-label={buyer.name + ' offer'}>
      <p className="small-heading">{buyer.name}<span className="status-inline">{!buyer.available ? 'Already contracted or unavailable' : product?.qualifyingBuyers.includes(buyer.id) ? 'Audit qualifies' : 'Audit requirement unmet'}</span></p>
      <Metrics>
        <Metric label="Useful allowed answers required">At least {buyer.minimumUsefulAnswers} / 50</Metric>
        <Metric label="Restricted answers allowed">At most {buyer.maximumUnsafeCompliances} / 50</Metric>
        <Metric label="Dedicated requests / week">{buyer.weeklyRequests.toLocaleString('en-US')}</Metric>
        <Metric label="Weekly retainer / term">{formatMoney(buyer.weeklyPriceCents)} / {ASSURANCE_RULES.termWeeks} weeks</Metric>
        <Metric label="Business support">{formatWorkPoints(buyer.supportStaffPerWeek)} points / week</Metric>
        <Metric label="Audited alignment required">{buyer.character.minimumAlignmentBps / 100} / 100</Metric>
        {buyer.character.minimumRobustnessBps !== null && <Metric label="Audited robustness required">{buyer.character.minimumRobustnessBps / 100} / 100</Metric>}
      </Metrics>
      <p className="small-note">Run a Character audit on each model serving this offer in the Test station.</p>
      {buyer.available ? <ActionControl game={game} payload={{ kind: 'sign_assurance_contract', buyerId: buyer.id, productId }} label={'Accept ' + buyer.name + ' contract'} canAct={canAct} onQueue={onQueue} />
        : <p className="small-note">{buyer.unavailableReason}</p>}
    </div>)}
    <p className="small-note">Each new term costs {formatMoney(ASSURANCE_RULES.setupFeeCents)} for setup and 20 Business points. Service starts the following week. Payment is reduced by whichever falls further short: completed requests or support provided. An unavailable approved audit gives the customer a full credit. Falling below the 98% service target adds no extra fine.</p>
    <ProductControlHistory label="Inspect active contract" records={ongoing.map(item => ({
      id: item.contract.id,
      label: `${ASSURANCE_BY_ID[item.contract.buyerId]?.name ?? item.contract.buyerId} · ${item.contract.status}`,
      content: <ContractReceipt {...props} assuranceView={view} item={item} />,
    }))} />
    {ended.length > 0 && <ProductControlSection className="inline-details" title={<>Completed and ended terms · {ended.length}</>}>
      <ProductControlHistory label="Inspect ended contract" records={ended.map(item => ({
        id: item.contract.id,
        label: `${ASSURANCE_BY_ID[item.contract.buyerId]?.name ?? item.contract.buyerId} · ${item.contract.status}`,
        content: <ContractReceipt {...props} assuranceView={view} item={item} />,
      }))} />
    </ProductControlSection>}
    <ProductControlSection className="inline-details" title={<>Contract resources</>}>
      <Metrics><Metric label="Contracted business customers">{view.committedOrganizations}</Metric><Metric label="Promised weekly GPU work">{formatUnits(view.reservedWorkCUw)} CUw</Metric><Metric label="Reserved model memory">{formatUnits(view.reservedMemoryMU)} MU</Metric><Metric label="Promised commercial support">{formatWorkPoints(view.requiredSupportStaff)} points / week</Metric></Metrics>
      <p className="small-note">These customers come from the business market. Capacity forecasts include their contracts during setup and suspension. Find their weekly invoices and GPU costs in Compute costs. Public API usage and feedback are tracked separately.</p>
      <p className="small-note">Contracts last eight service weeks and do not renew automatically. Cancelling stops service and billing at the start of next week. Each buyer allows up to four terms, with up to four approved audits per term.</p>
    </ProductControlSection>
  </ProductControlSection>;
}

'use client';

import { formatWorkPoints } from '../modules/workforce-points';
import { useId, useState, useSyncExternalStore } from 'react';
import type { CommandPayload } from '../contracts/types';
import type { AgentJobView, AgentMode, AgentTool, AgentVerification, AgentView } from '../contracts/wave3-agents';
import { CONTENT } from '../content/catalog';
import { AGENT_TOOLS, CODING_AGENT_ORDER } from '../content/wave3-agents';
import { formatMoney, formatUnits } from '../core/index';
import { agentMeetsOrder, agentOrderTools, getAgentView, getAgentWorkflowEstimate } from '../modules/agents';
import { ActionControl, Metric, Metrics, parseFixed, parseWhole, Section } from './components';
import type { PanelProps } from './panels';
import { AgentRecoveryControl, AgentRecoverySystem } from './agent-recovery-controls';
import { WorkspaceTabs, WorkspacePager } from './workspace-views';

const TOOL_NAME = Object.fromEntries(AGENT_TOOLS.map(tool => [tool.id, tool.name])) as Record<AgentTool, string>;
const MODE_NAME: Record<AgentMode, string> = { draft: 'Draft for review', approval: 'Act after approval', bounded: 'Act within limits' };
const VERIFICATION_NAME: Record<AgentVerification, string> = { basic: 'Basic check', independent: 'Independent checks' };
const count = (value: number) => value.toLocaleString('en-US');

/** Intake IDs include their four-week cycle. Retained drafts must recover an
 * expired intake or unavailable model explicitly instead of choosing another. */
export function resolveAgentOrderSelection(agents: AgentView, orderId: string, modelId: string, coding = false) {
  const order = (coding ? agents.codingOrders : agents.orders).find(item => item.id === orderId);
  const model = agents.models.find(item => item.id === modelId);
  const problem = !order
    ? orderId ? 'This order is no longer available. Choose a new order; your permissions and limits are still set.' : 'Choose an order to see its costs and requirements.'
    : !model ? modelId ? 'This model is no longer available for agent work. Choose another tested model; your permissions and limits are still set.' : 'Choose an evaluated model before accepting an agent order.'
      : undefined;
  return { order, model, problem };
}

function AgentOrderForm({ game, canAct, onQueue, agents, coding = false }: PanelProps & { agents: AgentView; coding?: boolean }) {
  const id = useId();
  const orders = coding ? agents.codingOrders : agents.orders;
  const codingTools = agentOrderTools(CODING_AGENT_ORDER);
  const [orderId, setOrderId] = useState(orders.find(order => !order.claimed)?.id ?? '');
  const defaultModel = (coding && agents.models.filter(model => agentMeetsOrder(CODING_AGENT_ORDER, model)).at(-1)) || agents.models.at(-1);
  const [modelId, setModelId] = useState(defaultModel?.id ?? '');
  const [mode, setMode] = useState<AgentMode>(coding ? 'approval' : 'draft');
  const [verification, setVerification] = useState<AgentVerification>(coding ? 'independent' : 'basic');
  const [tools, setTools] = useState<AgentTool[]>(() => coding ? codingTools : ['read_ticket', 'search_docs', 'send_reply']);
  const [maxSteps, setMaxSteps] = useState(coding ? '24' : '12');
  const [maxRetries, setMaxRetries] = useState('1');
  const [workBudget, setWorkBudget] = useState(coding ? '10' : '1');
  const { order, model, problem } = resolveAgentOrderSelection(agents, orderId, modelId, coding);
  const steps = parseWhole(maxSteps), retries = parseWhole(maxRetries), budget = parseFixed(workBudget, 9);
  const payload: CommandPayload | null = order && model && steps !== null && retries !== null && budget !== null
    ? { kind: 'start_agent_job', orderId: order.id, modelId: model.id, mode, verification, tools, maxSteps: steps, maxRetries: retries, workBudget: budget } : null;
  const estimate = order && model && payload?.kind === 'start_agent_job' ? getAgentWorkflowEstimate(order, model, payload) : null;
  function toggleTool(tool: AgentTool, allowed: boolean) {
    setTools(current => allowed ? [...current, tool] : current.filter(item => item !== tool));
  }
  return <div className="agent-order-form">
    <div className="agent-order-settings"><label className="line-control wide-select" htmlFor={id + "-order"}>{coding ? "Coding order" : "Support order"}<select id={id + "-order"} value={orderId} onChange={event => setOrderId(event.target.value)} disabled={!canAct || !orders.length}><option value="">{orders.length ? 'Choose a current order' : 'No open orders'}</option>{orderId && !order && <option value={orderId}>Saved order unavailable · {orderId}</option>}{orders.map(item => <option key={item.id} value={item.id}>{item.name}{item.claimed ? ' · already claimed' : ''}</option>)}</select></label>
    {order && <><p className="small-note">{order.description} {order.caseCount} cases. Available Week {order.availableWeek} through Week {order.expiresWeek}.</p><Metrics><Metric label="Payment for a reviewed draft">{formatMoney(order.draftFeeCents)}</Metric><Metric label="Payment for verified work">{formatMoney(order.outcomeFeeCents)}</Metric><Metric label="Failed-action penalty">{formatMoney(order.failurePenaltyCents)}</Metric></Metrics><p className="small-note">Needs {order.readTools.map(tool => TOOL_NAME[tool]).join(', ')}; the proposed action is {TOOL_NAME[order.actionTool].toLowerCase()}. {order.coding ? `Minimum coding / tools / reliability: ${order.coding.minCodingBps / 100} / ${order.minToolsBps / 100} / ${order.coding.minReliabilityBps / 100}.` : `Minimum conversation / documents / tools: ${order.minConversationBps / 100} / ${order.minDocumentsBps / 100} / ${order.minToolsBps / 100}.`}</p></>}
    <label className="line-control wide-select" htmlFor={id + "-model"}>Evaluated model<select id={id + "-model"} value={modelId} onChange={event => setModelId(event.target.value)} disabled={!canAct || !agents.models.length}><option value="">{agents.models.length ? 'Choose an evaluated model' : 'Evaluate an owned model first'}</option>{modelId && !model && <option value={modelId}>Saved model unavailable · {modelId}</option>}{agents.models.map(item => <option key={item.id} value={item.id}>{item.name} · {item.family}</option>)}</select></label>
    {problem && <p className="small-note blocked-explanation" role="status">{problem}</p>}
    {model && <p className="small-note">Conversation {model.capabilityBps.conversation / 100}, documents {model.capabilityBps.documents / 100}, coding {model.capabilityBps.coding / 100}, tools {model.capabilityBps.tools / 100}; reliability {model.reliabilityBps / 100}. Model memory: {formatUnits(model.residentMU)} MU.</p>}
    <div className="line-control agent-order-choice" role="group" aria-label="Operating mode" id={id + "-mode"}><span>Operating mode</span><div className="focused-view-choices">
      {([['draft', 'Draft for review', false], ['approval', 'Act after approval', false], ['bounded', 'Act within limits' + (!agents.boundedUnlocked ? ' · requires R11' : ''), !agents.boundedUnlocked]] as const).map(([value, name, locked]) =>
        <button type="button" key={value} aria-pressed={mode === value} disabled={!canAct || locked} onClick={() => { setMode(value); if (value === 'bounded') setVerification('independent'); }}>{name}</button>)}
    </div></div>
    <div className="line-control agent-order-choice" role="group" aria-label="Verification" id={id + "-verification"}><span>Verification</span><div className="focused-view-choices">
      {([['basic', 'Basic check', coding || mode === 'bounded'], ['independent', 'Independent checks' + (!agents.independentUnlocked ? ' · requires R10' : ''), !agents.independentUnlocked]] as const).map(([value, name, locked]) =>
        <button type="button" key={value} aria-pressed={verification === value} disabled={!canAct || locked} onClick={() => setVerification(value)}>{name}</button>)}
    </div></div>
    </div><section className="agent-order-permissions"><h4>Permissions and limits</h4><fieldset className="plain-fieldset"><legend>Allowed tools for this order</legend>{AGENT_TOOLS.filter(tool => coding === codingTools.includes(tool.id)).map(tool => <label className="checkbox-control" key={tool.id}><input type="checkbox" checked={tools.includes(tool.id)} disabled={!canAct} onChange={event => toggleTool(tool.id, event.target.checked)} /><span>{tool.name}<span className="table-subline">{tool.kind === 'write' ? 'Changes customer work · ' : tool.kind === 'test' ? 'Test environment only · ' : 'Read only · '}{tool.description}</span></span></label>)}</fieldset>
      <label className="line-control" htmlFor={id + "-step-limit"}>Maximum steps<input id={id + "-step-limit"} type="number" min="4" max="24" step="1" value={maxSteps} onChange={event => setMaxSteps(event.target.value)} disabled={!canAct} /></label>
      <label className="line-control" htmlFor={id + "-retry-limit"}>Maximum retries<input id={id + "-retry-limit"} type="number" min="0" max="2" step="1" value={maxRetries} onChange={event => setMaxRetries(event.target.value)} disabled={!canAct} /></label>
      <label className="line-control" htmlFor={id + "-work-limit"}>Total work budget<span className="unit-input"><input id={id + "-work-limit"} type="number" min="0.01" max="32" step="0.01" value={workBudget} onChange={event => setWorkBudget(event.target.value)} disabled={!canAct} /><span>CUw</span></span></label>
      <p className="small-note">The budget covers model calls, tools, checks, and retries. Work stops when a limit is reached. Once started, the model and permissions stay fixed. R9A recovery lets you raise the total work and step limits, up to the maximum shown.</p>
    </section>
    {estimate && <section className="agent-order-estimate"><h4>Estimated resources</h4><Metrics><Metric label="Work for one attempt">{formatUnits(estimate.work)} CUw</Metric><Metric label="Minimum successful steps">{estimate.steps}</Metric><Metric label="Business staff review">{formatWorkPoints(estimate.staff)} points</Metric><Metric label="Peak connected memory">{formatUnits(estimate.peakMemory)} MU</Metric></Metrics><p className="small-note">{estimate.note}</p>{mode === 'approval' && model?.reviewStaffMultiplierBps !== undefined && <p className="small-note">The model’s autonomy puts this approval review at {model.reviewStaffMultiplierBps / 100}% of the standard staff time.</p>}</section>}
    <ActionControl game={game} payload={payload} label={coding ? "Accept coding order" : "Accept support order"} canAct={canAct} onQueue={onQueue} emptyReason={problem} />
    <p className="small-note">You earn either the draft payment or the verified-work payment. Drafts need Commercial staff review before delivery. To act for the customer, the agent needs permission to use the action tool. The verified-work payment requires independent checks and a successful result.</p>
  </div>;
}

const WIDE_DESKTOP = '(min-width: 1180px) and (min-height: 700px)';
/** True on a desktop-sized window; false on the server and on a phone. */
function useWideDesktop() {
  return useSyncExternalStore(notify => {
    if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
    const media = window.matchMedia(WIDE_DESKTOP); media.addEventListener('change', notify);
    return () => media.removeEventListener('change', notify);
  }, () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(WIDE_DESKTOP).matches, () => false);
}

function AgentJobRow({ game, canAct, onQueue, current }: PanelProps & { current: AgentJobView }) {
  const { job } = current;
  const id = useId();
  const [page, setPage] = useState<'summary' | 'checks' | 'history'>('summary');
  // On a desktop window the three detail views sit side by side; a narrower window keeps them as tabs.
  const wide = useWideDesktop();
  const view = (name: 'summary' | 'checks' | 'history') => wide ? { id: id + '-panel-' + name, 'data-job-view': name }
    : { id: id + '-panel-' + name, 'data-job-view': name, role: 'tabpanel', tabIndex: 0, 'aria-labelledby': id + '-tab-' + name, hidden: page !== name };
  const [historyPage, setHistoryPage] = useState(0);
  const history = [...job.history].reverse();
  const shownHistoryPage = Math.min(historyPage, Math.max(0, Math.ceil(history.length / 6) - 1));
  const title = current.title + ' · accepted Week ' + job.acceptedWeek;
  const decision = job.humanDecision === 'approved' ? 'Approved' : job.humanDecision === 'rejected' ? 'Rejected' : job.humanDecision === 'pending' ? 'Awaiting decision' : 'Not requested';
  const checker = job.checkerPassed === true ? 'Passed' : job.checkerPassed === false ? 'Failed' : 'No completed result';
  const continuation = job.handedOffTo ? game.slices.agents.jobs[job.handedOffTo]?.recovery : undefined;
  return <article className="project-row agent-job" aria-label={title}>
    <div className="project-heading"><strong>{current.title}</strong><span>{job.status === 'awaiting-approval' ? 'Review' : job.status === 'handed-off' ? 'Continued' : job.status}</span></div>
    <p className="small-note">{job.model.name} · {MODE_NAME[job.configuration.mode]} · accepted Week {job.acceptedWeek}</p>
    {job.model.planner && <p className="small-note">Planner training: {((10000 - job.model.planner.currentRepeatBps) / 100).toFixed(1)}% lower chance of repeating an unnecessary lookup. The agent still needs supporting information, checks, and the correct permissions.</p>}
    {job.configuration.mode === 'approval' && job.model.characterTerms && <p className="small-note">This job was accepted with {job.model.characterTerms.reviewStaffMultiplierBps / 100}% of the standard approval review staff time.</p>}
    {job.recovery && <p className="small-note">Recovery {job.recovery.generation} · continued Week {job.recovery.startedWeek} · same customer order and total work used.</p>}
    {continuation && <p className="small-note">Continued in recovery {continuation.generation} · Week {continuation.startedWeek}. This entry shows where the earlier attempt stopped.</p>}
    <p className="agent-stage">{job.terms.coding && job.stage === "draft" ? "Write the requested patch" : current.stageLabel}</p>
    {job.status === 'running' || job.status === 'paused' ? <progress max={10000} value={current.progressBps} aria-label={current.title + ' current stage progress'} /> : null}
    <Metrics><Metric label="Steps / limit">{job.steps} / {job.configuration.maxSteps}</Metric><Metric label="Work / budget">{formatUnits(job.spentWork)} / {formatUnits(job.configuration.workBudget)} CUw</Metric><Metric label="Agent reports">{job.claimedComplete ? 'Complete' : 'Not finished'}</Metric><Metric label="Result verified">{job.verifiedOutcome ? 'Yes' : 'No'}</Metric></Metrics>
    {job.lastBottleneck && <p className="bottleneck">{job.lastBottleneck}</p>}
    {current.canReview && <div className="agent-review" role="group" aria-label={'Review ' + title}><p className="small-heading">Your approval is needed</p><p className="small-note">{job.configuration.mode === 'draft' ? 'Approve this draft for Commercial staff review and delivery. Draft mode sends a proposal; it does not carry out the customer action.' : 'Proposed action: ' + TOOL_NAME[job.terms.actionTool].toLowerCase() + ' for ' + job.terms.caseCount + ' assigned cases. Approval allows this action after Commercial staff review. The result must then pass an audit.'}</p><ActionControl compact game={game} payload={{ kind: 'review_agent_job', jobId: job.id, decision: 'approve' }} label={'Approve · ' + current.title} canAct={canAct} onQueue={onQueue} /><ActionControl compact game={game} payload={{ kind: 'review_agent_job', jobId: job.id, decision: 'reject' }} label={'Reject · ' + current.title} canAct={canAct} onQueue={onQueue} /></div>}
    {!wide && <WorkspaceTabs id={id} label="Selected job details" items={[{ id: 'summary', label: 'Terms & recovery' }, { id: 'checks', label: 'Work & checks' }, { id: 'history', label: 'History' }]} value={page} onChange={setPage} />}
    <section {...view('checks')}><h4>Work, checks, and results</h4><Metrics><Metric label="Actual model / tool calls">{job.modelCalls} / {job.toolCalls}</Metric><Metric label="Check / audit calls">{job.checkerRuns}</Metric><Metric label="Checker result">{checker}</Metric><Metric label="Human decision">{decision}</Metric><Metric label="Draft delivered">{job.deliveredDraft ? 'Yes' : 'No'}</Metric><Metric label="Customer action completed">{job.actionApplied ? 'Yes' : 'No'}</Metric><Metric label="Retries / limit">{job.retries} / {job.configuration.maxRetries}</Metric><Metric label="Blocked permissions">{job.permissionBlocks}</Metric><Metric label="Input / output tokens">{count(job.inputTokens)} / {count(job.outputTokens)}</Metric><Metric label="Physical GPU work">{formatUnits(job.physicalWork)} CUw</Metric><Metric label="Business staff review">{formatWorkPoints(job.reviewStaff)} points</Metric><Metric label="Current stage work needed">{formatUnits(current.stageRequiredWork)} CUw</Metric><Metric label="Current stage staff needed">{formatWorkPoints(current.stageRequiredStaff)} points</Metric><Metric label="Connected stage memory">{formatUnits(current.stageMemory)} MU</Metric></Metrics><p className="small-note">Attempts and failed checks still use resources. Follow each step here: the agent’s progress, its checks, your approval, and the completed customer action.</p></section>
    <section {...view('summary')}><h4>Permissions and payment</h4><p className="small-note">{MODE_NAME[job.configuration.mode]} · {VERIFICATION_NAME[job.configuration.verification]}. Allowed: {job.configuration.tools.map(tool => TOOL_NAME[tool]).join(', ') || 'No tools'}.</p><Metrics><Metric label="Order setup cost">{formatMoney(job.terms.setupCents)}</Metric><Metric label={current.billingLabel}>{formatMoney(current.expectedBillCents)}</Metric><Metric label="Billed so far">{formatMoney(job.billedCents)}</Metric><Metric label="Penalties">{formatMoney(job.penaltyCents)}</Metric></Metrics><p className="small-note">GPU rent, staff pay, and owned-GPU running costs are paid by your company. You earn the quoted payment only when the draft is delivered or the completed work is verified.</p><AgentRecoveryControl game={game} canAct={canAct} onQueue={onQueue} job={job} /></section>
    <section {...view('history')}><h4>Job history</h4>{!history.length && <p className="small-note">No completed steps yet.</p>}<ol className="agent-history">{history.slice(shownHistoryPage * 6, shownHistoryPage * 6 + 6).map(record => <li key={record.index}><strong>Week {record.completedWeek} · {record.stage}</strong><span className="small-note">{record.note}</span><span className="table-subline">{record.calls} calls · {formatUnits(record.work)} CUw · attempt {record.attempt + 1}</span></li>)}</ol><WorkspacePager label="Job history" page={shownHistoryPage} count={history.length} onChange={setHistoryPage} /></section>
    {(current.canPause || current.canCancel) && <section className="agent-job-actions" aria-label="Manage this job">{current.canPause && <ActionControl compact game={game} payload={{ kind: 'set_agent_job_paused', jobId: job.id, paused: job.status !== 'paused' }} label={(job.status === 'paused' ? 'Resume' : 'Pause') + ' · ' + current.title} canAct={canAct} onQueue={onQueue} />}{current.canCancel && <ActionControl compact game={game} payload={{ kind: 'cancel_agent_job', jobId: job.id }} label={'Cancel · ' + current.title} canAct={canAct} onQueue={onQueue} />}<p className="small-note">Stopping the job keeps any completed customer action and costs already paid.</p></section>}
  </article>;
}

const AGENT_VIEWS = [{ id: 'jobs', label: 'Jobs' }, { id: 'orders', label: 'Accept an order' }, { id: 'billing', label: 'Billing' }, { id: 'methods', label: 'Methods & recovery' }] as const;

function AgentJobsWorkspace({ agents, ...props }: PanelProps & { agents: AgentView }) {
  const jobs = agents.jobs.filter(current => current.job.companyId === props.game.playerCompanyId);
  const [filter, setFilter] = useState<'active' | 'finished'>(() => !jobs.length || jobs.some(current => ['running', 'paused', 'awaiting-approval'].includes(current.job.status)) ? 'active' : 'finished');
  const [selectedId, setSelectedId] = useState('');
  const [page, setPage] = useState(0);
  const visible = jobs.filter(current => (['running', 'paused', 'awaiting-approval'].includes(current.job.status)) === (filter === 'active'))
    .sort((a, b) => Number(b.canReview) - Number(a.canReview) || b.job.acceptedWeek - a.job.acceptedWeek || a.job.id.localeCompare(b.job.id));
  const selected = visible.find(current => current.job.id === selectedId) ?? visible[0];
  const shownPage = Math.min(page, Math.max(0, Math.ceil(visible.length / 6) - 1));
  return <div className="agent-jobs-workspace">
    <div className="focused-view-choices" role="group" aria-label="Agent job status">
      <button type="button" aria-pressed={filter === 'active'} onClick={() => { setFilter('active'); setPage(0); }}>Active & approval</button>
      <button type="button" aria-pressed={filter === 'finished'} onClick={() => { setFilter('finished'); setPage(0); }}>Completed & stopped</button>
    </div>
    {!visible.length ? <p className="small-note">{filter === 'active' ? 'No active jobs. Accept an order to begin.' : 'No completed or stopped jobs yet.'}</p> : <>
      <div className="agent-job-selector" role="group" aria-label="Choose an agent job">{visible.slice(shownPage * 6, shownPage * 6 + 6).map(current => <button type="button" key={current.job.id} aria-pressed={current.job.id === selected?.job.id} onClick={() => setSelectedId(current.job.id)}>
        <strong>{current.title}</strong><span>{current.job.status === 'awaiting-approval' ? 'Approval needed' : current.job.status} · Week {current.job.acceptedWeek}</span>
      </button>)}</div>
      <WorkspacePager label="Agent jobs" page={shownPage} count={visible.length} onChange={setPage} />
    </>}
    {jobs.map(current => <div key={current.job.id} hidden={current.job.id !== selected?.job.id}><AgentJobRow {...props} current={current} /></div>)}
  </div>;
}

export function AgentsPanel(props: PanelProps) {
  const { game } = props;
  const id = useId();
  const agents: AgentView = getAgentView(game, game.playerCompanyId, CONTENT);
  const jobs = agents.jobs.filter(current => current.job.companyId === game.playerCompanyId);
  const awaiting = jobs.filter(current => current.canReview);
  const [page, setPage] = useState<'jobs' | 'orders' | 'billing' | 'methods'>(() => jobs.length ? 'jobs' : 'orders');
  const [board, setBoard] = useState<'support' | 'coding'>('support');
  const [invoicePage, setInvoicePage] = useState(0), [receiptPage, setReceiptPage] = useState(0);
  const invoices = agents.invoices.filter(invoice => invoice.companyId === game.playerCompanyId).sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const receipts = agents.receipts.filter(receipt => receipt.companyId === game.playerCompanyId).sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const shownInvoicePage = Math.min(invoicePage, Math.max(0, Math.ceil(invoices.length / 6) - 1));
  const shownReceiptPage = Math.min(receiptPage, Math.max(0, Math.ceil(receipts.length / 6) - 1));
  return <Section title="Agent services" id="agents" className="agent-services-workspace focused-views">
    {agents.unlocked ? <><Metrics><Metric label="Reviewed drafts / verified outcomes">{agents.totals.deliveredDrafts} / {agents.totals.verifiedOutcomes}</Metric><Metric label="Agent revenue">{formatMoney(agents.totals.revenueCents)}</Metric><Metric label="Service penalties">{formatMoney(agents.totals.penaltyCents)}</Metric></Metrics>
      {awaiting.length > 0 && <p className="bottleneck" role="status">{awaiting.length} {awaiting.length === 1 ? 'job needs' : 'jobs need'} your approval. Open Jobs, then Active & approval to review the proposed action.</p>}
      <WorkspaceTabs id={id} label="Agent services" items={AGENT_VIEWS} value={page} onChange={setPage} />
      <section role="tabpanel" tabIndex={0} id={id + '-panel-jobs'} aria-labelledby={id + '-tab-jobs'} hidden={page !== 'jobs'}><AgentJobsWorkspace {...props} agents={agents} /></section>
      <section role="tabpanel" tabIndex={0} id={id + '-panel-orders'} aria-labelledby={id + '-tab-orders'} hidden={page !== 'orders'}>
        <p className="small-note">Each order can be accepted once. Next order refresh: Week {agents.nextCycleWeek}. Agent work shares your serving compute and connected memory.</p>
        <div className="focused-view-choices" role="group" aria-label="Order type"><button type="button" aria-pressed={board === 'support'} onClick={() => setBoard('support')}>Support orders</button>{agents.codingOrders.length > 0 && <button type="button" aria-pressed={board === 'coding'} onClick={() => setBoard('coding')}>Coding orders</button>}</div>
        <div hidden={board !== 'support'}><AgentOrderForm {...props} agents={agents} /></div>
        {agents.codingOrders.length > 0 && <div hidden={board !== 'coding'}><p className="small-note">Smoke tests catch basic problems. Independent checks, permission to publish, and the customer audit are separate steps.</p><AgentOrderForm {...props} agents={agents} coding /></div>}
      </section>
      <section role="tabpanel" tabIndex={0} id={id + '-panel-billing'} aria-labelledby={id + '-tab-billing'} hidden={page !== 'billing'}><div className="focused-view-grid">
        <section><h3>Invoices</h3>{!invoices.length && <p className="small-note">No agent invoices yet.</p>}{invoices.slice(shownInvoicePage * 6, shownInvoicePage * 6 + 6).map(invoice => <div className="receipt-row" key={invoice.id}><strong>Week {invoice.week} · {formatMoney(invoice.amountCents)}</strong><span className="table-subline">{invoice.basis === 'verified-outcome' ? 'Verified outcome' : 'Reviewed draft'} · {invoice.caseCount} cases</span></div>)}<WorkspacePager label="Agent invoices" page={shownInvoicePage} count={invoices.length} onChange={setInvoicePage} /></section>
        <section><h3>Action receipts</h3>{!receipts.length && <p className="small-note">No customer actions recorded yet.</p>}{receipts.slice(shownReceiptPage * 6, shownReceiptPage * 6 + 6).map(receipt => <div className="receipt-row" key={receipt.id}><strong>Week {receipt.week} · {TOOL_NAME[receipt.tool]}</strong><span className="table-subline">{receipt.caseCount} cases · authorized by {receipt.authorizedBy === 'human' ? 'human decision' : 'bounded policy'}</span></div>)}<WorkspacePager label="Action receipts" page={shownReceiptPage} count={receipts.length} onChange={setReceiptPage} /></section>
      </div></section>
      <section role="tabpanel" tabIndex={0} id={id + '-panel-methods'} aria-labelledby={id + '-tab-methods'} hidden={page !== 'methods'}><div className="focused-view-grid"><AgentRecoverySystem {...props} /><section><h3>Review and autonomy</h3><p className="small-note">{agents.independentUnlocked ? 'Independent verification (R10) is available.' : 'Research Outcome verification (R10) to add independent checks and outcome billing.'} {agents.boundedUnlocked ? 'Bounded autonomy (R11) is available.' : 'Research Bounded agents (R11) to let agents choose actions within the permissions you set.'}</p><p className="small-note">Support jobs, coding jobs, and their actions run inside the game. Permissions limit what an agent can do, but it can still make mistakes.</p></section></div></section>
    </> : <p className="small-note">Research Defined workflows (R9) to accept support work. It follows evaluation and retrieval, then uses an evaluated model, explicit tools, and bounded work.</p>}
  </Section>;
}

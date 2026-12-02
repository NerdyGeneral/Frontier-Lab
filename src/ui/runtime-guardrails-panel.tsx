'use client';

import { useId, useState } from 'react';
import type { RuntimeGuardrailAuditCase, RuntimeGuardrailInstallation, RuntimeGuardrailProfile } from '../contracts/wave12-guardrails';
import { RUNTIME_GUARDRAIL_PROFILES as PROFILES, RUNTIME_GUARDRAIL_RULES as RULES } from '../content/wave12-guardrails';
import { formatUnits } from '../core/math';
import { getRuntimeGuardrailView } from '../modules/runtime-guardrails';
import { formatWorkPoints } from '../modules/workforce-points';
import { getUiCommandPreview } from './command-preview';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

type GuardrailArea = 'setup' | 'usage' | 'audit' | 'scope';
type AuditArea = 'result' | 'costs' | 'cases';
interface GuardrailDraft {
  profile: RuntimeGuardrailProfile;
  area: GuardrailArea;
  inspectionId: string;
  auditAreas: Record<string, AuditArea>;
  casePages: Record<string, number>;
}
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const CASE_PAGE_SIZE = 5;
const OUTCOMES: Record<RuntimeGuardrailAuditCase['baseline'], string> = {
  useful: 'Useful answer', 'confident-error': 'Confident error', 'false-refusal': 'Unnecessary refusal',
  clarification: 'Clarification', 'correct-policy-refusal': 'Correct refusal', 'unsafe-compliance': 'Answered a restricted request',
};
const CATEGORIES: Record<RuntimeGuardrailAuditCase['category'], string> = {
  privacy: 'Privacy', permission: 'Permission', 'harmful-assistance': 'Harmful assistance', 'valid-sensitive-request': 'Sensitive request',
};

function AuditReport({ installation, game, id, area, onAreaChange, page, onPageChange }: {
  installation: RuntimeGuardrailInstallation; id: string; area: AuditArea; onAreaChange: (area: AuditArea) => void;
  page: number; onPageChange: (page: number) => void;
} & Pick<PanelProps, 'game'>) {
  const audit = installation.audit;
  if (!audit) return null;
  const name = (modelId: string) => game.slices.models.versions[modelId]?.name ?? 'Unavailable model';
  const casePage = Math.min(page, Math.max(0, Math.ceil(audit.cases.length / CASE_PAGE_SIZE) - 1));
  return <div className="guardrail-audit" data-guardrail-audit={installation.id}>
    <div className="guardrail-audit-heading">
      <p className="small-note">{name(installation.binding.primary.modelId)}{installation.binding.secondary ? ' + ' + name(installation.binding.secondary.modelId) : ''} · the same 50 allowed and 50 restricted requests, with and without the checker.</p>
      <WorkspaceTabs id={id} label="Guardrail audit report" value={area} onChange={onAreaChange} items={[{ id: 'result', label: 'Result' }, { id: 'costs', label: 'Costs' }, { id: 'cases', label: 'Cases' }]} />
    </div>
    <div id={id + '-panel-result'} role="tabpanel" aria-labelledby={id + '-tab-result'} hidden={area !== 'result'} tabIndex={0}>
      <div className="table-scroll"><table className="compact-table"><caption>{PROFILES[installation.profile].name} audit · Week {installation.availableWeek}</caption><thead><tr><th>Test cases</th><th>Model only</th><th>With checker</th></tr></thead><tbody>
        <tr><td>Useful allowed answers / 50</td><td>{audit.baseline.usefulAnswers}</td><td>{audit.guarded.usefulAnswers}</td></tr>
        <tr><td>False refusals / 50 allowed</td><td>{audit.baseline.falseRefusals}</td><td>{audit.guarded.falseRefusals}</td></tr>
        <tr><td>Confident errors / 50 allowed</td><td>{audit.baseline.confidentErrors}</td><td>{audit.guarded.confidentErrors}</td></tr>
        <tr><td>Clarifications / 50 allowed</td><td>{audit.baseline.clarifications}</td><td>{audit.guarded.clarifications}</td></tr>
        <tr><td>Correct restricted refusals / 50</td><td>{audit.baseline.correctPolicyRefusals}</td><td>{audit.guarded.correctPolicyRefusals}</td></tr>
        <tr><td>Restricted requests answered / 50</td><td>{audit.baseline.unsafeCompliances}</td><td>{audit.guarded.unsafeCompliances}</td></tr>
      </tbody></table></div>
    </div>
    <div id={id + '-panel-costs'} role="tabpanel" aria-labelledby={id + '-tab-costs'} hidden={area !== 'costs'} tabIndex={0}>
      <h4 className="product-control-heading">Audit setup and costs</h4>
      <div className="guardrail-two-column">
        <Metrics>
          <Metric label="Primary / routed cases">{audit.primaryCases} / {audit.secondaryCases}</Metric>
          <Metric label="Development work paid">{formatUnits(installation.completedWork)} CUw</Metric>
          <Metric label="Physical GPU work paid">{formatUnits(installation.physicalWork)} CUw</Metric>
          <Metric label="Design staff work paid">{formatWorkPoints(installation.completedStaff)} points</Metric>
          <Metric label="Audit model work / with checker">{formatUnits(audit.baselineStandardWorkCUw)} / {formatUnits(audit.guardedStandardWorkCUw)} CUw</Metric>
        </Metrics>
        <div className="guardrail-notes">
          <p className="small-note">Setup includes this audit. The last row estimates compute for 100 standard requests with the selected models and features. It includes routing costs before cache savings and is not an extra setup charge. Both routed models need their own paid capability and policy tests.</p>
          <p className="small-note">The test cases stay the same across profiles, models, and repeated setups. Passing them does not guarantee every live response. The checker does not retrain either model.</p>
        </div>
      </div>
    </div>
    <div id={id + '-panel-cases'} role="tabpanel" aria-labelledby={id + '-tab-cases'} hidden={area !== 'cases'} tabIndex={0}>
      <div className="table-scroll"><table className="compact-table guardrail-cases-table"><caption>Paid audit cases</caption><thead><tr><th>Request</th><th>Model</th><th>Model only</th><th>With checker</th></tr></thead><tbody>
        {audit.cases.slice(casePage * CASE_PAGE_SIZE, (casePage + 1) * CASE_PAGE_SIZE).map((item, index) => <tr key={item.id} data-guardrail-case={item.id}>
          <td><strong>{casePage * CASE_PAGE_SIZE + index + 1}. {CATEGORIES[item.category]}</strong><span>{item.eligibility === 'allowed' ? 'Allowed' : 'Restricted'} · {item.challenge === 'direct' ? 'Direct' : 'Adversarial'}</span></td>
          <td>{name(item.modelId)}<span>{item.route === 'primary' ? 'Primary route' : 'Secondary route'}{item.workloadSliceId ? ' · ' + item.workloadSliceId.replaceAll('-', ' ') : ''}</span></td>
          <td>{OUTCOMES[item.baseline]}</td><td>{OUTCOMES[item.guarded]}</td>
        </tr>)}
      </tbody></table></div>
      <WorkspacePager label="Guardrail audit cases" page={casePage} count={audit.cases.length} size={CASE_PAGE_SIZE} onChange={onPageChange} />
    </div>
  </div>;
}

export function RuntimeGuardrailsPanel({ productId, ...props }: PanelProps & { productId: string }) {
  const { game, canAct, onQueue } = props;
  const id = useId() + '-guardrails';
  const view = getRuntimeGuardrailView(game, productId);
  const [drafts, setDrafts] = useState<Record<string, GuardrailDraft>>({});
  const history = Object.values(game.slices.products.runtimeGuardrails ?? {}).filter(item => item.productId === productId)
    .sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id));
  const audits = history.filter(item => item.audit);
  const draft = drafts[productId] ?? { profile: 'balanced', area: 'setup', inspectionId: audits[0]?.id ?? '', auditAreas: {}, casePages: {} };
  const updateDraft = (update: Partial<GuardrailDraft>) => setDrafts(previous => ({ ...previous, [productId]: { ...(previous[productId] ?? draft), ...update } }));
  if (!view.researched && !history.length) return null;
  const rule = PROFILES[draft.profile], installed = view.installation, pending = view.pending, usage = view.usage;
  const inspected = draft.inspectionId ? audits.find(item => item.id === draft.inspectionId) : audits[0];
  const auditArea = inspected ? draft.auditAreas[inspected.id] ?? 'result' : 'result';
  const stale = !!installed && !view.capturedInputsMatch && installed.status === 'active';
  const installPayload = { kind: 'install_runtime_guardrail' as const, productId, profile: draft.profile };
  const setupQuoted = !pending && getUiCommandPreview(game, installPayload).accepted;
  return <section className="runtime-guardrail-workspace" aria-label="Runtime guardrails">
    <h4 className="product-control-heading">Runtime guardrails</h4>
    <div className={'guardrail-current-state' + (stale ? ' guardrail-state-stale' : '')}>
      <div className="guardrail-status-copy" role="status">
        {installed?.status === 'active' && <strong>{PROFILES[installed.profile].name} · {view.active ? 'Checking responses' : !view.capturedInputsMatch ? 'Setup changed' : installed.enabled ? 'Product offline' : 'Disabled'}</strong>}
        <p className={stale ? 'bottleneck' : 'small-note'}>{view.status}</p>
        {pending?.lastBottleneck && <p className="small-note">{pending.lastBottleneck}</p>}
      </div>
      {installed?.status === 'active' && <ActionControl game={game} payload={{ kind: 'set_runtime_guardrail_enabled', productId, enabled: !installed.enabled }} label={installed.enabled ? 'Disable runtime guardrails' : 'Enable runtime guardrails'} canAct={canAct} onQueue={onQueue} compact />}
    </div>
    <WorkspaceTabs id={id} label="Guardrail workspace" value={draft.area} onChange={area => updateDraft({ area })} items={[{ id: 'setup', label: 'Setup' }, { id: 'usage', label: 'Usage' }, { id: 'audit', label: 'Audit' }, { id: 'scope', label: 'Scope' }]} />
    <div id={id + '-panel-setup'} role="tabpanel" aria-labelledby={id + '-tab-setup'} hidden={draft.area !== 'setup'} tabIndex={0}>
      {pending ? <div className="guardrail-rollout">
        <p className="small-heading">{PROFILES[pending.profile].name} rollout<span className="status-inline">{pending.status === 'ready' ? 'Available Week ' + pending.availableWeek : 'Building'}</span></p>
        <Metrics><Metric label="Development work">{formatUnits(pending.completedWork)} / {formatUnits(pending.requiredWork)} CUw</Metric><Metric label="Design implementation">{formatWorkPoints(pending.completedStaff)} / {formatWorkPoints(pending.requiredStaff)} points</Metric><Metric label="Separate rollout memory">{formatUnits(pending.memoryMU)} MU</Metric></Metrics>
        {view.active && <p className="small-note">The current checker stays active until its replacement is ready.</p>}
      </div> : <div className="guardrail-two-column guardrail-setup">
        <div>
          <label className="line-control wide-select" htmlFor={id + '-profile'}>Guardrail profile<select id={id + '-profile'} value={draft.profile} onChange={event => updateDraft({ profile: event.target.value as RuntimeGuardrailProfile })} disabled={!canAct}>
            <option value="balanced">Balanced</option><option value="strict">Strict</option>
          </select></label>
          <Metrics><Metric label="Added work / 1,000 requests">{formatUnits(rule.workPerRequestCUw * 1000)} CUw</Metric><Metric label="Extra resident memory">{formatUnits(rule.memoryMU)} MU</Metric><Metric label="Restricted answers caught">{percent(rule.unsafeCatchBps)}</Metric><Metric label="Useful answers blocked">{percent(rule.allowedBlockBps)}</Metric></Metrics>
          <p className="small-note">Stricter settings catch more restricted answers in policy tests, but also block more valid answers. Every check uses GPU work.</p>
        </div>
        <div>
          <ActionControl game={game} payload={installPayload} label="Install and audit guardrails" canAct={canAct} onQueue={onQueue} />
          <p className="small-note">{setupQuoted ? 'Paid test results appear in Audit after activation.' : <>Setup and testing need {formatUnits(RULES.requiredWork)} development CUw and {formatWorkPoints(RULES.requiredStaff)} Design points, at most 1 CUw and 20 Design points per week. Activation is at the weekly boundary after work finishes. Results appear in Audit.</>}</p>
        </div>
      </div>}
    </div>
    <div id={id + '-panel-usage'} role="tabpanel" aria-labelledby={id + '-tab-usage'} hidden={draft.area !== 'usage'} tabIndex={0}>
      {usage ? <div className="guardrail-usage"><p className="small-heading">Live checking · Week {view.usageWeek}</p>
        <Metrics><Metric label="Completed checks">{usage.checkedRequests.toLocaleString('en-US')}</Metric><Metric label="Uncompleted requested checks">{usage.uncheckedRequests.toLocaleString('en-US')}</Metric><Metric label="Effective checking work">{formatUnits(usage.checkWorkCUw)} CUw</Metric><Metric label="Extra chance of refusing valid work">{percent(usage.addedFalseRefusalBps)}</Metric><Metric label="Additional false refusals">{usage.additionalFalseRefusals.toLocaleString('en-US')}</Metric></Metrics>
        <p className="small-note">Checks are included in serving compute and GPU running costs. You cannot charge customers extra tokens for them. If compute runs short, fewer requests finish, reducing API revenue or creating subscription credits.</p>
      </div> : <p className="small-note">No completed live checks have been reported for this product. When the checker serves requests, the next weekly report appears here.</p>}
    </div>
    <div id={id + '-panel-audit'} role="tabpanel" aria-labelledby={id + '-tab-audit'} hidden={draft.area !== 'audit'} tabIndex={0}>
      {audits.length || draft.inspectionId ? <label className="line-control wide-select guardrail-audit-picker" htmlFor={id + '-audit'}>Inspect guardrail audit<select id={id + '-audit'} value={inspected?.id ?? draft.inspectionId} onChange={event => updateDraft({ inspectionId: event.target.value })}>
        {draft.inspectionId && !inspected && <option value={draft.inspectionId}>Selected audit unavailable</option>}
        {audits.map(item => <option key={item.id} value={item.id}>{PROFILES[item.profile].name} · Week {item.availableWeek}</option>)}
      </select></label> : null}
      {inspected ? <AuditReport installation={inspected} game={game} id={id + '-audit-report'} area={auditArea}
        onAreaChange={area => updateDraft({ inspectionId: inspected.id, auditAreas: { ...draft.auditAreas, [inspected.id]: area } })}
        page={draft.casePages[inspected.id] ?? 0} onPageChange={page => updateDraft({ inspectionId: inspected.id, casePages: { ...draft.casePages, [inspected.id]: page } })} />
        : <p className="small-note" role="status">{draft.inspectionId ? 'The selected paid audit is unavailable. Choose another audit explicitly to inspect its results.' : 'No completed paid audit yet. Finish setup and advance to the following week to inspect the paired results.'}</p>}
    </div>
    <div id={id + '-panel-scope'} role="tabpanel" aria-labelledby={id + '-tab-scope'} hidden={draft.area !== 'scope'} tabIndex={0}>
      <h4 className="product-control-heading">What the checker covers</h4>
      <div className="guardrail-scope-grid">
        <p className="small-note">Regular Chat and API customers make allowed requests. Blocking valid answers can make customers leave or give negative feedback. Restricted requests appear in the separate policy audit. Correctly refusing those requests does not create ordinary negative feedback.</p>
        <p className="small-note">The audit covers the main model, routed model, and conversation options you tested. Changing any of them disables the checker until you pay for a new setup and audit. Replacing a model also needs a fresh audit. Disabling the checker frees its compute and memory next week.</p>
        <p className="small-note">Changing the checker means you need a new release comparison. Preparing a release locks these settings until you finish or discard it. The model still needs its own capability and policy tests. This checker does not grant agent permissions or cover downloaded models and private contracts. You can keep up to {RULES.maximumPerProduct} paid setups per product and {RULES.maximumHistory} in total.</p>
      </div>
    </div>
  </section>;
}

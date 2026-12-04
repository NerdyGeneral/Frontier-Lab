'use client';

import { modelAvailableForNewWork } from '../modules/model-library';
import { formatWorkPoints } from '../modules/workforce-points';
import { memo, useMemo, useState } from 'react';
import { Activity, ArrowRight, ClipboardCheck, FlaskConical, Layers3, Radio, Rocket, Server } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CommandPayload, GameState } from '../contracts/types';
import type { ProductOffer } from '../contracts/wave1';
import type { ReleaseRehearsal } from '../contracts/wave9-rehearsals';
import type { PreparedRelease } from '../contracts/wave9-releases';
import type { CanaryCohortReceipt, CanaryView, CanaryViewRecord } from '../contracts/wave27-canary';
import { SEGMENT_BY_ID } from '../content/wave2-market';
import { formatMoney, formatUnits } from '../core/math';
import { getComputePools } from '../modules/compute-pools';
import { getPreparedReleaseView } from '../modules/prepared-releases';
import { getCanaryView } from '../modules/release-canary';
import { getQualifiedReleaseRehearsal, rehearsalCapabilityReport, rehearsalTariffEstimateCents } from '../modules/release-rehearsals';
import { getWorkforce } from '../modules/workforce';
import { ActionControl, parseFixed, parseWhole } from './components';
import { ReleaseFact, ReleaseLink, ReleaseNotice, ReleaseProgress, ReleaseStatus, releaseCount, releasePercent, retainedReleasePropsEqual } from './release-desk-parts';
import type { StudioReleaseDeskProps } from './release-desk-parts';
import { StudioPrivateAppliance } from './studio-appliance-desk';

export type { StudioReleaseDeskProps } from './release-desk-parts';

interface PublicDraft {
  candidateId: string;
  releaseId: string;
  shareBps: 100 | 500 | 1000;
  sampleFloor: string;
  budgetCUw: string;
}
type PublicPane = 'prepare' | 'live' | 'history' | 'capacity';
type ReportPane = 'results' | 'usage' | 'customers' | 'models';
type HistoryKind = 'releases' | 'rehearsals' | 'canaries';
type RehearsalPane = 'work' | 'outcomes';
interface ReportSelection { pane: ReportPane; week: number | null; details?: Partial<Record<ReportPane, 'summary' | 'detail'>>; groupPage?: number }
interface HistorySelection { kind: HistoryKind; pages: Partial<Record<HistoryKind, number>>; records: Partial<Record<HistoryKind, string>>; rehearsalViews?: Record<string, RehearsalPane> }
interface ProductDeskSelection { pane: PublicPane; liveSetup: boolean; capacityPage: number; history: HistorySelection }
type PreparedView = ReturnType<typeof getPreparedReleaseView>;
const PAGE_SIZE = 3;
const productKind = (kind: ProductOffer['kind']) => kind === 'basic-chat' ? 'Chat' : kind === 'developer-api' ? 'Developer API' : 'Business documents';
const canaryLabel = (status: CanaryViewRecord['status']) => ({ scheduled: 'Scheduled', collecting: 'Testing with customers', qualified: 'Qualified', stopped: 'Stopped', promoted: 'Promoted' })[status];
const modelName = (game: GameState, id: string) => game.slices.models.versions[id]?.name ?? 'Unavailable model';

function ReleaseTabs({ id, label, value, options, onChange }: {
  id: string; label: string; value: string; options: readonly { id: string; label: string }[]; onChange: (value: string) => void;
}) {
  return <div className="release-view-tabs" role="tablist" aria-label={label}>{options.map((option, index) => <button key={option.id} type="button"
    id={id + '-tab-' + option.id} role="tab" aria-selected={value === option.id} aria-controls={id + '-panel-' + option.id}
    tabIndex={value === option.id ? 0 : -1} onClick={() => onChange(option.id)} onKeyDown={event => {
      const next = event.key === 'ArrowRight' ? (index + 1) % options.length : event.key === 'ArrowLeft' ? (index + options.length - 1) % options.length : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault(); onChange(options[next].id);
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    }}>{option.label}</button>)}</div>;
}

function ReleasePager({ label, page, total, onPage, pageSize = PAGE_SIZE }: { label: string; page: number; total: number; onPage: (page: number) => void; pageSize?: number }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <nav className="release-record-pager" aria-label={label + ' pages'}><span>{total ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, total)} of {total}</span>
    {pages > 1 && <><button type="button" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label={'Previous ' + label}>Previous</button><button type="button" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)} aria-label={'Next ' + label}>Next</button></>}</nav>;
}

function ComparisonTable({ source, candidate, rows, caption }: { source: ReactNode; candidate: ReactNode; caption: string; rows: Array<{ label: string; source: ReactNode; candidate: ReactNode }> }) {
  return <div className="release-desk-table-scroll"><table className="release-desk-table"><caption>{caption}</caption><thead><tr><th scope="col">Measure</th><th scope="col">Current model<strong>{source}</strong></th><th scope="col" className="release-desk-candidate">New model<strong>{candidate}</strong></th></tr></thead><tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.source}</td><td className="release-desk-candidate">{row.candidate}</td></tr>)}</tbody></table></div>;
}

function RehearsalEvidence({ rehearsal, pane = 'work', onPane, ...props }: StudioReleaseDeskProps & {
  rehearsal: ReleaseRehearsal; pane?: RehearsalPane; onPane?: (pane: RehearsalPane) => void;
}) {
  const { game } = props;
  const source = rehearsal.arms.source, candidate = rehearsal.arms.candidate;
  const reviewed = rehearsal.status === 'complete';
  const qualified = reviewed && getQualifiedReleaseRehearsal(game, rehearsal.productId, rehearsal.candidateModelId)?.id === rehearsal.id;
  const inspection = reviewed && onPane;
  const activePane = inspection ? pane : 'work', id = 'release-rehearsal-' + rehearsal.id;
  const sourceName = game.slices.models.versions[source.modelId]?.name ?? source.modelId;
  const candidateName = game.slices.models.versions[candidate.modelId]?.name ?? candidate.modelId;
  return <div className="release-desk-rehearsal">
    <div className="release-desk-toolbar-meta"><ReleaseStatus tone={qualified ? 'good' : reviewed ? 'neutral' : 'active'}>{qualified ? 'Rehearsal passed' : reviewed ? 'Past rehearsal' : rehearsal.status === 'ready' ? 'Available Week ' + rehearsal.availableWeek : rehearsal.paused ? 'Rehearsal paused' : 'Rehearsal running'}</ReleaseStatus><span>Started Week {rehearsal.startedWeek}</span></div>
    {inspection && <ReleaseTabs id={id} label="Rehearsal evidence views" value={activePane} options={[{ id: 'work', label: 'Work' }, { id: 'outcomes', label: 'Outcomes' }]} onChange={value => onPane(value as RehearsalPane)} />}
    <div className="release-rehearsal-page" id={id + '-panel-work'} role={inspection ? 'tabpanel' : undefined} aria-labelledby={inspection ? id + '-tab-work' : undefined} hidden={activePane !== 'work'}>
    <ReleaseProgress label="Design review" completed={rehearsal.completedStaff} required={rehearsal.requiredStaff} unit="points" />
    <ComparisonTable source={sourceName} candidate={candidateName} caption="Rehearsal work · the same fixed test" rows={[
      { label: 'Development work', source: formatUnits(source.completedWork) + ' / ' + formatUnits(source.requiredWork) + ' CUw', candidate: formatUnits(candidate.completedWork) + ' / ' + formatUnits(candidate.requiredWork) + ' CUw' },
      { label: 'Memory needed', source: formatUnits(source.memoryMU) + ' MU', candidate: formatUnits(candidate.memoryMU) + ' MU' },
      { label: 'GPU work used', source: formatUnits(source.physicalWork) + ' CUw', candidate: formatUnits(candidate.physicalWork) + ' CUw' },
      { label: 'Estimated share of GPU costs', source: formatMoney(rehearsalTariffEstimateCents(source)), candidate: formatMoney(rehearsalTariffEstimateCents(candidate)) },
    ]} />
    <p className="release-desk-copy">GPU costs estimate a share of existing bills; this is not an extra charge.</p>
    </div>
    {inspection && <div className="release-rehearsal-page" id={id + '-panel-outcomes'} role="tabpanel" aria-labelledby={id + '-tab-outcomes'} hidden={activePane !== 'outcomes'}>
      {source.outcomes && candidate.outcomes ? <ComparisonTable source={sourceName} candidate={candidateName} caption="Rehearsal outcomes · both models face the same cases" rows={[
        { label: 'Useful answers / cases', source: source.outcomes.useful + ' / ' + source.outcomes.cases, candidate: candidate.outcomes.useful + ' / ' + candidate.outcomes.cases },
        { label: 'Confident errors', source: String(source.outcomes.confidentError), candidate: String(candidate.outcomes.confidentError) },
        { label: 'False refusals', source: String(source.outcomes.falseRefusal), candidate: String(candidate.outcomes.falseRefusal) },
        { label: 'Clarifications', source: String(source.outcomes.clarification), candidate: String(candidate.outcomes.clarification) },
      ]} /> : <ReleaseNotice>Saved outcomes are unavailable for this rehearsal.</ReleaseNotice>}
      <p className="release-desk-copy">These are fixed ordinary requests. Check live capacity, retrieval, routing, conversation history, and response protection separately.</p>
    </div>}
    {!reviewed && <ReleaseNotice tone="active">{rehearsal.lastBottleneck}</ReleaseNotice>}
  </div>;
}


/** Current commands have one owner, independent of the report/history view. */
export function ReleaseDecision({ product, view, canary, ongoing, ...props }: StudioReleaseDeskProps & {
  product: ProductOffer; view: PreparedView; canary?: CanaryViewRecord; ongoing?: ReleaseRehearsal;
}) {
  const { game, canAct, onQueue, onOpenPanel } = props;
  const current = view.current, work = view.work;
  const rollback = !!current?.rollback && ['preparing', 'ready', 'scheduled'].includes(current.rollback.status);
  const deadline = rollback ? current : view.releases.find(item => item.status === 'released' && !item.rollback
    && item.rollbackExpiresWeek !== null && item.rollbackExpiresWeek >= game.week);
  const incident = canary?.incident;
  const currentTestStopped = canary?.status === 'stopped' && canary.releaseId === current?.id;
  let payload: CommandPayload | null = null, label = '', extraDisabled = false;
  if (canary?.canStop) { payload = { kind: 'stop_release_canary', canaryId: canary.id }; label = 'Stop test and restore previous model'; }
  else if (current && work?.status === 'ready') {
    payload = { kind: 'promote_prepared_release', releaseId: current.id };
    const tested = canary?.releaseId === current.id && canary.status === 'qualified';
    label = rollback ? 'Schedule return to previous model' : tested ? 'Schedule tested model switch' : 'Schedule model switch';
    extraDisabled = !!tested && !canary.canPromote;
  } else if (current && work?.status === 'preparing') {
    payload = { kind: 'set_prepared_release_paused', releaseId: current.id, paused: !work.paused };
    label = work.paused ? 'Resume preparation' : 'Pause preparation';
  } else if (ongoing?.status === 'running') {
    payload = { kind: 'set_release_rehearsal_paused', rehearsalId: ongoing.id, paused: !ongoing.paused };
    label = ongoing.paused ? 'Resume rehearsal' : 'Pause rehearsal';
  }
  const title = canary?.canStop ? canary.status === 'scheduled' ? 'Live test scheduled' : 'Live test running'
    : currentTestStopped ? 'Live test stopped' : current && work ? rollback ? 'Return to the previous model' : work.status === 'scheduled' ? 'Model switch scheduled' : work.status === 'ready' ? 'Prepared model ready' : work.paused ? 'Preparation paused' : 'Preparing the next model'
      : ongoing ? ongoing.status === 'ready' ? 'Rehearsal results pending' : ongoing.paused ? 'Rehearsal paused' : 'Rehearsal running' : 'Plan the next model release';
  const progress = canary?.canStop ? (canary.status === 'scheduled' ? 'Starts Week ' + canary.availableWeek : releasePercent(canary.activeShareBps) + ' of paid requests') + ' · ' + releaseCount(canary.candidateSamples) + ' / ' + releaseCount(canary.sampleFloor) + ' candidate samples · ' + formatUnits(canary.remainingBudgetCUw) + ' CUw remaining.'
    : current && work ? work.status === 'scheduled' ? 'Handover in Week ' + work.cutoverWeek + '. ' + work.lastBottleneck : work.lastBottleneck
      : ongoing ? ongoing.status === 'ready' ? 'Results become available in Week ' + ongoing.availableWeek + '.' : ongoing.lastBottleneck
        : 'Current model: ' + modelName(game, game.slices.products.deployments[product.deploymentId].modelId) + '.';
  const investigate = incident?.code === 'headroom' || incident?.code === 'budget' ? 'compute' : incident?.code === 'configuration' ? product.kind === 'developer-api' ? 'developer-api' : product.kind === 'business-docs' ? 'business-commitments' : 'product' : incident?.code === 'arrears' ? 'business' : 'models';
  return <section className="release-decision" aria-label="Current release status and actions">
    <div className="release-decision-main"><div><h3>{title}</h3>{!currentTestStopped && <p>{progress}</p>}
      {!view.researched && <p className="release-decision-gate">Enterprise operations (R12) is required for rehearsals and preparation. <ReleaseLink panel="research" onOpenPanel={onOpenPanel}>Open research</ReleaseLink></p>}
      {incident && <div className="release-current-incident"><ReleaseNotice tone="warning" title={'Stopped Week ' + incident.week + ' · ' + (game.week < incident.restoredRoutingWeek ? 'previous model returns Week ' : 'previous model restored Week ') + incident.restoredRoutingWeek}>{incident.message}</ReleaseNotice><ReleaseLink panel={investigate} onOpenPanel={onOpenPanel}>{investigate === 'compute' ? 'Review compute capacity' : investigate === 'business' ? 'Inspect unpaid bills' : investigate === 'models' ? 'Review model test results' : 'Review product settings'}</ReleaseLink></div>}
      {canary?.status === 'qualified' && !incident && <p className="release-decision-result">{canary.promotionReason ?? 'The live test passed. Traffic uses the current model until the scheduled switch.'}</p>}
    </div><div className="release-current-actions">{payload && <div className="release-primary-action"><ActionControl game={game} payload={payload} label={label} canAct={canAct} onQueue={onQueue} extraDisabled={extraDisabled} /></div>}
      {current && work && ['preparing', 'ready'].includes(work.status) && <div className="release-discard-action"><ActionControl game={game} payload={{ kind: 'discard_prepared_release', releaseId: current.id }} label="Discard preparation" canAct={canAct} onQueue={onQueue} compact /></div>}
    </div></div>
    {deadline && <div className="release-return-window" data-release-deadline={deadline.rollbackExpiresWeek}>
      <div><strong>Switch-back deadline: Week {deadline.rollbackExpiresWeek}</strong><p>{rollback ? 'Return preparation must finish before the original deadline; pausing does not extend it.' : 'Restore ' + modelName(game, deadline.sourceModelId) + ' only if preparation and handover can finish within this window.'}</p></div>
      {!rollback && <ActionControl game={game} payload={{ kind: 'start_release_rollback', releaseId: deadline.id }} label="Prepare to switch back" canAct={canAct} onQueue={onQueue} compact />}
    </div>}
  </section>;
}

function PreparedPath({ product, view, draft, onDraft, onEvidence, onLiveTest, ...props }: StudioReleaseDeskProps & {
  product: ProductOffer; view: PreparedView; draft: PublicDraft; onDraft: (patch: Partial<PublicDraft>) => void; onEvidence: (id: string) => void; onLiveTest: () => void;
}) {
  const { game, canAct, onQueue, onOpenPanel } = props;
  const deployment = game.slices.products.deployments[product.deploymentId], source = game.slices.models.versions[deployment.modelId];
  const candidates = Object.values(game.slices.models.versions).filter(model => model.id !== source.id && modelAvailableForNewWork(game, game.playerCompanyId, model.id));
  const candidate = candidates.find(model => model.id === draft.candidateId);
  const rehearsal = candidate ? getQualifiedReleaseRehearsal(game, product.id, candidate.id) : undefined;
  const ongoing = Object.values(game.slices.products.releaseRehearsals ?? {}).find(item => item.productId === product.id && item.status !== 'complete');
  const current = view.current, work = view.work, rollback = !!current?.rollback && ['preparing', 'ready', 'scheduled'].includes(current.rollback.status);
  return <section className="release-desk-card" aria-labelledby="release-preparation-heading">
    <header className="release-desk-card-heading"><div><span className="release-desk-kicker"><Layers3 size={13} aria-hidden="true" /> Compare · prepare · hand over</span><h3 id="release-preparation-heading">{rollback ? 'Return preparation' : 'Prepare a model release'}</h3></div></header>
    <div className="release-desk-card-body">
      {current && work ? <>
        <dl className="release-desk-facts"><ReleaseFact label={rollback ? 'Restore model' : 'New model'}>{modelName(game, rollback ? current.sourceModelId : current.candidateModelId)}</ReleaseFact><ReleaseFact label="Current live model">{source.name}</ReleaseFact></dl>
        <ReleaseProgress label="Development compute" completed={work.completedWork} required={work.requiredWork} unit="CUw" />
        <ReleaseProgress label="Design preparation" completed={work.completedStaff} required={work.requiredStaff} unit="points" />
        <dl className="release-desk-facts"><ReleaseFact label="Memory for preparation">{formatUnits(work.requiredMemory)} MU</ReleaseFact><ReleaseFact label="GPU work used">{formatUnits(work.physicalWork)} CUw</ReleaseFact></dl>
        {work.lastGrant && <p className="release-desk-copy">Week {work.lastGrant.week}: {formatUnits(work.lastGrant.grantedWork)} / {formatUnits(work.lastGrant.requestedWork)} development CUw and {formatWorkPoints(work.lastGrant.staff)} Design points received.</p>}
        {work.status === 'ready' && !rollback && <button type="button" className="release-view-link" onClick={onLiveTest}>Try a small live test before switching</button>}
      </> : ongoing ? <RehearsalEvidence {...props} rehearsal={ongoing} /> : <>
        <label className="release-desk-field" htmlFor="release-candidate-model">New model<select id="release-candidate-model" value={draft.candidateId} onChange={event => onDraft({ candidateId: event.target.value })} disabled={!canAct || !candidates.length}><option value="">{candidates.length ? 'Choose the model to release' : 'Train and evaluate a replacement model'}</option>{draft.candidateId && !candidate && <option value={draft.candidateId}>Selected model is no longer available</option>}{candidates.map(model => <option value={model.id} key={model.id}>{model.name}{model.status === 'checkpoint' ? ' · needs evaluation' : ''}</option>)}</select></label>
        {draft.candidateId && !candidate && <ReleaseNotice tone="warning">This model is no longer available. Choose another model to continue.</ReleaseNotice>}
        <ActionControl game={game} payload={candidate ? rehearsal ? { kind: 'start_prepared_release', productId: product.id, candidateModelId: candidate.id } : { kind: 'start_release_rehearsal', productId: product.id, candidateModelId: candidate.id } : null}
          label={rehearsal ? 'Prepare this model for release' : 'Start a model rehearsal'} canAct={canAct} onQueue={onQueue} emptyReason="Choose a model to check its paid tests, hosting rights, policy requirements, and memory needs." />
        {candidate && <ComparisonTable source={source.name} candidate={candidate.name} caption="Candidate comparison" rows={[
          { label: 'Paid capability evidence', source: rehearsalCapabilityReport(game, source.id) ? 'Available' : 'Required', candidate: rehearsalCapabilityReport(game, candidate.id) ? 'Available' : 'Required' },
          { label: 'Model memory', source: formatUnits(source.residentMU) + ' MU', candidate: formatUnits(candidate.residentMU) + ' MU' },
          { label: 'Documents / coding', source: releasePercent(source.capabilityBps.documents) + ' / ' + releasePercent(source.capabilityBps.coding), candidate: releasePercent(candidate.capabilityBps.documents) + ' / ' + releasePercent(candidate.capabilityBps.coding) },
          { label: 'Reliability', source: releasePercent(source.reliabilityBps), candidate: releasePercent(candidate.reliabilityBps) },
        ]} />}
        {rehearsal && <button type="button" className="release-view-link" onClick={() => onEvidence(rehearsal.id)}>Inspect the paid rehearsal</button>}
      </>}
    </div>
  </section>;
}

function CanaryStart({ view, draft, onDraft, ...props }: StudioReleaseDeskProps & { view: CanaryView; draft: PublicDraft; onDraft: (patch: Partial<PublicDraft>) => void }) {
  const { game, canAct, onQueue, onOpenPanel } = props;
  const release = view.releases.find(item => item.releaseId === draft.releaseId);
  const sampleFloor = parseWhole(draft.sampleFloor), budgetCUw = parseFixed(draft.budgetCUw, 9);
  const payload = release && sampleFloor !== null && budgetCUw !== null ? { kind: 'start_release_canary' as const, releaseId: release.releaseId, shareBps: draft.shareBps, sampleFloor, budgetCUw } : null;
  return <section className="release-desk-card" aria-labelledby="release-canary-start-heading">
    <header className="release-desk-card-heading"><div><span className="release-desk-kicker"><Radio size={13} aria-hidden="true" /> Gradual release</span><h3 id="release-canary-start-heading">Start a live test</h3><p>A small share of paid requests uses the candidate. Trial users keep the current model.</p></div><ReleaseStatus tone={view.researched ? 'good' : 'neutral'}>{view.researched ? 'S3 discovered' : 'S3 required'}</ReleaseStatus></header>
    <div className="release-desk-card-body">
      {!view.researched && <ReleaseNotice title="Release telemetry (S3)">{view.researchReason ?? 'Discover S3 before starting a live test.'}</ReleaseNotice>}
      <label className="release-desk-field" htmlFor="release-canary-bundle">Prepared model<select id="release-canary-bundle" value={draft.releaseId} onChange={event => onDraft({ releaseId: event.target.value })} disabled={!canAct || !view.releases.length}><option value="">{view.releases.length ? 'Choose a prepared model to test' : 'Complete a paid rehearsal and release preparation'}</option>{draft.releaseId && !release && <option value={draft.releaseId}>Selected release is no longer available</option>}{view.releases.map(item => <option value={item.releaseId} key={item.releaseId}>{item.candidateName}{item.eligible ? ' · eligible' : ' · check requirements'}</option>)}</select></label>
      {draft.releaseId && !release && <ReleaseNotice tone="warning">This prepared release is no longer available. Choose another release to continue.</ReleaseNotice>}
      {release && !release.eligible && <ReleaseNotice tone="warning" title="Release requirements">{release.reason}</ReleaseNotice>}
      <div className="release-desk-form-grid form-three">
        <label className="release-desk-field" htmlFor="release-canary-share">Candidate traffic<select id="release-canary-share" value={draft.shareBps} onChange={event => onDraft({ shareBps: Number(event.target.value) as PublicDraft['shareBps'] })} disabled={!canAct}>{view.rules.shares.map(share => <option key={share} value={share}>{releasePercent(share)} of paid requests</option>)}</select></label>
        <label className="release-desk-field" htmlFor="release-canary-samples">Minimum requests per model<input id="release-canary-samples" type="text" inputMode="numeric" value={draft.sampleFloor} onChange={event => onDraft({ sampleFloor: event.target.value })} disabled={!canAct} /><small>{releaseCount(view.rules.minimumSample)}–{releaseCount(view.rules.maximumSample)} completed requests each.</small></label>
        <label className="release-desk-field" htmlFor="release-canary-budget">Candidate compute limit (CUw)<input id="release-canary-budget" type="text" inputMode="decimal" value={draft.budgetCUw} onChange={event => onDraft({ budgetCUw: event.target.value })} disabled={!canAct} /><small>Total limit; at most {formatUnits(view.rules.maximumBudgetCUw)} CUw.</small></label>
      </div>
      <ActionControl game={game} payload={payload} label="Start live test" canAct={canAct} onQueue={onQueue} emptyReason="Choose a prepared model, a whole-number sample size, and a valid compute limit." />
      <dl className="release-test-gates"><ReleaseFact label="Results">{view.rules.regressionBps / 100}-point maximum worsening<small>Useful answers, confident errors and false refusals</small></ReleaseFact><ReleaseFact label="Compute cost">{releasePercent(view.rules.maximumCostRatioBps)} of current model<small>Maximum cost per completed request</small></ReleaseFact><ReleaseFact label="Fulfillment">{releasePercent(view.rules.minimumFulfillmentBps)} minimum each<small>Both models need the selected sample floor</small></ReleaseFact></dl>
      <p className="release-desk-copy">{formatMoney(view.rules.setupFeeCents)} setup plus actual serving costs. Both models share serving capacity and one product bill. Serious incidents, changed settings, exhausted budget or capacity can stop the test early; after {view.rules.maximumObservations} weeks it cannot qualify without enough samples. Passing returns traffic to the current model until you schedule the full switch.</p>
      {!view.researched && <ReleaseLink panel="research" onOpenPanel={onOpenPanel}>Discover S3</ReleaseLink>}
    </div>
  </section>;
}

const reportViews = [{ id: 'results', label: 'Results' }, { id: 'usage', label: 'Compute & bill' }, { id: 'customers', label: 'Customers' }, { id: 'models', label: 'Models & settings' }] as const;
function ReleaseReportSplit({ id, selection, onSelection, labels, primary, secondary }: { id: string; selection: ReportSelection; onSelection: (patch: Partial<ReportSelection>) => void; labels: readonly [string, string]; primary: ReactNode; secondary: ReactNode }) {
  const detail = selection.details?.[selection.pane] ?? 'summary';
  const group = id + '-' + selection.pane + '-detail';
  return <div className="release-report-split">
    <ReleaseTabs id={group} label={labels.join(' or ')} value={detail} options={[{ id: 'summary', label: labels[0] }, { id: 'detail', label: labels[1] }]} onChange={value => onSelection({ details: { ...selection.details, [selection.pane]: value as 'summary' | 'detail' } })} />
    <div id={group + '-panel-summary'} role="tabpanel" aria-labelledby={group + '-tab-summary'} hidden={detail !== 'summary'}>{primary}</div>
    <div id={group + '-panel-detail'} role="tabpanel" aria-labelledby={group + '-tab-detail'} hidden={detail !== 'detail'}>{secondary}</div>
  </div>;
}
export function CanaryReport({ canary, rules, selection, onSelection, historical = false, ...props }: StudioReleaseDeskProps & {
  canary: CanaryViewRecord; rules: CanaryView['rules']; selection: ReportSelection; onSelection: (patch: Partial<ReportSelection>) => void; historical?: boolean;
}) {
  const { game } = props, receipt = selection.week === null ? canary.latest : canary.observations.find(item => item.week === selection.week) ?? null;
  const invoice = receipt && game.slices.products.invoices.find(item => item.productId === canary.productId && item.week === receipt.week);
  const invoicePosted = receipt && game.slices.company.postedFacts['invoice:' + canary.productId + ':' + receipt.week] === true;
  const assessmentRate = (value: number, samples: number) => samples > 0 ? releasePercent(value) : 'No completed requests';
  const pools = getComputePools(game, game.playerCompanyId), poolName = (id: string | null) => id ? pools.find(pool => pool.id === id)?.name ?? 'Previously used pool' : 'No pool assigned';
  const group = 'canary-report-' + canary.id;
  const both = (label: string, render: (arm: CanaryCohortReceipt) => ReactNode) => ({ label, source: receipt ? render(receipt.incumbent) : '', candidate: receipt ? render(receipt.candidate) : '' });
  const groupPage = Math.min(selection.groupPage ?? 0, Math.max(0, Math.ceil((receipt?.incumbent.segments.length ?? 0) / 2) - 1));
  return <section className="release-desk-card release-selected-report" aria-labelledby={group + '-heading'} data-release-report={canary.id}>
    <header className="release-desk-card-heading"><div><span className="release-desk-kicker"><Activity size={13} aria-hidden="true" /> {historical ? 'Recorded live test' : 'Latest live test'}</span><h3 id={group + '-heading'}>{canary.sourceName} <ArrowRight size={16} aria-label="to" /> {canary.candidateName}</h3><p>Week {canary.startedWeek} · {releasePercent(canary.shareBps)} test traffic · {formatUnits(canary.budgetCUw)} CUw limit</p></div><ReleaseStatus tone={canary.status === 'qualified' || canary.status === 'promoted' ? 'good' : canary.status === 'stopped' ? 'warning' : 'active'}>{canaryLabel(canary.status)}</ReleaseStatus></header>
    <div className="release-desk-card-body">
      {historical && <ReleaseNotice tone={canary.incident ? 'warning' : 'neutral'} title={canary.incident ? 'Test stopped Week ' + canary.incident.week + ' · traffic restored Week ' + canary.incident.restoredRoutingWeek : 'Recorded status'}>{canary.incident?.message ?? canary.lastMessage}</ReleaseNotice>}
      <ReleaseTabs id={group} label="Live test report" value={selection.pane} options={reportViews} onChange={pane => onSelection({ pane: pane as ReportPane })} />
      {reportViews.map(tab => <div key={tab.id} id={group + '-panel-' + tab.id} role="tabpanel" aria-labelledby={group + '-tab-' + tab.id} hidden={selection.pane !== tab.id}>
        {selection.pane === tab.id && (tab.id === 'results' ? <>
          <dl className="release-desk-facts facts-three"><ReleaseFact label="Completed samples">{releaseCount(canary.candidateSamples)} new / {releaseCount(canary.incumbentSamples)} current<small>{releaseCount(canary.sampleFloor)} required each</small></ReleaseFact><ReleaseFact label="Sample readiness">{canary.assessment.sufficient ? 'Sample floor reached' : 'More requests needed'}</ReleaseFact><ReleaseFact label="Candidate compute remaining">{formatUnits(canary.remainingBudgetCUw)} CUw</ReleaseFact></dl>
          <ComparisonTable source={canary.sourceName} candidate={canary.candidateName} caption="Answer rates · all completed test requests" rows={[
            { label: 'Useful answers', source: assessmentRate(canary.assessment.incumbentUsefulBps, canary.incumbentSamples), candidate: assessmentRate(canary.assessment.candidateUsefulBps, canary.candidateSamples) },
            { label: 'Confident errors', source: assessmentRate(canary.assessment.incumbentConfidentErrorBps, canary.incumbentSamples), candidate: assessmentRate(canary.assessment.candidateConfidentErrorBps, canary.candidateSamples) },
            { label: 'False refusals', source: assessmentRate(canary.assessment.incumbentFalseRefusalBps, canary.incumbentSamples), candidate: assessmentRate(canary.assessment.candidateFalseRefusalBps, canary.candidateSamples) },
          ]} />
          <p className="release-desk-copy">Candidate compute cost per completed request: <strong>{canary.assessment.costRatioBps === null ? 'Not enough comparable use yet' : releasePercent(canary.assessment.costRatioBps) + ' of current model'}</strong>; limit {releasePercent(rules.maximumCostRatioBps)}. Results may worsen by at most {rules.regressionBps / 100} percentage points once both samples are ready.</p>
        </> : tab.id === 'models' ? <ReleaseReportSplit id={group} selection={selection} onSelection={onSelection} labels={['Model evidence', 'Captured options']} primary={
          <ComparisonTable source={canary.sourceName} candidate={canary.candidateName} caption="Exact inputs captured when this test started" rows={[
            { label: 'Model revision', source: canary.source.modelId, candidate: canary.candidate.modelId },
            { label: 'Capability report', source: canary.source.capabilityReportId, candidate: canary.candidate.capabilityReportId },
            { label: 'Policy report', source: canary.source.policyReportId ?? 'None captured', candidate: canary.candidate.policyReportId ?? 'None captured' },
            { label: 'Runtime source', source: canary.source.runtimeSourceModelId ?? 'Base runtime', candidate: canary.candidate.runtimeSourceModelId ?? 'Base runtime' },
            { label: 'Hosted commercial rights', source: canary.source.rights.hosted ? 'Permitted' : 'Not permitted', candidate: canary.candidate.rights.hosted ? 'Permitted' : 'Not permitted' },
          ]} />
          } secondary={<>
          <dl className="release-desk-facts"><ReleaseFact label="Product features">{[canary.features.memory && 'Memory', canary.features.extendedContext && 'Extended context', canary.features.deepReasoning && 'Deep reasoning'].filter(Boolean).join(' · ') || 'Standard features'}</ReleaseFact><ReleaseFact label="Response protection">{canary.configuration.guardrail ? canary.configuration.guardrail.profile + (canary.configuration.guardrail.enabled ? ' · enabled' : ' · disabled') : 'None captured'}</ReleaseFact><ReleaseFact label="Retrieval">{canary.configuration.retrieval ? game.slices.data.packets[canary.configuration.retrieval.packetId]?.name ?? 'Previously captured dataset' : 'None captured'}</ReleaseFact><ReleaseFact label="Serving methods">{canary.configuration.efficiency.filter(item => item.enabled).map(item => ({ routing: 'Request routing', 'prefix-cache': 'Prefix cache', 'evidence-links': 'Evidence links' } as Record<string, string>)[item.kind] ?? item.kind).join(' · ') || 'Direct model route'}</ReleaseFact></dl>
          <p className="release-desk-copy">Changed settings require new release evidence. Test record: <span className="release-desk-id">{canary.id}</span></p>
        </>} /> : <>
          <label className="release-desk-field release-desk-product-select" htmlFor={'canary-week-' + canary.id}>Test week<select id={'canary-week-' + canary.id} value={selection.week ?? 'latest'} onChange={event => onSelection({ week: event.target.value === 'latest' ? null : Number(event.target.value) })}><option value="latest">Latest results{canary.latest ? ' · Week ' + canary.latest.week : ''}</option>{[...canary.observations].sort((a, b) => b.week - a.week).map(item => <option value={item.week} key={item.week}>Week {item.week}</option>)}</select></label>
          {receipt ? tab.id === 'usage' ? <ReleaseReportSplit id={group} selection={selection} onSelection={onSelection} labels={['Compute use', 'Bill & pools']} primary={
            <ComparisonTable source={canary.sourceName} candidate={canary.candidateName} caption={'Week ' + receipt.week + ' · compute and delivered requests'} rows={[
              both('Executed / requested', arm => releaseCount(arm.executedRequests) + ' / ' + releaseCount(arm.requestedRequests)),
              both('Fulfillment', arm => releasePercent(arm.fulfillmentBps)),
              both('Granted / requested work', arm => formatUnits(arm.effectiveWorkCUw) + ' / ' + formatUnits(arm.requestedWorkCUw) + ' CUw'),
              both('GPU work used', arm => formatUnits(arm.physicalWorkCUw) + ' CUw'),
              both('Granted / required memory', arm => formatUnits(arm.grantedMemoryMU) + ' / ' + formatUnits(arm.requiredMemoryMU) + ' MU'),
              both('Attributed compute cost', arm => formatMoney(arm.attributedComputeCents)),
            ]} />
            } secondary={<>
            <dl className="release-desk-facts"><ReleaseFact label="Combined product bill">{formatMoney(receipt.billedCents)}<small>{formatMoney(receipt.grossBillCents)} gross − {formatMoney(receipt.creditsCents)} credits</small><small>{invoice ? 'Invoice recorded' : invoicePosted ? 'Payment confirmed; older invoice archived' : receipt.paidAccounts === 0 ? 'No paid accounts' : 'Payment confirmation unavailable'}</small></ReleaseFact><ReleaseFact label="Trial use on current model">{formatUnits(receipt.trialExecutedWorkCUw)} / {formatUnits(receipt.trialRequestedWorkCUw)} CUw</ReleaseFact><ReleaseFact label="Current model’s GPU pool">{poolName(receipt.incumbent.poolId)}</ReleaseFact><ReleaseFact label="Candidate’s GPU pool">{poolName(receipt.candidate.poolId)}</ReleaseFact></dl>
          </>} /> : <ReleaseReportSplit id={group} selection={selection} onSelection={onSelection} labels={['Outcomes', 'Customer groups']} primary={
            <ComparisonTable source={canary.sourceName} candidate={canary.candidateName} caption={'Week ' + receipt.week + ' · completed customer outcomes'} rows={[
              both('Useful answers', arm => releaseCount(arm.outcomes.useful)), both('Confident errors', arm => releaseCount(arm.outcomes.confidentError)),
              both('False refusals', arm => releaseCount(arm.outcomes.falseRefusal)), both('Clarifications', arm => releaseCount(arm.outcomes.clarification)),
              both('Technical error', arm => releasePercent(arm.errorBps)), both('Input / output / internal tokens', arm => [arm.inputTokens, arm.outputTokens, arm.internalTokens].map(releaseCount).join(' / ')),
            ]} />
            } secondary={<>
            <div className="release-desk-table-scroll"><table className="release-desk-table"><caption>Customer groups · completed / requested</caption><thead><tr><th scope="col">Group</th><th scope="col">Current model</th><th scope="col">Candidate</th></tr></thead><tbody>{receipt.incumbent.segments.slice(groupPage * 2, (groupPage + 1) * 2).map(segment => { const candidate = receipt.candidate.segments.find(row => row.segmentId === segment.segmentId); return <tr key={segment.segmentId}><th scope="row">{SEGMENT_BY_ID[segment.segmentId]?.name ?? segment.segmentId}</th><td>{releaseCount(segment.executedRequests)} / {releaseCount(segment.requestedRequests)}<small>{releaseCount(segment.outcomes.useful)} useful · {releaseCount(segment.outcomes.confidentError)} confident errors</small></td><td>{candidate ? <>{releaseCount(candidate.executedRequests)} / {releaseCount(candidate.requestedRequests)}<small>{releaseCount(candidate.outcomes.useful)} useful · {releaseCount(candidate.outcomes.confidentError)} confident errors</small></> : 'No requests'}</td></tr>; })}</tbody></table></div>
            <ReleasePager label="customer groups" page={groupPage} total={receipt.incumbent.segments.length} pageSize={2} onPage={page => onSelection({ groupPage: page })} />
            <p className="release-desk-copy">Only completed requests contribute outcomes. The groups differ in size; use Results to compare rates.</p>
          </>} /> : <ReleaseNotice title={canary.observations.length ? 'Selected week unavailable' : 'No results yet'}>{canary.observations.length ? 'Choose the latest test week to inspect retained results.' : 'Requests can begin in Week ' + canary.availableWeek + '; results depend on paying customers and available serving compute.'}</ReleaseNotice>}
        </>)}
      </div>)}
    </div>
  </section>;
}

function ReleaseCapacity({ game, onOpenPanel, storedPage, onPage }: Pick<StudioReleaseDeskProps, 'game' | 'onOpenPanel'> & { storedPage: number; onPage: (page: number) => void }) {
  const workforce = getWorkforce(game, game.playerCompanyId), fleet = game.slices.compute.fleets[game.playerCompanyId], pools = getComputePools(game, game.playerCompanyId);
  const page = Math.min(storedPage, Math.max(0, Math.ceil(pools.length / PAGE_SIZE) - 1));
  return <section className="release-desk-card" aria-labelledby="release-capacity-heading"><header className="release-desk-card-heading"><div><h3 id="release-capacity-heading">Room to release</h3><p>Limits shared with existing customers and signed work.</p></div><Server size={22} aria-hidden="true" /></header><div className="release-desk-card-body">
    <dl className="release-desk-facts"><ReleaseFact label="Team Design output">{formatWorkPoints(workforce.capacity.ml)} points / week</ReleaseFact><ReleaseFact label="Infrastructure output">{formatWorkPoints(workforce.capacity.infrastructure)} points / week</ReleaseFact><ReleaseFact label="Serving ceiling">{formatUnits(fleet.allocation.serving)} CUw / week</ReleaseFact><ReleaseFact label="Development ceiling">{formatUnits(fleet.allocation.development)} CUw / week</ReleaseFact></dl>
    <div className="release-desk-table-scroll"><table className="release-desk-table"><caption>Connected compute pools</caption><thead><tr><th scope="col">Pool</th><th scope="col">Usable compute</th><th scope="col">Connected memory</th></tr></thead><tbody>{pools.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(pool => <tr key={pool.id}><th scope="row">{pool.name}<small>{pool.ownership === 'cloud' ? 'Cloud' : 'Owned'}{pool.bottleneck ? ' · ' + pool.bottleneck : ''}</small></th><td>{formatUnits(pool.capacityCU)} CU</td><td>{formatUnits(pool.memoryMU)} MU</td></tr>)}</tbody></table></div>
    {!pools.length && <p className="release-desk-copy">No connected pool is online.</p>}<ReleasePager label="compute pools" page={page} total={pools.length} onPage={onPage} />
    <p className="release-desk-copy">Preparation uses development compute and Design output. Live tests need serving compute and memory for both models; actual grants can be below these shared limits.</p>
    <div className="release-desk-links"><ReleaseLink panel="compute" onOpenPanel={onOpenPanel}>Allocate compute</ReleaseLink><ReleaseLink panel="people" onOpenPanel={onOpenPanel}>View team output</ReleaseLink></div>
  </div></section>;
}

function PreparedRecord({ release, game }: { release: PreparedRelease; game: GameState }) {
  return <section className="release-desk-card" data-release-record={release.id}><header className="release-desk-card-heading"><div><span className="release-desk-kicker">Recorded preparation</span><h3>{modelName(game, release.sourceModelId)} <ArrowRight size={16} aria-label="to" /> {modelName(game, release.candidateModelId)}</h3></div><ReleaseStatus>{release.status}</ReleaseStatus></header><div className="release-desk-card-body">
    <dl className="release-desk-facts"><ReleaseFact label="Started">Week {release.startedWeek}</ReleaseFact><ReleaseFact label="Released">{release.releasedWeek !== null ? 'Week ' + release.releasedWeek : 'Not released'}</ReleaseFact><ReleaseFact label="Development work">{formatUnits(release.completedWork)} / {formatUnits(release.requiredWork)} CUw</ReleaseFact><ReleaseFact label="Design preparation">{formatWorkPoints(release.completedStaff)} / {formatWorkPoints(release.requiredStaff)} points</ReleaseFact><ReleaseFact label="GPU work used">{formatUnits(release.physicalWork)} CUw</ReleaseFact><ReleaseFact label="Switch-back deadline">{release.rollbackExpiresWeek === null ? 'Starts after handover' : 'Week ' + release.rollbackExpiresWeek}</ReleaseFact></dl>
    {release.rollback && <ReleaseNotice title={'Return preparation · ' + release.rollback.status}>{release.rollback.lastBottleneck || (release.rollback.restoredWeek !== null ? 'Previous model restored in Week ' + release.rollback.restoredWeek + '.' : 'The original deadline remains in effect.')}</ReleaseNotice>}
    <p className="release-desk-id">{release.id}</p>
  </div></section>;
}

export function ReleaseHistory({ product, view, canaries, selection, onSelection, reports, onReport, ...props }: StudioReleaseDeskProps & {
  product: ProductOffer; view: PreparedView; canaries: CanaryViewRecord[]; selection: HistorySelection; onSelection: (selection: HistorySelection) => void;
  reports: Record<string, ReportSelection>; onReport: (id: string, patch: Partial<ReportSelection>) => void;
}) {
  const { game } = props;
  const rehearsals = Object.values(game.slices.products.releaseRehearsals ?? {}).filter(item => item.productId === product.id).sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id));
  const records = selection.kind === 'releases' ? view.releases : selection.kind === 'rehearsals' ? rehearsals : canaries;
  const page = Math.min(selection.pages[selection.kind] ?? 0, Math.max(0, Math.ceil(records.length / PAGE_SIZE) - 1));
  const chosen = selection.records[selection.kind] ?? records[0]?.id;
  const selected = records.find(item => item.id === chosen);
  const label = (item: typeof records[number]) => modelName(game, item.candidateModelId);
  const kinds = [{ id: 'releases', label: 'Preparations (' + view.releases.length + ')' }, { id: 'rehearsals', label: 'Rehearsals (' + rehearsals.length + ')' }, { id: 'canaries', label: 'Live tests (' + canaries.length + ')' }];
  const choosePage = (next: number) => onSelection({ ...selection, pages: { ...selection.pages, [selection.kind]: next }, records: { ...selection.records, [selection.kind]: records[next * PAGE_SIZE]?.id } });
  return <section className="release-history-workspace" aria-label="Release history">
    <ReleaseTabs id="release-history-kind" label="History type" value={selection.kind} options={kinds} onChange={kind => onSelection({ ...selection, kind: kind as HistoryKind })} />
    {kinds.map(kind => <div key={kind.id} id={'release-history-kind-panel-' + kind.id} role="tabpanel" aria-labelledby={'release-history-kind-tab-' + kind.id} hidden={selection.kind !== kind.id}>
      {selection.kind === kind.id && <div className="release-history-layout"><div className="release-record-browser">
        <div className="release-record-list" role="group" aria-label="Choose one release record">{records.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(item => <button type="button" key={item.id} aria-pressed={chosen === item.id} onClick={() => onSelection({ ...selection, records: { ...selection.records, [selection.kind]: item.id } })}><strong>{label(item)}</strong><span>Week {item.startedWeek} · {item.status}</span></button>)}</div>
        <ReleasePager label="release records" page={page} total={records.length} onPage={choosePage} />
        {!records.length && <p className="release-desk-copy">No records in this category yet.</p>}
      </div><div className="release-record-evidence">{!selected ? <ReleaseNotice>{chosen ? 'The selected record is no longer available. Choose another record.' : 'Choose a record to inspect its work and evidence.'}</ReleaseNotice>
        : selection.kind === 'releases' ? <PreparedRecord release={selected as PreparedRelease} game={game} />
          : selection.kind === 'rehearsals' ? <section className="release-desk-card" data-release-record={selected.id}><div className="release-desk-card-body"><RehearsalEvidence {...props} rehearsal={selected as ReleaseRehearsal} pane={selection.rehearsalViews?.[selected.id] ?? 'work'} onPane={pane => onSelection({ ...selection, rehearsalViews: { ...selection.rehearsalViews, [selected.id]: pane } })} /></div></section>
            : <CanaryReport {...props} canary={selected as CanaryViewRecord} rules={getCanaryView(game, product.id).rules} historical selection={reports[selected.id] ?? { pane: 'results', week: null }} onSelection={patch => onReport(selected.id, patch)} />}</div></div>}
    </div>)}
  </section>;
}

const publicViews = [{ id: 'prepare', label: 'Prepare' }, { id: 'live', label: 'Live test' }, { id: 'history', label: 'History' }, { id: 'capacity', label: 'Capacity' }] as const;
function initialSelection(game: GameState, productId: string): ProductDeskSelection {
  const hasCanary = Object.values(game.slices.products.canaryReleases ?? {}).some(item => item.productId === productId);
  return { pane: hasCanary ? 'live' : 'prepare', liveSetup: false, capacityPage: 0, history: { kind: 'releases', pages: {}, records: {} } };
}

/** Drafts and view choices outlive conditional report/form surfaces and product switches. */
export function PublicReleaseWorkspace(props: StudioReleaseDeskProps) {
  const { game, onOpenPanel } = props;
  const products = Object.values(game.slices.products.offers).filter(product => product.companyId === game.playerCompanyId);
  const initialProduct = products.find(product => product.status === 'active')?.id ?? products[0]?.id ?? '';
  const [productId, setProductId] = useState(initialProduct);
  const [drafts, setDrafts] = useState<Record<string, PublicDraft>>({});
  const [selections, setSelections] = useState<Record<string, ProductDeskSelection>>(() => ({ [initialProduct]: initialSelection(game, initialProduct) }));
  const [reports, setReports] = useState<Record<string, ReportSelection>>({});
  const selectedProduct = products.find(product => product.id === productId);
  const canaryView = useMemo(() => getCanaryView(game, selectedProduct?.id), [game, selectedProduct?.id]);
  const prepared = useMemo(() => selectedProduct ? getPreparedReleaseView(game, selectedProduct.id) : null, [game, selectedProduct?.id]);
  const draft = drafts[productId] ?? { candidateId: '', releaseId: '', shareBps: 1000, sampleFloor: String(canaryView.rules.minimumSample), budgetCUw: '1' };
  const selection = selections[productId] ?? initialSelection(game, productId);
  const onDraft = (patch: Partial<PublicDraft>) => setDrafts(previous => ({ ...previous, [productId]: { ...draft, ...patch } }));
  const onSelection = (patch: Partial<ProductDeskSelection>) => setSelections(previous => ({ ...previous, [productId]: { ...selection, ...patch } }));
  const onReport = (id: string, patch: Partial<ReportSelection>) => setReports(previous => ({ ...previous, [id]: { ...(previous[id] ?? { pane: 'results', week: null }), ...patch } }));
  const canaries = [...canaryView.canaries].sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id)), current = canaries[0];
  const ongoing = Object.values(game.slices.products.releaseRehearsals ?? {}).find(item => item.productId === productId && item.status !== 'complete');
  const openHistory = (id: string) => onSelection({ pane: 'history', history: { ...selection.history, kind: 'rehearsals', records: { ...selection.history.records, rehearsals: id } } });
  const openLive = () => onSelection({ pane: 'live', liveSetup: true });
  return <div id="public-release" className="release-public-workspace">
    <div className="release-public-sidebar">
    <div className="release-desk-toolbar"><label className="release-desk-field release-desk-product-select" htmlFor="release-product">Public product<select id="release-product" value={productId} onChange={event => {
      const next = event.target.value; setProductId(next); setSelections(previous => previous[next] ? previous : { ...previous, [next]: initialSelection(game, next) });
    }} disabled={!products.length}><option value="">{products.length ? 'Choose a public product' : 'Deploy a product to begin'}</option>{productId && !selectedProduct && <option value={productId}>Saved product is no longer available</option>}{products.map(product => <option value={product.id} key={product.id}>{product.name} · {productKind(product.kind)}</option>)}</select></label><div className="release-desk-toolbar-meta">{selectedProduct && <ReleaseStatus tone={selectedProduct.status === 'active' ? 'good' : 'neutral'}>{selectedProduct.status === 'active' ? 'Product active' : selectedProduct.status === 'paused' ? 'Product paused' : 'Deploying'}</ReleaseStatus>}<span>Week {game.week}</span></div></div>
    {selectedProduct && prepared && <ReleaseDecision {...props} product={selectedProduct} view={prepared} canary={current} ongoing={ongoing} />}
    </div>
    {!selectedProduct || !prepared ? <div className="release-desk-empty"><Rocket size={32} aria-hidden="true" /><h3>{products.length ? 'Choose a product to review' : 'Start with a deployed product'}</h3><p>{productId ? 'This product is no longer available. Choose another product; your other drafts stay saved.' : 'A public product needs a tested replacement before release preparation.'}</p><div className="release-desk-links"><ReleaseLink panel="product" onOpenPanel={onOpenPanel}>Set up a chat product</ReleaseLink><ReleaseLink panel="developer-api" onOpenPanel={onOpenPanel}>Set up developer API</ReleaseLink></div></div> : <div className="release-public-content">
      <div className="release-public-nav"><ReleaseTabs id="release-public-views" label="Public release view" value={selection.pane} options={publicViews} onChange={pane => onSelection({ pane: pane as PublicPane })} />
      {selection.pane === 'live' && current && !current.canStop && <div className="release-live-choice" role="group" aria-label="Live test task"><button type="button" aria-pressed={!selection.liveSetup} onClick={() => onSelection({ liveSetup: false })}>Latest results</button><button type="button" aria-pressed={selection.liveSetup} onClick={() => onSelection({ liveSetup: true })}>Start a live test</button></div>}</div>
      {publicViews.map(tab => <div key={tab.id} id={'release-public-views-panel-' + tab.id} role="tabpanel" aria-labelledby={'release-public-views-tab-' + tab.id} hidden={selection.pane !== tab.id}>
        {selection.pane === tab.id && (tab.id === 'prepare' ? <PreparedPath {...props} product={selectedProduct} view={prepared} draft={draft} onDraft={onDraft} onEvidence={openHistory} onLiveTest={openLive} />
          : tab.id === 'capacity' ? <ReleaseCapacity game={game} onOpenPanel={onOpenPanel} storedPage={selection.capacityPage} onPage={capacityPage => onSelection({ capacityPage })} />
            : tab.id === 'history' ? <ReleaseHistory {...props} product={selectedProduct} view={prepared} canaries={canaries} selection={selection.history} onSelection={history => onSelection({ history })} reports={reports} onReport={onReport} />
              : <div className="release-live-workspace">
                {current && (!selection.liveSetup || current.canStop) ? <CanaryReport {...props} canary={current} rules={canaryView.rules} selection={reports[current.id] ?? { pane: 'results', week: null }} onSelection={patch => onReport(current.id, patch)} />
                  : <CanaryStart {...props} view={canaryView} draft={draft} onDraft={onDraft} />}
              </div>)}
      </div>)}
    </div>}
  </div>;
}

const RetainedPublicReleaseWorkspace = memo(function RetainedPublicReleaseWorkspace(props: StudioReleaseDeskProps) {
  return props.active === false ? null : <PublicReleaseWorkspace {...props} />;
}, retainedReleasePropsEqual);

function ReleaseDeskContent(props: StudioReleaseDeskProps) {
  const [mode, setMode] = useState<'public' | 'appliance'>('public');
  return <section id="release-desk" className="release-desk" aria-label="Release desk">
    <div className="release-desk-intro release-workspace-intro"><div className="release-desk-modes" role="group" aria-label="Release workspace"><button type="button" aria-pressed={mode === 'public'} aria-controls="release-public-panel" onClick={() => setMode('public')}><FlaskConical size={15} aria-hidden="true" /> Public rollout</button><button type="button" aria-pressed={mode === 'appliance'} aria-controls="release-appliance-panel" onClick={() => setMode('appliance')}><ClipboardCheck size={15} aria-hidden="true" /> Private appliance</button></div></div>
    <div id="release-public-panel" hidden={mode !== 'public'}><RetainedPublicReleaseWorkspace {...props} active={mode === 'public'} /></div>
    <div id="release-appliance-panel" hidden={mode !== 'appliance'}><StudioPrivateAppliance {...props} active={mode === 'appliance'} /></div>
  </section>;
}

/** Keep visited drafts mounted, while an unseen or hidden desk performs no new selectors or quotes. */
export const StudioReleaseDesk = memo(function StudioReleaseDesk(props: StudioReleaseDeskProps) {
  return props.active === false ? <section id="release-desk" className="release-desk" aria-label="Release desk" /> : <ReleaseDeskContent {...props} />;
}, retainedReleasePropsEqual);

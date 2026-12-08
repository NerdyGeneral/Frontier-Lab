'use client';

import { useId, useMemo, useState } from 'react';
import { SLOT_DEFINITIONS } from '../content/slots';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import { isRetiredSlot, SLOT_IDS, type SlotId } from '../contracts/fleet';
import type { ModelVersion } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { getPublicTrustOverview } from '../modules/incidents';
import { governanceCorruptionBps, isGovernanceProtected } from '../modules/governance-profile';
import { getModelServingCost } from '../modules/model-serving-costs';
import { manualModelOffline } from '../modules/world-model-availability';
import { slotUnlockReason } from '../modules/slot-math';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, Section } from './components';
import { getFleetListRows, getFleetModelViews, isIdleUntestedCheckpoint } from './fleet-view';
import { annualRisk, ModelSlotCard, slotScore } from './model-slot-card';
import { humanizeDesignRequirement } from './model-design-insights';
import type { PanelProps } from './panels';
import { useStudioFleetSelection, useStudioEntryTask } from './studio-interaction-context';
import { ModelTechnologyEvidence } from './research-era-view';
import { ModelServingCostDetails } from './model-serving-controls';
import { SystemWorkspace, systemWorkspaceIds } from './system-workspace';
import { WorkspacePager } from './workspace-views';

const modelStatus = { checkpoint: 'Checkpoint', evaluated: 'Evaluated', released: 'Released' } as const;
const pageSize = 6;
const slotKey = (slotId: SlotId) => 'slot:' + slotId;
type FleetModelDetails = ReturnType<typeof getFleetModelViews>[number]['details'];

function evidenceName(report: FleetModelDetails['reports'][number]): string {
  return EVALUATION_SUITES.find(suite => suite.id === (report.suiteId ?? 'basic-conversation-1'))?.name ?? 'Held-out evaluation';
}

function FleetHistory({ game, record }: { game: PanelProps['game']; record: FleetModelDetails }) {
  const [page, setPage] = useState(0);
  const storedAssignments = [...record.assignments, ...record.retiredAssignments];
  const entries: { key: string; week: number; label: string; href?: string }[] = [
    ...record.assignments.map(assignment => ({ key: assignment.id, week: assignment.assignedWeek, label: `Assigned to ${SLOT_DEFINITIONS[assignment.slotId].name}` })),
    ...record.retiredAssignments.map(assignment => ({ key: assignment.id, week: assignment.assignedWeek,
      label: `${SLOT_DEFINITIONS[assignment.slotId].name} · Retired assignment`, href: '#fleet/' + assignment.slotId })),
    ...record.archive.map((entry, index) => ({ key: 'archive:' + index, week: entry.toWeek, label: `Left ${SLOT_DEFINITIONS[entry.slotId].name} · ${entry.incidents} incidents · ${entry.faults} faults` })),
    ...record.incidents.map(incident => ({ key: incident.id, week: incident.week, label: 'Incident · ' + incident.type.replaceAll('-', ' '), href: '#public-trust/' + encodeURIComponent(incident.id) })),
    ...game.slices.fleet.automationLog.filter(entry => storedAssignments.some(assignment => assignment.id === entry.assignmentId && entry.week >= assignment.assignedWeek)
      || record.archive.some(assignment => isRetiredSlot(assignment.slotId) && assignment.assignmentId === entry.assignmentId
        && entry.week >= assignment.fromWeek && entry.week <= assignment.toWeek))
      .map(entry => ({ key: entry.id, week: entry.week, label: entry.message })),
  ].sort((a, b) => b.week - a.week || a.key.localeCompare(b.key));
  const current = Math.min(page, Math.max(0, Math.ceil(entries.length / pageSize) - 1));
  return entries.length ? <><ol className="fleet-history" aria-label="Fleet model history">{entries.slice(current * pageSize, (current + 1) * pageSize).map(entry => <li key={entry.key}>
    <span>Week {entry.week}</span>{entry.href ? <a href={entry.href}>{entry.label}</a> : <span>{entry.label}</span>}</li>)}</ol>
    <WorkspacePager label="Fleet model history" page={current} count={entries.length} size={pageSize} onChange={setPage} /></>
    : <p className="small-note">This version has no assignments, automation or incidents on record.</p>;
}

function FleetProductActions({ game, canAct, onQueue, offer }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  offer: FleetModelDetails['offers'][number];
}) {
  const id = encodeURIComponent(offer.id);
  const rollback = Object.values(game.slices.products.preparedReleases ?? {}).find(release => release.companyId === game.playerCompanyId && release.productId === offer.id
    && release.status === 'released' && release.rollbackExpiresWeek !== null && release.rollbackExpiresWeek >= game.week + 1 && !release.rollback);
  const destination = offer.kind === 'basic-chat' ? '#product/replace/' : offer.kind === 'developer-api' ? '#developer-api/replace/' : '#business-commitments';
  return <div className="fleet-product-action"><strong>{offer.name}</strong><div className="fleet-slot-links">
    <a className="studio-link-button" href={offer.kind === 'business-docs' ? destination : destination + id}>{offer.kind === 'business-docs' ? 'Open product' : 'Choose replacement'}</a>
    {rollback && <ActionControl game={game} payload={{ kind: 'start_release_rollback', releaseId: rollback.id }} label="Prepare product rollback" canAct={canAct} onQueue={onQueue} compact />}
    <ActionControl game={game} payload={{ kind: 'retire_product', productId: offer.id }} label="Retire product" canAct={canAct} onQueue={onQueue} compact />
  </div></div>;
}

export function FleetPanel(props: PanelProps) {
  const { game } = props, id = useId(), owner = game.playerCompanyId;
  const governance = game.slices.world?.unlockedWeek != null;
  const navigation = useStudioFleetSelection(), focused = useStudioEntryTask() === 'fill-slot';
  const models = useMemo(() => Object.values(game.slices.models.versions).filter(model => model.companyId === owner)
    .sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.name.localeCompare(b.name)), [game, owner]);
  const modeled = useMemo(() => getFleetModelViews(game, models), [game, models]);
  const assignments = Object.values(game.slices.fleet.assignments).filter(item => item.companyId === owner && !isRetiredSlot(item.slotId));
  const [selectedId, setSelected] = useState<string | null>(null);
  const [selectedSlot, setSlot] = useState<SlotId>('research-assistant');
  const [tab, setTab] = useState('overview');
  const [slotVisited, setSlotVisited] = useState(false);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const [workingOnly, setWorking] = useState(false);
  const [showCheckpoints, setShowCheckpoints] = useState(false);
  const [handledIntent, setHandledIntent] = useState<number>();
  const [missing, setMissing] = useState<string>();
  const [previouslyFocused, setPreviouslyFocused] = useState(false);
  const pending = navigation && (navigation.kind === 'slot' || navigation.kind === 'fleet-model') && navigation.intentId !== handledIntent ? navigation : null;
  if (pending) {
    setHandledIntent(pending.intentId); setMissing(pending.unavailableReason);
    const requestedModel = pending.kind === 'slot' ? assignments.find(assignment => assignment.slotId === pending.slotId)?.modelId : pending.modelId;
    if (pending.kind === 'slot') {
      if (!isRetiredSlot(pending.slotId)) setSlot(pending.slotId);
      setSelected(requestedModel ?? slotKey(pending.slotId)); setTab('slots'); setSlotVisited(true);
    } else { setSelected(pending.modelId); setTab('overview'); }
    const requested = modeled.find(view => view.model.id === requestedModel);
    const revealCheckpoints = showCheckpoints || (!!requested && isIdleUntestedCheckpoint(requested));
    setQuery(''); setWorking(false); setShowCheckpoints(revealCheckpoints);
    const order = getFleetListRows(modeled, { workingOnly: false, showCheckpoints: revealCheckpoints, query: '' });
    setPage(Math.max(0, Math.floor(order.findIndex(view => view.model.id === requestedModel) / pageSize)));
  }
  if (previouslyFocused !== focused) {
    setPreviouslyFocused(focused);
    if (focused) { setTab('slots'); setSlotVisited(true); }
  }
  const effectiveId = selectedId ?? models[0]?.id ?? slotKey(selectedSlot);
  const record = modeled.find(item => item.model.id === effectiveId);
  const companySlots = SLOT_IDS.filter(slotId => !isRetiredSlot(slotId) && SLOT_DEFINITIONS[slotId].scope === 'company');
  const slots = companySlots.filter(slotId => !assignments.some(item => item.slotId === slotId));
  const explicitSlot = SLOT_IDS.find(slotId => slotKey(slotId) === effectiveId);
  const activeSlot = explicitSlot ?? selectedSlot;
  const trust = getPublicTrustOverview(game);
  const activeReceipt = Object.values(game.slices.fleet.receipts).find(receipt => assignments.some(item => item.id === receipt.assignmentId) && receipt.week === game.week && receipt.bottleneck);
  const pendingLogs = Object.values(game.slices.data.operationalLogs?.[owner] ?? {}).reduce((total, bucket) => total + bucket.units, 0);
  const working = modeled.filter(({ details }) => details.working);
  const normalizedQuery = query.trim().toLocaleLowerCase('en-US');
  const visible = getFleetListRows(modeled, { workingOnly, showCheckpoints, query });
  const hiddenCheckpoints = showCheckpoints ? 0 : modeled.filter(isIdleUntestedCheckpoint).length;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / pageSize) - 1));
  const pageRows = visible.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const slotRows = workingOnly ? [] : slots.filter(slotId => (!slotUnlockReason(game, owner, slotId) || activeSlot === slotId)
    && (!normalizedQuery || SLOT_DEFINITIONS[slotId].name.toLocaleLowerCase('en-US').includes(normalizedQuery)));
  const select = (itemId: string) => {
    setMissing(undefined); setSelected(itemId);
    const selected = SLOT_IDS.find(slotId => slotKey(slotId) === itemId);
    if (selected) { setSlot(selected); setTab('slots'); setSlotVisited(true); }
    else if (!focused) setTab('overview');
  };
  const activeModel = record?.model;
  const selectedOffline = !!activeModel && manualModelOffline(game, activeModel.id);
  const detailAvailable = !!(activeModel || explicitSlot) && !missing;
  const tabs = [
    { id: 'overview', label: 'Overview', hidden: !record, content: record && <>
      <Metrics><Metric label="Model family">{record.model.family}</Metric><Metric label="Saved">{record.model.createdWeek === undefined ? 'Starting version' : `Week ${record.model.createdWeek}`}</Metric>
        <Metric label="Incidents · last 12 weeks">{record.details.incidents.filter(item => item.week > game.week - 12).length}</Metric>
        <Metric label="Corruption">{governance ? slotScore(governanceCorruptionBps(game, record.model.id)) + '%' : <span title="Arrives with Containment">—</span>}</Metric></Metrics>
      {selectedOffline && <p className="small-note" role="status">Offline for serving. Configured assignments are listed below.</p>}
      <p className="small-heading">Evidence</p>{record.details.reports.length ? <ul className="fleet-evidence">{record.details.reports.slice(0, 6).map(report => <li key={report.id}>
        <a href={'#models/report/' + encodeURIComponent(report.id)}>{evidenceName(report)} · Week {report.week}</a></li>)}</ul> : <p className="small-note">No saved evaluations.</p>}
      <ModelTechnologyEvidence game={game} modelId={record.model.id} />
      <p className="small-heading">Where it works</p>{record.details.assignments.map(assignment => assignment.siteId && SLOT_DEFINITIONS[assignment.slotId].scope === 'fab'
        ? <a className="studio-surface-button" key={assignment.id} href={'#fabs/' + encodeURIComponent(assignment.siteId)}>{SLOT_DEFINITIONS[assignment.slotId].name} · {game.slices.industry.fabs[assignment.siteId]?.name ?? 'Fab'} · {assignment.status}</a>
        : <button key={assignment.id} type="button" className="studio-surface-button" onClick={() => { setSlot(assignment.slotId); setTab('slots'); setSlotVisited(true); }}>{SLOT_DEFINITIONS[assignment.slotId].name} · {assignment.status}</button>)}
      {record.details.offers.map(offer => <FleetProductActions key={offer.id} {...props} offer={offer} />)}
      {record.details.routes.map(({ offer, running }) => <p key={'route:' + offer.id} className="small-note">
        <a href={offer.kind === 'developer-api' ? '#developer-api' : offer.kind === 'business-docs' ? '#business-commitments' : '#product'}>{offer.name}</a>
        {' · Secondary routing' + (running ? '' : ' · Inactive')}
      </p>)}
      {record.details.agents.map(job => <p key={job.id} className="small-note">{job.terms.name} · <a href="#agents">Agent workflows</a></p>)}
      {record.details.canaries.map(canary => <p key={canary.id} className="small-note">Canary on {game.slices.products.offers[canary.productId]?.name} · <a href="#release-desk">Release desk</a></p>)}
      {!record.details.offers.length && !record.details.routes.length && !record.details.assignments.length && !record.details.agents.length && !record.details.canaries.length && <p className="small-note">This version is idle.</p>}
      <div className="fleet-slot-links"><a className="studio-link-button" href="#model-corpus-compare">Compare models</a></div>
    </> },
    { id: 'slots', label: 'Model slot', content: slotVisited && <>
      {!isRetiredSlot(activeSlot) && <label className="line-control fleet-slot-select" htmlFor={id + '-slot'}>Job<select id={id + '-slot'} value={activeSlot} onChange={event => {
        const slotId = event.target.value as SlotId;
        setSlot(slotId); if (explicitSlot) setSelected(slotKey(slotId));
      }}>{(companySlots.includes(activeSlot) ? companySlots : [...companySlots, activeSlot]).map(slotId => <option key={slotId} value={slotId}>{SLOT_DEFINITIONS[slotId].name}</option>)}</select></label>}
      <ModelSlotCard key={activeSlot + ':' + (activeModel?.id ?? 'slot')} {...props} slotId={activeSlot} candidateId={activeModel?.id} primary={focused} />
    </> },
    { id: 'economics', label: 'Economics', hidden: !record, content: record && <><Metrics>
      <Metric label="Product income · this week">{formatMoney(record.details.incomeCents)}</Metric><Metric label="Estimated weekly slot savings">{formatMoney(record.details.savingsCents)}</Metric>
      <Metric label="Physical serving work">{formatUnits(record.details.servingWork)} CUw</Metric><Metric label="Resident memory">{formatUnits(record.model.residentMU)} MU</Metric>
      <Metric label="Human oversight">{formatWorkPoints(record.details.oversight)} points</Metric><Metric label="Expected annual risk">{annualRisk(record.details.riskMicro)}</Metric>
    </Metrics><ModelServingCostDetails game={game} modelId={record.model.id} /></> },
    { id: 'history', label: 'History', hidden: !record, content: record && <FleetHistory key={activeModel?.id} game={game} record={record.details} /> },
  ];
  const tableSelection = (model: ModelVersion) => {
    select(model.id);
    requestAnimationFrame(() => document.getElementById(systemWorkspaceIds(id).detail)?.focus({ preventScroll: true }));
  };
  return <Section id="fleet" title="Fleet" className="fleet-panel"><SystemWorkspace id={id} label="Fleet models" view="fleet" listLabel="Saved models and empty slots"
    status={{ label: 'Fleet status', items: [
      { id: 'working', label: 'Models working', value: working.length },
      { id: 'serving', label: 'Serving CU on slots', value: `${formatUnits(game.slices.compute.fleets[owner].lastOperationsWork)} of ${formatUnits(game.slices.compute.fleets[owner].allocation.serving)}` },
      { id: 'risk', label: 'Expected incidents / year', value: annualRisk(trust.expectedIncidentsMicro) },
      { id: 'logs', label: 'Logs waiting', value: `${pendingLogs.toLocaleString('en-US')} units` },
      ...(activeReceipt ? [{ id: 'blocked', label: 'Slot work limited', value: activeReceipt.bottleneck, bottleneck: true }] : []),
    ] }}
    toolbar={<div className="fleet-toolbar"><label htmlFor={id + '-search'}>Find a model<input id={id + '-search'} type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
      <label className="checkbox-control"><input type="checkbox" checked={workingOnly} onChange={event => { setWorking(event.target.checked); setPage(0); }} /><span>Working models only</span></label>
      <label className="checkbox-control"><input type="checkbox" checked={showCheckpoints} onChange={event => { setShowCheckpoints(event.target.checked); setPage(0); }} /><span>Show checkpoints{hiddenCheckpoints > 0 && ` (${hiddenCheckpoints} hidden)`}</span></label></div>}
    alternateView={<div className="fleet-desktop-table"><table><caption className="visually-hidden">Saved model versions with current uses, economics and risk</caption>
      <thead><tr><th scope="col">Model and evidence</th><th scope="col">Assignments</th><th scope="col">Earns / saves</th><th scope="col">Serving cost</th><th scope="col">Risk</th>{governance && <th scope="col">Corruption</th>}</tr></thead>
      <tbody>{pageRows.map(({ model, details }) => {
        const cost = getModelServingCost(game, model.id);
        return <tr key={model.id} data-selected={effectiveId === model.id || undefined}>
        <th scope="row"><button type="button" aria-pressed={effectiveId === model.id} aria-controls={systemWorkspaceIds(id).detail} onClick={() => tableSelection(model)}>{model.name}</button>
          <small>{model.family} · {manualModelOffline(game, model.id) ? 'Offline' : modelStatus[model.status]}{model.createdWeek !== undefined && ` · Week ${model.createdWeek}`}</small><small>{details.reports.length} tests</small></th>
        <td>{[...details.assignments.map(item => SLOT_DEFINITIONS[item.slotId].name), ...details.offers.map(item => item.name),
          ...details.routes.map(({ offer, running }) => offer.name + ' · Secondary routing' + (running ? '' : ' · Inactive')),
          ...(details.agents.length ? ['Agent workflows'] : []), ...(details.canaries.length ? ['Canary'] : [])].join(', ') || 'Idle'}</td>
        <td><span className="fleet-table-value">{formatMoney(details.incomeCents)}</span>{details.savingsCents > 0 && <small><span className="fleet-table-value">{formatMoney(details.savingsCents)}</span> est. savings</small>}</td>
        <td><span className="fleet-table-value">{cost ? formatMoney(cost.totalCents) : '—'}</span><small>{cost ? <>Week {cost.week} · <span className="fleet-table-value">{formatUnits(cost.physicalCUw)} CUw</span></> : 'Awaiting a metered week'}</small>
          {!!cost?.sharedWorkloads.length && <small>Shared runs in Economics</small>}</td>
        <td><span className="fleet-table-value">{annualRisk(details.riskMicro)} / yr</span><small>{details.incidents.filter(incident => incident.week > game.week - 12).length} incidents · 12 wk</small></td>
        {governance && <td><a className="fleet-table-value" href={'#world-containment/model/' + encodeURIComponent(model.id)}>{slotScore(governanceCorruptionBps(game, model.id))}%</a>{isGovernanceProtected(game, model.id) && <small className="world-protected">Protected</small>}</td>}
      </tr>; })}</tbody></table></div>}
    groups={[{ id: 'models', items: pageRows.map(({ model, details }) => ({ id: model.id, title: model.name, className: 'fleet-model-card',
      badge: { label: manualModelOffline(game, model.id) ? 'Offline' : modelStatus[model.status] }, meta: `${details.assignments.map(assignment => SLOT_DEFINITIONS[assignment.slotId].name).join(', ') || details.offers.map(offer => offer.name).join(', ') || details.routes.map(({ offer }) => offer.name + ' · Secondary routing').join(', ') || 'Idle'} · ${formatMoney(details.incomeCents)} · ${formatUnits(details.servingWork)} CUw` })) },
      { id: 'slots', label: 'Empty slots', items: slotRows.map(slotId => {
        const reason = slotUnlockReason(game, owner, slotId);
        return { id: slotKey(slotId), title: SLOT_DEFINITIONS[slotId].name, badge: { label: 'Empty slot' }, lockedReason: reason ? humanizeDesignRequirement(reason) : null };
      }) }]}
    selectedId={effectiveId} onSelect={select} empty={<p className="small-note">No models match these filters.</p>}
    listFooter={<WorkspacePager label="Fleet model pages" page={currentPage} count={visible.length} size={pageSize} onChange={setPage} />}
    detail={detailAvailable ? { title: activeModel?.name ?? SLOT_DEFINITIONS[activeSlot].name, badge: activeModel ? { label: selectedOffline ? 'Offline' : modelStatus[activeModel.status] } : undefined,
      tabsLabel: 'Fleet detail views', tabs, activeTab: tab, onTabChange: next => { setTab(next); if (next === 'slots') setSlotVisited(true); } } : null}
    listReturnLabel={null} placeholder={<p className="small-note" role="status">{missing ?? 'Choose a model or slot to inspect it.'}</p>} />
  </Section>;
}

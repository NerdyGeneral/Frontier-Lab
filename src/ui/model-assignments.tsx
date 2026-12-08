'use client';

import { useState } from 'react';
import { SLOT_DEFINITIONS } from '../content/slots';
import { isRetiredSlot, SLOT_IDS, type SlotId } from '../contracts/fleet';
import type { ModelVersion } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { governanceCorruptionBps, isGovernanceProtected } from '../modules/governance-profile';
import { getPublicTrustOverview } from '../modules/incidents';
import { slotUnlockReason } from '../modules/slot-math';
import { manualModelOffline } from '../modules/world-model-availability';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics } from './components';
import { getFleetModelViews } from './fleet-view';
import { humanizeDesignRequirement } from './model-design-insights';
import { ModelServingCostDetails } from './model-serving-controls';
import { annualRisk, ModelSlotCard, slotScore } from './model-slot-card';
import type { PanelProps } from './panels';
import { WorkspacePager } from './workspace-views';

type ActionProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;
type FleetModelDetails = ReturnType<typeof getFleetModelViews>[number]['details'];
const HISTORY_PAGE = 6;

/** Assignments, incidents and automation for one version, newest first. */
function WorkHistory({ game, record }: { game: PanelProps['game']; record: FleetModelDetails }) {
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
  const current = Math.min(page, Math.max(0, Math.ceil(entries.length / HISTORY_PAGE) - 1));
  return entries.length ? <><ol className="fleet-history" aria-label="Work history">{entries.slice(current * HISTORY_PAGE, (current + 1) * HISTORY_PAGE).map(entry => <li key={entry.key}>
    <span>Week {entry.week}</span>{entry.href ? <a href={entry.href}>{entry.label}</a> : <span>{entry.label}</span>}</li>)}</ol>
    <WorkspacePager label="Work history" page={current} count={entries.length} size={HISTORY_PAGE} onChange={setPage} /></>
    : <p className="small-note">This version has no assignments, automation or incidents on record.</p>;
}

/** Replace, roll back or retire an offer this model serves: where the old Fleet panel allowed it. */
function OfferActions({ game, canAct, onQueue, offer }: ActionProps & { offer: FleetModelDetails['offers'][number] }) {
  const id = encodeURIComponent(offer.id);
  const rollback = Object.values(game.slices.products.preparedReleases ?? {}).find(release => release.companyId === game.playerCompanyId && release.productId === offer.id
    && release.status === 'released' && release.rollbackExpiresWeek !== null && release.rollbackExpiresWeek >= game.week + 1 && !release.rollback);
  const destination = offer.kind === 'basic-chat' ? '#product/replace/' + id : offer.kind === 'developer-api' ? '#developer-api/replace/' + id : '#business-commitments';
  return <li className="models-offer-row"><strong>{offer.name}</strong><div className="fleet-slot-links">
    <a className="studio-link-button" href={destination}>{offer.kind === 'business-docs' ? 'Open product' : 'Choose replacement'}</a>
    {rollback && <ActionControl game={game} payload={{ kind: 'start_release_rollback', releaseId: rollback.id }} label="Prepare product rollback" canAct={canAct} onQueue={onQueue} compact />}
    <ActionControl game={game} payload={{ kind: 'retire_product', productId: offer.id }} label="Retire product" canAct={canAct} onQueue={onQueue} compact />
  </div></li>;
}

/** Every deployment and slot assignment of one model, what it earns and costs, and its history. */
export function ModelWorkDetail({ game, canAct, onQueue, model, onOpenSlot }: ActionProps & { model: ModelVersion; onOpenSlot: (slotId: SlotId) => void }) {
  const record = getFleetModelViews(game, [model])[0].details;
  const governance = game.slices.world?.unlockedWeek != null;
  const idle = !record.offers.length && !record.routes.length && !record.assignments.length && !record.agents.length && !record.canaries.length;
  return <div className="models-work-detail">
    {manualModelOffline(game, model.id) && <p className="small-note" role="status">Offline for serving. Configured assignments are listed below.</p>}
    {idle ? <p className="small-note">This version is idle: no offer, slot, route, agent workflow or canary uses it.</p> : <ul className="models-work-list">
      {record.assignments.map(assignment => <li key={assignment.id}>{assignment.siteId && SLOT_DEFINITIONS[assignment.slotId].scope === 'fab'
        ? <a href={'#fabs/' + encodeURIComponent(assignment.siteId)}>{SLOT_DEFINITIONS[assignment.slotId].name} · {game.slices.industry.fabs[assignment.siteId]?.name ?? 'Fab'} · {assignment.status}</a>
        : <button type="button" className="models-link-button" onClick={() => onOpenSlot(assignment.slotId)}>{SLOT_DEFINITIONS[assignment.slotId].name} · {assignment.status}</button>}</li>)}
      {record.offers.map(offer => <OfferActions key={offer.id} game={game} canAct={canAct} onQueue={onQueue} offer={offer} />)}
      {record.routes.map(({ offer, running }) => <li key={'route:' + offer.id}>
        <a href={offer.kind === 'developer-api' ? '#developer-api' : offer.kind === 'business-docs' ? '#business-commitments' : '#product'}>{offer.name}</a> · Secondary routing{running ? '' : ' · Inactive'}</li>)}
      {record.agents.map(job => <li key={job.id}>{job.terms.name} · <a href="#agents">Agent workflows</a></li>)}
      {record.canaries.map(canary => <li key={canary.id}>Canary on {game.slices.products.offers[canary.productId]?.name} · <a href="#release-desk">Change model</a></li>)}
    </ul>}
    <Metrics>
      <Metric label="Product income · this week">{formatMoney(record.incomeCents)}</Metric><Metric label="Estimated weekly slot savings">{formatMoney(record.savingsCents)}</Metric>
      <Metric label="Physical serving work">{formatUnits(record.servingWork)} CUw</Metric><Metric label="Human oversight">{formatWorkPoints(record.oversight)} points</Metric>
      <Metric label="Expected incidents / year">{annualRisk(record.riskMicro)}</Metric>
      <Metric label="Incidents · last 12 weeks">{record.incidents.filter(item => item.week > game.week - 12).length}</Metric>
      {governance && <Metric label="Corruption"><a href={'#world-containment/model/' + encodeURIComponent(model.id)}>{slotScore(governanceCorruptionBps(game, model.id))}%</a>{isGovernanceProtected(game, model.id) && ' · Protected'}</Metric>}
    </Metrics>
    <details className="models-disclosure"><summary>Serving cost last week</summary><ModelServingCostDetails game={game} modelId={model.id} /></details>
    <details className="models-disclosure"><summary>Work history</summary><WorkHistory key={model.id} game={game} record={record} /></details>
  </div>;
}

/** Slot rows of the company: assigned, empty and locked, plus fab-scoped assignments. */
export function slotRows(game: PanelProps['game']) {
  const owner = game.playerCompanyId;
  const assignments = Object.values(game.slices.fleet.assignments).filter(item => item.companyId === owner);
  const company = SLOT_IDS.filter(slotId => !isRetiredSlot(slotId) && SLOT_DEFINITIONS[slotId].scope === 'company').map(slotId => {
    const assignment = assignments.find(item => item.slotId === slotId && !item.siteId);
    return { key: slotId, slotId, scopeId: undefined as string | undefined, assignment, lock: assignment ? null : slotUnlockReason(game, owner, slotId) };
  });
  const scoped = assignments.filter(item => SLOT_DEFINITIONS[item.slotId].scope !== 'company' && !isRetiredSlot(item.slotId))
    .map(assignment => ({ key: assignment.id, slotId: assignment.slotId, scopeId: assignment.siteId, assignment, lock: null }));
  // Fab slots without an assignment keep one row, so the fab qualification test stays reachable from here.
  const unscoped = SLOT_IDS.filter(slotId => !isRetiredSlot(slotId) && SLOT_DEFINITIONS[slotId].scope !== 'company' && !scoped.some(row => row.slotId === slotId))
    .map(slotId => ({ key: slotId, slotId, scopeId: undefined as string | undefined, assignment: undefined, lock: slotUnlockReason(game, owner, slotId) }));
  const retired = assignments.filter(item => isRetiredSlot(item.slotId)).map(assignment => ({ key: assignment.id, slotId: assignment.slotId, scopeId: undefined, assignment, lock: null }));
  return [...company, ...scoped, ...unscoped, ...retired];
}

/** The old Fleet in one compact list: every offer and slot with the model in it. A slot row opens its card in place. */
export function AllAssignments({ game, canAct, onQueue, openSlot, onOpenSlot, selectedModelId, onSelectModel, primarySlot }: ActionProps & {
  openSlot: SlotId | null; onOpenSlot: (slotId: SlotId | null) => void; selectedModelId: string | null; onSelectModel: (modelId: string) => void; primarySlot: boolean;
}) {
  const owner = game.playerCompanyId;
  const trust = getPublicTrustOverview(game);
  const fleet = game.slices.compute.fleets[owner];
  const pendingLogs = Object.values(game.slices.data.operationalLogs?.[owner] ?? {}).reduce((total, bucket) => total + bucket.units, 0);
  const offers = Object.values(game.slices.products.offers).filter(offer => offer.companyId === owner && offer.retiredWeek === undefined)
    .sort((a, b) => a.createdWeek - b.createdWeek || a.id.localeCompare(b.id));
  const stored = slotRows(game);
  // A link to a retired slot opens its history card even when nothing is assigned there any more.
  const rows = openSlot && isRetiredSlot(openSlot) && !stored.some(row => row.slotId === openSlot)
    ? [...stored, { key: openSlot, slotId: openSlot, scopeId: undefined, assignment: undefined, lock: null }] : stored;
  const [showLocked, setShowLocked] = useState(false);
  const locked = rows.filter(row => row.lock && row.slotId !== openSlot);
  const blocked = Object.values(game.slices.fleet.receipts).find(receipt => rows.some(row => row.assignment?.id === receipt.assignmentId) && receipt.week === game.week && receipt.bottleneck);
  const modelButton = (modelId: string) => {
    const model = game.slices.models.versions[modelId];
    return model ? <button type="button" className="models-link-button" aria-pressed={selectedModelId === modelId} onClick={() => onSelectModel(modelId)}>{model.name}</button> : 'Removed model';
  };
  return <div className="models-assignments">
    <Metrics>
      <Metric label="Serving CU on slots">{formatUnits(fleet.lastOperationsWork)} of {formatUnits(fleet.allocation.serving)}</Metric>
      <Metric label="Expected incidents / year">{annualRisk(trust.expectedIncidentsMicro)}</Metric>
      <Metric label="Logs waiting">{pendingLogs.toLocaleString('en-US')} units</Metric>
      {blocked && <Metric label="Slot work limited">{blocked.bottleneck}</Metric>}
    </Metrics>
    <h4>Offers</h4>
    {offers.length ? <ul className="models-assignment-list">{offers.map(offer => {
      const modelId = game.slices.products.deployments[offer.deploymentId]?.modelId;
      return <li key={offer.id}><span className="models-assignment-name">{offer.name}</span><span>{modelId ? modelButton(modelId) : 'No model'}</span>
        <span className="small-note">{offer.status === 'paused' ? 'Paused' : offer.status === 'deploying' ? 'Deploying' : 'Live'}</span></li>;
    })}</ul> : <p className="small-note">No live offers yet.</p>}
    <h4>Model slots</h4>
    <ul className="models-assignment-list">{rows.filter(row => !row.lock || row.slotId === openSlot).map(row => {
      const open = openSlot === row.slotId && (row.scopeId === undefined || !rows.some(other => other.slotId === row.slotId && other.scopeId === undefined));
      return <li key={row.key} id={'models-slot-' + row.key} data-slot={row.slotId}>
        <button type="button" className="models-link-button models-slot-toggle" aria-expanded={open} onClick={() => onOpenSlot(open ? null : row.slotId)}>
          {SLOT_DEFINITIONS[row.slotId].name}{row.scopeId ? ' · ' + (game.slices.industry.fabs[row.scopeId]?.name ?? 'Fab') : ''}</button>
        <span>{row.assignment ? modelButton(row.assignment.modelId) : row.lock ? humanizeDesignRequirement(row.lock) : 'Empty'}</span>
        <span className="small-note">{row.assignment ? (isRetiredSlot(row.slotId) ? 'Retired' : row.assignment.status === 'paused' ? 'Paused' : 'Active') : row.lock ? 'Locked' : 'Empty slot'}</span>
        {open && <div className="models-slot-card"><ModelSlotCard key={row.key + ':' + (selectedModelId ?? '')} game={game} canAct={canAct} onQueue={onQueue} slotId={row.slotId} scopeId={row.scopeId ?? undefined}
          candidateId={row.assignment ? undefined : selectedModelId ?? undefined} primary={primarySlot} /></div>}
      </li>;
    })}</ul>
    {locked.length > 0 && <><button type="button" className="models-link-button" aria-expanded={showLocked} onClick={() => setShowLocked(value => !value)}>
      {showLocked ? 'Hide' : 'Show'} {locked.length} locked slot{locked.length === 1 ? '' : 's'}</button>
      {showLocked && <ul className="models-assignment-list">{locked.map(row => <li key={row.key}><span className="models-assignment-name">{SLOT_DEFINITIONS[row.slotId].name}</span>
        <span className="small-note">{humanizeDesignRequirement(row.lock!)}</span></li>)}</ul>}</>}
  </div>;
}

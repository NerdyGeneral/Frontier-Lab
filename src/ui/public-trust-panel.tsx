'use client';

import { useState } from 'react';
import { INCIDENT_RULES, INCIDENT_RESPONSES, INCIDENT_TYPE_IDS, INCIDENT_TYPES } from '../content/incidents';
import { SLOT_DEFINITIONS } from '../content/slots';
import type { IncidentRecord, IncidentSource, IncidentTypeId } from '../contracts/fleet';
import type { GameState } from '../contracts/types';
import { formatMoney } from '../core/math';
import { getPublicTrustOverview, lateTrustRecoveryBps, promptResponseOpen, promptTrustCostBps } from '../modules/incidents';
import type { IncidentResponseKind } from '../modules/incidents';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { useStudioIncidentSelection, useStudioEntryTask } from './studio-interaction-context';
import { SystemWorkspace, type SystemWorkspaceBadge, type SystemWorkspaceStatusItem } from './system-workspace';
import { WorkspacePager } from './workspace-views';

const INCIDENTS_PER_PAGE = 8;
const INCIDENT_STATUS = {
  open: { label: 'Open', tone: 'warning' },
  investigating: { label: 'Investigating', tone: 'info' },
  investigated: { label: 'Investigated', tone: 'good' },
  compensated: { label: 'Compensated', tone: 'good' },
  closed: { label: 'Closed without response', tone: 'neutral' },
} as const satisfies Record<IncidentRecord['status'], SystemWorkspaceBadge>;

const RISK_ACTION: Record<IncidentTypeId, { href: string; label: string }> = {
  'unsafe-answer': { href: '#developer-api', label: 'Review runtime guardrails' },
  'confident-error': { href: '#lab-projects/calibration', label: 'Train calibration' },
  'over-refusal': { href: '#lab-projects', label: 'Review response training' },
  'service-failure': { href: '#fleet/service-monitor', label: 'Review the service monitor' },
  integrity: { href: '#world-containment', label: 'Review containment' },
};

const ABBREVIATED_RISK: Record<IncidentTypeId, string> = {
  'unsafe-answer': 'Harmful answers', 'confident-error': 'Confident errors',
  'over-refusal': 'Needless refusals', 'service-failure': 'Service failures', integrity: 'Integrity failures',
};

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const points = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' pp';
const incidentRate = (micro: number) => micro > 0 && micro < 10_000 ? '<0.01' : (micro / INCIDENT_RULES.microPerIncident).toLocaleString('en-US', { maximumFractionDigits: 2 });

function sourceName(game: GameState, source: IncidentSource) {
  if (source.kind === 'slot') return SLOT_DEFINITIONS[source.slotId].name;
  if (source.kind === 'model') return game.slices.models.versions[source.modelId]?.name ?? 'Model containment';
  return game.slices.products.offers[source.productId]?.name ?? 'Previous product';
}

/** What each response does to this incident's trust if chosen now (it takes effect at the next weekly boundary). */
function responseTrustLine(incident: IncidentRecord, response: IncidentResponseKind, week: number) {
  if (promptResponseOpen(incident, week + 1)) return <><strong>Respond this week: trust −{points(promptTrustCostBps(incident, response))} instead of −{points(incident.trustLossBps)}</strong>, and this week&apos;s trust gain is kept.</>;
  const restored = points(lateTrustRecoveryBps(incident, response));
  return <>Late response: restores {restored} of the {points(incident.trustLossBps)} already lost{response === 'investigate' ? ' when the investigation completes' : ' when the payment settles'}.</>;
}

function trustChargeText(incident: IncidentRecord) {
  const charge = incident.trustCharge;
  if (!charge) return `−${points(incident.trustLossBps)} unless answered by Week ${incident.promptUntilWeek}`;
  return charge.prompt ? `−${points(charge.bps)} (a prompt response saved ${points(incident.trustLossBps - charge.bps)})` : `−${points(charge.bps)}`;
}

function IncidentResponse({ incident, game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { incident: IncidentRecord }) {
  const weeksLeft = incident.respondByWeek - game.week;
  const investigation = incident.investigation;
  const prompt = promptResponseOpen(incident, game.week + 1);
  return <div className="trust-response">
    {incident.status === 'open' && <>
      <p className="trust-response-deadline"><strong>Respond by Week {incident.respondByWeek}.</strong> {weeksLeft > 0 ? `${weeksLeft} ${weeksLeft === 1 ? 'week' : 'weeks'} remaining.` : 'The response window has closed.'}</p>
      <p className="small-note">{prompt
        ? `A response chosen by Week ${incident.promptUntilWeek - 1} counts as prompt: a smaller trust cost, and the trust gain is kept. Ignored, the incident costs −${points(incident.trustLossBps)} and that week's trust gain.`
        : incident.trustCharge && !incident.trustCharge.prompt
          ? `Past the prompt window: the full −${points(incident.trustCharge.bps)} was charged in Week ${incident.trustCharge.week} and that week's trust gain was lost. A late response restores part of it.`
          : `Past the prompt window: the full −${points(incident.trustLossBps)} and that week's trust gain are charged at the next weekly boundary. A late response restores part of it.`}</p>
      <div className="trust-response-options">
        <section className="finance-card" aria-label="Investigation option">
          <h4>Investigate</h4>
          <p>Uses {formatWorkPoints(INCIDENT_RESPONSES.investigate.staffWeeks)} ML engineering points over at least two weeks and produces behavior cases.</p>
          <p>{responseTrustLine(incident, 'investigate', game.week)}</p>
          <ActionControl game={game} payload={{ kind: 'respond_to_incident', incidentId: incident.id, response: 'investigate' }}
            label="Investigate incident" canAct={canAct} onQueue={onQueue} />
        </section>
        <section className="finance-card" aria-label="Compensation option">
          <h4>Compensate</h4>
          <p>Pays compensation to affected customers.</p>
          <p>{responseTrustLine(incident, 'compensate', game.week)}</p>
          <ActionControl game={game} payload={{ kind: 'respond_to_incident', incidentId: incident.id, response: 'compensate' }}
            label="Compensate customers" canAct={canAct} onQueue={onQueue} />
        </section>
      </div>
    </>}
    {incident.status === 'investigating' && investigation && <>
      <p>The investigation has been running since Week {investigation.startedWeek}. Other ML engineering jobs share the same staff.</p>
      <progress aria-label="Investigation progress" value={investigation.completedStaff} max={investigation.requiredStaff} />
      <p className="small-note">{formatWorkPoints(investigation.completedStaff)} of {formatWorkPoints(investigation.requiredStaff)} ML engineering points completed.</p>
    </>}
    {incident.status !== 'open' && incident.trustCharge && <p>{incident.trustCharge.prompt
      ? `Answered promptly: trust −${points(incident.trustCharge.bps)} instead of −${points(incident.trustLossBps)}, and that week's trust gain was kept.`
      : `Trust −${points(incident.trustCharge.bps)} was charged in Week ${incident.trustCharge.week}, and that week's trust gain was lost.`}</p>}
    {incident.resolvedWeek !== null && <>
      <p>{INCIDENT_STATUS[incident.status].label} in Week {incident.resolvedWeek}.</p>
      <Metrics>
        {incident.trustRecoveredBps > 0 && <Metric label="Trust recovered">{points(incident.trustRecoveredBps)}</Metric>}
        {incident.compensation && <Metric label="Compensation paid">{formatMoney(incident.compensation.costCents)}</Metric>}
        {incident.caseUnits > 0 && <Metric label="Behavior cases">{incident.caseUnits.toLocaleString('en-US')}</Metric>}
      </Metrics>
      {incident.caseUnits > 0 && <a href="#data">Open behavior cases in Data</a>}
    </>}
  </div>;
}

export function PublicTrustPanel({ game, canAct, onQueue }: PanelProps) {
  const overview = getPublicTrustOverview(game);
  const selection = useStudioIncidentSelection();
  const taskMode = useStudioEntryTask();
  const isResponseTask = taskMode === 'respond-incident';
  const nextResponseIndex = isResponseTask ? overview.incidents.findIndex(incident => incident.status === 'open' && incident.respondByWeek > game.week) : -1;
  const nextResponse = overview.incidents[nextResponseIndex];
  const responsePage = Math.max(0, Math.floor(nextResponseIndex / INCIDENTS_PER_PAGE));
  const [chosen, setChosen] = useState<{ id: string; exact: boolean } | null>(null);
  const [consumedIntent, setConsumedIntent] = useState<number | null>(null);
  const [lastTaskMode, setLastTaskMode] = useState(taskMode);
  const [filterStatus, setFilterStatus] = useState<IncidentRecord['status'] | 'all'>('all');
  const [filterType, setFilterType] = useState<IncidentTypeId | 'all'>('all');
  const [page, setPage] = useState(responsePage);
  const [activeTab, setActiveTab] = useState(isResponseTask ? 'response' : 'overview');
  if (taskMode !== lastTaskMode) {
    setLastTaskMode(taskMode);
    if (isResponseTask) {
      setActiveTab('response');
      setChosen(null);
      setFilterStatus('all');
      setFilterType('all');
      setPage(responsePage);
    }
  }
  if (selection && selection.intentId !== consumedIntent) {
    const index = overview.incidents.findIndex(incident => incident.id === selection.incidentId);
    setConsumedIntent(selection.intentId);
    setChosen({ id: selection.incidentId, exact: true });
    setFilterStatus('all');
    setFilterType('all');
    setPage(Math.max(0, Math.floor(index / INCIDENTS_PER_PAGE)));
    setActiveTab(isResponseTask ? 'response' : 'overview');
  }

  const filtered = overview.incidents.filter(incident => (filterStatus === 'all' || incident.status === filterStatus)
    && (filterType === 'all' || incident.type === filterType));
  const exactIndex = chosen?.exact ? filtered.findIndex(incident => incident.id === chosen.id) : -1;
  const currentPage = exactIndex >= 0 ? Math.floor(exactIndex / INCIDENTS_PER_PAGE)
    : Math.min(page, Math.max(0, Math.ceil(filtered.length / INCIDENTS_PER_PAGE) - 1));
  const visible = filtered.slice(currentPage * INCIDENTS_PER_PAGE, (currentPage + 1) * INCIDENTS_PER_PAGE);
  const missingExact = chosen?.exact && exactIndex < 0;
  const selected = chosen?.exact ? filtered[exactIndex] : visible.find(incident => incident.id === (chosen?.id ?? nextResponse?.id)) ?? visible[0];
  const selectedModel = selected && game.slices.models.versions[selected.source.modelId];
  const status: SystemWorkspaceStatusItem[] = [
    { id: 'trust', label: 'Public trust', value: percent(overview.trustBps) },
    { id: 'change', label: `Incident impact · Week ${game.week}`, value: overview.latestLossBps || overview.latestRecoveryBps
      ? [overview.latestLossBps ? '−' + points(overview.latestLossBps) + ' lost' : '', overview.latestRecoveryBps ? '+' + points(overview.latestRecoveryBps) + ' recovered' : ''].filter(Boolean).join(' · ')
      : 'None', tone: overview.latestLossBps ? 'warning' : overview.latestRecoveryBps ? 'good' : 'neutral' },
    { id: 'incidents', label: 'Incidents · last 12 weeks', value: overview.incidents.filter(incident => incident.week > game.week - 12).length },
    { id: 'expected', label: 'Expected incidents / week', value: overview.exposureActive ? incidentRate(overview.expectedIncidentsMicro) : '—' },
  ];
  const risk = overview.leadingRisk;
  const riskAction = risk && RISK_ACTION[risk.type];
  const detail = selected ? {
    title: INCIDENT_TYPES[selected.type].name,
    eyebrow: `${sourceName(game, selected.source)} · Week ${selected.week}`,
    badge: INCIDENT_STATUS[selected.status],
    tabsLabel: 'Incident details', activeTab, onTabChange: setActiveTab,
    tabs: [
      { id: 'overview', label: 'Overview', content: <div className="trust-incident-detail">
        <Metrics>
          <Metric label="Source">{sourceName(game, selected.source)}</Metric>
          <Metric label="Exact model version">{selectedModel?.name ?? selected.source.modelId}</Metric>
          <Metric label={selected.trustCharge ? 'Trust lost' : 'Trust at stake'}>{trustChargeText(selected)}</Metric>
          <Metric label="Initial incident cost">{formatMoney(selected.responseCostCents)}</Metric>
          {selected.status === 'open' && <Metric label="Respond by">Week {selected.respondByWeek}</Metric>}
        </Metrics>
        <p>Risk factor: {INCIDENT_TYPES[selected.type].driver}.</p>
      </div> },
      { id: 'response', label: 'Response', content: <IncidentResponse incident={selected} game={game} canAct={canAct} onQueue={onQueue} /> },
      { id: 'model', label: 'Model', content: <div className="trust-incident-detail">
        <h4>{selectedModel?.name ?? 'Model version unavailable'}</h4>
        <p>This is the version recorded when the incident occurred.</p>
        {selectedModel && <a href={'#fleet/model/' + encodeURIComponent(selectedModel.id)}>View model in Fleet</a>}
      </div> },
      { id: 'history', label: 'History', content: <ol className="trust-incident-history">
        <li>Week {selected.week} · Incident reported</li>
        {selected.investigation && <li>Week {selected.investigation.startedWeek} · Investigation started</li>}
        {selected.resolvedWeek !== null && <li>Week {selected.resolvedWeek} · {INCIDENT_STATUS[selected.status].label}</li>}
      </ol> },
    ],
  } : null;

  return <Section title="Public trust" id="public-trust" className="public-trust-workspace">
    <SystemWorkspace id="trust-incidents" label="Public trust and incidents" listLabel="Incidents"
      status={{ label: 'Trust summary', items: status }}
      toolbar={<div className="trust-workspace-tools">
        {risk && riskAction && <div className="trust-risk" aria-label="Largest source of incident risk"><p>
          <strong>{ABBREVIATED_RISK[risk.type]} · {sourceName(game, risk.source)}</strong>
          {' account for '}{percent(Math.round(10_000 * risk.expectedIncidentsMicro / overview.expectedIncidentsMicro))} of expected incidents.
        </p><a href={riskAction.href}>{riskAction.label}</a></div>}
        {overview.lowTrustChurnBps > 0 && <p className="capital-warning">Low trust adds {points(overview.lowTrustChurnBps)} to weekly customer churn.</p>}
        <div className="trust-filters">
          <label>Incident status<select value={filterStatus} onChange={event => { setFilterStatus(event.target.value as typeof filterStatus); setChosen(null); setPage(0); }}>
            <option value="all">All statuses</option>{Object.entries(INCIDENT_STATUS).map(([key, badge]) => <option key={key} value={key}>{badge.label}</option>)}
          </select></label>
          <label>Incident type<select value={filterType} onChange={event => { setFilterType(event.target.value as typeof filterType); setChosen(null); setPage(0); }}>
            <option value="all">All types</option>{INCIDENT_TYPE_IDS.map(id => <option key={id} value={id}>{INCIDENT_TYPES[id].name}</option>)}
          </select></label>
        </div>
      </div>}
      groups={[{ id: 'recorded', items: visible.map(incident => ({ id: incident.id, title: INCIDENT_TYPES[incident.type].name,
        meta: `${sourceName(game, incident.source)} · Week ${incident.week}`, badge: INCIDENT_STATUS[incident.status] })) }]}
      selectedId={selected?.id ?? null} onSelect={id => { setChosen({ id, exact: false }); setPage(currentPage); setActiveTab(isResponseTask ? 'response' : 'overview'); }}
      listFooter={<WorkspacePager label="Incidents" page={currentPage} count={filtered.length} size={INCIDENTS_PER_PAGE}
        onChange={next => { setPage(next); setChosen(null); }} />}
      empty={<p>{overview.incidents.length ? 'No incidents match these filters.' : 'No incidents recorded.'}</p>}
      placeholder={<p>{missingExact ? 'This incident is unavailable in the current lab.' : overview.exposureActive ? 'Choose an incident to see its source and response history.'
        : overview.graceUntilWeek !== null ? `Incident monitoring begins in Week ${overview.graceUntilWeek}.`
          : `Incident monitoring begins ${INCIDENT_RULES.graceWeeksAfterFirstRevenue} weeks after your first recurring revenue.`}</p>}
      detail={detail} />
  </Section>;
}

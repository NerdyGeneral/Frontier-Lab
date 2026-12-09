'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { INCIDENT_RULES, INCIDENT_RESPONSES, INCIDENT_TYPE_IDS, INCIDENT_TYPES } from '../content/incidents';
import { SLOT_DEFINITIONS } from '../content/slots';
import type { IncidentRecord, IncidentSource, IncidentTypeId } from '../contracts/fleet';
import type { GameState } from '../contracts/types';
import { formatMoney, mulDiv } from '../core/math';
import { getPublicTrustOverview, lateTrustRecoveryBps, promptResponseOpen, promptTrustCostBps } from '../modules/incidents';
import type { IncidentResponseKind } from '../modules/incidents';
import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { useStudioIncidentSelection } from './studio-interaction-context';
import type { SystemWorkspaceBadge } from './system-workspace';
import { afterNavigation } from './scroll-after-navigation';
import { screenPanel } from './screen-tabs';
import { useFitRows } from './fit-rows';
import { SideDetailList } from './side-detail-list';
import { WorkspacePager } from './workspace-views';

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

/** The engine names the investigation's staff role by its work-point label. */
const INVESTIGATE_POINTS = WORK_POINT_LABELS[INCIDENT_RESPONSES.investigate.role];
const compensationCents = (incident: IncidentRecord) => mulDiv(incident.responseCostCents, INCIDENT_RESPONSES.compensate.costMultiplierBps, 10000);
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

export function IncidentResponse({ incident, game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { incident: IncidentRecord }) {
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
          <p>Uses {formatWorkPoints(INCIDENT_RESPONSES.investigate.staffWeeks)} {INVESTIGATE_POINTS} points over at least {Math.ceil(INCIDENT_RESPONSES.investigate.staffWeeks / INCIDENT_RESPONSES.investigate.maxStaffPerWeek)} weeks, costs no cash, and records behavior cases you can train on.</p>
          <p>{responseTrustLine(incident, 'investigate', game.week)}</p>
          <ActionControl game={game} payload={{ kind: 'respond_to_incident', incidentId: incident.id, response: 'investigate' }}
            label="Investigate incident" canAct={canAct} onQueue={onQueue} />
        </section>
        <section className="finance-card" aria-label="Compensation option">
          <h4>Compensate</h4>
          <p>Pays affected customers {formatMoney(compensationCents(incident))} at the next weekly boundary.</p>
          <p>{responseTrustLine(incident, 'compensate', game.week)}</p>
          <ActionControl game={game} payload={{ kind: 'respond_to_incident', incidentId: incident.id, response: 'compensate' }}
            label="Compensate customers" canAct={canAct} onQueue={onQueue} />
        </section>
      </div>
    </>}
    {incident.status === 'investigating' && investigation && <>
      <p>The investigation has been running since Week {investigation.startedWeek}. It shares {INVESTIGATE_POINTS} points with your other work.</p>
      <progress aria-label="Investigation progress" value={investigation.completedStaff} max={investigation.requiredStaff} />
      <p className="small-note">{formatWorkPoints(investigation.completedStaff)} of {formatWorkPoints(investigation.requiredStaff)} {INVESTIGATE_POINTS} points completed.</p>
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

/** Incidents on a history page where the window is not measured (a phone). */
const HISTORY_PAGE = 10;
const HISTORY_ROW_PX = 45;
const HISTORY_STATUSES = ['investigated', 'compensated', 'closed'] as const;
type HistoryStatus = typeof HISTORY_STATUSES[number];
const needsAnswer = (incident: IncidentRecord) => incident.status === 'open' || incident.status === 'investigating';

function StatusBadge({ status }: { status: IncidentRecord['status'] }) {
  const badge = INCIDENT_STATUS[status];
  return <span className={'system-workspace-badge tone-' + badge.tone}>{badge.label}</span>;
}

/** Trust now, what moved it this week, and where most expected incidents come from. */
export function TrustSummary({ game }: { game: GameState }) {
  const overview = getPublicTrustOverview(game);
  const risk = overview.leadingRisk;
  const riskAction = risk && RISK_ACTION[risk.type];
  const change = [overview.latestLossBps ? '−' + points(overview.latestLossBps) + ' lost' : '', overview.latestRecoveryBps ? '+' + points(overview.latestRecoveryBps) + ' recovered' : ''].filter(Boolean).join(' · ');
  return <div className="trust-summary">
    <Metrics>
      <Metric label="Public trust">{percent(overview.trustBps)}</Metric>
      <Metric label={`Incident impact · Week ${game.week}`}>{change || 'None'}</Metric>
      <Metric label="Incidents · last 12 weeks">{overview.incidents.filter(incident => incident.week > game.week - 12).length}</Metric>
      <Metric label="Expected incidents / week">{overview.exposureActive ? incidentRate(overview.expectedIncidentsMicro) : '—'}</Metric>
    </Metrics>
    {!overview.exposureActive && <p className="small-note">{overview.graceUntilWeek !== null ? `Incident monitoring begins in Week ${overview.graceUntilWeek}.`
      : `Incident monitoring begins ${INCIDENT_RULES.graceWeeksAfterFirstRevenue} weeks after your first recurring revenue.`} Low trust makes more customers leave each week.</p>}
    {risk && riskAction && <p className="trust-risk" aria-label="Largest source of incident risk">
      <strong>{ABBREVIATED_RISK[risk.type]} · {sourceName(game, risk.source)}</strong>
      {' account for '}{percent(Math.round(10_000 * risk.expectedIncidentsMicro / overview.expectedIncidentsMicro))} of expected incidents. <a href={riskAction.href}>{riskAction.label}</a>
    </p>}
    {overview.lowTrustChurnBps > 0 && <p className="capital-warning">Low trust adds {points(overview.lowTrustChurnBps)} to weekly customer churn.</p>}
  </div>;
}

function IncidentFacts({ game, incident }: { game: GameState; incident: IncidentRecord }) {
  const model = game.slices.models.versions[incident.source.modelId];
  return <>
    <Metrics>
      <Metric label="Source">{sourceName(game, incident.source)}</Metric>
      <Metric label="Exact model version">{model ? <a href={'#fleet/model/' + encodeURIComponent(model.id)}>{model.name}</a> : incident.source.modelId}</Metric>
      <Metric label={incident.trustCharge ? 'Trust lost' : 'Trust at stake'}>{trustChargeText(incident)}</Metric>
      <Metric label="Initial incident cost">{formatMoney(incident.responseCostCents)}</Metric>
    </Metrics>
    <p className="small-note">Risk factor: {INCIDENT_TYPES[incident.type].driver}.</p>
  </>;
}

/** Incidents that still need an answer, each with its response window and both options: the list on the
 * left and the chosen incident beside it on a desktop, every incident as a card down a phone. */
export function OpenIncidents({ game, canAct, onQueue, focusId }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { focusId?: string | null }) {
  const open = getPublicTrustOverview(game).incidents.filter(needsAnswer).sort((a, b) => a.respondByWeek - b.respondByWeek);
  const [chosen, setChosen] = useState<string | null>();
  const [lastFocus, setLastFocus] = useState<string | null>(null);
  if (focusId && focusId !== lastFocus) {
    // A link to one incident shows it.
    setLastFocus(focusId);
    if (open.some(incident => incident.id === focusId)) setChosen(focusId);
  }
  if (!open.length) return <p className="trust-empty">No incidents need a response.</p>;
  const selectedId = chosen === undefined || (chosen !== null && !open.some(incident => incident.id === chosen)) ? open[0].id : chosen;
  return <SideDetailList label="Open incidents" className="trust-open-list" everyDetail items={open} idOf={incident => incident.id} selectedId={selectedId} onSelect={setChosen}
    focusedId={focusId} detailId={incident => 'incident-' + incident.id}
    row={incident => <><strong>{INCIDENT_TYPES[incident.type].name}</strong><span className="side-detail-fact">{sourceName(game, incident.source)} · Week {incident.week}</span>
      {incident.status === 'open' && <span className="side-detail-fact trust-row-deadline">Respond by Week {incident.respondByWeek}</span>}<StatusBadge status={incident.status} /></>}
    detail={incident => <article className="trust-incident-card" aria-labelledby={'incident-' + incident.id + '-title'}>
      <header><h4 id={'incident-' + incident.id + '-title'}>{INCIDENT_TYPES[incident.type].name}</h4><StatusBadge status={incident.status} />
        <span className="small-note">{sourceName(game, incident.source)} · Week {incident.week}</span></header>
      <IncidentFacts game={game} incident={incident} />
      <IncidentResponse incident={incident} game={game} canAct={canAct} onQueue={onQueue} />
    </article>} />;
}

/** Answered and closed incidents, newest first, filterable by outcome and type. The list shows a
 * screenful at a time; the chosen incident's facts sit beside it. */
export function IncidentHistory({ game, canAct, onQueue, focusId }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { focusId?: string | null }) {
  const all = getPublicTrustOverview(game).incidents.filter(incident => !needsAnswer(incident)).sort((a, b) => b.week - a.week);
  const [status, setStatus] = useState<HistoryStatus | 'all'>('all');
  const [type, setType] = useState<IncidentTypeId | 'all'>('all');
  const [page, setPage] = useState(0);
  const [chosen, setChosen] = useState<string | null>();
  const [lastFocus, setLastFocus] = useState<string | null>(null);
  // Under the rows: the pager.
  const [listRef, size] = useFitRows<HTMLOListElement>({ rowPx: HISTORY_ROW_PX, reservePx: 46, fallback: HISTORY_PAGE, min: 4 });
  if (focusId && focusId !== lastFocus) {
    // A link to one incident clears the filters and shows it.
    setLastFocus(focusId);
    const index = all.findIndex(incident => incident.id === focusId);
    if (index >= 0) { setStatus('all'); setType('all'); setPage(Math.floor(index / size)); setChosen(focusId); }
  }
  if (!all.length) return <p className="trust-empty">No incidents have been answered or closed yet.</p>;
  const filtered = all.filter(incident => (status === 'all' || incident.status === status) && (type === 'all' || incident.type === type));
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1));
  const visible = filtered.slice(current * size, (current + 1) * size);
  const types = INCIDENT_TYPE_IDS.filter(id => all.some(incident => incident.type === id));
  // The page opens on its first incident; choosing the open one again closes it.
  const selectedId = chosen === null ? null : visible.some(incident => incident.id === chosen) ? chosen! : visible[0]?.id ?? null;
  return <div className="trust-history">
    <div className="trust-history-filters">
      <div className="segmented-control" role="group" aria-label="Outcome">
        {(['all', ...HISTORY_STATUSES] as const).map(id => <button key={id} type="button" aria-pressed={status === id}
          onClick={() => { setStatus(id); setPage(0); }}>{id === 'all' ? 'All' : INCIDENT_STATUS[id].label}</button>)}
      </div>
      {types.length >= 4 ? <label>Type<select value={type} onChange={event => { setType(event.target.value as typeof type); setPage(0); }}>
        <option value="all">All types</option>{types.map(id => <option key={id} value={id}>{INCIDENT_TYPES[id].name}</option>)}
      </select></label> : types.length > 1 && <div className="segmented-control" role="group" aria-label="Type">
        {(['all', ...types] as const).map(id => <button key={id} type="button" aria-pressed={type === id}
          onClick={() => { setType(id); setPage(0); }}>{id === 'all' ? 'All types' : INCIDENT_TYPES[id].name}</button>)}
      </div>}
      <p role="status" className="small-note">{filtered.length} of {all.length} incidents</p>
    </div>
    {visible.length ? <SideDetailList label="Incident history" className="trust-history-list" listRef={listRef} items={visible} idOf={incident => incident.id} openedByDefault={selectedId !== chosen}
      selectedId={selectedId} onSelect={setChosen} focusedId={focusId} detailId={incident => 'incident-' + incident.id}
      foot={filtered.length > size ? <WorkspacePager label="Incident history" page={current} count={filtered.length} size={size} onChange={value => { setPage(value); setChosen(undefined); }} /> : undefined}
      row={incident => <><strong>{INCIDENT_TYPES[incident.type].name}</strong><span className="side-detail-fact">{sourceName(game, incident.source)} · Week {incident.week}</span><StatusBadge status={incident.status} /></>}
      detail={incident => <div className="trust-history-body">
        {/* Beside the list the facts need their incident named; under its own row on a phone they do not. */}
        <header className="trust-history-heading"><h4>{INCIDENT_TYPES[incident.type].name}</h4><StatusBadge status={incident.status} />
          <span className="small-note">{sourceName(game, incident.source)} · Week {incident.week}</span></header>
        <IncidentFacts game={game} incident={incident} />
        <IncidentResponse incident={incident} game={game} canAct={canAct} onQueue={onQueue} />
      </div>} /> : <p className="trust-empty">No incidents match these filters.</p>}
  </div>;
}

/** Trust, open incidents and incident history in one stack. Studio shows it inside the Reputation
 * screen; Classic shows it as the Public trust panel. A deep link to one incident scrolls to it. */
/** Which part of the page holds an incident: open ones wait for an answer, the rest are history. */
export function incidentPartFor(game: GameState, incidentId: string | null | undefined): 'incidents' | 'history' {
  const incident = incidentId ? getPublicTrustOverview(game).incidents.find(item => item.id === incidentId) : undefined;
  return incident && !needsAnswer(incident) ? 'history' : 'incidents';
}
export const openIncidentCount = (game: GameState) => getPublicTrustOverview(game).incidents.filter(needsAnswer).length;

/** Public trust, open incidents and incident history. With `activePart` the two incident lists are tabs of the
 * screen and only that one shows; without it all three parts are stacked. */
export function TrustAndIncidents({ game, canAct, onQueue, idPrefix, activePart, children }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { idPrefix: string; activePart?: string;
  /** The row of tabs, placed between the trust summary and the incident lists. */
  children?: ReactNode }) {
  const selection = useStudioIncidentSelection();
  const incidents = getPublicTrustOverview(game).incidents;
  const requested = selection ? incidents.find(incident => incident.id === selection.incidentId) : undefined;
  const focusId = requested?.id ?? null;
  const intentId = selection?.intentId;
  useEffect(() => {
    if (intentId === undefined) return;
    return afterNavigation(() => {
      const target = document.getElementById(focusId ? 'incident-' + focusId : idPrefix + '-incidents');
      target?.scrollIntoView({ block: 'start', behavior: 'auto' });
      target?.focus({ preventScroll: true });
    });
  }, [intentId, focusId, idPrefix]);
  const openCount = incidents.filter(needsAnswer).length;
  const part = (key: string, title: string, children: ReactNode) => activePart !== undefined && key !== 'trust'
    ? <section className="reputation-part" {...screenPanel(idPrefix + '-' + key, activePart === key)} tabIndex={-1}>
      <h3 id={idPrefix + '-' + key + '-title'} className="visually-hidden">{title}</h3>{children}</section>
    : <section className="reputation-part" id={idPrefix + '-' + key} tabIndex={-1} aria-labelledby={idPrefix + '-' + key + '-title'}>
      {/* On the Reputation screen the first figure already reads "Public trust". */}
      <h3 id={idPrefix + '-' + key + '-title'} className={activePart !== undefined ? 'visually-hidden' : undefined}>{title}</h3>{children}</section>;
  return <>
    {part('trust', 'Public trust', <TrustSummary game={game} />)}
    {children}
    {part('incidents', 'Open incidents' + (openCount ? ' · ' + openCount : ''), <>
      {selection && !requested && <p className="capital-warning">{selection.unavailableReason ?? 'This incident is unavailable in the current lab.'}</p>}
      <OpenIncidents game={game} canAct={canAct} onQueue={onQueue} focusId={focusId} />
    </>)}
    {part('history', 'Incident history', <IncidentHistory game={game} canAct={canAct} onQueue={onQueue} focusId={focusId} />)}
  </>;
}

/** Classic layout's Public trust panel (Studio shows the same parts on the Reputation screen). */
export function PublicTrustPanel({ game, canAct, onQueue }: PanelProps) {
  return <Section title="Public trust" id="public-trust" className="public-trust-workspace reputation-screen">
    <TrustAndIncidents game={game} canAct={canAct} onQueue={onQueue} idPrefix="public-trust" />
  </Section>;
}


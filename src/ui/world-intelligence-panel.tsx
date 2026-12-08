'use client';

import { useId, useState } from 'react';
import { INTEL_RULES, INTEL_TOPICS } from '../content/governance/intelligence';
import { JURISDICTIONS } from '../content/governance/jurisdictions';
import { TENDER_KINDS } from '../content/governance/tenders-consortiums';
import { SLOT_DEFINITIONS } from '../content/slots';
import type { SlotId } from '../contracts/fleet';
import type { IntelPayload, IntelTopic } from '../contracts/world';
import { formatMoney } from '../core/math';
import { ActionControl, Metric, Metrics } from './components';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioWorldSelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { WORLD_LOCK } from './world-map';
import { WorkspacePager } from './workspace-views';
import { StudioLockNote } from './studio-lock-note';

const TOPICS = Object.keys(INTEL_TOPICS) as IntelTopic[];
const PAGE_SIZE = 5;
const range = (minimum: number, maximum: number) => percent(minimum) + '–' + percent(maximum);

function IntelEvidence({ report }: { report: IntelPayload }) {
  switch (report.topic) {
    case 'fleet': return report.slots.length ? <ul className="world-record-list">{report.slots.map(row => <li key={row.slotId}><strong>{SLOT_DEFINITIONS[row.slotId as SlotId]?.name ?? 'Recorded slot'}</strong><span>{row.modelName} · {range(row.fitLowBps, row.fitHighBps)} fit</span></li>)}</ul> : <p>There were zero filled slots in this survey.</p>;
    case 'governance': return <><Metrics><Metric label="Models over 50% corruption">{report.corruptedModels}</Metric><Metric label="Certificates">{report.certificates.map(row => JURISDICTIONS[row.jurisdictionId].name + ' · Tier ' + row.level).join(', ') || 'None recorded'}</Metric></Metrics>
      {!!report.audits.length && <ul className="world-record-list">{report.audits.map((row, index) => <li key={index}><strong>{row.modelName}</strong><span>{row.stat} · {range(row.lowBps, row.highBps)}</span></li>)}</ul>}</>;
    case 'roadmap': return <Metrics><Metric label="Campaign">{report.campaign}</Metric><Metric label="Queued training">{report.queuedTraining}</Metric><Metric label="Next planning week">Week {report.nextPlanWeek}</Metric></Metrics>;
    case 'tender': return <>{report.filed === false ? <p>The rival had no active bid when this report was delivered.</p>
      : <Metrics><Metric label="Estimated bid price">{range(report.priceLowBps, report.priceHighBps)} of ceiling</Metric><Metric label="Estimated model fit">{range(report.fitLowBps, report.fitHighBps)}</Metric></Metrics>}
      <a href={'#contracts-tenders/' + encodeURIComponent(report.tenderId)}>Open exact tender</a></>;
  }
}

export function RivalIntelligenceWorkspace({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), world = game.slices.world, owner = game.playerCompanyId, intent = useStudioWorldSelection();
  const [selectedId, setSelectedId] = useState('new'), [tab, setTab] = useState('overview');
  const [seen, setSeen] = useState<number | null>(null), [page, setPage] = useState(0);
  const [rivalId, setRivalId] = useState<string>(), [tenderId, setTenderId] = useState<string>(), [topic, setTopic] = useState<IntelTopic>('fleet');
  const reports = Object.values(world.intelligence.reports).filter(report => report.companyId === owner).sort((a, b) => b.commissionedWeek - a.commissionedWeek || b.id.localeCompare(a.id));
  if (intent?.kind === 'world-intelligence' && intent.intentId !== seen) {
    setSeen(intent.intentId); setSelectedId(intent.reportId ?? 'new'); setTab('overview'); setPage(Math.max(0, Math.floor(reports.findIndex(report => report.id === intent.reportId) / PAGE_SIZE)));
  }
  if (world.unlockedWeek === null) return <StudioLockNote status>{WORLD_LOCK}</StudioLockNote>;
  const rivals = Object.values(game.slices.company.companies).filter(company => company.id !== owner);
  const tenders = Object.values(world.governance.tenders).filter(tender => tender.status === 'open');
  const chosenRival = rivals.find(company => company.id === (rivalId ?? rivals[0]?.id));
  const chosenTender = tenders.find(tender => tender.id === (tenderId ?? tenders[0]?.id));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(reports.length / PAGE_SIZE) - 1));
  const entry = reports.find(report => report.id === selectedId), fresh = selectedId === 'new';
  const stale = entry?.deliveredWeek != null && game.week - entry.deliveredWeek > INTEL_RULES.staleAfterWeeks;
  const topicData = INTEL_TOPICS[topic];
  return <div className="world-workspace"><SystemWorkspace id={id} label="Rival intelligence" listLabel="Intelligence reports" selectedId={fresh || entry ? selectedId : null}
    onSelect={value => { setSelectedId(value); setTab('overview'); }} groups={[{ id: 'new', items: [{ id: 'new', title: 'Commission a report', meta: 'Choose a company and topic' }] },
      { id: 'report', label: 'Saved reports', items: reports.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(report => ({ id: report.id,
        title: INTEL_TOPICS[report.topic].name, meta: game.slices.company.companies[report.targetCompanyId]?.name ?? 'Saved company', badge: { label: report.deliveredWeek == null ? 'Pending' : 'Week ' + report.deliveredWeek } })) }]}
    listFooter={<WorkspacePager label="Intelligence reports" page={currentPage} count={reports.length} size={PAGE_SIZE} onChange={setPage} />}
    status={{ label: 'Intelligence status', items: [{ id: 'points', label: 'Intelligence points', value: (world.intelligence.pointsByCompany[owner] ?? 0) + ' / ' + INTEL_RULES.maxStoredPoints },
      { id: 'reports', label: 'Saved reports', value: reports.length }, { id: 'pending', label: 'Pending reports', value: reports.filter(report => report.deliveredWeek === null).length }] }}
    placeholder={<p role="status">This exact intelligence report is unavailable.</p>}
    detail={fresh || entry ? { title: fresh ? 'Commission an intelligence report' : INTEL_TOPICS[entry!.topic].name,
      eyebrow: entry ? game.slices.company.companies[entry.targetCompanyId]?.name : undefined, badge: stale ? { label: 'Stale estimate', tone: 'warning' } : undefined,
      tabsLabel: 'Intelligence views', activeTab: tab, onTabChange: setTab,
      tabs: [{ id: 'overview', label: 'Overview', content: entry ? <>
        <Metrics><Metric label="Commissioned">Week {entry.commissionedWeek}</Metric><Metric label="Delivered">{entry.deliveredWeek === null ? 'Pending' : 'Week ' + entry.deliveredWeek}</Metric>
          <Metric label="Analyst fit at commission">{percent(entry.analystFitBps)}</Metric><Metric label="Estimate band">±{percent(entry.bandBps)}</Metric></Metrics>
        {entry.payload && <IntelEvidence report={entry.payload} />}
      </> : <><p>{topicData.reveals}</p><Metrics><Metric label="Intelligence points">{topicData.points}</Metric><Metric label="Report charge">{formatMoney(topicData.feeCents)}</Metric></Metrics></> },
      { id: 'slot', label: 'Model slot', content: <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="market.intelligence-analyst" /> }],
      action: fresh && tab === 'overview' ? <><label className="line-control world-model-picker">Rival company<select value={chosenRival?.id ?? rivalId ?? ''} onChange={event => setRivalId(event.target.value)}>
        <option value="" disabled>Choose a rival</option>{rivalId && !chosenRival && <option value={rivalId}>Selected rival unavailable</option>}{rivals.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
      </select></label><label className="line-control world-model-picker">Report topic<select value={topic} onChange={event => setTopic(event.target.value as IntelTopic)}>{TOPICS.map(value => <option key={value} value={value}>{INTEL_TOPICS[value].name}</option>)}</select></label>
      {topic === 'tender' && <label className="line-control world-model-picker">Tender<select value={chosenTender?.id ?? tenderId ?? ''} onChange={event => setTenderId(event.target.value)}>
        <option value="" disabled>Choose an open tender</option>{tenderId && !chosenTender && <option value={tenderId}>Selected tender unavailable</option>}{tenders.map(tender => <option key={tender.id} value={tender.id}>{JURISDICTIONS[tender.jurisdictionId].name} · {TENDER_KINDS[tender.kind].name}</option>)}
      </select></label>}
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={chosenRival && (topic !== 'tender' || chosenTender) ? { kind: 'commission_intelligence_report', targetCompanyId: chosenRival.id, topic, ...(topic === 'tender' && chosenTender ? { tenderId: chosenTender.id } : {}) } : null} label="Commission report" taskAction="commission-intelligence" emptyReason="Choose the intended rival and any required tender." /></> : null,
    } : null} /></div>;
}

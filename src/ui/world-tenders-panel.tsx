'use client';

import { useId, useState } from 'react';
import { JURISDICTIONS } from '../content/governance/jurisdictions';
import { TENDER_KINDS, TENDER_RULES } from '../content/governance/tenders-consortiums';
import { formatMoney, formatUnits } from '../core/math';
import { getTenderView, tenderBidEstimate } from '../modules/world-tenders';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioWorldSelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { WORLD_LOCK } from './world-map';
import { WorkspacePager } from './workspace-views';
import { StudioLockNote } from './studio-lock-note';

const PAGE_SIZE = 6;
const tenderStatus = { open: 'Open for bids', unawarded: 'Closed without an award', delivering: 'Delivering', delivered: 'Delivered', forfeited: 'Forfeited' } as const;
const priority = { open: 0, delivering: 1, delivered: 2, forfeited: 2, unawarded: 2 } as const;

export function WorldTendersPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), intent = useStudioWorldSelection(), world = game.slices.world;
  const [selectedId, setSelectedId] = useState<string | undefined>(), [tab, setTab] = useState('overview');
  const [seen, setSeen] = useState<number | null>(null), [page, setPage] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, { modelId?: string; priceBps?: number }>>({});
  const rows = Object.values(world.governance.tenders).sort((a, b) => priority[a.status] - priority[b.status] || b.openedWeek - a.openedWeek || a.id.localeCompare(b.id));
  if (intent?.kind === 'world-tender' && intent.intentId !== seen) {
    setSeen(intent.intentId); setSelectedId(intent.tenderId); setTab('overview'); setPage(Math.max(0, Math.floor(rows.findIndex(row => row.id === intent.tenderId) / PAGE_SIZE)));
  }
  if (world.unlockedWeek === null) return <Section id="contracts-tenders" title="Contracts & tenders" className="world-workspace"><StudioLockNote status>{WORLD_LOCK}</StudioLockNote></Section>;
  const selected = getTenderView(game, selectedId ?? rows[0]?.id ?? '');
  const record = selected?.tender;
  const draft = record ? drafts[record.id] ?? {} : {};
  const modelId = draft.modelId ?? selected?.ownBid?.modelId ?? selected?.models.find(item => !item.reason)?.modelId ?? selected?.models[0]?.modelId ?? '';
  const model = selected?.models.find(item => item.modelId === modelId);
  const priceBps = draft.priceBps ?? selected?.ownBid?.priceBps ?? TENDER_RULES.maxPriceBps;
  const estimate = record && model ? tenderBidEstimate(game, record.id, game.playerCompanyId, model.modelId, priceBps) : null;
  const ownAwards = rows.filter(row => row.status === 'delivering' && row.award?.companyId === game.playerCompanyId);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
  const visible = rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const change = (patch: Partial<typeof draft>) => { if (record) setDrafts(previous => ({ ...previous, [record.id]: { ...draft, ...patch } })); };
  const award = record?.award;
  const bidding = record?.status === 'open';
  const points = (award?.companyPoints ?? 0) + (award?.partnerPoints ?? 0);
  return <Section id="contracts-tenders" title="Contracts & tenders" className="world-workspace">
    <SystemWorkspace id={id} label="Public procurement tenders" listLabel="Tender and delivery records" selectedId={record?.id ?? null}
      onSelect={value => { setSelectedId(value); setTab('overview'); }}
      groups={[{ id: 'tenders', items: visible.map(row => ({ id: row.id, title: TENDER_KINDS[row.kind].name,
        meta: JURISDICTIONS[row.jurisdictionId].name + ' · closes Week ' + row.closesWeek, badge: { label: tenderStatus[row.status] } })) }]}
      listFooter={<WorkspacePager label="Public tenders" page={currentPage} count={rows.length} size={PAGE_SIZE} onChange={setPage} />}
      status={{ label: 'Procurement status', items: [{ id: 'open', label: 'Open tenders', value: rows.filter(row => row.status === 'open').length },
        { id: 'points', label: 'Your delivery last week', value: ownAwards.reduce((sum, row) => sum + (row.award?.last?.companyPoints ?? 0) + (row.award?.last?.partnerPoints ?? 0), 0) + ' points' },
        { id: 'escrow', label: 'Your outstanding escrow', value: formatMoney(ownAwards.reduce((sum, row) => sum + (row.award?.amountCents ?? 0), 0)) }] }}
      placeholder={<p role="status">{selectedId ? 'This exact tender is unavailable.' : 'Jurisdictions announce their first tenders after Act IV opens. Check this board for new bids.'}</p>}
      detail={record && selected ? { title: selected.definition.name, eyebrow: selected.jurisdiction.name, badge: { label: tenderStatus[record.status] },
        tabsLabel: 'Tender views', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'overview', label: 'Overview', content: <>
            <p>{selected.definition.description}</p><Metrics><Metric label="Certification required">Tier {record.level}</Metric><Metric label="Closes">Week {record.closesWeek}</Metric>
              {award && <><Metric label="Awarded to">{game.slices.company.companies[award.companyId]?.name ?? 'Saved supplier'}</Metric><Metric label="Delivery progress">{points} / {award.requiredPoints} points{award.paused && ' · Paused'}</Metric></>}
            </Metrics>
            {award && <progress value={points} max={award.requiredPoints} aria-label="Tender delivery progress" />}
          </> },
          { id: 'models', label: 'Models', content: <div className="table-scroll"><table className="compact-table"><caption>Fit and certification by exact version</caption><thead><tr><th scope="col">Model</th><th scope="col">Fit</th><th scope="col">Eligibility</th></tr></thead><tbody>{selected.models.slice(0, 6).map(item => <tr key={item.modelId}><th scope="row"><a href={'#fleet/model/' + encodeURIComponent(item.modelId)}>{item.name}</a></th><td>{percent(item.fitBps)}</td><td>{item.reason ?? 'Eligible'}</td></tr>)}</tbody></table><p><a href={'#world-governments/' + record.jurisdictionId}>Review the required certificate</a></p></div> },
          { id: 'economics', label: 'Economics', content: <Metrics><Metric label="Award ceiling">{formatMoney(record.ceilingCents)}</Metric>
            <Metric label="Weekly delivery request">{formatUnits(TENDER_RULES.requestedWorkCUwPerWeek)} research CUw · {formatWorkPoints(TENDER_RULES.requestedResearchStaffWeeksPerWeek)} Research points</Metric>
            {estimate && bidding && <><Metric label="Bid payout">{formatMoney(estimate.amountCents)}</Metric><Metric label="Score estimate">{percent(estimate.scoreBps)}</Metric><Metric label="Policy analyst fit">{percent(estimate.analystFitBps)}</Metric></>}
            {award && <Metric label="Award amount">{formatMoney(award.amountCents)}</Metric>}</Metrics> },
          { id: 'history', label: 'History', content: <ul className="world-record-list"><li><strong>Week {record.openedWeek}</strong><span>Tender opened</span></li>
            {selected.ownBid && <li><strong>Week {selected.ownBid.week}</strong><span>Your bid · {percent(selected.ownBid.priceBps)} of ceiling{selected.ownBid.withdrawn && ' · Withdrawn'}</span></li>}
            {award?.last && <li><strong>Week {award.last.week}</strong><span>{award.last.companyPoints} supplier + {award.last.partnerPoints} partner points{award.last.reason && ' · ' + award.last.reason}</span></li>}
            {award?.deliveredWeek != null && <li><strong>Week {award.deliveredWeek}</strong><span>Programme completed</span></li>}</ul> },
        ], action: bidding ? <>
          <label className="line-control world-model-picker">Model for the bid<select value={modelId} onChange={event => change({ modelId: event.target.value })}><option value="" disabled>Choose a certified model</option>
            {modelId && !model && <option value={modelId}>Selected model unavailable</option>}{selected.models.map(item => <option key={item.modelId} value={item.modelId}>{item.name}{item.reason ? ' · Check requirements' : ' · Eligible'}</option>)}</select></label>
          <label className="line-control">Bid price<span className="world-bid-range"><input type="range" min={TENDER_RULES.minPriceBps / 100} max={TENDER_RULES.maxPriceBps / 100} step={1} value={priceBps / 100} onChange={event => change({ priceBps: Number(event.target.value) * 100 })} /><output>{percent(priceBps)} of ceiling</output></span></label>
          {estimate && <p>{formatMoney(estimate.amountCents)} if awarded · {percent(estimate.scoreBps)} estimated score</p>}
          <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={model ? { kind: 'bid_tender', tenderId: record.id, modelId: model.modelId, priceBps } : null} label="Place bid" taskAction="procurement-bid" emptyReason="Choose an owned model with the required certificate." />
          {selected.canWithdraw && <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'cancel_tender_bid', tenderId: record.id }} label="Withdraw bid" compact />}
        </> : selected.canPause && award ? <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'set_tender_programme_paused', tenderId: record.id, paused: !award.paused }} label={award.paused ? 'Resume programme' : 'Pause programme'} /> : null,
      } : null} />
  </Section>;
}

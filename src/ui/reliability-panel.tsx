'use client';

import { useId, useMemo, useState } from 'react';
import type { GameState } from '../contracts/types';
import { checkedAdd, formatMoney, formatUnits } from '../core/math';
import { operationsSuspended } from '../core/cash-crisis';
import { getInfrastructureView } from '../modules/infrastructure';
import { fabType } from '../modules/industry-fabs';
import { useStudioIndustrySelection } from './studio-interaction-context';
import { Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { SystemWorkspace } from './system-workspace';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const PAGE_SIZE = 8;
const VIEWS = [{ id: 'capacity', label: 'Capacity & upkeep' }, { id: 'assets', label: 'Hardware records' }] as const;
type ReliabilityView = typeof VIEWS[number]['id'];

const showCU = (value: number) => formatUnits(value) + ' CU';
const showMU = (value: number) => formatUnits(value) + ' MU';
const names = { rack: 'Rack', fab: 'Fabrication line' };
const assetLink = (key: string) => '#reliability/' + key.split(':', 1)[0] + '/' + encodeURIComponent(key.slice(key.indexOf(':') + 1));

function hardwareReport(game: GameState) {
  const owner = game.playerCompanyId, industry = game.slices.industry;
  const nextWeek = game.week + 1;
  const infrastructure = getInfrastructureView({ ...game, week: nextWeek });
  const pools = infrastructure.pools.filter(pool => pool.ownership === 'owned');
  const operating = !operationsSuspended(game, owner);
  const racks = infrastructure.racks.filter(rack => rack.status === 'installed' || rack.status === 'parked');
  const fabs = Object.values(industry.fabs).filter(fab => fab.companyId === owner && fab.status === 'active');
  const orders = Object.values(industry.overhauls).filter(order => order.companyId === owner)
    .sort((a, b) => a.offlineWeek - b.offlineWeek || a.id.localeCompare(b.id));
  const ordersByAsset = new Map<string, typeof orders>();
  for (const order of orders) {
    const entries = ordersByAsset.get(order.assetKey) ?? [];
    entries.push(order);
    ordersByAsset.set(order.assetKey, entries);
  }
  const offline = new Set(orders.filter(order => order.offlineWeek === nextWeek).map(order => order.assetKey));
  const poolsById = new Map(pools.map(pool => [pool.id, pool]));
  const assets = [
    ...racks.map(rack => ({
      assetKey: 'rack:' + rack.id, id: rack.id, kind: 'rack' as const, name: rack.name + ' rack', location: rack.locationName,
      siteId: rack.location, upkeep: rack.fixedCostCents, cu: rack.usableCU, mu: rack.memoryMU,
      pool: poolsById.get(`owned:${rack.location}:${rack.hardwareId}`), stopped: rack.status === 'parked',
      stoppedLabel: 'Parked', href: '#infrastructure',
    })),
    ...fabs.map(fab => ({
      assetKey: 'fab:' + fab.id, id: fab.id, kind: 'fab' as const, name: fab.name,
      location: game.slices.compute.facilities[fab.siteId]?.name ?? 'Site', siteId: fab.siteId,
      upkeep: fabType(fab.type)!.upkeepCentsPerWeek, cu: undefined, mu: undefined, pool: undefined,
      stopped: fab.paused, stoppedLabel: 'Paused', href: '#fabs/' + encodeURIComponent(fab.id),
    })),
  ].sort((a, b) => a.location.localeCompare(b.location) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const assetNames = new Map(assets.map(asset => [asset.assetKey, asset.name]));
  const historicalAssets = [...ordersByAsset.keys()].filter(key => !assetNames.has(key)).map(assetKey => ({
    assetKey, id: assetKey.slice(assetKey.indexOf(':') + 1), kind: 'historical' as const,
    name: assetKey.startsWith('rack:') ? 'Former rack' : 'Former fabrication line',
  }));
  const sites = infrastructure.facilities.filter(site => site.status === 'active'
    && (site.powerDemand > site.powerLimit || site.coolingDemand > site.coolingLimit));
  return {
    nextWeek, pools, sites, operating, assets, historicalAssets, assetNames, offline, ordersByAsset,
    scheduled: orders.filter(order => order.status === 'scheduled'),
    rackUpkeep: racks.map(rack => rack.fixedCostCents).reduce(checkedAdd, 0),
    fabUpkeep: fabs.map(fab => fabType(fab.type)!.upkeepCentsPerWeek).reduce(checkedAdd, 0),
    usableCU: operating ? pools.map(pool => pool.capacityCU).reduce(checkedAdd, 0) : 0,
  };
}

type Report = ReturnType<typeof hardwareReport>;
type Asset = Report['assets'][number];
type HardwareRecord = Asset | Report['historicalAssets'][number];

function assetStatus(asset: Asset, report: Report): string {
  if (!report.operating) return 'Lab closed';
  if (report.offline.has(asset.assetKey)) return 'Offline in Week ' + report.nextWeek;
  if (asset.stopped) return asset.stoppedLabel;
  if (asset.pool?.bottleneck) return asset.pool.capacityCU ? 'Limited by pool' : 'Unavailable';
  return 'Available';
}

function Overview({ report }: { report: Report }) {
  const [poolPage, setPoolPage] = useState(0), [outagePage, setOutagePage] = useState(0);
  const poolIndex = Math.min(poolPage, Math.max(0, Math.ceil(report.pools.length / PAGE_SIZE) - 1));
  const outageIndex = Math.min(outagePage, Math.max(0, Math.ceil(report.scheduled.length / PAGE_SIZE) - 1));
  return <div className="reliability-overview">
    <section className="reliability-upkeep" aria-label="Upkeep and capacity summary">
      <h3>Maintenance included in upkeep</h3>
      <Metrics>
        <Metric label={'Usable owned compute · Week ' + report.nextWeek}>{showCU(report.usableCU)}</Metric>
        <Metric label="Rack upkeep per week">{formatMoney(report.rackUpkeep)}</Metric>
        <Metric label="Fab upkeep base rate per week">{formatMoney(report.fabUpkeep)}</Metric>
        <Metric label="Paid overhauls remaining">{report.scheduled.length}</Metric>
      </Metrics>
      {!report.operating && <p>Operations have ended. Upkeep rates are shown for reference.</p>}
      {report.fabUpkeep > 0 && <p className="small-note">Industrial electricity terms affect the final fab bill. <a href="#energy">Review electricity</a>.</p>}
    </section>
    <section className="reliability-pools" aria-label="Connected pools">
      <h3>Connected pools</h3>
      <p>Week {report.nextWeek} capacity, based on installed hardware, current staffing and paid outages. Work must fit in one compatible pool.</p>
      {report.pools.length ? <>
        <table className="compact-table reliability-table">
          <thead><tr><th scope="col">Pool</th><th scope="col">Usable compute</th><th scope="col">Usable memory</th><th scope="col">Availability</th></tr></thead>
          <tbody>{report.pools.slice(poolIndex * PAGE_SIZE, (poolIndex + 1) * PAGE_SIZE).map(pool => <tr key={pool.id}>
            <th scope="row">{pool.name}</th>
            <td>{showCU(report.operating ? pool.capacityCU : 0)}</td>
            <td>{showMU(report.operating ? pool.memoryMU : 0)}</td>
            <td>{!report.operating ? 'Lab closed' : pool.bottleneck || 'Ready'}</td>
          </tr>)}</tbody>
        </table>
        <WorkspacePager label="Connected pools" page={poolIndex} count={report.pools.length} size={PAGE_SIZE} onChange={setPoolPage} />
      </> : <p>Once a rack is installed, its capacity appears here. <a href="#infrastructure">Open Racks &amp; facilities</a>.</p>}
      {report.sites.length > 0 && <div className="reliability-site-limits">
        <h4>Sites over their operating limits</h4>
        <ul>{report.sites.map(site => <li key={site.id}>
          <a href={'#sites/' + encodeURIComponent(site.id)}>{site.name}</a>
          {site.powerDemand > site.powerLimit && <span>Power {formatUnits(site.powerDemand)} / {formatUnits(site.powerLimit)} units</span>}
          {site.coolingDemand > site.coolingLimit && <span>Cooling {formatUnits(site.coolingDemand)} / {formatUnits(site.coolingLimit)} units</span>}
        </li>)}</ul>
      </div>}
      <a href="#capacity">Review capacity and allocations</a>
    </section>
    {report.scheduled.length > 0 && <section className="reliability-outages" aria-label="Paid overhauls">
      <h3>Paid overhauls</h3>
      <ul className="industry-history">{report.scheduled.slice(outageIndex * PAGE_SIZE, (outageIndex + 1) * PAGE_SIZE).map(order => <li key={order.id}>
        <a href={assetLink(order.assetKey)}>{report.assetNames.get(order.assetKey) ?? 'Hardware record'} · {order.assetKey.slice(order.assetKey.indexOf(':') + 1)}</a>
        <span>Offline in Week {order.offlineWeek}</span><span>{formatMoney(order.feeCents)} paid</span>
      </li>)}</ul>
      <WorkspacePager label="Paid overhauls" page={outageIndex} count={report.scheduled.length} size={PAGE_SIZE} onChange={setOutagePage} />
    </section>}
  </div>;
}

export function ReliabilityPanel({ game }: PanelProps) {
  const id = useId(), selection = useStudioIndustrySelection();
  const report = useMemo(() => hardwareReport(game), [game]);
  const [view, setView] = useState<ReliabilityView>('capacity');
  const [assetKey, setAsset] = useState<string>(), [page, setPage] = useState(0);
  const [seen, setSeen] = useState<number | null>(null), [problem, setProblem] = useState<string>();
  const [query, setQuery] = useState('');
  const records: HardwareRecord[] = [...report.assets, ...report.historicalAssets];
  if (selection?.kind === 'industry-asset' && selection.intentId !== seen) {
    setSeen(selection.intentId); setAsset(selection.assetKey); setProblem(selection.unavailableReason); setView('assets'); setQuery('');
    setPage(Math.max(0, Math.floor(records.findIndex(asset => asset.assetKey === selection.assetKey) / PAGE_SIZE)));
  }
  const search = query.trim().toLocaleLowerCase('en-US');
  const matching = records.filter(asset => [asset.name, asset.id, asset.kind === 'historical' ? '' : asset.location]
    .some(value => value.toLocaleLowerCase('en-US').includes(search)));
  const selected = (assetKey ? records.find(asset => asset.assetKey === assetKey) : matching[0]);
  const index = Math.min(page, Math.max(0, Math.ceil(matching.length / PAGE_SIZE) - 1));
  const record = !problem ? selected : undefined;
  const asset = record?.kind !== 'historical' ? record : undefined;
  const orders = report.ordersByAsset.get(record?.assetKey ?? '') ?? [];
  const badge = asset ? assetStatus(asset, report) : 'Historical record';
  return <Section id="reliability" title="Hardware reliability" className="industry-workspace reliability-workspace">
    <WorkspaceTabs id={id} label="Reliability views" value={view} onChange={setView} items={VIEWS} />
    <div id={id + '-panel-capacity'} role="tabpanel" aria-labelledby={id + '-tab-capacity'} hidden={view !== 'capacity'}><Overview report={report} /></div>
    <div id={id + '-panel-assets'} role="tabpanel" aria-labelledby={id + '-tab-assets'} hidden={view !== 'assets'}>
      <SystemWorkspace id={id + '-hardware'} label="Hardware records" listLabel="Assets"
        toolbar={<label className="reliability-search">Search hardware<input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>}
        selectedId={record?.assetKey ?? null} onSelect={key => { setAsset(key); setProblem(undefined); }}
        groups={[{ id: 'assets', items: matching.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE).map(row => ({
          id: row.assetKey, title: row.name,
          meta: row.kind === 'historical' ? 'Historical record' : row.location + ' · ' + assetStatus(row, report),
        })) }]}
        empty={<p role="status">{records.length ? 'No hardware matches your search.' : 'Installed racks and fabrication lines will appear here.'}</p>}
        listFooter={<WorkspacePager label="Hardware records" page={index} count={matching.length} size={PAGE_SIZE} onChange={setPage} />}
        placeholder={<p role="status">{problem ?? (assetKey ? 'This hardware record is unavailable.' : 'Choose a hardware record.')}</p>}
        detail={record ? {
          title: record.name, eyebrow: asset ? names[asset.kind] : undefined, badge: { label: badge, tone: badge.startsWith('Offline') ? 'warning' : 'neutral' },
          tabsLabel: 'Hardware record', activeTab: 'overview', onTabChange: () => {},
          tabs: [{ id: 'overview', label: 'Overview', content: <div className="reliability-record">
            <p>Asset ID <code>{record.id}</code></p>
            {asset && <>
              <Metrics><Metric label="Site">{asset.location}</Metric><Metric label="Weekly upkeep base rate">{formatMoney(asset.upkeep)}</Metric>
                {asset.kind === 'rack' && <Metric label="Installed capacity">{showCU(asset.cu)} · {showMU(asset.mu)}</Metric>}
              </Metrics>
              {asset.pool?.bottleneck && <p>{asset.pool.bottleneck}</p>}
              <div className="industry-record-links">
                <a href={asset.href}>{asset.kind === 'rack' ? 'Open Racks & facilities' : 'Open fabrication line'}</a>
                {asset.siteId !== 'colocation' && <a href={'#sites/' + encodeURIComponent(asset.siteId)}>Inspect site</a>}
              </div>
            </>}
            {orders.length > 0 && <>
              <h4>Overhaul receipts</h4>
              <ul className="industry-history">{orders.map(order => <li key={order.id}>
                <span>{order.status === 'complete' ? 'Completed in Week ' : 'Offline in Week '}{order.offlineWeek}</span>
                <span>{formatMoney(order.feeCents)} paid in Week {order.orderedWeek}</span>
              </li>)}</ul>
            </>}
          </div> }],
        } : null} />
    </div>
  </Section>;
}

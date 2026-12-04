'use client';

import { useMemo, useState } from 'react';
import { CONDITION_BANDS } from '../content/industry/reliability';
import { OVERHAUL_BATCH_LIMIT } from '../contracts/industry';
import { formatMoney } from '../core/math';
import { getIndustryReliabilityView, getOverhaulBatchQuote } from '../modules/industry-reliability';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { WorkspacePager } from './workspace-views';

export type ReliabilityAsset = ReturnType<typeof getIndustryReliabilityView>['assets'][number];
const PAGE_SIZE = 6;
const PLAN_FILTERS = [
  { id: 'eligible', name: 'Available for overhaul' }, { id: 'worn', name: 'Below full performance' }, { id: 'all', name: 'All assets' },
] as const;
type PlanFilter = typeof PLAN_FILTERS[number]['id'];

function matchPlan(row: ReliabilityAsset, scope: PlanFilter, query: string) {
  if (scope === 'eligible' && row.reason) return false;
  if (scope === 'worn' && row.conditionBps >= CONDITION_BANDS[0].minConditionBps) return false;
  return !query || [row.name, row.location, row.id].some(value => value.toLocaleLowerCase('en-US').includes(query));
}

export function MaintenancePlan({ game, canAct, onQueue, assets }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  assets: readonly ReliabilityAsset[];
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [filter, setFilter] = useState<PlanFilter>('eligible'), [search, setSearch] = useState('');
  const [assetPage, setAssetPage] = useState(0), [quotePage, setQuotePage] = useState(0), [scheduledPage, setScheduledPage] = useState(0);
  const [showScheduled, setShowScheduled] = useState(false);
  const quote = useMemo(() => chosen.length ? getOverhaulBatchQuote(game, chosen) : null, [game, chosen]);
  const orders = quote?.orders ?? [];
  const days = [...new Set(orders.map(order => order.offlineWeek))].sort((first, second) => first - second);
  const byId = new Map(assets.map(asset => [asset.assetKey, asset]));
  const selected = new Set(chosen);
  const query = search.trim().toLocaleLowerCase('en-US');
  const matching = assets.filter(asset => matchPlan(asset, filter, query));
  const eligible = matching.filter(asset => !asset.reason && !selected.has(asset.assetKey)).slice(0, OVERHAUL_BATCH_LIMIT - chosen.length);
  const pagedAssets = Math.min(assetPage, Math.max(0, Math.ceil(matching.length / PAGE_SIZE) - 1));
  const pagedQuote = Math.min(quotePage, Math.max(0, Math.ceil(orders.length / PAGE_SIZE) - 1));
  const scheduled = assets.filter(row => row.overhaul?.status === 'scheduled')
    .sort((first, second) => first.overhaul!.offlineWeek - second.overhaul!.offlineWeek || first.assetKey.localeCompare(second.assetKey));
  const pagedSchedule = Math.min(scheduledPage, Math.max(0, Math.ceil(scheduled.length / PAGE_SIZE) - 1));
  const choose = (next: string[]) => { setChosen(next); setQuotePage(0); };
  return <div className="reliability-plan-layout">
    <section className="reliability-plan-assets" aria-label="Assets to overhaul">
      <h3>Assets to overhaul</h3>
      <div className="industry-form-row reliability-filters">
        <label>Find an asset<input type="search" value={search} onChange={event => { setSearch(event.target.value); setAssetPage(0); }} /></label>
        <label>Overhaul candidates<select value={filter} onChange={event => { setFilter(event.target.value as PlanFilter); setAssetPage(0); }}>
          {PLAN_FILTERS.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select></label>
      </div>
      <div className="industry-record-links reliability-plan-actions">
        <button type="button" disabled={!eligible.length} onClick={() => choose([...chosen, ...eligible.map(asset => asset.assetKey)])}>Select up to {OVERHAUL_BATCH_LIMIT} matching assets</button>
        <button type="button" disabled={!chosen.length} onClick={() => choose([])}>Clear selection</button>
      </div>
      {matching.length ? <ul className="reliability-plan-list" aria-label="Overhaul selection">
        {matching.slice(pagedAssets * PAGE_SIZE, (pagedAssets + 1) * PAGE_SIZE).map(row => {
          const checked = selected.has(row.assetKey);
          return <li key={row.assetKey}>
            <label className="reliability-asset-choice"><input type="checkbox" checked={checked} aria-label={'Select ' + row.name + ' ' + row.id}
              disabled={!checked && (chosen.length >= OVERHAUL_BATCH_LIMIT || !!row.reason)}
              onChange={() => choose(checked ? chosen.filter(id => id !== row.assetKey) : [...chosen, row.assetKey])} />
              <span><strong>{row.name}</strong><small>{row.location} · {row.id}</small></span></label>
            <div className="reliability-row-status"><span>{percent(row.conditionBps)} condition</span><small>{row.reason ?? formatMoney(row.feeCents) + ' overhaul'}</small></div>
          </li>;
        })}
      </ul> : <p role="status">No assets match these filters.</p>}
      <WorkspacePager label="Overhaul candidates" page={pagedAssets} count={matching.length} size={PAGE_SIZE} onChange={setAssetPage} />
    </section>
    <section className="reliability-plan-quote" aria-label="Maintenance quote">
      <h3>Maintenance quote</h3>
      <Metrics><Metric label="Selected">{chosen.length} / {OVERHAUL_BATCH_LIMIT}</Metric>
        {orders.length > 0 && <><Metric label="Upfront fee">{formatMoney(quote!.feeCents)}</Metric><Metric label="Offline weeks">{days.length === 1 ? 'Week ' + days[0] : 'Weeks ' + days[0] + '–' + days.at(-1)}</Metric></>}
      </Metrics>
      <p>Each asset goes offline for one week. Racks sharing a compute pool and fabs at the same site are staggered.</p>
      {orders.length > 0 && <><ul className="reliability-plan-list" aria-label="Proposed outage schedule">
        {orders.slice(pagedQuote * PAGE_SIZE, (pagedQuote + 1) * PAGE_SIZE).map(order => {
          const asset = byId.get(order.assetKey);
          return <li key={order.assetKey}><span><strong>{order.name}</strong>{asset && <small>{asset.location} · {asset.id}</small>}</span>
            <div className="reliability-row-status"><strong>Offline Week {order.offlineWeek}</strong><small>{formatMoney(order.feeCents)}</small></div></li>;
        })}
      </ul><WorkspacePager label="Proposed outage schedule" page={pagedQuote} count={orders.length} size={PAGE_SIZE} onChange={setQuotePage} /></>}
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={chosen.length ? { kind: 'start_overhaul_batch', assetKeys: chosen } : null}
        label="Schedule selected overhauls" taskAction="reliability-decision" emptyReason="Select assets to see the fee and offline weeks." />
      {scheduled.length > 0 && <div className="reliability-schedule">
        <button type="button" aria-expanded={showScheduled} onClick={() => setShowScheduled(value => !value)}>{showScheduled ? 'Hide' : 'Show'} scheduled overhauls ({scheduled.length})</button>
        {showScheduled && <><ul className="reliability-plan-list" aria-label="Paid scheduled overhauls">
          {scheduled.slice(pagedSchedule * PAGE_SIZE, (pagedSchedule + 1) * PAGE_SIZE).map(asset => <li key={asset.assetKey}>
            <span><a href={'#reliability/' + asset.kind + '/' + encodeURIComponent(asset.id)}>{asset.name}</a><small>{asset.location} · {asset.id}</small></span>
            <div className="reliability-row-status"><strong>Offline Week {asset.overhaul!.offlineWeek}</strong><small>{formatMoney(asset.overhaul!.feeCents)} paid</small></div>
          </li>)}
        </ul><WorkspacePager label="Paid scheduled overhauls" page={pagedSchedule} count={scheduled.length} size={PAGE_SIZE} onChange={setScheduledPage} /></>}
      </div>}
    </section>
  </div>;
}

'use client';

import { useId, useState } from 'react';
import { WORLD_REGIONS, type WorldRegionId } from '../content/industry/world-regions';
import { SUPPLY_RULES, SUPPLY_TYPES } from '../content/supply/commodities';
import { FREIGHT_RULES } from '../content/supply/freight';
import type { CommodityId } from '../contracts/supply';
import { formatMoney } from '../core/math';
import { getSupplyView, quoteMaterialPurchase } from '../modules/industry-supply';
import { quoteFreight } from '../modules/industry-freight';
import { getWaitingFacilityMaterialClaim } from '../modules/infrastructure';
import { ActionControl, Metric, Metrics, parseWhole, Section } from './components';
import type { PanelProps } from './panels';
import { researchPercent } from './research-era-view';
import { useStudioIndustrySelection } from './studio-interaction-context';
import { SystemWorkspace, type SystemWorkspaceDetail } from './system-workspace';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const SUPPLY_TABS = [{ id: 'markets', label: 'Markets' }, { id: 'stock', label: 'Stock' }, { id: 'freight', label: 'Freight' }] as const;
const PAGE_SIZE = 6;
const DEFAULT_MARKET = 'north-america:kits';
const PLAN_FREIGHT = 'plan-freight';
type SupplyTab = (typeof SUPPLY_TABS)[number]['id'];
type RegionalTab = Exclude<SupplyTab, 'freight'>;
type Market = ReturnType<typeof getSupplyView>['markets'][number];
type SupplyView = ReturnType<typeof getSupplyView>;
type FreightDraft = { from: WorldRegionId; to: WorldRegionId; commodity: CommodityId; quantity: string };

const INITIAL_FREIGHT: FreightDraft = { from: 'north-america', to: 'south-america', commodity: 'kits', quantity: '1' };
const EVENT_LABELS = { purchase: 'Purchased', consume: 'Used', ship: 'Dispatched', deliver: 'Delivered' } as const;
const regionLabel = (id: WorldRegionId) => WORLD_REGIONS.find(region => region.id === id)?.name ?? id;
const materialLabel = (id: CommodityId) => SUPPLY_TYPES.find(material => material.id === id)?.name ?? id;
const marketId = (region: WorldRegionId, commodity: CommodityId) => region + ':' + commodity;
const number = (value: number) => value.toLocaleString('en-US');
const week = (value: number | null | undefined) => value == null ? 'Unavailable' : 'Week ' + value;

function ResearchLink({ id, children }: { id: 'SUP1' | 'FRT1'; children: string }) {
  return <a href={'#technology/' + id}>{children}</a>;
}

function SupplyHistory({ records }: { records: SupplyView['events'] }) {
  const [page, setPage] = useState(0);
  const current = Math.min(page, Math.max(0, Math.ceil(records.length / PAGE_SIZE) - 1));
  if (!records.length) return <p>No recorded activity for this material and region.</p>;
  return <><ul className="industry-history" aria-label="Material activity">{records.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((event, index) =>
    <li key={event.week + ':' + event.kind + ':' + (event.ref ?? index)}><strong>Week {event.week}</strong>
      <span>{EVENT_LABELS[event.kind]} {number(event.quantity)} units{event.unitCents > 0 ? ' · ' + formatMoney(event.unitCents) + ' each' : ''}</span>
    </li>)}</ul><WorkspacePager label="Material activity" page={current} count={records.length} size={PAGE_SIZE} onChange={setPage} /></>;
}

function RegionSelect({ label, value, onChange }: { label: string; value: WorldRegionId; onChange: (value: WorldRegionId) => void }) {
  return <label>{label}<select value={value} onChange={event => onChange(event.target.value as WorldRegionId)}>
    {WORLD_REGIONS.map(region => <option key={region.id} value={region.id}>{region.name}</option>)}
  </select></label>;
}

function QuantityInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label>Quantity<input type="number" min={1} max={SUPPLY_RULES.maxPurchaseUnits} step={1} value={value} onChange={event => onChange(event.target.value)} /></label>;
}

export function SupplyChainPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), owner = game.playerCompanyId, intent = useStudioIndustrySelection();
  const view = getSupplyView(game, owner);
  const shortage = getWaitingFacilityMaterialClaim(game, owner);
  const [area, setArea] = useState<SupplyTab>('markets');
  const [detailTab, setDetailTab] = useState('overview');
  const [markets, setMarkets] = useState<Record<RegionalTab, string>>({ markets: DEFAULT_MARKET, stock: DEFAULT_MARKET });
  const [pages, setPages] = useState<Record<SupplyTab, number>>({ markets: 0, stock: 0, freight: 0 });
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [shipmentId, setShipmentId] = useState(PLAN_FREIGHT);
  const [freight, setFreight] = useState(INITIAL_FREIGHT);
  const [seen, setSeen] = useState<number | null>(null);
  const [unavailable, setUnavailable] = useState<string>();
  if (intent?.kind === 'industry-supply' && intent.intentId !== seen) {
    setSeen(intent.intentId); setArea(intent.view); setDetailTab('overview'); setUnavailable(intent.unavailableReason);
    const destination = intent.view;
    if (destination === 'freight') {
      setShipmentId(intent.shipmentId ?? PLAN_FREIGHT);
      const index = view.shipments.findIndex(row => row.id === intent.shipmentId);
      if (index >= 0) setPages(old => ({ ...old, freight: Math.floor(index / PAGE_SIZE) }));
    } else if (intent.region && intent.commodity) {
      const exactId = marketId(intent.region, intent.commodity);
      setMarkets(old => ({ ...old, [destination]: exactId }));
      const index = view.markets.findIndex(row => marketId(row.region, row.commodity) === exactId);
      if (index >= 0) setPages(old => ({ ...old, [destination]: Math.floor(index / PAGE_SIZE) }));
    }
  }

  const pickArea = (next: SupplyTab) => { setArea(next); setDetailTab('overview'); setUnavailable(undefined); };
  const patchFreight = (patch: Partial<FreightDraft>) => setFreight(old => ({ ...old, ...patch }));
  const matching = area === 'freight' ? view.shipments.length : view.markets.length;
  const page = Math.min(pages[area], Math.max(0, Math.ceil(matching / PAGE_SIZE) - 1));
  const items = area === 'freight' ? [] : view.markets.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const row = area !== 'freight' ? view.markets.find(record => marketId(record.region, record.commodity) === markets[area]) : undefined;
  const shipment = area === 'freight' ? view.shipments.find(record => record.id === shipmentId) : undefined;
  const planningFreight = area === 'freight' && shipmentId === PLAN_FREIGHT;
  const origin = view.markets.find(record => record.region === freight.from && record.commodity === freight.commodity);
  const destination = view.markets.find(record => record.region === freight.to && record.commodity === freight.commodity);
  const currentShipments = view.shipments.filter(record => record.arrivedWeek === null);
  const stockTotal = (commodity: CommodityId) => view.markets.filter(record => record.commodity === commodity).reduce((sum, record) => sum + record.ownedUnits, 0);
  const currentAsset = row ? marketId(row.region, row.commodity) : null;
  const quantityText = currentAsset ? quantities[currentAsset] ?? '1' : '1';
  const purchaseUnits = parseWhole(quantityText);
  const freightUnits = parseWhole(freight.quantity);
  const buyPayload = row && purchaseUnits && purchaseUnits <= SUPPLY_RULES.maxPurchaseUnits && area === 'markets' && view.purchaseReady
    ? { kind: 'buy_materials' as const, region: row.region, commodity: row.commodity, quantity: purchaseUnits, useContract: false } : null;
  const freightPayload = planningFreight && freightUnits && view.freightReady && freight.from !== freight.to
    ? { kind: 'dispatch_freight' as const, from: freight.from, to: freight.to, commodity: freight.commodity, quantity: freightUnits } : null;
  const purchase = buyPayload ? quoteMaterialPurchase(game, owner, buyPayload.region, buyPayload.commodity, buyPayload.quantity, false) : null;
  const route = planningFreight && freight.from !== freight.to
    ? quoteFreight(game, owner, freight.from, freight.to, freight.commodity, freightUnits ?? 1) : null;
  const selected = unavailable ? null : area === 'freight' ? planningFreight ? PLAN_FREIGHT : shipment?.id ?? null : currentAsset;
  const history = row ? view.events.filter(event => event.region === row.region && event.commodity === row.commodity) : [];
  const shipStock = (market: Market) => { patchFreight({ from: market.region, commodity: market.commodity, to: WORLD_REGIONS.find(region => region.id !== market.region)!.id }); setShipmentId(PLAN_FREIGHT); pickArea('freight'); };

  const regionalDetail: SystemWorkspaceDetail | null = row ? {
    title: materialLabel(row.commodity), eyebrow: regionLabel(row.region),
    tabsLabel: area === 'markets' ? 'Market details' : 'Stock details', activeTab: detailTab, onTabChange: setDetailTab,
    tabs: [
      { id: 'overview', label: 'Overview', content: <>
        {area === 'markets' && !view.purchaseReady && <p role="status">Complete <ResearchLink id="SUP1">Regional supply markets</ResearchLink> to buy materials.</p>}
        {area === 'markets' ? <Metrics><Metric label="Spot price">{formatMoney(row.unitCents)} / unit</Metric>
          <Metric label="Market stock">{number(row.stock)} / {number(row.capacity)} units</Metric>
          <Metric label="Available after queued orders">{number(Math.max(0, row.stock - row.reservedUnits))} units</Metric>
          <Metric label="Regional availability">{researchPercent(row.availabilityBps)}</Metric></Metrics>
          : <Metrics><Metric label="Local stock">{number(row.ownedUnits)} units</Metric><Metric label="Inbound">{number(row.inboundUnits)} units</Metric>
            <Metric label="Reserved space for queued orders">{number(row.reservedInboundUnits)} units</Metric><Metric label="Storage limit">{number(row.storageUnits)} units</Metric>
            <Metric label="Unreserved storage">{number(row.storageSpace)} units</Metric></Metrics>}
        {area === 'markets' && <p className="small-note">Your lab has {number(row.ownedUnits)} units here, with space for {number(row.storageSpace)} more after inbound and queued orders.</p>}
        {area === 'stock' && <p className="small-note">Construction and fabrication use materials in their own region.</p>}
      </> },
      { id: 'history', label: 'History', content: <SupplyHistory key={currentAsset} records={history} /> },
    ],
    action: detailTab === 'overview' && (area === 'markets' ? view.purchaseReady ? <>
      <div className="industry-form-row"><QuantityInput value={quantityText} onChange={quantity => setQuantities(old => ({ ...old, [currentAsset!]: quantity }))} /></div>
      {purchase && <p className="small-note">{number(purchase.quantity)} units at {formatMoney(purchase.unitCents)} each · {formatMoney(purchase.feeCents)} total</p>}
      <ActionControl game={game} payload={buyPayload} label="Buy materials" taskAction="supply-chain" canAct={canAct} onQueue={onQueue} emptyReason={'Enter a whole quantity from 1 to ' + number(SUPPLY_RULES.maxPurchaseUnits) + '.'} />
    </> : null : <div className="industry-record-links">
      <a href={'#supply-chain/markets/' + row.region + '/' + row.commodity}>Open this market</a>
      <button type="button" className="studio-surface-button" onClick={() => shipStock(row)}>Ship stock</button>
    </div>),
  } : null;

  const freightDetail: SystemWorkspaceDetail | null = planningFreight ? {
    title: 'Plan a shipment', tabsLabel: 'Freight details', activeTab: 'overview', onTabChange: setDetailTab,
    tabs: [{ id: 'overview', label: 'Overview', content: <>
      {!view.freightReady && <p role="status">Complete <ResearchLink id="FRT1">Interregional freight</ResearchLink> to dispatch shipments.</p>}
      <div className="industry-form-row"><RegionSelect label="From region" value={freight.from} onChange={from => patchFreight({ from })} />
        <RegionSelect label="To region" value={freight.to} onChange={to => patchFreight({ to })} />
        <label>Commodity<select value={freight.commodity} onChange={event => patchFreight({ commodity: event.target.value as CommodityId })}>
          {SUPPLY_TYPES.map(material => <option key={material.id} value={material.id}>{material.name}</option>)}
        </select></label></div>
      <Metrics><Metric label="Stock at origin">{number(origin?.ownedUnits ?? 0)} units</Metric>
        <Metric label="Unreserved space at destination">{destination ? number(destination.storageSpace) + ' units' : 'Unavailable'}</Metric>
        {route && <><Metric label="Shared lane slots">{number(route.usedWeight)} / {number(route.capacity)} booked</Metric>
          <Metric label="Unbooked slots">{number(Math.max(0, route.capacity - route.usedWeight))}</Metric></>}</Metrics>
      {route && <p className="small-note">Both directions share these departure slots for {week(route.departureWeek)}. Each {freight.commodity === 'kits' ? 'kit' : 'substrate unit'} uses {FREIGHT_RULES.weightPerUnit[freight.commodity]} {FREIGHT_RULES.weightPerUnit[freight.commodity] === 1 ? 'slot' : 'slots'}.</p>}
      {freight.from === freight.to && <p role="status">Choose a different destination region.</p>}
    </> }],
    action: view.freightReady ? <>
      <div className="industry-form-row"><QuantityInput value={freight.quantity} onChange={quantity => patchFreight({ quantity })} /></div>
      {route && freightUnits !== null && freightUnits > 0 && <Metrics><Metric label="Slots for this order">{number(route.weight)}</Metric><Metric label="Freight fee">{formatMoney(route.feeCents)}</Metric>
        <Metric label="Departure">{week(route.departureWeek)}</Metric><Metric label="Estimated arrival">{week(route.estimatedArrivalWeek)}</Metric></Metrics>}
      {route && <p className="small-note">The arrival estimate assumes current regional availability.</p>}
      <ActionControl game={game} payload={freightPayload} label="Dispatch freight" taskAction="supply-chain" canAct={canAct} onQueue={onQueue}
        emptyReason={freight.from === freight.to ? 'Choose two different regions.' : 'Enter a positive whole number of units.'} />
    </> : null,
  } : shipment ? {
    title: materialLabel(shipment.kind), eyebrow: regionLabel(shipment.from) + ' → ' + regionLabel(shipment.to),
    badge: { label: shipment.arrivedWeek === null ? 'In transit' : 'Delivered', tone: shipment.arrivedWeek === null ? 'info' : 'good' },
    tabsLabel: 'Shipment details', activeTab: 'overview', onTabChange: setDetailTab,
    tabs: [{ id: 'overview', label: 'Overview', content: <>
      <Metrics><Metric label="Quantity">{number(shipment.quantity)} units</Metric><Metric label="Lane slots used">{number(shipment.weight)}</Metric>
        <Metric label="Freight fee paid">{formatMoney(shipment.feeCents)}</Metric><Metric label="Departed">{week(shipment.departedWeek)}</Metric>
        <Metric label={shipment.arrivedWeek === null ? 'Estimated arrival' : 'Delivered'}>{week(shipment.arrivedWeek ?? shipment.estimatedArrivalWeek)}</Metric></Metrics>
      {shipment.arrivedWeek === null && <label className="supply-progress">Transit progress
        <progress value={shipment.work - shipment.remainingWork} max={shipment.work} />
        <span>{Math.floor((shipment.work - shipment.remainingWork) * 100 / Math.max(1, shipment.work))}% complete</span>
      </label>}
      <div className="industry-record-links"><a href={'#supply-chain/stock/' + shipment.to + '/' + shipment.kind}>View destination stock</a></div>
    </> }],
  } : null;

  const shipmentItems = view.shipments.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(record => ({
    id: record.id, title: regionLabel(record.from) + ' → ' + regionLabel(record.to),
    meta: number(record.quantity) + ' units · ' + materialLabel(record.kind), badge: { label: record.arrivedWeek === null ? 'In transit' : week(record.arrivedWeek) },
  }));
  return <Section id="supply-chain" title="Supply chain" className="industry-workspace supply-chain-workspace">
    <WorkspaceTabs id={id} label="Supply chain views" items={SUPPLY_TABS} value={area} onChange={pickArea} />
    {SUPPLY_TABS.map(tab => <div key={tab.id} role="tabpanel" id={id + '-panel-' + tab.id} aria-labelledby={id + '-tab-' + tab.id} hidden={tab.id !== area}>
      {tab.id === area && <SystemWorkspace id={id + '-' + area} label={tab.label} listLabel={area === 'freight' ? 'Freight records' : 'Regional materials'}
        status={{ label: 'Supply chain status', items: [
          { id: 'kits', label: 'Construction kits', value: number(stockTotal('kits')) + ' in stock' },
          { id: 'substrate', label: 'Fabrication substrate', value: number(stockTotal('substrate')) + ' in stock' },
          { id: 'shipments', label: 'Live shipments', value: currentShipments.length + ' / ' + FREIGHT_RULES.maxActiveShipmentsPerCompany },
          ...(shortage ? [{ id: 'shortage', label: 'Construction waiting', bottleneck: true, value: <a href={'#supply-chain/markets/' + shortage.region + '/kits'}>
            {shortage.siteName} · {number(shortage.kits)} kits required, {number(shortage.stock)} in {regionLabel(shortage.region)}</a> }] : []),
        ] }}
        selectedId={selected} onSelect={value => {
          if (area === 'freight') setShipmentId(value); else setMarkets(old => ({ ...old, [area]: value }));
          setDetailTab('overview'); setUnavailable(undefined);
        }}
        groups={area === 'freight' ? [{ id: 'plan', items: [{ id: PLAN_FREIGHT, title: 'Plan a shipment', meta: 'Compare departure and freight cost' }] },
          { id: 'records', label: 'Shipments', items: shipmentItems }]
          : [{ id: 'regions', items: items.map(market => ({ id: marketId(market.region, market.commodity), title: regionLabel(market.region), meta: materialLabel(market.commodity),
            badge: { label: area === 'markets' ? formatMoney(market.unitCents) + ' / unit' : number(market.ownedUnits) + ' in stock' } })) }]}
        listFooter={<WorkspacePager label={area === 'freight' ? 'Freight shipments' : tab.label} page={page} count={matching} size={PAGE_SIZE} onChange={next => setPages(prev => ({ ...prev, [area]: next }))} />}
        placeholder={<p role="status">{unavailable ?? (area === 'freight' ? 'This shipment is unavailable. Choose a shipment or plan a new one.' : 'This regional material is unavailable. Choose another record.')}</p>}
        detail={unavailable ? null : area === 'freight' ? freightDetail : regionalDetail} />}
    </div>)}
  </Section>;
}

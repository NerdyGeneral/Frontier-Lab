'use client';

import { useState } from 'react';
import { WORLD_REGIONS, type WorldRegionId } from '../content/industry/world-regions';
import { MATERIAL_DISCOUNTS, SUPPLY_RULES, SUPPLY_TYPES, type CommodityId } from '../content/supply/commodities';
import { FREIGHT_RULES } from '../content/supply/freight';
import { formatMoney } from '../core/math';
import { getSupplyView, quoteMaterialPurchase } from '../modules/industry-supply';
import { quoteFreight } from '../modules/industry-freight';
import { getWaitingFacilityMaterialClaim } from '../modules/infrastructure';
import { ActionControl, Metric, Metrics, parseWhole } from './components';
import type { PanelProps } from './panels';
import type { MaterialsFocus } from './silicon-model';
import { useFitRows } from './fit-rows';
import { WorkspacePager } from './workspace-views';

type ActionProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;
export type SupplyView = ReturnType<typeof getSupplyView>;
type Market = SupplyView['markets'][number];

const PAGE_SIZE = 6;
const EVENT_LABELS = { purchase: 'Bought', consume: 'Used', ship: 'Shipped', deliver: 'Delivered' } as const;
const number = (value: number) => value.toLocaleString('en-US');
const week = (value: number | null | undefined) => value == null ? 'Not scheduled' : 'Week ' + value;
export const regionName = (id: WorldRegionId) => WORLD_REGIONS.find(region => region.id === id)?.name ?? 'Unknown region';
export const materialName = (id: CommodityId) => SUPPLY_TYPES.find(material => material.id === id)?.name ?? 'Material';

/** The plain statement at the top of Materials: optional, and what supplying them saves. */
export function materialsOptionalNote(): string {
  return 'Materials are optional. Every site, fab and batch order works without them at full price. '
    + 'When an order uses construction kits or fabrication substrate, each unit takes '
    + MATERIAL_DISCOUNTS.valueBps / 10_000 + '× its base value off the price, up to '
    + MATERIAL_DISCOUNTS.maxShareOfPriceBps / 100 + '% of the order. '
    + 'Tick "Include materials" on an order to use your stock in that region and buy the rest there; buy ahead here when a market is cheap.';
}

/** Region-by-region prices and your stock for both materials. Hook-free. */
export function MaterialsTable({ view, region, highlight, onSelect }: {
  view: SupplyView; region: WorldRegionId; highlight: CommodityId | null; onSelect: (region: WorldRegionId) => void;
}) {
  const cell = (row: Market | undefined) => row ? <>
    <td data-label={materialName(row.commodity) + ' price'} className={highlight === row.commodity && row.region === region ? 'silicon-cell-focus' : undefined}>{formatMoney(row.unitCents)}</td>
    <td data-label={materialName(row.commodity) + ' held'}>{number(row.ownedUnits)}{row.inboundUnits ? ' +' + number(row.inboundUnits) + ' arriving' : ''}</td>
  </> : <><td>—</td><td>—</td></>;
  return <div className="table-scroll silicon-table-wrap"><table className="compact-table silicon-materials-table">
    <caption>Price per unit and your stock in each region</caption>
    <thead><tr><th scope="col">Region</th><th scope="col">Kit price</th><th scope="col">Kits held</th><th scope="col">Substrate price</th><th scope="col">Substrate held</th></tr></thead>
    <tbody>{WORLD_REGIONS.map(row => {
      const kits = view.markets.find(market => market.region === row.id && market.commodity === 'kits');
      const substrate = view.markets.find(market => market.region === row.id && market.commodity === 'substrate');
      return <tr key={row.id} id={'silicon-materials-' + row.id} data-region={row.id} aria-selected={row.id === region} className={row.id === region ? 'is-selected' : undefined}>
        <th scope="row"><button type="button" className="silicon-row-button" aria-pressed={row.id === region} onClick={() => onSelect(row.id)}>{row.name}</button></th>
        {cell(kits)}{cell(substrate)}
      </tr>;
    })}</tbody>
  </table></div>;
}

export interface MaterialsBuyDraft { commodity: CommodityId; quantity: string }
export const DEFAULT_BUY_DRAFT: MaterialsBuyDraft = { commodity: 'kits', quantity: '1' };

/** Buy materials ahead in one region. Hook-free. */
export function MaterialsBuyForm({ game, canAct, onQueue, region, draft, onDraft }: ActionProps & {
  region: WorldRegionId; draft: MaterialsBuyDraft; onDraft: (draft: MaterialsBuyDraft) => void;
}) {
  const amount = parseWhole(draft.quantity);
  const payload = amount && amount <= SUPPLY_RULES.maxPurchaseUnits
    ? { kind: 'buy_materials' as const, region, commodity: draft.commodity, quantity: amount, useContract: false } : null;
  const quote = payload ? quoteMaterialPurchase(game, game.playerCompanyId, region, draft.commodity, payload.quantity, false) : null;
  return <div className="sites-order silicon-buy-form">
    <div className="sites-term-switch" role="group" aria-label="Material">{SUPPLY_TYPES.map(row =>
      <button type="button" key={row.id} aria-pressed={draft.commodity === row.id} onClick={() => onDraft({ ...draft, commodity: row.id })}>{row.name}</button>)}</div>
    <div className="industry-form-row"><label>Quantity<input type="number" min={1} max={SUPPLY_RULES.maxPurchaseUnits} step={1} value={draft.quantity}
      onChange={event => onDraft({ ...draft, quantity: event.target.value })} /></label></div>
    {quote && <p className="small-note">{number(quote.quantity)} units at {formatMoney(quote.unitCents)} each · {formatMoney(quote.feeCents)} total</p>}
    <ActionControl game={game} payload={payload} label={'Buy in ' + regionName(region)} taskAction="supply-chain" canAct={canAct} onQueue={onQueue}
      emptyReason={'Enter a whole quantity from 1 to ' + number(SUPPLY_RULES.maxPurchaseUnits) + '.'} />
  </div>;
}

interface FreightDraft { to: WorldRegionId; commodity: CommodityId; quantity: string }

function FreightPlanner({ game, canAct, onQueue, from, view }: ActionProps & { from: WorldRegionId; view: SupplyView }) {
  const [draft, setDraft] = useState<FreightDraft>({ to: WORLD_REGIONS.find(region => region.id !== from)!.id, commodity: 'kits', quantity: '1' });
  const to = draft.to === from ? WORLD_REGIONS.find(region => region.id !== from)!.id : draft.to;
  const units = parseWhole(draft.quantity);
  const route = quoteFreight(game, game.playerCompanyId, from, to, draft.commodity, units ?? 1);
  const origin = view.markets.find(row => row.region === from && row.commodity === draft.commodity);
  const destination = view.markets.find(row => row.region === to && row.commodity === draft.commodity);
  const payload = units ? { kind: 'dispatch_freight' as const, from, to, commodity: draft.commodity, quantity: units } : null;
  return <div className="sites-order silicon-freight-form">
    <div className="sites-term-switch" role="group" aria-label="Material to ship">{SUPPLY_TYPES.map(row =>
      <button type="button" key={row.id} aria-pressed={draft.commodity === row.id} onClick={() => setDraft(old => ({ ...old, commodity: row.id }))}>{row.name}</button>)}</div>
    <div className="industry-form-row">
      <label>To region<select value={to} onChange={event => setDraft(old => ({ ...old, to: event.target.value as WorldRegionId }))}>
        {WORLD_REGIONS.filter(region => region.id !== from).map(region => <option key={region.id} value={region.id}>{region.name}</option>)}</select></label>
      <label>Quantity<input type="number" min={1} step={1} value={draft.quantity} onChange={event => setDraft(old => ({ ...old, quantity: event.target.value }))} /></label>
    </div>
    <Metrics><Metric label={'Held in ' + regionName(from)}>{number(origin?.ownedUnits ?? 0)} units</Metric>
      <Metric label={'Space in ' + regionName(to)}>{number(destination?.storageSpace ?? 0)} units</Metric>
      {route && <><Metric label="Freight fee">{formatMoney(route.feeCents)}</Metric><Metric label="Estimated arrival">{week(route.estimatedArrivalWeek)}</Metric></>}</Metrics>
    {route && <p className="small-note">Departs {week(route.departureWeek)}; {number(Math.max(0, route.capacity - route.usedWeight))} of {number(route.capacity)} lane slots are free. Each {draft.commodity === 'kits' ? 'kit' : 'substrate unit'} uses {FREIGHT_RULES.weightPerUnit[draft.commodity]} {FREIGHT_RULES.weightPerUnit[draft.commodity] === 1 ? 'slot' : 'slots'}.</p>}
    <ActionControl game={game} payload={payload} label={'Ship to ' + regionName(to)} taskAction="supply-chain" canAct={canAct} onQueue={onQueue} emptyReason="Enter a positive whole number of units." />
  </div>;
}

function Shipments({ view, focusId }: { view: SupplyView; focusId: string | null }) {
  // On a desktop screen the page holds the rows that fit; the shipment a link opens starts on its page at the usual size.
  const [listRef, size] = useFitRows<HTMLDivElement>({ rowPx: 44, reservePx: 96, fallback: PAGE_SIZE, min: 3, max: 12 });
  const [page, setPage] = useState<number | null>(null);
  const focusAt = view.shipments.findIndex(row => row.id === focusId);
  const current = Math.min(page ?? Math.max(0, Math.floor(focusAt / size)), Math.max(0, Math.ceil(view.shipments.length / size) - 1));
  return <div className="silicon-shipments-list" ref={listRef}>{!view.shipments.length ? <p className="small-note">No shipments yet.</p> : <>
    <div className="table-scroll silicon-table-wrap"><table className="compact-table silicon-shipments-table"><caption>Shipments</caption>
      <thead><tr><th scope="col">Route</th><th scope="col">Material</th><th scope="col">Units</th><th scope="col">Fee</th><th scope="col">Arrival</th></tr></thead>
      <tbody>{view.shipments.slice(current * size, (current + 1) * size).map(row =>
        <tr key={row.id} id={'silicon-shipment-' + row.id} className={row.id === focusId ? 'is-selected' : undefined} aria-selected={row.id === focusId}>
          <th scope="row">{regionName(row.from)} → {regionName(row.to)}</th><td data-label="Material">{materialName(row.kind)}</td><td data-label="Units">{number(row.quantity)}</td>
          <td data-label="Fee">{formatMoney(row.feeCents)}</td>
          <td data-label="Arrival">{row.arrivedWeek === null ? 'In transit · ' + week(row.estimatedArrivalWeek) : 'Delivered ' + week(row.arrivedWeek)}</td>
        </tr>)}</tbody></table></div>
    <WorkspacePager label="Shipments" page={current} count={view.shipments.length} size={size} onChange={setPage} />
  </>}</div>;
}

function RegionActivity({ view, region }: { view: SupplyView; region: WorldRegionId }) {
  const [page, setPage] = useState(0);
  const [listRef, size] = useFitRows<HTMLDivElement>({ rowPx: 28, reservePx: 52, fallback: PAGE_SIZE, min: 3, max: 10 });
  const records = view.events.filter(event => event.region === region);
  const current = Math.min(page, Math.max(0, Math.ceil(records.length / size) - 1));
  return <div className="silicon-activity-list" ref={listRef}>{!records.length ? <p className="small-note">No material activity in {regionName(region)} yet.</p>
    : <><ul className="industry-history" aria-label={'Material activity in ' + regionName(region)}>{records.slice(current * size, (current + 1) * size).map((event, index) =>
    <li key={event.week + ':' + event.kind + ':' + (event.ref ?? index)}><strong>Week {event.week}</strong>
      <span>{EVENT_LABELS[event.kind]} {number(event.quantity)} {materialName(event.commodity).toLowerCase()}{event.unitCents > 0 ? ' · ' + formatMoney(event.unitCents) + ' each' : ''}</span>
    </li>)}</ul><WorkspacePager label="Material activity" page={current} count={records.length} size={size} onChange={setPage} /></>}</div>;
}

/** Silicon → Materials: prices and stock by region, buy ahead, and freight. */
export function MaterialsPart({ game, canAct, onQueue, focus, onFocus }: ActionProps & { focus: MaterialsFocus; onFocus: (focus: MaterialsFocus) => void }) {
  const owner = game.playerCompanyId, view = getSupplyView(game, owner), shortage = getWaitingFacilityMaterialClaim(game, owner);
  const [drafts, setDrafts] = useState<Partial<Record<WorldRegionId, MaterialsBuyDraft>>>({});
  const region = focus.region;
  const draft = drafts[region] ?? (focus.commodity ? { ...DEFAULT_BUY_DRAFT, commodity: focus.commodity } : DEFAULT_BUY_DRAFT);
  const live = view.shipments.filter(row => row.arrivedWeek === null).length;
  return <div className="silicon-materials">
    <div className="silicon-materials-market">
      <p className="silicon-optional-note" role="note">{materialsOptionalNote()}</p>
      {shortage && <p className="bottleneck">{shortage.siteName} will use {number(shortage.kits)} construction kits next week; {number(shortage.stock)} are held in {regionName(shortage.region)}.</p>}
      {!view.purchaseReady && <p className="small-note">Prices are shown for planning. Research <a href="#technology/SUP1">Regional supply markets</a> to buy materials ahead.</p>}
      <MaterialsTable view={view} region={region} highlight={focus.commodity} onSelect={next => onFocus({ ...focus, region: next, commodity: null })} />
    </div>
    <div className="silicon-materials-actions">
      <section className="sites-block" aria-labelledby="silicon-buy-heading"><h4 id="silicon-buy-heading">Buy ahead in {regionName(region)}</h4>
        {view.purchaseReady ? <MaterialsBuyForm game={game} canAct={canAct} onQueue={onQueue} region={region} draft={draft} onDraft={next => setDrafts(old => ({ ...old, [region]: next }))} />
          : <p className="small-note">Needs Regional supply markets research.</p>}
      </section>
      <section className="sites-block" id="silicon-freight" aria-labelledby="silicon-freight-heading"><h4 id="silicon-freight-heading">Ship from {regionName(region)}</h4>
        {view.freightReady ? <FreightPlanner key={region} game={game} canAct={canAct} onQueue={onQueue} from={region} view={view} />
          : <p className="small-note">Research <a href="#technology/FRT1">Interregional freight</a> to move stock between regions.</p>}
        <p className="small-note">{live} of {FREIGHT_RULES.maxActiveShipmentsPerCompany} shipments in transit.</p>
      </section>
    </div>
    <div className="silicon-materials-records">
      <section className="silicon-shipments" aria-labelledby="silicon-shipments-heading"><h4 id="silicon-shipments-heading">Shipments</h4>
        <Shipments key={focus.shipmentId ?? 'none'} view={view} focusId={focus.shipmentId} /></section>
      <section className="silicon-activity" aria-labelledby="silicon-activity-heading"><h4 id="silicon-activity-heading">Activity in {regionName(region)}</h4>
        <RegionActivity key={region} view={view} region={region} /></section>
    </div>
  </div>;
}

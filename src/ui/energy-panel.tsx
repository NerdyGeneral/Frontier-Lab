'use client';

import { useId, useState } from 'react';
import { ENERGY_RULES, ENERGY_TERMS, type EnergyTermWeeks } from '../content/industry/energy-market';
import { formatMoney } from '../core/math';
import { getIndustryEnergyView } from '../modules/industry-energy';
import { ActionControl, Section } from './components';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { SystemWorkspace } from './system-workspace';
import { WorkspacePager } from './workspace-views';

const BILLS_PER_PAGE = 6;
const modeName = { fixed: 'Fixed', spot: 'Spot', bundled: 'Bundled' } as const;

function regionBasis(region: { energyBasisBps: number; maximumEnergyBasisBps: number }) {
  return percent(region.energyBasisBps) + (region.maximumEnergyBasisBps === region.energyBasisBps ? '' : '–' + percent(region.maximumEnergyBasisBps));
}

export function EnergyPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId();
  const [term, setTerm] = useState<EnergyTermWeeks>(13), [tab, setTab] = useState('overview'), [regionId, setRegion] = useState('all'), [page, setPage] = useState(0);
  const energy = getIndustryEnergyView(game);
  const account = game.slices.industry.companies[game.playerCompanyId];
  const fixed = energy.contract && energy.contract.endWeek > game.week ? energy.contract : null;
  const region = energy.regions.find(item => item.id === regionId);
  const offer = energy.offers.find(item => item.termWeeks === term)!;
  const billPage = Math.min(page, Math.max(0, Math.ceil(energy.bills.length / BILLS_PER_PAGE) - 1));
  const shock = energy.nextSpotBps >= 13_000;
  return <Section id="energy" title="Energy" className="industry-workspace">
    <SystemWorkspace id={id} label="Energy market and bills" listLabel="Owned electricity by region"
      selectedId={region?.id ?? 'all'} onSelect={value => { setRegion(value); setTab('overview'); }}
      groups={[{ id: 'regions', items: [{ id: 'all', title: 'All owned electricity', meta: energy.active ? 'Spot and fixed rates' : 'Bundled tariff' },
        ...energy.regions.map(item => ({ id: item.id, title: item.name, meta: regionBasis(item) + ' regional basis', badge: { label: formatMoney(item.chargedCents) } }))] }]}
      status={{ label: 'Energy status', items: [
        { id: 'spot', label: 'Next spot index', value: percent(energy.nextSpotBps), tone: shock ? 'warning' : 'neutral', bottleneck: shock },
        { id: 'contract', label: 'Electricity contract', value: fixed ? percent(fixed.rateBps) + ' · ends W' + fixed.endWeek : energy.active ? 'Spot' : 'Bundled' },
        { id: 'bill', label: 'Last bill', value: energy.latestBill ? formatMoney(energy.latestBill.chargedCents) : 'No bill yet' },
        { id: 'mean', label: '13-week seasonal mean', value: percent(energy.forecastMeanBps) },
      ] }}
      detail={{ title: region?.name ?? 'Electricity rates', badge: shock ? { label: 'Spot shock', tone: 'warning' } : undefined,
        tabsLabel: 'Energy details', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'overview', label: 'Overview', content: <>
            {region && <p>{region.name} was charged {formatMoney(region.chargedCents)} last week. Regional basis {regionBasis(region)}.</p>}
            <figure className="industry-energy-forecast">
              <figcaption>Seasonal forecast · Weeks {energy.forecast[0]?.week}–{energy.forecast.at(-1)?.week}</figcaption>
              <ol>{energy.forecast.map(point => <li key={point.week} title={'Week ' + point.week + ' · ' + percent(point.indexBps)}>
                <span className="energy-forecast-bar" style={{ height: point.indexBps / ENERGY_RULES.ceilingBps * 100 + '%' }} aria-hidden="true" />
                <span className="energy-forecast-value">W{point.week}<small>{percent(point.indexBps)}</small></span>
              </li>)}</ol>
            </figure>
            <p className="small-note">The forecast shows the seasonal tariff. Weekly shocks and noise can move the actual spot rate.</p>
          </> },
          { id: 'slot', label: 'Model slot', content: <ModelSlotCard {...{ game, canAct, onQueue }} slotId="energy.grid-dispatcher" /> },
          { id: 'economics', label: 'Economics', content: energy.bills.length ? <>
            <div className="table-scroll"><table className="compact-table"><caption>Electricity bills</caption><thead><tr><th scope="col">Week</th><th scope="col">Tariff</th><th scope="col">Charged</th><th scope="col">Spot equivalent</th><th scope="col">Dispatcher savings</th></tr></thead>
              <tbody>{energy.bills.slice(billPage * BILLS_PER_PAGE, (billPage + 1) * BILLS_PER_PAGE).map(bill => <tr key={bill.week}>
                <th scope="row">{bill.week}</th><td>{modeName[bill.mode]} · {percent(bill.indexBps)}</td><td>{formatMoney(bill.chargedCents)}</td><td>{formatMoney(bill.spotEquivalentCents)}</td><td>{formatMoney(bill.dispatcherSavingCents)}</td>
              </tr>)}</tbody></table></div>
            <WorkspacePager label="Energy bills" page={billPage} count={energy.bills.length} size={BILLS_PER_PAGE} onChange={setPage} />
          </> : <p>Owned GPU work and fab upkeep will appear in this ledger when they incur an energy charge.</p> },
          { id: 'history', label: 'History', content: account?.history.length ? <ul className="industry-history">{account.history.slice().reverse().map(row => <li key={row.week}><strong>Week {row.week}</strong><span>{formatMoney(row.energyCents)} electricity</span></li>)}</ul> : <p>No industrial operating weeks yet.</p> },
        ],
        action: tab === 'overview' ? <>
          <label className="line-control">Fixed term<select value={term} onChange={event => setTerm(Number(event.target.value) as EnergyTermWeeks)}>{ENERGY_TERMS.map(value => <option key={value} value={value}>{value} weeks</option>)}</select></label>
          <p className="small-note">Fixed rate {percent(offer.rateBps)} · Weeks {offer.startWeek}–{offer.endWeek - 1} · Seasonal mean {percent(offer.seasonalMeanBps)}</p>
          <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'sign_energy_contract', termWeeks: term }} label="Sign energy contract" taskAction="energy-decision" />
        </> : null,
      }} />
  </Section>;
}

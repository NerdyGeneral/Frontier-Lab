'use client';

import { useId, useState } from 'react';
import { formatMoney, formatUnits, mulDiv } from '../core/math';
import { CONTENT } from '../content/catalog';
import { getRackCapacity } from '../modules/compute-pools';
import { LICENSE_WEEKS } from '../modules/rival-deals';
import { ActionControl } from './components';
import type { PanelProps } from './panels';

type DealProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;

export function RivalRackSaleControl({ game, canAct, onQueue, rackId }: DealProps & { rackId: string }) {
  const id = useId();
  const [buyerId, setBuyerId] = useState('');
  const rivals = Object.values(game.slices.markets.rivals).filter(rival => !rival.withdrawn);
  const selected = rivals.find(rival => rival.companyId === buyerId) ?? rivals[0];
  if (!selected) return null;
  return <details className="inline-details">
    <summary>Sell surplus rack to a rival</summary>
    <label className="line-control wide-select" htmlFor={id}>Buyer
      <select id={id} value={selected.companyId} onChange={event => setBuyerId(event.target.value)}>
        {rivals.map(rival => <option key={rival.companyId} value={rival.companyId}>{game.slices.company.companies[rival.companyId].name}</option>)}
      </select>
    </label>
    <ActionControl game={game} payload={{ kind: 'sell_rack_to_rival', rackId, rivalId: selected.companyId }}
      label="Offer rack" canAct={canAct} onQueue={onQueue} />
  </details>;
}

export function RivalRackSaleHistory({ game }: Pick<DealProps, 'game'>) {
  const sales = Object.values(game.slices.compute.rivalRackSales ?? {}).filter(sale => sale.settled)
    .sort((a, b) => b.shippedWeek - a.shippedWeek || a.rackId.localeCompare(b.rackId));
  if (!sales.length) return null;
  return <details className="inline-details">
    <summary>Rival rack sales · {sales.length}</summary>
    <ul>{sales.map(sale => {
      const rack = game.slices.compute.racks[sale.rackId];
      const buyer = game.slices.company.companies[sale.buyerId];
      return <li key={sale.rackId}>{buyer.name} paid {formatMoney(sale.priceCents)} in Week {sale.shippedWeek}.
        {' '}{rack.status === 'installed' ? formatUnits(getRackCapacity(rack, CONTENT)) + ' CU installed'
          : rack.status === 'installing' ? 'Installation in progress' : 'In buyer inventory'}.</li>;
    })}</ul>
  </details>;
}

export function RivalResearchLicenseControl({ game, canAct, onQueue, researchId }: DealProps & { researchId: string }) {
  const id = useId();
  const [projectId, setProjectId] = useState('');
  const licenses = game.slices.research.rivalLicenses ?? {};
  const projects = Object.values(game.slices.research.projects).filter(project => project.researchId === researchId
    && project.status === 'running' && game.slices.markets.rivals[project.companyId] && !game.slices.markets.rivals[project.companyId].withdrawn
    && !licenses[project.id]);
  const receipts = Object.values(licenses).filter(license => license.researchId === researchId);
  const selected = projects.find(project => project.id === projectId) ?? projects[0];
  return <details className="inline-details">
    <summary>License discovery to a rival</summary>
    {receipts.length > 0 && <ul>{receipts.map(license => {
      const project = game.slices.research.projects[license.projectId];
      const paid = license.payments.length * license.royaltyCents;
      const lastWeek = license.startedWeek + LICENSE_WEEKS - 1;
      const gain = license.payments.reduce((sum, payment) => sum + payment.computeBonus, 0);
      return <li key={license.projectId}>{game.slices.company.companies[license.buyerId].name} · {formatMoney(paid)} earned
        {' · '}{formatUnits(gain)} bonus CUw{' · '}{project.status === 'complete' ? 'Research completed' : game.week >= lastWeek ? 'Term ended' : 'Through Week ' + lastWeek}.</li>;
    })}</ul>}
    {selected ? <>
      <label className="line-control wide-select" htmlFor={id}>Licensee
        <select id={id} value={selected.id} onChange={event => setProjectId(event.target.value)}>
          {projects.map(project => <option key={project.id} value={project.id}>
            {game.slices.company.companies[project.companyId].name} · {mulDiv(project.completedWork, 100, project.requiredWork)}% compute complete
          </option>)}
        </select>
      </label>
      <ActionControl game={game} payload={{ kind: 'license_research_to_rival', projectId: selected.id }}
        label="License discovery" canAct={canAct} onQueue={onQueue} />
    </> : <p className="small-note">A rival needs to fund this discovery before they can buy a license.</p>}
  </details>;
}

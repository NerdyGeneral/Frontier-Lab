'use client';

import { useId, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { CLOUD_RULES } from '../content/industry/cloud-market';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { formatMoney, formatUnits, mulDiv } from '../core/math';
import { cloudSpotPotential, cloudTemplate, cloudTenderProblem } from '../modules/industry-cloud';
import { getComputePools } from '../modules/compute-pools';
import { ActionControl, Metric, Metrics, parseFixed } from './components';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { useStudioIndustrySelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { WorkspacePager } from './workspace-views';

const PAGE_SIZE = 6;

/** Selling spare owned compute as one part of the Capacity screen. */
export function CloudSalesSection({ game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>) {
  const id = useId(), selection = useStudioIndustrySelection(), owner = game.playerCompanyId, industry = game.slices.industry;
  const company = industry.companies[owner], spot = company?.spotOffer;
  const [recordId, setRecord] = useState<string>(), [tab, setTab] = useState('overview'), [page, setPage] = useState(0);
  const [seen, setSeen] = useState<number | null>(null), [problem, setProblem] = useState<string>();
  const [poolDraft, setPoolDraft] = useState<Record<string, string>>({});
  const [price, setPrice] = useState<string>(), [capacity, setCapacity] = useState<string>();
  const pools = getComputePools(game, owner, CONTENT).filter(pool => pool.ownership === 'owned');
  const contracts = Object.values(industry.cloudContracts).filter(contract => contract.companyId === owner)
    .sort((a, b) => b.startWeek - a.startWeek || a.id.localeCompare(b.id));
  const tenders = Object.values(industry.cloud.tenders).filter(tender => tender.id === recordId || (selection?.kind === 'industry-cloud' && tender.id === selection.recordId) || !tender.claimedBy && tender.expiresWeek >= game.week + 1)
    .sort((a, b) => a.expiresWeek - b.expiresWeek || a.id.localeCompare(b.id));
  const rows = [...tenders.map(tender => tender.id), ...contracts.map(contract => contract.id), 'spot'];
  if (selection?.kind === 'industry-cloud' && selection.intentId !== seen) {
    setSeen(selection.intentId); setRecord(selection.recordId); setTab('overview'); setProblem(selection.unavailableReason);
    setPage(Math.max(0, Math.floor(rows.indexOf(selection.recordId) / PAGE_SIZE)));
  }
  const selectedId = recordId ?? rows[0];
  const tender = tenders.find(row => row.id === selectedId), contract = contracts.find(row => row.id === selectedId);
  const template = tender ? cloudTemplate(tender.templateId) : contract ? cloudTemplate(contract.templateId) : undefined;
  const spotSelected = selectedId === 'spot';
  const ownedCommitted = contracts.filter(item => item.status === 'active').reduce((sum, item) => sum + item.cu, 0);
  const missed = contracts.filter(item => item.last?.week === game.week && item.last.deliveredCU < item.cu).length;
  const lastSpot = industry.cloud.lastSpot?.sold[owner], lastRevenue = company?.history.at(-1)?.cloudRevenueCents ?? 0;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
  const visible = new Set(rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE));
  const options = tender ? pools.map(pool => ({ pool, reason: cloudTenderProblem(game, owner, tender.id, pool.id, CONTENT)?.message })) : [];
  const initialPool = tender ? options.find(option => !option.reason)?.pool.id ?? pools[0]?.id : spot?.poolId ?? pools[0]?.id;
  const poolId = poolDraft[selectedId] ?? initialPool ?? '';
  const selectedPool = pools.find(pool => pool.id === poolId);
  const priceInput = price ?? String((spot?.priceCents ?? CLOUD_RULES.spotBenchmarkCentsPerCUWeek) / 100);
  const capacityInput = capacity ?? formatUnits(spot?.maxCU ?? 0);
  const spotPrice = parseFixed(priceInput, 2), spotCU = parseFixed(capacityInput, 9);
  const spotValid = spotPrice !== null && spotCU !== null && spotCU % (U / 4) === 0 && (spotCU === 0 || selectedPool);
  const poolLabel = (id: string) => pools.find(pool => pool.id === id)?.name ?? id;
  const selectedName = template?.name ?? (spotSelected ? 'Spot compute offer' : 'Cloud contract');
  return <div className="industry-workspace capacity-cloud-sales">
    <SystemWorkspace id={id} label="Owned cloud capacity market" listLabel="Cloud tenders and agreements" selectedId={problem ? null : selectedId}
      onSelect={value => { setRecord(value); setTab('overview'); setProblem(undefined); }}
      groups={[
        { id: 'tenders', label: 'Tenders', items: tenders.filter(row => visible.has(row.id)).map(row => ({ id: row.id, title: cloudTemplate(row.templateId)?.name ?? row.templateId, meta: 'Closes Week ' + row.expiresWeek, badge: { label: row.claimedBy ? 'Claimed' : 'Open' } })) },
        { id: 'contracts', label: 'Contracts', items: contracts.filter(row => visible.has(row.id)).map(row => ({ id: row.id, title: cloudTemplate(row.templateId)?.name ?? row.templateId, meta: formatUnits(row.cu) + ' CU · ' + poolLabel(row.poolId), badge: { label: row.status } })) },
        { id: 'spot', label: 'Spot market', items: visible.has('spot') ? [{ id: 'spot', title: 'Spot compute offer', meta: spot ? formatUnits(spot.maxCU) + ' CU offered' : 'No standing offer' }] : [] },
      ]}
      listFooter={<WorkspacePager label="Cloud records" page={currentPage} count={rows.length} size={PAGE_SIZE} onChange={setPage} />}
      status={{ label: 'Cloud market status', items: [
        { id: 'committed', label: 'Committed capacity', value: formatUnits(ownedCommitted) + ' CU' },
        { id: 'income', label: 'Cloud income · last week', value: formatMoney(lastRevenue) },
        { id: 'missed', label: 'SLA misses · last week', value: missed, bottleneck: missed > 0, tone: missed > 0 ? 'warning' : 'neutral' },
        { id: 'spot', label: 'Spot sold · last week', value: formatUnits(lastSpot?.cu ?? 0) + ' CU' },
      ] }}
      placeholder={<p role="status">{problem ?? 'This tender or contract is unavailable. Choose another record.'}</p>}
      detail={!problem && (tender || contract || spotSelected) ? {
        title: selectedName, eyebrow: tender ? 'Cloud tender' : contract ? 'Cloud contract' : 'Owned spot capacity',
        tabsLabel: 'Cloud sale details', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'overview', label: 'Overview', content: <>
            {template && <Metrics><Metric label="Capacity">{formatUnits(template.cu)} CU</Metric><Metric label="Term">{template.termWeeks} weeks</Metric>
              <Metric label="Income if fully served">{formatMoney(mulDiv(template.cu, template.rateCentsPerCUWeek, U))} / week</Metric>
              <Metric label="Native precision">{template.precision?.toUpperCase() ?? 'Any'}</Metric><Metric label="Minimum memory per CU">{formatUnits(template.minMemoryMUPerCU)} MU</Metric>
              {contract && <><Metric label="Contract pool">{poolLabel(contract.poolId)}</Metric><Metric label="Weeks elapsed">{contract.weeksServed} / {contract.termWeeks}</Metric><Metric label="SLA misses">{contract.misses}</Metric></>}</Metrics>}
            {options.length > 0 && <ul className="industry-history">{options.map(({ pool, reason }) => <li key={pool.id}><strong>{pool.name}</strong><span>{formatUnits(pool.nominalCU)} CU · {reason ?? 'Eligible for this tender'}</span></li>)}</ul>}
            {spotSelected && <><Metrics><Metric label="Next spot potential">{formatUnits(cloudSpotPotential(industry, game.week + 1))} CU across all sellers</Metric>
              <Metric label="Last completed spot sale">{lastSpot ? formatUnits(lastSpot.cu) + ' CU at ' + formatMoney(lastSpot.priceCents) : 'No sold capacity'}</Metric>
              <Metric label="Standing offer">{spot ? formatUnits(spot.maxCU) + ' CU at ' + formatMoney(spot.priceCents) : 'Off'}</Metric></Metrics>
              <p className="small-note">Lower-priced offers clear first. An owned pool can incur operating costs even when some offered capacity goes unsold.</p></>}
            {!pools.length && (tender || spotSelected) && <p>No owned pools available. <a href="#infrastructure">Install owned racks</a>.</p>}
          </> },
          { id: 'slot', label: 'Model slot', content: <ModelSlotCard {...{ game, canAct, onQueue }} slotId="sites.capacity-planner" /> },
          { id: 'economics', label: 'Economics', content: contract ? <Metrics><Metric label="Income earned">{formatMoney(contract.earnedCents)}</Metric><Metric label="Penalties paid">{formatMoney(contract.penaltyCents)}</Metric>
            <Metric label="Latest delivery">{contract.last ? formatUnits(contract.last.deliveredCU) + ' CU' : 'No delivery yet'}</Metric></Metrics> : <p>Eligible tenders pay per delivered CU. Repeated SLA misses incur penalties and may end a term.</p> },
          { id: 'history', label: 'History', content: company?.history.length ? <ul className="industry-history">{company.history.slice().reverse().map(row => <li key={row.week}>
            <strong>Week {row.week}</strong><span>{formatMoney(row.cloudRevenueCents)} income · {formatMoney(row.cloudPenaltyCents)} penalties</span></li>)}</ul> : <p>No cloud sales recorded yet.</p> },
        ],
        action: tab === 'overview' && (tender || spotSelected) ? <>
          <div className="industry-form-row">
            <label>Owned compute pool<select value={poolId} onChange={event => setPoolDraft(previous => ({ ...previous, [selectedId]: event.target.value }))}>
              <option value="" disabled>Choose an owned pool</option>{poolId && !selectedPool && <option value={poolId}>Saved pool unavailable</option>}
              {pools.map(pool => <option value={pool.id} key={pool.id}>{pool.name}</option>)}</select></label>
            {spotSelected && <><label>Price per CU-week ($)<input type="number" value={priceInput} onChange={event => setPrice(event.target.value)} min={CLOUD_RULES.spotMinPriceCents / 100} max={CLOUD_RULES.spotMaxPriceCents / 100} step="0.01" /></label>
              <label>Capacity to offer (CU)<input type="number" value={capacityInput} onChange={event => setCapacity(event.target.value)} min="0" max={formatUnits(CLOUD_RULES.maxSpotOfferCU)} step="0.25" /></label></>}
          </div>
          {tender && <ActionControl game={game} payload={poolId ? { kind: 'accept_cloud_tender', tenderId: tender.id, poolId } : null} label="Accept cloud tender" taskAction="cloud-sale" canAct={canAct} onQueue={onQueue} emptyReason="Choose an owned compute pool." />}
          {spotSelected && <ActionControl game={game} payload={spotValid ? { kind: 'set_cloud_spot_offer', poolId, priceCents: spotPrice!, maxCU: spotCU! } : null} label={spotCU === 0 ? 'Withdraw spot offer' : 'Set spot offer'} taskAction="cloud-sale" canAct={canAct} onQueue={onQueue} emptyReason="Choose an owned pool and enter capacity in 0.25 CU steps." />}
          {spotSelected && spot?.setBy === 'player' && <ActionControl game={game} payload={{ kind: 'set_cloud_spot_offer', poolId: spot.poolId, priceCents: spot.priceCents, maxCU: spot.maxCU, usePlanner: true }} label="Let the planner price" canAct={canAct} onQueue={onQueue} compact />}
        </> : null,
      } : null} />
  </div>;
}

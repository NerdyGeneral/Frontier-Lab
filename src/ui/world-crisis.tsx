'use client';

import { useMemo, useState } from 'react';
import { AI_FACTIONS } from '../content/governance/factions-defense';
import { JURISDICTIONS } from '../content/governance/jurisdictions';
import { inCashCrisis } from '../core/cash-crisis';
import { formatMoney } from '../core/math';
import { getModelCompromiseSalesAlerts } from '../modules/model-compromise-sales';
import { Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { WorldLockedNote } from './world-unlock';
import { WorkspacePager } from './workspace-views';
import type { GameState } from '../contracts/types';

const PAGE_SIZE = 4;

/** Whether the crisis part leads the Safety page: a live threat, a compromised or repairing model, or unpaid bills. */
export function crisisActive(game: GameState) {
  return game.slices.world.unlockedWeek !== null && (game.slices.world.containment.threat !== null
    || getModelCompromiseSalesAlerts(game).length > 0 || inCashCrisis(game, game.playerCompanyId));
}

/** Classic layout's Crisis response panel (Studio shows the same part on the Safety screen). */
export function WorldCrisisPanel({ game }: PanelProps) {
  return <Section id="world-crisis" title="Crisis response" className="world-workspace world-crisis">
    {game.slices.world.unlockedWeek === null ? <WorldLockedNote game={game} /> : <CrisisResponse game={game} />}
  </Section>;
}

/** Compromised models with the products and certificates they affect, the threat, cash and coming law changes. */
export function CrisisResponse({ game }: { game: GameState }) {
  const [page, setPage] = useState(0);
  const alerts = useMemo(() => getModelCompromiseSalesAlerts(game), [game]);
  const { containment, governance } = game.slices.world;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(alerts.length / PAGE_SIZE) - 1));
  const threat = containment.threat;
  const lawChanges = Object.values(governance.jurisdictions).filter(row => row.proposal)
    .sort((first, second) => first.proposal!.effectiveWeek - second.proposal!.effectiveWeek);
  return <div className="world-crisis-layout">
      <section aria-labelledby="crisis-models">
        <div className="world-crisis-heading"><h3 id="crisis-models">Compromised models and repairs</h3><a href="#world-containment/exposed-models">All exposed models</a></div>
        {alerts.length ? <>
          <ul className="world-crisis-cases">{alerts.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(alert => {
            const modelRoute = '#world-containment/model/' + encodeURIComponent(alert.modelId);
            const repairedWeek = alert.restoringUntilWeek;
            return <li key={alert.modelId}>
              <div className="world-crisis-heading">
                <h4>{alert.modelName}</h4><span className="world-crisis-corruption">{repairedWeek === null ? percent(alert.corruptionBps) + ' corruption' : 'Repair completes Week ' + repairedWeek}</span>
              </div>
              {alert.products.length ? <>
                <ul className="world-crisis-products" aria-label={'Affected products for ' + alert.modelName}>{alert.products.map(product => {
                  const latest = product.latestBill;
                  const previous = product.previousBill;
                  const billedLess = latest && previous && latest.amountCents < previous.amountCents;
                  const related = product.bindings.filter(binding => binding.affected && binding.modelId !== alert.modelId);
                  return <li key={product.productId}>
                    <div><strong>{product.productName}</strong><small>{percent(product.marketAccessBps)} market access{product.servicePaused ? ' · Serving suspended' : ''}</small>
                      {related.map(binding => <small key={binding.role}>Through <a href={'#world-containment/model/' + encodeURIComponent(binding.modelId)}>{game.slices.models.versions[binding.modelId]?.name ?? binding.modelId}</a></small>)}</div>
                    <div>{latest ? <span>{formatMoney(latest.amountCents)} billed · Week {latest.week}</span> : <span>No recent billing</span>}
                      {billedLess && <small className="world-crisis-corruption">{latest.week === game.week ? 'Down' : 'Recorded decline of'} {formatMoney(previous.amountCents - latest.amountCents)} from Week {previous.week}</small>}</div>
                  </li>;
                })}</ul>
                <p className="small-note">Bills reflect all traffic for each product. Changes in demand, capacity, and access can affect the total.</p>
              </> : <p className="small-note">No public product is currently assigned to this snapshot.</p>}
              {alert.suspendedCertificates.length > 0 && <ul className="world-crisis-certificates" aria-label={'Suspended certificates for ' + alert.modelName}>
                {alert.suspendedCertificates.map(row => <li key={row.certificateId}><a href={'#world-governments/' + row.jurisdictionId}>{JURISDICTIONS[row.jurisdictionId].name}</a>
                  <span>{row.reason ?? 'Certificate suspended'}</span></li>)}
              </ul>}
              <div className="world-record-links"><a href={modelRoute}>Review model and repair</a><a href={modelRoute + '/assignments'}>Review assignments</a></div>
            </li>;
          })}</ul>
          <WorkspacePager label="Compromised models" page={currentPage} count={alerts.length} size={PAGE_SIZE} onChange={setPage} />
        </> : <p>No compromised models in your lab.</p>}
      </section>
      <div className="world-crisis-sidebar">
        {inCashCrisis(game, game.playerCompanyId) && <section aria-labelledby="crisis-cash">
          <h3 id="crisis-cash">Cash crisis</h3>
          <p>{formatMoney(game.slices.company.companies[game.playerCompanyId].arrearsCents)} in unpaid bills.</p>
          <a href="#business/loans">Open recovery financing</a>
        </section>}
        <section aria-labelledby="crisis-threat">
          <h3 id="crisis-threat">Containment threat</h3>
          {threat ? <Metrics>
            <Metric label="Strength">{threat.strength}</Metric>
            <Metric label="Started">Week {threat.startWeek}</Metric>
          </Metrics> : <p>No active threat.</p>}
          <div className="world-record-links">
            <a href="#world-containment/threat">Review threat and mitigation</a>
            <a href="#world-containment/defender">Manage Defender</a>
            {threat?.factionId && <a href={'#world-containment/faction/' + threat.factionId}>{AI_FACTIONS[threat.factionId].name}</a>}
          </div>
        </section>
        <section aria-labelledby="crisis-law">
          <h3 id="crisis-law">Upcoming law changes</h3>
          {lawChanges.length ? <ul className="world-record-list">{lawChanges.map(row => <li key={row.id}>
            <a href={'#world-governments/' + row.id}>{JURISDICTIONS[row.id].name}</a><span>Tier {row.proposal!.level} · Week {row.proposal!.effectiveWeek}</span>
          </li>)}</ul> : <p>No announced law changes.</p>}
          <a href="#world-governments">Review market access and certificates</a>
        </section>
      </div>
    </div>;
}

'use client';

import { useId, useState } from 'react';
import { Factory, MapPin } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import { WORLD_REGIONS, type WorldRegionId } from '../content/industry/world-regions';
import { researchPercent } from './research-era-view';
import { FACILITY_REGIONS, getRegionalSiteTerms, regionalEnergyTerms } from '../content/facility-regions';
import type { CommandPayload, GameState } from '../contracts/types';
import type { FacilityRegionId } from '../contracts/wave2-infrastructure';
import { formatMoney, formatUnits } from '../core/math';
import { canBuildRegionalFacility, getRegionalFacilityForecast } from '../modules/infrastructure';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl } from './components';

const CANDIDATES = ['solar-basin', 'coastal-exchange'] as const;
const GEOGRAPHIC_ORDER = ['coastal-exchange', 'solar-basin'] as const;

export function RegionalExpansionMap({ game, canAct, onQueue }: {
  game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void;
}) {
  const id = useId();
  const { allocation } = game.slices.compute.fleets[game.playerCompanyId];
  const allocatedCU = allocation.serving + allocation.development + allocation.research;
  const { rackCU, siteSlotsCU } = CONTENT.infrastructure;
  const maxRacks = siteSlotsCU / rackCU;
  const [region, setRegion] = useState<FacilityRegionId>('solar-basin');
  const [hardwareId, setHardwareId] = useState('general');
  const [rackCount, setRackCount] = useState(() => Math.max(1, Math.min(maxRacks, Math.ceil(allocatedCU / rackCU))));
  const forecasts = CANDIDATES.map(candidate => getRegionalFacilityForecast(game, candidate, hardwareId, rackCount));
  const selected = FACILITY_REGIONS[region];
  const fmtUnits = (value: number) => formatUnits(value) + ' CU';
  const eligible = canBuildRegionalFacility(game);

  return <section className="regional-expansion" aria-labelledby={id + '-title'}>
    <h3 id={id + '-title'}>Regional expansion</h3>
    <div className="regional-map" aria-label="Candidate data-center sites" role="group">
      <span className="regional-map-water" aria-hidden="true">Pacific coast</span>
      {GEOGRAPHIC_ORDER.map(candidate => <button type="button" className="regional-site" key={candidate}
        aria-pressed={region === candidate} onClick={() => setRegion(candidate)}>
        <MapPin size={19} aria-hidden="true" /><span><strong>{FACILITY_REGIONS[candidate].name}</strong>
          <small>{candidate === 'solar-basin' ? 'Inland solar corridor' : 'Coastal fiber hub'}</small></span>
      </button>)}
    </div>
    <div className="regional-expansion-controls">
      <label htmlFor={id + '-hardware'}>Planned hardware
        <select id={id + '-hardware'} value={hardwareId} onChange={event => setHardwareId(event.target.value)}>
          {CONTENT.hardware.map(hardware => <option key={hardware.id} value={hardware.id}>{hardware.name}</option>)}
        </select>
      </label>
      <label htmlFor={id + '-racks'}>Racks at the new site
        <select id={id + '-racks'} value={rackCount} onChange={event => setRackCount(Number(event.target.value))}>
          {Array.from({ length: maxRacks }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
        </select>
      </label>
    </div>
    <p className="small-note">Current allocation is <strong>{fmtUnits(allocatedCU)}</strong>. Serving {fmtUnits(allocation.serving)} · training and evaluation {fmtUnits(allocation.development)} · research {fmtUnits(allocation.research)}.</p>
    <div className="table-scroll">
      <table className="compact-table regional-comparison">
        <caption>Compare both sites with the same rack plan</caption>
        <thead><tr><th scope="col">Site estimate</th>{CANDIDATES.map(candidate => <th scope="col" key={candidate}>{FACILITY_REGIONS[candidate].name}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">Usable compute</th>{forecasts.map((forecast, index) => <td key={CANDIDATES[index]}>{fmtUnits(forecast.usableCU)}</td>)}</tr>
          <tr><th scope="row">Current allocation covered</th>{forecasts.map((forecast, index) => <td key={CANDIDATES[index]}>{fmtUnits(Math.min(forecast.usableCU, allocatedCU))} of {fmtUnits(allocatedCU)}</td>)}</tr>
          <tr><th scope="row">Connected memory</th>{forecasts.map((forecast, index) => <td key={CANDIDATES[index]}>{formatUnits(forecast.memoryMU)} MU</td>)}</tr>
          <tr><th scope="row">Power demand / limit</th>{forecasts.map((forecast, index) => <td key={CANDIDATES[index]}>{formatUnits(forecast.utilityDemand)} / {formatUnits(forecast.powerUnits)}</td>)}</tr>
          <tr><th scope="row">Cooling demand / limit</th>{forecasts.map((forecast, index) => <td key={CANDIDATES[index]}>{formatUnits(forecast.utilityDemand)} / {formatUnits(forecast.coolingUnits)}</td>)}</tr>
          <tr><th scope="row">Site overhead</th>{forecasts.map((forecast, index) => <td key={CANDIDATES[index]}>{formatMoney(forecast.fixedCentsPerWeek)} / week</td>)}</tr>
          <tr><th scope="row">Construction</th>{forecasts.map((forecast, index) => <td key={CANDIDATES[index]}>{formatMoney(forecast.constructionCents)} · {forecast.constructionWeeks} weeks minimum</td>)}</tr>
        </tbody>
      </table>
    </div>
    <p className="small-note">The estimate keeps existing hardware and staff in place and adds {formatWorkPoints(forecasts[0].requiredStaff)} Operations points per week in staffing demand. It compares physical compute only. Jobs still need compatible hardware, networking, and memory.</p>
    <div className="regional-expansion-decision operations-card">
      <div><h4>{selected.name}</h4><p className="small-note">{selected.description}</p><p className="small-note">Reserve land first, then fund construction in stages. Purchase and install GPUs separately.</p></div>
      <ActionControl game={game} payload={{ kind: 'start_facility', region, includeMaterials: true }} label={'Reserve ' + selected.name} canAct={canAct} onQueue={onQueue} />
      {!eligible && <p className="small-note">Commission your first owned data center to reserve a regional site.</p>}
    </div>
  </section>;
}

/** Schematic positions are authored with the regions and shared across industry. */
export function WorldRegionsMap({ game, region, onSelect }: { game: GameState; region: FacilityRegionId; onSelect: (region: FacilityRegionId) => void }) {
  const owner = game.playerCompanyId;
  const sites = Object.values(game.slices.compute.facilities).filter(site => site.companyId === owner);
  const fabs = Object.values(game.slices.industry.fabs).filter(fab => fab.companyId === owner);
  const ownedCounts = (candidate: FacilityRegionId, world?: WorldRegionId) => {
    const regionSites = sites.filter(site => world ? regionalEnergyTerms(site.region).worldRegion === world : site.region === candidate);
    return { sites: regionSites.length, fabs: fabs.filter(fab => regionSites.some(site => site.id === fab.siteId)).length };
  };
  return <div className="world-regions-workspace">
    <div className="world-regions-map" role="group" aria-label="World regions">
      {WORLD_REGIONS.map(candidate => {
        const counts = ownedCounts(candidate.id, candidate.id);
        const details = 'Energy ' + researchPercent(candidate.energyBasisBps) + ' · ' + counts.sites + ' sites · ' + counts.fabs + ' fabs';
        const terms = getRegionalSiteTerms(CONTENT.infrastructure, candidate.id);
        const utilities = formatUnits(terms.powerUnits) + ' power · ' + formatUnits(terms.coolingUnits) + ' cooling';
        return <button type="button" key={candidate.id} className="world-region-marker" style={{ left: candidate.x / 10 + '%', top: candidate.y / 5 + '%' }}
          aria-pressed={region === candidate.id} aria-label={candidate.name + ' · ' + details + ' · ' + utilities} onClick={() => onSelect(candidate.id)}>
          {counts.fabs ? <Factory size={16} aria-hidden="true" /> : <MapPin size={16} aria-hidden="true" />}<span><strong>{candidate.name}</strong><small>{details}</small><small>{utilities}</small></span>
        </button>;
      })}
    </div>
    <div className="world-region-legacy" role="group" aria-label="North America legacy locations">
      {GEOGRAPHIC_ORDER.map(candidate => {
        const counts = ownedCounts(candidate);
        return <button type="button" key={candidate} aria-pressed={region === candidate} onClick={() => onSelect(candidate)}>{FACILITY_REGIONS[candidate].name} · Energy {researchPercent(regionalEnergyTerms(candidate).energyBasisBps)} · {counts.sites} sites · {counts.fabs} fabs</button>;
      })}
    </div>
  </div>;
}

'use client';

import { useId, useState } from 'react';
import { MapPin } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import { FACILITY_REGIONS } from '../content/facility-regions';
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
      <ActionControl game={game} payload={{ kind: 'start_facility', region }} label={'Reserve ' + selected.name} canAct={canAct} onQueue={onQueue} />
      {!eligible && <p className="small-note">Commission your first owned data center to reserve a regional site.</p>}
    </div>
  </section>;
}

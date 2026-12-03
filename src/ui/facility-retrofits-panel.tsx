'use client';

import { useId, useState } from 'react';
import type { FacilityRetrofitKind } from '../contracts/wave8-retrofits';
import { formatWorkPoints } from '../modules/workforce-points';
import { CONTENT } from '../content/catalog';
import { formatMoney, formatUnits } from '../core/math';
import { getFacilityRetrofitsView } from '../modules/facility-retrofits';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';

/** Both unfinished upgrades remain visible even while inspecting the other one. */
export function FacilityRetrofitsStatus({ game, facilityId }: Pick<PanelProps, 'game'> & { facilityId: string }) {
  const view = getFacilityRetrofitsView(game, facilityId);
  const pending = view.choices.filter(choice => choice.project && choice.project.status !== 'active');
  return pending.length ? <div className="facility-retrofit-status" role="status">{pending.map(choice => <p key={choice.kind}><strong>{choice.name} · {choice.project!.paused ? 'Paused' : choice.project!.status === 'ready' ? 'Operational Week ' + choice.project!.readyWeek : 'Building'}</strong>{choice.project!.lastBottleneck && <span>{choice.project!.lastBottleneck}</span>}</p>)}</div> : null;
}

export function FacilityRetrofitsPanel({ game, canAct, onQueue, facilityId, retrofitKind, showStatus = true, idSuffix = '' }: PanelProps & { facilityId: string; retrofitKind?: FacilityRetrofitKind; showStatus?: boolean; idSuffix?: string }) {
  const id = useId().replaceAll(':', '');
  const [localKind, setLocalKind] = useState<FacilityRetrofitKind>('power-feed');
  const view = getFacilityRetrofitsView(game, facilityId);
  const selectedKind = retrofitKind ?? localKind;
  const choice = view.choices.find(item => item.kind === selectedKind);
  if (!view.operational) return null;
  return <section className="facility-retrofit-workspace" id={`facility-retrofits-${facilityId}${idSuffix}`} aria-label="Power and cooling upgrades">
    {!retrofitKind && view.researched && <div className="focused-view-tabs" role="group" aria-label="Facility upgrade type">{([{ id: 'power-feed', label: 'Power extension' }, { id: 'cooling-loop', label: 'Cooling expansion' }] as const).map(item => <button type="button" key={item.id} aria-pressed={selectedKind === item.id} aria-controls={id + '-choice'} onClick={() => setLocalKind(item.id)}>{item.label}</button>)}</div>}
    {showStatus && <FacilityRetrofitsStatus game={game} facilityId={facilityId} />}
    {!view.researched ? <p className="planned-note">Research Enterprise operations (R12) before funding these projects. <a href="#research">Review research</a>.</p> : choice ? <article id={id + '-choice'} className="facility-retrofit-choice" data-retrofit-kind={choice.kind}>
      <header className="project-heading"><strong>{choice.name}</strong><span>{!choice.project ? 'Available' : choice.project.paused ? 'Paused' : choice.project.status === 'active' ? 'Operational' : choice.project.status === 'ready' ? 'Commissioning' : 'Building'}</span></header>
      <div className="facility-retrofit-comparison"><div><h4>After completion</h4><Metrics><Metric label={`${choice.envelopeName} limit`}>{formatUnits((choice.project ?? choice).envelopeUnits)} units</Metric><Metric label="Added upkeep">{formatMoney((choice.project ?? choice).weeklyCents)} / week</Metric><Metric label="Extra staff needed">{formatWorkPoints((choice.project ?? choice).operatingStaff)} points / week</Metric></Metrics><p className="small-note">Power and cooling upgrade separately. Rack space stays at {formatUnits(CONTENT.infrastructure.siteSlotsCU)} CU. Existing racks keep working during construction.</p></div>
        <div><h4>{choice.project ? 'Paid project' : 'Cost and work'}</h4>{!choice.project ? <Metrics><Metric label="Upfront cost">{formatMoney(choice.purchaseCents)}</Metric><Metric label="Minimum construction time">{choice.requiredWeeks} weeks</Metric><Metric label="Infrastructure effort">{formatWorkPoints(choice.requiredStaff)} points</Metric></Metrics> : <Metrics><Metric label="Cost paid">{formatMoney(choice.project.purchaseCents)}</Metric>{choice.project.status !== 'active' && <><Metric label="Construction time">{choice.project.elapsedWeeks} / {choice.project.requiredWeeks} weeks</Metric><Metric label="Infrastructure work">{formatWorkPoints(choice.project.completedStaff)} / {formatWorkPoints(choice.project.requiredStaff)} points</Metric></>}{choice.project.readyWeek !== null && <Metric label="Operational from">Week {choice.project.readyWeek}</Metric>}</Metrics>}<p className="small-note">Your hardware still needs enough power, cooling, and staff. Each extension has its own paid project.</p></div>
      </div>
      {!choice.project ? <footer className="campus-decision"><ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'start_facility_retrofit', facilityId, retrofitKind: choice.kind }} label={`Fund ${choice.name.toLowerCase()}`} /></footer> : choice.project.status === 'building' && <footer className="campus-decision"><ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'set_facility_retrofit_paused', retrofitId: choice.project.id, paused: !choice.project.paused }} label={choice.project.paused ? 'Resume extension' : 'Pause extension'} compact /></footer>}
    </article> : <p className="small-note" role="status">This exact site upgrade is unavailable. Choose Power or Cooling to continue.</p>}
  </section>;
}

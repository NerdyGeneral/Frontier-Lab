'use client';

import { useId, useState } from 'react';
import type { DataPacket } from '../contracts/types';
import { WorkspacePager } from './workspace-views';

const PAGE_SIZE = 4;

/** Selection belongs to the training draft, never to the current search/page. */
export function TrainingDatasetChoices({ packets, selected, canAct, label, onChange, onPrepare, describe }: {
  packets: readonly DataPacket[]; selected: readonly string[]; canAct: boolean; label: string;
  onChange: (ids: string[]) => void; onPrepare?: (id: string) => void; describe?: (packet: DataPacket) => string;
}) {
  const id = useId(), [query, setQuery] = useState(''), [page, setPage] = useState(0), [selectedOnly, setSelectedOnly] = useState(false);
  const archived = packets.filter(packet => packet.archived && selected.includes(packet.id));
  const filtered = packets.filter(packet => !packet.archived && (!selectedOnly || selected.includes(packet.id)) && packet.name.toLowerCase().includes(query.toLowerCase()));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  return <section className="training-dataset-choices" aria-label={label}>
    {archived.map(packet => <div className="training-dataset-row" key={packet.id}>
      <p className="small-note">{packet.name} is archived. Restore it in Datasets or remove it from this draft.</p>
      <button type="button" className="training-text-action" disabled={!canAct} onClick={() => onChange(selected.filter(id => id !== packet.id))}>Remove {packet.name} from draft</button>
    </div>)}
    <div className="training-dataset-toolbar"><label htmlFor={id + '-search'}>Find data<input id={id + '-search'} type="search" value={query} placeholder="Dataset name"
      onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
      <button type="button" aria-pressed={selectedOnly} onClick={() => { setSelectedOnly(value => !value); setPage(0); }}>Selected · {selected.length}</button>
    </div>
    <fieldset className="plain-fieldset"><legend>{label}</legend>{visible.map(packet => <div className="training-dataset-row" key={packet.id}>
      <label className="checkbox-control"><input type="checkbox" value={packet.id} checked={selected.includes(packet.id)} disabled={!canAct}
        onChange={event => onChange(event.target.checked ? [...selected, packet.id] : selected.filter(item => item !== packet.id))} />
        <span><strong>{packet.name}</strong><small>{describe?.(packet) ?? `${packet.prepared ? 'Prepared' : 'Needs preparation'} · ${packet.qualityBps / 100}% quality`}</small></span></label>
      {!packet.prepared && selected.includes(packet.id) && (onPrepare
        ? <button type="button" className="training-text-action" disabled={!canAct} onClick={() => onPrepare(packet.id)}>Prepare {packet.name}</button>
        : <a href="#data">Prepare {packet.name}</a>)}
    </div>)}</fieldset>
    {!visible.length && <p className="small-note" role="status">{selectedOnly ? 'No active selections match this search.' : 'No datasets match this search.'}</p>}
    <WorkspacePager label={label} page={currentPage} count={filtered.length} size={PAGE_SIZE} onChange={setPage} />
  </section>;
}

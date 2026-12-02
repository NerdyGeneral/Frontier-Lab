'use client';

import { useId, useState, type ReactNode } from 'react';
import { WorkspaceTabs } from './workspace-views';

/** Each task has one visible page; its controls retain their React owners. */
export function TrainingTaskViews({ label, items, className = '' }: {
  label: string; items: readonly { id: string; label: string; content: ReactNode }[]; className?: string;
}) {
  const id = useId(), [chosen, setChosen] = useState(items[0]?.id ?? '');
  const value = items.some(item => item.id === chosen) ? chosen : items[0]?.id ?? '';
  return <div className={'training-task-views ' + className} data-training-view={value}>
    <WorkspaceTabs id={id} label={label} items={items} value={value} onChange={setChosen} />
    {items.map(item => <div key={item.id} className="training-task-page" id={id + '-panel-' + item.id} role="tabpanel"
      aria-labelledby={id + '-tab-' + item.id} hidden={value !== item.id}>{item.content}</div>)}
  </div>;
}

export function TrainingSelectViews({ label, items }: { label: string; items: readonly { id: string; label: string; content: ReactNode }[] }) {
  const id = useId(), [chosen, setChosen] = useState(items[0]?.id ?? '');
  const value = items.some(item => item.id === chosen) ? chosen : items[0]?.id ?? '';
  return <div className="training-select-views">
    {items.length > 1 && <label className="line-control" htmlFor={id}>{label}<select id={id} value={value} onChange={event => setChosen(event.target.value)}>{items.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
    {items.map(item => <section key={item.id} className="training-task-page" aria-label={item.label} hidden={value !== item.id}>{item.content}</section>)}
  </div>;
}

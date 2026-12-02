'use client';

import type { KeyboardEvent } from 'react';

/** Navigation only: changing a view must never queue a game command. */
export function WorkspaceTabs<T extends string>({ id, label, items, value, onChange }: {
  id: string; label: string; items: readonly { id: T; label: string }[]; value: T; onChange: (value: T) => void;
}) {
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowRight' ? (index + 1) % items.length
        : event.key === 'ArrowLeft' ? (index + items.length - 1) % items.length : -1;
    if (next < 0) return;
    event.preventDefault(); onChange(items[next].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }
  return <div className="focused-view-tabs" role="tablist" aria-label={label}>{items.map((item, index) =>
    <button type="button" key={item.id} id={id + '-tab-' + item.id} role="tab" aria-selected={value === item.id}
      aria-controls={id + '-panel-' + item.id} tabIndex={value === item.id ? 0 : -1}
      onClick={() => onChange(item.id)} onKeyDown={event => navigate(event, index)}>{item.label}</button>)}</div>;
}

export function WorkspacePager({ label, page, count, size = 6, onChange }: { label: string; page: number; count: number; size?: number; onChange: (page: number) => void }) {
  if (count <= size) return null;
  const current = Math.min(page, Math.max(0, Math.ceil(count / size) - 1));
  return <nav className="focused-view-pager" aria-label={label + ' pages'}>
    <button type="button" disabled={current === 0} onClick={() => onChange(current - 1)}>Previous</button>
    <span aria-live="polite">{current * size + 1}–{Math.min(count, (current + 1) * size)} of {count}</span>
    <button type="button" disabled={(current + 1) * size >= count} onClick={() => onChange(current + 1)}>Next</button>
  </nav>;
}

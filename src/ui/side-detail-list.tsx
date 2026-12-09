'use client';

import type { MouseEvent, ReactNode, Ref } from 'react';

const DESKTOP = '(min-width: 1180px) and (min-height: 700px)';

/** A list of records where the chosen one shows its detail beside the list on a desktop window and
 * under its own row on a phone, so opening a record never pushes the rest of the page down.
 * Navigation only: choosing a row never queues a command.
 *
 * `selectedId` is the open record (`null` for none). `everyDetail` keeps every record's detail
 * mounted: a phone then shows them all stacked, as cards, and a desktop shows the chosen one. */
export function SideDetailList<T>({ label, items, idOf, selectedId, onSelect, row, detail, detailId, className = '', foot, listRef, everyDetail = false, focusedId, openedByDefault = false }: {
  label: string; items: readonly T[]; idOf: (item: T) => string; selectedId: string | null; onSelect: (id: string | null) => void;
  /** One row of the list: a name and a few facts. */
  row: (item: T) => ReactNode;
  detail: (item: T) => ReactNode;
  /** The id of a record's detail. Links elsewhere in the game point at these ids. */
  detailId: (item: T) => string;
  className?: string;
  /** Sits under the rows: a pager. */
  foot?: ReactNode;
  listRef?: Ref<HTMLOListElement>;
  everyDetail?: boolean;
  /** The record a link asked for. */
  focusedId?: string | null;
  /** The open record is the list's own first choice, not the player's. Beside the list that costs
   * no room; under its row on a phone it would push the list down, so there it stays folded until
   * its row is chosen. */
  openedByDefault?: boolean;
}) {
  const choose = (event: MouseEvent<HTMLElement>, id: string, selected: boolean) => {
    const folded = selected && openedByDefault && (!window.matchMedia(DESKTOP).matches || event.currentTarget.closest('.classic-mode') !== null);
    onSelect(selected && !folded ? null : id);
  };
  // On a desktop the rows take the first column, one line each, and the detail spans all of them.
  return <ol className={'side-detail ' + className} aria-label={label} ref={listRef} data-every-detail={everyDetail || undefined} data-default-open={(openedByDefault && selectedId !== null) || undefined}
    style={{ gridTemplateRows: `repeat(${items.length + 1}, max-content) minmax(0, 1fr)` }}>
    {items.map(item => {
      const id = idOf(item), selected = id === selectedId;
      return <li key={id} data-selected={selected || undefined} data-record-id={id}>
        <button type="button" className="side-detail-row" aria-expanded={selected} aria-controls={selected || everyDetail ? detailId(item) : undefined} onClick={event => choose(event, id, selected)}>{row(item)}</button>
        {(selected || everyDetail) && <div className="side-detail-body" id={detailId(item)} tabIndex={-1} data-focused={focusedId === id || undefined}>{detail(item)}</div>}
      </li>;
    })}
    {foot && <li className="side-detail-foot">{foot}</li>}
    {selectedId === null && items.length > 0 && <li className="side-detail-none"><p className="small-note">Choose a row to see its details here.</p></li>}
  </ol>;
}

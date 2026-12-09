'use client';

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { useFitRows } from './fit-rows';

const DESKTOP = '(min-width: 1180px) and (min-height: 700px)';
const PAGER_PX = 46;
const FIRST: readonly number[] = [0];

export interface FitPage {
  /** The rows to show are `items.slice(start, start + shown)`. */
  start: number; shown: number;
  /** "1–12 of 80", for the pager. */
  label: string;
  previous: (() => void) | null; next: (() => void) | null;
}

/** One screenful of a list whose rows are not all the same height (a long message wraps to a second
 * line). `useFitRows` says how many one-line rows fit; if the page still scrolls once it is laid
 * out because the list runs off the bottom, rows come off the end until it does not. Pages are remembered by their first row, so Previous
 * returns to exactly the page you left. Off the desktop layout every page holds `fallback` rows.
 * `resetKey` names what is being listed (the filters): when it changes the list starts again.
 * Returns the ref for the element that holds the rows, and the page. */
export function useFitPage<T extends HTMLElement = HTMLDivElement>({ count, rowPx, reservePx = 0, fallback, min = 4, max = 40, resetKey = '' }: {
  count: number; rowPx: number; reservePx?: number; fallback: number; min?: number; max?: number; resetKey?: string;
}): [RefObject<T | null>, FitPage] {
  const [ref, size] = useFitRows<T>({ rowPx, reservePx, fallback, min, max });
  const [saved, setSaved] = useState<{ key: string; starts: readonly number[]; trimKey: string; trim: number }>({ key: resetKey, starts: FIRST, trimKey: '', trim: 0 });
  const [width, setWidth] = useState(0);
  const starts = saved.key === resetKey ? saved.starts : FIRST;
  const start = Math.min(starts[starts.length - 1], Math.max(0, count - 1));
  // Rows taken off this page so far; a different page, list or window starts with none taken off.
  const trimKey = `${resetKey}|${start}|${size}|${count}|${width}`;
  const trim = saved.trimKey === trimKey ? saved.trim : 0;
  const shown = Math.max(Math.min(min, size), size - trim);
  useLayoutEffect(() => {
    const element = ref.current, scroller = element?.closest<HTMLElement>('[data-studio-scroll-region="content"]');
    if (!element || !scroller || element.offsetParent === null || !window.matchMedia(DESKTOP).matches) return;
    if (scroller.scrollHeight - scroller.clientHeight <= 1 || shown <= Math.min(min, size)) return;
    // Something beside the list can be the tall part (an opened report): only a list that itself
    // runs past the bottom of the window, with its pager, gives rows up.
    const bottom = element.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop;
    if (bottom + PAGER_PX > scroller.clientHeight) setSaved({ key: resetKey, starts, trimKey, trim: trim + 1 });
  }, [ref, min, size, shown, resetKey, starts, trimKey, trim]);
  useEffect(() => {
    // A closed tab has no layout, and a wider list wraps fewer rows: look again when the width changes.
    const element = ref.current;
    if (!element || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => setWidth(Math.round(element.getBoundingClientRect().width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  const end = Math.min(count, start + shown);
  return [ref, {
    start, shown, label: count ? `${start + 1}–${end} of ${count}` : '',
    previous: starts.length > 1 ? () => setSaved({ key: resetKey, starts: starts.slice(0, -1), trimKey: '', trim: 0 }) : null,
    next: end < count ? () => setSaved({ key: resetKey, starts: [...starts, end], trimKey: '', trim: 0 }) : null,
  }];
}

/** Previous / Next for a list paged with `useFitPage`. Nothing shows while the whole list is on the page. */
export function FitPager({ label, page }: { label: string; page: FitPage }) {
  if (!page.previous && !page.next) return null;
  return <nav className="focused-view-pager" aria-label={label + ' pages'}>
    <button type="button" disabled={!page.previous} onClick={() => page.previous?.()}>Previous</button>
    <span aria-live="polite">{page.label}</span>
    <button type="button" disabled={!page.next} onClick={() => page.next?.()}>Next</button>
  </nav>;
}

'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

const DESKTOP = '(min-width: 1180px) and (min-height: 700px)';

/** How many rows of a paged list fit in what is left of the screen below the list's top edge, so a
 * long list shows one screenful and a pager instead of scrolling the page. Put the returned ref on
 * the element that holds the rows. `rowPx` is one row's height; `reservePx` is whatever sits under
 * the rows (the pager, a note). Off the desktop layout, and where there is no page to measure, the
 * answer is `fallback`. */
export function useFitRows<T extends HTMLElement = HTMLDivElement>({ rowPx, reservePx = 0, fallback, min = 4, max = 40 }: {
  rowPx: number; reservePx?: number; fallback: number; min?: number; max?: number;
}): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [rows, setRows] = useState(fallback);
  useEffect(() => {
    const measure = () => {
      const element = ref.current, scroller = element?.closest<HTMLElement>('[data-studio-scroll-region="content"]');
      if (!element || !scroller || element.offsetParent === null) return;
      if (!window.matchMedia(DESKTOP).matches) { setRows(fallback); return; }
      const top = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      const bottomPad = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
      const fit = Math.floor((scroller.clientHeight - top - reservePx - bottomPad) / rowPx);
      setRows(Math.max(min, Math.min(max, fit)));
    };
    measure();
    const element = ref.current, scroller = element?.closest<HTMLElement>('[data-studio-scroll-region="content"]');
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    // The list is laid out again when its tab opens; the scroller changes with the window and the header.
    if (element) observer?.observe(element);
    if (scroller) observer?.observe(scroller);
    return () => { window.removeEventListener('resize', measure); observer?.disconnect(); };
  }, [rowPx, reservePx, fallback, min, max]);
  return [ref, rows];
}

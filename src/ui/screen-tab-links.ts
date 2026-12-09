'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { afterNavigation } from './scroll-after-navigation';

/** Plain `#id` links into a screen with tabs. A closed tab's part is hidden, so the browser cannot
 * scroll to it: when the address changes to an id inside `root`, this opens the tab whose part holds
 * that id and then scrolls there. `tabForPart` names the tab from the id of a part of the screen. */
export function useTabForHashLinks<T extends string>(root: RefObject<HTMLElement | null>, tabForPart: (partId: string) => T | null, open: (tab: T) => void) {
  const latest = useRef({ tabForPart, open });
  useEffect(() => { latest.current = { tabForPart, open }; });
  useEffect(() => {
    let cancel = () => {};
    const follow = () => {
      const screen = root.current;
      let id = '';
      try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
      const target = id ? document.getElementById(id) : null;
      if (!screen || !target || !screen.contains(target)) return;
      // An inner view of a part can be a tab panel too; the part is the nearest one this screen has a tab for.
      let part = target.closest<HTMLElement>('[role="tabpanel"]'), tab: T | null = null;
      while (part && screen.contains(part) && (tab = latest.current.tabForPart(part.id)) === null) part = part.parentElement?.closest<HTMLElement>('[role="tabpanel"]') ?? null;
      if (!part || tab === null) return;
      latest.current.open(tab);
      cancel();
      // A link to a whole part shows the screen from its top, so the row of tabs stays in view.
      cancel = afterNavigation(() => (target === part ? screen : target).scrollIntoView({ block: 'start', behavior: 'auto' }));
    };
    window.addEventListener('hashchange', follow);
    return () => { window.removeEventListener('hashchange', follow); cancel(); };
  }, [root]);
}

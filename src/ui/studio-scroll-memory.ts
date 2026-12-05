'use client';

import { useEffect } from 'react';
import type { RefObject } from 'react';
import { STUDIO_DESKTOP } from './studio-desktop-layout';

/** Inner tabs own independent positions while the workspace and all form state
 * remain mounted. An exact navigation can still reveal a newly selected record. */
export function useStudioScrollMemory(shellRef: RefObject<HTMLElement | null>, epoch: number) {
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const desktop = window.matchMedia(STUDIO_DESKTOP);
    const regions = new Map<HTMLElement, string>();
    const positions = new Map<string, number>();
    const save = (key: string, top: number) => {
      positions.delete(key);
      positions.set(key, top);
      if (positions.size > 200) positions.delete(positions.keys().next().value!);
    };
    const reconcile = () => {
      const scope = shell.dataset.studioScrollScope;
      const visible = new Set<HTMLElement>();
      if (scope && shell.classList.contains('studio-mode')) {
        for (const region of shell.querySelectorAll<HTMLElement>('[data-studio-scroll-region]')) {
          if (!region.getClientRects().length || region.closest('[hidden], [inert]')
            || !/^(auto|scroll)$/.test(getComputedStyle(region).overflowY)) continue;
          visible.add(region);
          const tabs = Array.from(region.querySelectorAll<HTMLElement>('[role="tab"][aria-selected="true"][id]'))
            .filter(tab => tab.getClientRects().length && tab.closest('[data-studio-scroll-region]') === region)
            .map(tab => tab.id);
          const key = [scope, region.dataset.studioScrollRegion, ...tabs].join(':');
          if (regions.get(region) !== key) {
            regions.set(region, key);
            region.scrollTop = positions.get(key) ?? 0;
          }
        }
      }
      for (const region of regions.keys()) if (!visible.has(region)) regions.delete(region);
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof HTMLElement)) return;
      const key = regions.get(event.target);
      if (key) save(key, event.target.scrollTop);
    };
    const mutations = new MutationObserver(reconcile);
    mutations.observe(shell, { attributes: true, childList: true, subtree: true,
      attributeFilter: ['hidden', 'data-studio-scroll-scope', 'data-mode', 'aria-selected', 'inert'] });
    desktop.addEventListener('change', reconcile);
    shell.addEventListener('scroll', scroll, true);
    reconcile();
    return () => {
      mutations.disconnect();
      desktop.removeEventListener('change', reconcile);
      shell.removeEventListener('scroll', scroll, true);
    };
  }, [shellRef, epoch]);
}

'use client';

import { useEffect } from 'react';
import type { RefObject } from 'react';

export const STUDIO_DESKTOP = '(min-width: 1180px) and (min-height: 700px)';
const BOUNDED_VIEWS = '.data-workspace-frame, .applied-workspace-frame, .company-progression-workspace, .journal-workspace, '
  + '.campus-desktop-workspace[data-campus-view="facilities"], .research-viewport-workspace, .research-programs-viewport';
const REGIONS = '[data-studio-scroll-region]';
const cssPixels = (value: string) => Number.parseFloat(value) || 0;
const visible = (element: HTMLElement) => !element.closest('[hidden], [inert]') && element.getClientRects().length > 0;

/** Count only scrolling between the exact widget and its bounded owner. */
function offsetInside(target: HTMLElement, owner: HTMLElement) {
  let shift = 0;
  for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
    shift += ancestor.scrollTop;
    if (ancestor === owner) break;
  }
  return shift;
}

function parentTabGroup(group: HTMLElement) {
  const panel = group.parentElement?.closest<HTMLElement>('[role="tabpanel"]');
  const tabId = panel?.getAttribute('aria-labelledby')?.split(' ')[0];
  return tabId ? document.getElementById(tabId)?.closest<HTMLElement>('[role="tablist"]') ?? null : null;
}

/** Frame geometry is read before any CSS properties are written. The shared
 * scrollport owns space; only widgets that actually consume the height opt in. */
export function useStudioDesktopLayout(shellRef: RefObject<HTMLElement | null>, layoutKey: string) {
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell || typeof ResizeObserver === 'undefined') return;
    const desktop = window.matchMedia(STUDIO_DESKTOP);
    const footer = shell.querySelector<HTMLElement>('.studio-footer');
    const play = shell.querySelector<HTMLElement>('.studio-play-area');
    const observed = new Set<HTMLElement>();
    const sized = new Set<HTMLElement>(), pinned = new Set<HTMLElement>(), scrollRegions = new Set<HTMLElement>();
    let frame = 0;
    let disposed = false;
    const schedule = () => { if (!disposed && !frame) frame = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(schedule);
    function measure() {
      frame = 0;
      const active = desktop.matches && shell!.classList.contains('studio-mode');
      const nextObserved = new Set<HTMLElement>();
      const watch = (element: HTMLElement | null) => { if (element) nextObserved.add(element); };
      watch(footer); watch(play); watch(shell!.querySelector('.studio-chrome'));
      const sizes = new Map<HTMLElement, number>(), tabs = new Map<HTMLElement, number>(), regionPadding = new Map<HTMLElement, number>();
      const footerBox = footer?.getBoundingClientRect();
      if (active) {
        const bottom = Math.min(window.innerHeight, footerBox?.top ?? window.innerHeight - 26);
        for (const target of shell!.querySelectorAll<HTMLElement>(BOUNDED_VIEWS)) {
          if (!visible(target)) continue;
          const nearest = target.closest<HTMLElement>(REGIONS);
          const owner = nearest ?? play;
          if (!owner || owner === target) continue;
          watch(owner);
          const metrics = getComputedStyle(owner), bounds = owner.getBoundingClientRect();
          const inspector = nearest ? null : target.closest<HTMLElement>('.studio-inspector');
          const insets = inspector ? cssPixels(getComputedStyle(inspector).paddingBottom) + inspector.clientTop : 0;
          const availableBottom = Math.min(bottom, bounds.bottom - cssPixels(metrics.paddingBottom) - insets);
          const top = target.getBoundingClientRect().top + offsetInside(target, owner);
          sizes.set(target, Math.max(0, Math.floor(availableBottom - top - 5)));
        }
        for (const owner of shell!.querySelectorAll<HTMLElement>(REGIONS)) {
          if (!visible(owner) || !/^(auto|scroll)$/.test(getComputedStyle(owner).overflowY)) continue;
          watch(owner);
          let stack = 0;
          const heights = new Map<HTMLElement, number>();
          const groups = owner.querySelectorAll<HTMLElement>('[role="tablist"]');
          for (const group of groups) {
            if (!visible(group) || group.closest(REGIONS) !== owner) continue;
            watch(group);
            heights.set(group, Math.ceil(group.getBoundingClientRect().height));
          }
          for (const [group, height] of heights) {
            let top = 0;
            for (let parent = parentTabGroup(group); parent && parent !== group && heights.has(parent); parent = parentTabGroup(parent)) {
              top += heights.get(parent)! + 4;
            }
            tabs.set(group, top);
            stack = Math.max(stack, top + height);
          }
          regionPadding.set(owner, stack);
        }
      }
      const footerHeight = footerBox?.height;
      if (footerHeight && active) setPixels(shell!, '--studio-measured-footer-height', Math.ceil(footerHeight));
      else shell!.style.removeProperty('--studio-measured-footer-height');
      for (const stale of sized) if (!sizes.has(stale)) { stale.style.removeProperty('--studio-workspace-height'); sized.delete(stale); }
      for (const [target, height] of sizes) { setPixels(target, '--studio-workspace-height', height); sized.add(target); }
      for (const stale of pinned) if (!tabs.has(stale)) { delete stale.dataset.studioPinnedTabs; stale.style.removeProperty('--studio-tab-top'); pinned.delete(stale); }
      for (const [group, top] of tabs) { group.dataset.studioPinnedTabs = ''; setPixels(group, '--studio-tab-top', top); pinned.add(group); }
      for (const stale of scrollRegions) if (!regionPadding.has(stale)) { stale.style.removeProperty('--studio-tabs-height'); scrollRegions.delete(stale); }
      for (const [owner, height] of regionPadding) { setPixels(owner, '--studio-tabs-height', height); scrollRegions.add(owner); }
      for (const stale of observed) if (!nextObserved.has(stale)) { resize.unobserve(stale); observed.delete(stale); }
      for (const element of nextObserved) if (!observed.has(element)) { resize.observe(element); observed.add(element); }
    }
    const mutations = new MutationObserver(schedule);
    mutations.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'data-mode', 'aria-selected'] });
    desktop.addEventListener('change', schedule);
    window.addEventListener('resize', schedule);
    document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      disposed = true;
      mutations.disconnect(); resize.disconnect();
      desktop.removeEventListener('change', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
      for (const target of sized) target.style.removeProperty('--studio-workspace-height');
      for (const group of pinned) { delete group.dataset.studioPinnedTabs; group.style.removeProperty('--studio-tab-top'); }
      for (const owner of scrollRegions) owner.style.removeProperty('--studio-tabs-height');
    };
  }, [shellRef, layoutKey]);
}

function setPixels(target: HTMLElement, property: string, amount: number) {
  const value = `${amount}px`;
  if (target.style.getPropertyValue(property) !== value) target.style.setProperty(property, value);
}

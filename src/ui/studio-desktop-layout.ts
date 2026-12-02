'use client';

import { useEffect } from 'react';
import type { RefObject } from 'react';

/** Publish the space a retained workspace actually has, rather than making each
 * editor guess the height of the shared HUD, notices and task controls. This is
 * presentation state only: it neither moves forms nor changes their owners. */
export function useStudioDesktopLayout(shellRef: RefObject<HTMLElement | null>, layoutKey: string) {
  useEffect(() => {
    const mountedShell = shellRef.current;
    if (!mountedShell || typeof ResizeObserver === 'undefined') return;
    const shell: HTMLElement = mountedShell;
    const desktop = window.matchMedia('(min-width: 1180px) and (min-height: 700px)');
    const measured = new Set<HTMLElement>();
    let frame = 0;
    let disposed = false;
    const schedule = () => { if (!disposed && !frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    const observe = (element: HTMLElement | null) => {
      if (element && !measured.has(element)) { measured.add(element); observer.observe(element); }
    };
    function measure() {
      frame = 0;
      const targets = shell.querySelectorAll<HTMLElement>(
        '.studio-surface-body, .studio-content .lab-section, .studio-content #release-desk, '
        + '.studio-content #campus, .studio-research-host, .research-programs-workspace, #studio-plan-workbench, #studio-project-board',
      );
      const footer = shell.querySelector<HTMLElement>('.studio-footer');
      const play = shell.querySelector<HTMLElement>('.studio-play-area');
      const desktopBottom = Math.min(window.innerHeight, footer?.getBoundingClientRect().top ?? window.innerHeight - 24);
      observe(footer); observe(play); observe(shell.querySelector('.studio-chrome'));
      for (const target of targets) {
        observe(target);
        if (!desktop.matches || !shell.classList.contains('studio-mode')) {
          target.style.removeProperty('--studio-workspace-height');
          continue;
        }
        if (target.closest('[hidden]') || !target.getClientRects().length) continue;
        const surface = target.closest<HTMLElement>('.studio-task-surface[data-mode="dialog"]');
        const surfaceBody = surface?.querySelector<HTMLElement>('.studio-surface-body');
        const surfaceFooter = surface?.querySelector<HTMLElement>('.studio-surface-footer');
        const surfaceHeader = surface?.querySelector<HTMLElement>('.studio-surface-header');
        observe(surfaceBody ?? null); observe(surfaceFooter ?? null); observe(surfaceHeader ?? null);
        const inspector = target.closest<HTMLElement>('.studio-inspector');
        const inspectorInsets = inspector ? parseFloat(getComputedStyle(inspector).paddingBottom || '0') + parseFloat(getComputedStyle(inspector).borderBottomWidth || '0') : 0;
        const playInset = play ? parseFloat(getComputedStyle(play).paddingBottom || '0') : 0;
        const bodyBottom = surfaceBody ? surfaceBody.getBoundingClientRect().bottom - parseFloat(getComputedStyle(surfaceBody).paddingBottom || '0') : desktopBottom - inspectorInsets - playInset;
        const top = target.getBoundingClientRect().top + (surfaceBody?.scrollTop ?? play?.scrollTop ?? 0);
        const height = Math.max(0, Math.floor(Math.min(bodyBottom, desktopBottom) - top - 4));
        const next = `${height}px`;
        if (target.style.getPropertyValue('--studio-workspace-height') !== next) target.style.setProperty('--studio-workspace-height', next);
      }
    }
    const mutations = new MutationObserver(schedule);
    mutations.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'data-mode', 'data-presentation'] });
    desktop.addEventListener('change', schedule);
    window.addEventListener('resize', schedule);
    document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      disposed = true;
      mutations.disconnect(); observer.disconnect();
      desktop.removeEventListener('change', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [shellRef, layoutKey]);
}

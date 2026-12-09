'use client';

import { useState, type ReactNode } from 'react';
import { DevelopTabs } from './develop-page';

/** The id of the tab that opens a part of a screen, from that part's own id. */
export const screenTabId = (panelId: string) => panelId + '-tab';

/** One row of tabs for a screen whose parts used to be stacked down one long page.
 * Each tab opens one part; the parts stay mounted, so nothing typed or opened in one is lost. */
export function ScreenTabs<T extends string>({ label, tabs, value, onChange, panelId, className = '', children }: {
  label: string; tabs: readonly { id: T; label: ReactNode; note?: string }[]; value: T; onChange: (value: T) => void;
  /** The id of the part a tab opens. Links elsewhere in the game keep pointing at these ids. */
  panelId: (id: T) => string; className?: string; children?: ReactNode;
}) {
  return <DevelopTabs label={label} className={'screen-tabs ' + className} tabs={tabs} value={value} onChange={onChange}
    tabId={id => screenTabId(panelId(id))} panelId={panelId}>{children}</DevelopTabs>;
}

/** Attributes for a part of a screen that one of its tabs opens. */
export function screenPanel(panelId: string, active: boolean) {
  return { id: panelId, role: 'tabpanel', 'aria-labelledby': screenTabId(panelId), hidden: !active } as const;
}

/** The open tab of a screen. A link or task that asks for a part (a new `request`) opens its tab;
 * after that the tab is the player's to change. */
export function useScreenTab<T extends string>(requested: T, request: unknown): [T, (tab: T) => void] {
  const [state, setState] = useState({ tab: requested, request });
  if (!Object.is(state.request, request)) setState({ tab: requested, request });
  return [Object.is(state.request, request) ? state.tab : requested, tab => setState(current => ({ ...current, tab }))];
}

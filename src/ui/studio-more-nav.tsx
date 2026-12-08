'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Building2, ChevronDown, Globe2, Inbox, LayoutGrid, MoreHorizontal, Save, Settings, Wallet } from 'lucide-react';
import { STUDIO_DESTINATIONS, getStudioScreenTarget } from '../core/studio-navigation';
import type { StudioDestination, StudioScreen } from '../core/studio-navigation';
import type { StudioContextMenuItem } from './studio-surfaces';

/** On a phone the bar keeps these four workspaces; the rest live behind More. */
export const STUDIO_PHONE_PRIMARY_DESTINATIONS = ['studio', 'projects', 'research', 'products'] as const satisfies readonly StudioDestination[];
export const STUDIO_PHONE_MORE_DESTINATIONS = ['operations', 'company', 'world'] as const satisfies readonly StudioDestination[];

const ICONS = { operations: Building2, company: Wallet, world: Globe2 };

export interface StudioMoreSheetProps {
  id: string;
  screen: StudioScreen;
  /** Disables the workspace destinations (matches the main navigation). */
  navigationDisabled: boolean;
  /** Disables All menus and Results (matches the sidebar utilities). */
  utilitiesDisabled: boolean;
  unreadCount: number;
  menusOpen: boolean;
  settingsOpen: boolean;
  settingsItems: StudioContextMenuItem[];
  onSelect: (destination: StudioDestination) => void;
  onAllMenus: () => void;
  onResults: () => void;
  onSave: () => void;
  onToggleSettings: () => void;
  onSetting: (item: StudioContextMenuItem) => void;
}

/** The sheet body is hook-free so tests can render or call it directly. */
export function StudioMoreSheet({ id, screen, navigationDisabled, utilitiesDisabled, unreadCount, menusOpen, settingsOpen, settingsItems, onSelect, onAllMenus, onResults, onSave, onToggleSettings, onSetting }: StudioMoreSheetProps) {
  const current = getStudioScreenTarget(screen).screen;
  const settingsId = id + '-settings';
  const item = (key: string, icon: ReactNode, label: ReactNode, onClick: () => void, extra: Record<string, unknown> = {}) =>
    <li key={key}><button type="button" onClick={onClick} {...extra}>{icon}<span>{label}</span></button></li>;
  return <div className="studio-more-sheet" id={id} role="dialog" aria-modal="false" aria-label="More workspaces and utilities">
    <ul className="studio-more-list" aria-label="More workspaces">
      {STUDIO_PHONE_MORE_DESTINATIONS.map(destinationId => {
        const destination = STUDIO_DESTINATIONS.find(entry => entry.id === destinationId)!;
        const Icon = ICONS[destinationId];
        return item(destinationId, <Icon size={18} strokeWidth={1.7} aria-hidden="true" />, destination.label, () => onSelect(destinationId),
          { disabled: navigationDisabled, 'aria-current': current === destinationId ? 'page' : undefined, 'aria-description': destination.description, 'data-destination': destinationId });
      })}
    </ul>
    <ul className="studio-more-list" aria-label="Lab utilities">
      {item('menus', <LayoutGrid size={17} aria-hidden="true" />, 'All menus', onAllMenus, { disabled: utilitiesDisabled, 'aria-expanded': menusOpen, 'aria-controls': 'studio-menu-directory', className: 'studio-all-menus-toggle' })}
      {item('results', <Inbox size={17} aria-hidden="true" />, <>Results<strong>{unreadCount}</strong></>, onResults, { disabled: utilitiesDisabled, 'aria-label': 'Open Results, ' + unreadCount + ' unreviewed', className: 'studio-results-toggle' })}
      {item('save', <Save size={17} aria-hidden="true" />, 'Save', onSave)}
      {item('settings', <Settings size={17} aria-hidden="true" />, <>Settings<ChevronDown size={15} aria-hidden="true" /></>, onToggleSettings, { 'aria-expanded': settingsOpen, 'aria-controls': settingsId, className: 'studio-more-settings-toggle' })}
    </ul>
    {settingsOpen && <ul className="studio-more-settings" id={settingsId} aria-label="Settings and utilities">
      {settingsItems.map(setting => <li key={setting.id}><button type="button" disabled={setting.disabled} onClick={() => onSetting(setting)}>
        <span><strong>{setting.label}</strong>{setting.description && <small>{setting.description}</small>}</span>
      </button></li>)}
    </ul>}
  </div>;
}

export function StudioMoreNavigation(props: Omit<StudioMoreSheetProps, 'id' | 'settingsOpen' | 'onToggleSettings' | 'onSetting'>) {
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const id = useId().replace(/:/g, '') + '-more';
  const current = getStudioScreenTarget(props.screen).screen;
  const moreCurrent = (STUDIO_PHONE_MORE_DESTINATIONS as readonly string[]).includes(current);

  const close = (returnFocus: boolean) => {
    setOpen(false); setSettingsOpen(false);
    if (returnFocus) toggleRef.current?.focus({ preventScroll: true });
  };
  const run = (action: () => void) => () => { close(false); action(); };

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>('.studio-more-sheet button:not(:disabled)')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) { setOpen(false); setSettingsOpen(false); } };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return <div className="studio-more-nav" ref={rootRef} onKeyDown={event => { if (open && event.key === 'Escape') { event.stopPropagation(); close(true); } }}>
    <button type="button" ref={toggleRef} className="studio-more-toggle" aria-expanded={open} aria-controls={open ? id : undefined} aria-haspopup="dialog"
      aria-label={'More' + (props.unreadCount > 0 ? ', ' + props.unreadCount + ' unreviewed results' : '')} data-current={moreCurrent || undefined}
      onClick={() => (open ? close(false) : setOpen(true))}>
      <MoreHorizontal size={18} strokeWidth={1.7} aria-hidden="true" /><span>More</span>
      {props.unreadCount > 0 && <small className="studio-more-badge" aria-hidden="true">{props.unreadCount}</small>}
    </button>
    {open && <StudioMoreSheet {...props} id={id} settingsOpen={settingsOpen}
      onSelect={destination => { close(false); props.onSelect(destination); }}
      onAllMenus={run(props.onAllMenus)} onResults={run(props.onResults)} onSave={run(props.onSave)}
      onToggleSettings={() => setSettingsOpen(value => !value)}
      onSetting={setting => { close(false); setting.onSelect(); }} />}
  </div>;
}

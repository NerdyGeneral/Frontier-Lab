'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Building2, ChevronDown, Globe2, Inbox, LayoutGrid, LockKeyhole, MoreHorizontal, Save, Settings, Wallet } from 'lucide-react';
import { STUDIO_DESTINATIONS, getStudioScreenTarget, getStudioWorkspaceSectionList } from '../core/studio-navigation';
import type { StudioDestination, StudioScreen } from '../core/studio-navigation';
import type { StudioPanelId } from '../core/studio-tasks';
import type { StudioMenuTarget } from '../core/studio-menu-catalog';
import type { GameSectionVisibility } from './guide-links';
import type { StudioContextMenuItem } from './studio-surfaces';
import { getStudioSectionLanding, getStudioSectionLock, getStudioSectionMemberTarget, getStudioWorkspaceLocation } from './studio-navigation';

/** On a phone the bar keeps these four workspaces; the rest live behind More. */
export const STUDIO_PHONE_PRIMARY_DESTINATIONS = ['studio', 'projects', 'research', 'products'] as const satisfies readonly StudioDestination[];
export const STUDIO_PHONE_MORE_DESTINATIONS = ['operations', 'company', 'world'] as const satisfies readonly StudioDestination[];

const ICONS = { operations: Building2, company: Wallet, world: Globe2 };

export interface StudioMoreSheetProps {
  id: string;
  screen: StudioScreen;
  /** The open panel, to mark the current section. */
  panel?: StudioPanelId | null;
  /** Unlock state, to show which sections are still locked. */
  sections?: GameSectionVisibility;
  /** Opens one section of a More workspace directly. */
  onSection?: (target: StudioMenuTarget) => void;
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
export function StudioMoreSheet({ id, screen, panel = null, sections, onSection, navigationDisabled, utilitiesDisabled, unreadCount, menusOpen, settingsOpen, settingsItems, onSelect, onAllMenus, onResults, onSave, onToggleSettings, onSetting }: StudioMoreSheetProps) {
  const current = getStudioScreenTarget(screen).screen;
  const currentSection = getStudioWorkspaceLocation(screen, panel).section?.id;
  const settingsId = id + '-settings';
  const item = (key: string, icon: ReactNode, label: ReactNode, onClick: () => void, extra: Record<string, unknown> = {}) =>
    <li key={key}><button type="button" onClick={onClick} {...extra}>{icon}<span>{label}</span></button></li>;
  return <div className="studio-more-sheet" id={id} role="dialog" aria-modal="false" aria-label="More workspaces and utilities">
    <ul className="studio-more-list" aria-label="More workspaces">
      {STUDIO_PHONE_MORE_DESTINATIONS.map(destinationId => {
        const destination = STUDIO_DESTINATIONS.find(entry => entry.id === destinationId)!;
        const Icon = ICONS[destinationId];
        return <li key={destinationId}><button type="button" onClick={() => onSelect(destinationId)} disabled={navigationDisabled}
          aria-current={current === destinationId ? 'page' : undefined} aria-description={destination.description} data-destination={destinationId}>
          <Icon size={18} strokeWidth={1.7} aria-hidden="true" /><span>{destination.label}</span></button>
          {onSection && sections && <ul className="studio-more-sections" aria-label={destination.label + ' sections'}>
            {getStudioWorkspaceSectionList(destinationId).map(section => {
              const lock = getStudioSectionLock(section, sections);
              return <li key={section.id}><button type="button" disabled={navigationDisabled} data-section={section.id} data-locked={lock ? 'true' : undefined}
                aria-current={section.id === currentSection ? 'true' : undefined} aria-description={lock ?? section.description}
                onClick={() => onSection(getStudioSectionMemberTarget(section, getStudioSectionLanding(section, sections)))}>
                <span>{section.label}</span>{lock && <><LockKeyhole size={12} aria-hidden="true" /><span className="visually-hidden"> — locked</span></>}</button></li>;
            })}
          </ul>}
        </li>;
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
  const { onSection } = props;
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const id = useId().replace(/:/g, '') + '-more';
  const current = getStudioScreenTarget(props.screen).screen;
  const moreCurrent = (STUDIO_PHONE_MORE_DESTINATIONS as readonly string[]).includes(current);

  const close = () => { setOpen(false); setSettingsOpen(false); };
  const run = (action: () => void) => () => { close(); action(); };

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>('.studio-more-sheet button:not(:disabled)')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) { setOpen(false); setSettingsOpen(false); } };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return <div className="studio-more-nav" ref={rootRef} onKeyDown={event => { if (open && event.key === 'Escape') { event.stopPropagation(); close(); toggleRef.current?.focus({ preventScroll: true }); } }}>
    <button type="button" ref={toggleRef} className="studio-more-toggle" aria-expanded={open} aria-controls={open ? id : undefined} aria-haspopup="dialog"
      aria-label={'More' + (props.unreadCount > 0 ? ', ' + props.unreadCount + ' unreviewed results' : '')} data-current={moreCurrent || undefined}
      onClick={() => (open ? close() : setOpen(true))}>
      <MoreHorizontal size={18} strokeWidth={1.7} aria-hidden="true" /><span>More</span>
      {props.unreadCount > 0 && <small className="studio-more-badge" aria-hidden="true">{props.unreadCount}</small>}
    </button>
    {open && <StudioMoreSheet {...props} id={id} settingsOpen={settingsOpen}
      onSelect={destination => { close(); props.onSelect(destination); }}
      onSection={onSection && (target => { close(); onSection(target); })}
      onAllMenus={run(props.onAllMenus)} onResults={run(props.onResults)} onSave={run(props.onSave)}
      onToggleSettings={() => setSettingsOpen(value => !value)}
      onSetting={setting => { close(); setting.onSelect(); }} />}
  </div>;
}

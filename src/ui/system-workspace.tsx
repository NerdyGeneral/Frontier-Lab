'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { KeyboardEvent, ReactNode } from 'react';
import { focusStudioTarget } from './studio-focus';

/* SystemWorkspace is the shared list-and-detail screen: an optional status
 * strip, a list (or an alternate view such as a map) on the left and the
 * selected item's detail on the right, with tabs and one primary action.
 *
 * It is presentational and holds no React state or hooks. The screen that uses
 * it owns selection, filters, paging and the active tab, and passes the
 * primary action (normally an `ActionControl`) as a node. Being hook-free also
 * means a caller may call it as a plain function, which keeps every slot in the
 * caller's own element tree for tests that inspect it without rendering.
 *
 * Shared styles live in app/system-workspace.css and key on the
 * `data-workspace-part` attributes, so a screen can keep its own class names
 * (through `classNames`) and still get the shared frame. */

export type SystemWorkspaceTone = 'neutral' | 'good' | 'info' | 'warning' | 'critical';

export interface SystemWorkspaceStatusItem {
  id: string;
  label: string;
  value: ReactNode;
  tone?: SystemWorkspaceTone;
  /** Marks the entry that limits progress right now. At most one should be set. */
  bottleneck?: boolean;
}

export interface SystemWorkspaceBadge {
  label: string;
  tone?: SystemWorkspaceTone;
  icon?: ReactNode;
  /** Replaces the default badge classes. */
  className?: string;
}

export interface SystemWorkspaceListItem {
  id: string;
  title: ReactNode;
  /** A short code shown before the title, such as a research id. */
  code?: ReactNode;
  /** One line under the title. */
  meta?: ReactNode;
  badge?: SystemWorkspaceBadge;
  /** Locked items stay in the list and say why they cannot be chosen yet. */
  lockedReason?: string | null;
  /** Extra classes for the item container (the template adds `is-selected`). */
  className?: string;
}

export interface SystemWorkspaceListGroup {
  id: string;
  /** Omit for an ungrouped list: its items render directly in the list. */
  label?: ReactNode;
  items: readonly SystemWorkspaceListItem[];
}

export interface SystemWorkspaceTab {
  id: string;
  label: string;
  content: ReactNode;
  /** A hidden tab has neither a tab nor a panel. */
  hidden?: boolean;
  panelClassName?: string;
  /** Names the panel instead of the tab's label. */
  panelLabel?: string;
}

export interface SystemWorkspaceDetail {
  /** The detail's DOM id: list items control it and focus moves to it on selection. Defaults to `<id>-detail`. */
  id?: string;
  title: ReactNode;
  /** Small text above the title, such as the item's code and group. */
  eyebrow?: ReactNode;
  badge?: SystemWorkspaceBadge;
  tabsLabel: string;
  tabs: readonly SystemWorkspaceTab[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  /** The one primary action and its quote, normally an `ActionControl`. */
  action?: ReactNode;
  attributes?: Readonly<Record<`data-${string}`, string>>;
}

export type SystemWorkspacePart = 'root' | 'status' | 'body' | 'explorer' | 'listView' | 'list' | 'group' | 'groupLabel' | 'item' | 'itemButton'
  | 'itemCode' | 'badge' | 'lockedReason' | 'detail' | 'back' | 'detailHeader' | 'eyebrow' | 'tabs' | 'content' | 'panel' | 'action' | 'placeholder';

export interface SystemWorkspaceProps {
  /** Unique DOM id prefix (for example from `useId`). Tab panels are `<id>-<tabId>`. */
  id: string;
  /** Accessible name of the whole workspace. */
  label: string;
  /** The current view, exposed as `data-view` so the screen's CSS can switch list and map. */
  view?: string;
  attributes?: Readonly<Record<`data-${string}`, string>>;
  status?: { label: string; items: readonly SystemWorkspaceStatusItem[] } | null;
  /** Search, filters and view switches, above the list and detail. */
  toolbar?: ReactNode;
  listLabel: string;
  groups: readonly SystemWorkspaceListGroup[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Shown in place of the list when no group has items. */
  empty?: ReactNode;
  /** Below the list, for example a pager. */
  listFooter?: ReactNode;
  /** Another presentation of the same items (a map). The screen shows one of them with CSS keyed on `data-view`. */
  alternateView?: ReactNode;
  /** `null` when nothing is selected; `placeholder` is then shown. */
  detail: SystemWorkspaceDetail | null;
  placeholder?: ReactNode;
  /** Label of the phone-width control that returns from the detail to the list. `null` leaves it out. */
  listReturnLabel?: string | null;
  /** Moves focus to the detail after a list selection. Defaults to true. */
  focusDetailOnSelect?: boolean;
  /** Replaces the default `system-workspace-*` class of each part. */
  classNames?: Partial<Record<SystemWorkspacePart, string>>;
  /** Callback refs. They are not ref objects so a caller can call this
   * component as a function during render without reading a ref. */
  bindItem?: (id: string, element: HTMLButtonElement | null) => void;
  /** The element that holds the list and the alternate view, for example to measure it. */
  bindExplorer?: (element: HTMLDivElement | null) => void;
  bindDetail?: (element: HTMLElement | null) => void;
}

const DEFAULT_CLASSES: Record<SystemWorkspacePart, string> = {
  root: 'system-workspace', status: 'system-workspace-status', body: 'system-workspace-body', explorer: 'system-workspace-explorer',
  listView: 'system-workspace-list-view', list: 'system-workspace-list', group: 'system-workspace-group', groupLabel: 'system-workspace-group-label',
  item: 'system-workspace-item', itemButton: 'system-workspace-item-button', itemCode: 'system-workspace-item-code', badge: 'system-workspace-badge',
  lockedReason: 'system-workspace-locked-reason', detail: 'system-workspace-detail', back: 'system-workspace-back', detailHeader: 'system-workspace-detail-header',
  eyebrow: 'system-workspace-eyebrow', tabs: 'system-workspace-tabs', content: 'system-workspace-content', panel: 'system-workspace-panel',
  action: 'system-workspace-action', placeholder: 'system-workspace-placeholder',
};

const join = (...names: readonly (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/** Ids are derived from the caller's prefix so several workspaces can share a page. */
export function systemWorkspaceIds(id: string, detailId?: string) {
  return {
    detail: detailId ?? id + '-detail',
    title: id + '-title',
    tab: (tabId: string) => id + '-' + tabId + '-tab',
    panel: (tabId: string) => id + '-' + tabId,
    item: (itemId: string) => id + '-item-' + itemId,
    lockedReason: (itemId: string) => id + '-item-' + itemId + '-locked',
    group: (groupId: string) => id + '-group-' + groupId,
  };
}

/** The tab a key press moves to, following the WAI-ARIA tabs pattern (automatic activation). */
export function getSystemWorkspaceTabTarget(tabIds: readonly string[], current: string, key: string): string | null {
  const index = tabIds.indexOf(current);
  if (index < 0 || !tabIds.length) return null;
  if (key === 'ArrowRight') return tabIds[(index + 1) % tabIds.length];
  if (key === 'ArrowLeft') return tabIds[(index - 1 + tabIds.length) % tabIds.length];
  if (key === 'Home') return tabIds[0];
  if (key === 'End') return tabIds[tabIds.length - 1];
  return null;
}

/** The list position a key press moves focus to. The list does not wrap, like a native list box. */
export function getSystemWorkspaceListTarget(count: number, index: number, key: string): number | null {
  if (count <= 0 || index < 0) return null;
  if (key === 'ArrowDown') return Math.min(count - 1, index + 1);
  if (key === 'ArrowUp') return Math.max(0, index - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

const frame = (callback: () => void) => typeof requestAnimationFrame === 'function' ? requestAnimationFrame(callback) : callback();

function focusById(id: string, block: ScrollLogicalPosition = 'nearest') {
  frame(() => {
    const target = typeof document === 'undefined' ? null : document.getElementById(id);
    focusStudioTarget(target, block);
  });
}

/** A plain function, not a component, so the badge stays in the caller's element tree. */
function renderBadge(badge: SystemWorkspaceBadge, className: string) {
  return <span className={badge.className ?? join(className, 'tone-' + (badge.tone ?? 'neutral'))}>{badge.icon}{badge.label}</span>;
}

export function SystemWorkspace(props: SystemWorkspaceProps) {
  const { id, detail, selectedId, onSelect, bindItem, bindExplorer, bindDetail } = props;
  const css = { ...DEFAULT_CLASSES, ...props.classNames };
  const ids = systemWorkspaceIds(id, detail?.id);
  const hasItems = props.groups.some(group => group.items.length > 0);
  const tabs = detail ? detail.tabs.filter(tab => !tab.hidden) : [];
  const activeTab = tabs.some(tab => tab.id === detail?.activeTab) ? detail!.activeTab : tabs[0]?.id;

  const select = (itemId: string) => {
    onSelect(itemId);
    if (props.focusDetailOnSelect !== false) focusById(ids.detail);
  };
  const handleItemKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const list = event.currentTarget.closest('[data-workspace-part="list"]');
    const buttons = list ? [...list.querySelectorAll<HTMLButtonElement>('[data-workspace-part="item-button"]')] : [];
    const target = getSystemWorkspaceListTarget(buttons.length, buttons.indexOf(event.currentTarget), event.key);
    if (target === null) return;
    event.preventDefault();
    focusStudioTarget(buttons[target]);
  };
  const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!detail || !activeTab) return;
    const target = getSystemWorkspaceTabTarget(tabs.map(tab => tab.id), activeTab, event.key);
    if (target === null) return;
    event.preventDefault();
    detail.onTabChange(target);
    const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    focusStudioTarget(buttons?.[tabs.findIndex(tab => tab.id === target)]);
  };
  const returnToList = () => focusById(selectedId ? ids.item(selectedId) : ids.detail, 'center');

  const renderItem = (item: SystemWorkspaceListItem) => {
    const selected = item.id === selectedId;
    return <article key={item.id} className={join(css.item, item.className, selected && 'is-selected')} data-workspace-part="item">
      <button type="button" id={ids.item(item.id)} className={css.itemButton} data-workspace-part="item-button"
        ref={bindItem ? element => bindItem(item.id, element) : undefined}
        aria-pressed={selected} aria-controls={ids.detail} aria-describedby={item.lockedReason ? ids.lockedReason(item.id) : undefined}
        onClick={() => select(item.id)} onKeyDown={handleItemKey}>
        {item.code !== undefined && <span className={css.itemCode}>{item.code}</span>}
        <span><strong>{item.title}</strong>{item.meta !== undefined && <small>{item.meta}</small>}{item.lockedReason && <small id={ids.lockedReason(item.id)} className={css.lockedReason}>{item.lockedReason}</small>}</span>
        {item.badge && renderBadge(item.badge, css.badge)}<ChevronRight size={15} aria-hidden="true" />
      </button>
    </article>;
  };

  return <section className={css.root} aria-label={props.label} data-view={props.view} data-system-workspace="" {...props.attributes}>
    {props.status && props.status.items.length > 0 && <div className={css.status} role="group" aria-label={props.status.label} data-workspace-part="status">
      <dl>{props.status.items.map(item => <div key={item.id} className={'tone-' + (item.tone ?? (item.bottleneck ? 'warning' : 'neutral'))} data-bottleneck={item.bottleneck || undefined}>
        <dt>{item.label}{item.bottleneck && <span className="system-workspace-bottleneck"> · Bottleneck</span>}</dt><dd>{item.value}</dd>
      </div>)}</dl>
    </div>}
    {props.toolbar}
    <div className={css.body} data-workspace-part="body">
      <div className={css.explorer} data-workspace-part="explorer" ref={bindExplorer}>
        {props.alternateView}
        <div className={css.listView} data-workspace-part="list-view">
          <div className={css.list} role="group" aria-label={props.listLabel} data-workspace-part="list">
            {!hasItems && props.empty}
            {props.groups.map(group => group.label === undefined
              ? group.items.map(renderItem)
              : group.items.length > 0 && <div key={group.id} className={css.group} role="group" aria-labelledby={ids.group(group.id)} data-workspace-part="group">
                <h4 id={ids.group(group.id)} className={css.groupLabel}>{group.label}</h4>{group.items.map(renderItem)}
              </div>)}
          </div>
          {props.listFooter}
        </div>
      </div>
      <aside className={css.detail} id={ids.detail} ref={bindDetail} tabIndex={-1} aria-labelledby={detail ? ids.title : undefined}
        aria-label={detail ? undefined : props.listLabel} data-workspace-part="detail" {...detail?.attributes}>
        {props.listReturnLabel !== null && <button type="button" className={css.back} data-workspace-part="back" onClick={returnToList}><ChevronLeft size={15} aria-hidden="true" />{props.listReturnLabel ?? 'Back to list'}</button>}
        {!detail ? <div className={css.placeholder} data-workspace-part="placeholder">{props.placeholder}</div> : <>
          <header className={css.detailHeader} data-workspace-part="header">
            {(detail.eyebrow !== undefined || detail.badge) && <div>{detail.eyebrow !== undefined && <span className={css.eyebrow}>{detail.eyebrow}</span>}{detail.badge && renderBadge(detail.badge, css.badge)}</div>}
            <h3 id={ids.title}>{detail.title}</h3>
          </header>
          {tabs.length > 0 && <div className={css.tabs} role="tablist" aria-label={detail.tabsLabel} data-workspace-part="tabs">
            {tabs.map(tab => <button key={tab.id} type="button" role="tab" id={ids.tab(tab.id)} aria-selected={tab.id === activeTab} aria-controls={ids.panel(tab.id)}
              tabIndex={tab.id === activeTab ? 0 : -1} onClick={() => detail.onTabChange(tab.id)} onKeyDown={handleTabKey}>{tab.label}</button>)}
          </div>}
          <div className={css.content} data-workspace-part="content">
            {tabs.map(tab => <section key={tab.id} id={ids.panel(tab.id)} className={join(css.panel, tab.panelClassName)} role="tabpanel" tabIndex={0} hidden={tab.id !== activeTab}
              aria-label={tab.panelLabel} aria-labelledby={tab.panelLabel ? undefined : ids.tab(tab.id)} data-workspace-part="panel">{tab.content}</section>)}
          </div>
          {detail.action !== undefined && <div className={css.action} data-workspace-part="action">{detail.action}</div>}
        </>}
      </aside>
    </div>
  </section>;
}

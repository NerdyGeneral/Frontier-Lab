'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ChevronRight, LockKeyhole, Search, X } from 'lucide-react';
import { STUDIO_MENU_GROUPS, findStudioMenuEntries, getStudioMenuResult, getStudioWorkspaceMenuSections, rankStudioMenuResults } from '../core/studio-menu-catalog';
import type { StudioMenuEntry, StudioMenuFilter, StudioMenuResult, StudioMenuTarget } from '../core/studio-menu-catalog';
import type { StudioCanonicalScreen } from '../core/studio-navigation';
import type { GameSectionVisibility } from './guide-links';
import { getStudioPanelLock } from './studio-navigation';

/** Lets the shell prefetch a destination's panel code on hover or focus. */
function prefetchData(target: StudioMenuTarget) {
  if (target.kind === 'panel') return { 'data-prefetch-panel': target.panel };
  if (target.kind === 'data-catalog' || target.kind === 'operational-logs') return { 'data-prefetch-panel': 'data' };
  if (target.kind === 'screen') return { 'data-prefetch-destination': target.screen };
  if (target.kind === 'task') return { 'data-prefetch-task': target.task };
  return {};
}

function MenuLock({ reason }: { reason: string }) {
  return <span className="studio-menu-lock"><LockKeyhole size={13} aria-hidden="true" />Locked <span>{reason}</span></span>;
}

function MenuResultCopy({ result, lock }: { result: StudioMenuResult; lock: string | null }) {
  return <span className="studio-menu-result-copy"><strong>{result.label}</strong>
    <span className="studio-menu-result-path">{result.path}</span>
    {lock && <MenuLock reason={lock} />}
  </span>;
}

type MenuWorkspace = NonNullable<StudioMenuFilter['workspace']>;

export interface StudioMenuDirectoryProps {
  sections: GameSectionVisibility;
  /** Opens the current group when browsing every workspace. */
  currentWorkspace?: StudioCanonicalScreen;
  disabled?: boolean;
  query: string;
  workspace: MenuWorkspace;
  recentIds?: readonly string[];
  onQueryChange: (query: string) => void;
  onWorkspaceChange: (workspace: MenuWorkspace) => void;
  onNavigate: (target: StudioMenuTarget, id: string) => void;
  onClose?: () => void;
}

/** Search orders individual destinations. Browsing groups the same catalog. */
export function StudioMenuDirectory({ sections, currentWorkspace, disabled = false, query, workspace, recentIds,
  onQueryChange, onWorkspaceChange, onNavigate, onClose }: StudioMenuDirectoryProps) {
  const id = useId();
  const listId = id + '-results';
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [selection, setSelection] = useState(0);
  const searching = query.trim().length > 0;
  const results = useMemo(() => searching ? rankStudioMenuResults({ query, workspace }) : [], [query, searching, workspace]);
  const groups = useMemo(() => searching ? [] : findStudioMenuEntries({ workspace }), [searching, workspace]);
  const recents = useMemo(() => {
    if (!recentIds?.length || searching || workspace !== 'all') return [];
    return recentIds.flatMap(recentId => {
      const result = getStudioMenuResult(recentId);
      return result ? [result] : [];
    });
  }, [recentIds, searching, workspace]);
  const currentIndex = Math.min(selection, results.length - 1);
  const activeId = currentIndex >= 0 ? listId + '-' + results[currentIndex].id : undefined;
  const resultLock = (result: StudioMenuResult) => result.panel ? getStudioPanelLock(result.panel, sections) : null;

  useEffect(() => {
    const search = searchRef.current;
    search?.focus({ preventScroll: true });
    if (search?.closest('.studio-mode[data-studio-short-viewport="true"]')) search.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list || !activeId) return;
    const active = document.getElementById(activeId);
    if (!active) return;
    const top = list.getBoundingClientRect().top + list.clientTop;
    const bottom = top + list.clientHeight;
    const row = active.getBoundingClientRect();
    if (row.top < top || row.height > list.clientHeight) list.scrollTop += row.top - top;
    else if (row.bottom > bottom) list.scrollTop += row.bottom - bottom;

    const host = list.closest<HTMLElement>('.studio-mode[data-studio-short-viewport="true"] .studio-menu-host');
    const search = searchRef.current;
    if (!host || !search) return;
    const viewport = host.getBoundingClientRect();
    const searchClearance = search.getBoundingClientRect().top - viewport.top - 4;
    const rowOverflow = active.getBoundingClientRect().bottom - viewport.bottom + 4;
    if (rowOverflow > 0 && searchClearance > 0) host.scrollTop += Math.min(rowOverflow, searchClearance);
  }, [activeId, query, workspace]);

  function changeQuery(value: string) {
    setSelection(0);
    onQueryChange(value);
  }

  function changeWorkspace(value: MenuWorkspace) {
    setSelection(0);
    onWorkspaceChange(value);
  }

  function clearSearch() {
    changeQuery('');
    searchRef.current?.focus({ preventScroll: true });
  }

  function navigate(result: StudioMenuResult) {
    if (!disabled) onNavigate(result.target, result.id);
  }

  function searchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || disabled || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      setSelection((currentIndex + direction + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      navigate(results[currentIndex]);
    }
  }

  function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (onClose && event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onClose();
    }
  }

  function browseEntries(entries: readonly StudioMenuEntry[], headingId: string) {
    return <ul className="studio-menu-list" aria-labelledby={headingId}>{entries.map(entry => {
      const lock = entry.panel ? getStudioPanelLock(entry.panel, sections) : null;
      return <li key={entry.id} data-menu-feature={entry.id}><button type="button" className="studio-menu-item" disabled={disabled} {...prefetchData(entry.target)}
        data-locked={lock ? 'true' : undefined} onClick={() => onNavigate(entry.target, entry.id)}>
        <span><strong>{entry.label}</strong>
          <span className="studio-menu-item-description">{entry.description}</span>
          {lock && <MenuLock reason={lock} />}</span><ChevronRight size={17} aria-hidden="true" />
      </button>
        {entry.actions.length > 0 && <div className="studio-menu-item-actions" role="group" aria-label={entry.label + ' shortcuts'}>{entry.actions.map(action => {
          const actionLock = action.panel ? getStudioPanelLock(action.panel, sections) : null;
          return <button type="button" key={action.id} className="studio-menu-shortcut" data-menu-action={action.id} {...prefetchData(action.target)}
            disabled={disabled} data-locked={actionLock ? 'true' : undefined} onClick={() => onNavigate(action.target, action.id)}>
            <span>{action.label}</span>{actionLock && <MenuLock reason={actionLock} />}
          </button>;
        })}</div>}
      </li>;
    })}</ul>;
  }

  return <section className="studio-menu-directory" data-has-results={results.length ? true : undefined} aria-labelledby={id + '-title'} onKeyDown={closeOnEscape}>
    <header className="studio-menu-heading">
      <div><h1 id={id + '-title'}>All menus</h1><p>Search for an action or browse by workspace. Your current draft stays open.</p></div>
      {onClose && <button type="button" className="studio-surface-button" onClick={onClose}><X size={16} aria-hidden="true" />Back to work</button>}
    </header>
    <div className="studio-menu-search" role="search" aria-label="Find a feature or action">
      <label htmlFor={id + '-search'}>Search features and actions</label>
      <div><Search size={18} aria-hidden="true" /><input ref={searchRef} id={id + '-search'} type="text" role="combobox"
        aria-autocomplete="list" aria-expanded={results.length > 0} aria-controls={listId} aria-activedescendant={disabled ? undefined : activeId}
        value={query} autoComplete="off" placeholder="Try: buy data, hire staff, hardware upkeep" onChange={event => changeQuery(event.target.value)} onKeyDown={searchKeyDown} />
        {query && <button type="button" onClick={clearSearch} aria-label="Clear menu search"><X size={16} aria-hidden="true" /></button>}</div>
    </div>
    <div className="studio-menu-filters">
      <label htmlFor={id + '-workspace'}>Workspace<select id={id + '-workspace'} value={workspace} onChange={event => changeWorkspace(event.target.value as MenuWorkspace)}>
        <option value="all">All workspaces</option>{STUDIO_MENU_GROUPS.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}
      </select></label>
      <p role="status">{searching && `${results.length} ${results.length === 1 ? 'match' : 'matches'} for “${query.trim()}”`}</p>
    </div>
    <ul ref={listRef} className="studio-menu-results" id={listId} role="listbox" aria-label="Menu search results" hidden={!results.length}>
      {results.map(result => {
        const lock = resultLock(result), optionId = listId + '-' + result.id;
        return <li key={result.id} id={optionId} role="option" aria-selected={!disabled && optionId === activeId} aria-disabled={disabled || undefined}
          className="studio-menu-result" data-menu-result={result.id} data-locked={lock ? 'true' : undefined}
          {...prefetchData(result.target)} onClick={() => navigate(result)}>
          <MenuResultCopy result={result} lock={lock} /><ChevronRight size={17} aria-hidden="true" />
        </li>;
      })}
    </ul>
    {searching && !results.length && <div className="studio-menu-empty"><h2>No matching menu item</h2>
      <p>Try a different search or choose another workspace.</p>
      <button type="button" className="studio-surface-button" onClick={() => { clearSearch(); changeWorkspace('all'); }}>Browse all workspaces</button>
    </div>}
    {!searching && <>
      {!!recents.length && <section className="studio-menu-recents" aria-labelledby={id + '-recent'}><h2 id={id + '-recent'}>Recent destinations</h2>
        <ul className="studio-menu-results">{recents.map(result => <li key={result.id}><button type="button" className="studio-menu-result" data-menu-recent={result.id}
          disabled={disabled} {...prefetchData(result.target)} onClick={() => navigate(result)}>
          <MenuResultCopy result={result} lock={resultLock(result)} /><ChevronRight size={17} aria-hidden="true" />
        </button></li>)}</ul>
      </section>}
      <div className="studio-menu-groups">{STUDIO_MENU_GROUPS.map(group => {
        const matches = groups.filter(entry => entry.workspace === group.id);
        if (!matches.length) return null;
        const headingId = id + '-group-' + group.id;
        const categories = getStudioWorkspaceMenuSections(group.id);
        const mappedIds = new Set(categories.flatMap(category => category.entries.map(entry => entry.id)));
        const extraEntries = matches.filter(entry => !mappedIds.has(entry.id));
        const ungrouped = extraEntries.filter(entry => !categories.some(category => category.label === getStudioMenuResult(entry.id)?.groupLabel));
        return <details className="studio-menu-group studio-menu-disclosure" key={group.id} open={(workspace === 'all' ? currentWorkspace : workspace) === group.id}
          data-menu-workspace={group.id}>
          <summary><h2 id={headingId}><span className="studio-menu-group-copy"><span>{group.label}</span><small>{group.description}</small></span>
            <span className="studio-menu-group-count">{matches.length} {matches.length === 1 ? 'feature' : 'features'}</span><ChevronRight size={18} aria-hidden="true" /></h2></summary>
          <div className="studio-menu-browse-entries">{categories.map(category => {
            const extras = extraEntries.filter(entry => getStudioMenuResult(entry.id)?.groupLabel === category.label);
            const entries = [...category.entries.filter(entry => entry.workspace === group.id), ...extras];
            if (!entries.length) return null;
            const categoryId = headingId + '-' + category.id;
            return <div key={category.id} className="studio-menu-browse-section" data-menu-category={category.id}>
              <h3 id={categoryId}>{category.label}</h3>
              {browseEntries(entries, categoryId)}
            </div>;
          })}{!!ungrouped.length && browseEntries(ungrouped, headingId)}</div>
        </details>;
      })}</div>
    </>}
  </section>;
}

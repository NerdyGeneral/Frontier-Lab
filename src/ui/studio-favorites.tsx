'use client';

import { LockKeyhole, Star, X } from 'lucide-react';
import { useId } from 'react';
import type { StudioMenuResult } from '../core/studio-menu-catalog';
import { getRetainableStudioMenuEntry, STUDIO_DESTINATION_LIMIT } from '../persistence/studio-destinations';
import type { GameSectionVisibility } from './guide-links';
import { getStudioPanelLock } from './studio-navigation';

export interface StudioFavoritesProps {
  favoriteIds: readonly string[];
  currentEntryId?: string | null;
  sections: GameSectionVisibility;
  disabled?: boolean;
  onNavigate: (target: StudioMenuResult['target']) => void;
  onUnpin?: (entryId: string) => void;
}

function removeButtonIn(row: Element | null | undefined) {
  return row?.querySelector<HTMLButtonElement>('.studio-favorite-remove');
}

export function StudioFavorites({ favoriteIds, currentEntryId, sections, disabled, onNavigate, onUnpin }: StudioFavoritesProps) {
  const id = useId();
  const favorites = [...new Set(favoriteIds)].flatMap(id => {
    const result = getRetainableStudioMenuEntry(id);
    return result ? [result] : [];
  }).slice(0, STUDIO_DESTINATION_LIMIT);
  if (!favorites.length) return null;

  return <nav className="studio-favorites" aria-label="Favorites">
    <h2><Star size={14} aria-hidden="true" />Favorites</h2>
    <ul className="studio-favorites-list">
      {favorites.map((entry, index) => {
        const { target } = entry;
        const lock = entry.panel ? getStudioPanelLock(entry.panel, sections) : null;
        const lockId = lock ? id + '-lock-' + index : undefined;
        return <li key={entry.id}><button type="button" className="studio-favorite-open" disabled={disabled} title={lock ?? entry.label}
          aria-current={entry.id === currentEntryId ? 'page' : undefined} aria-describedby={lockId}
          data-prefetch-panel={target.kind === 'panel' ? target.panel : undefined}
          data-prefetch-destination={target.kind === 'screen' ? target.screen : undefined}
          onClick={() => onNavigate(target)}><span>{entry.label}</span>{lock && <LockKeyhole size={13} aria-hidden="true" />}</button>
          {lock && <span id={lockId} className="visually-hidden">{lock}</span>}
          {onUnpin && <button type="button" className="studio-favorite-remove" disabled={disabled} aria-label={`Remove ${entry.label} from Favorites`}
            onClick={event => {
              const row = event.currentTarget.closest('li');
              const next = removeButtonIn(row?.nextElementSibling) ?? removeButtonIn(row?.previousElementSibling)
                ?? row?.closest('.studio-sidebar')?.querySelector<HTMLButtonElement>('.studio-all-menus-toggle');
              onUnpin(entry.id);
              if (next) requestAnimationFrame(() => { if (next.isConnected) next.focus(); });
            }}><X size={14} aria-hidden="true" /></button>}
        </li>;
      })}
    </ul>
  </nav>;
}

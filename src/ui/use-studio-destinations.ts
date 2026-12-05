'use client';

import { useSyncExternalStore } from 'react';
import {
  EMPTY_STUDIO_DESTINATIONS, readStudioDestinationPreferences, recordStudioDestination, removeStudioFavorite, STUDIO_DESTINATIONS_KEY,
  toggleStudioFavorite, writeStudioDestinationPreferences,
} from '../persistence/studio-destinations';
import type { StudioDestinationPreferences } from '../persistence/studio-destinations';

function browserStorage(): Storage | undefined {
  try { return typeof window === 'undefined' ? undefined : window.localStorage; }
  catch { return undefined; }
}

// These preferences belong to the browser, including when another lab replaces
// this shell or when the browser declines access to persistent storage.
let current: StudioDestinationPreferences | undefined;
const listeners = new Set<() => void>();
const getSnapshot = () => current ??= readStudioDestinationPreferences(browserStorage());
const getServerSnapshot = () => EMPTY_STUDIO_DESTINATIONS;
const notifyListeners = () => listeners.forEach(notify => notify());

function onStorage(event: StorageEvent) {
  const storage = browserStorage();
  if (!storage || event.storageArea !== storage || event.key !== null && event.key !== STUDIO_DESTINATIONS_KEY) return;
  current = readStudioDestinationPreferences(storage);
  notifyListeners();
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1 && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function update(change: (preferences: StudioDestinationPreferences, id: string) => StudioDestinationPreferences, id: string) {
  const previous = getSnapshot(), next = change(previous, id);
  if (next === previous) return;
  current = next;
  writeStudioDestinationPreferences(browserStorage(), next);
  notifyListeners();
}

const toggleFavorite = (id: string) => update(toggleStudioFavorite, id);
const unpinFavorite = (id: string) => update(removeStudioFavorite, id);
const recordVisit = (id: string) => update(recordStudioDestination, id);

export function useStudioDestinations() {
  const preferences = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { ...preferences, toggleFavorite, unpinFavorite, recordVisit };
}

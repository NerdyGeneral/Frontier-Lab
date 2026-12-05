import { getStudioMenuResult, isRetainableStudioMenuResult } from '../core/studio-menu-catalog';

export const STUDIO_DESTINATION_LIMIT = 5;
export const STUDIO_DESTINATIONS_KEY = 'frontier-lab:studio-destinations:v1';
const MAX_STORED_CHARACTERS = 4096;

export interface StudioDestinationPreferences {
  readonly favoriteIds: readonly string[];
  readonly recentIds: readonly string[];
}

export const EMPTY_STUDIO_DESTINATIONS: StudioDestinationPreferences = Object.freeze({ favoriteIds: Object.freeze([]), recentIds: Object.freeze([]) });
type RetentionList = 'favorites' | 'recents';
type DestinationStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function getRetainableStudioMenuEntry(id: string, list: RetentionList = 'favorites') {
  const result = getStudioMenuResult(id);
  return result && isRetainableStudioMenuResult(result, list) ? result : undefined;
}

function retainedIds(input: unknown, list: RetentionList): string[] {
  if (!Array.isArray(input)) return [];
  const ids = new Set<string>();
  for (const id of input) {
    if (typeof id === 'string' && getRetainableStudioMenuEntry(id, list)) ids.add(id);
    if (ids.size >= STUDIO_DESTINATION_LIMIT) break;
  }
  return [...ids];
}

export function readStudioDestinationPreferences(storage?: DestinationStorage): StudioDestinationPreferences {
  try {
    const raw = storage?.getItem(STUDIO_DESTINATIONS_KEY);
    if (!raw || raw.length > MAX_STORED_CHARACTERS) return EMPTY_STUDIO_DESTINATIONS;
    const value = JSON.parse(raw) as { version?: unknown; favoriteIds?: unknown; recentIds?: unknown } | null;
    if (value?.version !== 1) return EMPTY_STUDIO_DESTINATIONS;
    return { favoriteIds: retainedIds(value.favoriteIds, 'favorites'), recentIds: retainedIds(value.recentIds, 'recents') };
  } catch { return EMPTY_STUDIO_DESTINATIONS; }
}

export function writeStudioDestinationPreferences(storage: DestinationStorage | undefined, preferences: StudioDestinationPreferences): void {
  try { storage?.setItem(STUDIO_DESTINATIONS_KEY, JSON.stringify({ version: 1,
    favoriteIds: retainedIds(preferences.favoriteIds, 'favorites'), recentIds: retainedIds(preferences.recentIds, 'recents'),
  })); }
  catch { /* Browser storage is optional. Keep the preference in memory. */ }
}

export function toggleStudioFavorite(preferences: StudioDestinationPreferences, id: string): StudioDestinationPreferences {
  const { favoriteIds } = preferences;
  if (favoriteIds.includes(id)) return removeStudioFavorite(preferences, id);
  if (favoriteIds.length >= STUDIO_DESTINATION_LIMIT || !getRetainableStudioMenuEntry(id)) return preferences;
  return { ...preferences, favoriteIds: [...favoriteIds, id] };
}

export function removeStudioFavorite(preferences: StudioDestinationPreferences, id: string): StudioDestinationPreferences {
  return preferences.favoriteIds.includes(id)
    ? { ...preferences, favoriteIds: preferences.favoriteIds.filter(item => item !== id) } : preferences;
}

export function recordStudioDestination(preferences: StudioDestinationPreferences, id: string): StudioDestinationPreferences {
  const { recentIds } = preferences;
  if (recentIds[0] === id || !getRetainableStudioMenuEntry(id, 'recents')) return preferences;
  return { ...preferences, recentIds: [id, ...recentIds.filter(item => item !== id)].slice(0, STUDIO_DESTINATION_LIMIT) };
}

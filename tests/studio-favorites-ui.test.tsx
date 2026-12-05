import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../src/core/engine';
import { getGameView } from '../src/core/selectors';
import {
  EMPTY_STUDIO_DESTINATIONS, getRetainableStudioMenuEntry, readStudioDestinationPreferences, recordStudioDestination, removeStudioFavorite,
  STUDIO_DESTINATIONS_KEY, toggleStudioFavorite, writeStudioDestinationPreferences,
} from '../src/persistence/studio-destinations';
import { getGameSectionVisibility } from '../src/ui/guide-links';
import { StudioFavorites } from '../src/ui/studio-favorites';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

const pins = ['panel:compute', 'panel:capacity-forecast', 'panel:compute-costs', 'panel:rival-intelligence', 'utility:queued-changes'];

test('favorites preserve exact browsing destinations, respect the five-pin limit and keep saved game data separate', () => {
  const first = pins.reduce(toggleStudioFavorite, EMPTY_STUDIO_DESTINATIONS);
  assert.deepEqual(first.favoriteIds, pins);
  assert.deepEqual(getRetainableStudioMenuEntry('panel:compute-costs')?.target, { kind: 'panel', panel: 'compute-costs' });
  assert.equal(toggleStudioFavorite(first, 'panel:models'), first);
  const second = toggleStudioFavorite(toggleStudioFavorite(first, 'panel:compute'), 'panel:models');
  assert.deepEqual(second.favoriteIds, [...pins.slice(1), 'panel:models']);
  assert.equal(removeStudioFavorite(second, 'panel:compute'), second);
  const storage = memoryStorage();
  storage.setItem('existing-game', 'unchanged');
  writeStudioDestinationPreferences(storage, second);
  assert.deepEqual(readStudioDestinationPreferences(storage), second);
  assert.equal(storage.getItem('existing-game'), 'unchanged');
});

test('recents are distinct, newest first and can keep Results without offering it as a favorite', () => {
  let preferences = [...pins, 'utility:results', 'panel:compute-costs'].reduce(recordStudioDestination, EMPTY_STUDIO_DESTINATIONS);
  assert.deepEqual(preferences.recentIds, ['panel:compute-costs', 'utility:results', 'utility:queued-changes', 'panel:rival-intelligence', 'panel:capacity-forecast']);
  assert.equal(toggleStudioFavorite(preferences, 'utility:results'), preferences);
  assert.equal(recordStudioDestination(preferences, 'panel:compute-costs'), preferences);
  for (const inaccessible of ['task:train-model', 'panel:removed-view', 'panel:models/report/report-22', '#models', 'panel:save']) {
    assert.equal(toggleStudioFavorite(preferences, inaccessible), preferences);
    assert.equal(recordStudioDestination(preferences, inaccessible), preferences);
  }
  preferences = recordStudioDestination(preferences, 'screen:projects');
  assert.equal(preferences.recentIds[0], 'screen:projects');
  assert.equal(preferences.recentIds.length, 5);
});

test('restoration sanitizes malformed versions and saved IDs, and denied storage leaves live changes usable', () => {
  const storage = memoryStorage();
  for (const text of ['{', 'null', 'true', '{"version":2,"favoriteIds":["panel:data"]}', ' '.repeat(5000)]) {
    storage.setItem(STUDIO_DESTINATIONS_KEY, text);
    assert.deepEqual(readStudioDestinationPreferences(storage), EMPTY_STUDIO_DESTINATIONS);
  }
  storage.setItem(STUDIO_DESTINATIONS_KEY, JSON.stringify({ version: 1,
    favoriteIds: ['utility:results', null, ...pins, 'panel:models'], recentIds: ['utility:results', 'utility:results', 'task:train-model', 'panel:data'] }));
  assert.deepEqual(readStudioDestinationPreferences(storage), { favoriteIds: pins, recentIds: ['utility:results', 'panel:data'] });

  const denied = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
  const inMemory = toggleStudioFavorite(readStudioDestinationPreferences(denied), 'panel:data');
  assert.doesNotThrow(() => writeStudioDestinationPreferences(denied, inMemory));
  assert.deepEqual(inMemory.favoriteIds, ['panel:data']);
});

test('sidebar favorites expose exact links and only mark the active destination as current', () => {
  const game = createInitialState(), sections = getGameSectionVisibility(game, getGameView(game));
  const onNavigate = () => assert.fail('Rendering favorites must not navigate.');
  const empty = renderToStaticMarkup(<StudioFavorites favoriteIds={[]} sections={sections} onNavigate={onNavigate} />);
  assert.equal(empty, '');
  const markup = renderToStaticMarkup(<StudioFavorites favoriteIds={['panel:compute-costs', 'utility:queued-changes', 'utility:results', 'task:train-model']}
    currentEntryId="panel:compute-costs" sections={sections} onNavigate={onNavigate} onUnpin={onNavigate} />);
  assert.match(markup, /<nav[^>]+aria-label="Favorites"/);
  assert.match(markup, /aria-current="page"[^>]+data-prefetch-panel="compute-costs"/);
  assert.match(markup, /Queued changes/i);
  assert.match(markup, /aria-label="Remove Queued changes from Favorites"/i);
  assert.equal((markup.match(/<button /g) ?? []).length, 4);
});

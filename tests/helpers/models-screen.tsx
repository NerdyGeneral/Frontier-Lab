import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../../src/content/catalog';
import type { GameState } from '../../src/contracts/types';
import { getGameView } from '../../src/core/index';
import { getStudioSection } from '../../src/core/studio-navigation';
import type { StudioIntent, StudioPanelId, StudioTaskId } from '../../src/core/studio-tasks';
import { deserializePortableSave } from '../../src/persistence/portable-save';
import { ModelsScreen } from '../../src/ui/models-screen';
import {
  DevelopmentNavigationProvider, StudioEntryTaskProvider, StudioFleetSelectionProvider, StudioModelSelectionProvider, StudioResearchApplicationProvider,
  StudioTaskActionsProvider, type StudioFleetSelection, type StudioModelSelection, type StudioResearchApplicationSelection, type StudioTaskActions,
} from '../../src/ui/studio-interaction-context';

const never = () => assert.fail('Reading the Models screen must not act on the company');

/** The late campaign save (Act IV, fab queued) used for the Models screen checks. */
let lateCache: GameState | undefined;
export function lateLab(): GameState {
  if (!lateCache) {
    const loaded = deserializePortableSave(readFileSync(new URL('../fixtures/expansion15-alpha143-act-iv-fab-queued.json', import.meta.url), 'utf8'));
    if (!loaded.ok) throw new Error(loaded.error);
    lateCache = loaded.state;
  }
  return structuredClone(lateCache);
}

export const noTaskActions: StudioTaskActions = new Proxy({} as StudioTaskActions, { get: () => never });

export interface ModelsRender {
  requestedPanel?: StudioPanelId | null; intent?: StudioIntent | null; canAct?: boolean;
  model?: StudioModelSelection; fleet?: StudioFleetSelection; application?: StudioResearchApplicationSelection;
  task?: StudioTaskId | null; actions?: StudioTaskActions | null; continueTraining?: (modelId: string) => void;
}

export function modelsScreenProps(game: GameState, options: ModelsRender = {}) {
  return { game, view: getGameView(game, CONTENT), canAct: options.canAct ?? true, onQueue: never, section: getStudioSection('models'),
    requestedPanel: options.requestedPanel ?? null, intent: options.intent ?? null, requestId: 1, paused: true, onOpenPanel: never };
}

/** The Models screen as the shell mounts it, with the selection a link or task hands it. */
export function renderModels(game: GameState, options: ModelsRender = {}): string {
  let node: ReactNode = <ModelsScreen {...modelsScreenProps(game, options)} />;
  if (options.model) node = <StudioModelSelectionProvider value={options.model}>{node}</StudioModelSelectionProvider>;
  if (options.fleet) node = <StudioFleetSelectionProvider value={options.fleet}>{node}</StudioFleetSelectionProvider>;
  if (options.application) node = <StudioResearchApplicationProvider value={options.application}>{node}</StudioResearchApplicationProvider>;
  if (options.task) node = <StudioEntryTaskProvider value={options.task}>{node}</StudioEntryTaskProvider>;
  if (options.actions !== null) node = <StudioTaskActionsProvider value={options.actions ?? noTaskActions}>{node}</StudioTaskActionsProvider>;
  if (options.continueTraining) node = <DevelopmentNavigationProvider value={{ continueTraining: options.continueTraining, openDataLibrary: never }}>{node}</DevelopmentNavigationProvider>;
  return renderToStaticMarkup(node);
}

/** Visible text, tags removed. */
export const visibleText = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, '\'').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

/** The model the screen shows in detail. */
export const selectedModelId = (html: string) => html.match(/data-selected-model="([^"]+)"/)?.[1] ?? null;
/** The tab the screen has open: every part stays mounted, and only the open tab's part is shown. */
export function openModelsTab(html: string) {
  const parts = [...html.matchAll(/<section class="sites-section models-part[^"]*" id="([^"]+)" role="tabpanel" aria-labelledby="([^"]+)"( hidden="")?>/g)];
  assert.deepEqual(parts.map(part => part[1]), ['models-table', 'models-compare', 'models-selected', 'models-work', 'models-exams'], 'Every part of the screen stays mounted');
  for (const [, id, tab] of parts) assert.equal(tab, id + '-tab', 'Each part is labelled by its tab');
  const open = parts.filter(part => !part[3]).map(part => part[1]);
  assert.equal(open.length, 1, 'Exactly one tab is open');
  assert.match(html, new RegExp('<button type="button" role="tab" id="' + open[0] + '-tab" aria-selected="true" aria-controls="' + open[0] + '"'));
  return open[0];
}
/** The place a link asked the screen to open. */
export const modelsTarget = (html: string) => html.match(/class="models-screen"[^>]*data-models-target="([^"]+)"/)?.[1] ?? null;

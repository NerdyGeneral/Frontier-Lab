import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../content/catalog';
import { createInitialState, getGameView } from '../core/index';
import { getStudioSection } from '../core/studio-navigation';
import { BusinessPanel, OffersScreen, SiliconScreen, SyntheticDataPanel, preloadAllPanels } from './lazy-panels';
import { CompanyFinanceWorkspace } from './finance-workspace';

const noAction = () => assert.fail('Rendering must not invoke a player action');
const game = createInitialState(CONTENT);

// Tests share one process per file, so the "before loading" checks run first.
test('a panel whose code has not loaded renders an accessible placeholder in its own section', () => {
  const html = renderToStaticMarkup(<SyntheticDataPanel game={game} canAct onQueue={noAction} />);
  assert.match(html, /^<section id="synthetic-data" class="lab-section lazy-panel-section">/);
  assert.match(html, /<div class="lazy-panel-status" role="status" aria-live="polite">Loading…<\/div>/);
});

test('a unified section screen placeholder adds no section anchor of its own', () => {
  const html = renderToStaticMarkup(<SiliconScreen game={game} view={getGameView(game)} canAct onQueue={noAction} section={getStudioSection('silicon')} requestedPanel={null} intent={null} requestId={0} paused onOpenPanel={noAction} />);
  assert.equal(html, '<div class="lazy-panel-status" role="status" aria-live="polite">Loading…</div>');
});

test('the Offers screen placeholder adds no section anchor of its own', () => {
  const html = renderToStaticMarkup(<OffersScreen game={game} view={getGameView(game)} canAct onQueue={noAction} section={getStudioSection('offers')} requestedPanel="release-desk" intent={null} requestId={0} paused onOpenPanel={noAction} />);
  assert.equal(html, '<div class="lazy-panel-status" role="status" aria-live="polite">Loading…</div>');
});

test('after preloadAllPanels a lazy panel renders exactly what the eager panel renders', async () => {
  await preloadAllPanels();
  const props = { game, view: getGameView(game), canAct: true, onQueue: noAction };
  const lazy = renderToStaticMarkup(<BusinessPanel {...props} />);
  assert.doesNotMatch(lazy, /lazy-panel-status/);
  assert.equal(lazy, renderToStaticMarkup(<CompanyFinanceWorkspace {...props} />));
  assert.doesNotMatch(renderToStaticMarkup(<SyntheticDataPanel game={game} canAct onQueue={noAction} />), /lazy-panel-status/);
});

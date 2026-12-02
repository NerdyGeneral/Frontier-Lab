import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../content/catalog';
import { createInitialState, getGameView } from '../core/index';
import { BusinessPanel, ModelCorpusComparison, StudioCampus, StudioReleaseDesk, preloadAllPanels } from './lazy-panels';
import { CompanyFinanceWorkspace } from './finance-workspace';

const noAction = () => assert.fail('Rendering must not invoke a player action');
const game = createInitialState(CONTENT, 'release');

// Tests share one process per file, so the "before loading" checks run first.
test('a panel whose code has not loaded renders an accessible placeholder in its own section', () => {
  const html = renderToStaticMarkup(<ModelCorpusComparison game={game} />);
  assert.match(html, /^<section id="model-corpus-compare" class="lab-section lazy-panel-section">/);
  assert.match(html, /<div class="lazy-panel-status" role="status" aria-live="polite">Loading…<\/div>/);
});

test('the release desk and campus keep their empty anchors without loading code until first shown', () => {
  const props = { game, canAct: true, onQueue: noAction, onOpenPanel: noAction };
  assert.equal(renderToStaticMarkup(<StudioReleaseDesk {...props} active={false} />), '<section id="release-desk" class="release-desk" aria-label="Release desk"></section>');
  assert.equal(renderToStaticMarkup(<StudioCampus {...props} active={false} />), '<section id="campus" class="campus-workspace" aria-label="Campus workspace"></section>');
});

test('after preloadAllPanels a lazy panel renders exactly what the eager panel renders', async () => {
  await preloadAllPanels();
  const props = { game, view: getGameView(game), canAct: true, onQueue: noAction };
  const lazy = renderToStaticMarkup(<BusinessPanel {...props} />);
  assert.doesNotMatch(lazy, /lazy-panel-status/);
  assert.equal(lazy, renderToStaticMarkup(<CompanyFinanceWorkspace {...props} />));
  assert.doesNotMatch(renderToStaticMarkup(<ModelCorpusComparison game={game} />), /lazy-panel-status/);
});

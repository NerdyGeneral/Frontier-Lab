import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { AI_SYSTEM_RESEARCH } from '../src/content/ai-systems';
import { CONTENT } from '../src/content/catalog';
import { CUSTOMIZATION_RESEARCH, CUSTOMIZATION_RESEARCH_IDS } from '../src/content/model-customization-research';
import { serializeState } from '../src/core/snapshot';
import { researchApplicationLink } from '../src/ui/guide-links';
import { StudioResearchMethod } from '../src/ui/studio-research-method';
import { researchEraOf } from '../src/content/research-eras';
import { getStudioResearchApplication, StudioResearchTree } from '../src/ui/studio-research-tree';
import { StudioCommandFlowProvider } from '../src/ui/studio-interaction-context';
import { renderOnlyCommandFlow } from './helpers/command-flow';
import { earnResearch } from './fixtures/customization-research';
import { createPlayerOnlyState } from './fixtures/player-only';

const noAction = () => assert.fail('Rendering research cannot schedule work or navigate');
const textOnly = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('all customization choices remain visible and searchable in the full research tree while locked', () => {
  const game = createPlayerOnlyState(), before = serializeState(game);
  const html = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} onOpenMethod={noAction} />);
  assert.match(html, /data-scope="all"/);
  assert.match(html, /aria-label="Research collection"/);
  const collectionSummary = `All research ${CONTENT.research.filter(row => researchEraOf(row) === 1).length} Model customization ${CUSTOMIZATION_RESEARCH.length} AI systems ${AI_SYSTEM_RESEARCH.length}`;
  assert.ok(textOnly(html).includes(collectionSummary), 'Collection counts match the authored research');
  for (const id of ['T7', 'T8', 'T14']) {
    const opened = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} selection={{ intentId: 1, researchId: id }} />);
    assert.ok(opened.includes('data-research-method="' + id + '"'));
    assert.match(opened, /Locked/);
  }
  assert.ok(html.indexOf('aria-label="Research collection"') < html.indexOf('class="research-tree-body"'), 'Collections remain reachable before the bounded discovery workspace');
  assert.doesNotMatch(html, /model-architecture-research-/, 'Repeatable programs live in their own workspace');
  assert.match(html, /type="search"/);
  for (const definition of CUSTOMIZATION_RESEARCH) {
    const opened = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} selection={{ intentId: 1, researchId: definition.id }} />);
    assert.ok(opened.includes('data-research-method="' + definition.id + '"'), definition.id);
    assert.ok(opened.includes(definition.name));
  }
  assert.equal(serializeState(game), before);
});

test('a customization selection opens a compact four-pathway view with all external prerequisites still linked', () => {
  const game = createPlayerOnlyState(), before = serializeState(game);
  const html = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} onOpenMethod={noAction} selection={{ intentId: 1, researchId: 'M5' }} />);
  assert.match(html, /data-scope="customization"/);
  assert.doesNotMatch(html, /model-architecture-research-/, 'The focused collection avoids repeating the architecture program');
  assert.doesNotMatch(html, /data-research-id="(?:R|D)/, 'Available cards belong to the selected collection');
  assert.ok(textOnly(html).includes(`${CUSTOMIZATION_RESEARCH.length} methods across four design pathways`));
  assert.match(html, /grid-template-columns:repeat\(4, 216px\)/);
  assert.equal([...html.matchAll(/aria-label="M\d+:/g)].length, CUSTOMIZATION_RESEARCH.length);
  assert.doesNotMatch(html, /aria-label="R1:/, 'External research remains linked rather than crowding the focused diagram');
  assert.match(html, /data-research-from="M4" data-research-to="M5"/);
  assert.match(textOnly(html), /M4 · Extended context/);
  assert.match(textOnly(html), /R12 · Enterprise operations/);
  assert.match(html, /data-research-target="R1"/);
  assert.match(textOnly(html), /Open model designer/);
  assert.match(html, />Open model designer<\/button>/);
  assert.match(html, /research-tree-list-view/);
  assert.equal(serializeState(game), before);
});

test('every customization method has a direct designer application and an explicit training tradeoff', () => {
  const game = createPlayerOnlyState();
  for (const id of CUSTOMIZATION_RESEARCH_IDS) {
    assert.deepEqual(researchApplicationLink(id), { href: '#lab-projects', label: 'Use in custom design' });
    const application = getStudioResearchApplication(game, id);
    assert.equal(application.summary, 'Choose in the model designer');
    assert.match(application.detail, /new paid training run earns its effects/);
    assert.match(application.detail, /existing models keep their saved design/);
  }
});

test('paid customization unlocks expose the exact designer action while unfinished methods explain the gate', () => {
  const game = earnResearch(['R3', 'M1']);
  const render = (researchId: string) => renderToStaticMarkup(<StudioCommandFlowProvider value={renderOnlyCommandFlow()}>
    <StudioResearchMethod game={game} researchId={researchId} canAct onQueue={noAction} onOpenMethod={noAction} onOpenPanel={noAction} />
  </StudioCommandFlowProvider>);
  assert.match(textOnly(render('M1')), /Available to use/);
  assert.match(render('M1'), />Use in custom design<svg/);
  const locked = textOnly(render('M2'));
  assert.match(locked, /R6 · Retrieval/);
  assert.match(locked, /See how to use it/);
  assert.doesNotMatch(render('M2'), />Use in custom design<svg/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { AI_SYSTEM_RESEARCH } from '../src/content/ai-systems';
import { CUSTOMIZATION_RESEARCH, CUSTOMIZATION_RESEARCH_IDS } from '../src/content/model-customization-research';
import { serializeState } from '../src/core/snapshot';
import { researchApplicationLink } from '../src/ui/guide-links';
import { getStudioResearchApplication, StudioResearchTree } from '../src/ui/studio-research-tree';
import { earnResearch } from './fixtures/customization-research';
import { createPlayerOnlyState } from './fixtures/player-only';

const noAction = () => assert.fail('Rendering research cannot schedule work or navigate');
const textOnly = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const detail = (html: string, id: string) => html.match(new RegExp(`<article[^>]*data-research-method="${id}"[\\s\\S]*?</article>`))?.[0] ?? '';

test('all customization choices stay visible in their own pathway group of the full list while locked', () => {
  const game = createPlayerOnlyState(), before = serializeState(game);
  const html = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} />);
  assert.ok(textOnly(html).includes(`Model customization ${CUSTOMIZATION_RESEARCH.length}`), 'The group header counts every customization method');
  assert.ok(textOnly(html).includes(`AI systems ${AI_SYSTEM_RESEARCH.length}`));
  for (const definition of CUSTOMIZATION_RESEARCH) assert.ok(html.includes(`data-discovery="${definition.id}"`), definition.id);
  assert.doesNotMatch(html, /data-studio-review="start_model_research"/, 'The architecture program is funded from its own row');
  assert.match(html, /type="search"/);
  for (const id of ['T7', 'T8', 'T14', ...CUSTOMIZATION_RESEARCH.map(row => row.id)]) {
    const opened = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} selection={{ requestId: 1, researchId: id }} />);
    assert.ok(detail(opened, id), id);
  }
  assert.equal(serializeState(game), before);
});

test('a customization discovery links every prerequisite, inside and outside its pathway, one click away', () => {
  const game = createPlayerOnlyState(), before = serializeState(game);
  const html = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} selection={{ requestId: 1, researchId: 'M5' }} />);
  const selected = detail(html, 'M5');
  assert.match(selected, /data-research-target="M4"/);
  assert.match(selected, /data-research-target="R1"/);
  assert.match(textOnly(selected), /Extended context/);
  assert.match(textOnly(selected), /Use in custom design/);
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

test('paid customization unlocks expose the exact designer action while unfinished methods show the path', () => {
  const game = earnResearch(['R3', 'M1']);
  const render = (researchId: string) => detail(renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} selection={{ requestId: 1, researchId }} />), researchId);
  assert.match(textOnly(render('M1')), /Researched/);
  assert.match(render('M1'), /data-research-application="M1"[^>]*>Use in custom design<svg/);
  const locked = render('M2');
  assert.match(textOnly(locked), /Retrieval/);
  assert.match(locked, /data-research-target="R6"/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { serializeState } from '../src/core/snapshot';
import { StudioResearchMethod } from '../src/ui/studio-research-method';
import { researchApplicationLink } from '../src/ui/guide-links';
import { getStudioResearchPage, getStudioResearchTreeNodes, RESEARCH_PAGE_SIZE, StudioResearchTree } from '../src/ui/studio-research-tree';
import { advanceResearchWeek, assignResearchRole, earnResearch, queueResearchChoice } from './fixtures/customization-research';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { createPlayerOnlyState } from './fixtures/player-only';

const noAction = () => assert.fail('Browsing the research catalogue must not change the lab.');
const render = (researchId?: string) => {
  const game = createPlayerOnlyState(), before = serializeState(game);
  const html = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} onOpenMethod={noAction}
    selection={researchId ? { intentId: 1, researchId } : undefined} />);
  assert.equal(serializeState(game), before);
  return html;
};

test('paging the research catalogue visits every discovery once and recovers after filters shrink', () => {
  const nodes = getStudioResearchTreeNodes(createPlayerOnlyState()), first = getStudioResearchPage(nodes, 0);
  const visited = Array.from({ length: first.pageCount }, (_, page) => getStudioResearchPage(nodes, page).items).flat();
  assert.deepEqual(visited.map(node => node.id), nodes.map(node => node.id));
  assert.equal(new Set(visited.map(node => node.id)).size, CONTENT.research.length);
  assert.equal(first.items.length, RESEARCH_PAGE_SIZE);
  assert.equal(getStudioResearchPage(nodes.slice(0, 2), 99).page, 0);
  assert.equal(getStudioResearchPage(nodes, -10).page, 0);
  assert.deepEqual(getStudioResearchPage([], 6).items, []);
});

test('default research decisions stay bounded while the complete dependency map remains available', () => {
  const html = render();
  assert.match(html, /data-view="list"/);
  assert.match(html, /aria-label="Research choice pages"/);
  const list = html.split('class="research-tree-list-view"')[1].split('<aside')[0];
  assert.equal([...list.matchAll(/class="research-tree-list-card /g)].length, RESEARCH_PAGE_SIZE);
  assert.match(html, /All eras/);
  const mapNodes = [...html.matchAll(/data-research-map-id=/g)];
  assert.ok(mapNodes.length > 0 && mapNodes.length < CONTENT.research.length, 'The initial window mounts only part of the map.');
  assert.ok(mapNodes.length <= 120);
  assert.match(html, /aria-label="Research eras"/);
  assert.doesNotMatch(html, /<details/, 'Research benefits, requirements and successors use explicit views rather than nested disclosures');
  assert.match(html, /aria-label="Selected discovery details"/);
});

test('deep research navigation brings the exact discovery onto its page with one directly quoted action', () => {
  const html = render('M13');
  const list = html.split('class="research-tree-list-view"')[1].split('<aside')[0];
  assert.match(list, /class="research-tree-list-id">M13</);
  assert.match(html, /data-research-method="M13"/);
  assert.match(html, /class="research-tree-next-prerequisite" data-research-target=/);
  const action = html.split('class="research-decision-action"')[1];
  assert.equal((action.match(/data-studio-review="start_research"/g) ?? []).length, 1);
  assert.match(action, /data-studio-primary-for="research-method"/);
  assert.match(action, /data-studio-action-flow="direct"/);
  assert.match(action, /disabled=""/);
  assert.doesNotMatch(action, /research-tree-open-method|Review method/);
  assert.doesNotMatch(action, /hidden=""/);
});

test('completed discoveries expose one exact application outside detail views without a review detour', () => {
  const game = earnResearch(['R1', 'R3', 'D5', 'M1']), before = serializeState(game);
  const opened: [string, string | undefined][] = [];
  const reviewed: string[] = [];
  function buttons(node: ReactNode): ReactElement<{ children?: ReactNode; onClick?: () => void; 'data-research-application'?: string }>[] {
    return Children.toArray(node).flatMap(child => {
      if (!isValidElement<{ children?: ReactNode; onClick?: () => void; 'data-research-application'?: string }>(child)) return [];
      return [...(child.type === 'button' ? [child] : []), ...buttons(child.props.children)];
    });
  }
  for (const researchId of ['R1', 'D5', 'M1']) {
    let body: ReactNode;
    function Capture() {
      body = StudioResearchTree({ game, canAct: false, onQueue: noAction,
        onOpenPanel: (panel, id) => opened.push([panel, id]), onOpenMethod: id => reviewed.push(id),
        selection: { intentId: 1, researchId } });
      return body;
    }
    const html = renderToStaticMarkup(<Capture />), action = html.split('class="research-decision-action"')[1];
    const link = researchApplicationLink(researchId)!;
    assert.match(action, /Discovery available/);
    assert.match(action, /separate project with its own costs and requirements/);
    assert.ok(action.includes(link.label));
    assert.doesNotMatch(action, /hidden=""|data-studio-review=|Review method|research-tree-open-method/);
    const apply = buttons(body).filter(button => button.props['data-research-application'] === researchId);
    assert.equal(apply.length, 1, 'A completed discovery has one unambiguous application action');
    apply[0].props.onClick!();
    assert.deepEqual(opened.at(-1), [link.href.slice(1), researchId], 'Navigation preserves the exact discovery intent');
    assert.equal(reviewed.length, 0, 'Application does not require another review-method detour');
  }
  assert.equal(serializeState(game), before, 'Inspection and navigation leave the lab unchanged');
});

test('completed method applications lead with flat practical instructions and retain actual tradeoffs', () => {
  const game = earnResearch(['R3', 'D5']);
  const html = renderToStaticMarkup(<StudioResearchMethod game={game} researchId="D5" canAct={false}
    onQueue={noAction} onOpenMethod={noAction} onOpenPanel={noAction} />);
  const application = html.match(/<section[^>]*aria-label="Method application"[\s\S]*?<\/section>/)?.[0];
  assert.ok(application);
  assert.doesNotMatch(application, /<details\b|<summary\b/);
  assert.match(application, /<h4>Put it to work<\/h4>/);
  assert.match(application, /25%/);
  assert.match(html.split('class="studio-method-decision"')[1], /Plan low-memory training/, 'The exact application is always reachable from the persistent decision footer');
  assert.ok(html.indexOf('aria-label="Method application"') < html.indexOf('aria-label="What you gain and spend"'), 'The usable method appears before its sunk research cost');
  assert.doesNotMatch(application, /disabled=""/, 'Observers can inspect how a discovery is used');
});

test('finished research still waits for its real availability week before showing the use action', () => {
  let game = assignResearchRole(createPlayerOnlyState(), 'ml', 'pending-role');
  game = queueResearchChoice(game, { kind: 'allocate_compute', serving: 0, development: 0, research: 2 * U }, 'pending-compute');
  game = queueResearchChoice(game, { kind: 'start_research', researchId: 'R3' }, 'pending-discovery');
  for (let elapsed = 0; elapsed < 12 && game.slices.research.projects['research-pending-discovery']?.status !== 'complete'; elapsed++) game = advanceResearchWeek(game);
  assert.equal(getStudioResearchTreeNodes(game).find(node => node.id === 'R3')?.status, 'pending');
  const html = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} onOpenMethod={noAction} selection={{ intentId: 1, researchId: 'R3' }} />);
  const action = html.split('class="research-decision-action"')[1];
  assert.match(action, /Ready next week/);
  assert.doesNotMatch(action, /data-research-application|Discovery available|data-studio-review=|research-tree-open-method/);
  const method = renderToStaticMarkup(<StudioResearchMethod game={game} researchId="R3" canAct onQueue={noAction} onOpenMethod={noAction} onOpenPanel={noAction} />);
  assert.match(method, /This discovery becomes available next week/);
  assert.match(method, /See how to use it/);
});

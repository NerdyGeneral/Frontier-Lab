import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { technologyOf } from '../src/content/research-eras';
import type { GameState } from '../src/contracts/types';
import { canonicalStateHash, createInitialState } from '../src/core/index';
import { getStudioSectionForLocation, getStudioSectionForPanel, resolveStudioHash } from '../src/core/studio-navigation';
import { getTechnologyTrialCandidates } from '../src/modules/technology-trials';
import { ARCHITECTURE_ROW_ID, getArchitectureProgramRows } from '../src/ui/architecture-program';
import { getDiscoverySelection } from '../src/ui/discoveries-screen';
import { STUDIO_SECTION_SCREENS } from '../src/ui/studio-section-screens';
import { getDiscoveryGroups, getDiscoveryStatusCounts, getStudioResearchTreeNodes, StudioResearchTree, type DiscoverySelection } from '../src/ui/studio-research-tree';
import { getTechnologyTrialChoices, getTechnologyTrialHistory } from '../src/ui/technology-trial-block';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { createPlayerOnlyState } from './fixtures/player-only';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const noAction = () => assert.fail('Rendering Discoveries must not submit or navigate.');
const textOnly = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const render = (game: GameState, selection?: DiscoverySelection, catalogLock: string | null = null) => renderToStaticMarkup(
  <StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} catalogLock={catalogLock} selection={selection ?? null} />);
const detailOf = (html: string, id: string) => html.match(new RegExp(`<article[^>]*data-research-method="${id}"[\\s\\S]*?</article>`))?.[0];

test('one era lists every discovery once, grouped by pathway, with the repeatable architecture row first', () => {
  const game = createPlayerOnlyState(), nodes = getStudioResearchTreeNodes(game);
  const groups = getDiscoveryGroups(game, nodes, { era: 1, query: '', status: 'all' });
  assert.equal(groups[0].id, 'architecture');
  assert.equal(groups[0].rows.length, 1);
  const ids = groups.flatMap(group => group.rows.flatMap(row => row.kind === 'technology' ? [row.node.id] : []));
  const eraOne = nodes.filter(node => node.era === 1).map(node => node.id);
  assert.deepEqual([...ids].sort(), [...eraOne].sort());
  assert.ok(groups.some(group => group.name === 'Model customization'));
  assert.ok(groups.some(group => group.name === 'AI systems'));
  const counts = getDiscoveryStatusCounts(game, nodes, 1);
  assert.equal(counts.all, eraOne.length);
  assert.equal(counts.available + counts.active + counts.complete + counts.locked, counts.all);
  const available = getDiscoveryGroups(game, nodes, { era: 1, query: '', status: 'available' });
  assert.ok(available.flatMap(group => group.rows).every(row => row.kind === 'architecture' || row.node.status === 'available'));
});

test('search crosses every era and names the era of each match', () => {
  const game = createPlayerOnlyState(), nodes = getStudioResearchTreeNodes(game);
  const groups = getDiscoveryGroups(game, nodes, { era: 1, query: 'milestone', status: 'all' });
  const eras = new Set(groups.flatMap(group => group.rows.flatMap(row => row.kind === 'technology' ? [row.node.era] : [])));
  assert.ok(eras.size > 1, 'A search is not limited to the open era tab.');
  assert.ok(groups.every(group => /^Era \d · /.test(group.name)));
});

test('the dense list shows a desktop screen of rows and no internal ids in visible text', () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game);
  const html = render(game);
  assert.ok((html.match(/data-discovery="/g) ?? []).length >= 15);
  assert.match(html, /id="studio-research-tree"/);
  assert.match(html, /id="research-tree-details"/);
  assert.match(html, /role="group" aria-label="Stage"/);
  for (const label of ['All', 'Available', 'In progress', 'Researched', 'Locked', 'Needs a trial']) assert.match(html, new RegExp(`>${label}<span>`));
  const text = textOnly(html);
  for (const id of ['R15', 'IND7', 'M8', 'R1B', 'frontier2']) assert.doesNotMatch(text, new RegExp(`\\b${id}\\b`));
  assert.doesNotMatch(text, /maintenance/i);
  assert.doesNotMatch(html, /<select/);
  assert.equal(canonicalStateHash(game), before);
});

test('a locked discovery opens in place with its prerequisites one click away and no funding', () => {
  const game = createInitialState(), lock = 'Prepare your starter data to open the research catalog.';
  const detail = detailOf(render(game, { requestId: 1, researchId: 'M8' }, lock), 'M8');
  assert.ok(detail, 'The exact requested discovery is the one shown.');
  const text = textOnly(detail);
  assert.match(text, /Reasoning curriculum/);
  for (const id of CONTENT.research.find(item => item.id === 'M8')!.requires) assert.match(detail, new RegExp(`data-research-target="${id}"`));
  assert.match(text, /Before funding research: Prepare your starter data/);
  assert.doesNotMatch(detail, /data-studio-review="start_research"/);
  assert.match(text, /Fund it/);
  assert.match(text, /How to use it/);
});

test('an unlocked discovery is funded from its detail with exactly one start action', () => {
  const game = createPlayerOnlyState();
  const id = getStudioResearchTreeNodes(game).find(node => node.status === 'available' && node.era === 1)!.id;
  const detail = detailOf(render(game, { requestId: 1, researchId: id }), id)!;
  assert.equal((detail.match(/data-studio-review="start_research"/g) ?? []).length, 1);
});

test('Prove it runs the trial inside the discovery and keeps every attempt and result there', () => {
  const researchId = 'trial-verify2';
  const { state } = getCustomizationReadyFixture(technologyOf(researchId)!.requires);
  const candidate = getTechnologyTrialCandidates(state, researchId).find(model => model.baselineReportId);
  assert.ok(candidate);
  const lab = new NaturalBusinessCampaign(state, 'discoveries-trial-ui');
  const trialId = 'trial:' + lab.queue({ kind: 'start_technology_trial', researchId, modelId: candidate.modelId, method: 'pilot' });
  lab.until(() => lab.state.slices.research.technologyTrials[trialId]?.status === 'complete', 12, 'paid trial for view');
  const game = lab.state, before = canonicalStateHash(game);
  assert.deepEqual(getTechnologyTrialHistory(game, researchId).map(trial => trial.id), [trialId]);
  const choice = getTechnologyTrialChoices(game, researchId).find(row => row.modelId === candidate.modelId)!;
  assert.equal(choice.methods.find(row => row.method === 'pilot')!.used?.id, trialId);
  assert.ok(choice.methods.filter(row => row.method !== 'pilot').every(row => row.chanceBps !== null && !row.used));

  const selection = getDiscoverySelection(game, 'sandboxes-trials', { kind: 'technology-trial', trialId }, 4)!;
  assert.deepEqual(selection, { requestId: 4, focus: 'trial', trialId, researchId });
  const detail = detailOf(render(game, selection), researchId)!;
  assert.ok(detail);
  const text = textOnly(detail);
  assert.match(text, /Prove it/);
  assert.match(text, /Attempts \(1\)/);
  assert.match(text, /Pilot trial/);
  assert.match(text, /Scouted/);
  assert.match(detail, /data-highlight="true"/);
  assert.match(detail, /tried/);
  assert.equal((detail.match(/data-studio-review="start_technology_trial"/g) ?? []).length, 1);
  assert.match(detail, /aria-pressed="true"/, 'A method is chosen by default, with its chance on the button.');
  assert.doesNotMatch(detail, /#sandboxes-trials/);
  assert.equal(canonicalStateHash(game), before);
});

test('the architecture program is a repeatable row with the next level, cost and gain', () => {
  const game = createPlayerOnlyState();
  const [next] = getArchitectureProgramRows(game);
  assert.equal(next.id, ARCHITECTURE_ROW_ID);
  assert.equal(next.level, 1);
  assert.match(next.detail, /\$[\d,.]+[KM]? · up to \+[\d.]+ skill potential/);
  const html = render(game, { requestId: 2, focus: 'architecture' });
  const detail = html.match(/<article[^>]*data-research-method="architecture"[\s\S]*?<\/article>/)?.[0];
  assert.ok(detail);
  assert.equal((detail.match(/type="radio"/g) ?? []).length, 4);
  assert.equal((detail.match(/data-studio-review="start_model_research"/g) ?? []).length, 1);
  assert.match(textOnly(detail), /Next: architecture level 1/);
});

test('old research ids, trial and sandbox links land on their new owners', () => {
  assert.ok(STUDIO_SECTION_SCREENS.discoveries, 'Discoveries is a registered section screen.');
  for (const panel of ['research', 'research-programs', 'applied-research', 'sandboxes-trials'] as const) {
    assert.equal(getStudioSectionForPanel(panel)?.id, 'discoveries', panel);
  }
  assert.equal(getStudioSectionForLocation('research', null)?.id, 'discoveries');
  assert.equal(getStudioSectionForPanel('deployment-variants')?.id, 'models');
  assert.equal(getStudioSectionForPanel('accreditation')?.id, 'customers');
  assert.deepEqual(resolveStudioHash('#trial/trial%3A8'), { screen: 'research', panel: 'sandboxes-trials', intent: { kind: 'technology-trial', trialId: 'trial:8' } });
  assert.deepEqual(resolveStudioHash('#sandboxes-trials/technology/R5'), { screen: 'research', panel: 'sandboxes-trials', intent: { kind: 'technology-trial', researchId: 'R5' } });
  assert.deepEqual(resolveStudioHash('#sandbox/run%3A2'), { screen: 'projects', panel: 'fleet', intent: { kind: 'industry-sandbox', runId: 'run:2' } });
  assert.deepEqual(resolveStudioHash('#sandboxes-trials/sandboxes'), { screen: 'projects', panel: 'fleet', intent: { kind: 'industry-sandbox' } });
  assert.deepEqual(resolveStudioHash('#applied-research/research-assistant'), { screen: 'operations', panel: 'people', intent: { kind: 'slot-application', slotId: 'research-assistant' } });
  assert.deepEqual(resolveStudioHash('#technology/frontier2'), { screen: 'research', panel: null, intent: { kind: 'research-method', researchId: 'frontier2' } });
  assert.deepEqual(resolveStudioHash('#research-era/3'), { screen: 'research', panel: null, intent: { kind: 'research-era', era: 3 } });
  const game = createInitialState();
  assert.deepEqual(getDiscoverySelection(game, 'research-programs', null, 1), { requestId: 1, focus: 'architecture' });
  assert.deepEqual(getDiscoverySelection(game, 'sandboxes-trials', null, 2), { requestId: 2, focus: 'trials' });
  assert.deepEqual(getDiscoverySelection(game, null, { kind: 'research-method', researchId: 'M8' }, 3), { requestId: 3, researchId: 'M8' });
  assert.equal(getDiscoverySelection(game, null, { kind: 'technology-trial', trialId: 'missing' }, 5)?.unavailableReason !== undefined, true);
  assert.equal(getDiscoverySelection(game, null, null, 6), null);
});

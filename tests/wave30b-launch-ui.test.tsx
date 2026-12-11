import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameState } from '../src/contracts/types';
import { RESOURCE_SCALE } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { canonicalStateHash, createInitialState, getGameView, submitCommand } from '../src/core/index';
import { createProductsModule } from '../src/modules/products';
import { getStudioSection } from '../src/core/studio-navigation';
import { OffersScreen } from '../src/ui/offers-screen';
import { StudioLaunchSelectionProvider, StudioTaskActionsProvider } from '../src/ui/studio-interaction-context';
import type { StudioModelSelection } from '../src/ui/studio-interaction-context';

const noAction = () => assert.fail('Rendering must not invoke a player action');

function candidates(): GameState {
  const game = createInitialState(), companyId = game.playerCompanyId;
  for (const [id, name] of [['candidate-older', 'Older candidate'], ['candidate-newer', 'Newer candidate']]) {
    const trainingRunId = 'training-' + id;
    const model = { ...structuredClone(game.slices.models.versions[CONTENT.seedModel.id]), id, name, companyId,
      trainingRunId, parentModelId: CONTENT.seedModel.id, status: 'evaluated' as const,
      capabilityBps: { conversation: 5000, documents: 5000, coding: 6000, tools: 3000 }, reliabilityBps: 9000 };
    game.slices.models.versions[id] = model;
    game.slices.models.trainingRuns[trainingRunId] = { id: trainingRunId, companyId, baseModelId: CONTENT.seedModel.id,
      packetId: CONTENT.starterData.id, outputModelId: id, recipeId: CONTENT.firstTraining.id, startedWeek: game.week,
      requiredWork: CONTENT.firstTraining.workCUw, completedWork: CONTENT.firstTraining.workCUw,
      physicalWork: CONTENT.firstTraining.workCUw, requiredMemory: CONTENT.firstSale.trainingMemory, status: 'complete',
      checkpointWork: CONTENT.firstTraining.workCUw, checkpointModelId: null,
      anchorScores: { ...CONTENT.seedModel.capabilityBps }, anchorReliabilityBps: CONTENT.seedModel.reliabilityBps,
      evidence: structuredClone(CONTENT.starterData), lastProgress: CONTENT.firstTraining.workCUw, lastBottleneck: '' };
    const reportId = 'report-' + id;
    game.slices.models.reports[reportId] = { id: reportId, companyId, modelId: id, week: game.week,
      suiteId: 'basic-conversation-1', heldOut: true, capabilityBps: { ...model.capabilityBps },
      reliabilityBps: model.reliabilityBps, cases: [], passedCases: 0, basicChatEligible: true };
  }
  return game;
}

function render(game: GameState, selection: StudioModelSelection | null, isApi = false) {
  return renderToStaticMarkup(<StudioLaunchSelectionProvider value={selection}>
    <StudioTaskActionsProvider value={{ prepareData: noAction, evaluateModel: noAction, launchBasicChat: noAction, reviewResources: noAction, hireStaff: noAction, assignStaff: noAction }}>
      <OffersScreen game={game} view={getGameView(game)} canAct onQueue={noAction} paused section={getStudioSection('offers')}
        requestedPanel={isApi ? 'developer-api' : 'product'} intent={null} requestId={0} onOpenPanel={noAction} />
    </StudioTaskActionsProvider>
  </StudioLaunchSelectionProvider>);
}

/** The launch model is chosen with buttons when there are fewer than four tested models. */
function selectedValue(html: string, game: GameState) {
  const group = html.match(/<div class="offer-choice-field" role="group"[\s\S]*?<\/div><\/div>/)?.[0];
  assert.ok(group, 'Expected the launch model choice');
  const pressed = group.match(/<button[^>]*aria-pressed="true"[^>]*>([^<]*)</)?.[1];
  return pressed ? Object.values(game.slices.models.versions).find(model => model.name === pressed)!.id : '';
}

function launchButton(html: string, label = 'Deploy Basic Chat') {
  const button = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    .find(match => match[2].replace(/<[^>]*>/g, '').trim() === label);
  assert.ok(button, 'Expected launch action');
  return button[1];
}

test('W30B-L01: first launch carries the older candidate and its exact report while leaving game state intact', () => {
  const game = candidates();
  game.slices.compute.fleets[game.playerCompanyId].allocation.serving = RESOURCE_SCALE;
  const before = canonicalStateHash(game);
  const html = render(game, { intentId: 1, modelId: 'candidate-older', reportId: 'report-candidate-older' });
  assert.equal(selectedValue(html, game), 'candidate-older');
  assert.doesNotMatch(launchButton(html), /disabled/);
  assert.match(html, /Basic Chat capability requirements met/);
  assert.match(html, /Price \/ account \/ week/);
  assert.match(html, /Exchanges \/ account \/ week/);
  assert.match(html, /Deployment effort/);
  assert.match(html, /Model memory/);
  assert.match(html, /Review people and compute/);
  assert.match(html, /You earn your first sale when a customer moves from a trial to paid service/);
  assert.equal((html.match(/id="basic-chat-price"/g) ?? []).length, 1);
  assert.equal(canonicalStateHash(game), before);
});

test('Basic Chat launch requires serving compute in the queued allocation', () => {
  const game = candidates(), selection = { intentId: 1, modelId: 'candidate-older' };
  const blocked = render(game, selection);
  assert.match(launchButton(blocked), /disabled/);
  assert.match(blocked, /Serving next week: 0 CU/);
  assert.match(blocked, /Set serving compute/);

  const queued = submitCommand(createInitialState(), { kind: 'allocate_compute', serving: RESOURCE_SCALE, development: RESOURCE_SCALE, research: 0 });
  assert.ok(queued.accepted, queued.reason?.message);
  const ready = render({ ...game, queuedCommands: queued.state.queuedCommands }, selection);
  assert.doesNotMatch(launchButton(ready), /disabled/);
  assert.match(ready, /Serving next week: 1 CU/);

  game.slices.compute.fleets[game.playerCompanyId].allocation.serving = RESOURCE_SCALE;
  const removed = submitCommand(createInitialState(), { kind: 'allocate_compute', serving: 0, development: RESOURCE_SCALE, research: 0 });
  assert.ok(removed.accepted, removed.reason?.message);
  assert.match(launchButton(render({ ...game, queuedCommands: removed.state.queuedCommands }, selection)), /disabled/);
});

test('W30B-L02: missing and foreign explicit candidates require selection instead of falling back to the newer candidate', () => {
  for (const modelId of ['missing-candidate', 'rival-candidate']) {
    const game = candidates();
    game.slices.models.versions['rival-candidate'] = { ...game.slices.models.versions['candidate-newer'], id: 'rival-candidate', companyId: 'another-company' };
    const html = render(game, { intentId: 2, modelId });
    assert.equal(selectedValue(html, game), '');
    assert.match(launchButton(html), /disabled/);
    assert.match(html, /Choose another model for launch/);
  }
});

test('W30B-L03: unavailable and mismatched reports cannot be replaced by another candidate’s qualifying evidence', () => {
  for (const reportId of ['missing-report', 'report-candidate-newer']) {
    const game = candidates();
    const html = render(game, { intentId: 3, modelId: 'candidate-older', reportId });
    assert.equal(selectedValue(html, game), '');
    assert.match(launchButton(html), /disabled/);
    assert.match(html, /This capability report is missing or belongs to another model/);
  }
});

test('W30B-L04: a non-capability report never enables a launch even when that model has a separate qualifying report', () => {
  const game = candidates();
  game.slices.models.reports.diagnostic = { ...game.slices.models.reports['report-candidate-older'], id: 'diagnostic', suiteId: 'independent-holdouts-1', basicChatEligible: true };
  const html = render(game, { intentId: 4, modelId: 'candidate-older', reportId: 'diagnostic' });
  assert.equal(selectedValue(html, game), '');
  assert.match(launchButton(html), /disabled/);
  assert.doesNotMatch(html, /Basic Chat capability requirements met/);
});

test('W30B-L05: an explicit nonqualifying capability report stays nonqualifying', () => {
  const game = candidates();
  game.slices.models.reports.nonqualifying = { ...game.slices.models.reports['report-candidate-older'], id: 'nonqualifying', basicChatEligible: false };
  const html = render(game, { intentId: 5, modelId: 'candidate-older', reportId: 'nonqualifying' });
  assert.equal(selectedValue(html, game), '');
  assert.match(launchButton(html), /disabled/);
  assert.match(html, /This report does not meet the Basic Chat launch requirements/);
});

test('W30B-L06: an unavailable launch intent is visible even before the company has an evaluated candidate', () => {
  const game = createInitialState();
  const html = render(game, { intentId: 6, modelId: null, unavailableReason: 'This exact result is no longer available.' });
  assert.match(html, /This exact result is no longer available/);
  assert.match(launchButton(html), /disabled/);
  assert.doesNotMatch(html, /aria-pressed="true"[^>]*>[^<]*candidate/i);
});

test('W30B-L07: Basic Chat launch intentions do not override the separate Developer API form', () => {
  const game = candidates();
  // The Developer API form opens once the API is unlocked (here by research R12).
  game.slices.research.completedByCompany[game.playerCompanyId] = [...(game.slices.research.completedByCompany[game.playerCompanyId] ?? []), 'R12'];
  const html = render(game, { intentId: 7, modelId: 'candidate-older', reportId: 'missing-report' }, true);
  assert.equal(selectedValue(html, game), 'candidate-newer');
  assert.doesNotMatch(launchButton(html, 'Deploy Developer API'), /disabled/);
  assert.doesNotMatch(html, /Choose a model to launch|This capability report is missing/);
});

test('W30B-L08: an existing Basic Chat opens on its Model tab with the handed-over model, not a second first-launch form', () => {
  const game = candidates();
  const result = createProductsModule(CONTENT).applyCommand!(game, { id: 'existing-chat', companyId: game.playerCompanyId, issuedForWeek: game.week + 1,
    payload: { kind: 'deploy_product', productKind: 'basic-chat', modelId: 'candidate-newer', priceCents: 1200, allowance: 100 } }, CONTENT);
  Object.assign(game.slices, result.updates);
  const before = canonicalStateHash(game);
  const html = render(game, { intentId: 8, modelId: 'candidate-older', reportId: 'report-candidate-older' });
  const chat = Object.values(game.slices.products.offers).find(offer => offer.companyId === game.playerCompanyId)!;
  assert.match(html, new RegExp('data-selected-offer="' + chat.id + '"'));
  assert.match(html, /data-offer-part="model"/);
  assert.doesNotMatch(html, /You earn your first sale/);
  assert.match(html, /Newer candidate/);
  assert.equal(canonicalStateHash(game), before);
});

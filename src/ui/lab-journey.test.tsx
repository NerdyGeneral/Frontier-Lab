import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameState } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { canonicalStateHash, createInitialState, deserializeState, getGameView } from '../core/index';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { eligibleModel } from '../modules/product-models';
import { DataPanel, LabPanel } from './lab-panels';
import { renderModels, selectedModelId } from '../../tests/helpers/models-screen';
import { StudioDataSelectionProvider, StudioTaskActionsProvider, StudioTrainingSelectionProvider } from './studio-interaction-context';
import { developRoute, startingPointStates } from '../../tests/helpers/develop-page';

// These are rendered-contract checks. Mounted acceptance covers one-shot hook
// consumption, Guided/Advanced edits, focus, and navigation back to a live draft.
const noAction = () => assert.fail('Rendering must not invoke a player action');
const actions = { prepareData: noAction, evaluateModel: noAction, launchBasicChat: noAction, reviewResources: noAction, hireStaff: noAction, assignStaff: noAction };
const props = (game: GameState) => ({ game, view: getGameView(game), canAct: true, onQueue: noAction });

function advancedCompany(): GameState {
  const loaded = deserializeState(readFileSync(new URL('../../tests/fixtures/wave27-canary-published.json', import.meta.url), 'utf8'));
  if (!loaded.ok) throw new Error(loaded.error);
  return loaded.state;
}

function selectedValue(html: string, id: string): string | undefined {
  const select = [...html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)].find(match => match[1].includes('id="' + id + '"'));
  assert.ok(select, 'Missing select: ' + id);
  return [...select[2].matchAll(/<option\b([^>]*)>/g)].find(match => match[1].includes('selected=""'))?.[1].match(/\bvalue="([^"]*)"/)?.[1];
}

/** Each skills-table row: name, starting score, expected score and change, as the player reads them. */
function skillReadings(html: string): [string, number, string, string][] {
  return [...html.matchAll(/<tr data-skill="[^"]+"[^>]*><th scope="row">([^<]+)<\/th><td class="develop-skill-expected"><span class="develop-skill-values"><span class="visually-hidden">[^<]*<\/span>([^<]+)<span aria-hidden="true">[^<]*<\/span><span class="visually-hidden">[^<]*<\/span><strong>([^<]+)<\/strong>[\s\S]*?<td class="develop-skill-change">([^<]+)<\/td>/g)]
    .map(match => [match[1], Number(match[2]), match[3], match[4]]);
}

function twoDatasets() {
  const game = createInitialState();
  const exactId = 'selected-second-dataset';
  game.slices.data.packets[exactId] = { ...structuredClone(CONTENT.starterData), id: exactId, name: 'Second exact dataset', companyId: game.playerCompanyId };
  return { game, exactId };
}

/** Projects › Models opened from a report link. Only the open report carries its next step. */
function reportHtml(game: GameState, modelId: string, reportId: string) {
  const html = renderModels(game, { model: { intentId: 30, modelId, reportId }, actions: actions as never });
  assert.match(html, new RegExp('id="models-report-' + reportId + '" data-report-id="' + reportId + '"><details class="models-report" open=""'), 'The linked report is open');
  return html;
}

function qualifyingReport(game: GameState) {
  const report = Object.values(game.slices.models.reports).find(item => item.companyId === game.playerCompanyId
    && isCapabilitySuite(item.suiteId) && item.basicChatEligible && eligibleModel(game, item.modelId, game.playerCompanyId, 'basic-chat'));
  assert.ok(report, 'The advanced fixture contains a commercially eligible capability report');
  return report;
}

test('W30B-L01: exact data intent selects the requested packet on the first render without changing the company', () => {
  const { game, exactId } = twoDatasets(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<StudioTaskActionsProvider value={actions}>
    <StudioDataSelectionProvider value={{ intentId: 1, packetId: exactId }}><DataPanel {...props(game)} /></StudioDataSelectionProvider>
  </StudioTaskActionsProvider>);
  assert.match(html, /data-data-choice="selected-second-dataset" aria-pressed="true"/);
  assert.match(html, /data-selected-packet="selected-second-dataset"/);
  assert.match(html, /Second exact dataset<\/h3>/);
  assert.match(html, /Needs preparation/);
  assert.match(html, /data-studio-primary-for="prepare-data">Prepare data<span[^>]*> · \$1,000<\/span><\/button>/);
  assert.equal(canonicalStateHash(game), before);
});

test('W30B-L02: missing, foreign, and unavailable data intents expose recovery without preparing another packet', () => {
  const { game } = twoDatasets();
  game.slices.data.packets['foreign-data'] = { ...structuredClone(CONTENT.starterData), id: 'foreign-data', name: 'Foreign dataset', companyId: 'another-company' };
  for (const packetId of ['missing-data', 'foreign-data', null]) {
    const html = renderToStaticMarkup(<StudioDataSelectionProvider value={{ intentId: 2, packetId,
      unavailableReason: packetId === null ? 'The requested preparation target is unavailable.' : undefined }}><DataPanel {...props(game)} /></StudioDataSelectionProvider>);
    assert.match(html, /data-data-choice="starter-public" aria-pressed="false"/);
    assert.doesNotMatch(html, /data-data-choice="[^"]+" aria-pressed="true"/);
    assert.match(html, /role="status"/);
    assert.doesNotMatch(html, /data-studio-primary-for="prepare-data"|Training-ready data|Foreign dataset/);
    if (packetId === null) assert.match(html, /The requested preparation target is unavailable\./);
  }
});

test('W30B-L03: guided training uses the exact dataset and keeps one copy of every draft control', () => {
  const { game, exactId } = twoDatasets(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<StudioTaskActionsProvider value={actions}>
    <StudioTrainingSelectionProvider value={{ intentId: 3, packetId: exactId }}><LabPanel {...props(game)} /></StudioTrainingSelectionProvider>
  </StudioTaskActionsProvider>);
  assert.equal(selectedValue(html, 'training-data'), exactId);
  assert.match(html, /data-training-packet="selected-second-dataset"/);
  assert.match(html, /Second exact dataset needs preparation first/);
  assert.match(html, />Prepare this dataset<\/button>/);
  assert.match(html, /aria-pressed="true"[^>]*aria-label="Use a standard training recipe"/);
  assert.equal(developRoute(html), 'recipe');
  assert.equal((html.match(/aria-label="Use a standard training recipe"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /aria-label="Training view"/);
  assert.match(html, /<optgroup label="Conversation">/);
  assert.match(html, /<optgroup label="Documents">/);
  assert.doesNotMatch(html, /id="training-purpose"/, 'One grouped method selector replaces focus plus a filtered method selector.');
  assert.match(html, /role="tab"[^>]*>Compare plans<\/button>/);
  assert.doesNotMatch(html, /studio-training-experiments" hidden=""/);
  for (const id of ['training-recipe', 'training-base', 'training-data', 'training-profile']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, 'Retain one control: ' + id);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('W30B-L04: training never replaces a missing or foreign explicit dataset with starter data', () => {
  const { game } = twoDatasets();
  game.slices.data.packets['foreign-data'] = { ...structuredClone(CONTENT.starterData), id: 'foreign-data', name: 'Foreign dataset', companyId: 'another-company' };
  for (const packetId of ['missing-data', 'foreign-data', null]) {
    const html = renderToStaticMarkup(<StudioTaskActionsProvider value={actions}>
      <StudioTrainingSelectionProvider value={{ intentId: 4, packetId }}><LabPanel {...props(game)} /></StudioTrainingSelectionProvider>
    </StudioTaskActionsProvider>);
    assert.equal(selectedValue(html, 'training-data'), '');
    assert.match(html, /This dataset is unavailable. Choose another to continue/);
    assert.doesNotMatch(html, /data-training-packet=|>Prepare this dataset<\/button>|Foreign dataset/);
    const start = html.match(/<button\b[^>]*>Start training<\/button>/)?.[0];
    assert.ok(start && start.includes('disabled=""'), 'A missing dataset cannot produce a training commitment');
  }
});

test('W30B-L05: Classic separates improvement and foundation recipes while preserving its selected inputs', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const improvement = renderToStaticMarkup(<LabPanel {...props(game)} />);
  // A real training-plan handoff selects the foundation operation without a
  // Studio task wrapper or any change to the campaign. Both Classic modes keep
  // their guided recipes, alongside the separate custom-design approach.
  const foundation = renderToStaticMarkup(<StudioTrainingSelectionProvider value={{ intentId: 51, blueprint: {
    id: 'classic-foundation', name: 'Classic foundation plan', suiteId: 'basic-conversation-1',
    training: { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: 'medium-foundation' },
  } }}><LabPanel {...props(game)} /></StudioTrainingSelectionProvider>);
  const operationStates = startingPointStates;
  assert.deepEqual(operationStates(improvement), ['true', 'false']);
  assert.deepEqual(operationStates(foundation), ['false', 'true']);
  const recipes = (html: string) => html.match(/<select\b[^>]*id="training-recipe"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? '';
  assert.match(recipes(improvement), /value="compact-conversation-adaptation"/);
  assert.match(recipes(improvement), /value="behavior-reliability"/);
  assert.doesNotMatch(recipes(improvement), /value="(?:compact|medium|large)-foundation"/);
  for (const id of ['compact-foundation', 'medium-foundation', 'large-foundation']) assert.ok(recipes(foundation).includes('value="' + id + '"'));
  assert.doesNotMatch(recipes(foundation), /value="compact-conversation-adaptation"|value="behavior-reliability"/);
  assert.equal(selectedValue(foundation, 'training-recipe'), 'medium-foundation');
  assert.doesNotMatch(improvement, /id="training-architecture"/);
  assert.match(foundation, /id="training-architecture"/);
  assert.equal(selectedValue(improvement, 'training-base'), CONTENT.seedModel.id);
  assert.equal((improvement.match(/id="training-base"/g) ?? []).length, 1);
  assert.doesNotMatch(foundation, /id="training-base"/);
  assert.match(foundation, new RegExp(`Scores compared with <strong>${CONTENT.seedModel.name}</strong>`));
  for (const html of [improvement, foundation]) {
    assert.match(html, /aria-label="Use a standard training recipe"/); assert.match(html, /aria-label="Complete model builds"/); assert.match(html, /aria-label="Quick presets"/);
    assert.equal(selectedValue(html, 'training-data'), CONTENT.starterData.id);
    assert.equal((html.match(/id="training-data"/g) ?? []).length, 1);
    assert.equal((html.match(/data-studio-primary-for="train-model"/g) ?? []).length, 1);
    assert.match(html, /id="training-profile"/);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('W30B-L06: qualifying report handoff names the exact older candidate and report', () => {
  const game = advancedCompany(), report = qualifyingReport(game);
  for (const offer of Object.values(game.slices.products.offers)) {
    if (offer.companyId === game.playerCompanyId && offer.kind === 'basic-chat') delete game.slices.products.offers[offer.id];
  }
  const before = canonicalStateHash(game), html = reportHtml(game, report.modelId, report.id);
  const owned = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId);
  assert.notEqual(report.modelId, owned[owned.length - 1].id, 'This report belongs to an older candidate');
  assert.equal(selectedModelId(html), report.modelId);
  assert.ok(html.includes('data-launch-model="' + report.modelId + '"'));
  assert.ok(html.includes('data-launch-report="' + report.id + '"'));
  assert.match(html, />Review Basic Chat launch<\/button>/);
  assert.equal(canonicalStateHash(game), before);
});

test('W30B-L07: a nonqualifying exact report cannot borrow eligibility from another report on the same model', () => {
  const game = advancedCompany(), passing = qualifyingReport(game);
  const failing = { ...structuredClone(passing), id: 'exact-failing-report', basicChatEligible: false };
  game.slices.models.reports[failing.id] = failing;
  assert.equal(eligibleModel(game, passing.modelId, game.playerCompanyId, 'basic-chat'), true, 'Another report still qualifies this candidate');
  const html = reportHtml(game, failing.modelId, failing.id);
  assert.match(html, /Requirements not met/);
  assert.doesNotMatch(html, /data-launch-report=|>Review Basic Chat launch<\/button>|>Open Basic Chat<\/button>/);
});

test('W30B-L08: diagnostic evidence never becomes a capability handoff even if a passing flag or another report exists', () => {
  const game = advancedCompany(), passing = qualifyingReport(game);
  const diagnostic = { ...structuredClone(passing), id: 'exact-diagnostic-report', suiteId: 'behavior-cases-1' as const, basicChatEligible: true };
  game.slices.models.reports[diagnostic.id] = diagnostic;
  const html = reportHtml(game, diagnostic.modelId, diagnostic.id);
  assert.equal(selectedModelId(html), diagnostic.modelId);
  assert.match(html, /Capability report required/);
  assert.match(html, /This behavior cases report does not qualify a Basic Chat release; a capability report does\./);
  assert.doesNotMatch(html, /data-launch-report=/);
});

test('W30B-L09: policy admission remains a real gate after qualifying capability evidence', () => {
  const game = advancedCompany();
  const policyModel = Object.values(game.slices.models.versions).find(model => model.companyId === game.playerCompanyId && model.policy && model.status === 'evaluated');
  assert.ok(policyModel, 'The fixture has a policy-trained candidate');
  const passing = qualifyingReport(game);
  const capability = { ...structuredClone(passing), id: 'policy-capability-report', modelId: policyModel.id, basicChatEligible: true };
  game.slices.models.reports[capability.id] = capability;
  for (const report of Object.values(game.slices.models.reports)) {
    if (report.modelId === policyModel.id && report.policy) delete game.slices.models.reports[report.id];
  }
  assert.equal(eligibleModel(game, policyModel.id, game.playerCompanyId, 'basic-chat'), false);
  const html = reportHtml(game, policyModel.id, capability.id);
  assert.match(html, /needs its exact paid policy boundary report before commercial use/);
  assert.doesNotMatch(html, /data-launch-report=/);
});

test('W30B-L10: an existing Basic Chat product is opened rather than presented as another first launch', () => {
  const game = advancedCompany(), report = qualifyingReport(game);
  const html = reportHtml(game, report.modelId, report.id);
  assert.match(html, />Open Basic Chat<\/button>/);
  assert.match(html, /Open Basic Chat to check the model it currently uses/);
  assert.doesNotMatch(html, />Review Basic Chat launch<\/button>/);
});


test('Models opens the latest finished version from a saved company, and exposes continued training', () => {
  const game = advancedCompany();
  const ownedOutputs = Object.values(game.slices.models.trainingRuns)
    .filter(run => run.companyId === game.playerCompanyId && run.status === 'complete')
    .map(run => game.slices.models.versions[run.outputModelId]);
  const latestWeek = Math.max(...ownedOutputs.map(model => model.createdWeek ?? 0));
  assert.ok(latestWeek > 0);
  const html = renderModels(game, { continueTraining: noAction, actions: null });
  const selectedId = selectedModelId(html);
  assert.ok(ownedOutputs.some(model => model.id === selectedId && model.createdWeek === latestWeek));
  assert.match(html, /<details id="models-history" class="models-part-disclosure"><summary[^>]*><span>Version history<\/span>/);
  assert.match(html, />Continue training this model</);
});

test('training setup separates the starting scores from a usable forecast and identifies the next step', () => {
  const game = createInitialState(), before = canonicalStateHash(game), savedModel = structuredClone(game.slices.models.versions[CONTENT.seedModel.id]);
  const render = () => renderToStaticMarkup(<StudioTaskActionsProvider value={actions}><LabPanel {...props(game)} /></StudioTaskActionsProvider>);
  const fresh = render();
  // One form in six tabs, all mounted; the forecast beside it is their one shared reading.
  assert.deepEqual([...fresh.matchAll(/<section class="develop-form-section"[^>]*data-section="([a-z]+)"/g)].map(match => match[1]),
    ['plan', 'learning', 'architecture', 'system', 'mix', 'budget'], 'Every configuration section stays mounted.');
  assert.deepEqual([...fresh.matchAll(/role="tablist" aria-label="([^"]+)"/g)].map(match => match[1]), ['Develop a model', 'Model settings', 'Forecast']);
  assert.equal((fresh.match(/aria-label="Training forecast and requirements"/g) ?? []).length, 1);
  assert.equal((fresh.match(/data-studio-primary-for="train-model"/g) ?? []).length, 1);
  assert.equal(selectedValue(fresh, 'training-base'), CONTENT.seedModel.id);
  assert.equal(selectedValue(fresh, 'training-data'), CONTENT.starterData.id);
  // Before data is prepared the skills table shows the starting scores and no expected result.
  assert.deepEqual(skillReadings(fresh).map(row => [row[0], row[1], row[2]]), [
    ['Conversation', savedModel.capabilityBps.conversation / 100, '—'], ['Documents', savedModel.capabilityBps.documents / 100, '—'],
    ['Coding', savedModel.capabilityBps.coding / 100, '—'], ['Tool use', savedModel.capabilityBps.tools / 100, '—']]);
  assert.match(fresh, /Prepare this dataset/);
  assert.match(fresh.match(/<button\b[^>]*data-studio-primary-for="train-model"[^>]*>/)?.[0] ?? '', /disabled=""/);
  assert.equal(canonicalStateHash(game), before);
  const data = game.slices.data.packets[CONTENT.starterData.id];
  data.prepared = true;
  data.readyUnits = data.rawUnits;
  const preparedHash = canonicalStateHash(game), prepared = render();
  assert.match(prepared, /<th scope="col">Skill<\/th><th scope="col">Expected<\/th><th scope="col">Change<\/th><th scope="col">Limited by<\/th>/);
  const skillRows = skillReadings(prepared);
  assert.deepEqual(skillRows.map(row => [row[0], row[1]]), [
    ['Conversation', savedModel.capabilityBps.conversation / 100],
    ['Documents', savedModel.capabilityBps.documents / 100],
    ['Coding', savedModel.capabilityBps.coding / 100],
    ['Tool use', savedModel.capabilityBps.tools / 100],
  ], 'Every forecast row keeps its exact saved starting score beside its separate expected result and change.');
  assert.match(prepared, /class="develop-behaviour-item">Reliability <strong>\d/, 'Reliability stays in the behaviour reading.');
  assert.ok(skillRows.some(row => row[2] !== '—' && row[3] !== 'No change'),
    'Prepared data supplies a real expected improvement without changing the stored model.');
  assert.equal(selectedValue(prepared, 'training-base'), CONTENT.seedModel.id);
  assert.equal(selectedValue(prepared, 'training-data'), CONTENT.starterData.id);
  assert.deepEqual(game.slices.models.versions[CONTENT.seedModel.id], savedModel);
  assert.equal(canonicalStateHash(game), preparedHash, 'Viewing the live forecast does not train or queue a model.');
});

test('the training plan starts with a completed version, honors an explicit parent, and leaves an unavailable parent empty', () => {
  const game = advancedCompany();
  const render = (baseModelId?: string) => renderToStaticMarkup(<StudioTaskActionsProvider value={actions}>
    <StudioTrainingSelectionProvider value={baseModelId === undefined ? null : { intentId: 1, baseModelId }}>
      <LabPanel {...props(game)} />
    </StudioTrainingSelectionProvider>
  </StudioTaskActionsProvider>);
  const newest = selectedValue(render(), 'training-base');
  assert.ok(newest && newest !== CONTENT.seedModel.id);
  const run = game.slices.models.trainingRuns[game.slices.models.versions[newest].trainingRunId!];
  assert.equal(run.outputModelId, newest);
  assert.equal(selectedValue(render(CONTENT.seedModel.id), 'training-base'), CONTENT.seedModel.id);
  const missing = render('missing-parent');
  assert.equal(selectedValue(missing, 'training-base'), '');
  assert.match(missing, /This model is unavailable for further training/);
  assert.match(missing, /<button\b[^>]*disabled=""[^>]*>Start training<\/button>/);
});

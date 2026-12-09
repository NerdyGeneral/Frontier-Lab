import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { TRAINING_RECIPES } from '../src/content/wave2-lab';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand } from '../src/core/engine';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { getModelDesignForBase } from '../src/modules/model-design';
import type { ManualTrainingDraft } from '../src/persistence/model-workspace';
import { isManualTrainingDraft } from '../src/persistence/model-workspace';
import { LabPanel } from '../src/ui/lab-panels';
import { ModelDesigner, ModelDesignForecast } from '../src/ui/model-designer';
import { ModelWorkspaceProvider, type ModelWorkspace } from '../src/ui/model-workspace-context';
import { StudioTaskActionsProvider, StudioEntryTaskProvider, StudioTrainingSelectionProvider, type StudioTaskActions, type StudioTrainingSelection } from '../src/ui/studio-interaction-context';
import { TrainingGoalChoices } from '../src/ui/training-setup';
import { DevelopSectionTabs } from '../src/ui/develop-page';
import { elements, invoke } from './helpers/retained-training-ui';
import { retainedModule } from './helpers/retained-hooks';
import { developRoute, startingPointStates } from './helpers/develop-page';
import { createPlayerOnlyState } from './fixtures/player-only';

const noAction = () => assert.fail('Reading a training draft must not change the campaign or submit work.');
const actions: StudioTaskActions = { prepareData: noAction, evaluateModel: noAction, launchBasicChat: noAction, reviewResources: noAction, hireStaff: noAction, assignStaff: noAction };
function savedDraft(mode: 'foundation' | 'adaptation' = 'adaptation'): ManualTrainingDraft {
  return {
    recipeId: CONTENT.firstTraining.id, designRoute: 'custom', designDraft: { ...getModelDesignForBase(CONTENT.seedModel), mode,
      name: 'Retained training draft', computeBudgetCUw: 137 * U, dataMix: { conversation: 45, documents: 30, coding: 15, tools: 10, reasoning: 0, longContext: 0, multimodal: 0 } },
    baseId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, explicitPacket: true, extraPackets: [],
    profile: 'balanced', workspace: '', automated: false, asAdapter: false, retentionMode: 'none',
    replayChoice: { domain: 'coding', shareBps: 5000, packetIds: [] },
    curriculumChoice: { shareBps: 5000, tracks: [{ domain: 'documents', packetIds: [] }, { domain: 'coding', packetIds: [] }] },
    architecture: 'dense', teacherId: '', teacherDomain: 'conversation', trainingView: 'advanced', designOpen: true,
  };
}
const workspace = (manual: ManualTrainingDraft | null): ModelWorkspace => ({
  manual, delegated: null, blueprints: [], ready: true, epoch: 4, notice: '', persistent: true,
  setDraft: noAction, saveBlueprint: noAction, setDevelopmentGoal: noAction,
});
function renderLab(game: GameState, manual: ManualTrainingDraft | null = null, selection: StudioTrainingSelection | null = null) {
  return renderToStaticMarkup(<ModelWorkspaceProvider value={workspace(manual)}><StudioTaskActionsProvider value={actions}>
    <StudioEntryTaskProvider value="train-model"><StudioTrainingSelectionProvider value={selection}>
      <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </StudioTrainingSelectionProvider></StudioEntryTaskProvider>
  </StudioTaskActionsProvider></ModelWorkspaceProvider>);
}
const guidedFoundation: StudioTrainingSelection = { intentId: 9, blueprint: {
  id: 'guided-foundation', name: 'Guided foundation', suiteId: 'basic-conversation-1', training: {
    kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: 'compact-foundation',
  },
} };
const operationStates = startingPointStates;
function queue(game: GameState, payload: CommandPayload, id: string) {
  const result = submitCommand(game, payload, CONTENT, id); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function until(game: GameState, done: (game: GameState) => boolean, limit = 30) {
  for (let count = 0; !done(game) && count < limit; count++) {
    const next = advanceWeek(game); assert.ok(next.accepted, next.reason?.message); game = next.state;
  }
  assert.ok(done(game), 'Training fixture must complete actual scheduled work.'); return game;
}
let completedOrdinary: GameState | undefined;
function ordinaryLab() {
  if (completedOrdinary) return structuredClone(completedOrdinary);
  let game = createPlayerOnlyState();
  game = queue(game, { kind: 'prepare_data', packetId: CONTENT.starterData.id }, 'workspace-data');
  game = queue(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 }, 'workspace-compute');
  game = until(game, state => state.slices.data.packets[CONTENT.starterData.id].prepared);
  game = queue(game, { kind: 'assign_founder', allocations: { research: 0, ml: U, data: 0, infrastructure: 0, commercial: 0, hardware: 0 } }, 'workspace-ml');
  game = queue(game, { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: CONTENT.firstTraining.id }, 'workspace-first');
  completedOrdinary = until(game, state => !!state.slices.models.versions['model-workspace-first']);
  return structuredClone(completedOrdinary);
}

test('finishing an ordinary model keeps the next training visit guided instead of silently replacing its workflow', () => {
  const game = ordinaryLab(), before = canonicalStateHash(game);
  assert.ok(game.slices.models.versions['model-workspace-first'].trainingRunId);
  assert.equal(game.slices.models.versions['model-workspace-first'].modelDesign, undefined);
  const html = renderLab(game);
  assert.match(html, /id="training-recipe"/);
  assert.equal(developRoute(html), 'recipe', 'A standard recipe fills the five sections.');
  assert.deepEqual(operationStates(html), ['true', 'false']);
  assert.equal(canonicalStateHash(game), before);
});

test('restored foundation and adaptation drafts keep their operation and all hidden design values', () => {
  const game = ordinaryLab(), before = canonicalStateHash(game);
  for (const mode of ['foundation', 'adaptation'] as const) {
    const manual = savedDraft(mode), saved = JSON.stringify(manual);
    assert.ok(isManualTrainingDraft(manual), 'Existing browser draft format remains valid.');
    const html = renderLab(game, manual);
    assert.deepEqual(operationStates(html), mode === 'foundation' ? ['false', 'true'] : ['true', 'false']);
    assert.match(html, /value="Retained training draft"/);
    assert.match(html, /value="137"/);
    assert.match(html, /aria-valuetext="45 priority, 45% of training mix"/);
    assert.doesNotMatch(html, /aria-label="Custom training approach"/, 'Only the outer operation selector is shown.');
    assert.equal((html.match(/id="training-base"/g) ?? []).length, mode === 'foundation' ? 0 : 1);
    if (mode === 'foundation') assert.match(html, new RegExp(`Scores compared with <strong>${CONTENT.seedModel.name}</strong>`));
    assert.equal((html.match(/id="training-data"/g) ?? []).length, 1);
    assert.equal((html.match(/data-studio-primary-for="train-model"/g) ?? []).length, 1);
    assert.match(html, mode === 'foundation' ? /Start foundation training/ : /Start training/);
    assert.equal(JSON.stringify(manual), saved);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('new foundations default to a score comparison with the scenario model and preserve an old exact comparison', () => {
  const game = ordinaryLab(), existing = game.slices.models.versions['model-workspace-first'];
  const fresh = renderLab(game, null, { intentId: 10, eraSized: 2 });
  assert.doesNotMatch(fresh, /id="training-base"/);
  assert.match(fresh, new RegExp(`Scores compared with <strong>${CONTENT.seedModel.name}</strong>`));
  const retained = renderLab(game, { ...savedDraft('foundation'), baseId: existing.id });
  assert.match(retained, new RegExp(`Scores compared with <strong>${existing.name}</strong>`));
  assert.doesNotMatch(retained, /Include data from the parent run|The parent run used the same data source/);
  const transfer = savedDraft('foundation');
  transfer.designDraft!.architecture.transferFromModelId = existing.id;
  const withTransfer = renderLab(game, transfer);
  assert.match(withTransfer, new RegExp(`Transfer source <strong>${existing.name}</strong>`));
  assert.match(withTransfer, new RegExp(`Scores compared with <strong>${CONTENT.seedModel.name}</strong>`));
});

test('an archived comparison model cannot block a new foundation or substitute for an adaptation input', () => {
  let game = ordinaryLab();
  const existing = game.slices.models.versions['model-workspace-first'];
  game = queue(game, { kind: 'set_models_archived', modelIds: [CONTENT.seedModel.id, existing.id], archived: true }, 'workspace-archive-models');
  game = until(game, state => !!state.slices.models.versions[existing.id].archived);
  const fresh = renderLab(game, null, guidedFoundation);
  assert.doesNotMatch(fresh, /id="training-base"|Restore the archived model/);
  assert.match(fresh, new RegExp(`Scores compared with <strong>${CONTENT.seedModel.name}</strong>`));
  const adaptation = renderLab(game, { ...savedDraft(), baseId: existing.id });
  assert.match(adaptation, new RegExp(`${existing.name} · unavailable`));
  assert.match(adaptation, /Restore the archived model/);
  const order = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id };
  assert.match(previewCommand(game, order).reason?.message ?? '', /Restore the archived model/);
  const foundation = previewCommand(game, { ...order, recipeId: 'compact-foundation' });
  assert.doesNotMatch(foundation.reason?.message ?? '', /Restore the archived model/);
});

test('an explicit continue-training intent overrides a saved foundation draft and selects the exact ordinary parent', () => {
  const game = ordinaryLab(), parent = game.slices.models.versions['model-workspace-first'];
  const html = renderLab(game, savedDraft('foundation'), { intentId: 12, baseModelId: parent.id });
  assert.deepEqual(operationStates(html), ['true', 'false']);
  assert.match(html, new RegExp('value="' + parent.id + '" selected=""'));
  assert.match(html, /id="training-recipe"/);
  assert.equal(developRoute(html), 'recipe', 'A standard recipe fills the five sections.');
  assert.doesNotMatch(html, /Start foundation training/);
});

test('the Develop page shows settings beside the forecast with one row of tabs each, every section mounted and no view menus', () => {
  const game = ordinaryLab(), manual = savedDraft('foundation'), spec = manual.designDraft!;
  const html = renderLab(game, manual);
  const tablists = (markup: string) => [...markup.matchAll(/role="tablist" aria-label="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(tablists(html), ['Develop a model', 'Model settings', 'Forecast'], 'One row of tabs for the page, one for the settings and one for the forecast.');
  const sections = [...html.matchAll(/<section class="develop-form-section"[^>]*data-section="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(sections, ['plan', 'learning', 'architecture', 'system', 'mix', 'budget']);
  assert.equal((html.match(/<section class="develop-form-section"[^>]*hidden=""/g) ?? []).length, 5, 'One settings tab shows at a time; the others stay mounted.');
  assert.doesNotMatch(html, /class="develop-jump"/);
  assert.match(html, /<aside class="develop-summary"/);
  assert.match(html, /role="tab"[^>]*>Compare plans<\/button>/);
  assert.match(html, /role="tab"[^>]*>Training runs<\/button>/);
  const designer = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={spec} onChange={noAction} canAct showForecast={false} />);
  assert.deepEqual(tablists(designer), ['Model settings']);
  assert.deepEqual([...designer.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map(match => match[1]), ['Plan', 'Learning', 'Architecture', 'AI system', 'Data mix', 'Budget']);
  assert.doesNotMatch(designer, /-detail-view"|aria-label="(?:Learning|Skill forecast|Designer) view"/);
  const forecast = renderToStaticMarkup(<ModelDesignForecast game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={spec} />);
  assert.deepEqual(tablists(forecast), ['Forecast']);
  assert.deepEqual([...forecast.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map(match => match[1]), ['Skills', 'Cost and time', 'Behaviour']);
  assert.doesNotMatch(forecast, /<select/);
  assert.match(forecast, /class="mdc-view-switch"[\s\S]*class="mdc-bars"/, 'The skills tab opens on the bar graph.');
  assert.match(forecast, /training memory/);
  assert.match(forecast, /Reliability and responses/);
  const blocked = renderToStaticMarkup(<ModelDesignForecast game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={{ ...spec, sparsityBps: 5000 }} />);
  assert.match(blocked.split('role="tablist"')[0], /Before this run can start/,
    'A blocking research requirement stays above the forecast tabs.');
});

test('guided goals cannot change the selected operation into foundation training implicitly', () => {
  const game = createPlayerOnlyState(), first = TRAINING_RECIPES.find(recipe => recipe.id === CONTENT.firstTraining.id)!;
  const improvements = renderToStaticMarkup(<TrainingGoalChoices game={game} recipe={first} canAct onChange={noAction} foundation={false} />);
  assert.doesNotMatch(improvements, /Build a foundation/);
  assert.match(improvements, /Conversation/);
  const foundation = TRAINING_RECIPES.find(recipe => recipe.kind === 'foundation')!;
  const foundations = renderToStaticMarkup(<TrainingGoalChoices game={game} recipe={foundation} canAct onChange={noAction} foundation />);
  assert.match(foundations, /Build a foundation/);
  assert.doesNotMatch(foundations, /Conversation|Learn from a teacher/);
});

test('read-only model designs keep the tabs and detail switch usable while every editable input remains disabled', () => {
  const game = ordinaryLab(), spec = savedDraft('foundation').designDraft!;
  const html = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]}
    value={spec} onChange={noAction} canAct={false} showForecast={false} />);
  const fieldsets: boolean[] = [];
  let inputs = 0, switches = 0;
  for (const [tag] of html.matchAll(/<\/?fieldset\b[^>]*>|<(?:button|input|select)\b[^>]*>/g)) {
    if (tag.startsWith('</fieldset')) { fieldsets.pop(); continue; }
    if (tag.startsWith('<fieldset')) { fieldsets.push(/\sdisabled(?:[=>\s])/.test(tag)); continue; }
    const disabled = fieldsets.some(Boolean) || /\sdisabled(?:[=>\s])/.test(tag);
    if (/role="switch"/.test(tag)) {
      switches++; assert.equal(disabled, false, 'Showing advanced settings is a view preference, not an edit.');
    } else if (/^<(?:input|select)\b/.test(tag)) {
      inputs++; assert.equal(disabled, true, 'Read-only players cannot edit the model.');
    }
  }
  assert.equal(switches, 1);
  const tabs = html.match(/<button[^>]*role="tab"[^>]*>/g) ?? [];
  assert.equal(tabs.length, 6);
  assert.ok(tabs.every(tab => !/\sdisabled(?:[=>\s])/.test(tab)) && html.indexOf('role="tablist"') < html.indexOf('<fieldset'), 'Observers can open every tab.');
  assert.ok(inputs >= 10, 'The disabled checks include name, architecture, priorities, and compute budget.');
});

test('a settings tab opens its section without changing draft values, by click or arrow key', () => {
  const manual = savedDraft(), before = JSON.stringify(manual), chosen: string[] = [], focused: string[] = [];
  const row = DevelopSectionTabs({ formId: 'form', value: 'learning', onChange: section => chosen.push(section) });
  // The row keeps its open tab in view with a ref and an effect, so it renders with retained hook slots.
  const tabs = elements(retainedModule('develop-page').render('DevelopTabs', row.props)).filter(element => element.props.role === 'tab');
  assert.deepEqual(tabs.map(tab => tab.props.children), ['Plan', 'Learning', 'Architecture', 'AI system', 'Data mix', 'Budget']);
  assert.deepEqual(tabs.map(tab => tab.props['aria-selected']), [false, true, false, false, false, false]);
  assert.deepEqual(tabs.map(tab => tab.props['aria-controls']), ['form-section-plan', 'form-section-learning', 'form-section-architecture', 'form-section-system', 'form-section-mix', 'form-section-budget']);
  assert.deepEqual(tabs.map(tab => tab.props.tabIndex), [-1, 0, -1, -1, -1, -1], 'Tab moves past the row; arrow keys move along it.');
  const previous = globalThis.document;
  Object.assign(globalThis, { document: { getElementById: (id: string) => ({ focus: () => focused.push(id) }) } });
  try {
    for (const tab of tabs) invoke(tab.props.onClick);
    const key = (index: number, name: string) => { let prevented = false; invoke(tabs[index].props.onKeyDown, { key: name, preventDefault: () => { prevented = true; } }); return prevented; };
    assert.ok(key(1, 'ArrowRight')); assert.ok(key(0, 'ArrowLeft')); assert.ok(key(3, 'Home')); assert.ok(key(3, 'End'));
    assert.equal(key(1, 'a'), false, 'Other keys are left alone.');
  } finally { Object.assign(globalThis, { document: previous }); }
  assert.deepEqual(chosen, ['plan', 'learning', 'architecture', 'system', 'mix', 'budget', 'architecture', 'budget', 'plan', 'budget']);
  assert.deepEqual(focused, ['form-tab-architecture', 'form-tab-budget', 'form-tab-plan', 'form-tab-budget'], 'An arrow key moves focus to the tab it opens.');
  assert.equal(JSON.stringify(manual), before);
});

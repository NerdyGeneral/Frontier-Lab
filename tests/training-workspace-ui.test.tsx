import assert from 'node:assert/strict';
import test from 'node:test';
import { Children, isValidElement, type KeyboardEvent } from 'react';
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
import { TrainingGoalChoices, TrainingWorkspaceTabs, type TrainingWorkspacePage } from '../src/ui/training-setup';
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
function operationStates(html: string) {
  const group = html.match(/aria-label="Model development goal"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(group);
  return [...group.matchAll(/<button\b[^>]*aria-pressed="(true|false)"/g)].map(match => match[1]);
}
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
  assert.doesNotMatch(html, /class="model-designer"/);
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
  assert.doesNotMatch(html, /class="model-designer"/);
  assert.doesNotMatch(html, /Start foundation training/);
});

test('the compact workspaces expose one visible panel per tab group with unique mounted controls and forecast data', () => {
  const game = ordinaryLab(), manual = savedDraft('foundation'), spec = manual.designDraft!;
  const html = renderLab(game, manual);
  const outer = [...html.matchAll(/<button\b[^>]*role="tab"[^>]*aria-controls="([^"]+-panel-(?:training|data|plans))"[^>]*>/g)];
  assert.equal(outer.length, 3);
  for (const tab of outer) {
    const panel = [...html.matchAll(/<(?:div|section)\b[^>]*role="tabpanel"[^>]*>/g)].find(match => match[0].includes('id="' + tab[1] + '"'))?.[0];
    assert.ok(panel, 'Every training tab has a mounted panel.');
    assert.equal(/hidden=""/.test(panel), !tab[1].endsWith('-training'));
  }
  const designer = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={spec} onChange={noAction} canAct showForecast={false} />);
  assert.equal((designer.match(/role="tabpanel"/g) ?? []).length, 5);
  assert.equal((designer.match(/role="tabpanel"[^>]*hidden=""/g) ?? []).length, 4);
  assert.doesNotMatch(designer, /<details/);
  const forecast = renderToStaticMarkup(<ModelDesignForecast game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={spec} />);
  assert.equal((forecast.match(/role="tabpanel"/g) ?? []).length, 3);
  assert.equal((forecast.match(/role="tabpanel"[^>]*hidden=""/g) ?? []).length, 2);
  assert.match(forecast, /Training memory/);
  assert.match(forecast, /Reliability and responses/);
  const blocked = renderToStaticMarkup(<ModelDesignForecast game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={{ ...spec, sparsityBps: 5000 }} />);
  assert.match(blocked.split('role="tablist"')[0], /Before this run can start/,
    'A blocking research requirement stays visible before the selectable forecast panels.');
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

test('read-only model designs keep section navigation enabled while every editable input remains disabled', () => {
  const game = ordinaryLab(), spec = savedDraft('foundation').designDraft!;
  const html = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]}
    value={spec} onChange={noAction} canAct={false} showForecast={false} />);
  const fieldsets: boolean[] = [];
  let tabs = 0, inputs = 0;
  for (const [tag] of html.matchAll(/<\/?fieldset\b[^>]*>|<(?:button|input|select)\b[^>]*>/g)) {
    if (tag.startsWith('</fieldset')) { fieldsets.pop(); continue; }
    if (tag.startsWith('<fieldset')) { fieldsets.push(/\sdisabled(?:[=>\s])/.test(tag)); continue; }
    const disabled = fieldsets.some(Boolean) || /\sdisabled(?:[=>\s])/.test(tag);
    if (/role="tab"/.test(tag)) {
      tabs++; assert.equal(disabled, false, 'Read-only players can still inspect every design section.');
    } else if (/^<select\b/.test(tag) && /-detail-view"/.test(tag)) {
      assert.equal(disabled, false, 'Observers can inspect each architecture section without editing it.');
    } else if (/^<(?:input|select)\b/.test(tag)) {
      inputs++; assert.equal(disabled, true, 'Navigation must not unlock model editing.');
    }
  }
  assert.equal(tabs, 5);
  assert.ok(inputs >= 10, 'The disabled checks include name, architecture, priorities, and compute budget.');
});

test('training section keyboard navigation moves focus and selection without changing draft values', () => {
  const manual = savedDraft(), before = JSON.stringify(manual), selected: TrainingWorkspacePage[] = [], focused: number[] = [];
  const element = TrainingWorkspaceTabs({ id: 'workspace', value: 'training', history: false, onChange: value => selected.push(value) });
  const buttons = Children.toArray(element.props.children);
  assert.equal(buttons.length, 3);
  const first = buttons[0];
  assert.ok(isValidElement<{ onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void }>(first));
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
    let prevented = false;
    first.props.onKeyDown({ key, preventDefault: () => { prevented = true; }, currentTarget: { parentElement: {
      querySelectorAll: () => [0, 1, 2].map(index => ({ focus: () => focused.push(index) })),
    } } } as unknown as KeyboardEvent<HTMLButtonElement>);
    assert.ok(prevented);
  }
  assert.deepEqual(selected, ['plans', 'data', 'training', 'plans']);
  assert.deepEqual(focused, [2, 1, 0, 2]);
  assert.equal(JSON.stringify(manual), before);
});

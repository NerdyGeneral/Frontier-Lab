import assert from 'node:assert/strict';
import test from 'node:test';
import { Children, isValidElement, type MouseEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { SYNTHETIC_RULES } from '../src/content/wave26-synthetic';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { formatUnits } from '../src/core/index';
import type * as React from 'react';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { getModelDesignForBase } from '../src/modules/model-design';
import { getTrainingPreview } from '../src/modules/lab-planner';
import { advanceWeek, previewCommand, submitCommand } from '../src/core/engine';
import { LabPanel } from '../src/ui/lab-panels';
import { DevelopmentPlansPanel } from '../src/ui/development-plans-panel';
import { ModelDesigner, ModelDesignResearchRequirement } from '../src/ui/model-designer';
import { retainedTrainingUi, find, invoke } from './helpers/retained-training-ui';
import { forecastSkill, getComputeBenefitHint, getDesignCandidateForecast, humanizeDesignRequirement, rememberModelDesign } from '../src/ui/model-design-insights';
import { MODEL_DESIGN_PURPOSES, applyModelDesignPurpose } from '../src/ui/model-design-draft';
import { StudioResearchDesignerShortcut, StudioResearchTree } from '../src/ui/studio-research-tree';
import { StudioDevelopmentSelectionProvider, StudioTaskActionsProvider, StudioTrainingSelectionProvider, type StudioTaskActions } from '../src/ui/studio-interaction-context';
import { ModelWorkspaceProvider, type ModelWorkspace } from '../src/ui/model-workspace-context';
import type { ManualTrainingDraft, ModelBlueprint } from '../src/persistence/model-workspace';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { getSyntheticFixture } from './fixtures/wave26-synthetic';
import { buildDevelopmentTrainingOrder } from '../src/ui/development-plan-draft';
import { createPlayerOnlyState } from './fixtures/player-only';
import { developRoute } from './helpers/develop-page';

const noAction = () => assert.fail('Rendering and comparing must not queue a command.');
/** Capture each candidate in Compare plans (the page’s one comparison) and render the table. */
function comparePlans(game: ReturnType<typeof createInitialState>, candidates: { spec: ModelDesignSpec; baseModelId: string; packetIds: string[] }[]) {
  const ui = retainedTrainingUi(game);
  let output: unknown;
  for (const candidate of candidates) {
    const choices = { baseModelId: candidate.baseModelId, packetId: candidate.packetIds[0], packetIds: candidate.packetIds,
      recipeId: candidate.spec.mode === 'foundation' ? 'custom-model-foundation' : 'custom-model-adaptation', modelDesign: candidate.spec };
    output = ui.render('training-experiments-panel', 'TrainingExperimentsPanel', 'compare', { choices, onUse: noAction });
    invoke(find(output, element => element.type === 'button' && element.props.children === 'Add current plan').props.onClick);
    output = ui.render('training-experiments-panel', 'TrainingExperimentsPanel', 'compare', { choices, onUse: noAction });
  }
  return renderToStaticMarkup(output as React.ReactElement);
}
const textOnly = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const actions: StudioTaskActions = { prepareData: noAction, evaluateModel: noAction, launchBasicChat: noAction,
  reviewResources: noAction, hireStaff: noAction, assignStaff: noAction, openResearch: noAction };
const savedManual = (packetId: string): ManualTrainingDraft => ({
  recipeId: CONTENT.firstTraining.id, designRoute: 'custom', designDraft: { ...getModelDesignForBase(CONTENT.seedModel), name: 'Saved analyst from browser', computeBudgetCUw: 137 * U,
    dataMix: { conversation: 5, documents: 15, coding: 10, tools: 0, reasoning: 60, longContext: 10, multimodal: 0 } },
  baseId: CONTENT.seedModel.id, packetId, explicitPacket: true, extraPackets: [], profile: 'reference', workspace: '', automated: false,
  asAdapter: false, retentionMode: 'none', replayChoice: { domain: 'coding', shareBps: 5000, packetIds: [] },
  curriculumChoice: { shareBps: 5000, tracks: [{ domain: 'documents', packetIds: [] }, { domain: 'coding', packetIds: [] }] },
  architecture: 'dense', teacherId: '', teacherDomain: 'conversation', trainingView: 'guided', designOpen: false,
});
const storedWorkspace = (manual: ManualTrainingDraft, ready = true): ModelWorkspace => ({ manual, delegated: null, blueprints: [], ready,
  epoch: 17, notice: '', persistent: true, setDraft: noAction, saveBlueprint: noAction, setDevelopmentGoal: noAction });

test('the research shortcut uses the custom intent, and a fresh lab opens the actual custom form', () => {
  let opened = 0;
  const button = StudioResearchDesignerShortcut({ onOpenDesigner: () => { opened++; }, onOpenPanel: noAction });
  button.props.onClick();
  assert.equal(opened, 1, 'The shortcut must not fall back to the guided panel destination.');
  const game = createInitialState();
  const html = renderToStaticMarkup(<StudioTrainingSelectionProvider value={{ intentId: 91, designer: 'custom' }}>
    <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
  </StudioTrainingSelectionProvider>);
  assert.equal(developRoute(html), 'custom');
  assert.doesNotMatch(html, /role="tabpanel"|hidden=""><section class="develop-form-section"/, 'Opening the designer must reveal its controls.');
  assert.match(html, /<h3 id="[^"]+-section-learning-title"/);
  assert.doesNotMatch(html, /id="training-recipe"/, 'The standard recipe rows give way to the custom rows.');
  assert.equal((html.match(/aria-label="Training forecast and requirements"/g) ?? []).length, 1,
    'The retained training form has one live forecast and command owner.');
  assert.equal((html.match(/data-studio-primary-for="train-model"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /aria-label="Current decision summary"/,
    'The compact workspace does not duplicate the forecast in a second sticky summary.');
  assert.equal((html.match(/id="training-base"/g) ?? []).length, 1);
  assert.equal((html.match(/id="training-data"/g) ?? []).length, 1);
});

test('legacy automatic-custom drafts restore the exact saved design as the active training route', () => {
  const game = createInitialState();
  const manual = { ...savedManual(CONTENT.starterData.id), designRoute: null };
  const before = JSON.stringify(manual);
  const html = renderToStaticMarkup(<ModelWorkspaceProvider value={storedWorkspace(manual)}>
    <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
  </ModelWorkspaceProvider>);
  assert.equal(developRoute(html), 'custom');
  assert.doesNotMatch(html, /id="training-recipe"/);
  assert.match(html, /value="Saved analyst from browser"/);
  assert.match(html, /value="137"/);
  assert.match(html, /aria-valuetext="60 priority, 60% of training mix"/);
  assert.equal(JSON.stringify(manual), before);
});

test('a research intent applies after durable restoration and preserves the saved name, priorities and budget', () => {
  const game = createInitialState(), manual = savedManual(CONTENT.starterData.id);
  const render = (ready: boolean) => renderToStaticMarkup(<ModelWorkspaceProvider value={storedWorkspace(manual, ready)}>
    <StudioTrainingSelectionProvider value={{ intentId: 22, designResearchId: 'M1' }}>
      <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </StudioTrainingSelectionProvider>
  </ModelWorkspaceProvider>);
  const waiting = render(false);
  assert.notEqual(developRoute(waiting), 'custom', 'An intent waits while browser draft restoration is pending.');
  const restored = render(true);
  assert.match(restored, /value="Saved analyst from browser"/);
  assert.match(restored, /aria-label="Grouped-query[^>]*aria-pressed="true"|aria-pressed="true"[^>]*aria-label="Grouped-query/);
  assert.match(restored, /value="137"/);
  assert.match(restored, /aria-valuetext="60 priority, 60% of training mix"/);
});

test('a requested dataset wins after browser restoration instead of being consumed and overwritten', () => {
  const { state: game, packetId } = getCustomizationReadyFixture();
  const other = Object.values(game.slices.data.packets).find(packet => packet.prepared && packet.id !== packetId && (packet.companyId ?? game.playerCompanyId) === game.playerCompanyId);
  assert.ok(other);
  const html = renderToStaticMarkup(<ModelWorkspaceProvider value={storedWorkspace(savedManual(other.id))}>
    <StudioTrainingSelectionProvider value={{ intentId: 23, packetId }}>
      <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </StudioTrainingSelectionProvider>
  </ModelWorkspaceProvider>);
  const data = html.match(/<select id="training-data"[^>]*>([\s\S]*?)<\/select>/)?.[1];
  assert.ok(data);
  const selected = [...data.matchAll(/<option([^>]*)>/g)].find(match => match[1].includes('selected=""'))?.[1];
  assert.ok(selected?.includes(`value="${packetId}"`), 'The explicit navigation data selection wins over the older stored draft.');
  assert.match(html, /value="Saved analyst from browser"/);
});

test('delegated handoffs wait for restoration and then keep the incoming exact design above the older plan', () => {
  const game = createInitialState(), manual = savedManual(CONTENT.starterData.id);
  const blueprint: ModelBlueprint = { id: 'incoming-design', name: 'Incoming delegated project', training: { kind: 'start_training',
    baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, packetIds: [CONTENT.starterData.id], recipeId: 'custom-model-adaptation',
    modelDesign: { ...manual.designDraft!, name: 'Incoming exact candidate' } }, suiteId: 'advanced-capabilities-1' };
  const render = (ready: boolean) => renderToStaticMarkup(<ModelWorkspaceProvider value={{ ...storedWorkspace(manual, ready), delegated: {
    name: 'Old stored project', baseId: CONTENT.seedModel.id, selected: [CONTENT.starterData.id], method: CONTENT.firstTraining.id,
    profile: 'stable', teacherId: '', teacherDomain: 'conversation', design: getModelDesignForBase(CONTENT.seedModel),
    suiteId: 'basic-conversation-1', budget: '6789', reserve: '1234', duration: '47', importedTraining: null,
  } }}><StudioDevelopmentSelectionProvider value={{ intentId: 24, blueprint }}>
    <DevelopmentPlansPanel game={game} canAct onQueue={noAction} />
  </StudioDevelopmentSelectionProvider></ModelWorkspaceProvider>);
  assert.doesNotMatch(render(false), /Training design from workbench|Incoming exact candidate/);
  const html = render(true);
  assert.match(html, /aria-label="Training design from workbench"/);
  assert.match(html, /Incoming exact candidate/);
  assert.match(html, /value="Incoming delegated project"/);
  for (const limit of ['6789', '1234', '47']) assert.ok(html.includes(`value="${limit}"`), 'Incoming design retains restored project limits.');
  assert.doesNotMatch(html, /value="Old stored project"/);
});

test('an audited synthetic order stays admissible across manual and delegated forms without leaking old profile or checkpoint settings', () => {
  const fixture = getSyntheticFixture(), game = fixture.accepted;
  const before = canonicalStateHash(game), base = game.slices.models.versions[CONTENT.seedModel.id];
  const training = buildDevelopmentTrainingOrder({ base, packetIds: [fixture.packetId], method: SYNTHETIC_RULES.recipeId,
    profile: 'ambitious', design: getModelDesignForBase(base), teacherModelId: fixture.teacherModelId, teacherDomain: 'documents' })!;
  assert.ok(previewCommand(game, training).accepted);
  assert.equal(previewCommand(game, { ...training, profile: 'ambitious', automatedCheckpoints: true }).accepted, false,
    'The fixture exercises the actual fixed-curriculum restriction.');
  const stale = { ...savedManual(fixture.packetId), recipeId: SYNTHETIC_RULES.recipeId, designRoute: 'methods' as const,
    profile: 'ambitious' as const, automated: true };
  const manual = renderToStaticMarkup(<ModelWorkspaceProvider value={storedWorkspace(stale)}>
    <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
  </ModelWorkspaceProvider>);
  const primary = (html: string, key: string) => [...html.matchAll(/<button\b[^>]*>/g)].find(match => match[0].includes(`data-studio-primary-for="${key}"`))?.[0];
  const initialAction = primary(manual, 'train-model');
  assert.ok(initialAction);
  assert.doesNotMatch(initialAction, /disabled=""|data-studio-blocked-reason=/, 'The manual payload passes its ordinary quote despite older stored method controls.');
  assert.doesNotMatch(manual, /id="training-profile"|>Automated checkpoints /);
  const blueprint: ModelBlueprint = { id: 'audited-order', name: 'Audited targeted curriculum', training, suiteId: 'basic-conversation-1' };
  const delegated = renderToStaticMarkup(<StudioDevelopmentSelectionProvider value={{ intentId: 31, blueprint }}>
    <DevelopmentPlansPanel game={game} canAct onQueue={noAction} />
  </StudioDevelopmentSelectionProvider>);
  assert.match(delegated, /Training design from workbench/);
  const delegatedAction = primary(delegated, 'development-plan');
  assert.ok(delegatedAction);
  assert.doesNotMatch(delegatedAction, /disabled=""|data-studio-blocked-reason=/);
  const returned = renderToStaticMarkup(<StudioTrainingSelectionProvider value={{ intentId: 32, blueprint }}>
    <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
  </StudioTrainingSelectionProvider>);
  const finalAction = primary(returned, 'train-model');
  assert.ok(finalAction);
  assert.doesNotMatch(finalAction, /disabled=""|data-studio-blocked-reason=/, 'Returning to the manual workbench does not add a forbidden profile.');
  assert.doesNotMatch(returned, /id="training-profile"|>Automated checkpoints /);
  assert.equal(canonicalStateHash(game), before);
});

test('manual handoffs and restored drafts retain raw secondary datasets and require their preparation', () => {
  let game = createPlayerOnlyState();
  for (const [index, payload] of [
    { kind: 'prepare_data' as const, packetId: CONTENT.starterData.id },
    { kind: 'buy_data' as const, catalogId: 'specialist-coding-1' },
    { kind: 'buy_data' as const, catalogId: 'specialist-documents-1' },
  ].entries()) {
    const queued = submitCommand(game, payload, CONTENT, 'handoff-data-' + index);
    assert.ok(queued.accepted, queued.reason?.message); game = queued.state;
  }
  for (let week = 0; week < 12 && !game.slices.data.packets[CONTENT.starterData.id].prepared; week++) {
    const next = advanceWeek(game); assert.ok(next.accepted, next.reason?.message); game = next.state;
  }
  assert.equal(game.slices.data.packets[CONTENT.starterData.id].prepared, true);
  const extras = ['specialist-documents-1', 'specialist-coding-1'].map(catalogId => {
    const packet = Object.values(game.slices.data.packets).find(item => item.id.endsWith(catalogId));
    assert.ok(packet); assert.equal(packet.prepared, false); return packet;
  });
  const training = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id,
    packetIds: [CONTENT.starterData.id, ...extras.map(packet => packet.id)], recipeId: CONTENT.firstTraining.id, profile: 'balanced' as const };
  const blueprint: ModelBlueprint = { id: 'raw-extra-handoff', name: 'Full data mix', training, suiteId: 'basic-conversation-1' };
  const saved: ManualTrainingDraft = { ...savedManual(CONTENT.starterData.id), designRoute: 'methods', designDraft: null,
    extraPackets: extras.map(packet => packet.id), profile: 'balanced' };
  const before = canonicalStateHash(game);
  const render = (restore: boolean) => renderToStaticMarkup(<StudioTaskActionsProvider value={actions}>
    {restore ? <ModelWorkspaceProvider value={storedWorkspace(saved)}>
      <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </ModelWorkspaceProvider> : <StudioTrainingSelectionProvider value={{ intentId: 90, blueprint }}>
      <LabPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </StudioTrainingSelectionProvider>}
  </StudioTaskActionsProvider>);
  for (const restore of [false, true]) {
    const html = render(restore);
    const additional = html.match(/aria-label="Additional training datasets"([\s\S]*?)<\/section>/)?.[1];
    assert.ok(additional, 'The raw secondary selections remain visible after handoff and reload.');
    assert.match(additional, /2 selected/);
    for (const packet of extras) {
      const choice = [...additional.matchAll(/<input\b[^>]*>/g)].find(match => match[0].includes(`value="${packet.id}"`))?.[0];
      assert.ok(choice); assert.match(choice, /checked=""/);
      assert.ok(additional.includes('Prepare ' + packet.name), 'The exact raw dataset has a preparation action.');
    }
    const primary = [...html.matchAll(/<button\b[^>]*>/g)].find(match => match[0].includes('data-studio-primary-for="train-model"'))?.[0];
    assert.ok(primary); assert.match(primary, /disabled=""/);
    assert.match(primary, /fully prepare every selected dataset/,
      'A raw secondary source must block manual training, even when the primary source is ready.');
  }
  assert.equal(canonicalStateHash(game), before, 'Opening either form does not prepare data or submit work.');
});

test('research requirements route the exact invention and explain named prerequisites without raw IDs', () => {
  const game = createInitialState(), opened: string[] = [];
  const requirement = ModelDesignResearchRequirement({ game, id: 'M6', onOpenResearch: id => opened.push(id) });
  const link = Children.toArray(requirement.props.children)[0];
  assert.ok(isValidElement<{ href: string; onClick: (event: MouseEvent<HTMLAnchorElement>) => void }>(link));
  assert.equal(link.props.href, '#research-method-M6', 'A unique hash bypasses ordinary panel-link capture.');
  let prevented = false;
  link.props.onClick({ preventDefault: () => { prevented = true; } } as MouseEvent<HTMLAnchorElement>);
  assert.equal(prevented, true);
  assert.deepEqual(opened, ['M6']);
  const labels = textOnly(renderToStaticMarkup(requirement));
  assert.match(labels, /8-bit weights/);
  assert.match(labels, /First:/);
  for (const id of CONTENT.research.find(item => item.id === 'M6')!.requires) assert.ok(labels.includes(CONTENT.research.find(item => item.id === id)!.name));
  assert.doesNotMatch(labels, /\b(?:M6|R7|D5)\b/);

  const spec = applyModelDesignPurpose({ ...getModelDesignForBase(CONTENT.seedModel), mode: 'foundation' }, MODEL_DESIGN_PURPOSES.find(item => item.id === 'support')!, CONTENT.seedModel);
  const html = renderToStaticMarkup(<StudioTaskActionsProvider value={actions}>
    <ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[]} value={spec} onChange={noAction} canAct />
  </StudioTaskActionsProvider>);
  assert.match(html, /href="#research-method-M/);
  assert.match(html, /Research needed for this design/);
  assert.doesNotMatch(textOnly(html), /Requires M\d|Research needed: M\d|M1, M/);
  assert.equal(humanizeDesignRequirement('Research M1, M10 and M12 first.'), 'Research Grouped-query attention, Grounded curriculum and Careful responses first.');
});

test('research offers one programs destination while keeping all discovery methods inspectable', () => {
  const game = createInitialState();
  const html = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} onOpenDesigner={noAction} />);
  assert.match(html, /title="Programs develop architecture potential or test systems against harder workloads/);
  assert.match(html, /aria-label="Open research programs"/);
  assert.doesNotMatch(html, /research-tree-architecture-program|Fund architecture level/);
  for (const id of ['M1', 'M6', 'M13']) {
    const selected = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} selection={{ intentId: 1, researchId: id }} />);
    assert.ok(selected.includes(`data-research-method="${id}"`));
  }
  assert.doesNotMatch(html, /class="research-tree-open-method"/);
  const decision = html.split('class="research-decision-action"')[1];
  assert.equal((decision.match(/data-studio-review="start_research"/g) ?? []).length, 1, 'Discovery inspection and its exact quoted action share one owner.');
  assert.match(decision, /data-studio-action-flow="direct"/);
  assert.doesNotMatch(textOnly(html), /Research M\d/);
});

test('undo and pinned comparisons hold independent complete specs, including pre-customization drafts', () => {
  const initial = getModelDesignForBase(CONTENT.seedModel), original = canonicalStateHash(initial);
  const candidate = { spec: initial, baseModelId: CONTENT.seedModel.id, packetIds: ['selected-data'] };
  const saved = structuredClone(candidate);
  let history = rememberModelDesign([], initial);
  const edited = applyModelDesignPurpose(initial, MODEL_DESIGN_PURPOSES.find(item => item.id === 'analyst')!, CONTENT.seedModel);
  history = rememberModelDesign(history, edited);
  edited.dataMix.reasoning = 99;
  edited.customization!.behavior = 'expressive';
  candidate.packetIds.push('later-data');
  assert.equal(canonicalStateHash(history[0]), original);
  assert.equal(history[0].customization, undefined, 'Undoing a first preset restores the historical uncustomized protocol.');
  assert.notEqual(history[1].dataMix.reasoning, 99);
  assert.notEqual(history[1].customization!.behavior, 'expressive');
  assert.deepEqual(saved.packetIds, ['selected-data']);
  assert.equal(canonicalStateHash(saved.spec), original);
  for (let n = 0; n < 20; n++) history = rememberModelDesign(history, { ...initial, name: 'Candidate ' + n });
  assert.equal(history.length, 10, 'Undo retains a bounded local history.');
});

test('candidate comparisons use ordinary training outcomes and preserve each candidate’s original data', () => {
  const { state: game, packetId } = getCustomizationReadyFixture();
  const before = canonicalStateHash(game);
  const spec = { ...getModelDesignForBase(CONTENT.seedModel), mode: 'foundation' as const, parameterMillions: 5000, computeBudgetCUw: 80 * U };
  const saved = structuredClone({ spec, baseModelId: CONTENT.seedModel.id, packetIds: [packetId] });
  const current = { ...saved, spec: { ...spec, computeBudgetCUw: 400 * U } };
  const actual = getTrainingPreview(game, game.playerCompanyId, { baseModelId: saved.baseModelId, packetId, packetIds: [packetId], recipeId: 'custom-model-foundation', modelDesign: current.spec });
  const forecast = getDesignCandidateForecast(game, current);
  assert.deepEqual(forecast.preview, actual, 'The comparison uses admission’s calculator, not a score proxy.');
  assert.ok(forecast.preview);
  const previous = getDesignCandidateForecast(game, saved);
  assert.ok(previous.preview);
  assert.ok(forecastSkill(actual, 'conversation') > forecastSkill(previous.preview, 'conversation'), 'The two paid work budgets have a real quality difference.');
  const html = comparePlans(game, [saved, current]);
  assert.match(html, /Compared plans/);
  assert.match(html, new RegExp(formatUnits(previous.preview.workCUw) + ' CUw'));
  assert.match(html, new RegExp(formatUnits(actual.workCUw) + ' CUw'));
  assert.match(html, /Use plan 1/); assert.match(html, /Use plan 2/);
  const otherData = getDesignCandidateForecast(game, { ...current, packetIds: [] });
  assert.equal(otherData.preview, null);
  assert.ok(getDesignCandidateForecast(game, saved).preview, 'Changing the current data does not rewrite the saved candidate.');
  assert.equal(canonicalStateHash(game), before);
});

test('cross-family serving multipliers are not misreported as resource savings, and capped compute gets a conditional warning', () => {
  const { state: game, packetId } = getCustomizationReadyFixture();
  const spec = { ...getModelDesignForBase(CONTENT.seedModel), mode: 'foundation' as const, computeBudgetCUw: 25000 * U };
  const saved = { spec, baseModelId: CONTENT.seedModel.id, packetIds: [packetId] };
  const current = { ...saved, spec: { ...spec, family: 'medium' as const, parameterMillions: 8000 } };
  const html = comparePlans(game, [saved, current]);
  assert.match(html, /Serving multiplier/);
  assert.match(html, /Relative to each family/);
  const warning = getComputeBenefitHint(game, saved);
  assert.ok(warning);
  assert.match(warning, /same data and architecture, 50,000 CUw adds no predicted gain/);
  assert.equal(getComputeBenefitHint(game, { ...saved, packetIds: [] }), null, 'No unsupported benefit claim is made before data is chosen.');
});

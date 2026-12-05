import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { TRAINING_RECIPES } from '../src/content/wave2-lab';
import { CUSTOM_MODEL_RECIPES } from '../src/contracts/model-design';
import type { CommandPayload } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { canonicalStateHash, deserializeState, getGameView } from '../src/core/index';
import { CAREER_RANKS } from '../src/modules/staff-careers';
import { withPassiveWorkforce } from '../src/modules/workforce';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import { LabPanel } from '../src/ui/lab-panels';
import { DevelopmentPlansPanel } from '../src/ui/development-plans-panel';
import { getTrainingPreview, type TrainingOptions } from '../src/modules/lab-planner';
import { getTrainingReadiness, type TrainingReadiness } from '../src/modules/training-readiness';
import { getTrainingRunChecks } from '../src/modules/training-insights';
import { TrainingReadinessSummary, type TrainingMemoryDraftOption } from '../src/ui/training-readiness-summary';
import { createPlayerOnlyState } from './fixtures/player-only';
import { componentName as name, elements, find, invoke, retainedTrainingUi, tabs } from './helpers/retained-training-ui';

const noAction = () => assert.fail('Inspection must not queue work.');
const child = (node: unknown, component: string) => find(node, element => name(element) === component);
function change(element: ReturnType<typeof find>, value: string) { invoke(element.props.onChange, { target: { value } }); }
function labelInput(node: unknown, label: string) {
  const wrapper = find(node, element => element.type === 'label' && Array.isArray(element.props.children) && element.props.children[0] === label);
  return find(wrapper.props.children, element => element.type === 'input' || element.type === 'select');
}
function paidFixture() {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); return loaded.state;
}
function twoPaidPlans() {
  let game = withPassiveWorkforce(createPlayerOnlyState());
  const advance = () => { const result = advanceWeek(game); assert.ok(result.accepted, result.reason?.message); game = result.state; };
  for (let week = 0; week < 6; week++) advance();
  const prepared = submitCommand(game, { kind: 'prepare_data', packetId: CONTENT.starterData.id }, CONTENT, 'bounded-data');
  assert.ok(prepared.accepted, prepared.reason?.message); game = prepared.state; advance(); advance();
  const owner = game.playerCompanyId;
  game.slices.company.staff['senior-reviewer'] = { id: 'senior-reviewer', companyId: owner, role: 'research', hiredWeek: 0, readyWeek: 2, assignedFte: U,
    career: { experience: CAREER_RANKS[1].threshold, lastEarned: U / 100, earnedWeek: game.week } };
  game.slices.company.companies[owner].activeStaff++;
  for (const [id, lead] of [['first', 'founder'], ['second', 'senior-reviewer']] as const) {
    const result = submitCommand(game, { kind: 'start_development_plan', name: 'Retained ' + id,
      training: { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: 'custom-model-adaptation',
        modelDesign: { ...structuredClone(DEFAULT_MODEL_DESIGN), name: id, computeBudgetCUw: 160 * U } },
      suiteId: 'basic-conversation-1', feeBudgetCents: 500000, cashReserveCents: 0, deadlineWeek: game.week + 40, leadStaffId: lead, capacityShareBps: 5000 }, CONTENT, 'bounded-' + id);
    assert.ok(result.accepted, result.reason?.message); game = result.state;
  }
  advance(); assert.deepEqual(validateState(game), []); return game;
}

test('Training and delegated planning expose flat retained views with one start action and observer navigation', () => {
  for (const game of [createPlayerOnlyState(), paidFixture()]) {
    const before = canonicalStateHash(game);
    for (const [Component, props] of [[LabPanel, { view: getGameView(game) }], [DevelopmentPlansPanel, {}]] as const) {
      const html = renderToStaticMarkup(<Component game={game} {...props as { view: ReturnType<typeof getGameView> }} canAct={false} onQueue={noAction} />);
      assert.doesNotMatch(html, /<(?:details|summary)\b/);
      for (const [button] of html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)) assert.doesNotMatch(button, /disabled=/);
      const action = [...html.matchAll(/<button\b[^>]*data-studio-primary-for="(?:train-model|development-plan)"[^>]*>/g)];
      assert.equal(action.length, 1); assert.match(action[0][0], /disabled=""/);
      const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
      assert.equal(new Set(ids).size, ids.length, 'Retained form controls must have unique IDs.');
    }
    assert.equal(canonicalStateHash(game), before);
  }
});

test('Guided and Custom put the same readiness forecast beside the start action before a run is queued', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game), before = canonicalStateHash(game);
  const render = () => ui.render('lab-panels', 'LabPanel', 'readiness');
  let body = render();
  const guided = child(body, 'GuidedTrainingForecast');
  const guidedReadiness = child(body, 'TrainingReadinessSummary').props.readiness as TrainingReadiness;
  assert.ok(guidedReadiness.requiredMemoryMU > 0);
  assert.equal(guided.props.readiness, guidedReadiness);
  const summary = elements(child(body, 'StudioDecisionLayout').props.summary);
  assert.ok(summary.findIndex(element => name(element) === 'TrainingReadinessSummary') < summary.indexOf(guided));
  invoke(find(body, element => element.type === 'button' && element.props.children === 'Custom design').props.onClick);
  body = render();
  assert.equal(child(body, 'ModelDesignForecast').props.readiness, child(body, 'TrainingReadinessSummary').props.readiness);
  assert.equal(game.queuedCommands.length, 0);
  assert.equal(canonicalStateHash(game), before);
});

test('readiness distinguishes occupied memory, missing compatibility, and exhausted Development work', () => {
  const readiness: TrainingReadiness = { status: 'contended', requiredMemoryMU: 6 * U, largestCompatiblePoolMU: 8 * U,
    largestCompatibleFreeMU: 5 * U, memoryShortfallMU: U, capacityShortfallMU: 0, developmentCU: 2 * U, remainingDevelopmentCU: 2 * U, snapshotWeek: 8,
    pools: [{ id: 'cloud:general', name: 'General cloud', capacityMU: 8 * U, freeMU: 5 * U, servingMU: 3 * U, otherWorkMU: 0 }],
    requiresFastFabric: false, incompatibility: null, computeConstraint: null, computeReason: null };
  const render = (row: TrainingReadiness) => renderToStaticMarkup(<TrainingReadinessSummary readiness={row} />);
  const occupied = render(readiness);
  assert.match(occupied, /Needed in one pool<\/dt><dd>6 MU/);
  assert.match(occupied, /Most free in one pool<\/dt><dd>5 MU/);
  assert.match(occupied, /Memory shortfall<\/dt><dd>1 MU/);
  assert.match(occupied, /General cloud · 8 MU total · 3 MU serving/);
  assert.match(occupied, /href="#compute">Review competing work/);
  assert.match(occupied, /href="#compute">Review staff and compute/);
  const game = createPlayerOnlyState();
  const checks = getTrainingRunChecks(game, game.playerCompanyId, { requiredMemory: 6 * U, feeCents: 0, preparationStaff: 0, fixedResult: true, readiness });
  assert.equal(checks.find(check => check.id === 'memory')?.status, 'warning');

  const noPool = render({ ...readiness, status: 'no-compatible-pool', largestCompatiblePoolMU: 0, largestCompatibleFreeMU: null,
    memoryShortfallMU: 6 * U, capacityShortfallMU: 6 * U, pools: [], requiresFastFabric: true, incompatibility: 'fast-fabric' });
  assert.match(noPool, /Most free in one pool<\/dt><dd>No compatible pool/);
  assert.match(noPool, /compatible owned GPUs connected by fast fabric/);
  assert.match(noPool, /href="#technology\/R14">Review fast fabric/);

  const reserved = render({ ...readiness, requiredMemoryMU: 5 * U, memoryShortfallMU: 0, remainingDevelopmentCU: 0, computeConstraint: 'reserved' });
  assert.match(reserved, /Memory shortfall<\/dt><dd>0 MU/);
  assert.match(reserved, /Earlier jobs use the assigned Development compute/);
  assert.doesNotMatch(reserved, /data-memory-shortage/);
  assert.doesNotMatch(reserved, /Fix memory/);

  const selected = render({ ...readiness, status: 'ready', requiredMemoryMU: 4 * U, memoryShortfallMU: 0, selectedPoolId: 'owned:colocation:training',
    pools: [...readiness.pools, { id: 'owned:colocation:training', name: 'Training rack', capacityMU: 4 * U, freeMU: 4 * U, servingMU: 0, otherWorkMU: 0 }] });
  assert.match(selected, /Needed in one pool<\/dt><dd>4 MU/);
  assert.match(selected, /Free on selected pool<\/dt><dd>4 MU/);
  assert.match(selected, /data-training-pool="owned:colocation:training">Selected pool · Training rack · 4 MU total/);
  assert.doesNotMatch(selected, /Most free in one pool|General cloud/);
});

test('the recompute shortcut updates Guided and Custom drafts without scheduling training', () => {
  for (const custom of [false, true]) {
    const game = createPlayerOnlyState(), owner = game.playerCompanyId;
    game.slices.research.completed.push('R3', 'D5');
    game.slices.research.completedByCompany[owner] = [...game.slices.research.completed];
    const fleet = game.slices.compute.fleets[owner];
    fleet.cloudCU = U;
    fleet.allocation = { serving: 0, development: U, research: 0 };
    const before = canonicalStateHash(game), ui = retainedTrainingUi(game);
    const render = () => ui.render('lab-panels', 'LabPanel', 'memory-upgrade');
    let body = render();
    if (custom) { invoke(find(body, element => element.type === 'button' && element.props.children === 'Custom design').props.onClick); body = render(); }
    const original = child(body, 'TrainingReadinessSummary').props;
    const option = (original.draftOptions as TrainingMemoryDraftOption[]).find(action => action.label === 'Use recompute activations');
    assert.ok(option);
    assert.ok(option.extraWorkCUw && option.extraWorkCUw > 0);
    const originalReadiness = original.readiness as TrainingReadiness;
    assert.ok(option.memoryMU < originalReadiness.requiredMemoryMU);
    invoke(option.onUse);
    const updated = child(render(), 'TrainingReadinessSummary').props;
    assert.equal((updated.readiness as TrainingReadiness).requiredMemoryMU, option.memoryMU);
    assert.ok(!(updated.draftOptions as TrainingMemoryDraftOption[]).some(action => action.label === option.label));
    assert.deepEqual(game.queuedCommands, []);
    assert.equal(canonicalStateHash(game), before);
  }
});

test('the rack preview shows the selected connected pool and preserves the pre-sale order path', () => {
  const game = createInitialState(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const { placement } = getTrainingPreview(game, game.playerCompanyId, { baseModelId: CONTENT.seedModel.id,
    packetId: CONTENT.starterData.id, recipeId: 'medium-foundation' });
  const readiness = getTrainingReadiness(game, game.playerCompanyId, placement);
  const render = () => ui.render('training-memory-rack', 'TrainingMemoryRack', 'rack', { placement, readiness, infrastructureAvailable: false });
  const toggle = find(render(), element => element.type === 'button' && element.props.children === 'Preview a GPU rack');
  assert.equal(toggle.props['aria-expanded'], false);
  invoke(toggle.props.onClick);
  const quote = () => ui.renderElement('rack-quote', child(render(), 'TrainingRackQuote'));
  const rich = quote();
  assert.deepEqual(child(rich, 'ActionControl').props.payload, { kind: 'order_rack', hardwareId: 'memory-rich', location: 'colocation' });
  const html = renderToStaticMarkup(rich as ReturnType<typeof find>);
  assert.match(html, /Memory-rich GPU · Colocation/);
  assert.match(html, /32 MU free after earlier work in a separate pool/);
  assert.match(html, /Delivery Week 7\. Online from Week 9 at the earliest/);
  assert.match(html, /installation appear in Infrastructure after an order is applied/);
  assert.doesNotMatch(html, /href="#infrastructure"/);
  change(labelInput(rich, 'Hardware'), 'general');
  assert.match(renderToStaticMarkup(quote() as ReturnType<typeof find>), /Still short by 8 MU/);
  assert.deepEqual(game.queuedCommands, []);
  assert.equal(canonicalStateHash(game), before);
});

test('Run history hides both draft and forecast while preserving exact training choices and mounted owners', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game), before = canonicalStateHash(game);
  const render = () => ui.render('lab-panels', 'LabPanel', 'lab');
  let body = render(); change(find(body, element => element.props.id === 'training-profile'), 'ambitious'); body = render();
  const initial = child(body, 'TrainingExperimentsPanel').props.choices;
  invoke(child(body, 'TrainingWorkspaceTabs').props.onChange, 'history'); body = render();
  assert.equal(find(body, element => element.props.className === 'training-active-builder').props.hidden, true);
  assert.ok(child(body, 'GuidedTrainingForecast')); assert.ok(child(body, 'TrainingExperimentsPanel'));
  assert.equal(child(body, 'TrainingWorkspaceTabs').props.value, 'history');
  invoke(child(body, 'TrainingWorkspaceTabs').props.onChange, 'training'); body = render();
  assert.equal(find(body, element => element.props.className === 'training-active-builder').props.hidden, false);
  assert.equal(find(body, element => element.props.id === 'training-profile').props.value, 'ambitious');
  assert.deepEqual(child(body, 'TrainingExperimentsPanel').props.choices, initial);
  assert.equal(canonicalStateHash(game), before);
});

test('one Training view exposes every valid method and its run settings without setup or advanced-mode detours', () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const render = () => ui.render('lab-panels', 'LabPanel', 'combined');
  const expected = (foundation: boolean) => TRAINING_RECIPES.filter(recipe => !(CUSTOM_MODEL_RECIPES as readonly string[]).includes(recipe.id)
    && (recipe.kind === 'foundation') === foundation).map(recipe => recipe.id).sort();
  let body = render();
  const main = () => find(body, element => String(element.props.id).endsWith('-panel-training'));
  const methodIds = () => elements(find(main(), element => element.props.id === 'training-recipe')).filter(element => element.type === 'option').map(element => element.props.value).sort();
  assert.equal(child(body, 'TrainingWorkspaceTabs').props.value, 'training');
  assert.equal(main().props.hidden, false);
  assert.deepEqual(methodIds(), expected(false));
  for (const id of ['training-base', 'training-recipe', 'training-profile', 'training-workspace']) assert.ok(find(main(), element => element.props.id === id));
  assert.equal(elements(body).filter(element => name(element) === 'TrainingTaskViews' && ['Training setup views', 'Run settings views'].includes(String(element.props.label))).length, 0);
  assert.equal(elements(find(main(), element => element.props['aria-label'] === 'Training approach')).filter(element => element.type === 'button').length, 2);
  change(find(body, element => element.props.id === 'training-recipe'), 'document-adaptation'); body = render();
  change(find(body, element => element.props.id === 'training-profile'), 'ambitious'); body = render();
  for (const page of ['data', 'plans', 'training']) { invoke(child(body, 'TrainingWorkspaceTabs').props.onChange, page); body = render(); }
  assert.equal(find(body, element => element.props.id === 'training-recipe').props.value, 'document-adaptation');
  assert.equal(find(body, element => element.props.id === 'training-profile').props.value, 'ambitious');
  invoke(find(body, element => element.type === 'button' && elements(element).some(part => part.type === 'strong' && part.props.children === 'Build a new foundation')).props.onClick); body = render();
  invoke(find(body, element => element.type === 'button' && element.props.children === 'Guided methods').props.onClick); body = render();
  assert.deepEqual(methodIds(), expected(true), 'The foundation operation exposes its complete recipe set without admitting adaptation recipes.');
  assert.ok(!elements(main()).some(element => element.props.id === 'training-base'));
  const action = child(body, 'ActionControl').props.payload as Extract<CommandPayload, { kind: 'start_training' }>;
  assert.equal(TRAINING_RECIPES.find(recipe => recipe.id === action.recipeId)?.kind, 'foundation');
  assert.equal(action.baseModelId, CONTENT.seedModel.id, 'A new foundation uses the opening version for its comparison.');
  assert.equal(canonicalStateHash(game), before);
});

test('switching approaches and secondary views retains the custom editor, comparison, undo and independent guided settings', () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const render = () => ui.render('lab-panels', 'LabPanel', 'retained-editors');
  const designer = (body: unknown) => ui.renderElement('retained-custom-editor', child(body, 'ModelDesigner'));
  let body = render();
  invoke(find(body, element => element.type === 'button' && element.props.children === 'Custom design').props.onClick); body = render();
  let editor = designer(body);
  const originalName = find(editor, element => String(element.props.id).endsWith('-name')).props.value;
  change(find(editor, element => String(element.props.id).endsWith('-name')), 'Retained combined draft'); body = render(); editor = designer(body);
  invoke(find(editor, element => element.type === 'button' && element.props.children === 'Keep comparison').props.onClick); editor = designer(body);
  invoke(find(editor, element => name(element) === 'DesignTabs' && element.props.label === 'Model design sections').props.onChange, 'budget'); editor = designer(body);
  invoke(find(body, element => element.type === 'button' && element.props.children === 'Guided methods').props.onClick); body = render();
  assert.equal(find(body, element => element.props.className === 'training-custom-editor').props.hidden, true);
  assert.equal(child(body, 'ModelDesigner').props.canAct, false, 'The retained hidden editor cannot edit the active guided order.');
  editor = designer(body); assert.ok(find(editor, element => element.type === 'button' && element.props.children === 'Replace comparison'));
  change(find(body, element => element.props.id === 'training-profile'), 'ambitious'); body = render();
  for (const page of ['data', 'plans', 'history', 'training']) { invoke(child(body, 'TrainingWorkspaceTabs').props.onChange, page); body = render(); }
  invoke(find(body, element => element.type === 'button' && element.props.children === 'Custom design').props.onClick); body = render(); editor = designer(body);
  assert.equal(find(editor, element => String(element.props.id).endsWith('-name')).props.value, 'Retained combined draft');
  assert.equal(find(editor, element => name(element) === 'DesignTabs' && element.props.label === 'Model design sections').props.value, 'budget');
  assert.ok(find(editor, element => element.type === 'button' && element.props.children === 'Replace comparison'));
  invoke(find(editor, element => element.props['aria-label'] === 'Undo last change').props.onClick); body = render(); editor = designer(body);
  assert.equal(find(editor, element => String(element.props.id).endsWith('-name')).props.value, originalName, 'The original editor owner retains its undo history while Guided is active.');
  assert.equal(find(body, element => element.props.id === 'training-profile').props.value, 'ambitious');
  assert.equal(elements(body).filter(element => name(element) === 'ActionControl' && element.props.taskAction === 'train-model').length, 1);
  assert.equal(canonicalStateHash(game), before);
});

test('new design and parent intents open Training once without reclaiming a user-selected secondary view', () => {
  const game = paidFixture(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const render = () => ui.render('lab-panels', 'LabPanel', 'exact-training-intent');
  let body = render(); invoke(child(body, 'TrainingWorkspaceTabs').props.onChange, 'plans'); body = render();
  ui.training({ intentId: 810, designer: 'custom' }); body = render();
  assert.equal(child(body, 'TrainingWorkspaceTabs').props.value, 'training');
  assert.equal(find(body, element => element.props.className === 'training-custom-editor').props.hidden, false);
  invoke(child(body, 'TrainingWorkspaceTabs').props.onChange, 'data'); body = render();
  assert.equal(child(body, 'TrainingWorkspaceTabs').props.value, 'data', 'The consumed intent must not force Training on each render.');
  ui.training({ intentId: 811, baseModelId: CONTENT.seedModel.id }); body = render();
  assert.equal(child(body, 'TrainingWorkspaceTabs').props.value, 'training');
  assert.equal(find(body, element => element.props.id === 'training-base').props.value, CONTENT.seedModel.id);
  assert.equal(find(body, element => element.type === 'button' && element.props.children === 'Guided methods').props['aria-pressed'], true);
  assert.equal(canonicalStateHash(game), before);
});

test('a Guided foundation leaves the hidden Custom adaptation bound to its exact parent', () => {
  const game = paidFixture(), ui = retainedTrainingUi(game);
  const render = () => ui.render('lab-panels', 'LabPanel', 'retained-parent');
  ui.training({ intentId: 812, designer: 'custom' });
  const custom = render(), parent = child(custom, 'ModelDesigner').props.baseModelId;
  assert.notEqual(parent, CONTENT.seedModel.id);
  ui.training({ intentId: 813, blueprint: { id: 'guided-foundation', name: 'Guided foundation', suiteId: 'basic-conversation-1', training: {
    kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: 'compact-foundation',
  } } });
  const guided = render();
  const comparison = child(guided, 'GuidedTrainingForecast').props.base;
  assert.ok(comparison && typeof comparison === 'object' && 'id' in comparison);
  assert.equal(comparison.id, CONTENT.seedModel.id);
  assert.equal(child(guided, 'ModelDesigner').props.baseModelId, parent);
  assert.equal(child(guided, 'ModelDesigner').props.canAct, false);
});

test('dataset pages and searches preserve off-page selections and route preparation to the exact raw packet', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game);
  const packets = Array.from({ length: 11 }, (_, index) => ({ ...structuredClone(CONTENT.starterData), id: 'source-' + index, name: 'Source ' + index }));
  let selected = ['source-0', 'source-10']; const prepared: string[] = [];
  const render = (canAct = true) => ui.render('training-dataset-choices', 'TrainingDatasetChoices', 'data', { packets, selected, canAct, label: 'Training sources', onChange: (ids: string[]) => { selected = ids; }, onPrepare: (id: string) => prepared.push(id) });
  let body = render(); assert.equal(elements(body).filter(element => element.props.type === 'checkbox').length, 4);
  invoke(child(body, 'WorkspacePager').props.onChange, 2); body = render();
  invoke(find(body, element => element.props.type === 'checkbox' && element.props.value === 'source-9').props.onChange, { target: { checked: true } });
  assert.deepEqual(selected, ['source-0', 'source-10', 'source-9']); body = render();
  invoke(find(body, element => element.type === 'button' && Array.isArray(element.props.children) && element.props.children[1] === 'Source 10').props.onClick);
  assert.deepEqual(prepared, ['source-10']);
  change(find(body, element => element.props.type === 'search'), 'Source 0'); body = render(false);
  assert.equal(child(body, 'WorkspacePager').props.page, 0); assert.deepEqual(selected, ['source-0', 'source-10', 'source-9']);
  assert.equal(find(body, element => element.props.type === 'checkbox').props.disabled, true);
  assert.equal(find(body, element => element.props.type === 'search').props.disabled, undefined);
});

test('Training hides archived choices while keeping exact selections in an existing draft', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game);
  const archivedExtra = { ...structuredClone(CONTENT.starterData), id: 'old-extra', name: 'Old supplemental data', companyId: game.playerCompanyId, archived: true as const };
  const active = { ...structuredClone(CONTENT.starterData), id: 'new-primary', name: 'Active replacement', companyId: game.playerCompanyId };
  const oldPrimary = game.slices.data.packets[CONTENT.starterData.id];
  game.slices.data.packets[archivedExtra.id] = archivedExtra;
  game.slices.data.packets[active.id] = active;
  const render = () => ui.render('lab-panels', 'LabPanel', 'archive-draft');
  ui.training({ intentId: 901, blueprint: { id: 'old-blueprint', name: 'Old draft', training: {
    kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: oldPrimary.id, packetIds: [oldPrimary.id, archivedExtra.id], recipeId: CONTENT.firstTraining.id,
  } } });
  let body = render();
  oldPrimary.archived = true;
  body = render();
  const selector = find(body, element => element.props.id === 'training-data');
  assert.deepEqual(elements(selector).filter(element => element.type === 'option').map(element => element.props.value), ['', active.id]);
  assert.equal(find(body, element => element.props['data-training-packet'] === oldPrimary.id).props.role, 'status');
  const trainingChoices = () => child(body, 'TrainingExperimentsPanel').props.choices as TrainingOptions;
  assert.deepEqual(trainingChoices().packetIds, [oldPrimary.id, archivedExtra.id]);
  invoke(find(body, element => element.type === 'button' && element.props.children === 'Custom design').props.onClick); body = render();
  assert.deepEqual(trainingChoices().packetIds, [oldPrimary.id, archivedExtra.id]);
  const secondary = ui.renderElement('archived-secondary', child(body, 'TrainingDatasetChoices'));
  assert.ok(!elements(secondary).some(element => element.props.type === 'checkbox' && element.props.value === archivedExtra.id));
  invoke(find(secondary, element => element.type === 'button' && Array.isArray(element.props.children) && element.props.children.includes(archivedExtra.name)).props.onClick);
  change(selector, active.id); body = render();
  assert.deepEqual(trainingChoices().packetIds, [active.id]);

  const newDelegated = ui.render('development-plans-panel', 'DevelopmentPlansPanel', 'archived-delegated');
  assert.deepEqual(child(newDelegated, 'TrainingDatasetChoices').props.selected, [active.id]);
});

test('saved lab jobs and training records page to the oldest real paid records without changing a selected record', () => {
  const game = paidFixture(), before = canonicalStateHash(game), ui = retainedTrainingUi(game), view = getGameView(game);
  const render = () => ui.render('training-work-queue', 'TrainingWorkQueue', 'jobs', { canAct: false });
  let body = render(); invoke(tabs(body, 'Lab work views').props.onChange, 'completed'); body = render();
  const completed = view.labJobs.filter(job => job.status === 'complete'); assert.ok(completed.length > 8);
  assert.equal(child(body, 'WorkspacePager').props.count, completed.length); assert.equal(child(body, 'WorkspacePager').props.size, 4);
  invoke(child(body, 'WorkspacePager').props.onChange, Math.floor((completed.length - 1) / 4)); body = render();
  const group = find(body, element => element.props['aria-label'] === 'Choose a lab work record');
  const buttons = elements(group).filter(element => element.type === 'button'); assert.ok(buttons.length <= 4);
  invoke(buttons.at(-1)!.props.onClick); body = render(); const chosen = find(body, element => element.type === 'h3').props.children;
  invoke(tabs(body, 'Lab work views').props.onChange, 'checkpoints'); body = render();
  assert.equal(child(body, 'WorkspacePager').props.count, Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === game.playerCompanyId).length);
  invoke(tabs(body, 'Lab work views').props.onChange, 'completed'); body = render(); assert.equal(find(body, element => element.type === 'h3').props.children, chosen);
  assert.equal(elements(body).filter(element => element.props.role === 'tabpanel').length, 3);
  assert.equal(canonicalStateHash(game), before);
});

test('project limit drafts stay mounted through selection and empty filters, with exact save and pause targets', () => {
  const game = twoPaidPlans(), ui = retainedTrainingUi(game), before = canonicalStateHash(game);
  const render = (filter = 'active') => ui.render('development-plans-panel', 'DevelopmentPlanList', 'plans', { filter });
  const planBody = (body: unknown, id: string) => ui.renderElement(id, find(body, element => name(element) === 'PlanCard' && (element.props.plan as { id: string }).id === id));
  const first = 'development-bounded-first', second = 'development-bounded-second';
  let list = render(), card = planBody(list, first);
  let editor = ui.renderElement(first + '-limits', child(card, 'DevelopmentPlanLimitEditor'));
  change(labelInput(editor, 'Project-fee budget ($)'), '7234.50');
  invoke(find(list, element => element.type === 'button' && elements(element).some(node => node.type === 'strong' && node.props.children === 'Retained second')).props.onClick);
  list = render(); assert.equal(find(list, element => element.props.className === 'development-retained-plan' && element.key === first).props.hidden, true);
  card = planBody(list, second); const pause = elements(card).find(element => name(element) === 'ActionControl' && (element.props.payload as CommandPayload).kind === 'set_development_plan_paused');
  assert.ok(pause); assert.equal((pause.props.payload as { planId: string }).planId, second);
  const empty = render('complete'); assert.equal(find(empty, element => element.props.className === 'training-queue-layout').props.hidden, true);
  assert.ok(find(empty, element => name(element) === 'PlanCard' && (element.props.plan as { id: string }).id === first), 'An empty filter retains visited editors.');
  list = render(); invoke(find(list, element => element.type === 'button' && elements(element).some(node => node.type === 'strong' && node.props.children === 'Retained first')).props.onClick);
  card = planBody(render(), first); editor = ui.renderElement(first + '-limits', child(card, 'DevelopmentPlanLimitEditor'));
  const save = child(editor, 'ActionControl').props.payload as { planId: string; feeBudgetCents: number; resume: boolean };
  assert.equal(save.planId, first); assert.equal(save.feeBudgetCents, 723450); assert.equal(save.resume, false);
  assert.equal(canonicalStateHash(game), before);
});

test('a delegated incoming design selects Plan once and retains its exact order and edited limits across workspaces', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game), before = canonicalStateHash(game);
  const training = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: CONTENT.firstTraining.id };
  ui.development({ intentId: 42, blueprint: { id: 'exact-plan', name: 'Imported exact design', training }, project: { name: 'Retained delegated name', suiteId: 'basic-conversation-1', budget: '5500', reserve: '2100', duration: '27' } });
  const render = () => ui.render('development-plans-panel', 'DevelopmentPlansPanel', 'delegated');
  let body = render(); assert.equal(tabs(body, 'Delegated development views').props.value, 'plan');
  change(labelInput(body, 'Project-fee budget ($)'), '6555.50'); body = render();
  invoke(tabs(body, 'Delegated development views').props.onChange, 'queue'); body = render(); assert.equal(tabs(body, 'Delegated development views').props.value, 'queue');
  invoke(tabs(body, 'Delegated development views').props.onChange, 'plan'); body = render();
  const payload = find(body, element => name(element) === 'ActionControl' && element.props.taskAction === 'development-plan').props.payload as { training: unknown; feeBudgetCents: number; deadlineWeek: number; name: string };
  assert.deepEqual(payload.training, training); assert.equal(payload.feeBudgetCents, 655550); assert.equal(payload.deadlineWeek, game.week + 27); assert.equal(payload.name, 'Retained delegated name');
  assert.equal(elements(body).filter(element => name(element) === 'ActionControl' && element.props.taskAction === 'development-plan').length, 1);
  assert.equal(canonicalStateHash(game), before);
});

test('experiment views retain independent captured options and restore only the exact selected plan', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game), before = canonicalStateHash(game), restored: TrainingOptions[] = [];
  let choices: TrainingOptions = { baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: CONTENT.firstTraining.id, profile: 'balanced' };
  const render = () => ui.render('training-experiments-panel', 'TrainingExperimentsPanel', 'experiments', { choices, onUse: (options: TrainingOptions) => restored.push(options) });
  let body = render(); invoke(find(body, element => element.type === 'button' && element.props.children === 'Add current plan').props.onClick);
  choices = { ...choices, profile: 'ambitious' }; body = render(); invoke(find(body, element => element.type === 'button' && element.props.children === 'Add current plan').props.onClick);
  body = render(); change(find(body, element => element.type === 'select'), '1'); body = render();
  invoke(find(body, element => element.type === 'button' && Array.isArray(element.props.children) && element.props.children[0] === 'Use design ').props.onClick);
  assert.equal(restored.length, 1); assert.equal(restored[0].profile, 'balanced'); assert.equal(choices.profile, 'ambitious');
  assert.ok(child(body, 'TrainingTaskViews')); assert.equal(canonicalStateHash(game), before);
});

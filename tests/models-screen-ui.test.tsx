import assert from 'node:assert/strict';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { SLOT_DEFINITIONS } from '../src/content/slots';
import type { SlotId } from '../src/contracts/fleet';
import { MODEL_PIN_LIMIT } from '../src/contracts/model-housekeeping';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { canonicalStateHash, createInitialState } from '../src/core/index';
import { getStandardEvaluation } from '../src/core/standard-evaluation';
import { getStudioSectionForPanel, resolveStudioHash } from '../src/core/studio-navigation';
import { getUiCommandPreview } from '../src/ui/command-preview';
import { getCertificationExams } from '../src/modules/model-challenges';
import { getModelTable } from '../src/modules/model-scorecard';
import { defaultHousekeepingSettings } from '../src/modules/model-housekeeping';
import { EVALUATION_SUITES } from '../src/content/wave2-lab';
import { ModelsScreen } from '../src/ui/lazy-panels';
import { ModelsHousekeeping } from '../src/ui/models-housekeeping';
import {
  DEFAULT_MODEL_SORT, MAX_COMPARED, MODEL_TABLE_COLUMNS, MODEL_TAB_NAME_LENGTH, getHousekeepingOutlook, housekeepingOffLine, modelsRequestTarget, modelsTabFor, nextSort, selectedModelTabLabel,
  slotComparisonIds, sortModelRows, toggleCompared,
} from '../src/ui/models-screen-model';
import { ModelComparisonView, ModelTable } from '../src/ui/models-table';
import { StandardEvaluationBlock } from '../src/ui/model-scorecard-view';
import { STUDIO_SECTION_SCREENS } from '../src/ui/studio-section-screens';
import { StudioCommandFlowProvider } from '../src/ui/studio-interaction-context';
import { renderOnlyCommandFlow } from './helpers/command-flow';
import { lateLab, modelsTarget, openModelsTab, renderModels, selectedModelId, visibleText } from './helpers/models-screen';

type Element = ReactElement<Record<string, unknown>>;
const noAction = () => assert.fail('Reading the Models screen must not queue anything');
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element; return [element, ...elements(element.props.children)];
}
function find(node: unknown, predicate: (element: Element) => boolean, label = 'control') { const found = elements(node).find(predicate); assert.ok(found, 'Expected ' + label); return found; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
const owned = (game: GameState) => Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId);

/* ------------------------------------------------------------------ One screen, every old address */

test('Projects › Models is one registered screen with one row of tabs, and every old panel address opens its own part', () => {
  assert.equal(STUDIO_SECTION_SCREENS.models, ModelsScreen, 'The models section has its own registered screen');
  const parts = { models: null, fleet: 'work', 'model-challenges': 'exams', 'deployment-variants': 'variants', 'model-corpus-compare': 'training-data' } as const;
  // The tab that holds each address: variants are a row of the selected model, training data sits in Compare.
  const tabs = { models: 'models-table', fleet: 'models-work', 'model-challenges': 'models-exams', 'deployment-variants': 'models-selected', 'model-corpus-compare': 'models-compare' } as const;
  for (const [panel, target] of Object.entries(parts)) {
    const route = resolveStudioHash('#' + panel);
    assert.deepEqual(route, { screen: 'projects', panel }, panel);
    assert.equal(getStudioSectionForPanel(panel as never)?.id, 'models', panel);
    assert.equal(modelsRequestTarget(panel as never, null), target, panel);
  }
  assert.equal(modelsRequestTarget(null, { kind: 'report', reportId: 'r' } as never), 'reports');
  assert.equal(modelsRequestTarget(null, { kind: 'slot', slotId: 'data-curator' } as never), 'work');
  assert.equal(modelsRequestTarget(null, { kind: 'fleet-model', modelId: 'm' } as never), 'model-work');
  assert.equal(modelsRequestTarget(null, { kind: 'slot-comparison', slotId: 'data-curator' } as never), 'compare');
  assert.equal(modelsRequestTarget(null, null, 'evaluate-model'), 'evaluation');
  assert.equal(modelsRequestTarget(null, null, 'manage-model-library'), 'keep');
  assert.equal(modelsRequestTarget(null, null, 'fill-slot'), 'work');
  assert.equal(modelsRequestTarget(null, null, 'apply-research'), 'variants');
  // Every place a link can open sits in exactly one tab; a plain visit opens All models.
  assert.equal(modelsTabFor(null), 'table');
  for (const target of ['table', 'housekeeping'] as const) assert.equal(modelsTabFor(target), 'table', target);
  for (const target of ['compare', 'training-data'] as const) assert.equal(modelsTabFor(target), 'compare', target);
  for (const target of ['model', 'evaluation', 'reports', 'variants', 'model-work', 'keep'] as const) assert.equal(modelsTabFor(target), 'model', target);
  assert.equal(modelsTabFor('work'), 'work'); assert.equal(modelsTabFor('exams'), 'exams');

  const game = lateLab(), hash = canonicalStateHash(game);
  for (const [panel, target] of Object.entries(parts)) {
    const html = renderModels(game, { requestedPanel: panel as never });
    assert.equal(modelsTarget(html), target, panel);
    assert.equal(openModelsTab(html), tabs[panel as keyof typeof tabs], panel + ' opens the tab that holds it');
    for (const anchor of ['models-housekeeping', 'models-table', 'models-compare', 'models-training-data', 'models-selected', 'models-evaluation', 'models-reports', 'models-keep', 'models-model-work', 'models-variants', 'models-work', 'models-exams'])
      assert.equal(html.split('id="' + anchor + '"').length, 2, anchor + ' keeps its link target');
    assert.equal((html.match(/class="develop-tabs screen-tabs/g) ?? []).length, 1, 'One row of screen tabs');
    assert.equal((html.split('role="tablist" aria-label="Models">')[1].split('</div>')[0].match(/role="tab" /g) ?? []).length, 5);
    assert.doesNotMatch(html, /silicon-jump|aria-label="Models parts"/, 'The tabs replace the jump links');
  }
  const plain = renderModels(game);
  assert.match(plain, /<div class="develop-tablist" role="tablist" aria-label="Models">/);
  const labels = [...plain.split('role="tablist" aria-label="Models">')[1].split('</div>')[0].matchAll(/<button type="button" role="tab"[^>]*>([^<]*)<\/button>/g)].map(match => match[1]);
  const shown = (plain.match(/data-model-row="/g) ?? []).length, selectedName = game.slices.models.versions[selectedModelId(plain)!].name;
  assert.deepEqual(labels, ['All models · ' + shown, 'Compare', selectedModelTabLabel(selectedName), 'Where models work', 'Certification exams']);
  assert.equal(selectedModelTabLabel('Seed 0'), 'Seed 0', 'A short model name is the tab label');
  assert.equal(selectedModelTabLabel('x'.repeat(MODEL_TAB_NAME_LENGTH + 1)), 'Selected model');
  assert.equal(selectedModelTabLabel(null), 'Selected model');
  // Headings that only repeat their tab stay for screen readers.
  for (const heading of ['models-table-heading', 'models-compare-heading', 'models-work-heading', 'models-exams-heading']) assert.match(plain, new RegExp('<h3 id="' + heading + '" class="visually-hidden">'));
  assert.ok(plain.includes('Exams run on the selected model: <strong>' + selectedName.replaceAll('&', '&amp;') + '</strong>'));
  // Tasks and exact links open the tab that holds their target.
  assert.equal(openModelsTab(renderModels(game, { task: 'evaluate-model' })), 'models-selected');
  assert.equal(openModelsTab(renderModels(game, { task: 'manage-model-library' })), 'models-selected');
  assert.equal(openModelsTab(renderModels(game, { task: 'apply-research' })), 'models-selected');
  assert.equal(openModelsTab(renderModels(game, { task: 'fill-slot' })), 'models-work');
  assert.equal(openModelsTab(renderModels(game, { model: { intentId: 1, modelId: selectedModelId(plain)! } })), 'models-selected', 'Choosing a model opens its tab');
  assert.match(renderModels(game, { requestedPanel: 'deployment-variants' }), /<details id="models-variants"[^>]*open=""/);
  assert.match(renderModels(game, { requestedPanel: 'model-corpus-compare' }), /<details id="models-training-data"[^>]*open=""/);
  assert.doesNotMatch(renderModels(game), /<details id="models-variants"[^>]*open=""|<details id="models-training-data"[^>]*open=""/);
  assert.doesNotMatch(renderModels(game), /Sandboxes &amp; trials|#sandboxes-trials/);
  assert.equal(canonicalStateHash(game), hash, 'Reading the screen never changes the lab');
});

test('the screen opens on the newest finished model, with its scorecard against its parent and the live models', () => {
  const game = lateLab(), html = renderModels(game);
  const selected = selectedModelId(html);
  assert.ok(selected);
  const row = getModelTable(game, CONTENT, { includeCheckpoints: true, includeArchived: true }).find(item => item.modelId === selected)!;
  assert.ok(row.parent, 'The newest model has a parent to compare against');
  assert.equal(openModelsTab(html), 'models-table', 'A plain visit opens All models, with the newest model already chosen');
  const scorecard = html.split('id="models-selected"')[1].split('class="models-part-list"')[0];
  assert.match(scorecard, /How good it is, and what changed/);
  assert.ok(scorecard.includes('vs parent (' + row.parent.name + ')'));
  assert.match(scorecard, /vs Basic Chat \(/);
  assert.match(scorecard, /<h5>Release gates<\/h5><ul class="models-gates"/);
  assert.match(scorecard, /<h5>Behaviour counts<\/h5>/);
  // Tests and saved reports are rows of the selected model: closed until asked for, each saying what it holds.
  assert.match(html, /<details id="models-evaluation" class="models-part-disclosure"><summary[^>]*><span>Tests<\/span><small>[^<]*(ready to run|Standard evaluation)[^<]*<\/small><\/summary><\/details>/);
  assert.match(html, /<details id="models-reports" class="models-part-disclosure"><summary[^>]*><span>Test reports<\/span><small>\d+ saved · newest: [^<]+ passed<\/small><\/summary><\/details>/);
  const linked = renderModels(game, { intent: { kind: 'report', reportId: 'any' } as never });
  assert.equal(selectedModelId(linked), selected);
  assert.equal(openModelsTab(linked), 'models-selected', 'A report link opens the selected model');
  const reports = linked.split('<details id="models-reports" class="models-part-disclosure" open="">')[1];
  assert.ok(reports, 'A report link opens the saved reports');
  assert.match(reports, /Failures by cause/);
  assert.match(reports, /<summary>Show all cases<\/summary>/);
});

/* ------------------------------------------------------------------ Table, filters, sorting */

test('the table hides checkpoints and archived versions until their chips are pressed, and sorts by any column', () => {
  const game = lateLab(), html = renderModels(game);
  const all = getModelTable(game, CONTENT, { includeCheckpoints: true, includeArchived: true });
  const listed = [...html.matchAll(/data-model-row="([^"]+)"/g)].map(match => match[1]);
  assert.equal(listed.length, all.filter(row => !row.checkpoint && !row.archived).length);
  assert.ok(all.some(row => row.checkpoint), 'The late lab has checkpoints to hide');
  assert.match(html, /aria-pressed="false"[^>]*>Checkpoints · \d+<\/button>/);
  assert.match(html, /aria-pressed="false"[^>]*>Archived · \d+<\/button>/);
  assert.match(html, /aria-pressed="false"[^>]*>Working only<\/button>/);
  assert.doesNotMatch(html, /<select\b/, 'No dropdown hides a view');

  const rows = all.filter(row => !row.checkpoint);
  let sort = DEFAULT_MODEL_SORT;
  const table = () => ModelTable({ rows: sortModelRows(rows, sort), sort, selectedId: null, compared: [], servingLastWeek: () => null, onSelect: noAction, onToggleCompared: noAction,
    onSort: key => { sort = nextSort(sort, MODEL_TABLE_COLUMNS.find(column => column.key === key)!); } });
  const order = () => elements(table()).filter(item => item.props['data-model-row']).map(item => item.props['data-model-row'] as string);
  const weeks = order().map(id => rows.find(row => row.modelId === id)!.createdWeek ?? -1);
  assert.deepEqual(weeks, [...weeks].sort((a, b) => b - a), 'Newest first by default');
  const header = (key: string) => find(table(), item => item.type === 'th' && elements(item.props.children).some(child => child.type === 'button' && child.props.title === MODEL_TABLE_COLUMNS.find(column => column.key === key)!.label), key);
  invoke(find(header('skill:conversation'), item => item.type === 'button').props.onClick);
  assert.equal(header('skill:conversation').props['aria-sort'], 'descending', 'A skill column starts with the best first');
  const conversation = (id: string) => rows.find(row => row.modelId === id)!.headline['skill:conversation']?.value ?? null;
  const scores = order().map(conversation).filter((value): value is number => value !== null);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  invoke(find(header('skill:conversation'), item => item.type === 'button').props.onClick);
  assert.equal(header('skill:conversation').props['aria-sort'], 'ascending');
  const ascending = order().map(conversation).filter((value): value is number => value !== null);
  assert.deepEqual(ascending, [...ascending].sort((a, b) => a - b));
  invoke(find(header('memory:resident'), item => item.type === 'button').props.onClick);
  assert.equal(header('memory:resident').props['aria-sort'], 'ascending', 'A cost column starts with the cheapest first');
  invoke(find(header('name'), item => item.type === 'button').props.onClick);
  const names = order().map(id => rows.find(row => row.modelId === id)!.name.toLocaleLowerCase('en-US'));
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
});

/* ------------------------------------------------------------------ Comparison */

test('ticking two to four models compares them side by side in Compare, marking differences and the best value', () => {
  const game = lateLab(), ids = getModelTable(game, CONTENT).map(row => row.modelId);
  assert.ok(ids.length >= 5);
  let ticked: string[] = [];
  for (const id of ids.slice(0, 5)) ticked = toggleCompared(ticked, id);
  assert.deepEqual(ticked, ids.slice(0, MAX_COMPARED), 'A fifth tick is refused');
  assert.deepEqual(toggleCompared(ticked, ids[1]), [ids[0], ids[2], ids[3]]);
  const full = ModelTable({ rows: getModelTable(game, CONTENT), sort: DEFAULT_MODEL_SORT, selectedId: null, compared: ticked, servingLastWeek: () => null,
    onSelect: noAction, onToggleCompared: noAction, onSort: noAction });
  const box = (id: string) => find(full, item => item.type === 'input' && item.props['aria-label'] === 'Compare ' + getModelTable(game, CONTENT).find(row => row.modelId === id)!.name);
  assert.equal(box(ids[4]).props.disabled, true); assert.equal(box(ids[0]).props.disabled, false);

  for (const count of [2, 3, 4]) {
    const html = renderToStaticMarkup(<ModelComparisonView game={game} canAct onQueue={noAction} modelIds={ids.slice(0, count)} slotId={null} onClear={noAction} onSelect={noAction} />);
    const head = html.split('<tbody>')[0];
    assert.equal((head.match(/<th scope="col"/g) ?? []).length, count + 1, count + ' models side by side');
    assert.match(html, /class="is-different"/);
    assert.match(html, /<td data-best="true"[^>]*>[^<]+<span class="models-best"> best<\/span>/);
    assert.match(html, /<small class="models-delta is-(better|worse)">/, 'Each later model shows its difference from the first');
    assert.match(html, /data-studio-review="queue_model_evaluations"|data-studio-review="set_models_archived"/);
  }
  const actions = elements(ModelComparisonView({ game, canAct: true, onQueue: noAction, modelIds: ids.slice(0, 4), slotId: null, onClear: noAction, onSelect: noAction }))
    .filter(item => typeof item.type === 'function' && item.type.name === 'ActionControl').map(item => item.props.payload as CommandPayload | null);
  const archive = actions.find(payload => payload?.kind === 'set_models_archived');
  assert.deepEqual(archive, { kind: 'set_models_archived', modelIds: ids.slice(0, 4).filter(id => !game.slices.models.versions[id].archived), archived: true });
  const batch = actions.find(payload => payload?.kind === 'queue_model_evaluations');
  if (batch?.kind === 'queue_model_evaluations') {
    assert.deepEqual(batch.evaluations, ids.slice(0, 4).flatMap(id => getStandardEvaluation(game, id)?.command?.evaluations ?? []).slice(0, batch.evaluations.length));
    assert.equal(getUiCommandPreview(game, batch, CONTENT).accepted, true);
  }
  assert.match(renderToStaticMarkup(<ModelComparisonView game={game} canAct onQueue={noAction} modelIds={ids.slice(0, 1)} slotId={null} onClear={noAction} onSelect={noAction} />), /Tick two to four/);
});

test('a slot comparison link ticks the best candidates and opens the comparison', () => {
  const game = lateLab();
  const slotId = (Object.keys(SLOT_DEFINITIONS) as SlotId[]).find(id => slotComparisonIds(game, id).length >= 2);
  assert.ok(slotId, 'Some slot has two candidates');
  const html = renderModels(game, { fleet: { intentId: 1, kind: 'slot-comparison', slotId } });
  assert.equal(modelsTarget(html), 'compare');
  assert.equal(openModelsTab(html), 'models-compare', 'The comparison has its own tab beside All models');
  assert.match(html, new RegExp('role="tab"[^>]*>Compare · ' + slotComparisonIds(game, slotId).length + '</button>'), 'The tab says how many models are ticked');
  assert.match(html, new RegExp('Compare · ' + slotComparisonIds(game, slotId).length + ' ticked'));
  assert.ok(html.includes('the best candidates for ' + SLOT_DEFINITIONS[slotId].name.toLowerCase()));
  for (const id of slotComparisonIds(game, slotId)) assert.match(html, new RegExp('data-model-row="' + id + '"[\\s\\S]*?checked=""'));
});

/* ------------------------------------------------------------------ Standard evaluation */

test('Run standard evaluation is one action with its quote and an inline confirmation; locked tests are not offered', () => {
  const game = createInitialState(CONTENT), model = owned(game)[0];
  const view = getStandardEvaluation(game, model.id)!;
  assert.ok(view.command, 'A fresh model has standard tests to run');
  const node = StandardEvaluationBlock({ game, canAct: true, onQueue: noAction, model });
  const action = find(node, item => typeof item.type === 'function' && item.type.name === 'ActionControl' && item.props.label === 'Run standard evaluation');
  assert.deepEqual(action.props.payload, view.command);
  assert.equal(getUiCommandPreview(game, action.props.payload as CommandPayload, CONTENT).accepted, true);
  const html = renderToStaticMarkup(<StudioCommandFlowProvider value={renderOnlyCommandFlow()}>{node}</StudioCommandFlowProvider>);
  assert.match(html, /data-studio-review="queue_model_evaluations" data-studio-action-flow="confirm" data-studio-primary-for="evaluate-model"/);
  assert.match(visibleText(html), /Still to run: [\d.,]+ development CUw and [\d.,]+ Research points\. No cash fee\./);
  const listed = [...html.matchAll(/<li data-status="[^"]+"><span>([^<]+)<\/span>/g)].map(match => match[1]);
  assert.deepEqual(listed, view.suites.map(suite => suite.name));
  assert.equal((html.match(/data-studio-review=/g) ?? []).length, 1, 'One action, not one per test');

  const late = lateLab(), tested = owned(late).find(item => getStandardEvaluation(late, item.id)?.moreTests.length);
  assert.ok(tested);
  assert.doesNotMatch(renderModels(late, { model: { intentId: 1, modelId: tested.id } }), /<details id="models-evaluation"[^>]*open=""/, 'Tests stay closed until asked for');
  const screen = renderModels(late, { model: { intentId: 1, modelId: tested.id }, task: 'evaluate-model' });
  assert.equal(openModelsTab(screen), 'models-selected');
  assert.match(screen, /<details id="models-evaluation" class="models-part-disclosure" open="">/, 'The test task opens Tests on the selected model');
  assert.match(screen.split('id="models-evaluation"')[1].split('id="models-reports"')[0], /data-studio-primary-for="evaluate-model"[^>]*>Run standard evaluation</, 'The task’s action is inside the opened row');
  assert.match(screen, /<summary>More tests · \d+<\/summary>/);
  const more = getStandardEvaluation(late, tested.id)!.moreTests;
  for (const suite of EVALUATION_SUITES) if (!more.some(item => item.suiteId === suite.id) && !getStandardEvaluation(late, tested.id)!.suites.some(item => item.suiteId === suite.id))
    assert.ok(!screen.includes('>Run ' + suite.name.toLowerCase() + '<'), 'Locked ' + suite.name + ' is not offered');
});

test('the scorecard says when automatic evaluation handles the tests', () => {
  const game = createInitialState(CONTENT, 'garage', { housekeepingOn: true }), model = owned(game)[0];
  const html = renderToStaticMarkup(StandardEvaluationBlock({ game, canAct: true, onQueue: noAction, model }) as ReactElement);
  assert.match(html, /Automatic evaluation/);
  const off = createInitialState(CONTENT);
  assert.doesNotMatch(renderToStaticMarkup(StandardEvaluationBlock({ game: off, canAct: true, onQueue: noAction, model: owned(off)[0] }) as ReactElement), /Automatic evaluation/);
});

/* ------------------------------------------------------------------ Housekeeping */

test('an old save shows one housekeeping line with what turning it on would do; a new lab starts with it on', () => {
  const old = lateLab(), outlook = getHousekeepingOutlook(old);
  assert.equal(outlook.autoEvaluate || outlook.autoArchive, false, 'An old save keeps housekeeping off');
  const line = housekeepingOffLine(outlook)!;
  assert.match(line, /^Automatic housekeeping is off\. Turning it on: \d+ unused versions would be archived \(.+\); new models would be evaluated automatically, up to [\d.]+ CUw of development compute a week\.$/);
  const turnOn: CommandPayload = { kind: 'set_model_housekeeping', autoEvaluate: true, autoArchive: true, autoEvaluationWeeklyCapCUw: outlook.weeklyCapCUw };
  const quote = getUiCommandPreview(old, turnOn, CONTENT);
  assert.equal(quote.accepted, true);
  const offer = renderToStaticMarkup(<ModelsHousekeeping game={old} canAct onQueue={noAction} />).split('class="models-housekeeping-offer"')[1].split('<details')[0];
  assert.match(offer, /<button[^>]*data-studio-review="set_model_housekeeping"[^>]*>Turn on<\/button>/);
  assert.match(visibleText(offer), /automatic evaluation on \(at most [\d.]+ development CUw a week\); automatic archiving on/);
  const oldHtml = renderModels(old);
  assert.equal((oldHtml.match(/Automatic housekeeping is off/g) ?? []).length, 1, 'One line, no other nagging');
  assert.match(oldHtml, /<details class="models-disclosure"><summary>Housekeeping settings<\/summary>/);
  assert.equal((oldHtml.match(/type="checkbox" (?:checked="" )?(?:disabled="" )?/g) ?? []).length >= 2, true);

  const fresh = createInitialState(CONTENT, 'garage', { housekeepingOn: true }), html = renderModels(fresh);
  assert.doesNotMatch(html, /Automatic housekeeping is off|>Turn on</);
  assert.match(visibleText(html), /Automatic evaluation on, up to [\d.]+ CUw a week · automatic archive on · 0 pinned\./);
  assert.equal(housekeepingOffLine(getHousekeepingOutlook(fresh)), null);
});

/* ------------------------------------------------------------------ Keep, pin, archive */

test('the selected model can be pinned, unpinned, archived and restored, with the reason automatic archiving keeps it', () => {
  const game = lateLab(), model = owned(game).find(item => !item.archived)!;
  assert.match(renderModels(game, { model: { intentId: 1, modelId: model.id } }), /<details id="models-keep" class="models-part-disclosure"><summary[^>]*><span>Keep or archive<\/span>/, 'Keep or archive is a closed row until asked for');
  const html = renderModels(game, { model: { intentId: 1, modelId: model.id }, task: 'manage-model-library' });
  assert.equal(selectedModelId(html), model.id);
  assert.equal(openModelsTab(html), 'models-selected');
  assert.match(html, /<details id="models-keep" class="models-part-disclosure" open="">/, 'The library task opens Keep or archive');
  const keep = html.split('id="models-keep"')[1].split('</details>')[0];
  assert.match(keep, /data-studio-review="set_model_pinned"[^>]*>Pin</);
  assert.match(keep, /data-studio-review="set_model_archived"[^>]*>Archive</);
  assert.match(keep, /role="status">(Kept|Automatic archiving|Pinned)/);
  assert.ok(keep.includes('A lab can pin up to ' + MODEL_PIN_LIMIT));
  game.slices.models.housekeeping[game.playerCompanyId] = { ...defaultHousekeepingSettings(), pinnedModelIds: [model.id] };
  const pinned = renderModels(game, { model: { intentId: 1, modelId: model.id }, task: 'manage-model-library' }).split('id="models-keep"')[1].split('</details>')[0];
  assert.match(pinned, /data-studio-review="set_model_pinned"[^>]*>Unpin</);
  assert.match(pinned, /Pinned: automatic archiving leaves it alone\./);
  const archived = owned(game)[owned(game).length - 1];
  game.slices.models.versions[archived.id] = { ...archived, archived: true };
  const restore = renderModels(game, { model: { intentId: 2, modelId: archived.id }, task: 'manage-model-library' });
  assert.match(restore, /aria-pressed="true"[^>]*>Archived · \d+<\/button>/, 'Choosing an archived model shows archived rows');
  assert.match(restore.split('id="models-keep"')[1], /data-studio-review="set_model_archived"[^>]*>Restore</);
});

/* ------------------------------------------------------------------ Exams */

test('certification exams list all seven tiers with cost, requirements, reward and the briefs that need them', () => {
  const game = lateLab(), exams = getCertificationExams(game);
  assert.equal(exams.length, 7);
  const html = renderModels(game, { requestedPanel: 'model-challenges' });
  assert.equal(modelsTarget(html), 'exams');
  assert.equal(openModelsTab(html), 'models-exams');
  const section = html.split('id="models-exams"')[1];
  assert.equal((section.match(/data-exam="/g) ?? []).length, 7);
  for (const exam of exams) assert.ok(section.includes(exam.name), exam.name);
  assert.match(visibleText(section), /\d+ CUw · \d+ Research points/);
});

/* ------------------------------------------------------------------ Where models work */

test('an exact slot link opens that slot card in Where models work; an exact model opens its own work', () => {
  const game = createInitialState(CONTENT), before = canonicalStateHash(game);
  const exact = renderModels(game, { fleet: { intentId: 1, kind: 'slot', slotId: 'data-curator' }, task: 'fill-slot' });
  assert.equal(modelsTarget(exact), 'work');
  assert.equal(openModelsTab(exact), 'models-work');
  const work = exact.split('id="models-work"')[1];
  assert.match(work, /<h3[^>]*>Data curator<\/h3>/);
  assert.match(work, /data-studio-primary-for="fill-slot"/);
  assert.match(visibleText(work), /This job produces no extra work until a model is assigned/);
  const model = renderModels(game, { fleet: { intentId: 2, kind: 'fleet-model', modelId: CONTENT.seedModel.id } });
  assert.equal(modelsTarget(model), 'model-work');
  assert.equal(openModelsTab(model), 'models-selected', 'A model’s own work is a row of the selected model');
  assert.equal(selectedModelId(model), CONTENT.seedModel.id);
  assert.match(model, /<details id="models-model-work"[^>]*open=""/);
  assert.equal(canonicalStateHash(game), before);
});

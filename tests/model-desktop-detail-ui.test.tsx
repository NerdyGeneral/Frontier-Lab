import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { ADVANCED_EVALUATION_SUITE } from '../src/content/advanced-skills';
import { advanceWeek, submitCommand } from '../src/core/engine';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { EvaluationReport } from '../src/contracts/types';
import { canonicalStateHash, deserializeState } from '../src/core/index';
import { DEFAULT_MODEL_DESIGN, getAISystemForecastModel, getModelDesignForBase, getModelDesignForecast } from '../src/modules/model-design';
import { getTrainingPreview } from '../src/modules/lab-planner';
import { getAISystemMetrics } from '../src/modules/ai-systems';
import { AI_SYSTEM_DEFAULTS } from '../src/content/ai-systems';
import { ModelDesigner } from '../src/ui/model-designer';
import { ModelProfile } from '../src/ui/model-profile';
import { ModelServingCostDetails } from '../src/ui/model-serving-controls';
import { createPlayerOnlyState } from './fixtures/player-only';
import { componentName as name, elements, find, invoke, retainedTrainingUi, tabs } from './helpers/retained-training-ui';

const noAction = () => assert.fail('Reading a model must not mutate the game.');
const child = (node: unknown, component: string) => find(node, element => name(element) === component);
const change = (element: ReturnType<typeof find>, value: string) => invoke(element.props.onChange, { target: { value } });
function paidFixture() {
  const result = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(result.ok, result.ok ? '' : result.error); return result.state;
}

test('custom section navigation preserves the full draft and remains enabled for observers', () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const spec: ModelDesignSpec = { ...getModelDesignForBase(CONTENT.seedModel), mode: 'foundation', name: 'Retained architecture', dataMix: { conversation: 40, documents: 20, coding: 10, tools: 5, reasoning: 15, longContext: 10, multimodal: 0 } };
  const original = canonicalStateHash(spec);
  const render = () => ui.render('model-designer', 'ModelDesigner', 'designer', { value: spec, baseModelId: CONTENT.seedModel.id, packetIds: [CONTENT.starterData.id], showForecast: false, canAct: false, onChange: noAction });
  let body = render(); change(find(body, element => String(element.props.id).endsWith('-detail-view')), 'precision'); body = render();
  assert.equal(find(body, element => String(element.props.id).endsWith('-detail-view')).props.value, 'precision');
  invoke(find(body, element => name(element) === 'DesignTabs' && element.props.label === 'Model design sections').props.onChange, 'mix'); body = render();
  change(find(body, element => String(element.props.id).endsWith('-detail-view')), 'advanced'); body = render();
  const rows = elements(body).filter(element => String(element.props.className).includes('model-design-mix-row'));
  assert.equal(rows.filter(row => !row.props.hidden).length, 3); assert.equal(rows.length, 7, 'Every slider retains its owner and exact priority.');
  invoke(find(body, element => name(element) === 'DesignTabs' && element.props.label === 'Model design sections').props.onChange, 'architecture'); body = render();
  assert.equal(find(body, element => String(element.props.id).endsWith('-detail-view')).props.value, 'precision');
  assert.equal(find(body, element => String(element.props.id).endsWith('-detail-view')).props.disabled, undefined);
  assert.equal(canonicalStateHash(spec), original); assert.equal(canonicalStateHash(game), before);
  const html = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={spec} onChange={noAction} canAct={false} showForecast={false} />);
  assert.doesNotMatch(html, /<(?:details|summary)\b/);
  assert.match(html, /model-design-settings" disabled=""/);
});

test('the compact custom forecast keeps all seven exact starting values and expected ranges without duplicate quote chrome', () => {
  let game = createPlayerOnlyState();
  const queued = submitCommand(game, { kind: 'prepare_data', packetId: CONTENT.starterData.id }, CONTENT, 'compact-custom-forecast-data');
  assert.ok(queued.accepted, queued.reason?.message); game = queued.state;
  for (let week = 0; week < 12 && !game.slices.data.packets[CONTENT.starterData.id].prepared; week++) {
    const advanced = advanceWeek(game); assert.ok(advanced.accepted, advanced.reason?.message); game = advanced.state;
  }
  assert.equal(game.slices.data.packets[CONTENT.starterData.id].prepared, true);
  const before = canonicalStateHash(game), base = game.slices.models.versions[CONTENT.seedModel.id], ui = retainedTrainingUi(game);
  let value: ModelDesignSpec = { ...getModelDesignForBase(base), mode: 'adaptation', name: 'Exact custom forecast' };
  let packetIds = [CONTENT.starterData.id];
  const render = () => ui.render('model-designer', 'ModelDesignForecast', 'forecast', { value, baseModelId: base.id, packetIds });
  let body = render();
  const rows = () => elements(body).filter(element => element.type === 'tr' && typeof element.props['data-skill'] === 'string');
  const displayed = (amount: number) => (amount / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
  const preview = getTrainingPreview(game, game.playerCompanyId, { baseModelId: base.id, packetId: packetIds[0], packetIds, modelDesign: value, recipeId: 'custom-model-adaptation' });
  assert.equal(rows().length, 7, 'Core and advanced skills remain visible together in one compact table.');
  for (const row of rows()) {
    const skill = row.props['data-skill'] as keyof ModelDesignSpec['dataMix'];
    const core = ['conversation', 'documents', 'coding', 'tools'].includes(skill);
    const starting = core ? base.capabilityBps[skill as keyof typeof base.capabilityBps] : base.advancedCapabilities?.[skill as keyof NonNullable<typeof base.advancedCapabilities>] ?? 0;
    const minimum = core ? preview.capabilityRange.minimum[skill as keyof typeof preview.capabilityRange.minimum] : preview.advancedCapabilityRange?.minimum[skill as keyof NonNullable<typeof preview.advancedCapabilityRange>['minimum']] ?? starting;
    const maximum = core ? preview.capabilityRange.maximum[skill as keyof typeof preview.capabilityRange.maximum] : preview.advancedCapabilityRange?.maximum[skill as keyof NonNullable<typeof preview.advancedCapabilityRange>['maximum']] ?? minimum;
    const cells = elements(row).filter(element => element.type === 'td');
    assert.equal(cells[0].props.children, displayed(starting), skill + ' keeps the saved starting score.');
    assert.equal(find(cells[1], element => element.type === 'strong').props.children, minimum === maximum ? displayed(minimum) : displayed(minimum) + '–' + displayed(maximum), skill + ' uses the actual training preview range.');
    const signed = (amount: number) => amount === 0 ? '0' : (amount > 0 ? '+' : '−') + displayed(Math.abs(amount));
    const low = minimum - starting, high = maximum - starting;
    assert.equal(cells[2].props.children, low === 0 && high === 0 ? 'No change' : low === high ? signed(low) : signed(low) + ' to ' + signed(high));
  }
  assert.ok(!elements(body).some(element => ['model-design-forecast-reading', 'model-design-score-track'].includes(String(element.props.className))));
  assert.ok(elements(body).some(element => element.type === 'section' && element.props['aria-label'] === 'Live forecast'));
  assert.ok(!elements(body).some(element => element.props.className === 'model-design-forecast-header'), 'The labeled forecast does not repeat a heading above its existing section tabs.');
  invoke(find(body, element => name(element) === 'DesignTabs').props.onChange, 'costs'); body = render();
  change(find(body, element => String(element.props.id).endsWith('-cost-view')), 'plan');
  body = render(); invoke(find(body, element => name(element) === 'DesignTabs').props.onChange, 'skills'); body = render();
  packetIds = []; body = render();
  for (const row of rows()) {
    const cells = elements(row).filter(element => element.type === 'td');
    assert.equal(find(cells[1], element => element.type === 'strong').props.children, '—');
    assert.equal(cells[2].props.children, '—', 'Missing prepared data never invents a forecast or improvement.');
  }
  packetIds = [CONTENT.starterData.id]; value = { ...value, mode: 'foundation' }; body = render();
  assert.ok(elements(body).some(element => element.type === 'th' && element.props.scope === 'col' && element.props.children === 'Comparison'), 'A new foundation compares its reference; it does not claim to start from those scores.');
  invoke(find(body, element => name(element) === 'DesignTabs').props.onChange, 'costs'); body = render();
  assert.equal(find(body, element => String(element.props.id).endsWith('-cost-view')).props.value, 'plan');
  assert.equal(canonicalStateHash(game), before, 'Forecast reading and navigation never start a run or alter the saved model.');
});

test('operating payoffs stay beside all seven learned skills and use earned evidence with an unchanged reference', () => {
  const game = paidFixture(), before = canonicalStateHash(game), base = game.slices.models.versions[CONTENT.seedModel.id], ui = retainedTrainingUi(game);
  const packet = Object.values(game.slices.data.packets).find(item => item.id === 'curated-customization-ready-M1-M3-M6-command-6');
  assert.ok(packet?.prepared, 'The published campaign supplies its real paid cross-domain training corpus.');
  let packetIds = [packet.id], showAdmissionReason = true;
  let value: ModelDesignSpec = { ...structuredClone(DEFAULT_MODEL_DESIGN), mode: 'foundation', name: 'Operating tradeoff audit',
    dataMix: { conversation: 1, documents: 1, coding: 1, tools: 1, reasoning: 1, longContext: 1, multimodal: 1 },
    system: { ...AI_SYSTEM_DEFAULTS.adaptive, maxPasses: 2 } };
  const render = () => ui.render('model-designer', 'ModelDesignForecast', 'operating-forecast', { value, baseModelId: base.id, packetIds, showAdmissionReason });
  const expected = () => {
    const design = getModelDesignForecast(game, game.playerCompanyId, base.id, packetIds, value);
    const preview = getTrainingPreview(game, game.playerCompanyId, { baseModelId: base.id, packetId: packetIds[0], packetIds, modelDesign: value, recipeId: 'custom-model-foundation' });
    assert.equal(preview.reason, undefined, 'Every data-backed comparison is an admitted paid design.');
    return { preview, metrics: getAISystemMetrics(getAISystemForecastModel(value, design, {
      capabilityBps: preview.capabilityRange.minimum, advancedCapabilities: preview.advancedCapabilityRange?.minimum, reliabilityBps: preview.reliabilityRange.minimum,
    })) };
  };
  const displayScore = (amount: number) => (amount / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
  const reading = (body: unknown) => find(body, element => element.props.className === 'model-design-operating-reading');
  const benefit = (body: unknown, metric: string) => find(reading(body), element => element.props['data-operating-benefit'] === metric);
  const reference = (body: unknown) => elements(find(body, element => element.props['data-skill'] === 'reasoning')).find(element => element.type === 'td')!.props.children;
  let body = render(); const first = expected();
  assert.equal(elements(body).filter(element => element.type === 'tr' && element.props['data-skill']).length, 7);
  assert.equal(benefit(body, 'verifiedCompletionBps').props.children, displayScore(first.metrics.verifiedCompletionBps) + '%');
  const initialReference = reference(body);
  value = { ...value, system: { ...AI_SYSTEM_DEFAULTS.adaptive, maxPasses: 8 } };
  body = render(); const morePasses = expected();
  assert.ok(morePasses.preview.advancedCapabilityRange!.minimum.reasoning < first.preview.advancedCapabilityRange!.minimum.reasoning,
    'This fixed-budget scenario reproduces the lower learned score that needs explanation.');
  assert.ok(morePasses.metrics.verifiedCompletionBps > first.metrics.verifiedCompletionBps);
  assert.equal(benefit(body, 'verifiedCompletionBps').props.children, displayScore(morePasses.metrics.verifiedCompletionBps) + '%');
  assert.equal(reference(body), initialReference, 'Changing passes never turns the previous draft into the comparison reference.');
  assert.ok(elements(body).some(element => element.type === 'th' && element.props.children === 'vs Comparison'));
  const markup = renderToStaticMarkup(reading(body));
  assert.match(markup, /Scores compared with/);
  assert.ok(markup.includes(base.name));
  assert.match(markup, /The foundation starts a separate lineage/);
  assert.ok(markup.includes(morePasses.metrics.servingCUwPer1000.toLocaleString('en-US', { maximumFractionDigits: 4 })));
  assert.match(markup, /500 input tokens and 100 output tokens/);
  const supportedMix = value.dataMix;
  value = { ...value, dataMix: { ...value.dataMix, reasoning: 0 } }; body = render();
  assert.equal(benefit(body, 'verifiedCompletionBps').props.children, 'Check Data mix', 'Prepared data alone cannot imply a trained reasoning system when its required training weight is zero.');
  assert.match(String(benefit(body, 'verifiedCompletionBps').props.title), /positive reasoning weight/);
  assert.ok(elements(body).some(element => element.props.className === 'model-design-warning'), 'A standalone forecast retains its admission reason.');
  showAdmissionReason = false; body = render();
  assert.ok(!elements(body).some(element => element.props.className === 'model-design-warning'), 'The embedded forecast leaves the duplicate admission message to its canonical ActionControl.');
  assert.equal(benefit(body, 'verifiedCompletionBps').props.children, 'Check Data mix');
  value = { ...value, dataMix: supportedMix };
  value = { ...value, system: { ...AI_SYSTEM_DEFAULTS.stateful, stateSlots: 16 } };
  body = render(); const smallState = expected();
  assert.equal(benefit(body, 'retentionBps').props.children, displayScore(smallState.metrics.retentionBps) + '%');
  assert.match(renderToStaticMarkup(reading(body)), /Case retention · 128 facts/);
  value = { ...value, system: { ...AI_SYSTEM_DEFAULTS.stateful, stateSlots: 256 } };
  body = render(); const largerState = expected();
  assert.ok(largerState.metrics.retentionBps > smallState.metrics.retentionBps);
  assert.equal(benefit(body, 'retentionBps').props.children, displayScore(largerState.metrics.retentionBps) + '%');
  assert.ok(renderToStaticMarkup(reading(body)).includes((largerState.metrics.sessionMemoryMU / 1e9).toLocaleString('en-US', { maximumFractionDigits: 4 })));
  packetIds = []; body = render();
  assert.equal(benefit(body, 'retentionBps').props.children, 'Needs prepared data', 'An untrained potential is never shown as an earned operating outcome.');
  assert.equal(reference(body), initialReference);
  assert.equal(canonicalStateHash(game), before);
});

test('pinning a comparison creates one direct Compare view and restore/undo retain complete independent specs', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game), before = canonicalStateHash(game);
  let spec: ModelDesignSpec = { ...getModelDesignForBase(CONTENT.seedModel), mode: 'foundation', name: 'Pinned original' };
  const saved = structuredClone(spec);
  const render = () => ui.render('model-designer', 'ModelDesigner', 'designer', { value: spec, baseModelId: CONTENT.seedModel.id, packetIds: [CONTENT.starterData.id], showForecast: false, onChange: (value: ModelDesignSpec) => { spec = value; } });
  let body = render(); invoke(find(body, element => element.type === 'button' && element.props.children === 'Keep for comparison').props.onClick); body = render();
  invoke(find(body, element => String(element.props.id).endsWith('-budget') && element.type === 'input').props.onChange, { target: { valueAsNumber: 137 } }); body = render();
  const edited = structuredClone(spec); assert.notEqual(edited.computeBudgetCUw, saved.computeBudgetCUw);
  const navigation = find(body, element => name(element) === 'DesignTabs' && element.props.label === 'Model design sections');
  assert.ok((navigation.props.tabs as { id: string }[]).some(tab => tab.id === 'compare'));
  invoke(navigation.props.onChange, 'compare'); body = render();
  assert.equal(find(body, element => element.props.role === 'tabpanel' && String(element.props.id).endsWith('-panel-compare')).props.hidden, false);
  assert.ok(find(body, element => element.type === 'fieldset' && element.props.className === 'model-design-fieldset').props.hidden, 'The name/mode editor does not stack above comparison.');
  const comparison = child(body, 'ModelDesignComparison'); assert.deepEqual((comparison.props.saved as { spec: ModelDesignSpec }).spec, saved);
  invoke(comparison.props.onRestore); body = render(); assert.deepEqual(spec, saved);
  invoke(find(body, element => element.type === 'button' && element.props.children === 'Undo last change').props.onClick); body = render(); assert.deepEqual(spec, edited);
  invoke(child(body, 'ModelDesignComparison').props.onClear); body = render();
  assert.equal(find(body, element => name(element) === 'DesignTabs').props.value, 'architecture');
  assert.ok(!elements(body).some(element => name(element) === 'ModelDesignComparison'));
  assert.deepEqual(spec, edited); assert.equal(canonicalStateHash(game), before);
});

test('comparison metric pages remain bounded and retain the original evidence when switching views', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game);
  const spec = getModelDesignForBase(CONTENT.seedModel), saved = { spec, baseModelId: CONTENT.seedModel.id, packetIds: [CONTENT.starterData.id] };
  const current = { ...saved, spec: { ...spec, computeBudgetCUw: 137e9 } };
  const render = () => ui.render('model-design-comparison', 'ModelDesignComparison', 'comparison', { saved, current, onRestore: noAction, onClear: noAction });
  let body = render(); assert.equal(body && (body as { type: string }).type, 'section');
  const visiblePage = () => find(body, element => element.props.className === 'model-design-comparison-page table-scroll' && !element.props.hidden);
  assert.equal(elements(visiblePage()).filter(element => element.type === 'tbody').flatMap(element => elements(element).filter(row => row.type === 'tr')).length, 7);
  change(find(body, element => element.type === 'select'), 'resources'); body = render();
  assert.equal(elements(visiblePage()).filter(element => element.type === 'tbody').flatMap(element => elements(element).filter(row => row.type === 'tr')).length, 4);
  change(find(body, element => element.type === 'select'), 'system'); body = render();
  assert.equal(elements(visiblePage()).filter(element => element.type === 'tbody').flatMap(element => elements(element).filter(row => row.type === 'tr')).length, 6);
  assert.equal(saved.spec.computeBudgetCUw, spec.computeBudgetCUw); assert.equal(current.spec.computeBudgetCUw, 137e9);
});

test('model profile detail choice survives main workspace navigation and saved-design/system views do not duplicate metrics', () => {
  const game = paidFixture(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const render = () => ui.render('lab-panels', 'ModelsPanel', 'models', { canAct: false });
  let body = render(); invoke(tabs(body, 'Models workspace views').props.onChange, 'profile'); body = render();
  invoke(tabs(body, 'Model profile views').props.onChange, 'version'); body = render();
  invoke(tabs(body, 'Models workspace views').props.onChange, 'history'); body = render();
  invoke(tabs(body, 'Models workspace views').props.onChange, 'profile'); body = render();
  assert.equal(tabs(body, 'Model profile views').props.value, 'version');
  const visible = elements(body).filter(element => element.props.className === 'models-profile-view' && !element.props.hidden); assert.equal(visible.length, 1);
  assert.equal(canonicalStateHash(game), before);
  const custom = Object.values(game.slices.models.versions).find(model => model.modelDesign?.spec.system);
  assert.ok(custom, 'The paid snapshot supplies an actual saved AI-system design.');
  const design = renderToStaticMarkup(<ModelProfile model={custom} view="design" />), system = renderToStaticMarkup(<ModelProfile model={custom} view="system" />);
  assert.match(design, /Training priorities/); assert.doesNotMatch(design, /Saved operating profile/);
  assert.match(system, /Saved operating profile/); assert.doesNotMatch(system, /Training priorities/);
});

test('the Serving profile controls the exact selected version and leaves historical costs unpriced', () => {
  const game = paidFixture(), ui = retainedTrainingUi(game);
  const render = () => ui.render('lab-panels', 'ModelsPanel', 'models', { canAct: true });
  let body = render();
  invoke(tabs(body, 'Models workspace views').props.onChange, 'profile'); body = render();
  invoke(tabs(body, 'Model profile views').props.onChange, 'serving'); body = render();
  const power = child(body, 'ModelPowerControl'), costDetails = child(body, 'ModelServingCostDetails'), repair = child(body, 'ModelIntegrityControl');
  const modelId = power.props.modelId as string;
  assert.equal(costDetails.props.modelId, modelId);
  assert.equal(repair.props.modelId, modelId);
  assert.match(renderToStaticMarkup(<ModelServingCostDetails game={game} modelId={modelId} />), /Advance one week to record this model’s serving cost/);
  const renderPower = () => ui.render('model-serving-controls', 'ModelPowerControl', 'profile-power', { modelId, canAct: true });
  assert.deepEqual(child(renderPower(), 'ActionControl').props.payload, { kind: 'set_model_offline', modelId, offline: true });
  game.slices.models.versions[modelId].offline = true;
  assert.deepEqual(child(renderPower(), 'ActionControl').props.payload, { kind: 'set_model_offline', modelId, offline: false });
});

test('advanced report skills retain their own view and exact per-report case page without stacking under Result', () => {
  let game = paidFixture();
  const model = Object.values(game.slices.models.versions).find(model => model.companyId === game.playerCompanyId && (model.advancedCapabilities?.reasoning ?? 0) > 0)!;
  assert.ok(model);
  const queued = submitCommand(game, { kind: 'evaluate_model', modelId: model.id, suiteId: ADVANCED_EVALUATION_SUITE.id }, CONTENT, 'desktop-advanced-report');
  assert.ok(queued.accepted, queued.reason?.message); game = queued.state;
  const findReport = () => Object.values(game.slices.models.reports).find(report => report.suiteId === ADVANCED_EVALUATION_SUITE.id && report.modelId === model.id);
  for (let count = 0; !findReport() && count < 12; count++) { const result = advanceWeek(game); assert.ok(result.accepted, result.reason?.message); game = result.state; }
  const report = findReport() as EvaluationReport; assert.ok(report, 'The additional paid diagnostic must finish through the ordinary engine.');
  const ui = retainedTrainingUi(game), before = canonicalStateHash(game);
  const render = () => ui.render('model-evaluation-report', 'ModelEvaluationReport', 'report', { report, model: game.slices.models.versions[report.modelId], basicChatEligible: false });
  let body = render(); assert.equal(tabs(body, 'Evaluation report views').props.value, 'result');
  const result = find(body, element => element.props.role === 'tabpanel' && String(element.props.id).endsWith('-panel-result'));
  assert.ok(!elements(result).some(element => name(element) === 'AdvancedSkillsPanel'));
  invoke(child(body, 'WorkspacePager').props.onChange, 1); invoke(tabs(body, 'Evaluation report views').props.onChange, 'skills'); body = render();
  assert.equal(find(body, element => element.props.role === 'tabpanel' && String(element.props.id).endsWith('-panel-skills')).props.hidden, false);
  invoke(tabs(body, 'Evaluation report views').props.onChange, 'cases'); body = render();
  assert.equal(child(body, 'WorkspacePager').props.page, 1); assert.equal(canonicalStateHash(game), before);
});

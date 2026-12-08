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
import { ModelDesigner, ModelDesignForecast } from '../src/ui/model-designer';
import type * as React from 'react';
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

test('the advanced-settings switch reveals extra rows in place, keeps every section and the full draft, and stays usable for observers', () => {
  const game = createPlayerOnlyState(), before = canonicalStateHash(game), ui = retainedTrainingUi(game);
  const spec: ModelDesignSpec = { ...getModelDesignForBase(CONTENT.seedModel), mode: 'foundation', name: 'Retained architecture', dataMix: { conversation: 40, documents: 20, coding: 10, tools: 5, reasoning: 15, longContext: 10, multimodal: 0 } };
  const original = canonicalStateHash(spec);
  const render = () => ui.render('model-designer', 'ModelDesigner', 'designer', { value: spec, baseModelId: CONTENT.seedModel.id, packetIds: [CONTENT.starterData.id], showForecast: false, canAct: false, onChange: noAction });
  const sections = (body: unknown) => elements(body).filter(element => name(element) === 'DevelopFormSection').map(element => element.props.section);
  const has = (body: unknown, component: string) => elements(body).some(element => name(element) === component);
  let body = render();
  assert.deepEqual(sections(body), ['learning', 'architecture', 'system', 'mix', 'budget']);
  assert.equal(has(body, 'NetworkShapeChoices'), false, 'The simple view leaves out the network shape.');
  const simpleRows = elements(body).filter(element => String(element.props.className).includes('model-design-mix-row'));
  assert.equal(simpleRows.length, 7, 'Every priority slider is on the page.');
  const detail = find(body, element => name(element) === 'DetailLevelSwitch');
  assert.equal(detail.props.advanced, false);
  invoke(detail.props.onChange, true); body = render();
  assert.equal(find(body, element => name(element) === 'DetailLevelSwitch').props.advanced, true);
  assert.equal(has(body, 'NetworkShapeChoices'), true, 'Advanced settings add rows inside the same section.');
  assert.deepEqual(sections(body), ['learning', 'architecture', 'system', 'mix', 'budget'], 'No section is replaced or hidden.');
  assert.equal(find(body, element => name(element) === 'StagePlanEditor').props.advanced, true);
  assert.equal(find(body, element => name(element) === 'BackboneChoices').props.advanced, true);
  invoke(find(body, element => name(element) === 'DetailLevelSwitch').props.onChange, false); body = render();
  assert.equal(has(body, 'NetworkShapeChoices'), false);
  assert.equal(canonicalStateHash(spec), original); assert.equal(canonicalStateHash(game), before);
  const html = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={spec} onChange={noAction} canAct={false} showForecast={false} />);
  assert.match(html, /class="model-design-fieldset develop-sections" disabled=""/);
  assert.doesNotMatch(html.match(/<label class="develop-detail-switch">[\s\S]*?<\/label>/)?.[0] ?? '', /disabled/, 'Observers can still show advanced settings.');
});

/** Each skills-table row of a rendered forecast: skill id, starting score, expected score and change. */
function forecastRows(html: string) {
  return [...html.matchAll(/<tr data-skill="([^"]+)"[^>]*><th scope="row">[^<]+<\/th><td class="develop-skill-expected"><span class="develop-skill-values"><span class="visually-hidden">([^<]*)<\/span>([^<]+)<span aria-hidden="true">[^<]*<\/span><span class="visually-hidden">[^<]*<\/span><strong>([^<]+)<\/strong>[\s\S]*?<td class="develop-skill-change">([^<]+)<\/td>/g)]
    .map(match => ({ skill: match[1], baseline: match[2].trim(), start: match[3], expected: match[4], change: match[5] }));
}

test('the custom forecast keeps all seven exact starting values and expected ranges in one table, and invents nothing without data', () => {
  let game = createPlayerOnlyState();
  const queued = submitCommand(game, { kind: 'prepare_data', packetId: CONTENT.starterData.id }, CONTENT, 'compact-custom-forecast-data');
  assert.ok(queued.accepted, queued.reason?.message); game = queued.state;
  for (let week = 0; week < 12 && !game.slices.data.packets[CONTENT.starterData.id].prepared; week++) {
    const advanced = advanceWeek(game); assert.ok(advanced.accepted, advanced.reason?.message); game = advanced.state;
  }
  assert.equal(game.slices.data.packets[CONTENT.starterData.id].prepared, true);
  const before = canonicalStateHash(game), base = game.slices.models.versions[CONTENT.seedModel.id];
  const value: ModelDesignSpec = { ...getModelDesignForBase(base), mode: 'adaptation', name: 'Exact custom forecast' };
  const render = (spec: ModelDesignSpec, packetIds: string[]) => renderToStaticMarkup(<ModelDesignForecast game={game} baseModelId={base.id} packetIds={packetIds} value={spec} />);
  const displayed = (amount: number) => (amount / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
  const signed = (amount: number) => amount === 0 ? '0' : (amount > 0 ? '+' : '−') + displayed(Math.abs(amount));
  const preview = getTrainingPreview(game, game.playerCompanyId, { baseModelId: base.id, packetId: CONTENT.starterData.id, packetIds: [CONTENT.starterData.id], modelDesign: value, recipeId: 'custom-model-adaptation' });
  const html = render(value, [CONTENT.starterData.id]);
  const rows = forecastRows(html);
  assert.equal(rows.length, 7, 'Core and advanced skills remain visible together in one compact table.');
  for (const row of rows) {
    const skill = row.skill as keyof ModelDesignSpec['dataMix'];
    const core = ['conversation', 'documents', 'coding', 'tools'].includes(skill);
    const starting = core ? base.capabilityBps[skill as keyof typeof base.capabilityBps] : base.advancedCapabilities?.[skill as keyof NonNullable<typeof base.advancedCapabilities>] ?? 0;
    const minimum = core ? preview.capabilityRange.minimum[skill as keyof typeof preview.capabilityRange.minimum] : preview.advancedCapabilityRange?.minimum[skill as keyof NonNullable<typeof preview.advancedCapabilityRange>['minimum']] ?? starting;
    const maximum = core ? preview.capabilityRange.maximum[skill as keyof typeof preview.capabilityRange.maximum] : preview.advancedCapabilityRange?.maximum[skill as keyof NonNullable<typeof preview.advancedCapabilityRange>['maximum']] ?? minimum;
    assert.equal(row.start, displayed(starting), skill + ' keeps the saved starting score.');
    assert.equal(row.expected, minimum === maximum ? displayed(minimum) : displayed(minimum) + '–' + displayed(maximum), skill + ' uses the actual training preview range.');
    const low = minimum - starting, high = maximum - starting;
    assert.equal(row.change, low === 0 && high === 0 ? 'No change' : low === high ? signed(low) : signed(low) + ' to ' + signed(high));
    assert.equal(row.baseline, 'Start');
  }
  assert.match(html, /<section class="model-design-forecast develop-forecast" aria-label="Live forecast">/);
  assert.doesNotMatch(html, /model-design-forecast-header|role="tab/, 'The labeled forecast has no repeated heading and no view tabs.');
  for (const row of forecastRows(render(value, []))) {
    assert.equal(row.expected, '—');
    assert.equal(row.change, '—', 'Missing prepared data never invents a forecast or improvement.');
  }
  const foundation = forecastRows(render({ ...value, mode: 'foundation' }, [CONTENT.starterData.id]));
  assert.ok(foundation.length === 7 && foundation.every(row => row.baseline === 'Comparison'), 'A new foundation compares its reference; it does not claim to start from those scores.');
  assert.equal(canonicalStateHash(game), before, 'Reading the forecast never starts a run or alters the saved model.');
});

test('operating payoffs stay beside all seven learned skills and use earned evidence with an unchanged reference', () => {
  const game = paidFixture(), before = canonicalStateHash(game), base = game.slices.models.versions[CONTENT.seedModel.id];
  const packet = Object.values(game.slices.data.packets).find(item => item.id === 'curated-customization-ready-M1-M3-M6-command-6');
  assert.ok(packet?.prepared, 'The published campaign supplies its real paid cross-domain training corpus.');
  let packetIds = [packet.id], showAdmissionReason = true;
  let value: ModelDesignSpec = { ...structuredClone(DEFAULT_MODEL_DESIGN), mode: 'foundation', name: 'Operating tradeoff audit',
    dataMix: { conversation: 1, documents: 1, coding: 1, tools: 1, reasoning: 1, longContext: 1, multimodal: 1 },
    system: { ...AI_SYSTEM_DEFAULTS.adaptive, maxPasses: 2 } };
  const render = () => renderToStaticMarkup(<ModelDesignForecast game={game} baseModelId={base.id} packetIds={packetIds} value={value} showAdmissionReason={showAdmissionReason} />);
  const expected = () => {
    const design = getModelDesignForecast(game, game.playerCompanyId, base.id, packetIds, value);
    const preview = getTrainingPreview(game, game.playerCompanyId, { baseModelId: base.id, packetId: packetIds[0], packetIds, modelDesign: value, recipeId: 'custom-model-foundation' });
    assert.equal(preview.reason, undefined, 'Every data-backed comparison is an admitted paid design.');
    return { preview, metrics: getAISystemMetrics(getAISystemForecastModel(value, design, {
      capabilityBps: preview.capabilityRange.minimum, advancedCapabilities: preview.advancedCapabilityRange?.minimum, reliabilityBps: preview.reliabilityRange.minimum,
    })) };
  };
  const displayScore = (amount: number) => (amount / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
  const benefit = (html: string, metric: string) => {
    const match = html.match(new RegExp(`<strong data-operating-benefit="${metric}"([^>]*)>([^<]+)</strong>`));
    assert.ok(match, metric); return { title: match[1].match(/title="([^"]*)"/)?.[1] ?? '', text: match[2] };
  };
  const reference = (html: string) => forecastRows(html).find(row => row.skill === 'reasoning')!.start;
  let html = render(); const first = expected();
  assert.equal(forecastRows(html).length, 7);
  assert.equal(benefit(html, 'verifiedCompletionBps').text, displayScore(first.metrics.verifiedCompletionBps) + '%');
  const initialReference = reference(html);
  value = { ...value, system: { ...AI_SYSTEM_DEFAULTS.adaptive, maxPasses: 8 } };
  html = render(); const morePasses = expected();
  assert.ok(morePasses.preview.advancedCapabilityRange!.minimum.reasoning < first.preview.advancedCapabilityRange!.minimum.reasoning,
    'This fixed-budget scenario reproduces the lower learned score that needs explanation.');
  assert.ok(morePasses.metrics.verifiedCompletionBps > first.metrics.verifiedCompletionBps);
  assert.equal(benefit(html, 'verifiedCompletionBps').text, displayScore(morePasses.metrics.verifiedCompletionBps) + '%');
  assert.equal(reference(html), initialReference, 'Changing passes never turns the previous draft into the comparison reference.');
  assert.ok(forecastRows(html).every(row => row.baseline === 'Comparison'));
  assert.match(html, /Scores compared with/);
  assert.ok(html.includes(base.name));
  assert.match(html, /The foundation starts a separate lineage/);
  assert.ok(html.includes(morePasses.metrics.servingCUwPer1000.toLocaleString('en-US', { maximumFractionDigits: 4 })));
  assert.match(html, /500 input tokens and 100 output tokens/);
  const supportedMix = value.dataMix;
  value = { ...value, dataMix: { ...value.dataMix, reasoning: 0 } }; html = render();
  assert.equal(benefit(html, 'verifiedCompletionBps').text, 'Check Data mix', 'Prepared data alone cannot imply a trained reasoning system when its required training weight is zero.');
  assert.match(benefit(html, 'verifiedCompletionBps').title, /positive reasoning weight/);
  assert.match(html, /class="model-design-warning"/, 'A standalone forecast retains its admission reason.');
  showAdmissionReason = false; html = render();
  assert.doesNotMatch(html, /class="model-design-warning"/, 'The embedded forecast leaves the duplicate admission message to its canonical ActionControl.');
  assert.equal(benefit(html, 'verifiedCompletionBps').text, 'Check Data mix');
  value = { ...value, dataMix: supportedMix };
  value = { ...value, system: { ...AI_SYSTEM_DEFAULTS.stateful, stateSlots: 16 } };
  html = render(); const smallState = expected();
  assert.equal(benefit(html, 'retentionBps').text, displayScore(smallState.metrics.retentionBps) + '%');
  assert.match(html, /Case retention · 128 facts/);
  value = { ...value, system: { ...AI_SYSTEM_DEFAULTS.stateful, stateSlots: 256 } };
  html = render(); const largerState = expected();
  assert.ok(largerState.metrics.retentionBps > smallState.metrics.retentionBps);
  assert.equal(benefit(html, 'retentionBps').text, displayScore(largerState.metrics.retentionBps) + '%');
  assert.ok(html.includes((largerState.metrics.sessionMemoryMU / 1e9).toLocaleString('en-US', { maximumFractionDigits: 4 })));
  packetIds = []; html = render();
  assert.equal(benefit(html, 'retentionBps').text, 'Needs prepared data', 'An untrained potential is never shown as an earned operating outcome.');
  assert.equal(reference(html), initialReference);
  assert.equal(canonicalStateHash(game), before);
});

test('undo retains complete independent specs, and Compare plans keeps each captured design and restores only the chosen one', () => {
  const game = createPlayerOnlyState(), ui = retainedTrainingUi(game), before = canonicalStateHash(game);
  let spec: ModelDesignSpec = { ...getModelDesignForBase(CONTENT.seedModel), mode: 'foundation', name: 'Pinned original' };
  const saved = structuredClone(spec);
  const render = () => ui.render('model-designer', 'ModelDesigner', 'designer', { value: spec, baseModelId: CONTENT.seedModel.id, packetIds: [CONTENT.starterData.id], showForecast: false, onChange: (value: ModelDesignSpec) => { spec = value; } });
  let body = render();
  invoke(find(body, element => String(element.props.id).endsWith('-budget') && element.type === 'input').props.onChange, { target: { valueAsNumber: 137 } }); body = render();
  const edited = structuredClone(spec); assert.notEqual(edited.computeBudgetCUw, saved.computeBudgetCUw);
  invoke(find(body, element => element.type === 'button' && element.props.children === 'Undo last change').props.onClick); body = render(); assert.deepEqual(spec, saved);

  const choices = (design: ModelDesignSpec) => ({ baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, packetIds: [CONTENT.starterData.id], recipeId: 'custom-model-foundation', modelDesign: design });
  const used: unknown[] = [];
  let current = choices(saved);
  const compare = () => ui.render('training-experiments-panel', 'TrainingExperimentsPanel', 'compare', { choices: current, canAct: true, onUse: (options: unknown) => used.push(options) });
  const add = () => invoke(find(compare(), element => element.type === 'button' && element.props.children === 'Add current plan').props.onClick);
  add(); current = choices(edited); add();
  let table = compare();
  const headers = elements(table).filter(element => element.type === 'th' && element.props.scope === 'col').length;
  assert.equal(headers, 3, 'One measure column and one column per captured plan.');
  const html = renderToStaticMarkup(table as React.ReactElement);
  for (const label of ['Conversation', 'Reasoning', 'Reliability', 'Update work', 'Connected memory needed', 'Recipe fee', 'Deployed memory', 'Serving multiplier', 'Hosted use'])
    assert.ok(html.includes('<th scope="row">' + label), label);
  saved.name = 'Changed after capture';
  invoke(find(table, element => element.type === 'button' && [element.props.children].flat().join('') === 'Use plan 1').props.onClick);
  table = compare();
  assert.equal(used.length, 1);
  assert.equal((used[0] as { modelDesign: ModelDesignSpec }).modelDesign.name, 'Pinned original', 'A captured plan keeps its own copy of the design.');
  assert.equal((used[0] as { modelDesign: ModelDesignSpec }).modelDesign.computeBudgetCUw, spec.computeBudgetCUw);
  assert.equal(canonicalStateHash(game), before);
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

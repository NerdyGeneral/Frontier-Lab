import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { CHARACTER_AUDIT_SUITE, CHARACTER_STATS, CHARTER_RULES, CHARTER_TEMPLATES, PRINCIPLES } from '../src/content/training-studio-character';
import { PROBE_SUITE } from '../src/content/training-studio-quirks';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { canonicalStateHash } from '../src/core/canonical';
import { createInitialState } from '../src/core/engine';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import { getCharacterTestReport, getModelCharacterView } from '../src/modules/studio-character-test';
import { paidPolicyCapabilityBaseline } from '../src/modules/policy-holdouts';
import { selectStudioResults } from '../src/core/studio-results';
import { renderModels } from './helpers/models-screen';
import { ModelEvaluationReport } from '../src/ui/model-evaluation-report';
import { CharterChoices } from '../src/ui/studio-character-controls';
import { CharacterScores } from '../src/ui/studio-character-views';
import { createResearchTrainingSelection } from '../src/ui/research-training-intent';
import { applyModelDesignResearch } from '../src/ui/model-design-draft';
import { getStudioCommandReviewReason } from '../src/ui/studio-command-flow';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const noAction = () => assert.fail('Rendering must not submit a choice');
const visibleText = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the charter control keeps the presets visible with their research and exposes all six advanced weights', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const research = CONTENT.research.find(item => item.id === CHARTER_RULES.researchId)!;
  const guardian = CHARTER_TEMPLATES.find(template => template.id === 'guardian')!;
  const value: ModelDesignSpec = { ...DEFAULT_MODEL_DESIGN, character: { version: 2, cautionBps: 0, charter: guardian.weights } };
  const controls = (advanced: boolean) => renderToStaticMarkup(<CharterChoices game={game} value={value} charter={null} advanced={advanced} onChange={noAction} onOpenStages={noAction} />);
  const simple = controls(false);
  for (const template of CHARTER_TEMPLATES) assert.ok(simple.includes(`${template.name} · Complete ${research.name}`));
  assert.match(simple, /value="guardian" selected=""/);
  assert.match(simple, /Add an Align stage/);
  assert.doesNotMatch(simple, /Charter weights<\/legend>/);

  const advanced = controls(true);
  for (const principle of PRINCIPLES) {
    assert.ok(advanced.includes(`aria-label="Increase ${principle.name} by ${CHARTER_RULES.weightStep}"`));
    assert.ok(advanced.includes(`aria-label="${principle.name} weight" aria-live="polite">${guardian.weights[principle.id]}%`));
  }
  assert.ok(visibleText(advanced).includes(`The total stays ${CHARTER_RULES.weightTotal}.`));
  assert.equal(canonicalStateHash(game), before);
});

test('the character profile offers a chart and table and model tests show why new evaluations are locked', () => {
  const game = createInitialState();
  const modelId = CONTENT.seedModel.id, character = getModelCharacterView(game, modelId)!;
  const chart = renderToStaticMarkup(<CharacterScores heading="Character profile" forecast={character.forecast} rangeBps={character.rangeBps} />);
  assert.match(chart, /Character profile · 0–100/);
  assert.match(chart, /Possible range/);
  assert.match(chart, /<table/);
  for (const stat of CHARACTER_STATS) assert.ok(chart.includes(`data-bar-skill="${stat.id}"`));

  // Locked tests are not offered on the Models screen; Seed 0 explains the next step instead of a report.
  const models = renderModels(game);
  assert.doesNotMatch(visibleText(models), /Run character audit|Character audit/);
  assert.ok(!visibleText(models).includes(PROBE_SUITE.name));
  assert.match(visibleText(models), /Seed 0 is your starting model\. .* Prepare data, train a better model, then test it on unfamiliar cases before launching Basic Chat\./);
  assert.doesNotMatch(models, /Discovered model quirk/);
});

test('charter research opens the custom designer and a paid charter run uses review', () => {
  const intent = createResearchTrainingSelection('lab-projects', CHARTER_RULES.researchId, 3);
  assert.equal(intent?.designResearchId, CHARTER_RULES.researchId);
  const opened = applyModelDesignResearch(DEFAULT_MODEL_DESIGN, intent!.designResearchId)!;
  assert.equal(opened.character.version, 2);
  assert.equal(opened.character.charter, null);
  const modelDesign: ModelDesignSpec = { ...opened, character: { ...opened.character, charter: CHARTER_TEMPLATES[0].weights } };
  const command = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, recipeId: 'custom-model-adaptation', modelDesign };
  assert.match(getStudioCommandReviewReason(command) ?? '', /the run keeps the charter/);
});

test('paid audit and probe reports show their saved evidence and get distinct Results entries', () => {
  const { state } = getCustomizationReadyFixture([CHARACTER_AUDIT_SUITE.requiredResearch, PROBE_SUITE.requiredResearch]);
  const baseline = Object.values(state.slices.models.reports).find(report => report.companyId === state.playerCompanyId
    && paidPolicyCapabilityBaseline(state, state.slices.models.versions[report.modelId], report.id, state.week));
  assert.ok(baseline);
  const model = state.slices.models.versions[baseline.modelId];
  const campaign = new NaturalBusinessCampaign(state, 'character-ui');
  const auditId = 'evaluation-' + campaign.queue({ kind: 'evaluate_model', modelId: model.id, suiteId: CHARACTER_AUDIT_SUITE.id });
  const probeId = 'evaluation-' + campaign.queue({ kind: 'evaluate_model', modelId: model.id, suiteId: PROBE_SUITE.id });
  const run = (id: string) => campaign.state.slices.models.evaluationRuns[id];
  campaign.until(() => run(auditId)?.status === 'complete' && run(probeId)?.status === 'complete', 20, 'paid character reports');
  const open = (id: string) => {
    const report = campaign.state.slices.models.reports[run(id).reportId!];
    const characterTest = getCharacterTestReport(campaign.state, report.id);
    return visibleText(renderToStaticMarkup(<ModelEvaluationReport model={model} report={report} basicChatEligible={false} characterTest={characterTest} />));
  };
  const audit = open(auditId);
  assert.match(audit, /Forecast and measured character · 0–100/);
  assert.match(audit, /Character audit cases.*Alignment .*passed/);
  assert.match(audit, /Derived from audit/);
  assert.ok(open(probeId).includes(`±${PROBE_SUITE.narrowedRangeBps / 100} points`));
  const results = selectStudioResults(campaign.state);
  assert.ok(results.some(entry => entry.sourceId === run(auditId).reportId && entry.title === 'Character audit complete'));
  assert.ok(results.some(entry => entry.sourceId === run(probeId).reportId && entry.title === 'Interpretability probe complete'));
});

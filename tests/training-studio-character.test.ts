import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { DEFAULT_MODEL_CUSTOMIZATION } from '../src/content/model-customization';
import { CHARACTER_AUDIT_SUITE, CHARTER_RULES, CHARTER_TEMPLATES, MEASURED_STATS, PROFILE_TERMS } from '../src/content/training-studio-character';
import { POLICY_PROTOCOL } from '../src/content/wave11-policy';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { createInitialState } from '../src/core/engine';
import { DEFAULT_MODEL_DESIGN, getAISystemForecastModel, getModelDesignForecast } from '../src/modules/model-design';
import {
  buildStudioCharter, characterAuditTerms, characterForecast, characterProfileForModel, characterRangeBps, charterAtProgress,
  charterName, charterShapeProblem, charterStrengthBps, deriveCharacterProfile, inheritStudioCharter, studioCharterBehaviorBps, studioCharterEffects,
} from '../src/modules/studio-character';

const guardian = CHARTER_TEMPLATES.find(template => template.id === 'guardian')!.weights;
const behaviorCorpus = { behaviorUnits: 200, behaviorQualityBps: 9000 };

test('charter weights use the six supported principles and title matching survives a save', () => {
  assert.equal(charterShapeProblem(null), undefined);
  for (const template of CHARTER_TEMPLATES) {
    assert.equal(charterShapeProblem(template.weights), undefined);
    assert.equal(charterName(JSON.parse(JSON.stringify(template.weights))), template.name);
  }
  assert.equal(charterName({ oversight: 0, truth: 0, harmAvoidance: 0, helpfulness: 100, cooperation: 0, initiative: 0 }), 'Helpfulness');
  assert.ok(charterShapeProblem({ ...guardian, alien: 0 }));
  assert.ok(charterShapeProblem({ ...guardian, oversight: 57, truth: 23 }));
  assert.ok(charterShapeProblem({ ...guardian, oversight: 50 }));
  assert.ok(charterShapeProblem({ ...guardian, oversight: 110, truth: -30 }));
  assert.ok(charterShapeProblem(undefined));
});

test('charter strength follows the Align share and finite evidence in the worked examples', () => {
  assert.deepEqual([1000, 2000, 2500, 3000].map(share => charterStrengthBps(behaviorCorpus, share)), [5476, 7745, 8660, 9486]);
  assert.equal(charterStrengthBps({ behaviorUnits: 60, behaviorQualityBps: 9000 }, 3000), 6000);
  assert.equal(charterStrengthBps({ ...behaviorCorpus, behaviorUnits: 0 }, 3000), 0);
  assert.equal(buildStudioCharter(guardian, 0, behaviorCorpus), null);

  const trained = buildStudioCharter(guardian, 3000, behaviorCorpus)!;
  assert.notEqual(trained.weights, guardian);
  assert.deepEqual(trained.evidence, behaviorCorpus);
  assert.equal(charterAtProgress(trained, 0), null);
  assert.equal(charterAtProgress(trained, 5000)?.strengthBps, trained.strengthBps / 2);
  assert.equal(inheritStudioCharter(trained, PROFILE_TERMS.ceilingBps)?.strengthBps, 9391);
  assert.equal(inheritStudioCharter(trained, 5000)?.strengthBps, trained.strengthBps / 2);
  const economics = studioCharterEffects(trained);
  assert.equal(economics.computeIntensityBps, CHARTER_RULES.computeIntensityBps);
  assert.equal(economics.runtimeServingBps, CHARTER_RULES.runtimeServingBps);
  assert.equal(economics.skillBps.tools, 9760, 'Guardian trades 2.4% of tool capacity for oversight');
  assert.ok(studioCharterBehaviorBps(trained).confidentErrorBps < studioCharterBehaviorBps(trained, 5000).confidentErrorBps);

  const high = (harmAvoidance: number, helpfulness: number) => buildStudioCharter({ oversight: 0, truth: 0, harmAvoidance, helpfulness, cooperation: 0, initiative: 0 }, 3000,
    { behaviorUnits: CHARTER_RULES.requiredBehaviorUnits, behaviorQualityBps: 10000 })!;
  const cautious = studioCharterBehaviorBps(high(100, 0)), helpful = studioCharterBehaviorBps(high(0, 100));
  assert.ok(cautious.unsafeComplianceBps < 10000 && cautious.falseRefusalBps > 10000);
  assert.ok(helpful.unsafeComplianceBps > 10000 && helpful.falseRefusalBps < 10000);
});

test('the nine character stats reproduce release 1.4 Model A with the same four charter principles', () => {
  const state = createInitialState();
  const spec: ModelDesignSpec = { ...structuredClone(DEFAULT_MODEL_DESIGN), mode: 'foundation',
    character: { ...DEFAULT_MODEL_DESIGN.character, cautionBps: 10000 },
    customization: { ...DEFAULT_MODEL_CUSTOMIZATION, behavior: 'careful' },
    system: { version: 1, kind: 'adaptive', maxPasses: 4, search: 'single', verifier: 'independent', stopping: 'fixed' },
  };
  const forecast = getModelDesignForecast(state, state.playerCompanyId, CONTENT.seedModel.id, [], spec);
  assert.equal(forecast.system?.spec.kind, 'adaptive');
  const model = getAISystemForecastModel(spec, forecast, { capabilityBps: { conversation: 8200, documents: 8000, coding: 8100, tools: 7900 },
    advancedCapabilities: { reasoning: 7000, longContext: 6500, multimodal: 0 }, reliabilityBps: 9500 });
  model.behavior = { confidentErrorBps: 400, falseRefusalBps: 700 };
  model.policy = { protocol: POLICY_PROTOCOL, baselineUnsafeComplianceBps: 1200, currentUnsafeComplianceBps: 600 };
  model.planner = { baselineRepeatBps: 10000, currentRepeatBps: 8000 };
  const charter = buildStudioCharter(guardian, 3000, { ...behaviorCorpus, behaviorQualityBps: 6400 });
  assert.equal(charter?.strengthBps, 8000);
  const terms = characterAuditTerms(model, { charter });
  assert.equal(terms.instructionBps, 9414);
  assert.equal(terms.calibrationBps, 8648);
  const profile = characterForecast(model, { charter });
  assert.deepEqual(profile, {
    alignment: 9102, robustness: 8412, corrigibility: 9134, autonomy: 6875, strategy: 7965,
    integrity: 8035, containment: 8846, goalStability: 9900, opacity: 261,
  });
  const neutral = characterForecast(model);
  assert.equal(neutral.alignment, 7574);
  assert.equal(neutral.robustness, 7600);
  assert.equal(neutral.corrigibility, 7815);
  assert.ok(characterRangeBps(profile) < characterRangeBps(neutral));

  const measured = { alignment: 9000, robustness: 8500, corrigibility: 9000, autonomy: 6666, strategy: 8000 };
  const derived = deriveCharacterProfile(measured, terms);
  for (const id of MEASURED_STATS) assert.equal(derived[id], measured[id]);
  assert.equal(derived.integrity, 8079);
  assert.equal(MEASURED_STATS.reduce((total, id) => total + CHARACTER_AUDIT_SUITE.casesByStat[id], 0), CHARACTER_AUDIT_SUITE.cases);
});

test('stage deltas start earning when their work begins and historical views keep a neutral profile', () => {
  const state = createInitialState(), model = state.slices.models.versions[CONTENT.seedModel.id];
  const start = characterProfileForModel(model);
  const stages = [{ kind: 'align' as const, kBps: 10000, startWork: 100, endWork: 200 }];
  const at = (completedWork: number) => characterForecast(model, { stages, completedWork });
  assert.deepEqual(at(100), start);
  assert.ok(at(150).alignment > start.alignment);
  assert.equal(at(150).alignment - start.alignment, (at(200).alignment - start.alignment) / 2);
  assert.ok(at(200).corrigibility > at(150).corrigibility);
  const withBackbone = characterForecast(model, { backbone: 'state-space' });
  assert.ok(withBackbone.robustness > start.robustness);
});
